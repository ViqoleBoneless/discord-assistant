use crate::{
    archive_index as index,
    network::{NativeRequest, Network},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

fn validate_metadata(job: &Value) -> Result<(), String> {
    let string = |v: &Value, max: usize| {
        v.as_str()
            .is_some_and(|s| !s.is_empty() && s.chars().count() <= max)
    };
    index::valid_job(index::text(job, "id"))?;
    index::valid_id(index::text(job, "actor"))?;
    index::valid_id(index::text(&job["guild"], "id"))?;
    index::valid_id(index::text(job, "upper"))?;
    if job["version"] != 1
        || !string(&job["guild"]["name"], 200)
        || job["created"].as_u64().is_none_or(|n| n > 8640000000000000)
        || job["attachments"].as_bool().is_none()
        || !["messages", "attachments", "done"].contains(&index::text(job, "phase"))
        || job["error"].as_str().is_none()
        || job["textBytes"].as_u64().is_none()
        || job["assetBytes"].as_u64().is_none()
    {
        return Err("Yedek metaverisi geçersiz.".into());
    }
    let channels = job["channels"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 500)
        .ok_or("Yedek kanal kapsamı geçersiz.")?;
    let mut seen = HashSet::new();
    for c in channels {
        let id = index::text(c, "id");
        index::valid_id(id)?;
        index::valid_id(index::text(c, "cursor"))?;
        if !seen.insert(id)
            || !string(&c["name"], 200)
            || c["pages"].as_u64().is_none()
            || c["messages"].as_u64().is_none()
            || !["pending", "done", "error"].contains(&index::text(c, "status"))
        {
            return Err("Yedek kanal metaverisi geçersiz.".into());
        }
    }
    if job.get("discoveryIssues").is_some_and(|v| {
        v.as_array()
            .is_none_or(|a| a.iter().any(|i| i.as_str().is_none()))
    }) {
        return Err("Keşif raporu geçersiz.".into());
    }
    Ok(())
}

fn import_library(
    root: &Path,
    path: &Path,
    file_limit: u64,
    dry: bool,
    budget: u64,
) -> Result<Value, String> {
    let mut zip =
        ZipArchive::new(File::open(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let manifest: Value = {
        let mut file = zip
            .by_name("manifest.json")
            .map_err(|_| "Kütüphane manifesti bulunamadı.")?;
        if file.size() > 16 * 1024 * 1024 {
            return Err("Kütüphane manifesti çok büyük.".into());
        }
        let mut s = String::new();
        file.read_to_string(&mut s).map_err(|e| e.to_string())?;
        serde_json::from_str(&s).map_err(|e| e.to_string())?
    };
    if manifest["format"] != "discordasistan-library" || manifest["version"] != 1 {
        return Err("Studio kütüphane ZIP'i bekleniyor.".into());
    }
    let sources = manifest["jobs"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 10000)
        .ok_or("Kütüphane kapsamı geçersiz.")?;
    let mut remap = HashMap::new();
    for source in sources {
        let old = index::text(&source["job"], "id");
        index::valid_job(old)?;
        if remap.insert(old.to_string(), stamp()).is_some() {
            return Err("Yinelenen yedek kimliği.".into());
        }
    }
    let mut db = index::open(root)?;
    let mut created: Vec<String> = vec![];
    let result = (|| {
        let mut output = vec![];
        for source in sources {
            let mut job = source["job"].clone();
            validate_metadata(&job)?;
            let old = index::text(&job, "id").to_owned();
            let new = remap.get(&old).unwrap().clone();
            job["id"] = json!(new);
            job["revision"] = json!(0);
            job["imported"] = json!(true);
            job["nativeOnly"] = json!(true);
            if job["channels"]
                .as_array()
                .is_none_or(|a| a.is_empty() || a.len() > 500)
                || job["version"] != 1
            {
                return Err("Yedek kanalları veya sürümü geçersiz.".into());
            }
            index::valid_id(index::text(&job, "actor"))?;
            index::valid_id(index::text(&job["guild"], "id"))?;
            if let Some(series) = job["incremental"].as_object_mut() {
                for field in ["root", "previous"] {
                    let mapped = series
                        .get(field)
                        .and_then(Value::as_str)
                        .and_then(|id| remap.get(id))
                        .cloned()
                        .ok_or("Artımlı serinin önceki kayıtları ZIP'te eksik.")?;
                    series.insert(field.into(), json!(mapped));
                }
            }
            let generation = stamp();
            index::begin(&db, &new, 0, &generation)?;
            created.push(new.clone());
            for page in source["pages"].as_array().ok_or("Yedek sayfaları eksik.")? {
                let path = index::text(page, "path");
                zip_path(path)?;
                if !path.starts_with(&format!("snapshots/{old}/messages/")) {
                    return Err("Yedek sayfa yolu kaynakla eşleşmiyor.".into());
                }
                let mut f = zip.by_name(path).map_err(|e| e.to_string())?;
                if f.size() > 16 * 1024 * 1024 {
                    return Err("Mesaj sayfası çok büyük.".into());
                }
                let mut s = String::new();
                f.read_to_string(&mut s).map_err(|e| e.to_string())?;
                let rows: Vec<Value> = serde_json::from_str(&s).map_err(|e| e.to_string())?;
                index::feed(
                    &mut db,
                    &generation,
                    index::text(page, "channel"),
                    page["index"].as_i64().ok_or("Sayfa sırası eksik.")?,
                    &rows,
                )?;
            }
            let mut asset_keys = HashSet::new();
            for a in source["assets"]
                .as_array()
                .ok_or("Ek dosya listesi eksik.")?
            {
                let mut asset = a.clone();
                let key = index::text(&asset, "key").to_owned();
                safe_key(&key)?;
                if !asset_keys.insert(key.clone()) {
                    return Err("Yinelenen ek dosya kaydı.".into());
                }
                validate_asset(&db, &generation, &asset)?;
                asset["job"] = json!(new);
                if asset["status"] == "saved" {
                    let hash = index::text(&asset, "diskHash");
                    hash_ok(hash)?;
                    let size = asset["size"]
                        .as_u64()
                        .filter(|n| *n <= file_limit)
                        .ok_or("Ek dosya bütçesi aşıldı.")?;
                    let mut f = zip
                        .by_name(&format!("media/{hash}"))
                        .map_err(|_| "ZIP içinde saklanan ek bulunamadı.")?;
                    if f.size() != size {
                        return Err("Ek dosya boyutu uyuşmuyor.".into());
                    }
                    if !dry {
                        if !root.join("blobs").join(hash).exists()
                            && usage(root)?.0.saturating_add(size) > budget
                        {
                            return Err("İçe alma depo bütçesini aşıyor.".into());
                        }
                        let temp = root.join("staging").join(stamp());
                        let _cleanup = Temporary(temp.clone());
                        let mut target = OpenOptions::new()
                            .create_new(true)
                            .write(true)
                            .open(&temp)
                            .map_err(|e| e.to_string())?;
                        let copied =
                            std::io::copy(&mut f, &mut target).map_err(|e| e.to_string())?;
                        target.sync_all().map_err(|e| e.to_string())?;
                        drop(target);
                        let (h, n) = hash_file(&temp, None)?;
                        if h != hash || n != size || copied != size {
                            let _ = fs::remove_file(temp);
                            return Err("İçe alınan dosyanın özeti uyuşmuyor.".into());
                        }
                        install(root, &temp, hash, size)?;
                        register(root, &new, &key, hash, size, &asset)?;
                    }
                }
                db.execute(
                    "INSERT OR REPLACE INTO asset_records VALUES(?1,?2,?3)",
                    rusqlite::params![new, key, asset.to_string()],
                )
                .map_err(|e| e.to_string())?;
            }
            let attachments:u64=db.query_row("SELECT coalesce(sum(json_array_length(json_extract(body,'$.attachments'))),0) FROM messages WHERE generation=?1",[&generation],|r|r.get(0)).map_err(|e|e.to_string())?;
            if attachments != asset_keys.len() as u64 {
                return Err("Ek dosya metaverisi kaynak mesaj kapsamıyla eşleşmiyor.".into());
            }
            index::finish(&mut db, &generation, &job)?;
            output.push(job);
        }
        Ok(json!({"jobs":output}))
    })();
    if result.is_err() {
        for job in created {
            let _ = index::remove(&mut db, &job);
        }
    }
    result
}

fn validate_asset(
    db: &rusqlite::Connection,
    generation: &str,
    asset: &Value,
) -> Result<(), String> {
    let channel = index::text(asset, "channel");
    let message = index::text(asset, "message");
    let attachment = index::text(asset, "id");
    index::valid_id(channel)?;
    index::valid_id(message)?;
    index::valid_id(attachment)?;
    if !["saved", "pending", "failed", "skipped"].contains(&index::text(asset, "status"))
        || asset["name"].as_str().is_none()
        || asset["size"].as_u64().is_none()
    {
        return Err("Ek dosya metaverisi geçersiz.".into());
    }
    let body: String = db
        .query_row(
            "SELECT body FROM messages WHERE generation=?1 AND channel=?2 AND id=?3",
            rusqlite::params![generation, channel, message],
            |r| r.get(0),
        )
        .map_err(|_| "Ek dosyanın kaynak mesajı bulunamadı.")?;
    let m: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    let found = m["attachments"]
        .as_array()
        .and_then(|a| a.iter().find(|a| a["id"] == attachment))
        .ok_or("Ek dosya kaynak mesajla eşleşmiyor.")?;
    if found["size"] != asset["size"]
        || found["filename"] != asset["name"]
        || !index::text(asset, "key").starts_with(&format!("attachments/{channel}/{attachment}_"))
    {
        return Err("Ek dosya boyutu, adı veya yolu kaynakla eşleşmiyor.".into());
    }
    Ok(())
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Storage {
    pub root: Option<String>,
    pub retention_days: u32,
    pub max_bytes: u64,
    pub max_file_bytes: u64,
}
impl Default for Storage {
    fn default() -> Self {
        Self {
            root: None,
            retention_days: 0,
            max_bytes: 64 * 1024 * 1024 * 1024,
            max_file_bytes: 512 * 1024 * 1024,
        }
    }
}
struct ZipSession {
    writer: Option<ZipWriter<File>>,
    temporary: PathBuf,
    destination: PathBuf,
    checks: HashMap<String, String>,
}
impl Drop for ZipSession {
    fn drop(&mut self) {
        self.writer.take();
        let _ = fs::remove_file(&self.temporary);
    }
}
struct Temporary(PathBuf);
impl Drop for Temporary {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
struct Reservation {
    total: Arc<Mutex<u64>>,
    bytes: u64,
}
impl Drop for Reservation {
    fn drop(&mut self) {
        let mut n = self.total.lock().unwrap();
        *n = n.saturating_sub(self.bytes);
    }
}
struct Upload {
    _reservation: Reservation,
    file: File,
    path: PathBuf,
    job: String,
    key: String,
    size: u64,
    expected: u64,
    hash: Sha256,
}
impl Drop for Upload {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}
#[derive(Default)]
pub struct Archives {
    reserved: Arc<Mutex<u64>>,
    pub gate: tokio::sync::RwLock<()>,
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    zips: Mutex<HashMap<String, ZipSession>>,
    uploads: Mutex<HashMap<String, Upload>>,
}

fn reserve(state: &Archives, root: &Path, size: u64, max: u64) -> Result<Reservation, String> {
    let mut pending = state.reserved.lock().unwrap();
    if usage(root)?.0.saturating_add(*pending).saturating_add(size) > max
        || free_space(root).is_some_and(|n| {
            n < size
                .saturating_add(*pending)
                .saturating_add(16 * 1024 * 1024)
        })
    {
        return Err("Depoda veya diskte yeterli boş alan yok.".into());
    }
    *pending = pending.saturating_add(size);
    Ok(Reservation {
        total: state.reserved.clone(),
        bytes: size,
    })
}
fn stamp() -> String {
    let s = format!(
        "{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let h = format!("{:x}", Sha256::digest(s));
    format!(
        "{}-{}-{}-{}-{}",
        &h[..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..32]
    )
}
fn hash_ok(hash: &str) -> Result<(), String> {
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Dosya özeti geçersiz.".into());
    }
    Ok(())
}
fn plain(path: &Path) -> Result<(), String> {
    if path.exists() {
        let m = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if m.file_attributes() & 0x400 != 0 {
                return Err("Bağlantı/junction içeren depo kullanılamaz.".into());
            }
        }
        if m.file_type().is_symlink() {
            return Err("Bağlantı içeren depo kullanılamaz.".into());
        }
    }
    Ok(())
}
fn config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("archive-storage.json"))
}
pub fn settings(app: &tauri::AppHandle) -> Result<Storage, String> {
    let path = config_path(app)?;
    if !path.exists() {
        return Ok(Storage::default());
    }
    serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?)
        .map_err(|_| "Depo ayarları okunamadı.".into())
}
pub fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let config = settings(app)?;
    let path = match config.root {
        Some(p) => PathBuf::from(p),
        None => app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("archive-v2"),
    };
    if !path.is_absolute() {
        return Err("Depo yolu mutlak olmalı.".into());
    }
    for p in path.ancestors() {
        plain(p)?;
    }
    fs::create_dir_all(path.join("blobs")).map_err(|e| e.to_string())?;
    fs::create_dir_all(path.join("staging")).map_err(|e| e.to_string())?;
    Ok(path)
}
fn safe_key(key: &str) -> Result<(), String> {
    if !key.starts_with("attachments/")
        || key.len() > 300
        || key.contains(['\\', ':', '\0'])
        || key
            .split('/')
            .any(|p| p.is_empty() || p == ".." || p == ".")
    {
        return Err("Ek dosya yolu geçersiz.".into());
    }
    Ok(())
}
fn hash_file(path: &Path, stop: Option<&AtomicBool>) -> Result<(String, u64), String> {
    plain(path)?;
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buffer = vec![0; 256 * 1024];
    let mut size = 0;
    loop {
        if stop.is_some_and(|s| s.load(Ordering::Relaxed)) {
            return Err("İşlem durduruldu.".into());
        }
        let n = f.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buffer[..n]);
        size += n as u64;
    }
    Ok((format!("{:x}", h.finalize()), size))
}
fn register(
    root: &Path,
    job: &str,
    key: &str,
    hash: &str,
    size: u64,
    metadata: &Value,
) -> Result<(), String> {
    index::valid_job(job)?;
    safe_key(key)?;
    hash_ok(hash)?;
    let db = index::open(root)?;
    db.execute(
        "INSERT OR REPLACE INTO media VALUES(?1,?2,?3,?4,?5)",
        rusqlite::params![job, key, hash, size, metadata.to_string()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
fn install(root: &Path, path: &Path, hash: &str, size: u64) -> Result<(), String> {
    hash_ok(hash)?;
    let target = root.join("blobs").join(hash);
    plain(&target)?;
    if target.exists() {
        let (h, n) = hash_file(&target, None)?;
        if h != hash || n != size {
            return Err("Depodaki dosya özeti uyuşmuyor; sağlık taraması yap.".into());
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
    } else {
        fs::rename(path, target).map_err(|e| e.to_string())?;
    }
    Ok(())
}
#[cfg(windows)]
fn owner(window: &tauri::WebviewWindow) -> Result<isize, String> {
    Ok(window.hwnd().map_err(|e| e.to_string())?.0 as isize)
}
#[cfg(not(windows))]
fn owner(_: &tauri::WebviewWindow) -> Result<isize, String> {
    Ok(0)
}
#[cfg(windows)]
fn free_space(path: &Path) -> Option<u64> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            path: *const u16,
            available: *mut u64,
            total: *mut u64,
            free: *mut u64,
        ) -> i32;
    }
    let s: Vec<u16> = path
        .to_string_lossy()
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut n = 0;
    unsafe {
        if GetDiskFreeSpaceExW(
            s.as_ptr(),
            &mut n,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        ) == 0
        {
            None
        } else {
            Some(n)
        }
    }
}
#[cfg(not(windows))]
fn free_space(_: &Path) -> Option<u64> {
    None
}
fn usage(root: &Path) -> Result<(u64, u64), String> {
    let mut bytes = 0;
    let mut files = 0;
    for e in fs::read_dir(root.join("blobs"))
        .map_err(|e| e.to_string())?
        .flatten()
    {
        plain(&e.path())?;
        if e.file_type().map_err(|e| e.to_string())?.is_file() {
            bytes += e.metadata().map_err(|e| e.to_string())?.len();
            files += 1;
        }
    }
    Ok((bytes, files))
}

#[tauri::command]
pub fn archive_capabilities() -> Value {
    json!({"version":1,"engine":"sqlite-fts5","streaming":true})
}
#[tauri::command]
pub async fn archive_index(
    action: String,
    payload: Value,
    app: tauri::AppHandle,
    state: tauri::State<'_, Archives>,
) -> Result<Value, String> {
    let _guard = state.gate.read().await;
    let mut db = index::open(&root(&app)?)?;
    let job = index::text(&payload, "job");
    let generation = index::text(&payload, "generation");
    match action.as_str() {
        "catalog" => {
            let mut stmt = db
                .prepare(
                    "SELECT metadata FROM snapshots WHERE json_extract(metadata,'$.nativeOnly')=1",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(serde_json::from_str::<Value>(&r.get::<_, String>(0)?)
                        .unwrap_or(Value::Null))
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            Ok(json!(rows))
        }
        "ready" => Ok(json!(index::ready(
            &db,
            job,
            payload["revision"].as_i64().ok_or("Revizyon eksik.")?
        )?)),
        "begin" => {
            index::begin(
                &db,
                job,
                payload["revision"].as_i64().ok_or("Revizyon eksik.")?,
                generation,
            )?;
            Ok(Value::Null)
        }
        "feed" => {
            index::feed(
                &mut db,
                generation,
                index::text(&payload, "channel"),
                payload["index"].as_i64().ok_or("Sayfa eksik.")?,
                payload["messages"].as_array().ok_or("Mesajlar eksik.")?,
            )?;
            Ok(Value::Null)
        }
        "finish" => {
            index::finish(&mut db, generation, &payload["metadata"])?;
            Ok(Value::Null)
        }
        "cancel" => {
            index::cancel(&mut db, generation)?;
            Ok(Value::Null)
        }
        "remove" => {
            index::remove(&mut db, job)?;
            Ok(Value::Null)
        }
        "search" => index::search(
            &db,
            &serde_json::from_value::<Vec<String>>(payload["jobs"].clone())
                .map_err(|e| e.to_string())?,
            &payload["filter"],
            payload["offset"].as_i64().unwrap_or(0),
            payload["limit"].as_i64().unwrap_or(50),
        ),
        "pages" => {
            index::valid_job(job)?;
            let mut stmt=db.prepare("SELECT p.channel,p.number,p.body FROM pages p JOIN snapshots s ON s.generation=p.generation WHERE s.job=?1 ORDER BY p.channel,p.number LIMIT 25 OFFSET ?2").map_err(|e|e.to_string())?;
            let rows=stmt.query_map(rusqlite::params![job,payload["offset"].as_i64().unwrap_or(0)],|r|Ok(json!({"job":job,"channel":r.get::<_,String>(0)?,"index":r.get::<_,i64>(1)?,"messages":serde_json::from_str::<Value>(&r.get::<_,String>(2)?).unwrap_or(Value::Null)}))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
            Ok(json!(rows))
        }
        "assets" => {
            index::valid_job(job)?;
            let mut stmt = db
                .prepare("SELECT metadata FROM asset_records WHERE job=?1 ORDER BY key")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([job], |r| {
                    Ok(serde_json::from_str::<Value>(&r.get::<_, String>(0)?)
                        .unwrap_or(Value::Null))
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            Ok(json!(rows))
        }
        _ => Err("Bilinmeyen indeks işlemi.".into()),
    }
}
#[derive(Deserialize)]
pub struct Download {
    job: String,
    key: String,
    url: String,
    size: u64,
    request: String,
    metadata: Value,
}
#[tauri::command]
pub async fn archive_media_download(
    input: Download,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Archives>,
) -> Result<Value, String> {
    let _gate = state.gate.read().await;
    index::valid_job(&input.job)?;
    index::valid_job(&input.request)?;
    safe_key(&input.key)?;
    let cfg = settings(&app)?;
    let root = root(&app)?;
    if input.size > cfg.max_file_bytes {
        return Err("Dosya, seçilen dosya bütçesini aşıyor.".into());
    }
    let db = index::open(&root)?;
    use rusqlite::OptionalExtension;
    if let Some((hash, size)) = db
        .query_row(
            "SELECT hash,size FROM media WHERE job=?1 AND key=?2",
            rusqlite::params![input.job, input.key],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, u64>(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
    {
        if size == input.size
            && hash_file(&root.join("blobs").join(&hash), None)
                .is_ok_and(|(h, n)| h == hash && n == size)
        {
            return Ok(json!({"diskHash":hash,"size":size}));
        }
    }
    if usage(&root)?.0.saturating_add(input.size) > cfg.max_bytes
        || free_space(&root).is_some_and(|n| n < input.size.saturating_add(16 * 1024 * 1024))
    {
        return Err("Depoda veya diskte yeterli boş alan yok.".into());
    }
    let _reservation = reserve(&state, &root, input.size, cfg.max_bytes)?;
    let request = NativeRequest {
        url: input.url.clone(),
        method: "GET".into(),
        headers: HashMap::new(),
        body: None,
    };
    let (url, _, _) = crate::network::validate(&request)?;
    if url.host_str() != Some("cdn.discordapp.com") || !url.path().starts_with("/attachments/") {
        return Err("Desteklenmeyen ek kaynağı.".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.cancels.lock().unwrap();
        if map.contains_key(&input.request) {
            return Err("Bu indirme zaten çalışıyor.".into());
        }
        map.insert(input.request.clone(), cancel.clone());
    }
    let temporary = root.join("staging").join(&input.request);
    let result: Result<Value, String> = async {
        let mut response = network
            .0
            .get(url)
            .timeout(std::time::Duration::from_secs(600))
            .send()
            .await
            .map_err(|_| "Ek bağlantısı kurulamadı.")?;
        if !response.status().is_success() {
            return Err(format!("Ek dosya HTTP {}", response.status().as_u16()));
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(|e| e.to_string())?;
        let mut hash = Sha256::new();
        let mut size = 0;
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err("İndirme durduruldu.".into());
            }
            let chunk =
                tokio::time::timeout(std::time::Duration::from_millis(250), response.chunk()).await;
            let chunk = match chunk {
                Err(_) => continue,
                Ok(Err(_)) => return Err("Ek dosya indirilirken bağlantı kesildi.".into()),
                Ok(Ok(value)) => value,
            };
            let Some(chunk) = chunk else { break };
            size += chunk.len() as u64;
            if size > cfg.max_file_bytes || size > input.size {
                return Err("Ek dosya boyutu bütçe veya kaynak kaydıyla uyuşmuyor.".into());
            }
            file.write_all(&chunk)
                .map_err(|_| "Disk doldu veya dosya yazılamadı.")?;
            hash.update(&chunk);
        }
        if size != input.size {
            return Err("Ek dosya eksik indirildi.".into());
        }
        if cancel.load(Ordering::Relaxed) {
            return Err("İndirme durduruldu.".into());
        }
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        let hash = format!("{:x}", hash.finalize());
        install(&root, &temporary, &hash, size)?;
        register(&root, &input.job, &input.key, &hash, size, &input.metadata)?;
        Ok(json!({"diskHash":hash,"size":size}))
    }
    .await;
    state.cancels.lock().unwrap().remove(&input.request);
    let _ = fs::remove_file(&temporary);
    result
}
#[tauri::command]
pub fn archive_cancel(request: String, state: tauri::State<Archives>) {
    if let Some(c) = state.cancels.lock().unwrap().get(&request) {
        c.store(true, Ordering::Relaxed);
    }
}
#[tauri::command]
pub async fn archive_media_read(
    hash: String,
    offset: u64,
    length: usize,
    app: tauri::AppHandle,
    state: tauri::State<'_, Archives>,
) -> Result<Vec<u8>, String> {
    let _gate = state.gate.read().await;
    hash_ok(&hash)?;
    if length > 1024 * 1024 {
        return Err("Okuma parçası çok büyük.".into());
    }
    let path = root(&app)?.join("blobs").join(hash);
    plain(&path)?;
    let mut f = File::open(path).map_err(|_| "Yerel ek dosya bulunamadı.")?;
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut bytes = vec![0; length];
    let n = f.read(&mut bytes).map_err(|e| e.to_string())?;
    bytes.truncate(n);
    Ok(bytes)
}
#[tauri::command]
pub async fn archive_upload(
    action: String,
    payload: Value,
    app: tauri::AppHandle,
    state: tauri::State<'_, Archives>,
) -> Result<Value, String> {
    let _gate = state.gate.read().await;
    let root = root(&app)?;
    let ticket = index::text(&payload, "ticket");
    let mut map = state.uploads.lock().unwrap();
    match action.as_str() {
        "begin" => {
            let job = index::text(&payload, "job");
            let key = index::text(&payload, "key");
            index::valid_job(job)?;
            safe_key(key)?;
            let expected = payload["size"].as_u64().ok_or("Dosya boyutu eksik.")?;
            let cfg = settings(&app)?;
            if expected > cfg.max_file_bytes
                || usage(&root)?.0.saturating_add(expected) > cfg.max_bytes
            {
                return Err("Dosya/depo bütçesi aşıldı.".into());
            }
            let ticket = stamp();
            let path = root.join("staging").join(&ticket);
            let reservation = reserve(&state, &root, expected, cfg.max_bytes)?;
            let file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
                .map_err(|e| e.to_string())?;
            map.insert(
                ticket.clone(),
                Upload {
                    _reservation: reservation,
                    file,
                    path,
                    job: job.into(),
                    key: key.into(),
                    size: 0,
                    expected,
                    hash: Sha256::new(),
                },
            );
            Ok(json!(ticket))
        }
        "chunk" => {
            let bytes: Vec<u8> = serde_json::from_value(payload["bytes"].clone())
                .map_err(|_| "Dosya parçası okunamadı.")?;
            if bytes.len() > 256 * 1024 {
                return Err("Dosya parçası çok büyük.".into());
            }
            let u = map.get_mut(ticket).ok_or("Dosya aktarımı bulunamadı.")?;
            if u.size + bytes.len() as u64 > u.expected {
                return Err("Dosya boyutu aşıldı.".into());
            }
            u.file.write_all(&bytes).map_err(|e| e.to_string())?;
            u.hash.update(&bytes);
            u.size += bytes.len() as u64;
            Ok(Value::Null)
        }
        "finish" => {
            let u = map.remove(ticket).ok_or("Dosya aktarımı bulunamadı.")?;
            if u.size != u.expected {
                return Err("Dosya aktarımı eksik.".into());
            }
            u.file.sync_all().map_err(|e| e.to_string())?;
            let hash = format!("{:x}", u.hash.clone().finalize());
            install(&root, &u.path, &hash, u.size)?;
            register(&root, &u.job, &u.key, &hash, u.size, &payload["metadata"])?;
            Ok(json!({"diskHash":hash,"size":u.size}))
        }
        "cancel" => {
            map.remove(ticket);
            Ok(Value::Null)
        }
        _ => Err("Dosya aktarım işlemi geçersiz.".into()),
    }
}

#[tauri::command]
pub async fn archive_storage(
    action: String,
    payload: Value,
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    state: tauri::State<'_, Archives>,
) -> Result<Value, String> {
    let _gate = state.gate.write().await;
    let root = root(&app)?;
    let mut cfg = settings(&app)?;
    match action.as_str() {
        "status" => {
            let (bytes, files) = usage(&root)?;
            let db = index::open(&root)?;
            let referenced: u64 = db
                .query_row("SELECT coalesce(sum(size),0) FROM media", [], |r| r.get(0))
                .map_err(|e| e.to_string())?;
            Ok(
                json!({"root":root,"settings":cfg,"bytes":bytes,"files":files,"references":referenced,"savedBytes":referenced.saturating_sub(bytes),"freeBytes":free_space(&root)}),
            )
        }
        "configure" => {
            let max = payload["maxFileMiB"]
                .as_u64()
                .ok_or("Dosya bütçesi eksik.")?;
            let total = payload["maxGiB"].as_u64().ok_or("Depo bütçesi eksik.")?;
            let days = payload["retentionDays"]
                .as_u64()
                .ok_or("Saklama süresi eksik.")?;
            if !(8..=2048).contains(&max) || !(1..=1024).contains(&total) || days > 36500 {
                return Err("Depo bütçesi veya saklama süresi geçersiz.".into());
            }
            cfg.max_file_bytes = max * 1024 * 1024;
            cfg.max_bytes = total * 1024 * 1024 * 1024;
            cfg.retention_days = days as u32;
            write_config(&app, &cfg)?;
            Ok(json!(cfg))
        }
        "move" => {
            if !state.zips.lock().unwrap().is_empty() || !state.uploads.lock().unwrap().is_empty() {
                return Err("Önce dosya işlemlerini tamamla.".into());
            }
            let owner = owner(&window)?;
            let destination = tauri::async_runtime::spawn_blocking(move || {
                crate::export::choose_path("DiscordAsistan-Yedekleri", owner)
            })
            .await
            .map_err(|e| e.to_string())??;
            let Some(destination) = destination else {
                return Ok(Value::Null);
            };
            if destination == root {
                return Ok(json!({"root":root}));
            }
            if destination.starts_with(&root)
                || root.starts_with(&destination)
                || destination.exists()
            {
                return Err("Depo için kaynak dışında yeni, boş bir klasör adı seç.".into());
            }
            for p in destination.ancestors() {
                plain(p)?;
            }
            let db = index::open(&root)?;
            db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")
                .map_err(|e| e.to_string())?;
            drop(db);
            copy_tree(&root, &destination)?;
            cfg.root = Some(destination.to_string_lossy().into_owned());
            write_config(&app, &cfg)?;
            Ok(
                json!({"root":destination,"previousRoot":root,"message":"Yeni depo etkin. Eski klasör kurtarma kopyası olarak korundu."}),
            )
        }
        "cleanup" => {
            let db = index::open(&root)?;
            let mut stmt = db
                .prepare("SELECT DISTINCT hash FROM media")
                .map_err(|e| e.to_string())?;
            let used = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?
                .collect::<Result<HashSet<_>, _>>()
                .map_err(|e| e.to_string())?;
            let mut freed = 0;
            for e in fs::read_dir(root.join("blobs"))
                .map_err(|e| e.to_string())?
                .flatten()
            {
                let name = e.file_name().to_string_lossy().into_owned();
                if hash_ok(&name).is_ok() && !used.contains(&name) {
                    plain(&e.path())?;
                    freed += e.metadata().map_err(|e| e.to_string())?.len();
                    fs::remove_file(e.path()).map_err(|e| e.to_string())?;
                }
            }
            Ok(json!({"freedBytes":freed}))
        }
        _ => Err("Depo işlemi geçersiz.".into()),
    }
}
fn write_config(app: &tauri::AppHandle, cfg: &Storage) -> Result<(), String> {
    let path = config_path(app)?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, serde_json::to_vec(cfg).unwrap()).map_err(|e| e.to_string())?;
    fs::rename(tmp, path).map_err(|e| e.to_string())
}
fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    plain(from)?;
    if to.exists() {
        return Err("Hedef zaten var.".into());
    }
    fs::create_dir(to).map_err(|e| e.to_string())?;
    for e in fs::read_dir(from).map_err(|e| e.to_string())?.flatten() {
        plain(&e.path())?;
        let target = to.join(e.file_name());
        if e.file_type().map_err(|e| e.to_string())?.is_dir() {
            copy_tree(&e.path(), &target)?;
        } else {
            fs::copy(e.path(), &target).map_err(|e| e.to_string())?;
            if hash_file(&e.path(), None)? != hash_file(&target, None)? {
                return Err("Depo kopyası doğrulanamadı; önceki depo etkin kaldı.".into());
            }
        }
    }
    Ok(())
}

fn zip_path(path: &str) -> Result<(), String> {
    if path.is_empty()
        || path.len() > 500
        || path.starts_with('/')
        || path.contains(['\\', ':', '\0'])
        || path
            .split('/')
            .any(|p| p.is_empty() || p == ".." || p == ".")
    {
        return Err("Arşiv içi dosya yolu geçersiz.".into());
    }
    Ok(())
}
#[tauri::command]
pub async fn archive_zip(
    action: String,
    payload: Value,
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    state: tauri::State<'_, Archives>,
) -> Result<Value, String> {
    let _write = if action == "import" || action == "verify" {
        Some(state.gate.write().await)
    } else {
        None
    };
    let _read = if _write.is_none() {
        Some(state.gate.read().await)
    } else {
        None
    };
    let root = root(&app)?;
    if (action == "import" || action == "verify")
        && (!state.uploads.lock().unwrap().is_empty() || !state.zips.lock().unwrap().is_empty())
    {
        return Err("Önce etkin dosya işlemlerini tamamla.".into());
    }
    if action == "save-media" {
        let hash = index::text(&payload, "hash");
        hash_ok(hash)?;
        let source = root.join("blobs").join(hash);
        let (actual, size) = hash_file(&source, None)?;
        if actual != hash {
            return Err("Dosya bütünlüğü bozuk.".into());
        }
        let name = index::text(&payload, "name");
        let Some(target) = crate::export::choose_path(name, owner(&window)?)? else {
            return Ok(Value::Null);
        };
        let tmp = target.with_file_name(format!(".studio-{}.tmp", stamp()));
        let result = (|| {
            fs::copy(&source, &tmp).map_err(|e| e.to_string())?;
            if hash_file(&tmp, None)? != (hash.to_owned(), size) {
                return Err("Kopya doğrulanamadı.".into());
            }
            fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
            Ok(json!({"saved":true}))
        })();
        let _ = fs::remove_file(tmp);
        return result;
    }
    if action == "begin" {
        let name = index::text(&payload, "name").to_owned();
        let owner = owner(&window)?;
        let path =
            tauri::async_runtime::spawn_blocking(move || crate::export::choose_path(&name, owner))
                .await
                .map_err(|e| e.to_string())??;
        let Some(destination) = path else {
            return Ok(Value::Null);
        };
        let ticket = stamp();
        let temporary = destination.with_file_name(format!(".studio-{ticket}.tmp"));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(|e| e.to_string())?;
        state.zips.lock().unwrap().insert(
            ticket.clone(),
            ZipSession {
                writer: Some(ZipWriter::new(file)),
                temporary,
                destination,
                checks: HashMap::new(),
            },
        );
        return Ok(json!(ticket));
    }
    if action == "verify" {
        let owner = owner(&window)?;
        let path = choose_open(owner, "ZIP arşivi", &["zip"])?;
        let Some(path) = path else {
            return Ok(Value::Null);
        };
        let report = verify_zip(&path, settings(&app)?.max_bytes)?;
        if report["restorable"] == true {
            let trial = root.join("staging").join(format!("restore-{}", stamp()));
            fs::create_dir_all(&trial).map_err(|e| e.to_string())?;
            let result = import_library(
                &trial,
                &path,
                settings(&app)?.max_file_bytes,
                true,
                settings(&app)?.max_bytes,
            );
            let _ = fs::remove_dir_all(&trial);
            result?;
        }
        return Ok(report);
    }
    if action == "import" {
        let owner = owner(&window)?;
        let path = choose_open(owner, "Studio kütüphane ZIP'i", &["zip"])?;
        let Some(path) = path else {
            return Ok(Value::Null);
        };
        verify_zip(&path, settings(&app)?.max_bytes)?;
        return import_library(
            &root,
            &path,
            settings(&app)?.max_file_bytes,
            false,
            settings(&app)?.max_bytes,
        );
    }
    let ticket = index::text(&payload, "ticket");
    let mut sessions = state.zips.lock().unwrap();
    match action.as_str() {
        "entry" => {
            let session = sessions
                .get_mut(ticket)
                .ok_or("Arşiv yazma işlemi bulunamadı.")?;
            let path = index::text(&payload, "path");
            zip_path(path)?;
            if path == "integrity.json" || session.checks.contains_key(path) {
                return Err("Yinelenen veya ayrılmış arşiv yolu.".into());
            }
            let writer = session.writer.as_mut().ok_or("Arşiv kapalı.")?;
            writer
                .start_file(
                    path,
                    SimpleFileOptions::default()
                        .compression_method(zip::CompressionMethod::Stored)
                        .large_file(true),
                )
                .map_err(|e| e.to_string())?;
            let hash = if let Some(hash) = payload["hash"].as_str() {
                hash_ok(hash)?;
                let file = root.join("blobs").join(hash);
                plain(&file)?;
                let (actual, _) = hash_file(&file, None)?;
                if actual != hash {
                    return Err("Dosya bütünlüğü bozuk; ZIP tamamlanmadı.".into());
                }
                std::io::copy(&mut File::open(file).map_err(|e| e.to_string())?, writer)
                    .map_err(|e| e.to_string())?;
                hash.to_owned()
            } else if let Some(values) = payload["bytes"].as_array() {
                if !path.starts_with("viewer/avatars/") || !path.ends_with(".png")
                    || values.len() > 64 * 1024
                {
                    return Err("Transkript profil fotoğrafı geçersiz.".into());
                }
                let bytes: Vec<u8> = values.iter().map(|value| {
                    value.as_u64().and_then(|byte| u8::try_from(byte).ok())
                        .ok_or("Profil fotoğrafı verisi geçersiz.")
                }).collect::<Result<_, _>>()?;
                if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                    return Err("Profil fotoğrafı PNG biçiminde olmalı.".into());
                }
                writer.write_all(&bytes).map_err(|e| e.to_string())?;
                format!("{:x}", Sha256::digest(&bytes))
            } else {
                let text = payload["text"]
                    .as_str()
                    .ok_or("Arşiv dosya verisi eksik.")?;
                if text.len() > 16 * 1024 * 1024 {
                    return Err("Arşiv metin parçası çok büyük.".into());
                }
                writer
                    .write_all(text.as_bytes())
                    .map_err(|e| e.to_string())?;
                format!("{:x}", Sha256::digest(text.as_bytes()))
            };
            session.checks.insert(path.into(), hash.clone());
            Ok(json!(hash))
        }
        "finish" => {
            let mut session = sessions.remove(ticket).ok_or("Arşiv bulunamadı.")?;
            let mut writer = session.writer.take().ok_or("Arşiv kapalı.")?;
            writer
                .start_file("integrity.json", SimpleFileOptions::default())
                .map_err(|e| e.to_string())?;
            writer.write_all(json!({"format":"discordasistan-integrity","version":1,"sha256":session.checks}).to_string().as_bytes()).map_err(|e|e.to_string())?;
            let file = writer.finish().map_err(|e| e.to_string())?;
            file.sync_all().map_err(|e| e.to_string())?;
            drop(file);
            let check = verify_zip(
                &session.temporary,
                settings(&app)?.max_bytes.saturating_mul(3),
            )?;
            fs::rename(&session.temporary, &session.destination).map_err(|e| e.to_string())?;
            Ok(json!({"path":session.destination,"verification":check}))
        }
        "cancel" => {
            sessions.remove(ticket);
            Ok(Value::Null)
        }
        _ => Err("Arşiv işlemi geçersiz.".into()),
    }
}
fn verify_zip(path: &Path, budget: u64) -> Result<Value, String> {
    let mut archive =
        ZipArchive::new(File::open(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    if archive.len() > 500000 {
        return Err("Arşiv dosya sayısı sınırını aşıyor.".into());
    }
    let integrity: Value = {
        let mut f = archive
            .by_name("integrity.json")
            .map_err(|_| "Bu arşiv SHA-256 doğrulama bildirimi içermiyor.")?;
        if f.size() > 32 * 1024 * 1024 {
            return Err("Doğrulama bildirimi çok büyük.".into());
        }
        let mut data = String::new();
        f.read_to_string(&mut data).map_err(|e| e.to_string())?;
        serde_json::from_str(&data).map_err(|e| e.to_string())?
    };
    if integrity["format"] != "discordasistan-integrity" || integrity["version"] != 1 {
        return Err("Doğrulama bildirimi desteklenmiyor.".into());
    }
    let expected = integrity["sha256"]
        .as_object()
        .ok_or("Dosya özetleri eksik.")?;
    if expected.len() + 1 != archive.len() {
        return Err("Arşiv kapsamı bildirimle eşleşmiyor.".into());
    }
    let mut seen = HashSet::new();
    let mut bytes = 0;
    let mut checked = 0;
    for i in 0..archive.len() {
        let mut f = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().map_err(|e| e.to_string())?.into_owned();
        zip_path(&name)?;
        if !seen.insert(name.clone()) {
            return Err("Yinelenen arşiv dosyası.".into());
        }
        bytes += f.size();
        if bytes > budget {
            return Err("Açılmış arşiv depo bütçesini aşıyor.".into());
        }
        if name == "integrity.json" {
            continue;
        }
        let wanted = expected
            .get(&name)
            .and_then(Value::as_str)
            .ok_or("Dosya özeti eksik.")?;
        hash_ok(wanted)?;
        let mut hash = Sha256::new();
        let mut buffer = vec![0; 256 * 1024];
        loop {
            let n = f.read(&mut buffer).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
        }
        if format!("{:x}", hash.finalize()) != wanted {
            return Err(format!("Arşiv bütünlüğü başarısız: {name}"));
        }
        checked += 1;
    }
    Ok(
        json!({"files":checked,"bytes":bytes,"verifiedAt":SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis(),"restorable":archive.by_name("manifest.json").is_ok()}),
    )
}
#[cfg(windows)]
pub fn choose_open(
    owner: isize,
    title: &str,
    extensions: &[&str],
) -> Result<Option<PathBuf>, String> {
    use windows_sys::Win32::UI::Controls::Dialogs::{
        CommDlgExtendedError, GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR,
        OFN_PATHMUSTEXIST, OPENFILENAMEW,
    };
    let mut buffer = vec![0u16; 32768];
    let title: Vec<u16> = title.encode_utf16().chain(Some(0)).collect();
    let filter: Vec<u16> = format!(
        "Desteklenen dosyalar\0{}\0\0",
        extensions
            .iter()
            .map(|e| format!("*.{e}"))
            .collect::<Vec<_>>()
            .join(";")
    )
    .encode_utf16()
    .collect();
    let mut dlg: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    dlg.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    dlg.hwndOwner = owner as _;
    dlg.lpstrFile = buffer.as_mut_ptr();
    dlg.nMaxFile = buffer.len() as u32;
    dlg.lpstrFilter = filter.as_ptr();
    dlg.lpstrTitle = title.as_ptr();
    dlg.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER;
    if unsafe { GetOpenFileNameW(&mut dlg) } == 0 {
        let code = unsafe { CommDlgExtendedError() };
        return if code == 0 {
            Ok(None)
        } else {
            Err(format!("Dosya seçimi başarısız: {code}"))
        };
    }
    let end = buffer.iter().position(|c| *c == 0).unwrap_or(buffer.len());
    Ok(Some(PathBuf::from(String::from_utf16_lossy(
        &buffer[..end],
    ))))
}
#[cfg(not(windows))]
pub fn choose_open(_: isize, _: &str, _: &[&str]) -> Result<Option<PathBuf>, String> {
    Err("Windows dosya seçicisi gerekli.".into())
}

#[tauri::command]
pub async fn archive_health(
    jobs: Vec<String>,
    request: String,
    expected: Option<Vec<Value>>,
    app: tauri::AppHandle,
    state: tauri::State<'_, Archives>,
) -> Result<Value, String> {
    let _gate = state.gate.read().await;
    index::valid_job(&request)?;
    let root = root(&app)?;
    let db = index::open(&root)?;
    let check: String = db
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let cancel = Arc::new(AtomicBool::new(false));
    state
        .cancels
        .lock()
        .unwrap()
        .insert(request.clone(), cancel.clone());
    let result = (|| {
        let mut hashes = HashMap::new();
        for job in jobs {
            index::valid_job(&job)?;
            let mut stmt = db
                .prepare("SELECT hash,size FROM media WHERE job=?1")
                .map_err(|e| e.to_string())?;
            for entry in stmt
                .query_map([job], |r| Ok((r.get::<_, String>(0)?, r.get::<_, u64>(1)?)))
                .map_err(|e| e.to_string())?
            {
                let (h, n) = entry.map_err(|e| e.to_string())?;
                hashes.insert(h, n);
            }
        }
        let mut errors = vec![];
        for reference in expected.unwrap_or_default() {
            let job = index::text(&reference, "job");
            let key = index::text(&reference, "key");
            let hash = index::text(&reference, "hash");
            let size = reference["size"].as_u64().ok_or("Dosya boyutu eksik.")?;
            index::valid_job(job)?;
            safe_key(key)?;
            hash_ok(hash)?;
            let count: i64 = db
                .query_row(
                    "SELECT count(*) FROM media WHERE job=?1 AND key=?2 AND hash=?3 AND size=?4",
                    rusqlite::params![job, key, hash, size],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            if count != 1 {
                errors.push(
                    json!({"hash":hash,"error":"Yedek ile ortak dosya referansı uyuşmuyor."}),
                );
            }
            hashes.insert(hash.to_owned(), size);
        }
        let mut errors = errors;
        for (hash, size) in &hashes {
            if cancel.load(Ordering::Relaxed) {
                return Err("Sağlık taraması durduruldu.".into());
            }
            if !hash_file(&root.join("blobs").join(hash), Some(&cancel))
                .is_ok_and(|(h, n)| h == *hash && n == *size)
            {
                errors.push(json!({"hash":hash,"error":"Dosya eksik veya özeti/boyutu farklı."}));
            }
        }
        Ok(
            json!({"database":check,"checkedFiles":hashes.len(),"errors":errors,"verifiedAt":SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis()}),
        )
    })();
    state.cancels.lock().unwrap().remove(&request);
    result
}

pub(crate) fn webhook_file(app: &tauri::AppHandle, hash: &str) -> Result<Vec<u8>, String> {
    hash_ok(hash)?;
    let path = root(app)?.join("blobs").join(hash);
    let (h, n) = hash_file(&path, None)?;
    if h != hash || n > 25 * 1024 * 1024 {
        return Err("Webhook dosyası bozuk veya 25 MiB sınırını aşıyor.".into());
    }
    fs::read(path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let p = std::env::temp_dir().join(format!("studio-archive-{}", stamp()));
            fs::create_dir_all(p.join("blobs")).unwrap();
            fs::create_dir_all(p.join("staging")).unwrap();
            Self(p)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn write_zip(path: &Path, files: Vec<(String, Vec<u8>)>, wrong: bool) {
        let mut z = ZipWriter::new(File::create(path).unwrap());
        let mut checks = serde_json::Map::new();
        for (name, bytes) in files {
            z.start_file(&name, SimpleFileOptions::default()).unwrap();
            z.write_all(&bytes).unwrap();
            checks.insert(
                name,
                json!(if wrong {
                    "0".repeat(64)
                } else {
                    format!("{:x}", Sha256::digest(&bytes))
                }),
            );
        }
        z.start_file("integrity.json", SimpleFileOptions::default())
            .unwrap();
        z.write_all(
            json!({"format":"discordasistan-integrity","version":1,"sha256":checks})
                .to_string()
                .as_bytes(),
        )
        .unwrap();
        z.finish().unwrap();
    }
    fn library(count: u64) -> Vec<(String, Vec<u8>)> {
        let job = "11111111-1111-1111-1111-111111111111";
        let data = b"abc";
        let hash = format!("{:x}", Sha256::digest(data));
        let path = format!("snapshots/{job}/messages/4/page-000001.json");
        let rows = json!([{"id":"500","channel_id":"4","content":"kurtarma","timestamp":"2026-11-09T10:00:00Z","author":{"id":"2","username":"Deniz"},"attachments":[{"id":"7","filename":"a.txt","size":3,"url":"https://cdn.discordapp.com/attachments/4/7/a.txt"}]}]);
        let manifest = json!({"format":"discordasistan-library","version":1,"jobs":[{"job":{"id":job,"version":1,"actor":"2","guild":{"id":"3","name":"Fixture"},"created":1794218400000u64,"upper":"501","channels":[{"id":"4","name":"genel","messages":count,"pages":1,"status":"done","cursor":"500"}],"phase":"done","attachments":true,"revision":0,"textBytes":123,"assetBytes":3,"error":""},"pages":[{"channel":"4","index":0,"path":path}],"assets":[{"job":job,"key":"attachments/4/7_a.txt","channel":"4","message":"500","id":"7","name":"a.txt","size":3,"diskHash":hash,"status":"saved","url":"https://cdn.discordapp.com/attachments/4/7/a.txt"}]}]});
        vec![
            ("manifest.json".into(), manifest.to_string().into_bytes()),
            (path, rows.to_string().into_bytes()),
            (format!("media/{hash}"), data.to_vec()),
        ]
    }
    #[test]
    fn portable_library_restore_is_lossless_remapped_and_searchable() {
        let f = Fixture::new();
        let path = f.0.join("test.zip");
        write_zip(&path, library(1), false);
        assert_eq!(verify_zip(&path, 1024 * 1024).unwrap()["files"], 3);
        let out = import_library(&f.0, &path, 1024, false, 1024 * 1024).unwrap();
        let job = index::text(&out["jobs"][0], "id");
        assert_ne!(job, "11111111-1111-1111-1111-111111111111");
        assert_eq!(out["jobs"][0]["nativeOnly"], true);
        let db = index::open(&f.0).unwrap();
        let r = index::search(&db, &[job.into()], &json!({"query":"kurtarma"}), 0, 50).unwrap();
        assert_eq!(r["total"], 1);
        assert_eq!(usage(&f.0).unwrap(), (3, 1));
        let again = import_library(&f.0, &path, 1024, false, 1024 * 1024).unwrap();
        assert_ne!(out["jobs"][0]["id"], again["jobs"][0]["id"]);
        assert_eq!(usage(&f.0).unwrap(), (3, 1));
    }
    #[test]
    fn drill_does_not_copy_media_and_bad_counts_roll_back() {
        let f = Fixture::new();
        let path = f.0.join("test.zip");
        write_zip(&path, library(1), false);
        assert!(import_library(&f.0, &path, 1024, true, 1024 * 1024).is_ok());
        assert_eq!(usage(&f.0).unwrap(), (0, 0));
        let bad = f.0.join("bad.zip");
        write_zip(&bad, library(2), false);
        assert!(import_library(&f.0, &bad, 1024, true, 1024 * 1024).is_err());
        let db = index::open(&f.0).unwrap();
        assert_eq!(
            db.query_row::<i64, _, _>("SELECT count(*) FROM snapshots", [], |r| r.get(0))
                .unwrap(),
            1
        );
        assert_eq!(
            db.query_row::<i64, _, _>("SELECT count(*) FROM builds", [], |r| r.get(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn altered_hash_path_traversal_and_zip_budgets_are_rejected() {
        let f = Fixture::new();
        let p = f.0.join("bad.zip");
        write_zip(&p, library(1), true);
        assert!(verify_zip(&p, 1024 * 1024).is_err());
        write_zip(&p, vec![("../escape".into(), vec![1])], false);
        assert!(verify_zip(&p, 1024 * 1024).is_err());
        write_zip(&p, library(1), false);
        assert!(verify_zip(&p, 10).is_err());
        for path in ["/root", "C:/x", "a/../b", "a\\b", "a//b"] {
            assert!(zip_path(path).is_err());
        }
    }
    #[test]
    fn malformed_metadata_and_missing_asset_records_are_rejected() {
        let f = Fixture::new();
        let path = f.0.join("bad.zip");
        for field in ["metadata", "assets"] {
            let mut files = library(1);
            let mut manifest: Value = serde_json::from_slice(&files[0].1).unwrap();
            if field == "metadata" {
                manifest["jobs"][0]["job"]["guild"]["name"] = json!({"bad":true});
            } else {
                manifest["jobs"][0]["assets"] = json!([]);
            }
            files[0].1 = manifest.to_string().into_bytes();
            write_zip(&path, files, false);
            assert!(import_library(&f.0, &path, 1024, true, 1024 * 1024).is_err());
        }
        let db = index::open(&f.0).unwrap();
        assert_eq!(
            db.query_row::<i64, _, _>("SELECT count(*) FROM snapshots", [], |r| r.get(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn cas_deduplicates_and_detects_corruption_and_reserves_inflight_budget() {
        let f = Fixture::new();
        let hash = format!("{:x}", Sha256::digest(b"abc"));
        for _ in 0..2 {
            let temp = f.0.join("staging").join(stamp());
            fs::write(&temp, b"abc").unwrap();
            install(&f.0, &temp, &hash, 3).unwrap();
        }
        assert_eq!(usage(&f.0).unwrap(), (3, 1));
        let state = Archives::default();
        let first = reserve(&state, &f.0, 20, 32).unwrap();
        assert!(reserve(&state, &f.0, 10, 32).is_err());
        drop(first);
        assert!(reserve(&state, &f.0, 10, 32).is_ok());
        fs::write(f.0.join("blobs").join(&hash), b"bad").unwrap();
        let temp = f.0.join("staging").join(stamp());
        fs::write(&temp, b"abc").unwrap();
        assert!(install(&f.0, &temp, &hash, 3).is_err());
    }
}
