use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
#[derive(Default)]
pub struct ClientTools(Mutex<HashMap<String, CachePlan>>);
#[derive(Clone, Serialize)]
pub struct Client {
    id: String,
    label: String,
    installed: bool,
    executable: Option<String>,
    cache_bytes: u64,
    cache_files: usize,
}
#[derive(Clone, Serialize, Deserialize)]
struct Entry {
    path: String,
    bytes: u64,
    modified: u128,
}
#[derive(Clone)]
struct CachePlan {
    client: String,
    root: PathBuf,
    entries: Vec<Entry>,
    created: u64,
}
#[derive(Serialize)]
pub struct Preview {
    ticket: String,
    client: String,
    files: usize,
    bytes: u64,
}
fn seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn choice(id: &str) -> Result<(&'static str, &'static str, &'static str), String> {
    match id {
        "stable" => Ok(("Discord", "discord", "Discord.exe")),
        "ptb" => Ok(("DiscordPTB", "discordptb", "DiscordPTB.exe")),
        "canary" => Ok(("DiscordCanary", "discordcanary", "DiscordCanary.exe")),
        _ => Err("İstemci seçimi geçersiz.".into()),
    }
}
fn plain(path: &Path) -> Result<fs::Metadata, String> {
    let m = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return Err("Bağlantı/junction içeren önbelleğe işlem yapılmaz.".into());
        }
    }
    if m.file_type().is_symlink() {
        return Err("Bağlantı içeren önbelleğe işlem yapılmaz.".into());
    }
    Ok(m)
}
fn cache_root(id: &str) -> Result<PathBuf, String> {
    let (_, profile, _) = choice(id)?;
    Ok(
        PathBuf::from(std::env::var_os("APPDATA").ok_or("Windows profil yolu bulunamadı.")?)
            .join(profile),
    )
}
fn scan(root: &Path) -> Result<Vec<Entry>, String> {
    let mut all = vec![];
    if !root.exists() {
        return Ok(all);
    }
    plain(root)?;
    fn walk(p: &Path, root: &Path, out: &mut Vec<Entry>, depth: usize) -> Result<(), String> {
        if depth > 32 || out.len() > 100000 {
            return Err("Önbellek kapsamı sınırı aşıldı.".into());
        }
        let m = plain(p)?;
        if m.is_dir() {
            for e in fs::read_dir(p)
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
            {
                walk(&e.path(), root, out, depth + 1)?
            }
        } else if m.is_file() {
            out.push(Entry {
                path: p
                    .strip_prefix(root)
                    .map_err(|e| e.to_string())?
                    .to_string_lossy()
                    .into_owned(),
                bytes: m.len(),
                modified: m
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_nanos())
                    .unwrap_or(0),
            });
        }
        Ok(())
    }
    for name in ["Cache", "Code Cache", "GPUCache"] {
        let p = root.join(name);
        if p.exists() {
            walk(&p, root, &mut all, 0)?
        }
    }
    all.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(all)
}
fn executable(id: &str) -> Result<Option<PathBuf>, String> {
    let (folder, _, name) = choice(id)?;
    let root = PathBuf::from(
        std::env::var_os("LOCALAPPDATA").ok_or("Windows yerel veri yolu bulunamadı.")?,
    )
    .join(folder);
    if !root.is_dir() {
        return Ok(None);
    }
    plain(&root)?;
    let mut apps = fs::read_dir(&root)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().starts_with("app-"))
        .map(|e| e.path())
        .collect::<Vec<_>>();
    apps.sort_by_key(|p| {
        p.file_name()
            .unwrap()
            .to_string_lossy()
            .trim_start_matches("app-")
            .split('.')
            .map(|s| s.parse::<u32>().unwrap_or(0))
            .collect::<Vec<_>>()
    });
    for dir in apps.into_iter().rev() {
        plain(&dir)?;
        let p = dir.join(name);
        if p.is_file() {
            plain(&p)?;
            return Ok(Some(p));
        }
    }
    Ok(None)
}
fn inventory() -> Result<Vec<Client>, String> {
    let mut out = vec![];
    for id in ["stable", "ptb", "canary"] {
        let exe = executable(id)?;
        let entries = scan(&cache_root(id)?)?;
        out.push(Client {
            id: id.into(),
            label: match id {
                "stable" => "Discord Stable",
                "ptb" => "Discord PTB",
                _ => "Discord Canary",
            }
            .into(),
            installed: exe.is_some(),
            executable: exe.map(|p| p.to_string_lossy().into_owned()),
            cache_files: entries.len(),
            cache_bytes: entries.iter().map(|e| e.bytes).sum(),
        });
    }
    Ok(out)
}
#[tauri::command]
pub async fn client_cache_prepare(
    client: String,
    state: tauri::State<'_, ClientTools>,
) -> Result<Preview, String> {
    let root = cache_root(&client)?;
    let read_root = root.clone();
    let entries = tauri::async_runtime::spawn_blocking(move || scan(&read_root))
        .await
        .map_err(|e| e.to_string())??;
    let ticket = format!(
        "{}-{}",
        seconds(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let p = Preview {
        ticket: ticket.clone(),
        client: client.clone(),
        files: entries.len(),
        bytes: entries.iter().map(|e| e.bytes).sum(),
    };
    let mut s = state.0.lock().map_err(|_| "Önbellek kilidi açılamadı.")?;
    s.clear();
    s.insert(
        ticket,
        CachePlan {
            client,
            root,
            entries,
            created: seconds(),
        },
    );
    Ok(p)
}
fn digest(entries: &[Entry]) -> Vec<u8> {
    Sha256::digest(serde_json::to_vec(entries).unwrap()).to_vec()
}
fn clean(plan: CachePlan) -> Result<String, String> {
    if seconds().saturating_sub(plan.created) > 600 {
        return Err("Önbellek inceleme süresi doldu.".into());
    }
    let fresh = scan(&plan.root)?;
    if digest(&fresh) != digest(&plan.entries) {
        return Err("Önbellek incelemeden sonra değişti; yeniden incele.".into());
    }
    let mut removed = 0;
    for e in plan.entries {
        let rel = Path::new(&e.path);
        if rel.is_absolute()
            || rel
                .components()
                .any(|c| !matches!(c, std::path::Component::Normal(_)))
            || !matches!(
                rel.components().next().and_then(|c| c.as_os_str().to_str()),
                Some("Cache" | "Code Cache" | "GPUCache")
            )
        {
            return Err("Önbellek hedefi kapsam dışında.".into());
        }
        let p = plan.root.join(rel);
        let mut parent = plan.root.clone();
        plain(&parent)?;
        if let Some(prefix) = rel.parent() {
            for part in prefix.components() {
                parent.push(part.as_os_str());
                plain(&parent)?;
            }
        }
        let m = plain(&p)?;
        if m.len() != e.bytes
            || m.modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0)
                != e.modified
        {
            return Err(format!(
                "{removed} dosyadan sonra önbellek değişti; kalan dosyalar korundu."
            ));
        }
        fs::remove_file(p)
            .map_err(|_| format!("{removed} dosya temizlendi; kilitli dosyada duruldu."))?;
        removed += 1;
    }
    Ok(format!(
        "{}: {removed} önbellek dosyası temizlendi. Ayarlar ve oturum dosyaları korunur.",
        plan.client
    ))
}
#[tauri::command]
pub async fn client_cache_apply(
    ticket: String,
    state: tauri::State<'_, ClientTools>,
) -> Result<String, String> {
    crate::vencord::discord_closed()?;
    let plan = state
        .0
        .lock()
        .map_err(|_| "Önbellek kilidi açılamadı.")?
        .remove(&ticket)
        .ok_or("Önbellek incelemesi bulunamadı veya kullanıldı.")?;
    tauri::async_runtime::spawn_blocking(move || clean(plan))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn client_open(client: String) -> Result<(), String> {
    let exe = executable(&client)?.ok_or("Seçili Discord sürümü kurulu değil.")?;
    std::process::Command::new(exe)
        .spawn()
        .map_err(|_| "Discord açılamadı.")?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cleaning_is_limited_to_cache_and_preserves_settings() {
        let root = std::env::temp_dir().join(format!(
            "studio-cache-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("Cache/Cache_Data")).unwrap();
        fs::create_dir(root.join("Local Storage")).unwrap();
        fs::write(root.join("Cache/Cache_Data/a"), "cache").unwrap();
        fs::write(root.join("Local Storage/keep"), "preserve").unwrap();
        let entries = scan(&root).unwrap();
        assert_eq!(entries.len(), 1);
        clean(CachePlan {
            root: root.clone(),
            client: "fixture".into(),
            entries,
            created: seconds(),
        })
        .unwrap();
        assert!(root.join("Local Storage/keep").is_file());
        assert!(!root.join("Cache/Cache_Data/a").exists());
        assert_eq!(root.parent(), Some(std::env::temp_dir().as_path()));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn changed_cache_is_preserved() {
        let root = std::env::temp_dir().join(format!(
            "studio-cache-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("GPUCache")).unwrap();
        fs::write(root.join("GPUCache/a"), "old").unwrap();
        let entries = scan(&root).unwrap();
        fs::write(root.join("GPUCache/a"), "new data").unwrap();
        assert!(clean(CachePlan {
            root: root.clone(),
            client: "fixture".into(),
            entries,
            created: seconds()
        })
        .is_err());
        assert!(root.join("GPUCache/a").is_file());
        assert_eq!(root.parent(), Some(std::env::temp_dir().as_path()));
        fs::remove_dir_all(root).unwrap();
    }
}

#[tauri::command]
pub async fn client_inventory() -> Result<Vec<Client>, String> {
    tauri::async_runtime::spawn_blocking(inventory)
        .await
        .map_err(|e| e.to_string())?
}

pub(crate) fn source_target(channel: &str) -> Result<PathBuf, String> {
    let exe = executable(channel)?.ok_or("Seçili Discord sürümü kurulu değil.")?;
    installation_root(&exe)
}
fn installation_root(exe: &Path) -> Result<PathBuf, String> {
    let version = exe.parent().ok_or("Discord yolu bulunamadı.")?;
    if !version.file_name().is_some_and(|n| n.to_string_lossy().starts_with("app-")) {
        return Err("Discord sürüm klasörü doğrulanamadı.".into());
    }
    Ok(version.parent().ok_or("Discord kurulum kökü bulunamadı.")?.to_path_buf())
}
#[cfg(test)]
mod custom_target_tests {
    #[test]
    #[ignore = "Read-only shared source process probe; requires STUDIO_SOURCE_PROBE_ROOT and VARIANT"]
    fn shared_source_process_probe() {
        let root=std::path::PathBuf::from(std::env::var_os("STUDIO_SOURCE_PROBE_ROOT").expect("probe root required"));
        let variant=std::env::var("STUDIO_SOURCE_PROBE_VARIANT").expect("probe variant required");
        let mut found=super::running_source_clients(&root,&variant).unwrap();found.sort();
        println!("Open clients sharing {}: {:?}",root.display(),found);
        if let Ok(expected)=std::env::var("STUDIO_SOURCE_PROBE_CLIENTS") {
            let mut expected:Vec<_>=expected.split(',').map(String::from).collect();expected.sort();assert_eq!(found,expected);
        }
    }
    #[test]
    fn installer_receives_the_discord_root_not_the_app_version_directory() {
        assert_eq!(super::installation_root(std::path::Path::new("C:/DiscordPTB/app-1.2.3/DiscordPTB.exe")).unwrap(), std::path::PathBuf::from("C:/DiscordPTB"));
        assert!(super::installation_root(std::path::Path::new("C:/Other/Discord.exe")).is_err());
    }
    #[test]
    fn arbitrary_client_paths_and_commands_are_rejected() {
        for channel in ["auto", "../Discord", "stable -install", "C:\\Discord", ""] {
            assert!(super::source_target(channel).is_err());
        }
    }
}
// Current installers may replace app.asar with a directory containing a tiny loader.
// Inspect active loader paths; settings folders and _app.asar backups do not prove installation.
fn detect_modification(dir: &Path) -> &'static str {
    let mut files = vec![
        dir.join("resources/app.asar/index.js"),
        dir.join("resources/app/index.js"),
        dir.join("resources/app.asar"),
    ];
    if let Ok(entries) = fs::read_dir(dir.join("modules")) {
        for entry in entries.flatten().take(100) {
            if entry.file_name().to_string_lossy().starts_with("discord_desktop_core-") {
                files.push(entry.path().join("discord_desktop_core/index.js"));
            }
        }
    }
    for file in files {
        let Ok(metadata) = plain(&file) else {continue;};
        if !metadata.is_file() || metadata.len() > 2 * 1024 * 1024 {continue;}
        let Ok(bytes) = fs::read(file) else {continue;};
        let text = String::from_utf8_lossy(&bytes).to_ascii_lowercase();
        if text.contains("equicord") {return "Equicord";}
        if text.contains("vencord") {return "Vencord";}
    }
    "Tespit edilmedi"
}
pub(crate) fn installed_modification(channel: &str) -> Result<&'static str, String> {
    let exe=executable(channel)?.ok_or("Seçili Discord sürümü kurulu değil.")?;
    Ok(detect_modification(exe.parent().ok_or("Discord yolu bulunamadı.")?))
}
pub(crate) fn source_applied(channel: &str, root: &Path, variant: &str) -> Result<bool, String> {
    let Some(exe) = executable(channel)? else { return Ok(false); };
    let dir = exe.parent().ok_or("Discord yolu bulunamadı.")?;
    Ok(loader_matches_source(dir, root, variant))
}
#[cfg(windows)]
pub(crate) fn running_source_clients(root: &Path, variant: &str) -> Result<Vec<String>, String> {
    use windows_sys::Win32::{Foundation::{CloseHandle, GetLastError, INVALID_HANDLE_VALUE}, System::{Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS}, Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION}}};
    let mut candidates=Vec::new();
    for channel in ["stable","ptb","canary"] {
        if source_applied(channel,root,variant)? {
            candidates.push((channel,source_target(channel)?.canonicalize().map_err(|_|"Discord kurulum yolu okunamadı.")?,choice(channel)?.2));
        }
    }
    unsafe {
        let snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
        if snapshot==INVALID_HANDLE_VALUE {return Err("Ortak kaynağı kullanan Discord süreçleri okunamadı.".into());}
        let result=(|| {
            let mut found=Vec::new();
            let mut entry:PROCESSENTRY32W=std::mem::zeroed();entry.dwSize=std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut more=Process32FirstW(snapshot,&mut entry);
            if more==0 {return Err("Discord süreç listesi okunamadı.".into());}
            while more!=0 {
                let len=entry.szExeFile.iter().position(|c|*c==0).unwrap_or(entry.szExeFile.len());
                let name=String::from_utf16_lossy(&entry.szExeFile[..len]);
                if let Some((channel,installation,_))=candidates.iter().find(|(_,_,expected)|name.eq_ignore_ascii_case(expected)) {
                    let handle=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,0,entry.th32ProcessID);
                    if handle.is_null() {if GetLastError()==87 {more=Process32NextW(snapshot,&mut entry);continue;}return Err("Ortak kaynağı kullanan Discord sürümü doğrulanamadı. Açık Discord sürümlerini kapatıp yeniden dene.".into());}
                    let mut buffer=vec![0u16;32768];let mut size=buffer.len() as u32;
                    let queried=QueryFullProcessImageNameW(handle,0,buffer.as_mut_ptr(),&mut size);CloseHandle(handle);
                    if queried==0 {return Err("Discord süreç yolu okunamadı.".into());}
                    if let Ok(actual)=PathBuf::from(String::from_utf16_lossy(&buffer[..size as usize])).canonicalize() {
                        if actual.starts_with(installation) && !found.iter().any(|c|c==channel) {found.push(channel.to_string());}
                    }
                }
                more=Process32NextW(snapshot,&mut entry);
            }
            Ok(found)
        })();
        CloseHandle(snapshot);result
    }
}
#[cfg(not(windows))]
pub(crate) fn running_source_clients(_: &Path, _: &str) -> Result<Vec<String>, String> {Err("Discord süreç denetimi Windows gerektirir.".into())}
fn loader_matches_source(dir: &Path, root: &Path, variant: &str) -> bool {
    let expected = root.join(if variant == "equicord" {"dist/desktop/patcher.js"} else {"dist/patcher.js"});
    let mut candidates = vec![dir.join("resources/app.asar/index.js"), dir.join("resources/app/index.js"), dir.join("resources/app.asar")];
    if let Ok(entries) = fs::read_dir(dir.join("modules")) { for entry in entries.flatten().take(100) { if entry.file_name().to_string_lossy().starts_with("discord_desktop_core-") { candidates.push(entry.path().join("discord_desktop_core/index.js")); } } }
    for path in candidates {
        if !plain(&path).is_ok_and(|m| m.is_file() && m.len() <= 2 * 1024 * 1024) { continue; }
        if let Ok(bytes) = fs::read(path) {
            let Some(text) = loader_script(&bytes) else { return false; };
            // The first active loader wins; an old module marker cannot make another source ready.
            let lower = text.to_ascii_lowercase();
            if requires_entrypoint(&text, &expected) { return true; }
            if lower.contains("patcher.js") || lower.contains("vencord") || lower.contains("equicord") {
                return false;
            }
        }
    }
    false
}
fn normalized_loader_path(path: &str) -> String {
    path.replace('\\', "/").trim_start_matches("//?/").trim_end_matches('/').to_lowercase()
}
fn requires_entrypoint(script: &str, expected: &Path) -> bool {
    let paths = regex::Regex::new(r#"\brequire\s*\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)"#).unwrap();
    let expected_path = normalized_loader_path(&expected.to_string_lossy());
    let Some(directory) = expected.parent() else { return false; };
    let expected_dir = normalized_loader_path(&directory.to_string_lossy());
    for capture in paths.captures_iter(script) {
        let literal = &capture[1];
        let json = if literal.starts_with('\'') { format!("\"{}\"", literal[1..literal.len()-1].replace("\\'", "'").replace('"', "\\\"")) } else { literal.to_string() };
        let Ok(target) = serde_json::from_str::<String>(&json) else { continue; };
        let target = normalized_loader_path(&target);
        if target == expected_path { return true; }
        if target == expected_dir {
            // Node resolves require(directory) through package.json.main. Do not
            // accept a matching directory string unless it resolves to our patcher.
            let package = directory.join("package.json");
            if !plain(&package).is_ok_and(|m| m.is_file() && m.len() <= 64 * 1024) { continue; }
            let Ok(bytes) = fs::read(package) else { continue; };
            let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) else { continue; };
            if matches!(value["main"].as_str(), Some("patcher.js" | "./patcher.js")) && plain(expected).is_ok_and(|m| m.is_file()) { return true; }
        }
    }
    false
}
fn loader_script(bytes: &[u8]) -> Option<String> {
    if !bytes.starts_with(&4u32.to_le_bytes()) { return String::from_utf8(bytes.to_vec()).ok(); }
    // The official installers store a tiny index.js + package.json inside ASAR.
    // Decode its header and entry offsets instead of searching binary/archive metadata.
    let word = |at: usize| -> Option<usize> { Some(u32::from_le_bytes(bytes.get(at..at+4)?.try_into().ok()?) as usize) };
    let data_start = 8usize.checked_add(word(4)?)?;
    let json_end = 16usize.checked_add(word(12)?)?;
    if json_end > data_start || data_start > bytes.len() { return None; }
    let header: serde_json::Value = serde_json::from_slice(bytes.get(16..json_end)?).ok()?;
    let file = |name: &str| -> Option<&[u8]> {
        let mut files = &header["files"];
        let mut entry = &serde_json::Value::Null;
        for part in name.trim_start_matches("./").split('/') {
            if part.is_empty() || part == ".." || part.contains('\\') { return None; }
            entry = files.get(part)?; files = &entry["files"];
        }
        if entry.get("link").is_some() || entry["unpacked"] == true { return None; }
        let offset: usize = entry["offset"].as_str()?.parse().ok()?;
        let size: usize = entry["size"].as_u64()?.try_into().ok()?;
        if size > 64 * 1024 { return None; }
        let start = data_start.checked_add(offset)?;
        bytes.get(start..start.checked_add(size)?)
    };
    let package: serde_json::Value = serde_json::from_slice(file("package.json")?).ok()?;
    let main = package["main"].as_str().unwrap_or("index.js");
    String::from_utf8(file(main)?.to_vec()).ok()
}
#[tauri::command]
pub async fn source_clients() -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(inspect_source_clients)
        .await.map_err(|_| "Discord kurulumları okunamadı.".to_string())?
}

fn inspect_source_clients() -> Result<Vec<serde_json::Value>, String> {
    ["stable", "ptb", "canary"].iter().map(|id| {
        let exe = executable(id)?;
        let modification = exe.as_ref().and_then(|p| p.parent()).map(detect_modification).unwrap_or("Tespit edilmedi");
        Ok(serde_json::json!({"id":id,"installed":exe.is_some(),"modification":modification}))
    }).collect()
}
#[cfg(test)]
mod modification_tests {
    use super::*;
    fn asar(index: &str, extra_package: &str) -> Vec<u8> {
        let package = format!(r#"{{"name":"discord","main":"index.js","description":{}}}"#, serde_json::to_string(extra_package).unwrap());
        let header = serde_json::to_vec(&serde_json::json!({"files":{
            "index.js":{"size":index.len(),"offset":"0"},
            "package.json":{"size":package.len(),"offset":index.len().to_string()}
        }})).unwrap();
        let aligned = (header.len() + 3) & !3;
        let mut bytes = vec![];
        for value in [4, aligned + 8, aligned + 4, header.len()] { bytes.extend_from_slice(&(value as u32).to_le_bytes()); }
        bytes.extend_from_slice(&header); bytes.resize(16 + aligned, 0);
        bytes.extend_from_slice(index.as_bytes()); bytes.extend_from_slice(package.as_bytes()); bytes
    }
    #[test]
    fn official_compact_asar_directory_loader_resolves_source_package_entrypoint() {
        for variant in ["equicord", "vencord"] {
            let f=Fixture::new();
            let root=f.0.join("source with spaces");
            let output=root.join(if variant=="equicord" {"dist/desktop"} else {"dist"});
            fs::create_dir_all(&output).unwrap();
            fs::write(output.join("package.json"), br#"{"main":"patcher.js"}"#).unwrap();
            fs::write(output.join("patcher.js"), "// source patcher").unwrap();
            let script=format!("require({})",serde_json::to_string(&output.to_string_lossy()).unwrap());
            f.write("resources/app.asar", &asar(&script, ""));
            assert!(loader_matches_source(&f.0,&root,variant));
            fs::write(output.join("package.json"), br#"{"main":"other.js"}"#).unwrap();
            assert!(!loader_matches_source(&f.0,&root,variant), "Directory must actually resolve to patcher.js");
            fs::write(output.join("package.json"), br#"{"main":"./patcher.js"}"#).unwrap();
            assert!(loader_matches_source(&f.0,&root,variant));
        }
    }
    #[test]
    fn asar_metadata_and_similarly_named_sources_cannot_forge_an_active_loader() {
        let f=Fixture::new();
        let root=PathBuf::from("C:/Custom/Equicord");
        let fake=r#"require("C:\\Custom\\Equicord\\dist\\desktop\\patcher.js")"#;
        f.write("resources/app.asar", &asar("require('./core.asar')", fake));
        assert!(!loader_matches_source(&f.0,&root,"equicord"));
        f.write("resources/app.asar", &asar(r#"require("C:\\Custom\\Equicord-other\\dist\\desktop\\patcher.js")"#, ""));
        assert!(!loader_matches_source(&f.0,&root,"equicord"));
        let mut broken=asar(fake, ""); broken[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
        f.write("resources/app.asar", &broken);
        f.write("modules/discord_desktop_core-1/discord_desktop_core/index.js",fake.as_bytes());
        assert!(!loader_matches_source(&f.0,&root,"equicord"), "A corrupt active archive must not fall back to a stale module");
    }
    #[test]
    #[ignore = "Read-only current Discord source verification; requires STUDIO_SOURCE_PROBE_ROOT/VARIANT/CHANNEL"]
    fn local_source_loader_probe() {
        let root=PathBuf::from(std::env::var_os("STUDIO_SOURCE_PROBE_ROOT").expect("probe root required"));
        let variant=std::env::var("STUDIO_SOURCE_PROBE_VARIANT").expect("probe variant required");
        let channel=std::env::var("STUDIO_SOURCE_PROBE_CHANNEL").expect("probe channel required");
        let exe=executable(&channel).unwrap().expect("selected executable required");
        println!("Selected executable: {}",exe.display());
        let archive=exe.parent().unwrap().join("resources/app.asar");
        if let Ok(bytes)=fs::read(&archive) {println!("Active loader: {:?}",loader_script(&bytes));}
        assert!(source_applied(&channel,&root,&variant).unwrap(), "Selected Discord must resolve to {}",root.display());
    }
    #[test]
    fn readiness_requires_selected_source_loader_not_a_standard_install_or_old_marker() {
        let f=Fixture::new();
        let root=PathBuf::from("C:/Users/Another Person/Desktop/Equicord");
        f.write("resources/app.asar/index.js",br#"require('C:\\Users\\Another Person\\Desktop\\Equicord\\dist\\desktop\\patcher.js');"#);
        assert!(loader_matches_source(&f.0,&root,"equicord"));
        assert!(!loader_matches_source(&f.0,&PathBuf::from("C:/Users/Other Person/Desktop/Equicord"),"equicord"));
        f.write("resources/app.asar/index.js",br#"require('C:/Users/Another Person/AppData/Roaming/Equicord/dist/patcher.js');"#);
        f.write("modules/discord_desktop_core-1/discord_desktop_core/index.js",br#"require('C:/Users/Another Person/Desktop/Equicord/dist/desktop/patcher.js');"#);
        assert!(!loader_matches_source(&f.0,&root,"equicord"));
    }
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("studio-mod-detection-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
            fs::create_dir_all(&path).unwrap();Self(path)
        }
        fn write(&self, path: &str, bytes: &[u8]) {
            let file=self.0.join(path);fs::create_dir_all(file.parent().unwrap()).unwrap();fs::write(file,bytes).unwrap();
        }
    }
    impl Drop for Fixture {fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
    #[test]
    fn directory_asar_equicord_loader_is_detected_without_reading_backup() {
        let f=Fixture::new();
        f.write("resources/app.asar/index.js",br#"require("C:\\Custom\\EQUICORD\\dist\\desktop\\patcher.js");"#);
        f.write("resources/_app.asar",b"original Discord archive");
        assert_eq!(detect_modification(&f.0),"Equicord");
    }
    #[test]
    fn legacy_folder_compact_asar_and_desktop_core_loaders_remain_supported() {
        for path in ["resources/app/index.js","resources/app.asar","modules/discord_desktop_core-2/discord_desktop_core/index.js"] {
            let f=Fixture::new();f.write(path,b"require('C:/Vencord/dist/patcher.js');");assert_eq!(detect_modification(&f.0),"Vencord", "{path}");
        }
    }
    #[test]
    fn active_loader_takes_precedence_over_stale_other_mod_marker() {
        let f=Fixture::new();f.write("resources/app.asar/index.js",b"require('C:/Equicord/patcher.js');");f.write("modules/discord_desktop_core-1/discord_desktop_core/index.js",b"require('C:/Vencord/patcher.js');");
        assert_eq!(detect_modification(&f.0),"Equicord");
    }
    #[test]
    fn vanilla_backup_and_unreadable_or_oversized_candidates_do_not_imply_a_mod() {
        let f=Fixture::new();f.write("resources/_app.asar",b"Equicord old backup");f.write("resources/app/index.js",b"module.exports = require('./core.asar');");
        assert_eq!(detect_modification(&f.0),"Tespit edilmedi");
        f.write("resources/app.asar",&vec![b'e';2*1024*1024+1]);assert_eq!(detect_modification(&f.0),"Tespit edilmedi");
    }
    #[test]
    #[ignore = "Explicit read-only local installation probe; requires STUDIO_MOD_PROBE_DIR and STUDIO_MOD_PROBE_EXPECTED"]
    fn local_installation_probe() {
        let dir=PathBuf::from(std::env::var_os("STUDIO_MOD_PROBE_DIR").expect("probe path required"));
        let expected=std::env::var("STUDIO_MOD_PROBE_EXPECTED").expect("expected mod required");
        assert_eq!(detect_modification(&dir),expected);
    }
}

#[cfg(windows)]
pub(crate) fn close_selected(channel: &str) -> Result<(), String> {
    let (_, _, expected_name) = choice(channel)?;
    let selected = source_target(channel)?.canonicalize().map_err(|_| "Discord kurulum yolu okunamadı.")?;
    close_installation(&selected, expected_name)
}
// A failed termination request may mean that another Discord process already
// started this process's asynchronous shutdown. Its eventual exit is authoritative.
fn terminate_and_confirm(
    terminate: impl FnOnce() -> Result<(), u32>,
    wait: impl FnOnce() -> Result<bool, u32>,
) -> Result<(), String> {
    let termination = terminate();
    match wait() {
        Ok(true) => Ok(()),
        Ok(false) => Err(match termination {
            Ok(()) => "Discord kapanışı zaman aşımına uğradı.".into(),
            Err(code) => format!("Discord hâlâ çalışıyor. Seçili Discord’u tamamen kapatıp yeniden dene. Windows hata kodu: {code}."),
        }),
        Err(code) => Err(format!("Discord kapanışı doğrulanamadı. Windows hata kodu: {code}.")),
    }
}
fn confirm_shutdown(
    mut close_pass: impl FnMut() -> Result<bool, String>,
    mut retry: impl FnMut() -> bool,
) -> Result<(), String> {
    loop {
        let error = match close_pass() {
            Ok(true) => return Ok(()),
            Ok(false) => "Discord hâlâ çalışıyor. Tamamen kapatıp yeniden dene.".into(),
            Err(error) => error,
        };
        if !retry() { return Err(error); }
    }
}
#[cfg(windows)]
fn close_installation(selected: &Path, expected_name: &str) -> Result<(), String> {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(12);
    confirm_shutdown(|| close_installation_pass(selected, expected_name), || {
        if std::time::Instant::now() >= deadline { return false; }
        std::thread::sleep(std::time::Duration::from_millis(100));
        true
    })
}
#[cfg(windows)]
fn close_installation_pass(selected: &Path, expected_name: &str) -> Result<bool, String> {
    use windows_sys::Win32::{Foundation::{CloseHandle, GetLastError, INVALID_HANDLE_VALUE}, System::{Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS}, Threading::{OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE}}};
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE { return Err("Discord süreçleri okunamadı.".into()); }
        let result: Result<bool, String> = (|| {
            let mut found_running = false;
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut more = Process32FirstW(snapshot, &mut entry);
            if more == 0 { return Err("Discord süreç listesi okunamadı.".into()); }
            while more != 0 {
                let len = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                if name.eq_ignore_ascii_case(expected_name) {
                    let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | 0x00100000, 0, entry.th32ProcessID);
                    if handle.is_null() { if GetLastError() == 87 { more = Process32NextW(snapshot, &mut entry); continue; } return Err("Seçili Discord kapatılamadı. Erişim izinlerini kontrol et.".into()); }
                    let stopped: Result<(), String> = (|| {
                        if WaitForSingleObject(handle, 0) == 0 { return Ok(()); }
                        let mut buffer = vec![0u16; 32768]; let mut size = buffer.len() as u32;
                        if QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size) == 0 { return Err("Discord süreç yolu doğrulanamadı.".into()); }
                        let path = PathBuf::from(String::from_utf16_lossy(&buffer[..size as usize]));
                        let actual = path.canonicalize().map_err(|_| "Discord süreç yolu çözülemedi.")?;
                        if actual.starts_with(selected) {
                            found_running = true;
                            terminate_and_confirm(
                                || if TerminateProcess(handle, 0) != 0 { Ok(()) } else { Err(GetLastError()) },
                                || match WaitForSingleObject(handle, 5000) {
                                    0 => Ok(true),
                                    258 => Ok(false),
                                    _ => Err(GetLastError()),
                                },
                            )?;
                        }
                        Ok(())
                    })();
                    CloseHandle(handle); stopped?;
                }
                more = Process32NextW(snapshot, &mut entry);
            }
            // Confirm against a new snapshot even after every captured process exited.
            // A stale snapshot must not turn a normal multi-process shutdown into a failure.
            Ok(!found_running)
        })();
        CloseHandle(snapshot); result
    }
}
#[cfg(not(windows))]
pub(crate) fn close_selected(_channel: &str) -> Result<(), String> { Err("Discord otomatik yeniden başlatma Windows gerektirir.".into()) }

#[cfg(test)]
mod shutdown_tests {
    use super::*;

    #[test]
    fn access_denied_during_termination_still_waits_for_eventual_exit() {
        let calls = std::cell::RefCell::new(Vec::new());
        let result = terminate_and_confirm(
            || { calls.borrow_mut().push("terminate"); Err(5) },
            || { calls.borrow_mut().push("wait"); Ok(true) },
        );
        assert!(result.is_ok());
        assert_eq!(*calls.borrow(), ["terminate", "wait"]);
    }

    #[test]
    fn live_processes_and_unverifiable_waits_are_never_reported_as_closed() {
        assert!(terminate_and_confirm(|| Err(5), || Ok(false)).unwrap_err().contains("hâlâ çalışıyor"));
        assert!(terminate_and_confirm(|| Ok(()), || Ok(false)).unwrap_err().contains("zaman aşımı"));
        assert!(terminate_and_confirm(|| Ok(()), || Err(6)).unwrap_err().contains("doğrulanamadı"));
    }

    #[test]
    fn stale_snapshot_errors_are_retried_until_a_fresh_snapshot_confirms_exit() {
        let mut passes = std::collections::VecDeque::from([Err("stale process".into()), Ok(false), Ok(true)]);
        let mut retries = 0;
        confirm_shutdown(|| passes.pop_front().unwrap(), || { retries += 1; true }).unwrap();
        assert_eq!(retries, 2);
        assert!(passes.is_empty());
        let error = confirm_shutdown(|| Err("permission denied".into()), || false).unwrap_err();
        assert_eq!(error, "permission denied");
    }

    #[cfg(windows)]
    #[test]
    fn closes_only_the_selected_installation_and_accepts_already_closed_processes() {
        use std::os::windows::process::CommandExt;
        use std::process::{Child, Command, Stdio};
        struct Fixture { root: PathBuf, children: Vec<Child> }
        impl Drop for Fixture {
            fn drop(&mut self) {
                for child in &mut self.children { let _ = child.kill(); let _ = child.wait(); }
                if self.root.starts_with(std::env::temp_dir()) && self.root.file_name().unwrap().to_string_lossy().starts_with("studio-close-") { let _ = fs::remove_dir_all(&self.root); }
            }
        }
        let mut fixture = Fixture { root: std::env::temp_dir().join(format!("studio-close-{}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos())), children: vec![] };
        let original = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32/cmd.exe");
        let name = "studio-close-fixture.exe";
        for install in ["selected", "other"] {
            let dir = fixture.root.join(install).join("app-1");
            fs::create_dir_all(&dir).unwrap();
            let exe = dir.join(name); fs::copy(&original, &exe).unwrap();
            let child = Command::new(exe).args(["/D", "/Q", "/C", "set /p waiting="])
                .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(0x08000000).spawn().unwrap();
            fixture.children.push(child);
        }
        let selected = fixture.root.join("selected").canonicalize().unwrap();
        assert!(fixture.children.iter_mut().all(|c| c.try_wait().unwrap().is_none()));
        close_installation(&selected, name).unwrap();
        assert!(fixture.children[0].try_wait().unwrap().is_some());
        assert!(fixture.children[1].try_wait().unwrap().is_none(), "Another installation must remain open");
        close_installation(&selected, name).unwrap();
    }
}
