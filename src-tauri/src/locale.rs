/// Read Windows' Country or region setting locally; no IP lookup or location permission.
#[tauri::command]
pub fn system_region() -> Option<String> {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetUserDefaultGeoName(name: *mut u16, count: i32) -> i32;
        }
        let mut buffer = [0u16; 16];
        let count = unsafe { GetUserDefaultGeoName(buffer.as_mut_ptr(), buffer.len() as i32) };
        if count > 1 && count as usize <= buffer.len() {
            let value = String::from_utf16_lossy(&buffer[..count as usize - 1]);
            if value.len() == 2 && value.bytes().all(|c| c.is_ascii_uppercase()) {
                return Some(value);
            }
        }
    }
    None
}
