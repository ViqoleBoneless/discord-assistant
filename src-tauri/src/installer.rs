use reqwest::{Client, Url};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{path::PathBuf, time::Duration};
use tauri::Manager;
#[derive(Clone, Serialize)]
pub struct Receipt {
    version: String,
    sha256: String,
    bytes: usize,
    path: String,
}
struct Prepared {
    receipt: Receipt,
    path: PathBuf,
}
#[derive(Default)]
pub struct Installer(tokio::sync::Mutex<Option<Prepared>>);
fn checksum(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn download_host(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.fragment().is_none()
        && matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            )
        )
}
async fn limited(mut response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    if !response.status().is_success() {
        return Err(format!(
            "Kurulum kaynağı HTTP {} yanıtı verdi.",
            response.status().as_u16()
        ));
    }
    let mut bytes = vec![];
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Kurulum dosyası indirilemedi.")?
    {
        if bytes.len() + chunk.len() > limit {
            return Err("Kurulum yanıtı boyut sınırını aşıyor.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
fn asset(release: &Value) -> Result<(String, String, String, usize), String> {
    source_asset(release, "Vencord/Installer", "VencordInstaller.exe")
}
fn source_asset(
    release: &Value,
    repository: &str,
    filename: &str,
) -> Result<(String, String, String, usize), String> {
    if release["draft"] == true || release["prerelease"] == true {
        return Err("Kararlı kurulum sürümü bulunamadı.".into());
    }
    let version = release["tag_name"]
        .as_str()
        .filter(|v| !v.is_empty() && v.len() < 80)
        .ok_or("Sürüm bilgisi geçersiz.")?;
    let asset = release["assets"]
        .as_array()
        .and_then(|a| a.iter().find(|a| a["name"] == filename))
        .ok_or("Resmi Windows kurulum dosyası bulunamadı.")?;
    let digest = asset["digest"]
        .as_str()
        .and_then(|d| d.strip_prefix("sha256:"))
        .filter(|d| d.len() == 64 && d.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or("Kaynak SHA-256 doğrulaması sunmuyor; dosya hazırlanmadı.")?
        .to_ascii_lowercase();
    let size = asset["size"]
        .as_u64()
        .filter(|n| *n > 0 && *n <= 32 * 1024 * 1024)
        .ok_or("Kurulum dosyası boyutu geçersiz.")? as usize;
    let url = asset["browser_download_url"]
        .as_str()
        .ok_or("Kurulum adresi yok.")?;
    let parsed = Url::parse(url).map_err(|_| "Kurulum adresi geçersiz.")?;
    if parsed.host_str() != Some("github.com")
        || !download_host(&parsed)
        || parsed.query().is_some()
        || parsed.path() != format!("/{repository}/releases/download/{version}/{filename}")
    {
        return Err("Kurulum kaynağı resmi yayınla eşleşmiyor.".into());
    }
    Ok((version.into(), digest, url.into(), size))
}
pub(crate) async fn source_tool(
    variant: &str,
    dir: &std::path::Path,
    cli: bool,
) -> Result<(PathBuf, String), String> {
    let (repo, name) = match variant {
        "vencord" => ("Vencord/Installer", "VencordInstaller.exe"),
        "equicord" => ("Equicord/Equilotl", "Equilotl.exe"),
        _ => return Err("Kaynak türü geçersiz.".into()),
    };
    let name = if cli {
        if variant == "vencord" {
            "VencordInstallerCli.exe"
        } else {
            "EquilotlCli.exe"
        }
    } else {
        name
    };
    let client = Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(90))
        .user_agent("DiscordAsistanStudio/source")
        .build()
        .map_err(|_| "Kurulum istemcisi başlatılamadı.")?;
    let response = client
        .get(format!(
            "https://api.github.com/repos/{repo}/releases/latest"
        ))
        .send()
        .await
        .map_err(|_| "Resmi kurulum bilgisi alınamadı.")?;
    let release: Value = serde_json::from_slice(&limited(response, 2 * 1024 * 1024).await?)
        .map_err(|_| "Kurulum yanıtı geçersiz.")?;
    let (_, digest, source, size) = source_asset(&release, repo, name)?;
    let mut url = Url::parse(&source).map_err(|_| "Kurulum adresi geçersiz.")?;
    let mut bytes = None;
    for _ in 0..5 {
        if !download_host(&url) {
            return Err("Kurulum yönlendirme kaynağı geçersiz.".into());
        }
        let response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| "Kurulum indirilemedi.")?;
        if response.status().is_redirection() {
            let next = response
                .headers()
                .get("location")
                .and_then(|h| h.to_str().ok())
                .ok_or("Yönlendirme geçersiz.")?;
            url = url.join(next).map_err(|_| "Yönlendirme geçersiz.")?;
            continue;
        }
        bytes = Some(limited(response, 32 * 1024 * 1024).await?);
        break;
    }
    let bytes = bytes.ok_or("Kurulum yönlendirme sınırı aşıldı.")?;
    if bytes.len() != size || checksum(&bytes) != digest || !bytes.starts_with(b"MZ") {
        return Err("Resmi GUI kurulum özeti/boyutu eşleşmedi.".into());
    }
    std::fs::create_dir_all(dir).map_err(|_| "Kurulum klasörü oluşturulamadı.")?;
    let path = dir.join(format!("{variant}-source-{digest}.exe"));
    std::fs::write(&path, bytes).map_err(|_| "Kurulum aracı kaydedilemedi.")?;
    Ok((path, digest))
}
#[tauri::command]
pub async fn vencord_prepare_installer(
    app: tauri::AppHandle,
    state: tauri::State<'_, Installer>,
) -> Result<Receipt, String> {
    let mut prepared = state.0.lock().await;
    *prepared = None;
    let client = Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(90))
        .user_agent("DiscordAsistanStudio/2.3")
        .build()
        .map_err(|_| "Kurulum ağ istemcisi başlatılamadı.")?;
    let response = client
        .get("https://api.github.com/repos/Vencord/Installer/releases/latest")
        .send()
        .await
        .map_err(|_| "Resmi sürüm bilgisine ulaşılamadı.")?;
    let release: Value = serde_json::from_slice(&limited(response, 2 * 1024 * 1024).await?)
        .map_err(|_| "Sürüm yanıtı okunamadı.")?;
    let (version, sha256, source, expected_size) = asset(&release)?;
    let mut url = Url::parse(&source).unwrap();
    let mut download = None;
    for _ in 0..5 {
        if !download_host(&url) {
            return Err("Kurulum indirmesi güvenilmeyen bir kaynağa yönlendirildi.".into());
        }
        let response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| "Resmi kurulum dosyasına ulaşılamadı.")?;
        if response.status().is_redirection() {
            let location = response
                .headers()
                .get("location")
                .and_then(|h| h.to_str().ok())
                .ok_or("Kurulum yönlendirmesi geçersiz.")?;
            url = url
                .join(location)
                .map_err(|_| "Kurulum yönlendirmesi geçersiz.")?;
            continue;
        }
        download = Some(limited(response, 32 * 1024 * 1024).await?);
        break;
    }
    let bytes = download.ok_or("Kurulum yönlendirme sınırı aşıldı.")?;
    if bytes.len() != expected_size || checksum(&bytes) != sha256 || !bytes.starts_with(b"MZ") {
        return Err(
            "Kurulum dosyasının boyutu veya SHA-256 özeti eşleşmiyor; çalıştırılamaz.".into(),
        );
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Studio veri dizini bulunamadı.")?
        .join("installers");
    std::fs::create_dir_all(&dir).map_err(|_| "Kurulum klasörü oluşturulamadı.")?;
    let path = dir.join(format!("VencordInstaller-{sha256}.exe"));
    std::fs::write(&path, bytes).map_err(|_| "Kurulum dosyası kaydedilemedi.")?;
    let receipt = Receipt {
        version,
        sha256,
        bytes: expected_size,
        path: path.to_string_lossy().into(),
    };
    *prepared = Some(Prepared {
        receipt: receipt.clone(),
        path,
    });
    Ok(receipt)
}
#[tauri::command]
pub async fn vencord_launch_installer(
    expected_sha256: String,
    state: tauri::State<'_, Installer>,
) -> Result<(), String> {
    let mut lock = state.0.lock().await;
    let prepared = lock.take().ok_or("Önce resmi kurulum dosyasını hazırla.")?;
    if prepared.receipt.sha256 != expected_sha256 {
        return Err("Kurulum önizlemesi değişti; yeniden hazırla.".into());
    }
    let metadata =
        std::fs::metadata(&prepared.path).map_err(|_| "Hazırlanan kurulum dosyası bulunamadı.")?;
    if metadata.len() != prepared.receipt.bytes as u64 {
        return Err("Hazırlanan dosya değişti.".into());
    }
    let bytes = std::fs::read(&prepared.path).map_err(|_| "Kurulum dosyası okunamadı.")?;
    if checksum(&bytes) != expected_sha256 {
        return Err("Hazırlanan dosyanın SHA-256 özeti değişti.".into());
    }
    std::process::Command::new(&prepared.path)
        .spawn()
        .map_err(|_| "Kurulum penceresi açılamadı. Windows bildirimlerini kontrol et.")?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn source_gui_assets_are_bound_to_variant_repository_and_digest() {
        let release = serde_json::json!({"tag_name":"v1","draft":false,"prerelease":false,"assets":[{"name":"Equilotl.exe","digest":format!("sha256:{}","b".repeat(64)),"size":100,"browser_download_url":"https://github.com/Equicord/Equilotl/releases/download/v1/Equilotl.exe"}]});
        assert!(source_asset(&release, "Equicord/Equilotl", "Equilotl.exe").is_ok());
        assert!(source_asset(&release, "Vencord/Installer", "Equilotl.exe").is_err());
        let mut missing = release;
        missing["assets"][0]["digest"] = Value::Null;
        assert!(source_asset(&missing, "Equicord/Equilotl", "Equilotl.exe").is_err());
    }
    #[test]
    fn release_requires_official_exe_size_and_digest() {
        let mut value = serde_json::json!({"tag_name":"v1","draft":false,"prerelease":false,"assets":[{"name":"VencordInstaller.exe","digest":format!("sha256:{}","a".repeat(64)),"size":100,"browser_download_url":"https://github.com/Vencord/Installer/releases/download/v1/VencordInstaller.exe"}]});
        assert!(asset(&value).is_ok());
        value["assets"][0]["browser_download_url"] =
            serde_json::json!("https://evil.test/setup.exe");
        assert!(asset(&value).is_err());
        value["assets"][0]["browser_download_url"] = serde_json::json!(
            "https://github.com/Vencord/Installer/releases/download/v1/VencordInstaller.exe"
        );
        value["assets"][0]["digest"] = Value::Null;
        assert!(asset(&value).is_err());
        assert!(!download_host(
            &Url::parse("https://github.com.evil.test/a").unwrap()
        ));
        assert!(!download_host(
            &Url::parse("https://user@github.com/a").unwrap()
        ));
        assert!(!download_host(
            &Url::parse("http://release-assets.githubusercontent.com/a").unwrap()
        ));
    }
}
