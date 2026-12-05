use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::Manager;
#[derive(Serialize)]
pub struct Item {
    id: String,
    name: String,
    code: String,
    roles: usize,
    channels: usize,
    source: String,
    removable: bool,
}
fn plain_file(path: &Path) -> bool {
    let Ok(m) = fs::symlink_metadata(path) else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    m.is_file() && !m.file_type().is_symlink() && m.len() <= 2 * 1024 * 1024
}
fn shape(v: &Value) -> Result<(), String> {
    if v["format"] != "discord-assistant-template"
        || v["version"] != 1
        || v["name"]
            .as_str()
            .is_none_or(|n| n.is_empty() || n.len() > 400)
        || v["roles"].as_array().is_none_or(|a| a.len() > 250)
        || v["channels"].as_array().is_none_or(|a| a.len() > 500)
    {
        return Err("Sunucu şablonu biçimi geçersiz.".into());
    }
    Ok(())
}
fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let p = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("templates");
    fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    Ok(p)
}
fn sources(app: &tauri::AppHandle, actor: &str) -> Result<Vec<(PathBuf, &'static str)>, String> {
    if actor.len() > 20 || actor.is_empty() || !actor.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Hesap kimliği geçersiz.".into());
    }
    let mut dirs = vec![
        (root(app)?, "studio"),
        (
            app.path()
                .app_data_dir()
                .map_err(|e| e.to_string())?
                .join("server-manager")
                .join(actor)
                .join("backups"),
            "manager",
        ),
    ];
    if let Some(base) = std::env::var_os("LOCALAPPDATA") {
        let old = PathBuf::from(base).join("DiscordAsistan");
        dirs.push((old.join("templates"), "v1"));
        dirs.push((
            old.join("account_manager").join(actor).join("backups"),
            "v1",
        ));
    }
    Ok(dirs)
}
fn list(app: &tauri::AppHandle, actor: &str) -> Result<Vec<(Item, PathBuf)>, String> {
    let mut out = vec![];
    for (dir, source) in sources(app, actor)? {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for e in entries.take(500).filter_map(Result::ok) {
            let p = e.path();
            if !matches!(
                p.extension().and_then(|x| x.to_str()),
                Some("json" | "dtemplate")
            ) || !plain_file(&p)
            {
                continue;
            }
            let Ok(bytes) = fs::read(&p) else { continue };
            let Ok(v) = serde_json::from_slice::<Value>(&bytes) else {
                continue;
            };
            if shape(&v).is_err() {
                continue;
            }
            let id = format!("{:x}", Sha256::digest(p.to_string_lossy().as_bytes()));
            out.push((
                Item {
                    id,
                    name: v["name"].as_str().unwrap().into(),
                    code: p.file_name().unwrap().to_string_lossy().into_owned(),
                    roles: v["roles"].as_array().unwrap().len(),
                    channels: v["channels"].as_array().unwrap().len(),
                    source: source.into(),
                    removable: source == "studio",
                },
                p,
            ));
        }
    }
    out.sort_by(|a, b| a.0.name.cmp(&b.0.name));
    Ok(out)
}
fn store_list(actor: String, app: tauri::AppHandle) -> Result<Vec<Item>, String> {
    Ok(list(&app, &actor)?.into_iter().map(|x| x.0).collect())
}
fn store_open(actor: String, id: String, app: tauri::AppHandle) -> Result<Value, String> {
    let (_, path) = list(&app, &actor)?
        .into_iter()
        .find(|x| x.0.id == id)
        .ok_or("Şablon bulunamadı.")?;
    serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?)
        .map_err(|_| "Şablon okunamadı.".into())
}
fn store_save(template: Value, app: tauri::AppHandle) -> Result<String, String> {
    shape(&template)?;
    let bytes = serde_json::to_vec_pretty(&template).map_err(|e| e.to_string())?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("Şablon 2 MB sınırını aşıyor.".into());
    }
    let digest = format!("{:x}", Sha256::digest(&bytes));
    let path = root(&app)?.join(format!("{digest}.dtemplate"));
    if !path.exists() {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        fs::rename(tmp, path).map_err(|e| e.to_string())?;
    }
    Ok(digest)
}
fn store_remove(actor: String, id: String, app: tauri::AppHandle) -> Result<(), String> {
    let (item, path) = list(&app, &actor)?
        .into_iter()
        .find(|x| x.0.id == id && x.0.removable)
        .ok_or("Silinebilen yerel şablon bulunamadı.")?;
    if item.source != "studio" || path.parent() != Some(root(&app)?.as_path()) {
        return Err("Şablon kapsam dışında.".into());
    }
    fs::remove_file(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn template_list(actor: String, app: tauri::AppHandle) -> Result<Vec<Item>, String> {
    tauri::async_runtime::spawn_blocking(move || store_list(actor, app))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn template_open(
    actor: String,
    id: String,
    app: tauri::AppHandle,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || store_open(actor, id, app))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn template_save(template: Value, app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || store_save(template, app))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn template_remove(
    actor: String,
    id: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || store_remove(actor, id, app))
        .await
        .map_err(|e| e.to_string())?
}
