//! Explicit, expiring, single-use loopback login bridge. Credentials stay in memory.
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct PluginLogin(Mutex<Option<Session>>);
struct Session {
    id: String,
    stop: Arc<AtomicBool>,
    data: Arc<Mutex<Data>>,
}
struct Data {
    deadline: Instant,
    token: Option<String>,
    received: bool,
    declined: bool,
    client: String,
}
impl Drop for Session {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Ok(mut d) = self.data.lock() {
            d.token = None;
        }
    }
}
#[derive(Serialize)]
pub struct Status {
    waiting: bool,
    token: Option<String>,
    declined: bool,
}
fn allowed_origin(origin: &str) -> bool {
    matches!(
        origin,
        "https://discord.com" | "https://ptb.discord.com" | "https://canary.discord.com"
    )
}
struct BridgeRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn read_request(stream: &mut TcpStream, body_limit: usize) -> Result<BridgeRequest, ()> {
    stream
        .set_read_timeout(Some(Duration::from_millis(200)))
        .map_err(|_| ())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(1)))
        .map_err(|_| ())?;
    let until = Instant::now() + Duration::from_secs(2);
    let mut bytes = Vec::new();
    let mut end = None;
    let mut headers = HashMap::new();
    let mut method = String::new();
    let mut path = String::new();
    let mut length = 0;
    loop {
        if Instant::now() >= until || bytes.len() > body_limit + 8192 {
            return Err(());
        }
        let mut buffer = [0u8; 1024];
        match stream.read(&mut buffer) {
            Ok(0) => return Err(()),
            Ok(n) => bytes.extend_from_slice(&buffer[..n]),
            Err(e)
                if matches!(
                    e.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                continue
            }
            Err(_) => return Err(()),
        }
        if bytes.len() > body_limit + 8192 || end.is_none() && bytes.len() > 8192 {
            return Err(());
        }
        if end.is_none() {
            if let Some(i) = bytes.windows(4).position(|w| w == b"\r\n\r\n") {
                let text = std::str::from_utf8(&bytes[..i]).map_err(|_| ())?;
                let mut lines = text.split("\r\n");
                let first: Vec<_> = lines.next().ok_or(())?.split(' ').collect();
                if first.len() != 3 || first[2] != "HTTP/1.1" {
                    return Err(());
                }
                method = first[0].into();
                path = first[1].into();
                for line in lines {
                    let (k, v) = line.split_once(':').ok_or(())?;
                    if headers
                        .insert(k.to_ascii_lowercase(), v.trim().to_string())
                        .is_some()
                    {
                        return Err(());
                    }
                }
                if headers.contains_key("transfer-encoding") {
                    return Err(());
                }
                if let Some(v) = headers.get("content-length") {
                    if v.is_empty() || !v.bytes().all(|b| b.is_ascii_digit()) {
                        return Err(());
                    }
                    length = v.parse().map_err(|_| ())?;
                }
                if length > body_limit || method == "POST" && !headers.contains_key("content-length") {
                    return Err(());
                }
                end = Some(i + 4);
            }
        }
        if let Some(e) = end {
            if bytes.len() >= e + length {
                break;
            }
        }
    }
    let offset = end.ok_or(())?;
    Ok(BridgeRequest { method, path, headers, body: bytes[offset..offset + length].to_vec() })
}

fn handle(stream: &mut TcpStream, nonce: &str, data: &Mutex<Data>) -> Result<(), ()> {
    let BridgeRequest { method, path, headers, body } = read_request(stream, 4096)?;
    let origin = headers.get("origin").map(String::as_str).unwrap_or("");
    let mut d = data.lock().map_err(|_| ())?;
    let (code, body) = if headers.get("host").map(String::as_str) != Some("127.0.0.1:48231")
        || !origin.is_empty() && !allowed_origin(origin)
    {
        (403, json!({"error":"origin_or_host_denied"}))
    } else if Instant::now() >= d.deadline {
        d.token = None;
        (410, json!({"error":"expired"}))
    } else if !matches!(path.as_str(), "/health" | "/auth" | "/decline") {
        (404, json!({}))
    } else if method == "OPTIONS" {
        (204, json!(null))
    } else if method == "GET" && path == "/health" {
        (
            200,
            json!({"app":"DiscordAsistan","version":2,"nonce":nonce,"automatic":false,"tasks":[],
                "prompt":true,"waiting":!d.received && !d.declined,"client":d.client,
                "expires_in":d.deadline.saturating_duration_since(Instant::now()).as_secs()}),
        )
    } else if method == "POST" && matches!(path.as_str(), "/auth" | "/decline") {
        if d.received || d.declined {
            (409, json!({"error":"already_received"}))
        } else if !headers
            .get("content-type")
            .is_some_and(|v| v.split(';').next() == Some("application/json"))
        {
            (415, json!({}))
        } else {
            let v: Value = serde_json::from_slice(&body).map_err(|_| ())?;
            let token = v["token"].as_str().unwrap_or("");
            if v["nonce"].as_str() != Some(nonce) || v["automatic"] == true {
                (403, json!({"error":"pairing_required"}))
            } else if path == "/decline" {
                d.declined = true;
                (202, json!({"status":"declined"}))
            } else if !(20..=2048).contains(&token.len())
                || !token.bytes().all(|b| (33..=126).contains(&b))
            {
                (400, json!({"error":"invalid_token"}))
            } else {
                d.token = Some(token.into());
                d.received = true;
                (202, json!({"status":"received"}))
            }
        }
    } else {
        (405, json!({}))
    };
    drop(d);
    let body = if code == 204 {
        String::new()
    } else {
        body.to_string()
    };
    let cors = if allowed_origin(origin) {
        format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\n")
    } else {
        String::new()
    };
    write!(stream,"HTTP/1.1 {code} Result\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\n{cors}Content-Length: {}\r\n\r\n{body}",body.len()).map_err(|_|())
}

#[tauri::command]
pub async fn plugin_online_members(request: String) -> Result<String, String> {
    if request.len() > 4096 || !valid_envelope(&request) {
        return Err("Üye listesi isteği geçersiz.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let listener = TcpListener::bind("127.0.0.1:48233")
            .map_err(|_| "Üye listesi bağlantısı şu anda kullanımda.")?;
        listener.set_nonblocking(true).map_err(|_| "Eklenti bağlantısı açılamadı.")?;
        let deadline = Instant::now() + Duration::from_secs(12);
        while Instant::now() < deadline {
            let mut stream = match listener.accept() {
                Ok((stream, _)) => stream,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25));
                    continue;
                }
                Err(_) => return Err("Eklenti bağlantısı kesildi.".into()),
            };
            let Ok(incoming) = read_request(&mut stream, 4_000_000) else { continue; };
            if incoming.headers.get("host").map(String::as_str) != Some("127.0.0.1:48233")
                || incoming.headers.contains_key("origin") || incoming.path != "/online-members" {
                continue;
            }
            if incoming.method == "GET" && incoming.body.is_empty() {
                let _ = write!(stream, "HTTP/1.1 200 OK\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: {}\r\n\r\n{request}", request.len());
            } else if incoming.method == "POST" {
                if let Ok(response) = String::from_utf8(incoming.body) {
                    if valid_envelope(&response) {
                        let _ = stream.write_all(b"HTTP/1.1 202 Accepted\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
                        return Ok(response);
                    }
                }
            }
        }
        Err("Discord’dan yanıt alınamadı. Discord’un açık, eklentinin güncel ve hesabın Studio ile aynı olduğundan emin ol.".into())
    }).await.map_err(|_| "Üye listesi bağlantısı tamamlanamadı.")?
}

fn valid_envelope(value: &str) -> bool {
    value.split_once('.').is_some_and(|(iv, payload)| {
        iv.len() == 16 && !payload.is_empty()
            && iv.bytes().chain(payload.bytes()).all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
    })
}
fn begin(state: &PluginLogin, nonce: String, client: String) -> Result<(), String> {
    if !matches!(client.as_str(), "stable" | "ptb" | "canary") {
        return Err("Discord sürümü geçersiz.".into());
    }
    if nonce.len() != 64 || !nonce.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Bağlantı anahtarı geçersiz.".into());
    }
    let mut current = state.0.lock().map_err(|_| "Bağlantı kilidi açılamadı.")?;
    if current.is_some() {
        return Err("Bir bağlantı zaten bekleniyor. Önce iptal et.".into());
    }
    let listener=TcpListener::bind((std::net::Ipv4Addr::LOCALHOST,48231)).map_err(|_|"48231 bağlantı noktası kullanılıyor. Diğer Studio/V1 penceresindeki eklenti bağlantısını kapat.")?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "Yerel bağlantı başlatılamadı.")?;
    let stop = Arc::new(AtomicBool::new(false));
    let data = Arc::new(Mutex::new(Data {
        deadline: Instant::now() + Duration::from_secs(120),
        token: None,
        received: false,
        declined: false,
        client,
    }));
    let session = Session {
        id: nonce.clone(),
        stop: stop.clone(),
        data: data.clone(),
    };
    std::thread::Builder::new()
        .name("plugin-login".into())
        .spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                if data
                    .lock()
                    .map(|mut d| {
                        if Instant::now() >= d.deadline {
                            d.token = None;
                            true
                        } else {
                            false
                        }
                    })
                    .unwrap_or(true)
                {
                    break;
                }
                match listener.accept() {
                    Ok((mut s, _)) => {
                        let _ = handle(&mut s, &nonce, &data);
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(25))
                    }
                    Err(_) => break,
                }
            }
            stop.store(true, Ordering::SeqCst);
        })
        .map_err(|_| "Bağlantı iş parçacığı başlatılamadı.")?;
    *current = Some(session);
    Ok(())
}
#[tauri::command]
pub fn plugin_login_start(
    state: tauri::State<PluginLogin>,
    nonce: String,
    client: Option<String>,
) -> Result<(), String> {
    begin(&state, nonce, client.unwrap_or_else(|| "stable".into()))
}
#[tauri::command]
pub fn plugin_login_open_discord(client: String) -> Result<(), String> {
    crate::client_tools::client_open(client)
}
#[tauri::command]
pub fn plugin_login_poll(
    state: tauri::State<PluginLogin>,
    nonce: String,
    app: tauri::AppHandle,
) -> Result<Status, String> {
    let mut current = state.0.lock().map_err(|_| "Bağlantı kilidi açılamadı.")?;
    let s = current
        .as_ref()
        .filter(|s| s.id == nonce)
        .ok_or("Bağlantı oturumu kapandı.")?;
    let mut d = s.data.lock().map_err(|_| "Bağlantı okunamadı.")?;
    let expired = Instant::now() >= d.deadline || s.stop.load(Ordering::SeqCst);
    let token = if expired {
        d.token = None;
        None
    } else {
        d.token.take()
    };
    let declined = !expired && d.declined;
    drop(d);
    let waiting = !expired && token.is_none() && !declined;
    if !waiting {
        *current = None;
    }
    if token.is_some() || declined {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
    Ok(Status {
        waiting,
        token,
        declined,
    })
}
#[tauri::command]
pub fn plugin_login_stop(state: tauri::State<PluginLogin>, nonce: String) -> Result<(), String> {
    let mut current = state.0.lock().map_err(|_| "Bağlantı kilidi açılamadı.")?;
    if current.as_ref().is_some_and(|s| s.id == nonce) {
        *current = None;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn accept(listener: &TcpListener) -> TcpStream {
        listener.set_nonblocking(true).unwrap();
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            match listener.accept() {
                Ok((s, _)) => return s,
                Err(e)
                    if e.kind() == std::io::ErrorKind::WouldBlock && Instant::now() < deadline =>
                {
                    std::thread::sleep(Duration::from_millis(10))
                }
                Err(e) => panic!("Loopback test connection unavailable: {e}"),
            }
        }
    }
    fn data() -> Mutex<Data> {
        Mutex::new(Data {
            deadline: Instant::now() + Duration::from_secs(120),
            token: None,
            received: false,
            declined: false,
            client: "stable".into(),
        })
    }
    fn request(
        data: &Mutex<Data>,
        method: &str,
        path: &str,
        origin: &str,
        nonce: &str,
        automatic: bool,
    ) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let body=json!({"token":"fixture-token-never-a-real-credential","nonce":nonce,"automatic":automatic}).to_string();
        let raw=format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:48231\r\nOrigin: {origin}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",body.len());
        let client = std::thread::spawn(move || {
            let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(2)).unwrap();
            s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            s.write_all(raw.as_bytes()).unwrap();
            let mut out = String::new();
            s.read_to_string(&mut out).unwrap();
            out
        });
        let mut stream = accept(&listener);
        let _ = handle(&mut stream, "pairing", data);
        drop(stream);
        client.join().unwrap()
    }
    #[test]
    fn pairing_origin_and_manual_consent_are_required() {
        let d = data();
        assert!(request(
            &d,
            "POST",
            "/auth",
            "https://evil.example",
            "pairing",
            false
        )
        .contains("403"));
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "wrong", false).contains("403")
        );
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "pairing", true).contains("403")
        );
        assert!(d.lock().unwrap().token.is_none());
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "pairing", false).contains("202")
        );
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "pairing", false).contains("409")
        );
        assert!(d.lock().unwrap().token.take().is_some());
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "pairing", false).contains("409")
        );
    }
    #[test]
    fn health_is_legacy_compatible_and_has_no_token() {
        let d = data();
        let result = request(&d, "GET", "/health", "https://ptb.discord.com", "", false);
        assert!(result.contains("200"));
        assert!(result.contains("\"version\":2"));
        assert!(result.contains("\"automatic\":false"));
        assert!(result.contains("\"prompt\":true"));
        assert!(result.contains("\"client\":\"stable\""));
        assert!(result.contains("\"waiting\":true"));
        assert!(!result.contains("fixture-token"));
        assert!(result.contains("Access-Control-Allow-Origin: https://ptb.discord.com"));
        assert!(request(
            &d,
            "POST",
            "/tasks/done",
            "https://discord.com",
            "pairing",
            false
        )
        .contains("404"));
    }
    #[test]
    fn decline_is_paired_terminal_and_does_not_store_a_credential() {
        let d = data();
        assert!(request(
            &d,
            "POST",
            "/decline",
            "https://discord.com",
            "wrong",
            false
        )
        .contains("403"));
        assert!(!d.lock().unwrap().declined);
        assert!(request(
            &d,
            "POST",
            "/decline",
            "https://discord.com",
            "pairing",
            false
        )
        .contains("202"));
        assert!(d.lock().unwrap().declined);
        assert!(d.lock().unwrap().token.is_none());
        let health = request(&d, "GET", "/health", "https://discord.com", "", false);
        assert!(health.contains("\"waiting\":false"));
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "pairing", false).contains("409")
        );
    }
    #[test]
    fn expiry_and_stop_discard_credentials() {
        let d = data();
        {
            let mut state = d.lock().unwrap();
            state.token = Some("secret".into());
            state.deadline = Instant::now() - Duration::from_secs(1);
        }
        assert!(
            request(&d, "POST", "/auth", "https://discord.com", "pairing", false).contains("410")
        );
        assert!(d.lock().unwrap().token.is_none());
        let data = Arc::new(data());
        data.lock().unwrap().token = Some("secret".into());
        let stop = Arc::new(AtomicBool::new(false));
        drop(Session {
            id: "id".into(),
            stop: stop.clone(),
            data: data.clone(),
        });
        assert!(stop.load(Ordering::SeqCst));
        assert!(data.lock().unwrap().token.is_none());
    }
    #[test]
    fn malformed_http_is_rejected() {
        for header in [
            "Content-Length: 0\r\nContent-Length: 1",
            "Transfer-Encoding: chunked",
            "Content-Length: 99999",
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            write!(
                client,
                "POST /auth HTTP/1.1\r\nHost: 127.0.0.1:48231\r\n{header}\r\n\r\n"
            )
            .unwrap();
            let mut server = accept(&listener);
            assert!(handle(&mut server, "pairing", &data()).is_err());
        }
    }
}
