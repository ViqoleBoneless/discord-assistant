use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tauri::Manager;
fn digest(path: &Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut b = vec![0; 256 * 1024];
    loop {
        let n = f.read(&mut b).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&b[..n]);
    }
    Ok(format!("{:x}", h.finalize()))
}
fn valid_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}
fn update_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let p = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("verified-versions");
    fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    Ok(p)
}
#[cfg(windows)]
pub(crate) fn signature(path: &Path) -> Result<Value, String> {
    use std::os::windows::process::CommandExt;
    let output=std::process::Command::new("powershell.exe").creation_flags(0x08000000).args(["-NoProfile","-NonInteractive","-Command","$s=Get-AuthenticodeSignature -LiteralPath $env:STUDIO_UPDATE_FILE; @{status=[string]$s.Status;publisher=[string]$s.SignerCertificate.Subject;thumbprint=[string]$s.SignerCertificate.Thumbprint}|ConvertTo-Json -Compress"]).env("STUDIO_UPDATE_FILE",path).output().map_err(|_|"Windows imza denetimi başlatılamadı.")?;
    if !output.status.success() {
        return Err("Windows imza denetimi başarısız.".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "İmza yanıtı okunamadı.".into())
}
#[cfg(not(windows))]
pub(crate) fn signature(_: &Path) -> Result<Value, String> {
    Ok(json!({"status":"NotSupported"}))
}
fn copy_checked(from: &Path, to: &Path, wanted: &str) -> Result<(), String> {
    if digest(from)? != wanted {
        return Err("Kaynak SHA-256 özeti eşleşmedi.".into());
    }
    let temporary = to.with_extension("tmp");
    fs::copy(from, &temporary).map_err(|e| e.to_string())?;
    if digest(&temporary)? != wanted {
        let _ = fs::remove_file(temporary);
        return Err("Sürüm kopyası doğrulanamadı.".into());
    }
    fs::rename(temporary, to).map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn studio_maintenance(
    action: String,
    payload: Value,
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
) -> Result<Value, String> {
    if action == "diagnostics" {
        let root = crate::archive_native::root(&app)?;
        let db = crate::archive_index::open(&root)?;
        let check: String = db
            .query_row("PRAGMA quick_check", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        return Ok(
            json!({"format":"discordasistan-diagnostics","version":env!("CARGO_PKG_VERSION"),"os":std::env::consts::OS,"arch":std::env::consts::ARCH,"archive":{"engine":"sqlite-fts5","database":check},"privacy":"Hesaplar, tokenler, webhook adresleri, dosya yolları ve mesaj içerikleri bu rapora dahil edilmez."}),
        );
    }
    let root = update_root(&app)?;
    if action == "list" {
        let p = root.join("versions.json");
        return if p.exists() {
            serde_json::from_slice(&fs::read(p).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())
        } else {
            Ok(json!([]))
        };
    }
    if action == "prepare" {
        let wanted = payload["sha256"]
            .as_str()
            .filter(|s| valid_hash(s))
            .ok_or("Güvendiğin yayın kaynağının SHA-256 özetini gir.")?
            .to_ascii_lowercase();
        #[cfg(windows)]
        let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        #[cfg(not(windows))]
        let owner = 0;
        let Some(path) =
            crate::archive_native::choose_open(owner, "DiscordAsistan sürüm dosyası", &["exe"])?
        else {
            return Ok(Value::Null);
        };
        let mut f = fs::File::open(&path).map_err(|e| e.to_string())?;
        let mut magic = [0; 2];
        f.read_exact(&mut magic).map_err(|e| e.to_string())?;
        if magic != *b"MZ" || f.metadata().map_err(|e| e.to_string())?.len() > 256 * 1024 * 1024 {
            return Err("Windows EXE dosyası bekleniyor (en çok 256 MiB).".into());
        }
        drop(f);
        if digest(&path)? != wanted {
            return Err("SHA-256 eşleşmedi; sürüm hazırlanmadı.".into());
        }
        let sig = signature(&path)?;
        let pin = payload["publisher"]
            .as_str()
            .unwrap_or("")
            .replace(' ', "")
            .to_ascii_uppercase();
        if !pin.is_empty() && (sig["status"] != "Valid" || sig["thumbprint"].as_str() != Some(&pin))
        {
            return Err("İmza veya beklenen yayıncı sertifikası eşleşmedi.".into());
        }
        if pin.is_empty() && payload["allowUnsigned"] != true {
            return Err("Yayıncı sertifikası gir veya SHA-256 ile doğrulanan geliştirme sürümünü açıkça seç.".into());
        }
        let current = std::env::current_exe().map_err(|e| e.to_string())?;
        let old_hash = digest(&current)?;
        if old_hash == wanted {
            return Err("Seçilen EXE zaten çalışan sürümle aynı.".into());
        }
        let target = root.join(format!("{wanted}.exe"));
        copy_checked(&path, &target, &wanted)?;
        let previous = root.join(format!("{old_hash}.exe"));
        if !previous.exists() {
            copy_checked(&current, &previous, &old_hash)?;
        }
        let rows = json!([{ "sha256":wanted,"signature":sig,"kind":"prepared"},{"sha256":old_hash,"version":env!("CARGO_PKG_VERSION"),"kind":"previous"}]);
        let metadata = root.join("versions.json");
        fs::write(
            metadata.with_extension("tmp"),
            serde_json::to_vec(&rows).unwrap(),
        )
        .map_err(|e| e.to_string())?;
        fs::rename(metadata.with_extension("tmp"), metadata).map_err(|e| e.to_string())?;
        return Ok(rows);
    }
    if action == "launch" {
        let hash = payload["sha256"]
            .as_str()
            .filter(|s| valid_hash(s))
            .ok_or("Sürüm özeti geçersiz.")?;
        let rows: Value = serde_json::from_slice(
            &fs::read(root.join("versions.json")).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        let row = rows
            .as_array()
            .and_then(|a| a.iter().find(|r| r["sha256"] == hash))
            .ok_or("Sürüm hazırlanmadı.")?;
        let path = root.join(format!("{hash}.exe"));
        if digest(&path)? != hash {
            return Err("Hazırlanan sürüm değişmiş; başlatılmadı.".into());
        }
        if row["signature"]["status"] == "Valid" && {
            let sig = signature(&path)?;
            sig["status"] != "Valid" || sig["thumbprint"] != row["signature"]["thumbprint"]
        } {
            return Err("Yayıncı imzası değişmiş.".into());
        }
        std::process::Command::new(path)
            .spawn()
            .map_err(|_| "Sürüm başlatılamadı.")?;
        return Ok(
            json!({"message":"Doğrulanan sürüm ayrı pencerede açıldı. Eski EXE geri dönüş için korundu."}),
        );
    }
    Err("Bakım işlemi desteklenmiyor.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hash_validation() {
        assert!(valid_hash(&"a".repeat(64)));
        assert!(!valid_hash("../../app.exe"));
        assert!(!valid_hash(&"g".repeat(64)));
    }
    #[test]
    fn version_copy_requires_matching_source_and_preserves_old_on_failure() {
        let root = std::env::temp_dir().join(format!(
            "studio-update-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        let (from, to) = (root.join("new.exe"), root.join("verified.exe"));
        fs::write(&from, b"MZfixture").unwrap();
        let hash = digest(&from).unwrap();
        copy_checked(&from, &to, &hash).unwrap();
        assert_eq!(digest(&to).unwrap(), hash);
        fs::write(&from, b"tampered").unwrap();
        assert!(copy_checked(&from, &to, &hash).is_err());
        assert_eq!(digest(&to).unwrap(), hash);
        fs::remove_dir_all(root).unwrap();
    }
}
