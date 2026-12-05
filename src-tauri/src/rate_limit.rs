use reqwest::{header::HeaderMap, Url};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};

static ACCOUNTS: LazyLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<Limits>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Hashes are memory-only partition keys; credentials never enter the limiter state.
pub fn account(headers: &HeaderMap, url: &Url) -> Result<Arc<tokio::sync::Mutex<Limits>>, String> {
    let identity = headers
        .get("authorization")
        .map(|h| h.as_bytes())
        .unwrap_or_else(|| url.path().as_bytes());
    let key = format!("{:x}", Sha256::digest(identity));
    let mut accounts = ACCOUNTS.lock().map_err(|_| "Ağ kuyruğu açılamadı.")?;
    accounts.retain(|_, entry| {
        entry
            .try_lock()
            .map(|s| {
                s.touched.elapsed() < Duration::from_secs(3600)
                    || s.global.is_some_and(|until| until > Instant::now())
                    || s.resets.values().any(|until| *until > Instant::now())
            })
            .unwrap_or(true)
            || Arc::strong_count(entry) > 1
    });
    if !accounts.contains_key(&key) && accounts.len() >= 256 {
        return Err("Ağ kuyruğu hesap sınırına ulaştı.".into());
    }
    Ok(accounts
        .entry(key)
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(Limits::default())))
        .clone())
}

fn route(method: &str, path: &str) -> (String, String) {
    let path = path.split('?').next().unwrap_or(path);
    let path = path.strip_prefix("/api/v10").unwrap_or(path);
    let mut parts: Vec<&str> = path.split('/').collect();
    let major = if parts.len() > 2 && ["channels", "guilds", "webhooks"].contains(&parts[1]) {
        format!("{}:{}", parts[1], parts[2])
    } else {
        String::new()
    };
    if parts.get(1)==Some(&"webhooks") && parts.len()>3 { parts[3]=":token"; }
    for (index, part) in parts.iter_mut().enumerate() {
        if !part.is_empty()
            && part.bytes().all(|b| b.is_ascii_digit())
            && !(index == 2 && !major.is_empty())
        {
            *part = ":id";
        }
    }
    (format!("{method} {}", parts.join("/")), major)
}

pub struct Limits {
    buckets: HashMap<String, String>,
    resets: HashMap<String, Instant>,
    global: Option<Instant>,
    touched: Instant,
}

fn positive_seconds(value: Option<f64>) -> f64 {
    value.filter(|n| n.is_finite() && *n > 0.0).unwrap_or(0.0)
}

pub(crate) fn retry_delay(
    body: &Value,
    retry_after: Option<&str>,
    reset_after: Option<&str>,
) -> Duration {
    let seconds = positive_seconds(body["retry_after"].as_f64())
        .max(positive_seconds(retry_after.and_then(|s| s.parse().ok())))
        .max(positive_seconds(reset_after.and_then(|s| s.parse().ok())));
    let seconds = if seconds > 0.0 { seconds } else { 2.0 };
    Duration::from_secs_f64((seconds + 0.05).min(2147483.647))
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            buckets: HashMap::new(),
            resets: HashMap::new(),
            global: None,
            touched: Instant::now(),
        }
    }
}
impl Limits {
    pub fn delay(&self, method: &str, path: &str, now: Instant) -> Duration {
        let (route, _) = route(method, path);
        let key = self.buckets.get(&route).unwrap_or(&route);
        [self.global, self.resets.get(key).copied()]
            .into_iter()
            .flatten()
            .map(|t| t.saturating_duration_since(now))
            .max()
            .unwrap_or_default()
    }
    pub fn observe(
        &mut self,
        method: &str,
        path: &str,
        status: u16,
        headers: &HeaderMap,
        body: &Value,
        now: Instant,
    ) {
        self.touched = now;
        let (route, major) = route(method, path);
        if let Some(bucket) = headers
            .get("x-ratelimit-bucket")
            .and_then(|h| h.to_str().ok())
        {
            let key = format!("{bucket}:{major}");
            if let Some(previous) = self
                .resets
                .get(self.buckets.get(&route).unwrap_or(&route))
                .copied()
            {
                let until = self.resets.entry(key.clone()).or_insert(previous);
                *until = (*until).max(previous);
            }
            self.buckets.insert(route.clone(), key);
        }
        let key = self.buckets.get(&route).unwrap_or(&route).clone();
        let header = |name: &str| headers.get(name).and_then(|h| h.to_str().ok());
        let reset_after = header("x-ratelimit-reset-after");
        let delay = if status == 429 {
            retry_delay(body, header("retry-after"), reset_after)
        } else if headers
            .get("x-ratelimit-remaining")
            .is_some_and(|h| h == "0")
        {
            let seconds = positive_seconds(reset_after.and_then(|s| s.parse().ok()));
            if seconds > 0.0 {
                Duration::from_secs_f64((seconds + 0.05).min(2147483.647))
            } else {
                Duration::ZERO
            }
        } else {
            Duration::ZERO
        };
        if !delay.is_zero() {
            let until = now + delay;
            if status == 429
                && (body["global"] == true
                    || headers
                        .get("x-ratelimit-global")
                        .is_some_and(|h| h == "true")
                    || headers
                        .get("x-ratelimit-scope")
                        .is_some_and(|h| h == "global"))
            {
                self.global = Some(self.global.map(|old| old.max(until)).unwrap_or(until));
            } else {
                let old = self.resets.entry(key).or_insert(until);
                *old = (*old).max(until);
            }
        }
        self.resets.retain(|_, until| *until > now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn headers(pairs: &[(&str, &str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.insert(
                reqwest::header::HeaderName::from_bytes(k.as_bytes()).unwrap(),
                v.parse().unwrap(),
            );
        }
        h
    }
    #[test]
    fn message_ids_share_limits_but_channels_and_accounts_do_not() {
        let now = Instant::now();
        let mut limits = Limits::default();
        limits.observe(
            "DELETE",
            "/api/v10/channels/10/messages/20",
            204,
            &headers(&[
                ("x-ratelimit-bucket", "delete"),
                ("x-ratelimit-remaining", "0"),
                ("x-ratelimit-reset-after", "1"),
            ]),
            &Value::Null,
            now,
        );
        assert!(
            limits.delay("DELETE", "/api/v10/channels/10/messages/21", now)
                >= Duration::from_secs(1)
        );
        assert!(limits
            .delay("DELETE", "/api/v10/channels/11/messages/21", now)
            .is_zero());
        assert!(Limits::default()
            .delay("DELETE", "/api/v10/channels/10/messages/21", now)
            .is_zero());
        let url = Url::parse("https://discord.com/api/v10/users/@me").unwrap();
        let a = account(&headers(&[("authorization", "rate-fixture-a")]), &url).unwrap();
        assert!(Arc::ptr_eq(
            &a,
            &account(&headers(&[("authorization", "rate-fixture-a")]), &url).unwrap()
        ));
        assert!(!Arc::ptr_eq(
            &a,
            &account(&headers(&[("authorization", "rate-fixture-b")]), &url).unwrap()
        ));
    }
    #[test]
    fn shared_buckets_and_global_scopes_follow_headers_and_retry_after() {
        let now = Instant::now();
        let mut limits = Limits::default();
        limits.observe(
            "GET",
            "/api/v10/channels/10/messages",
            200,
            &headers(&[("x-ratelimit-bucket", "shared")]),
            &Value::Null,
            now,
        );
        limits.observe(
            "DELETE",
            "/api/v10/channels/10/messages/20",
            429,
            &headers(&[("x-ratelimit-bucket", "shared"), ("retry-after", "3")]),
            &serde_json::json!({"retry_after":1}),
            now,
        );
        assert!(
            limits.delay("GET", "/api/v10/channels/10/messages", now) >= Duration::from_secs(3)
        );
        assert!(limits.delay("GET", "/api/v10/users/@me", now).is_zero());
        limits.observe(
            "GET",
            "/api/v10/users/@me",
            429,
            &headers(&[("x-ratelimit-scope", "global")]),
            &serde_json::json!({"retry_after":4}),
            now,
        );
        assert!(limits.delay("GET", "/api/v10/guilds/99/channels", now) >= Duration::from_secs(4));
        assert!(limits
            .delay(
                "GET",
                "/api/v10/guilds/99/channels",
                now + Duration::from_secs(5)
            )
            .is_zero());
    }
}
