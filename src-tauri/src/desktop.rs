use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Emitter, Manager,
};

pub const TRAY_ARG: &str = "--tray";

#[tauri::command]
pub fn desktop_show(app: AppHandle) {
    show_window(&app);
}

#[tauri::command]
pub fn desktop_exit(app: AppHandle) {
    app.exit(0);
}

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &App, background: bool) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "DiscordAsistan’ı aç", true, None::<&str>)?;
    let exit = MenuItem::with_id(app, "exit", "Uygulamadan çık", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &exit])?;
    let mut tray = TrayIconBuilder::new()
        .tooltip("DiscordAsistan")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "exit" => { let _ = app.emit("desktop-quit-requested", ()); }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(event, TrayIconEvent::Click {
                button: MouseButton::Left, button_state: MouseButtonState::Up, ..
            }) {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    if !background {
        show_window(app.handle());
    }
    Ok(())
}

#[cfg(windows)]
pub mod windows {
    use super::{show_window, AppHandle, TRAY_ARG};
    use std::{
        ffi::OsStr,
        io,
        os::windows::{
            ffi::OsStrExt,
            io::{AsRawHandle, FromRawHandle, OwnedHandle},
        },
    };
    use windows_sys::{
        core::w,
        Win32::{
            Foundation::{ERROR_ALREADY_EXISTS, ERROR_SUCCESS, GetLastError, WAIT_OBJECT_0},
            System::{
                Registry::{RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ},
                Threading::{CreateEventW, SetEvent, WaitForSingleObject, INFINITE},
            },
        },
    };

    pub fn claim_instance(background: bool) -> io::Result<Option<OwnedHandle>> {
        let raw = unsafe { CreateEventW(
            std::ptr::null(), 0, 0, w!("Local\\DiscordAsistanStudio.MainWindow.v1"),
        ) };
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let already_running = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        let handle = unsafe { OwnedHandle::from_raw_handle(raw) };
        if already_running {
            if !background && unsafe { SetEvent(handle.as_raw_handle()) } == 0 {
                return Err(io::Error::last_os_error());
            }
            return Ok(None);
        }
        Ok(Some(handle))
    }

    pub fn watch_instance(app: AppHandle, activation: OwnedHandle) -> io::Result<()> {
        std::thread::Builder::new().name("window-activation".into()).spawn(move || {
            while unsafe { WaitForSingleObject(activation.as_raw_handle(), INFINITE) } == WAIT_OBJECT_0 {
                let app = app.clone();
                if app.clone().run_on_main_thread(move || show_window(&app)).is_err() {
                    break;
                }
            }
        })?;
        Ok(())
    }

    pub fn register_startup() -> io::Result<()> {
        let exe = std::env::current_exe()?;
        let mut command: Vec<u16> = OsStr::new("\"").encode_wide().collect();
        command.extend(exe.as_os_str().encode_wide());
        command.extend(OsStr::new(&format!("\" {TRAY_ARG}")).encode_wide());
        command.push(0);
        let key = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
        let name = w!("DiscordAsistan");
        let mut existing = [0u16; 261];
        let mut bytes = std::mem::size_of_val(&existing) as u32;
        let result = unsafe { RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_SZ,
            std::ptr::null_mut(), existing.as_mut_ptr().cast(), &mut bytes) };
        if result == ERROR_SUCCESS && existing.get(..bytes as usize / 2) == Some(command.as_slice()) {
            return Ok(());
        }
        let result = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ,
            command.as_ptr().cast(), std::mem::size_of_val(command.as_slice()) as u32) };
        if result != ERROR_SUCCESS {
            return Err(io::Error::from_raw_os_error(result as i32));
        }
        Ok(())
    }
}
