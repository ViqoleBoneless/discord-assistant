#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod locale;
mod scheduler;
mod webhook_extra;
mod maintenance;
mod updater;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, path::{Path, PathBuf}, sync::Mutex, time::{SystemTime, UNIX_EPOCH}};
use tauri::Manager;
mod network;
mod rate_limit;
mod archive_index;
mod archive_native;
mod plugin_login;
mod desktop;
mod download_guard;
mod external;
mod presence;
mod vencord;
mod installer;
mod vault;
mod source_build;
mod manager;
mod security;
mod template_store;
mod template_validation;
mod client_tools;
mod inspector;
mod analytics;
mod export;

#[derive(Deserialize, Default)]
struct Author {
    username: Option<String>,
    global_name: Option<String>,
}
#[derive(Deserialize)]
struct BackupMessage {
    author: Option<Author>,
    content: String,
    timestamp: String,
}
#[derive(Serialize, Deserialize)]
struct Message {
    author: String,
    text: String,
    date: String,
}
#[derive(Serialize, Deserialize, Clone)]
struct Entry {
    id: String,
    name: String,
    count: usize,
    imported: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}
#[derive(Serialize, Deserialize)]
struct Archive {
    entry: Entry,
    messages: Vec<Message>,
}

fn directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join("library");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}
fn read_archive(path: PathBuf) -> Result<Archive, String> {
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 64 * 1024 * 1024 { return Err("Yerel arşiv boyut sınırını aşıyor.".into()); }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Arşiv okunamadı: {e}"))
}
#[derive(Serialize, Deserialize)]
struct ArchiveIndex { size: u64, modified: u128, entry: Entry }
fn archive_stamp(path: &Path) -> Result<(u64, u128), String> {
    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_file() { return Err("Arşiv normal bir dosya değil.".into()); }
    Ok((metadata.len(), metadata.modified().map_err(|e| e.to_string())?.duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos()))
}
fn indexed_entry(path: &Path, index: &Path, id: &str) -> Entry {
    let stamp = archive_stamp(path);
    let cached = fs::metadata(index).ok().filter(|m| m.len() <= 64 * 1024)
        .and_then(|_| fs::read(index).ok()).and_then(|bytes| serde_json::from_slice::<ArchiveIndex>(&bytes).ok());
    if let (Ok((size, modified)), Some(cached)) = (&stamp, cached) {
        if cached.size == *size && cached.modified == *modified && cached.entry.id == id { return cached.entry; }
    }
    let parsed = stamp.as_ref().map_err(Clone::clone).and_then(|_| read_archive(path.to_path_buf()))
        .and_then(|archive| if archive.entry.id == id { Ok(archive.entry) } else { Err("Arşiv kimliği dosya adıyla eşleşmiyor.".into()) });
    let entry = parsed.unwrap_or_else(|_| Entry { id: id.into(), name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(), count: 0,
        imported: stamp.as_ref().map(|(_, modified)| (modified / 1_000_000) as u64).unwrap_or(0),
        error: Some("Bu arşiv okunamadı veya bozuk. Özgün dosyadan yeniden içe aktar; diğer arşivler kullanılabilir.".into()) });
    // Cache metadata separately. A size/mtime change invalidates both healthy and damaged entries.
    if let Ok((size, modified)) = stamp {
        if let Ok(bytes) = serde_json::to_vec(&ArchiveIndex { size, modified, entry: entry.clone() }) {
            let temporary = index.with_extension(format!("{}.tmp", SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()));
            if fs::write(&temporary, bytes).is_ok() && fs::rename(&temporary, index).is_err() { let _ = fs::remove_file(&temporary); }
        }
    }
    entry
}
fn list_library(dir: &Path) -> Result<Vec<Entry>, String> {
    let mut entries = Vec::new();
    let index = dir.join("metadata-v1");
    // Failure to cache metadata must not prevent reading the original archives.
    let _ = fs::create_dir_all(&index);
    for item in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let path = item.path();
        if path.extension().is_some_and(|ext| ext == "json") {
            let Some(id) = path.file_stem().and_then(|s| s.to_str()).filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())) else { continue; };
            entries.push(indexed_entry(&path, &index.join(format!("{id}.json")), id));
        }
    }
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.imported));
    Ok(entries)
}
#[tauri::command]
async fn library(app: tauri::AppHandle) -> Result<Vec<Entry>, String> { list_library(&directory(&app)?) }
#[tauri::command]
async fn open_archive(app: tauri::AppHandle, id: String) -> Result<Archive, String> {
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Geçersiz arşiv kimliği.".into());
    }
    read_archive(directory(&app)?.join(format!("{id}.json")))
}
fn parse_backup(raw: &str) -> Result<Vec<Message>, String> {
    if raw.len() > 16 * 1024 * 1024 {
        return Err("Arşiv 16 MB sınırını aşıyor.".into());
    }
    let rows: Vec<BackupMessage> = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|_| "DiscordAsistan mesaj yedeği bekleniyor (backup_*.json).".to_string())?;
    Ok(rows.into_iter().map(|row| {
        let author = row.author.unwrap_or_default();
        Message {
            author: author.global_name.filter(|s| !s.is_empty()).or(author.username)
                .unwrap_or_else(|| "Bilinmeyen kullanıcı".into()),
            text: row.content,
            date: row.timestamp,
        }
    }).collect())
}
#[tauri::command]
async fn import_backup(app: tauri::AppHandle, name: String, raw: String) -> Result<Entry, String> {
    let messages = parse_backup(&raw)?;
    let id = format!("{:x}", Sha256::digest(raw.as_bytes()));
    let dir = directory(&app)?;
    let target = dir.join(format!("{id}.json"));
    let state = app.state::<Mutex<()>>();
    let _guard = state.lock().map_err(|_| "Kütüphane kilidi açılamadı.")?;
    if target.exists() { return Err("Bu yedek zaten kütüphanede.".into()); }
    let entry = Entry {
        id: id.clone(), name, count: messages.len(),
        imported: SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_millis() as u64,
        error: None,
    };
    let data = serde_json::to_vec(&Archive { entry: entry.clone(), messages }).map_err(|e| e.to_string())?;
    let temporary = dir.join(format!("{id}.tmp"));
    fs::write(&temporary, data).map_err(|e| e.to_string())?;
    fs::rename(&temporary, target).map_err(|e| e.to_string())?;
    Ok(entry)
}
fn main() {
    if scheduler::handle_worker() { return; }
    let background = std::env::args_os().any(|arg| arg == desktop::TRAY_ARG);
    #[cfg(windows)]
    let activation = match desktop::windows::claim_instance(background) {
        Ok(Some(handle)) => handle,
        Ok(None) => return,
        Err(error) => panic!("DiscordAsistan örneği başlatılamadı: {error}"),
    };
    tauri::Builder::default().manage(plugin_login::PluginLogin::default()).manage(Mutex::new(())).manage(presence::Presence::default()).manage(vencord::Vencord::default()).manage(installer::Installer::default()).manage(vault::Vault::default()).manage(source_build::SourceBuild::default()).manage(manager::Manager::default()).manage(client_tools::ClientTools::default()).manage(analytics::Analytics::default())
        .manage(archive_native::Archives::default())
        .manage(updater::Updater::default())
        .setup(move |app| {
            app.manage(network::Network::new()?);
            desktop::setup(app, background)?;
            #[cfg(windows)]
            desktop::windows::watch_instance(app.handle().clone(), activation)?;
            download_guard::restore_preferences(app.handle());
            #[cfg(windows)]
            if !background && !cfg!(debug_assertions) {
                if let Err(error) = desktop::windows::register_startup() {
                    eprintln!("DiscordAsistan Windows başlangıcına eklenemedi: {error}");
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .manage(export::ExportState::default())
        .manage(download_guard::DownloadGuard::default())
        .invoke_handler(tauri::generate_handler![desktop::desktop_show,desktop::desktop_exit,external::open_external,download_guard::download_guard_status,download_guard::download_guard_configure,download_guard::download_guard_action,scheduler::schedule_create,scheduler::schedule_list,scheduler::schedule_cancel,updater::updater_status,updater::updater_check,updater::updater_install,updater::updater_apply,locale::system_region,webhook_extra::webhook_exchange,maintenance::studio_maintenance,archive_native::archive_capabilities,archive_native::archive_index,archive_native::archive_media_download,archive_native::archive_cancel,archive_native::archive_media_read,archive_native::archive_upload,archive_native::archive_storage,archive_native::archive_zip,archive_native::archive_health,export::export_begin,export::export_chunk,export::export_finish,export::export_cancel,client_tools::source_clients,plugin_login::plugin_login_start,plugin_login::plugin_login_open_discord,plugin_login::plugin_login_poll,plugin_login::plugin_login_stop,plugin_login::plugin_online_members,library, open_archive, import_backup, network::native_request, presence::presence_status, presence::presence_publish, presence::presence_clear, vencord::vencord_profiles,vencord::vencord_view, vencord::vencord_apply, vencord::vencord_css, vencord::vencord_add_theme, installer::vencord_prepare_installer, installer::vencord_launch_installer, vault::vault_list,vault::vault_save,vault::vault_open,vault::vault_remove,source_build::source_prepare,source_build::source_execute,source_build::source_status,source_build::source_cancel,source_build::source_history,source_build::source_workspace,source_build::source_plugins,source_build::install_login_plugin,source_build::source_open_folder,source_build::plugin_catalog_fetch,source_build::source_repo_plugin,manager::account_prepare,manager::manager_context,manager::manager_report,manager::manager_prepare,manager::manager_execute,manager::manager_status,manager::manager_cancel,manager::manager_tick,manager::manager_disconnect,manager::manager_automations,manager::manager_task,security::security_analyze,template_store::template_list,template_store::template_open,template_store::template_save,template_store::template_remove,client_tools::client_inventory,client_tools::client_cache_prepare,client_tools::client_cache_apply,client_tools::client_open,inspector::inspect_snowflake,analytics::analytics_start,analytics::analytics_feed,analytics::analytics_finish,analytics::analytics_cancel])
        .run(tauri::generate_context!()).expect("DiscordAsistan başlatılamadı");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_backup_accepts_nullable_discord_display_name() {
        let rows = parse_backup(r#"[{"author":{"username":"demo-member","global_name":null},"content":"merhaba","timestamp":"2026-11-04"}]"#).unwrap();
        assert_eq!(rows[0].author, "demo-member");
        assert_eq!(rows[0].text, "merhaba");
        assert!(parse_backup(r#"[{"unrelated":true}]"#).is_err());
    }
    #[test]
    fn library_isolates_corruption_and_invalidates_metadata_after_changes() {
        let dir = std::env::temp_dir().join(format!("studio-library-test-{}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&dir).unwrap();
        let good_id = "a".repeat(64); let bad_id = "b".repeat(64);
        let archive = |id: &str, name: &str| Archive { entry: Entry { id: id.into(), name: name.into(), count: 1, imported: 1, error: None }, messages: vec![Message { author: "Fixture".into(), text: "hello".into(), date: "2026-11-09".into() }] };
        let good = dir.join(format!("{good_id}.json")); let bad = dir.join(format!("{bad_id}.json"));
        fs::write(&good, serde_json::to_vec(&archive(&good_id, "Healthy")).unwrap()).unwrap();
        fs::write(&bad, b"{invalid").unwrap();
        let first = list_library(&dir).unwrap();
        assert_eq!(first.len(), 2);
        assert!(first.iter().find(|e| e.id == good_id).unwrap().error.is_none());
        assert!(first.iter().find(|e| e.id == bad_id).unwrap().error.is_some());
        assert_eq!(read_archive(good.clone()).unwrap().messages[0].text, "hello");
        let index = dir.join("metadata-v1").join(format!("{good_id}.json"));
        assert!(index.exists());
        let cached = fs::read(&index).unwrap();
        assert!(!String::from_utf8_lossy(&cached).contains("hello"));
        // Unchanged archives use the independent metadata; corrupt cache falls back safely.
        fs::write(&index, b"broken metadata").unwrap();
        assert!(list_library(&dir).unwrap().iter().find(|e| e.id == good_id).unwrap().error.is_none());
        fs::write(&good, b"corrupt after indexing").unwrap();
        fs::write(&bad, serde_json::to_vec(&archive(&bad_id, "Recovered")).unwrap()).unwrap();
        let second = list_library(&dir).unwrap();
        assert!(second.iter().find(|e| e.id == good_id).unwrap().error.is_some());
        assert_eq!(second.iter().find(|e| e.id == bad_id).unwrap().name, "Recovered");
        assert!(second.iter().find(|e| e.id == bad_id).unwrap().error.is_none());
        fs::remove_dir_all(dir).unwrap();
    }
}
