use tauri::WebviewWindow;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::RemoteDesktop::{WTSRegisterSessionNotification, WTSUnRegisterSessionNotification},
    UI::{
        Input::KeyboardAndMouse::*,
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

const SUBCLASS_ID: usize = 1;
const TALK_ID: i32 = 0x4455;

pub fn shortcut(window: &WebviewWindow, enabled: bool) -> Result<(), String> {
    let owner = window.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let result = owner.hwnd().is_ok_and(|handle| unsafe {
                let hwnd = handle.0 as HWND;
                UnregisterHotKey(hwnd, TALK_ID);
                !enabled
                    || RegisterHotKey(
                        hwnd,
                        TALK_ID,
                        MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
                        VK_SPACE.into(),
                    ) != 0
            });
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
    if rx.recv().unwrap_or(false) {
        Ok(())
    } else {
        Err("Shortcut unavailable".into())
    }
}

fn held() -> bool {
    [VK_CONTROL, VK_MENU, VK_SPACE]
        .iter()
        .all(|key| unsafe { GetAsyncKeyState((*key).into()) < 0 })
}

fn pressed(window: WebviewWindow) {
    if !held() {
        return;
    }
    let _ = window.eval("window.dispatchEvent(new Event('duckie-press'))");
    std::thread::spawn(move || {
        while held() {
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        let _ = window.eval("window.dispatchEvent(new Event('duckie-release'))");
    });
}

// Install on the window's owning thread during setup. The subclass owns this reference until destruction.
pub fn install(window: &WebviewWindow) -> Result<(), Box<dyn std::error::Error>> {
    let hwnd = window.hwnd()?.0 as HWND;
    unsafe {
        if WTSRegisterSessionNotification(hwnd, 0) == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        let reference = Box::into_raw(Box::new(window.clone()));
        if SetWindowSubclass(hwnd, Some(procedure), SUBCLASS_ID, reference as usize) == 0 {
            let error = std::io::Error::last_os_error();
            drop(Box::from_raw(reference));
            WTSUnRegisterSessionNotification(hwnd);
            return Err(error.into());
        }
    }
    Ok(())
}

fn interrupts(message: u32, event: usize) -> bool {
    (message == WM_POWERBROADCAST
        && matches!(
            event as u32,
            PBT_APMSUSPEND | PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND | PBT_APMRESUMECRITICAL
        ))
        || (message == WM_WTSSESSION_CHANGE
            && matches!(
                event as u32,
                WTS_SESSION_LOCK
                    | WTS_SESSION_UNLOCK
                    | WTS_CONSOLE_DISCONNECT
                    | WTS_REMOTE_DISCONNECT
            ))
}

unsafe extern "system" fn procedure(
    hwnd: HWND,
    message: u32,
    event: WPARAM,
    data: LPARAM,
    id: usize,
    reference: usize,
) -> LRESULT {
    if message == WM_NCDESTROY {
        UnregisterHotKey(hwnd, TALK_ID);
        WTSUnRegisterSessionNotification(hwnd);
        RemoveWindowSubclass(hwnd, Some(procedure), id);
        drop(Box::from_raw(reference as *mut WebviewWindow));
    } else if message == WM_HOTKEY && event == TALK_ID as usize {
        pressed((*(reference as *const WebviewWindow)).clone());
        return 0;
    } else if interrupts(message, event) {
        let window = &*(reference as *const WebviewWindow);
        // Resume repeats the interruption in case the renderer suspended before processing it.
        let _ = window.eval("window.dispatchEvent(new Event('duckie-interrupt'))");
    }
    DefSubclassProc(hwnd, message, event, data)
}

#[cfg(debug_assertions)]
pub fn simulate(window: &WebviewWindow, action: &str) -> Result<(), String> {
    let (message, event) = match action {
        "suspend" => (WM_POWERBROADCAST, PBT_APMSUSPEND),
        "resume" => (WM_POWERBROADCAST, PBT_APMRESUMEAUTOMATIC),
        "lock" => (WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK),
        "unlock" => (WM_WTSSESSION_CHANGE, WTS_SESSION_UNLOCK),
        _ => return Err("Unknown lifecycle event".into()),
    };
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as HWND;
    if unsafe { PostMessageW(hwnd, message, event as usize, 0) } == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_session_and_power_interruptions_stop_capture() {
        assert!(interrupts(WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK as usize));
        assert!(interrupts(
            WM_POWERBROADCAST,
            PBT_APMRESUMEAUTOMATIC as usize
        ));
        assert!(!interrupts(
            WM_POWERBROADCAST,
            PBT_APMPOWERSTATUSCHANGE as usize
        ));
        assert!(!interrupts(WM_MOUSEMOVE, WTS_SESSION_LOCK as usize));
    }
}
