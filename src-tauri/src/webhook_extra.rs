use crate::{archive_native, network::Network};
use regex::Regex;
use reqwest::{Method, Url};
use serde_json::{json, Value};
use std::{
    sync::LazyLock,
    time::{Duration, Instant},
};
static ENDPOINT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^/api/v10/webhooks/[1-9][0-9]{0,19}/[A-Za-z0-9_.-]+$").unwrap());
fn endpoint(raw: &str, message: &str) -> Result<Url, String> {
    let mut url = Url::parse(raw).map_err(|_| "Webhook adresi geçersiz.")?;
    if url.scheme() != "https"
        || url.host_str() != Some("discord.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || !ENDPOINT.is_match(url.path())
    {
        return Err("Kanonik Discord webhook adresi bekleniyor.".into());
    }
    for (k, v) in url.query_pairs() {
        if k != "wait" && k != "thread_id"
            || k == "thread_id" && crate::archive_index::valid_id(&v).is_err()
        {
            return Err("Webhook parametresi desteklenmiyor.".into());
        }
    }
    if !message.is_empty() {
        crate::archive_index::valid_id(message)?;
        url.set_path(&format!("{}/messages/{message}", url.path()));
    }
    url.query_pairs_mut().append_pair("with_components", "true");
    Ok(url)
}
#[tauri::command]
pub async fn webhook_exchange(
    address: String,
    method: String,
    message: String,
    payload: Value,
    files: Vec<Value>,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    archives: tauri::State<'_, archive_native::Archives>,
) -> Result<Value, String> {
    let _gate = archives.gate.read().await;
    let url = endpoint(&address, &message)?;
    let method = match method.as_str() {
        "GET" if !message.is_empty() => Method::GET,
        "POST" if message.is_empty() => Method::POST,
        "PATCH" if !message.is_empty() => Method::PATCH,
        _ => return Err("Webhook işlemi geçersiz.".into()),
    };
    if files.len() > 10 || payload.to_string().len() > 1024 * 1024 {
        return Err("Webhook dosya veya içerik sınırı aşıldı.".into());
    }
    let mut body = payload;
    if method != Method::GET {
        if !body.is_object() {
            return Err("Webhook içeriği geçersiz.".into());
        }
        for key in body.as_object().unwrap().keys() {
            if ![
                "content",
                "embeds",
                "username",
                "avatar_url",
                "tts",
                "components",
                "flags",
                "attachments",
                "allowed_mentions",
            ]
            .contains(&key.as_str())
            {
                return Err("Webhook alanı desteklenmiyor.".into());
            }
        }
        body["allowed_mentions"] = json!({"parse":[]});
        if body["flags"].as_u64().unwrap_or(0) & 32768 != 0
            && (!files.is_empty()
                || body["content"].is_string()
                || body["embeds"].as_array().is_some_and(|a| !a.is_empty()))
        {
            return Err("Components V2 yalnızca bileşen içerebilir.".into());
        }
    }
    let headers = reqwest::header::HeaderMap::new();
    let queue = crate::rate_limit::account(&headers, &endpoint(&address, "")?)?;
    let started = Instant::now();
    let mut rate = tokio::time::timeout(Duration::from_secs(18), queue.lock())
        .await
        .map_err(|_| "Webhook kuyruğu dolu; istek gönderilmedi.")?;
    let delay = rate.delay(method.as_str(), url.path(), Instant::now());
    if delay >= Duration::from_secs(18).saturating_sub(started.elapsed()) {
        return Ok(json!({"status":429,"retryAfter":delay.as_secs_f64()}));
    }
    tokio::time::sleep(delay).await;
    let mut request = network
        .0
        .request(method.clone(), url.clone())
        .timeout(Duration::from_secs(18).saturating_sub(started.elapsed()));
    if method != Method::GET {
        if files.is_empty() {
            request = request
                .header("content-type", "application/json")
                .body(body.to_string());
        } else {
            let mut form = reqwest::multipart::Form::new();
            let mut attachments = body["attachments"].as_array().cloned().unwrap_or_default();
            let mut total = 0;
            for (i, file) in files.iter().enumerate() {
                let hash = file["hash"].as_str().ok_or("Dosya özeti eksik.")?;
                let name = file["name"]
                    .as_str()
                    .filter(|s| {
                        !s.is_empty() && s.len() < 200 && !s.contains(['\r', '\n', '/', '\\'])
                    })
                    .ok_or("Dosya adı geçersiz.")?;
                let bytes = archive_native::webhook_file(&app, hash)?;
                total += bytes.len();
                if total > 25 * 1024 * 1024 {
                    return Err("Webhook ekleri toplam 25 MiB sınırını aşıyor.".into());
                }
                attachments.push(json!({"id":i,"filename":name}));
                form = form.part(
                    format!("files[{i}]"),
                    reqwest::multipart::Part::bytes(bytes).file_name(name.to_owned()),
                );
            }
            body["attachments"] = json!(attachments);
            form = form.text("payload_json", body.to_string());
            request = request.multipart(form);
        }
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "Webhook sonucu belirsiz; tekrar göndermeden önce kanalı kontrol et.")?;
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let mut bytes = vec![];
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Webhook yanıtı kesildi; kanalı kontrol et.")?
    {
        if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err("Webhook yanıtı çok büyük; kanalı kontrol et.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let result: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    rate.observe(
        method.as_str(),
        url.path(),
        status,
        &headers,
        &result,
        Instant::now(),
    );
    // Return only the message body and a numeric status, never a webhook token or URL.
    Ok(
        json!({"status":status,"retryAfter":result["retry_after"],"message":if(200..300).contains(&status){result}else{Value::Null}}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restrict_endpoint() {
        assert!(endpoint(
            "https://discord.com/api/v10/webhooks/1/secret?wait=true",
            "2"
        )
        .is_ok());
        for u in [
            "http://discord.com/api/v10/webhooks/1/s",
            "https://evil.com/api/v10/webhooks/1/s",
            "https://discord.com/api/v10/webhooks/1/s?bad=true",
            "https://discord.com/api/v10/webhooks/1/s/messages/2",
        ] {
            assert!(endpoint(u, "").is_err());
        }
    }
}
