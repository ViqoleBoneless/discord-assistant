use std::{collections::HashMap, fs::{self, File, OpenOptions}, io::Write, path::PathBuf, sync::{Mutex, atomic::{AtomicU64, Ordering}}};

struct PendingExport { file: Option<File>, temporary: PathBuf, destination: PathBuf }
impl Drop for PendingExport {
    fn drop(&mut self) { self.file.take(); let _ = fs::remove_file(&self.temporary); }
}
#[derive(Default)]
pub struct ExportState(Mutex<HashMap<String, PendingExport>>);
static NEXT: AtomicU64 = AtomicU64::new(1);

pub(crate) fn choose_path(name: &str, owner: isize) -> Result<Option<PathBuf>, String> {
    choose_path_localized(name, owner, false)
}

#[cfg(windows)]
pub(crate) fn choose_path_localized(name: &str, owner: isize, english: bool) -> Result<Option<PathBuf>, String> {
    use windows_sys::Win32::UI::Controls::Dialogs::{OPENFILENAMEW, GetSaveFileNameW, CommDlgExtendedError, OFN_OVERWRITEPROMPT, OFN_PATHMUSTEXIST, OFN_NOCHANGEDIR, OFN_EXPLORER};
    let mut buffer = vec![0u16; 32768];
    let initial: Vec<u16> = name.encode_utf16().collect();
    if initial.len() > 240 || initial.is_empty() || name.contains(['\\', '/', '\0']) { return Err("Geçersiz dosya adı.".into()); }
    buffer[..initial.len()].copy_from_slice(&initial);
    let title: Vec<u16> = if english { "Save file as\0" } else { "Dosyayı farklı kaydet\0" }.encode_utf16().collect();
    let filter: Vec<u16> = if english { "All files\0*.*\0\0" } else { "Tüm dosyalar\0*.*\0\0" }.encode_utf16().collect();
    let extension: Vec<u16> = format!("{}\0", std::path::Path::new(name).extension().and_then(|x| x.to_str()).unwrap_or("")).encode_utf16().collect();
    let mut dialog: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    dialog.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    dialog.hwndOwner = owner as _;
    dialog.lpstrFile = buffer.as_mut_ptr(); dialog.nMaxFile = buffer.len() as u32;
    dialog.lpstrTitle = title.as_ptr(); dialog.lpstrFilter = filter.as_ptr(); dialog.lpstrDefExt = extension.as_ptr();
    dialog.Flags = OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER;
    if unsafe { GetSaveFileNameW(&mut dialog) } == 0 {
        let code = unsafe { CommDlgExtendedError() };
        return if code == 0 { Ok(None) } else { Err(format!("Kayıt penceresi açılamadı ({code}).")) };
    }
    let end = buffer.iter().position(|x| *x == 0).unwrap_or(buffer.len());
    Ok(Some(PathBuf::from(String::from_utf16_lossy(&buffer[..end]))))
}
#[cfg(not(windows))]
pub(crate) fn choose_path_localized(_: &str, _: isize, _: bool) -> Result<Option<PathBuf>, String> { Err("Yerel kayıt penceresi Windows gerektirir.".into()) }

#[tauri::command]
pub async fn export_begin(window: tauri::WebviewWindow, state: tauri::State<'_, ExportState>, name: String) -> Result<Option<String>, String> {
    #[cfg(windows)]
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    #[cfg(not(windows))]
    let owner = { let _ = window; 0 };
    let path = tauri::async_runtime::spawn_blocking(move || choose_path(&name, owner)).await.map_err(|e| e.to_string())??;
    let Some(destination) = path else { return Ok(None) };
    let ticket = format!("{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let temporary = destination.with_file_name(format!(".studio-export-{ticket}.tmp"));
    let file = OpenOptions::new().write(true).create_new(true).open(&temporary).map_err(|e| e.to_string())?;
    state.0.lock().map_err(|e| e.to_string())?.insert(ticket.clone(), PendingExport { file: Some(file), temporary, destination });
    Ok(Some(ticket))
}
#[tauri::command]
pub fn export_chunk(state: tauri::State<'_, ExportState>, ticket: String, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.len() > 256 * 1024 { return Err("Dosya parçası çok büyük.".into()) }
    let mut jobs = state.0.lock().map_err(|e| e.to_string())?;
    let job = jobs.get_mut(&ticket).ok_or("Kayıt işlemi bulunamadı.")?;
    job.file.as_mut().ok_or("Kayıt kapalı.")?.write_all(&bytes).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn export_finish(state: tauri::State<'_, ExportState>, ticket: String) -> Result<(), String> {
    let mut job = state.0.lock().map_err(|e| e.to_string())?.remove(&ticket).ok_or("Kayıt işlemi bulunamadı.")?;
    if let Some(file) = job.file.take() { file.sync_all().map_err(|e| e.to_string())?; }
    fs::rename(&job.temporary, &job.destination).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn export_cancel(state: tauri::State<'_, ExportState>, ticket: String) -> Result<(), String> {
    state.0.lock().map_err(|e| e.to_string())?.remove(&ticket);
    Ok(())
}
