//! Discord-only download gate. Untrusted bytes never execute or open.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fs, io::{Read, Write}, net::{TcpListener, TcpStream}, path::{Path, PathBuf}, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU64, Ordering}}, time::{Duration, Instant}};
use tauri::{Emitter, Manager};

const PORT: u16 = 48232;
const MAX_FILE: u64 = 650 * 1024 * 1024;
const VT_API: &str = "https://www.virustotal.com/api/v3";
static NEXT: AtomicU64 = AtomicU64::new(1);
#[derive(Clone, Serialize)]
pub struct Item { id: String, name: String, size: u64, phase: String, sha256: String, analysis: String, malicious: u64, suspicious: u64, checked: u64, message: String, auto_checking: bool, report_date: u64, report_source: String }
struct Download { item: Item, url: String, file: Option<PathBuf>, working: bool }
impl Drop for Download { fn drop(&mut self) { if let Some(p) = &self.file { let _ = fs::remove_file(p); } } }
#[derive(Default)]
struct Inner { enabled: bool, key: String, nonce: String, items: HashMap<String, Download>, connected: Option<Instant>, settings_error: Option<String> }
#[derive(Default)]
pub struct DownloadGuard { inner: Arc<Mutex<Inner>>, stop: Arc<AtomicBool>, started: Mutex<bool>, operation: Arc<tokio::sync::Mutex<()>> }
impl Drop for DownloadGuard { fn drop(&mut self) { self.stop.store(true, Ordering::Relaxed); } }
#[derive(Serialize)]
pub struct Status { enabled: bool, connected: bool, key_set: bool, items: Vec<Item>, settings_error: Option<String> }

const SETTINGS_ENTROPY: &[u8] = b"DiscordAsistanStudio.DownloadGuard.v1";

#[derive(Serialize, Deserialize)]
struct Preferences {
    enabled: bool,
    key: String,
}

impl Default for Preferences {
    fn default() -> Self {
        Self { enabled: true, key: String::new() }
    }
}

fn valid_key(key: &str) -> bool {
    key.is_empty() || key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())
}

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|dir| dir.join("download-guard-v1.dat"))
        .map_err(|_| "İndirme korumasının ayar klasörü bulunamadı.".into())
}

fn load_preferences(path: &Path) -> Result<Preferences, String> {
    let mut file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Preferences::default()),
        Err(_) => return Err("İndirme korumasının kayıtlı ayarları okunamadı.".into()),
    };
    let mut encrypted = Vec::new();
    (&mut file).take(16385).read_to_end(&mut encrypted).map_err(|_| "Kayıtlı ayarlar okunamadı.")?;
    let mut plain = crate::vault::protect(&encrypted, false, SETTINGS_ENTROPY)
        .map_err(|_| "İndirme korumasının kayıtlı ayarları çözülemedi. Koruma tercihini ve API anahtarını yeniden kaydet.")?;
    let parsed = serde_json::from_slice::<Preferences>(&plain);
    crate::vault::wipe(&mut plain);
    let settings = parsed.map_err(|_| "İndirme korumasının kayıtlı ayarları geçersiz.")?;
    if !valid_key(&settings.key) { return Err("Kayıtlı VirusTotal API anahtarı geçersiz.".into()); }
    Ok(settings)
}

fn save_preferences(path: &Path, settings: &Preferences) -> Result<(), String> {
    let dir = path.parent().ok_or("İndirme korumasının ayar klasörü bulunamadı.")?;
    fs::create_dir_all(dir).map_err(|_| "İndirme korumasının ayar klasörü oluşturulamadı.")?;
    let mut plain = serde_json::to_vec(settings).map_err(|_| "İndirme korumasının ayarları hazırlanamadı.")?;
    let encrypted = crate::vault::protect(&plain, true, SETTINGS_ENTROPY);
    crate::vault::wipe(&mut plain);
    let encrypted = encrypted.map_err(|_| "Windows, indirme korumasının ayarlarını şifreleyemedi.")?;
    let temporary = dir.join(format!("download-guard-{}-{}.tmp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temporary)
        .map_err(|_| "İndirme korumasının ayar dosyası oluşturulamadı.")?;
    let written = file.write_all(&encrypted).and_then(|_| file.sync_all());
    drop(file);
    if written.and_then(|_| fs::rename(&temporary, path)).is_err() {
        let _ = fs::remove_file(&temporary);
        return Err("İndirme korumasının ayarları kaydedilemedi.".into());
    }
    Ok(())
}

fn attachment(raw: &str) -> Result<reqwest::Url, String> {
    let u = reqwest::Url::parse(raw).map_err(|_| "Discord dosya bağlantısı geçersiz.")?;
    let parts: Vec<_> = u.path().split('/').collect();
    if raw.len() > 4096 || u.scheme() != "https" || !matches!(u.host_str(), Some("cdn.discordapp.com" | "media.discordapp.net")) || u.port().is_some_and(|p| p != 443) || !u.username().is_empty() || u.password().is_some() || u.fragment().is_some()
        || parts.len() != 5 || parts[1] != "attachments" || !parts[2..4].iter().all(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())) || parts[4].is_empty() { return Err("Yalnız Discord CDN dosya ekleri kabul edilir.".into()); }
    Ok(u)
}
fn filename(url: &reqwest::Url) -> String {
    // Percent decoding through URL form decoding, then remove path/control characters.
    let encoded = url.path_segments().and_then(|mut s| s.next_back()).unwrap_or("dosya.bin").replace('+', "%2B");
    let decoded = reqwest::Url::parse(&format!("https://localhost/?name={encoded}")).ok().and_then(|u| u.query_pairs().next().map(|(_, v)| v.into_owned())).unwrap_or(encoded);
    let name: String = decoded.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c }).take(180).collect();
    let name = name.trim_matches([' ', '.']);
    if name.is_empty() { "dosya.bin".into() } else { name.into() }
}
fn capture(inner: &Mutex<Inner>, url: &str) -> Result<String, String> {
    let parsed = attachment(url)?;
    let mut d = inner.lock().map_err(|_| "Koruma kilidi açılamadı.")?;
    if !d.enabled { return Err("İndirme koruması kapalı.".into()); }
    if d.items.len() >= 32 { return Err("İndirme kuyruğu dolu. Tamamlanan kayıtları kaldırın.".into()); }
    if let Some(found) = d.items.values().find(|x| x.url == url && !matches!(x.item.phase.as_str(), "saved" | "cancelled")) { return Ok(found.item.id.clone()); }
    let id = NEXT.fetch_add(1, Ordering::Relaxed).to_string();
    d.items.insert(id.clone(), Download { url: url.into(), file: None, working: false, item: Item { id: id.clone(), name: filename(&parsed), size: 0, phase: "pending".into(), sha256: String::new(), analysis: String::new(), malicious: 0, suspicious: 0, checked: 0, message: String::new(), auto_checking: false, report_date: 0, report_source: String::new() } });
    Ok(id)
}
fn status(inner: &Mutex<Inner>) -> Result<Status, String> {
    let d = inner.lock().map_err(|_| "Koruma kilidi açılamadı.")?;
    let mut items: Vec<_> = d.items.values().map(|x| x.item.clone()).collect();
    items.sort_by_key(|x| std::cmp::Reverse(x.id.parse::<u64>().unwrap_or(0)));
    Ok(Status { enabled: d.enabled, key_set: !d.key.is_empty(), connected: d.connected.is_some_and(|t| t.elapsed() < Duration::from_secs(6)), items, settings_error: d.settings_error.clone() })
}
// The bridge is native-only: browser Origins and DNS-rebinding Host values are rejected.
fn handle(stream: &mut TcpStream, inner: &Mutex<Inner>, app: &tauri::AppHandle) -> Result<(), String> {
    stream.set_nonblocking(false).map_err(|e| e.to_string())?;
    stream.set_read_timeout(Some(Duration::from_millis(300))).map_err(|e| e.to_string())?;
    stream.set_write_timeout(Some(Duration::from_secs(1))).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(2);
    let mut bytes = Vec::new();
    let mut headers = HashMap::new();
    let (method, path, end, length) = loop {
        if Instant::now() >= deadline || bytes.len() > 8192 { return Err("Bridge request too large/slow".into()); }
        let mut b = [0; 1024];
        let n = stream.read(&mut b).map_err(|e| e.to_string())?;
        if n == 0 { return Err("Bridge closed".into()); }
        bytes.extend_from_slice(&b[..n]);
        if let Some(i) = bytes.windows(4).position(|x| x == b"\r\n\r\n") {
            let header = std::str::from_utf8(&bytes[..i]).map_err(|e| e.to_string())?;
            let mut lines = header.split("\r\n");
            let first: Vec<_> = lines.next().unwrap_or("").split(' ').collect();
            if first.len() != 3 || first[2] != "HTTP/1.1" { return Err("Invalid HTTP".into()); }
            for line in lines { let (k,v) = line.split_once(':').ok_or("Invalid header")?; if headers.insert(k.to_ascii_lowercase(),v.trim().to_string()).is_some() { return Err("Duplicate header".into()); } }
            let length = headers.get("content-length").map(|s| s.parse::<usize>()).transpose().map_err(|_| "Invalid length")?.unwrap_or(0);
            if length > 6144 || headers.contains_key("transfer-encoding") { return Err("Invalid body".into()); }
            break (first[0].to_string(), first[1].to_string(), i+4, length);
        }
    };
    while bytes.len() < end + length {
        if Instant::now() >= deadline { return Err("Bridge timeout".into()); }
        let mut b = [0; 1024]; let n = stream.read(&mut b).map_err(|e| e.to_string())?;
        if n == 0 { return Err("Bridge closed".into()); } bytes.extend_from_slice(&b[..n]);
    }
    let (code, body) = if headers.get("host").map(String::as_str) != Some("127.0.0.1:48232") || headers.contains_key("origin") { (403, json!({"error":"native_only"})) }
    else if method == "GET" && path == "/health" {
        let mut d = inner.lock().map_err(|_| "Lock")?;
        d.connected = Some(Instant::now());
        (200, json!({"app":"DiscordAsistanDownloadGuard","enabled":d.enabled,"nonce":d.nonce}))
    } else if method == "POST" && path == "/capture" && headers.get("content-type").is_some_and(|x| x == "application/json") {
        let v: Value = serde_json::from_slice(&bytes[end..end+length]).map_err(|_| "Invalid JSON")?;
        let valid = { let d = inner.lock().map_err(|_| "Lock")?; !d.nonce.is_empty() && v["nonce"].as_str() == Some(&d.nonce) };
        if !valid { (403, json!({"error":"pairing_required"})) }
        else { match capture(inner, v["url"].as_str().unwrap_or("")) {
            Ok(id) => { let _ = app.emit("download-guard-captured", &id); crate::desktop::show_window(app); (202, json!({"id":id})) },
            Err(e) => (400, json!({"error":e}))
        } }
    } else { (404, json!({"error":"not_found"})) };
    let body = body.to_string();
    write!(stream, "HTTP/1.1 {code} Result\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}", body.len()).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn download_guard_status(state: tauri::State<'_, DownloadGuard>) -> Result<Status, String> { status(&state.inner) }
fn start_listener(app: tauri::AppHandle, state: &DownloadGuard, started: &mut bool) -> Result<(), String> {
    if !*started {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, PORT)).map_err(|_| "48232 bağlantı noktası kullanımda; diğer uygulama penceresini kapatıp yeniden deneyin.")?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let inner = state.inner.clone(); let stop = state.stop.clone();
        std::thread::Builder::new().name("download-guard".into()).spawn(move || {
            while !stop.load(Ordering::Relaxed) { match listener.accept() { Ok((mut s,_)) => { let _ = handle(&mut s, &inner, &app); }, Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(30)), Err(_) => break } }
        }).map_err(|e| e.to_string())?;
        *started = true;
    }
    Ok(())
}

fn apply_preferences(inner: &mut Inner, settings: Preferences) {
    inner.enabled = settings.enabled;
    inner.key = settings.key;
    inner.settings_error = None;
    if inner.nonce.is_empty() {
        inner.nonce = format!("{:x}", Sha256::digest(format!("{:?}-{}", std::time::SystemTime::now(), std::process::id())));
    }
}

pub fn restore_preferences(app: &tauri::AppHandle) {
    let state = app.state::<DownloadGuard>();
    match settings_path(app).and_then(|path| load_preferences(&path)) {
        Ok(mut settings) => {
            let startup = if settings.enabled {
                state.started.lock().map_err(|_| "İndirme koruması başlatılamadı.".into())
                    .and_then(|mut started| start_listener(app.clone(), &state, &mut started))
            } else { Ok(()) };
            settings.enabled &= startup.is_ok();
            if let Ok(mut inner) = state.inner.lock() {
                apply_preferences(&mut inner, settings);
                inner.settings_error = startup.err();
            }
        }
        Err(error) => {
            if let Ok(mut inner) = state.inner.lock() { inner.settings_error = Some(error); }
        }
    }
}

#[tauri::command]
pub fn download_guard_configure(app: tauri::AppHandle, state: tauri::State<'_, DownloadGuard>, enabled: bool, api_key: Option<String>) -> Result<Status, String> {
    if api_key.as_deref().is_some_and(|key| !valid_key(key)) {
        return Err("VirusTotal API anahtarı 64 onaltılık karakter olmalı.".into());
    }
    let mut started = state.started.lock().map_err(|_| "Lock")?;
    if enabled { start_listener(app.clone(), &state, &mut started)?; }
    {
        let mut inner = state.inner.lock().map_err(|_| "Lock")?;
        let settings = Preferences { enabled, key: api_key.unwrap_or_else(|| inner.key.clone()) };
        save_preferences(&settings_path(&app)?, &settings)?;
        apply_preferences(&mut inner, settings);
    }
    status(&state.inner)
}
fn client() -> Result<reqwest::Client, String> { reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(180)).build().map_err(|e| e.to_string()) }
async fn json_response(response: reqwest::Response) -> Result<Value, String> {
    let code = response.status();
    if !code.is_success() { return Err(match code.as_u16() { 401 | 403 => "VirusTotal API anahtarı veya erişim izni geçersiz.".into(), 429 => "VirusTotal istek kotası doldu. Bir süre sonra tekrar deneyin.".into(), _ => format!("VirusTotal isteği başarısız (HTTP {}).", code.as_u16()) }); }
    let mut response = response; let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "VirusTotal yanıtı okunamadı.")? { if bytes.len() + chunk.len() > 4 * 1024 * 1024 { return Err("VirusTotal yanıtı çok büyük.".into()); } bytes.extend_from_slice(&chunk); }
    serde_json::from_slice(&bytes).map_err(|_| "VirusTotal yanıtı geçersiz.".into())
}
fn report(v: &Value) -> Result<(String,u64,u64,u64), String> {
    match v["data"]["attributes"]["status"].as_str() {
        Some("queued"|"in-progress") => return Ok(("waiting".into(),0,0,0)),
        Some("completed") => {},
        _ => return Err("VirusTotal analiz durumu geçersiz.".into())
    }
    report_stats(&v["data"]["attributes"]["stats"])
}
fn report_stats(s: &Value) -> Result<(String,u64,u64,u64), String> {
    let malicious = s["malicious"].as_u64().ok_or("Analiz istatistikleri eksik.")?;
    let suspicious = s["suspicious"].as_u64().ok_or("Analiz istatistikleri eksik.")?;
    let checked = [malicious,suspicious,s["harmless"].as_u64().ok_or("Analiz istatistikleri eksik.")?,s["undetected"].as_u64().ok_or("Analiz istatistikleri eksik.")?].into_iter().try_fold(0u64,|sum,n|sum.checked_add(n).ok_or("Analiz sayaçları geçersiz."))?;
    let failed = ["timeout","failure","confirmed-timeout"].iter().any(|k|s[*k].as_u64().unwrap_or(0)>0);
    Ok((if malicious > 0 || suspicious > 0 { "risky" } else if checked == 0 || failed { "inconclusive" } else { "clean" }.into(),malicious,suspicious,checked))
}
struct ScanReport { result: (String,u64,u64,u64), date: u64, source: &'static str }
fn file_report(v: &Value, sha256: &str) -> Result<Option<ScanReport>, String> {
    if v["data"]["id"].as_str()!=Some(sha256) || v["data"]["type"]!="file" { return Err("VirusTotal dosya raporu taranan dosyayla eşleşmiyor.".into()); }
    let attrs=&v["data"]["attributes"];
    let Some(date)=attrs["last_analysis_date"].as_u64().filter(|x|*x>0) else { return Ok(None); };
    if attrs["last_analysis_stats"].is_null() { return Ok(None); }
    Ok(Some(ScanReport { result: report_stats(&attrs["last_analysis_stats"])? , date, source:"file" }))
}
async fn lookup_report(http: &reqwest::Client, api: &str, key: &str, sha256: &str) -> Result<Option<ScanReport>, String> {
    let response=http.get(format!("{api}/files/{sha256}")).header("x-apikey",key).send().await.map_err(|_|"VirusTotal dosya raporu alınamadı. Yeniden kontrol edin.")?;
    if response.status()==reqwest::StatusCode::NOT_FOUND { return Ok(None); }
    file_report(&json_response(response).await?,sha256)
}
async fn query_report(http: &reqwest::Client, api: &str, key: &str, analysis: &str, sha256: &str) -> Result<Option<ScanReport>, String> {
    let response=http.get(format!("{api}/analyses/{analysis}")).header("x-apikey",key).send().await.map_err(|_|"VirusTotal sonucu alınamadı. Yeniden kontrol edin.")?;
    if response.status()!=reqwest::StatusCode::NOT_FOUND {
        let v=json_response(response).await?;
        let result=report(&v)?;
        if result.0!="waiting" { return Ok(Some(ScanReport {result,date:v["data"]["attributes"]["date"].as_u64().unwrap_or(0),source:"analysis"})); }
    }
    // A queued/re-uploaded analysis can coexist with a ready file report.
    lookup_report(http,api,key,sha256).await
}
fn apply_report(item: &mut Item, report: ScanReport) {
    (item.phase,item.malicious,item.suspicious,item.checked)=report.result;
    item.report_date=report.date;item.report_source=report.source.into();item.auto_checking=false;item.message.clear();
}
async fn refresh_report(inner: &Mutex<Inner>, http: &reqwest::Client, api: &str, id: &str) -> Result<bool, String> {
    let (key,analysis,sha256)={let d=inner.lock().map_err(|_|"Lock")?;let x=d.items.get(id).ok_or("İndirme bulunamadı.")?;
        if x.item.phase!="waiting" {return Ok(true);} (d.key.clone(),x.item.analysis.clone(),x.item.sha256.clone())};
    let result=query_report(http,api,&key,&analysis,&sha256).await;
    let mut d=inner.lock().map_err(|_|"Lock")?;let x=d.items.get_mut(id).ok_or("İndirme bulunamadı.")?;
    if x.item.phase!="waiting" {return Ok(true);}
    match result {
        Ok(Some(report))=>{apply_report(&mut x.item,report);Ok(true)},
        Ok(None)=>{x.item.message.clear();Ok(false)},
        Err(error)=>{x.item.message=error.clone();Err(error)}
    }
}
struct ReportPolling { inner: Arc<Mutex<Inner>>, stop: Arc<AtomicBool>, operation: Arc<tokio::sync::Mutex<()>> }
impl ReportPolling {
    fn new(state: &DownloadGuard) -> Self {Self {inner:state.inner.clone(),stop:state.stop.clone(),operation:state.operation.clone()}}
}
async fn poll_reports(state: &ReportPolling, id: &str, api: &str, interval: Duration, attempts: usize) {
    let http=match client() {Ok(http)=>http,Err(_)=>return};
    for _ in 0..attempts {
        tokio::time::sleep(interval).await;
        if state.stop.load(Ordering::Relaxed) {return;}
        let _operation=state.operation.lock().await;
        let pending=state.inner.lock().ok().is_some_and(|d|d.items.get(id).is_some_and(|x|x.item.phase=="waiting"&&x.item.auto_checking));
        if !pending {return;}
        if matches!(refresh_report(&state.inner,&http,api,id).await,Ok(true)) {return;}
    }
    if let Ok(mut d)=state.inner.lock() {if let Some(x)=d.items.get_mut(id) {if x.item.phase=="waiting" {
        x.item.auto_checking=false;
        x.item.message="Otomatik kontroller tamamlandı. Sonucu kontrol et ile tekrar sorgulayabilirsiniz.".into();
    }}}
}
fn start_report_polling(state: &DownloadGuard, id: String) {
    // Only shared download data is retained, never a WebView or renderer timer.
    let state=ReportPolling::new(state);
    tauri::async_runtime::spawn(async move {poll_reports(&state,&id,VT_API,Duration::from_secs(60),10).await;});
}
fn update(state: &DownloadGuard, id: &str, f: impl FnOnce(&mut Download)) -> Result<(), String> { let mut d = state.inner.lock().map_err(|_| "Lock")?; f(d.items.get_mut(id).ok_or("İndirme bulunamadı.")?); Ok(()) }
fn save_file(source: &std::path::Path, target: &std::path::Path) -> Result<(), String> {
    // Commit only a complete file; a failed copy must preserve an existing destination.
    struct Temporary(PathBuf);
    impl Drop for Temporary { fn drop(&mut self) { let _=fs::remove_file(&self.0); } }
    let stamp=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let temporary_path=target.with_file_name(format!(".studio-download-{}-{stamp}.tmp",std::process::id()));
    let mut input=fs::File::open(source).map_err(|_| "Geçici dosya okunamadı.")?;
    let mut output=fs::OpenOptions::new().write(true).create_new(true).open(&temporary_path).map_err(|_| "Kayıt dosyası oluşturulamadı. Başka bir konum deneyin.")?;
    let temporary=Temporary(temporary_path);
    std::io::copy(&mut input,&mut output).map_err(|_| "Dosya kaydedilemedi. Disk alanını kontrol edin.")?;
    output.sync_all().map_err(|_| "Dosya kaydı tamamlanamadı.")?;
    drop(output);
    #[cfg(windows)] {
        let mut zone=fs::File::create(format!("{}:Zone.Identifier",temporary.0.display())).map_err(|_| "Windows kaynak bilgisi yazılamadı. NTFS bir konum seçin.")?;
        zone.write_all(b"[ZoneTransfer]\r\nZoneId=3\r\n").map_err(|e| e.to_string())?;
    }
    fs::rename(&temporary.0,target).map_err(|_| "Dosya yerine taşınamadı. Hedef dosyayı kapatıp yeniden deneyin.".to_string())
}
async fn fetch_file(app: &tauri::AppHandle, state: &DownloadGuard, id: &str) -> Result<PathBuf, String> {
    let (url, existing) = { let d = state.inner.lock().map_err(|_| "Lock")?; let x = d.items.get(id).ok_or("İndirme bulunamadı.")?; (x.url.clone(), x.file.clone()) };
    if let Some(path) = existing { return Ok(path); }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("download-guard");
    fs::create_dir_all(&dir).map_err(|_| "Geçici dosya alanı açılamadı.")?;
    let path = dir.join(format!("{}-{id}.part", std::process::id()));
    let mut file = fs::OpenOptions::new().create_new(true).write(true).open(&path).map_err(|_| "Geçici dosya oluşturulamadı.")?;
    update(state,id,|x| { x.file=Some(path.clone()); x.item.phase="fetching".into(); })?;
    let mut response = client()?.get(attachment(&url)?).send().await.map_err(|_| "Discord dosyasına ulaşılamadı. Bağlantı süresi dolmuş olabilir.")?;
    if !response.status().is_success() { return Err(format!("Discord dosyası alınamadı (HTTP {}). Mesajdan tekrar indirin.",response.status().as_u16())); }
    if response.content_length().is_some_and(|n| n > MAX_FILE) { return Err("Dosya 650 MB sınırını aşıyor.".into()); }
    let mut size=0; let mut hash=Sha256::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Dosya aktarımı kesildi.")? {
        size += chunk.len() as u64; if size > MAX_FILE { return Err("Dosya 650 MB sınırını aşıyor.".into()); }
        hash.update(&chunk); file.write_all(&chunk).map_err(|_| "Geçici dosya yazılamadı.")?;
    }
    file.sync_all().map_err(|_| "Geçici dosya tamamlanamadı.")?;
    update(state,id,|x| { x.item.size=size; x.item.sha256=format!("{:x}",hash.finalize()); })?;
    Ok(path)
}
#[derive(Deserialize)]
#[serde(rename_all="lowercase")]
pub enum Action { Scan, Poll, Save, Cancel, Remove }
#[tauri::command]
pub async fn download_guard_action(app: tauri::AppHandle, window: tauri::WebviewWindow, state: tauri::State<'_, DownloadGuard>, id: String, action: Action, language: Option<String>) -> Result<Status, String> {
    // Serialize operations: a save can never race a scan or remove the bytes under it.
    let _operation = state.operation.lock().await;
    let key = { let mut d = state.inner.lock().map_err(|_| "Lock")?; let key=d.key.clone(); let x=d.items.get_mut(&id).ok_or("İndirme bulunamadı.")?;
        if matches!(action,Action::Remove) { if !matches!(x.item.phase.as_str(),"saved"|"cancelled") { return Err("Önce indirmeyi iptal edin.".into()); } d.items.remove(&id); drop(d); return status(&state.inner); }
        if matches!(action,Action::Cancel) { x.file.take().map(fs::remove_file); x.item.phase="cancelled".into(); x.item.auto_checking=false; drop(d); return status(&state.inner); }
        if matches!(x.item.phase.as_str(),"saved"|"cancelled") { return Err("İndirme zaten kapatıldı.".into()); }
        if matches!(action,Action::Scan|Action::Poll) && key.is_empty() { return Err("Önce VirusTotal API anahtarınızı ekleyin.".into()); }
        if matches!(action,Action::Scan) && x.item.phase=="waiting" {return Err("Analiz zaten gönderildi. Sonucu kontrol et ile devam edin.".into());}
        if matches!(action,Action::Poll) {
            if x.item.analysis.is_empty() || !matches!(x.item.phase.as_str(),"waiting"|"error") {return Err("Bekleyen analiz yok.".into());}
            x.item.phase="waiting".into();
        }
        x.working=true; x.item.message.clear(); key
    };
    let result: Result<(),String> = async {
        match action {
            Action::Scan => {
                let path=fetch_file(&app,&state,&id).await?;
                update(&state,&id,|x| { x.item.phase="checking".into(); x.item.analysis.clear(); x.item.malicious=0; x.item.suspicious=0; x.item.checked=0; x.item.report_date=0; x.item.report_source.clear(); x.item.auto_checking=false; })?;
                let size=fs::metadata(&path).map_err(|e| e.to_string())?.len();
                let http=client()?;
                let sha256={let d=state.inner.lock().map_err(|_|"Lock")?;d.items[&id].item.sha256.clone()};
                if let Some(report)=lookup_report(&http,VT_API,&key,&sha256).await? {
                    update(&state,&id,|x|apply_report(&mut x.item,report))?;
                    return Ok(());
                }
                update(&state,&id,|x|x.item.phase="uploading".into())?;
                let upload=if size > 32 * 1024 * 1024 {
                    let response=http.get("https://www.virustotal.com/api/v3/files/upload_url").header("x-apikey",&key).send().await.map_err(|_| "VirusTotal yükleme adresi alınamadı.")?;
                    let v=json_response(response).await?;
                    let url=reqwest::Url::parse(v["data"].as_str().ok_or("Yükleme adresi eksik.")?).map_err(|_| "Yükleme adresi geçersiz.")?;
                    if url.scheme()!="https" || url.host_str()!=Some("www.virustotal.com") || !url.username().is_empty() || url.password().is_some() || url.port().is_some_and(|p|p!=443) || !url.path().starts_with("/_ah/upload/") { return Err("VirusTotal yükleme adresi doğrulanamadı.".into()); }
                    url
                } else { reqwest::Url::parse("https://www.virustotal.com/api/v3/files").unwrap() };
                let name={ let d=state.inner.lock().map_err(|_| "Lock")?; d.items[&id].item.name.clone() };
                let part=reqwest::multipart::Part::file(path).await.map_err(|_| "Tarama dosyası okunamadı.")?.file_name(name);
                let response=http.post(upload).header("x-apikey",&key).multipart(reqwest::multipart::Form::new().part("file",part)).send().await.map_err(|_| "VirusTotal yüklemesi tamamlanamadı. Yeniden deneyin.")?;
                let v=json_response(response).await?;
                let analysis=v["data"]["id"].as_str().filter(|s| !s.is_empty() && s.len()<512 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_=+".contains(&b))).ok_or("VirusTotal analiz kimliği geçersiz.")?;
                update(&state,&id,|x| { x.item.analysis=analysis.into(); x.item.phase="waiting".into(); x.item.auto_checking=true; })?;
                start_report_polling(&state,id.clone());
            },
            Action::Poll => {
                refresh_report(&state.inner,&client()?,VT_API,&id).await?;
            },
            Action::Save => {
                let name={ let d=state.inner.lock().map_err(|_| "Lock")?; d.items[&id].item.name.clone() };
                #[cfg(windows)] let owner=window.hwnd().map_err(|e| e.to_string())?.0 as isize;
                #[cfg(not(windows))] let owner={let _=window;0};
                let english = language.as_deref() == Some("en");
                let destination=tauri::async_runtime::spawn_blocking(move || crate::export::choose_path_localized(&name,owner,english)).await.map_err(|e| e.to_string())??;
                if let Some(destination)=destination {
                    let path=fetch_file(&app,&state,&id).await?;
                    // Save the exact staged bytes whose SHA256 was scanned, never fetch again.
                    let source=path.clone(); let target=destination.clone();
                    tauri::async_runtime::spawn_blocking(move || save_file(&source,&target)).await.map_err(|e| e.to_string())??;
                    update(&state,&id,|x| { x.file.take().map(fs::remove_file); x.item.phase="saved".into(); })?;
                }
            },
            _ => unreachable!()
        } Ok(())
    }.await;
    update(&state,&id,|x| { x.working=false; if let Err(e)=&result { if !matches!(action,Action::Poll) {x.item.phase="error".into();x.item.auto_checking=false;} x.item.message=e.clone(); if x.item.sha256.is_empty() { x.file.take().map(fs::remove_file); } } })?;
    status(&state.inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn guard_preferences_restore_and_replace_an_encrypted_key() {
        let path = std::env::temp_dir().join(format!("studio-guard-settings-{}-{}.dat", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        struct Cleanup(PathBuf);
        impl Drop for Cleanup { fn drop(&mut self) { let _ = fs::remove_file(&self.0); } }
        let _cleanup = Cleanup(path.clone());
        assert!(load_preferences(&path).unwrap().enabled);

        let original = Preferences { enabled: true, key: "abcd".repeat(16) };
        save_preferences(&path, &original).unwrap();
        let encrypted = fs::read(&path).unwrap();
        assert!(!encrypted.windows(64).any(|window| window == original.key.as_bytes()));
        let restored = Mutex::new(Inner::default());
        apply_preferences(&mut restored.lock().unwrap(), load_preferences(&path).unwrap());
        let public_status = serde_json::to_value(status(&restored).unwrap()).unwrap();
        assert_eq!(public_status["enabled"], true);
        assert_eq!(public_status["key_set"], true);
        assert!(!public_status.to_string().contains(&original.key));

        let updated = Preferences { enabled: false, key: "4567".repeat(16) };
        save_preferences(&path, &updated).unwrap();
        let loaded = load_preferences(&path).unwrap();
        assert!(!loaded.enabled);
        assert_eq!(loaded.key, updated.key);
    }
    fn stats(malicious: u64) -> Value {json!({"malicious":malicious,"suspicious":0,"harmless":0,"undetected":60,"failure":0,"timeout":0})}
    fn file_fixture(hash: &str, malicious: u64) -> Value {json!({"data":{"id":hash,"type":"file","attributes":{"last_analysis_date":1795000000u64,"last_analysis_stats":stats(malicious)}}})}
    fn mock_api(responses: Vec<(u16,Value)>) -> (String,Arc<Mutex<Vec<String>>>,std::thread::JoinHandle<()>) {
        let listener=TcpListener::bind((std::net::Ipv4Addr::LOCALHOST,0)).unwrap();listener.set_nonblocking(true).unwrap();
        let address=format!("http://{}",listener.local_addr().unwrap());let calls=Arc::new(Mutex::new(Vec::new()));let recorded=calls.clone();
        let worker=std::thread::spawn(move || {
            for (code,response) in responses {
                let start=Instant::now();let mut stream=loop {match listener.accept() {Ok((s,_))=>break s,Err(e) if e.kind()==std::io::ErrorKind::WouldBlock=>{assert!(start.elapsed()<Duration::from_secs(10),"Expected API request never arrived");std::thread::sleep(Duration::from_millis(5));},Err(e)=>panic!("{e}")}};
                stream.set_nonblocking(false).unwrap();stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
                let mut bytes=Vec::new();while !bytes.windows(4).any(|b|b==b"\r\n\r\n") {let mut b=[0;1024];let n=stream.read(&mut b).unwrap();assert!(n>0);bytes.extend_from_slice(&b[..n]);assert!(bytes.len()<16384);}
                let text=String::from_utf8(bytes).unwrap();assert!(text.to_lowercase().contains("x-apikey: fixture"));
                recorded.lock().unwrap().push(text.lines().next().unwrap().to_string());
                let body=response.to_string();write!(stream,"HTTP/1.1 {code} Result\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
            }
        });(address,calls,worker)
    }
    fn pending_fixture() -> (DownloadGuard,String) {
        let state=DownloadGuard::default();{let mut d=state.inner.lock().unwrap();d.enabled=true;d.key="fixture".into();}
        let id=capture(&state.inner,"https://cdn.discordapp.com/attachments/1/2/test.exe").unwrap();
        update(&state,&id,|x|{x.item.phase="waiting".into();x.item.analysis="analysis-fixture".into();x.item.sha256="a".repeat(64);x.item.auto_checking=true;}).unwrap();(state,id)
    }
    #[test]
    fn existing_file_reports_require_matching_hash_date_and_valid_stats() {
        let hash="a".repeat(64);let mut v=file_fixture(&hash,4);
        let found=file_report(&v,&hash).unwrap().unwrap();assert_eq!(found.result.0,"risky");assert_eq!(found.result.1,4);assert_eq!(found.source,"file");
        assert!(file_report(&v,&"b".repeat(64)).is_err());
        v["data"]["attributes"]["last_analysis_date"]=json!(0);assert!(file_report(&v,&hash).unwrap().is_none());
        v["data"]["attributes"]["last_analysis_date"]=json!(1795000000u64);v["data"]["attributes"]["last_analysis_stats"]=json!({});assert!(file_report(&v,&hash).is_err());
        assert!(report(&json!({"data":{"attributes":{"status":"unknown"}}})).is_err());
    }
    #[tokio::test]
    async fn queued_analysis_resolves_from_ready_file_report() {
        let hash="a".repeat(64);let (api,calls,server)=mock_api(vec![(200,json!({"data":{"attributes":{"status":"queued"}}})),(200,file_fixture(&hash,7))]);
        let result=query_report(&client().unwrap(),&api,"fixture","queued-analysis",&hash).await.unwrap().unwrap();
        assert_eq!(result.result.0,"risky");assert_eq!(result.result.1,7);server.join().unwrap();
        assert!(calls.lock().unwrap()[0].starts_with("GET /analyses/queued-analysis "));assert!(calls.lock().unwrap()[1].starts_with(&format!("GET /files/{hash} ")));
    }
    #[tokio::test]
    async fn completed_analysis_needs_no_extra_file_request_and_unknown_file_stays_pending() {
        let hash="a".repeat(64);let (api,calls,server)=mock_api(vec![(200,json!({"data":{"attributes":{"status":"completed","stats":stats(0)}}}))]);
        let result=query_report(&client().unwrap(),&api,"fixture","complete",&hash).await.unwrap().unwrap();assert_eq!(result.result.0,"clean");server.join().unwrap();assert_eq!(calls.lock().unwrap().len(),1);
        let (api,_,server)=mock_api(vec![(200,json!({"data":{"attributes":{"status":"in-progress"}}})),(404,json!({"error":{"code":"NotFoundError"}}))]);
        assert!(query_report(&client().unwrap(),&api,"fixture","pending",&hash).await.unwrap().is_none());server.join().unwrap();
    }
    #[tokio::test]
    async fn native_polling_recovers_from_quota_without_renderer_or_reupload() {
        let (state,id)=pending_fixture();let (api,calls,server)=mock_api(vec![(429,json!({"error":{"code":"QuotaExceededError"}})),(200,json!({"data":{"attributes":{"status":"queued"}}})),(200,file_fixture(&"a".repeat(64),3))]);
        poll_reports(&ReportPolling::new(&state),&id,&api,Duration::from_millis(1),2).await;
        let s=status(&state.inner).unwrap();assert_eq!(s.items[0].phase,"risky");assert_eq!(s.items[0].malicious,3);assert!(!s.items[0].auto_checking);assert!(s.items[0].message.is_empty());
        server.join().unwrap();assert_eq!(calls.lock().unwrap().len(),3);assert!(calls.lock().unwrap().iter().all(|c|c.starts_with("GET ")));
    }
    #[tokio::test]
    async fn quota_keeps_analysis_id_and_retry_control_available() {
        let (state,id)=pending_fixture();let (api,_,server)=mock_api(vec![(429,json!({"error":{"code":"QuotaExceededError"}}))]);
        assert!(refresh_report(&state.inner,&client().unwrap(),&api,&id).await.is_err());
        let s=status(&state.inner).unwrap();assert_eq!(s.items[0].phase,"waiting");assert_eq!(s.items[0].analysis,"analysis-fixture");assert!(s.items[0].message.contains("kota"));assert_eq!(s.items[0].checked,0);server.join().unwrap();
    }
    #[tokio::test]
    async fn automatic_budget_ends_explicitly_and_cancelled_items_are_not_polled() {
        let (state,id)=pending_fixture();let (api,_,server)=mock_api(vec![(200,json!({"data":{"attributes":{"status":"queued"}}})),(404,json!({"error":{}}))]);
        poll_reports(&ReportPolling::new(&state),&id,&api,Duration::from_millis(1),1).await;server.join().unwrap();
        let s=status(&state.inner).unwrap();assert_eq!(s.items[0].phase,"waiting");assert!(!s.items[0].auto_checking);assert!(s.items[0].message.contains("Otomatik kontroller tamamlandı"));
        update(&state,&id,|x|x.item.phase="cancelled".into()).unwrap();
        poll_reports(&ReportPolling::new(&state),&id,"http://127.0.0.1:1",Duration::from_millis(1),1).await;assert_eq!(status(&state.inner).unwrap().items[0].phase,"cancelled");
    }
    #[test] fn only_discord_attachments() { for u in ["http://cdn.discordapp.com/attachments/1/2/a", "https://cdn.discordapp.com.evil.test/attachments/1/2/a", "https://cdn.discordapp.com/avatars/1/2/a", "https://u@cdn.discordapp.com/attachments/1/2/a", "https://cdn.discordapp.com:8080/attachments/1/2/a", "https://cdn.discordapp.com/attachments/../secret", "https://127.0.0.1/attachments/1/2/a"] { assert!(attachment(u).is_err(),"{u}"); } assert!(attachment("https://cdn.discordapp.com/attachments/123/456/a.zip?ex=abc&hm=def").is_ok()); }
    #[test] fn never_clean_without_completed_evidence() { for (stats,expected) in [(json!({"malicious":1,"suspicious":0,"harmless":0,"undetected":20}),"risky"),(json!({"malicious":0,"suspicious":1,"harmless":0,"undetected":20}),"risky"),(json!({"malicious":0,"suspicious":0,"harmless":0,"undetected":20}),"clean"),(json!({"malicious":0,"suspicious":0,"harmless":0,"undetected":0}),"inconclusive"),(json!({"malicious":0,"suspicious":0,"harmless":0,"undetected":20,"timeout":1}),"inconclusive")] { assert_eq!(report(&json!({"data":{"attributes":{"status":"completed","stats":stats}}})).unwrap().0,expected); } assert!(report(&json!({"data":{"attributes":{"status":"completed"}}})).is_err()); assert_eq!(report(&json!({"data":{"attributes":{"status":"queued"}}})).unwrap().0,"waiting"); }
    #[test] fn capture_requires_enable_and_deduplicates() { let s=Mutex::new(Inner::default()); let url="https://cdn.discordapp.com/attachments/1/2/a.exe"; assert!(capture(&s,url).is_err()); s.lock().unwrap().enabled=true; assert_eq!(capture(&s,url).unwrap(),capture(&s,url).unwrap()); assert_eq!(status(&s).unwrap().items.len(),1); }
    #[test] fn sanitize_filename() { assert_eq!(filename(&attachment("https://cdn.discordapp.com/attachments/1/2/a%2F..%5Cevil.exe").unwrap()),"a_.._evil.exe"); }
    #[test] fn save_preserves_target_on_error_and_commits_exact_scanned_bytes() {
        let root=std::env::temp_dir().join(format!("studio-download-save-{}-{}",std::process::id(),NEXT.fetch_add(1,Ordering::Relaxed)));
        fs::create_dir_all(&root).unwrap(); let source=root.join("scan.part"); let target=root.join("output.txt");
        fs::write(&target,b"original").unwrap(); assert!(save_file(&source,&target).is_err()); assert_eq!(fs::read(&target).unwrap(),b"original");
        fs::write(&source,b"exact scanned bytes\0\xff").unwrap(); save_file(&source,&target).unwrap(); assert_eq!(fs::read(&target).unwrap(),fs::read(&source).unwrap());
        assert_eq!(fs::read_dir(&root).unwrap().count(),2);
        #[cfg(windows)] assert!(fs::read_to_string(format!("{}:Zone.Identifier",target.display())).unwrap().contains("ZoneId=3"));
        fs::remove_file(source).unwrap(); fs::remove_file(target).unwrap(); fs::remove_dir(root).unwrap();
    }
}
