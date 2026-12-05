fn browser_url(raw: &str) -> Result<String, String> {
    if raw.len()>8192 || raw.chars().any(char::is_control) {return Err("Bağlantı geçersiz.".into());}
    let url=reqwest::Url::parse(raw).map_err(|_|"Bağlantı geçersiz.")?;
    if !matches!(url.scheme(),"https"|"http") || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() {
        return Err("Yalnız HTTP/HTTPS web bağlantıları açılabilir.".into());
    }
    Ok(url.to_string())
}
#[cfg(windows)]
fn launch_browser(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    let action:Vec<u16>="open\0".encode_utf16().collect();
    let url:Vec<u16>=format!("{url}\0").encode_utf16().collect();
    // Use the registered URL handler directly. No shell command or browser name.
    let result=unsafe {ShellExecuteW(std::ptr::null_mut(),action.as_ptr(),url.as_ptr(),std::ptr::null(),std::ptr::null(),1)} as isize;
    if result<=32 {Err(format!("Varsayılan tarayıcı açılamadı (Windows {result}). Windows varsayılan uygulamalarını kontrol edin."))} else {Ok(())}
}
#[cfg(not(windows))]
fn launch_browser(_: &str) -> Result<(), String> {Err("Varsayılan tarayıcı bağlantısı Windows gerektirir.".into())}
#[tauri::command]
pub async fn open_external(url: String) -> Result<(), String> {
    let url=browser_url(&url)?;
    tauri::async_runtime::spawn_blocking(move ||launch_browser(&url)).await.map_err(|e|e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Explicit default-browser dispatch probe; requires STUDIO_BROWSER_PROBE_URL"]
    fn default_browser_dispatch_probe() {
        let requested=std::env::var("STUDIO_BROWSER_PROBE_URL").expect("probe URL required");
        let url=browser_url(&requested).unwrap();
        launch_browser(&url).unwrap();
        println!("Windows default URL handler accepted the requested web link.");
    }
    #[test] fn only_web_urls_reach_default_handler() {
        for url in ["file:///C:/Windows/system32/cmd.exe","javascript:alert(1)","data:text/html,test","discord://test","https://user:password@example.com","https://example.com/\nfile"] {assert!(browser_url(url).is_err(),"{url}");}
        let url="https://www.virustotal.com/gui/file/435c2abaefe1037ce878210486fdef18557381acb98090f6d05754b3fbab558a";
        assert_eq!(browser_url(url).unwrap(),url);
        assert_eq!(browser_url("https://example.com/?q=a&b=2").unwrap(),"https://example.com/?q=a&b=2");
    }
}
