use regex::Regex;
use reqwest::{header::{HeaderMap, HeaderName, HeaderValue}, Client, Method, Url};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::LazyLock, time::{Duration, Instant}};

pub struct Network(pub(crate) Client);
impl Network {
    pub fn new() -> Result<Self, reqwest::Error> {
        Ok(Self(Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(12))
            .timeout(Duration::from_secs(95))
            .user_agent("DiscordAsistanStudio/2.0")
            .build()?))
    }
}

#[derive(Deserialize)]
pub struct NativeRequest {
    pub(crate) url: String,
    pub(crate) method: String,
    pub(crate) headers: HashMap<String, String>,
    pub(crate) body: Option<String>,
}
#[derive(Serialize)]
pub struct NativeResponse {
    pub(crate) status: u16,
    headers: HashMap<String, String>,
    pub(crate) body: serde_json::Value,
}

impl NativeResponse {
    pub(crate) fn retry_delay(&self) -> Duration {
        let body = self.body.as_str()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default();
        crate::rate_limit::retry_delay(
            &body,
            self.headers.get("retry-after").map(String::as_str),
            self.headers.get("x-ratelimit-reset-after").map(String::as_str),
        )
    }
}

static READ: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^/api/v10/(users/@me(/relationships|/guilds\?limit=200(&after=[1-9][0-9]{0,19})?)?|guilds/[1-9][0-9]{0,19}/(channels|roles|emojis|members/[1-9][0-9]{0,19})|channels/[1-9][0-9]{0,19}/messages(\?limit=100(&before=[1-9][0-9]{0,19})?|/[1-9][0-9]{0,19}))$"
).unwrap());
static INSPECT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/(users/@me/channels|channels/[1-9][0-9]{0,19}|guilds/[1-9][0-9]{0,19}/threads/active|channels/[1-9][0-9]{0,19}/threads/archived/(public|private)\?limit=100(&before=[0-9A-Fa-fTZ:.%+-]{1,64})?)$").unwrap());
static REMOVE: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^/api/v10/(users/@me/(guilds|relationships)/[1-9][0-9]{0,19}|channels/[1-9][0-9]{0,19}/messages/[1-9][0-9]{0,19}|guilds/[1-9][0-9]{0,19}/members/[1-9][0-9]{0,19}/roles/[1-9][0-9]{0,19})$"
).unwrap());
static ROLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^/api/v10/guilds/[1-9][0-9]{0,19}/members/[1-9][0-9]{0,19}/roles/[1-9][0-9]{0,19}$"
).unwrap());
static PEOPLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/(users/[1-9][0-9]{0,19}(/profile(\?with_mutual_guilds=false&with_mutual_friends_count=false)?)?|guilds/[1-9][0-9]{0,19}(\?with_counts=true|/members\?limit=1000(&after=[1-9][0-9]{0,19})?)?)$").unwrap());
static RELATIONSHIP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/users/@me/relationships/[1-9][0-9]{0,19}$").unwrap());
static WEBHOOK: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^/api/v10/webhooks/[1-9][0-9]{0,19}/[A-Za-z0-9_.-]+\?wait=true(&thread_id=[1-9][0-9]{0,19})?$"
).unwrap());
static GEMINI: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^/v1beta/models/gemini-[A-Za-z0-9.-]+:generateContent$"
).unwrap());
static CREATE: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"^/api/v10/guilds/[1-9][0-9]{0,19}/(roles|channels|emojis)$"
).unwrap());
static DM: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/(users/@me/channels|channels/[1-9][0-9]{0,19}/messages)$").unwrap());
static EMOJI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/emojis/[1-9][0-9]{0,19}\.(png|gif)$").unwrap());
static PROFILE_IMAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/((avatars|icons|banners)/[1-9][0-9]{0,19}/(a_)?[a-fA-F0-9]{32}\.(png|gif)\?size=4096|embed/avatars/[0-5]\.png)$").unwrap());
static TRANSCRIPT_AVATAR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^/avatars/[1-9][0-9]{0,19}/(a_)?[a-fA-F0-9]{32}\.png\?size=64$").unwrap()
});
static ATTACHMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/attachments/[1-9][0-9]{0,19}/[1-9][0-9]{0,19}/[^/]+$").unwrap());
static UTILITY:LazyLock<Regex>=LazyLock::new(||Regex::new(r"^/api/v10/(invites/[A-Za-z0-9_-]{2,100}\?with_counts=true&with_expiration=true|guilds/[1-9][0-9]{0,19}/(stickers|soundboard-sounds))$").unwrap());
static MEDIA:LazyLock<Regex>=LazyLock::new(||Regex::new(r"^/(stickers/[1-9][0-9]{0,19}\.(png|json)|soundboard-sounds/[1-9][0-9]{0,19})$").unwrap());
static MANAGEMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/(channels/[1-9][0-9]{0,19}|guilds/[1-9][0-9]{0,19}/(channels|roles/[1-9][0-9]{0,19})|users/@me/guilds/[1-9][0-9]{0,19}/settings)$").unwrap());
static HISTORY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/guilds/[1-9][0-9]{0,19}/(audit-logs\?limit=100(&before=[1-9][0-9]{0,19})?|bans\?limit=1000(&after=[1-9][0-9]{0,19})?|bans/[1-9][0-9]{0,19})$").unwrap());
static BAN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/guilds/[1-9][0-9]{0,19}/bans/[1-9][0-9]{0,19}$").unwrap());
static SOUND: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/guilds/[1-9][0-9]{0,19}/soundboard-sounds$").unwrap());
static JOINED_THREADS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/channels/[1-9][0-9]{0,19}/users/@me/threads/archived/private\?limit=100(&before=[1-9][0-9]{0,19})?$").unwrap());
static GUILD_RESOURCES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/guilds/[1-9][0-9]{0,19}/(webhooks|invites|auto-moderation/rules)$").unwrap());
static AROUND_MESSAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/channels/[1-9][0-9]{0,19}/messages\?around=[1-9][0-9]{0,19}&limit=1$").unwrap());
static GUILD_IMAGE_SEARCH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/api/v10/guilds/[1-9][0-9]{0,19}/messages/search\?author_id=[1-9][0-9]{0,19}&min_id=[1-9][0-9]{0,19}&max_id=[1-9][0-9]{0,19}&has=image&sort_by=timestamp&sort_order=desc&limit=25$").unwrap());
static STICKER_GIF: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/stickers/[1-9][0-9]{0,19}\.gif$").unwrap());
static GEMINI_MODELS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/v1beta/models\?pageSize=1000(&pageToken=[A-Za-z0-9_.~%+-]{1,3000})?$").unwrap());

fn attachment_url(url: &Url) -> bool {
    if !ATTACHMENT.is_match(url.path()) { return false; }
    let pairs: Vec<_> = url.query_pairs().collect();
    pairs.is_empty() || (pairs.len() == 3 && ["ex", "is", "hm"].iter().all(|key|
        pairs.iter().filter(|(name,value)| name == key && !value.is_empty() && value.len() <= 64 && value.bytes().all(|b|b.is_ascii_hexdigit())).count() == 1))
}

pub(crate) fn validate(request: &NativeRequest) -> Result<(Url, Method, HeaderMap), String> {
    let fail = || "Desteklenmeyen ağ isteği.".to_string();
    let url = Url::parse(&request.url).map_err(|_| fail())?;
    if url.as_str() != request.url || url.scheme() != "https" || !url.username().is_empty() || url.password().is_some()
        || url.fragment().is_some() || url.port().is_some() || request.url.contains('\\') {
        return Err(fail());
    }
    let full_path = match url.query() {
        Some(query) => format!("{}?{}", url.path(), query),
        None => url.path().to_string(),
    };
    let path = full_path.as_str();
    let host = url.host_str().unwrap_or("");
    let mut required = "authorization";
    let allowed = if host == "discord.com" {
        match request.method.as_str() {
            "GET" => HISTORY.is_match(path) || UTILITY.is_match(path) || READ.is_match(path) || INSPECT.is_match(path) || PEOPLE.is_match(path) || JOINED_THREADS.is_match(path) || GUILD_RESOURCES.is_match(path) || AROUND_MESSAGE.is_match(path) || GUILD_IMAGE_SEARCH.is_match(path),
            "DELETE" => REMOVE.is_match(path) || MANAGEMENT.is_match(path) && !path.ends_with("/settings") && !path.ends_with("/channels"),
            "PATCH" => MANAGEMENT.is_match(path) || path == "/api/v10/users/@me/settings" && valid_custom_status(request.body.as_deref()),
            "PUT" => BAN.is_match(path) || ROLE.is_match(path) || RELATIONSHIP.is_match(path),
            "POST" if path=="/api/v10/users/@me/relationships" => true,
            "POST" if SOUND.is_match(path) || CREATE.is_match(path) || DM.is_match(path) => true,
            "POST" => { required = ""; WEBHOOK.is_match(path) },
            _ => false,
        }
    } else if host == "cdn.discordapp.com" {
        required = "";
        request.method == "GET" && (PROFILE_IMAGE.is_match(path) || TRANSCRIPT_AVATAR.is_match(path) || EMOJI.is_match(path) || MEDIA.is_match(path) || attachment_url(&url))
    } else if host=="media.discordapp.net"{required="";request.method=="GET"&&STICKER_GIF.is_match(path)
    } else if host == "generativelanguage.googleapis.com" {
        required = "x-goog-api-key";
        request.method == "POST" && GEMINI.is_match(path) || request.method=="GET"&&GEMINI_MODELS.is_match(path)
    } else { false };
    if !allowed { return Err(fail()); }
    if request.body.as_ref().is_some_and(|b| b.len() > if SOUND.is_match(path) {768 * 1024} else {512 * 1024})
        || (request.method != "POST" && request.method != "PATCH" && !(request.method=="PUT" && (RELATIONSHIP.is_match(path) || BAN.is_match(path))) && request.body.is_some()) {
        return Err("İstek gövdesi bu işlem için geçersiz.".into());
    }
    if request.method == "PUT" && BAN.is_match(path) {
        let body: serde_json::Value = serde_json::from_str(request.body.as_deref().unwrap_or("")).map_err(|_| "Ban içeriği geçersiz.")?;
        if body != serde_json::json!({"delete_message_seconds":0}) { return Err("Ban aktarımı mesaj silemez.".into()); }
    }
    if request.method == "POST" && SOUND.is_match(path) && !valid_sound(request.body.as_deref()) {
        return Err("Soundboard adı, sesi veya ses düzeyi geçersiz.".into());
    }
    let mut headers = HeaderMap::new();
    for (name, value) in &request.headers {
        let lower = name.to_ascii_lowercase();
        if lower != "content-type" && !(lower == "x-audit-log-reason" && request.method == "PUT" && BAN.is_match(path) && value.len() <= 6144) && (required.is_empty() || lower != required) {
            return Err("İzin verilmeyen istek başlığı.".into());
        }
        let name = HeaderName::from_bytes(lower.as_bytes()).map_err(|_| fail())?;
        let value = HeaderValue::from_str(value).map_err(|_| "Erişim anahtarının biçimi geçersiz.".to_string())?;
        headers.insert(name, value);
    }
    if !required.is_empty() && headers.get(required).is_none_or(|h| h.is_empty()) {
        return Err("Bu istek için erişim anahtarı gerekli.".into());
    }
    let method = Method::from_bytes(request.method.as_bytes()).map_err(|_| fail())?;
    Ok((url, method, headers))
}

fn valid_sound(body:Option<&str>)->bool{
    let Some(value)=body.and_then(|s|serde_json::from_str::<serde_json::Value>(s).ok())else{return false;};
    let Some(map)=value.as_object()else{return false;};
    if map.keys().any(|k|!["name","sound","volume"].contains(&k.as_str())){return false;}
    if !map.get("name").and_then(|v|v.as_str()).is_some_and(|s|(2..=32).contains(&s.chars().count())&&!s.chars().any(char::is_control))
        ||!map.get("volume").and_then(|v|v.as_f64()).is_some_and(|v|(0.0..=1.0).contains(&v)){return false;}
    let Some(uri)=map.get("sound").and_then(|v|v.as_str())else{return false;};
    let Some(encoded)=uri.strip_prefix("data:audio/mpeg;base64,").or_else(||uri.strip_prefix("data:audio/ogg;base64,"))else{return false;};
    let padding=encoded.bytes().rev().take_while(|b|*b==b'=').count();
    !encoded.is_empty()&&encoded.len()%4==0&&padding<=2&&encoded.len()/4*3-padding<=512*1024
        &&encoded[..encoded.len()-padding].bytes().all(|b|b.is_ascii_alphanumeric()||b==b'+'||b==b'/')
}
fn valid_custom_status(body: Option<&str>) -> bool {
    let Some(value) = body.and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok()) else { return false; };
    let Some(object) = value.as_object() else { return false; };
    if object.len() != 1 { return false; }
    let Some(status) = object.get("custom_status") else { return false; };
    if status.is_null() { return true; }
    let Some(fields) = status.as_object() else { return false; };
    if fields.keys().any(|key| key != "text" && key != "emoji_name") { return false; }
    let Some(text) = fields.get("text").and_then(|v| v.as_str()) else { return false; };
    let emoji = match fields.get("emoji_name") { None => "", Some(value) => match value.as_str() { Some(s) => s, None => return false } };
    text.encode_utf16().count() <= 128 && emoji.encode_utf16().count() <= 64
        && !text.chars().chain(emoji.chars()).any(|c| c.is_control())
        && (!text.trim().is_empty() || !emoji.trim().is_empty())
}

fn network_error(error: reqwest::Error) -> String {
    if error.is_timeout() { "Sunucu yanıtı zaman aşımına uğradı.".into() }
    else if error.is_connect() { "Sunucuya bağlantı kurulamadı. İnternet, proxy ve TLS bağlantısını kontrol et.".into() }
    else { "Ağ yanıtı alınamadı. İşlem sonucunu kontrol et.".into() }
}

#[tauri::command]
pub async fn native_request(request: NativeRequest, network: tauri::State<'_, Network>) -> Result<NativeResponse, String> {
    execute(request, &network.0).await
}

pub(crate) async fn execute(request: NativeRequest, client: &Client) -> Result<NativeResponse, String> {
    execute_queued(request, client, true).await
}

// A destructive management step must revalidate its target after any wait.
pub(crate) async fn execute_once(request: NativeRequest, client: &Client) -> Result<NativeResponse, String> {
    execute_queued(request, client, false).await
}

async fn execute_queued(request: NativeRequest, client: &Client, wait_and_retry: bool) -> Result<NativeResponse, String> {
    let (url, method, headers) = validate(&request)?;
    let started = Instant::now();
    // Every authenticated Discord request, including manager.rs, uses this queue.
    // Queue time is inside the native deadline, so a frontend timeout cannot leave
    // a queued write that dispatches much later without a receipt.
    let account = if url.host_str() == Some("discord.com") && (headers.contains_key("authorization") || url.path().starts_with("/api/v10/webhooks/")) { Some(crate::rate_limit::account(&headers, &url)?) } else { None };
    let mut rate = match account.as_ref() {
        Some(account) if wait_and_retry => {
            match tokio::time::timeout(Duration::from_secs(18), account.lock()).await {
                Ok(guard) => Some(guard),
                Err(_) => return Ok(limited_response(Duration::from_secs(1))),
            }
        }
        Some(account) => match account.try_lock() {
            Ok(guard) => Some(guard),
            Err(_) => return Ok(limited_response(Duration::from_secs(1))),
        },
        None => None,
    };
    let rate_path = url.path().to_owned();
    let binary = matches!(url.host_str(),Some("cdn.discordapp.com"|"media.discordapp.net"));
    let full_path = format!("{}{}", url.path(), url.query().map(|q| format!("?{q}")).unwrap_or_default());
    let transcript_avatar = binary && TRANSCRIPT_AVATAR.is_match(&full_path);
    let binary_limit = if transcript_avatar {
        64 * 1024
    } else if binary && PROFILE_IMAGE.is_match(&full_path) {
        16 * 1024 * 1024
    } else if binary && url.path().starts_with("/attachments/") {
        8 * 1024 * 1024
    } else {
        2 * 1024 * 1024
    };
    let timeout = if transcript_avatar { 4 } else if url.host_str() == Some("generativelanguage.googleapis.com") { 90 } else { 18 };
    for attempt in 0..3 {
        if let Some(rate) = rate.as_ref() {
            let delay = rate.delay(method.as_str(), url.path(), Instant::now());
            if !delay.is_zero() && (!wait_and_retry || delay >= Duration::from_secs(18).saturating_sub(started.elapsed())) { return Ok(limited_response(delay)); }
            if !delay.is_zero() { tokio::time::sleep(delay).await; }
        }
        let remaining = Duration::from_secs(timeout).saturating_sub(started.elapsed());
        if remaining.is_zero() { return Ok(limited_response(Duration::from_secs(1))); }
        let mut builder = client.request(method.clone(), url.clone()).headers(headers.clone()).timeout(remaining);
        if let Some(body) = request.body.as_ref() { builder = builder.body(body.clone()); }
        let mut response = builder.send().await.map_err(network_error)?;
        let status = response.status().as_u16();
        let rate_headers = response.headers().clone();
        if let Some(rate) = rate.as_mut().filter(|_| status != 429) {
            rate.observe(&request.method, &rate_path, status, &rate_headers, &serde_json::Value::Null, Instant::now());
        }
        let mut headers = HashMap::new();
        for key in ["retry-after", "content-type", "x-ratelimit-remaining", "x-ratelimit-reset-after", "x-ratelimit-bucket", "x-ratelimit-global", "x-ratelimit-scope"] {
            if let Some(value) = response.headers().get(key).and_then(|h| h.to_str().ok()) {
                headers.insert(key.to_string(), value.to_string());
            }
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network_error)? {
            let limit = if binary { binary_limit } else { 16 * 1024 * 1024 };
            if bytes.len() + chunk.len() > limit { return Err("Sunucu yanıtı boyut sınırını aşıyor.".into()); }
            bytes.extend_from_slice(&chunk);
        }
        if let Some(rate) = rate.as_mut().filter(|_| status == 429) {
            rate.observe(&request.method, &rate_path, status, &rate_headers, &serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null), Instant::now());
        }
        // A complete 429 is a definite rejection. Retry only that response, at most
        // twice, within the same deadline. Never retry network failures or 5xx writes.
        if wait_and_retry && status == 429 && attempt < 2 && rate.as_ref().is_some_and(|rate| rate.delay(&request.method, &rate_path, Instant::now()) < Duration::from_secs(18).saturating_sub(started.elapsed())) { continue; }
        let body = if binary { serde_json::json!(bytes) } else { serde_json::Value::String(String::from_utf8(bytes).map_err(|_| "Sunucu metin yanıtı okunamadı.".to_string())?) };
        return Ok(NativeResponse { status, headers, body });
    }
    unreachable!("The bounded request loop always returns on its final attempt")
}

fn limited_response(delay: Duration) -> NativeResponse {
    let seconds = delay.as_secs_f64().max(0.05);
    NativeResponse { status: 429, headers: HashMap::from([("retry-after".into(), seconds.to_string()), ("content-type".into(), "application/json".into())]),
        body: serde_json::Value::String(serde_json::json!({"message":"Discord bekleme süresi; yeni istek gönderilmedi.","retry_after":seconds,"global":false}).to_string()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn audit_bans_and_soundboard_keep_scope_and_message_preservation(){
        for path in ["audit-logs?limit=100","audit-logs?limit=100&before=200","bans?limit=1000&after=400","bans/400"]{
            let mut r=request(&format!("https://discord.com/api/v10/guilds/100/{path}"),"GET");assert!(validate(&r).is_ok());r.headers.clear();assert!(validate(&r).is_err());
        }
        assert!(validate(&request("https://discord.com/api/v10/guilds/100/audit-logs?limit=1000","GET")).is_err());
        let mut ban=request("https://discord.com/api/v10/guilds/100/bans/400","PUT");ban.body=Some(r#"{"delete_message_seconds":0}"#.into());ban.headers.insert("X-Audit-Log-Reason".into(),"fixture%20reason".into());assert!(validate(&ban).is_ok());
        ban.body=Some(r#"{"delete_message_seconds":3600}"#.into());assert!(validate(&ban).is_err());ban.method="DELETE".into();ban.body=None;assert!(validate(&ban).is_err());
        let mut sound=request("https://discord.com/api/v10/guilds/100/soundboard-sounds","POST");sound.body=Some(r#"{"name":"fixture","sound":"data:audio/mpeg;base64,//sAAA==","volume":1}"#.into());assert!(validate(&sound).is_ok());
        for body in [r#"{"name":"x","sound":"data:audio/mpeg;base64,//sAAA==","volume":1}"#,r#"{"name":"fixture","sound":"data:audio/wav;base64,//sAAA==","volume":1}"#,r#"{"name":"fixture","sound":"data:audio/mpeg;base64,!!!!","volume":1}"#]{sound.body=Some(body.into());assert!(validate(&sound).is_err());}
    }
    #[test]
    fn profile_images_are_public_and_scoped() {
        let base="https://cdn.discordapp.com";
        for path in ["/avatars/100/abababababababababababababababab.png?size=4096","/avatars/100/a_abababababababababababababababab.png?size=64","/icons/100/a_abababababababababababababababab.gif?size=4096","/banners/100/abababababababababababababababab.png?size=4096","/embed/avatars/5.png"] {
            let mut r=request(&format!("{base}{path}"),"GET");r.headers.clear();
            assert!(validate(&r).is_ok(),"{path}");
            r.headers.insert("Authorization".into(),"secret".into());assert!(validate(&r).is_err());
            r.headers.clear();r.method="POST".into();assert!(validate(&r).is_err());
        }
        for path in ["/embed/avatars/6.png","/avatars/100/abababababababababababababababab.png?size=64&extra=1","/banners/100/bad.png?size=4096","/icons/100/abababababababababababababababab.png?size=4096&extra=1"] {
            let mut r=request(&format!("{base}{path}"),"GET");r.headers.clear();assert!(validate(&r).is_err());
        }
    }
    fn request(url: &str, method: &str) -> NativeRequest {
        NativeRequest { url: url.into(), method: method.into(), headers: HashMap::from([("Authorization".into(), "test-only".into())]), body: None }
    }
    #[test]
    fn authenticated_routes_are_scoped() {
        for url in ["https://discord.com/api/v10/users/@me/channels","https://discord.com/api/v10/guilds/1/threads/active","https://discord.com/api/v10/channels/2/threads/archived/public?limit=100&before=2026-11-04T10%3A00%3A00Z"]{assert!(validate(&request(url,"GET")).is_ok());}
        assert!(validate(&request("https://discord.com/api/v10/users/@me", "GET")).is_ok());
        assert!(validate(&request("https://discord.com/api/v10/users/@me/guilds?limit=200&after=123", "GET")).is_ok());
        assert!(validate(&request("https://discord.com/api/v10/guilds/1/members/2/roles/3", "PUT")).is_ok());
        for url in ["http://discord.com/api/v10/users/@me", "https://discord.com.evil.test/api/v10/users/@me", "https://name@discord.com/api/v10/users/@me", "https://discord.com/api/v10/users/@me#fragment", "https://discord.com/api/v10/users/@me/../@me", "https://example.org/"] {
            assert!(validate(&request(url, "GET")).is_err());
        }
        assert!(validate(&request("https://discord.com/api/v10/users/@me", "DELETE")).is_err());
    }

    #[test]
    fn guild_image_search_is_a_bounded_authenticated_read() {
        let url = "https://discord.com/api/v10/guilds/5/messages/search?author_id=123&min_id=10&max_id=1000&has=image&sort_by=timestamp&sort_order=desc&limit=25";
        assert!(validate(&request(url, "GET")).is_ok());
        assert!(validate(&request(url, "POST")).is_err());
        assert!(validate(&request(&url.replace("&min_id=10", ""), "GET")).is_err());
        assert!(validate(&request(&format!("{url}&content=anything"), "GET")).is_err());
        let mut unauthenticated = request(url, "GET");
        unauthenticated.headers.clear();
        assert!(validate(&unauthenticated).is_err());
    }
    #[test]
    fn people_routes_require_credentials_and_keep_role_writes_bodyless() {
        for path in ["users/123", "users/123/profile", "users/123/profile?with_mutual_guilds=false&with_mutual_friends_count=false", "guilds/123", "guilds/123/members?limit=1000", "guilds/123/members?limit=1000&after=456"] {
            let mut req=request(&format!("https://discord.com/api/v10/{path}"),"GET");
            assert!(validate(&req).is_ok()); req.headers.clear(); assert!(validate(&req).is_err());
        }
        for path in ["guilds/123/members?limit=1001", "guilds/123/members?limit=1000&after=0", "users/123?other=1", "users/123/profile?other=1", "users/123/profile?with_mutual_guilds=true&with_mutual_friends_count=false"] {
            assert!(validate(&request(&format!("https://discord.com/api/v10/{path}"),"GET")).is_err());
        }
        let mut relation=request("https://discord.com/api/v10/users/@me/relationships/123","PUT");
        relation.body=Some(r#"{"type":2}"#.into()); assert!(validate(&relation).is_ok());
        relation.headers.clear(); assert!(validate(&relation).is_err());
        let mut invite=request("https://discord.com/api/v10/users/@me/relationships","POST");
        invite.body=Some(r#"{"username":"test","discriminator":null}"#.into()); assert!(validate(&invite).is_ok());
        invite.headers.clear(); assert!(validate(&invite).is_err());
        let mut role=request("https://discord.com/api/v10/guilds/1/members/2/roles/3","PUT");
        role.body=Some("{}".into()); assert!(validate(&role).is_err());
    }
    #[test]
    fn custom_status_cannot_change_other_account_settings() {
        let mut req = request("https://discord.com/api/v10/users/@me/settings", "PATCH");
        for body in [r#"{"custom_status":{"text":"Yerel deneme","emoji_name":"🌿"}}"#, r#"{"custom_status":null}"#] {
            req.body = Some(body.into()); assert!(validate(&req).is_ok());
        }
        for body in [r#"{"status":"online"}"#, r#"{"custom_status":null,"theme":"dark"}"#, r#"{"custom_status":{"text":"x","extra":true}}"#, r#"{"custom_status":{"text":12}}"#, r#"{"custom_status":{"text":""}}"#] {
            req.body = Some(body.into()); assert!(validate(&req).is_err());
        }
        req.body = Some(serde_json::json!({"custom_status":{"text":"x".repeat(129)}}).to_string());
        assert!(validate(&req).is_err());
        req.body = Some(r#"{"custom_status":null}"#.into()); req.headers.clear(); assert!(validate(&req).is_err());
        req.headers.insert("Authorization".into(), "test-only".into());
        req.url.push_str("?other=1"); assert!(validate(&req).is_err());
    }
    #[test]
    fn credentials_cannot_cross_service_boundaries() {
        let mut cdn = request("https://cdn.discordapp.com/emojis/123.gif", "GET");
        assert!(validate(&cdn).is_err());
        cdn.headers.clear();
        assert!(validate(&cdn).is_ok());
        for url in ["https://cdn.discordapp.com/attachments/123/file", "https://cdn.discordapp.com/emojis/123.png?other=1", "https://cdn.discordapp.com.evil.test/emojis/123.png"] {
            cdn.url = url.into(); assert!(validate(&cdn).is_err());
        }
        let req = request("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", "POST");
        assert!(validate(&req).is_err());
        let mut req = request("https://discord.com/api/v10/users/@me", "GET");
        req.headers.insert("Authorization".into(), "bad\r\nInjected: yes".into());
        assert!(validate(&req).is_err());
    }
    #[test]
    fn template_creation_requires_discord_credentials() {
        assert!(validate(&request("https://discord.com/api/v10/users/@me/channels", "POST")).is_ok());
        assert!(validate(&request("https://discord.com/api/v10/channels/123/messages", "POST")).is_ok());
        assert!(validate(&request("https://discord.com/api/v10/guilds/123/emojis", "POST")).is_ok());
        let mut dm=request("https://discord.com/api/v10/channels/123/messages", "POST");dm.headers.clear();assert!(validate(&dm).is_err());
        let mut role = request("https://discord.com/api/v10/guilds/200/roles", "POST");
        role.body = Some(r#"{"name":"Mod","permissions":"0"}"#.into());
        assert!(validate(&role).is_ok());
        role.headers.clear();
        assert!(validate(&role).is_err());
        role.headers.insert("Authorization".into(), "test-only".into());
        role.url = "https://discord.com/api/v10/guilds/200/channels".into();
        assert!(validate(&role).is_ok());
        role.method = "PATCH".into();
        assert!(validate(&role).is_ok());
        role.headers.clear(); assert!(validate(&role).is_err());
        role.url="https://discord.com/api/v10/guilds/200/channels?extra=1".into();assert!(validate(&role).is_err());
    }
    #[test]
    fn attachment_routes_keep_signed_cdn_requests_credential_free(){
        let mut req=request("https://cdn.discordapp.com/attachments/123/456/file.txt?ex=abc&is=def&hm=123abc","GET");
        assert!(validate(&req).is_err());req.headers.clear();assert!(validate(&req).is_ok());
        for url in ["https://cdn.discordapp.com/attachments/123/456/file.txt?ex=a&is=b&hm=c&hm=d","https://cdn.discordapp.com/attachments/123/456/file.txt?other=1","https://cdn.discordapp.com/attachments/123/456/file.txt?ex=a&is=z&hm=c","https://cdn.discordapp.com/attachments/123/456/file.txt#x"]{req.url=url.into();assert!(validate(&req).is_err());}
    }
    #[test]
    #[ignore = "Explicit live connectivity check; uses an invalid test credential, never a user token"]
    fn discord_https_returns_authentication_status() {
        tauri::async_runtime::block_on(async {
            let network = Network::new().expect("HTTPS client initialization");
            let result = execute(request("https://discord.com/api/v10/users/@me", "GET"), &network.0)
                .await.expect("Discord HTTPS connection");
            assert_eq!(result.status, 401);
            let body: serde_json::Value = serde_json::from_str(result.body.as_str().unwrap()).expect("Discord JSON response");
            assert!(body.get("message").is_some());
        });
    }
}
