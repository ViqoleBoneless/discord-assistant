//! Portable Windows updates from the repository embedded at build time.
//! Renderer input can approve a version, but cannot choose a URL, hash or executable path.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, io::{Read, Write}, path::{Path, PathBuf}, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use tauri::{Emitter, Manager};

const MAX_EXE: u64 = 256 * 1024 * 1024;
#[derive(Deserialize)]
struct Config { repository: String, #[serde(rename = "assetName")] asset_name: String }
fn config() -> Result<Config, String> {
    let c: Config = serde_json::from_str(include_str!("../../update-config.json")).map_err(|_| "Güncelleme yapılandırması okunamadı.")?;
    let parts: Vec<_> = c.repository.split('/').collect();
    if !c.repository.is_empty() && (parts.len() != 2 || parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || !p.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)))) {
        return Err("Güncelleme deposu kullanıcı/depo biçiminde olmalı.".into());
    }
    if c.asset_name != "DiscordAsistan.exe" { return Err("Güncelleme dosya adı DiscordAsistan.exe olmalı.".into()); }
    Ok(c)
}
fn version(s: &str) -> Option<(u64, u64, u64)> {
    let s = s.strip_prefix('v').unwrap_or(s);
    let parts: Vec<_> = s.split('.').collect();
    if parts.len() != 3 || parts.iter().any(|p| p.is_empty() || (p.len() > 1 && p.starts_with('0')) || !p.bytes().all(|b| b.is_ascii_digit())) { return None; }
    Some((parts[0].parse().ok()?, parts[1].parse().ok()?, parts[2].parse().ok()?))
}
#[derive(Deserialize)]
struct Asset { name: String, browser_download_url: String, size: u64, digest: Option<String> }
#[derive(Deserialize)]
struct Release { tag_name: String, draft: bool, prerelease: bool, #[serde(default)] body: Option<String>, assets: Vec<Asset> }
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Available { version: String, notes: String, bytes: u64, #[serde(skip)] url: String, #[serde(skip)] hash: String }
fn select_release(c: &Config, r: Release, current: &str) -> Result<Option<Available>, String> {
    if r.draft || r.prerelease { return Ok(None); }
    let Some(next) = version(&r.tag_name) else { return Err("Yayın etiketi vMAJOR.MINOR.PATCH biçiminde olmalı.".into()); };
    if next <= version(current).ok_or("Uygulama sürümü okunamadı.")? { return Ok(None); }
    let mut matches = r.assets.into_iter().filter(|a| a.name == c.asset_name);
    let a = matches.next().ok_or("Yeni yayında DiscordAsistan.exe bulunamadı.")?;
    if matches.next().is_some() || !(2..=MAX_EXE).contains(&a.size) { return Err("Yayın dosyası veya boyutu geçersiz.".into()); }
    let expected_url = format!("https://github.com/{}/releases/download/{}/{}", c.repository, r.tag_name, c.asset_name);
    if a.browser_download_url != expected_url { return Err("Güncelleme adresi yayın deposuyla eşleşmiyor.".into()); }
    let hash = a.digest.as_deref().and_then(|s| s.strip_prefix("sha256:")).filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())).ok_or("GitHub yayınının SHA-256 özeti eksik; güncelleme doğrulanamadı.")?.to_ascii_lowercase();
    Ok(Some(Available { version: format!("{}.{}.{}", next.0, next.1, next.2), notes: r.body.unwrap_or_default().chars().take(6000).collect(), bytes: a.size, url: expected_url, hash }))
}
fn trusted_url(url: &reqwest::Url) -> bool {
    url.scheme() == "https" && url.username().is_empty() && url.password().is_none() && url.port().is_none() &&
        matches!(url.host_str(), Some("api.github.com" | "github.com" | "release-assets.githubusercontent.com" | "objects.githubusercontent.com"))
}
fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().user_agent(concat!("DiscordAsistan/", env!("CARGO_PKG_VERSION")))
        .https_only(true).connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(300))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 || !trusted_url(attempt.url()) { attempt.error("Untrusted update redirect") } else { attempt.follow() }
        })).build().map_err(|_| "Güncelleme bağlantısı hazırlanamadı.".into())
}
async fn latest(c: &Config) -> Result<Option<Available>, String> {
    if c.repository.is_empty() { return Ok(None); }
    let mut response = client()?.get(format!("https://api.github.com/repos/{}/releases/latest", c.repository))
        .header("Accept", "application/vnd.github+json").header("X-GitHub-Api-Version", "2022-11-28")
        .timeout(Duration::from_secs(15)).send().await.map_err(|_| "Güncellemeler denetlenemedi. İnternet bağlantını kontrol edip tekrar dene.")?;
    match response.status().as_u16() {
        404 => return Ok(None), // A new public repository may not have a release yet.
        403 | 429 => return Err("GitHub sorgu sınırına ulaşıldı. Daha sonra tekrar dene.".into()),
        200 => (),
        _ => return Err("GitHub güncelleme hizmetine şu an ulaşılamıyor.".into()),
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Yayın bilgisi indirilemedi.")? {
        if body.len() + chunk.len() > 1024 * 1024 { return Err("Yayın yanıtı boyut sınırını aşıyor.".into()); }
        body.extend_from_slice(&chunk);
    }
    let release = serde_json::from_slice(&body).map_err(|_| "GitHub yayın yanıtı okunamadı.")?;
    select_release(c, release, env!("CARGO_PKG_VERSION"))
}
struct Staged { directory: PathBuf, target: PathBuf, release: Available }
impl Drop for Staged { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.directory); } }
#[derive(Default)]
pub struct Updater(tokio::sync::Mutex<Option<Staged>>);
fn result_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|_| "Uygulama veri dizini bulunamadı.")?.join("updates");
    fs::create_dir_all(&root).map_err(|_| "Güncelleme dizini oluşturulamadı.")?;
    Ok(root.join("last-result.json"))
}
#[tauri::command]
pub fn updater_status(app: tauri::AppHandle) -> Result<Value, String> {
    let c = config()?;
    let path = result_path(&app)?;
    let result: Option<Value> = fs::metadata(&path).ok().filter(|m| m.len() < 8192).and_then(|_| fs::read(&path).ok()).and_then(|b| serde_json::from_slice(&b).ok());
    let _ = fs::remove_file(path);
    Ok(json!({"configured":!c.repository.is_empty(),"currentVersion":env!("CARGO_PKG_VERSION"),"repository":c.repository,"lastResult":result}))
}
#[tauri::command]
pub async fn updater_check(state: tauri::State<'_, Updater>) -> Result<Option<Available>, String> {
    let _guard = state.0.try_lock().map_err(|_| "Güncelleme işlemi zaten devam ediyor.")?;
    latest(&config()?).await
}
fn verify_file(path: &Path, expected_size: u64, expected_hash: &str) -> Result<(), String> {
    let mut file = fs::File::open(path).map_err(|_| "Güncelleme dosyası açılamadı.")?;
    if file.metadata().map_err(|_| "Dosya boyutu okunamadı.")?.len() != expected_size { return Err("Güncelleme dosyası eksik veya boyutu değişmiş.".into()); }
    let mut magic = [0; 2];
    file.read_exact(&mut magic).map_err(|_| "Güncelleme dosyası eksik.")?;
    if magic != *b"MZ" { return Err("Geçerli bir Windows EXE dosyası bekleniyor.".into()); }
    let mut hash = Sha256::new(); hash.update(magic);
    let mut buffer = [0; 256 * 1024];
    loop { let n = file.read(&mut buffer).map_err(|_| "Dosya doğrulanamadı.")?; if n == 0 { break; } hash.update(&buffer[..n]); }
    if format!("{:x}", hash.finalize()) != expected_hash { return Err("SHA-256 eşleşmedi. Güncelleme uygulanmadı; tekrar dene.".into()); }
    Ok(())
}
#[tauri::command]
pub async fn updater_install(version: String, state: tauri::State<'_, Updater>, app: tauri::AppHandle) -> Result<(), String> {
    if !cfg!(windows) { return Err("Otomatik güncelleme Windows EXE sürümünde kullanılabilir.".into()); }
    let mut guard = state.0.try_lock().map_err(|_| "Güncelleme işlemi zaten devam ediyor.")?;
    let c = config()?;
    if c.repository.is_empty() { return Err("Güncelleme deposu henüz yapılandırılmadı.".into()); }
    // Re-fetch trusted metadata after consent. Never accept renderer-supplied hashes or URLs.
    let release = latest(&c).await?.filter(|r| r.version == version).ok_or("Yayın bilgisi değişmiş. Güncellemeleri yeniden denetle.")?;
    let target = std::env::current_exe().map_err(|_| "Çalışan EXE bulunamadı.")?;
    let parent = target.parent().ok_or("Uygulama dizini bulunamadı.")?;
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "Sistem saati okunamadı.")?.as_nanos();
    let directory = parent.join(format!(".discordasistan-update-{}-{nonce}", std::process::id()));
    fs::create_dir(&directory).map_err(|_| "Bu klasöre yazılamıyor. Uygulamayı yazma iznin olan bir klasöre taşıyıp tekrar dene.")?;
    let staged = Staged { directory, target, release };
    let path = staged.directory.join("new.exe");
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|_| "Güncelleme dosyası oluşturulamadı.")?;
    let mut response = client()?.get(&staged.release.url).send().await.map_err(|_| "Güncelleme indirilemedi. Bağlantını kontrol edip tekrar dene.")?.error_for_status().map_err(|_| "Güncelleme dosyasına ulaşılamıyor.")?;
    if response.content_length().is_some_and(|n| n != staged.release.bytes) { return Err("İndirme boyutu yayın bilgisiyle eşleşmiyor.".into()); }
    let mut downloaded = 0u64;
    let mut emitted = Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|_| "İndirme kesildi. Mevcut sürüm korundu; tekrar dene.")? {
        downloaded += chunk.len() as u64;
        if downloaded > staged.release.bytes { return Err("İndirme beklenen boyutu aştı.".into()); }
        file.write_all(&chunk).map_err(|_| "Güncelleme diske yazılamadı. Boş alanı kontrol et.")?;
        if emitted.elapsed() >= Duration::from_millis(100) || downloaded == staged.release.bytes {
            let _ = app.emit("app-update-progress", json!({"downloaded":downloaded,"total":staged.release.bytes})); emitted = Instant::now();
        }
    }
    file.sync_all().map_err(|_| "Güncelleme diske kaydedilemedi.")?; drop(file);
    verify_file(&path, staged.release.bytes, &staged.release.hash)?;
    // Preserve publisher identity for an already Authenticode-signed installation.
    let current_signature = crate::maintenance::signature(&staged.target)?;
    if current_signature["status"] == "Valid" {
        let next_signature = crate::maintenance::signature(&path)?;
        if next_signature["status"] != "Valid" || next_signature["thumbprint"] != current_signature["thumbprint"] { return Err("Güncellemenin yayıncı imzası mevcut uygulamayla eşleşmiyor.".into()); }
    }
    *guard = Some(staged);
    Ok(())
}
#[tauri::command]
pub async fn updater_apply(state: tauri::State<'_, Updater>, app: tauri::AppHandle) -> Result<(), String> {
    let mut guard = state.0.try_lock().map_err(|_| "Güncelleme işlemi zaten devam ediyor.")?;
    let staged = guard.take().ok_or("Önce güncellemeyi indir ve doğrula.")?;
    verify_file(&staged.directory.join("new.exe"), staged.release.bytes, &staged.release.hash)?;
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        let helper = staged.directory.join("apply.ps1");
        fs::write(&helper, include_str!("apply-update.ps1")).map_err(|_| "Güncelleme yardımcısı hazırlanamadı.")?;
        let ready = staged.directory.join("ready");
        let result = result_path(&app)?;
        let powershell = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows dizini bulunamadı.")?).join("System32/WindowsPowerShell/v1.0/powershell.exe");
        let mut child = std::process::Command::new(powershell).creation_flags(0x08000000)
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"]).arg(&helper)
            .env("DA_UPDATE_PARENT", std::process::id().to_string()).env("DA_UPDATE_TARGET", &staged.target)
            .env("DA_UPDATE_STAGE", &staged.directory).env("DA_UPDATE_HASH", &staged.release.hash)
            .env("DA_UPDATE_VERSION", &staged.release.version).env("DA_UPDATE_RESULT", &result)
            .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null())
            .spawn().map_err(|_| "Windows güncelleme yardımcısı başlatılamadı.")?;
        for _ in 0..100 {
            if ready.is_file() {
                // The helper owns staging cleanup after this process exits.
                std::mem::forget(staged);
                app.exit(0);
                return Ok(());
            }
            if child.try_wait().map_err(|_| "Güncelleme yardımcısı denetlenemedi.")?.is_some() { return Err("Windows güncelleme yardımcısı çalışamadı. Mevcut sürüm korundu.".into()); }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let _ = child.kill(); let _ = child.wait();
        Err("Güncelleme yardımcısı zamanında yanıt vermedi. Mevcut sürüm korundu.".into())
    }
    #[cfg(not(windows))] { let _ = app; Err("Otomatik güncelleme yalnız Windows üzerinde kullanılabilir.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (Config, Release) {
        (Config { repository: "owner/app".into(), asset_name: "DiscordAsistan.exe".into() }, serde_json::from_value(json!({
            "tag_name":"v1.1.0","draft":false,"prerelease":false,"body":"Notes",
            "assets":[{"name":"DiscordAsistan.exe","browser_download_url":"https://github.com/owner/app/releases/download/v1.1.0/DiscordAsistan.exe","size":100,"digest":format!("sha256:{}", "a".repeat(64))}]
        })).unwrap())
    }
    #[test] fn numeric_versions_and_invalid_tags() {
        assert!(version("v2.10.0") > version("2.9.9"));
        for s in ["2.3", "02.3.0", "2.3.0-beta", "2.3.0+build", "2.3.0/evil", "2.3.-1", "2.3.0.1"] { assert!(version(s).is_none(), "{s}"); }
    }
    #[test] fn only_new_stable_releases() {
        let (c,r) = fixture(); assert_eq!(select_release(&c,r,"1.0.0").unwrap().unwrap().version,"1.1.0");
        for current in ["1.1.0","1.2.0"] { let (c,r) = fixture(); assert!(select_release(&c,r,current).unwrap().is_none()); }
        for draft in [true,false] { let (c,mut r) = fixture(); r.draft=draft; r.prerelease=!draft; assert!(select_release(&c,r,"1.0.0").unwrap().is_none()); }
    }
    #[test] fn rejects_missing_or_untrusted_assets() {
        for kind in 0..6 { let (c,mut r) = fixture(); match kind {
            0 => r.assets.clear(), 1 => r.assets[0].digest=None, 2 => r.assets[0].digest=Some("sha256:invalid".into()),
            3 => r.assets[0].browser_download_url="https://github.com/other/app/evil.exe".into(),
            4 => r.assets[0].size=MAX_EXE+1, _ => r.assets[0].name="setup.exe".into(),
        }; assert!(select_release(&c,r,"1.0.0").is_err()); }
    }
    #[test] fn redirect_allowlist() {
        for url in ["http://github.com/file","https://github.com.evil.test/file","https://evil.test/file","https://user@github.com/file","https://github.com:8443/file","file:///C:/app.exe"] { assert!(!trusted_url(&reqwest::Url::parse(url).unwrap()),"{url}"); }
        assert!(trusted_url(&reqwest::Url::parse("https://release-assets.githubusercontent.com/file?signature=x").unwrap()));
    }
    #[test] fn verifies_complete_exe_and_hash() {
        let root=std::env::temp_dir().join(format!("da-updater-test-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&root).unwrap(); let path=root.join("update.exe"); let data=b"MZtest-update";
        fs::write(&path,data).unwrap(); let hash=format!("{:x}",Sha256::digest(data));
        assert!(verify_file(&path,data.len() as u64,&hash).is_ok());
        assert!(verify_file(&path,data.len() as u64+1,&hash).is_err());
        assert!(verify_file(&path,data.len() as u64,&"a".repeat(64)).is_err());
        fs::write(&path,b"XXtest-update").unwrap(); assert!(verify_file(&path,data.len() as u64,&hash).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
