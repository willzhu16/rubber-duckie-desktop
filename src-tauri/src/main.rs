#![windows_subsystem = "windows"]

mod gateway;
mod lifecycle;
mod pet;
mod tray;

use std::{
    fs::{self, File, TryLockError},
    path::PathBuf,
    sync::Mutex,
};
use tauri::{
    ipc::CapabilityBuilder,
    webview::{NewWindowResponse, PermissionKind, PermissionResponse},
    Manager, WebviewUrl, WebviewWindowBuilder,
};

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let testing =
        cfg!(debug_assertions) && std::env::var("DUCKIE_TAURI_TEST").as_deref() == Ok("1");
    let profile = if testing {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join(format!("../artifacts/tauri-test-{}", std::process::id()))
    } else if let Some(path) =
        std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").filter(|p| !p.is_empty())
    {
        PathBuf::from(path)
    } else {
        app.path().app_local_data_dir()?
    };
    fs::create_dir_all(&profile)?;
    let lock = File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(profile.join("duckie.lock"))?;
    match lock.try_lock() {
        Ok(()) => {
            app.manage(lock);
        }
        Err(TryLockError::WouldBlock) => {
            app.handle().exit(0);
            return Ok(());
        }
        Err(TryLockError::Error(error)) => return Err(error.into()),
    }
    start(app, profile, testing)
}

fn start(
    app: &mut tauri::App,
    profile: PathBuf,
    testing: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let root = if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("runtime")
    } else {
        app.path().resource_dir()?.join("runtime")
    };
    let settings = if testing {
        PathBuf::new()
    } else if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.env")
    } else {
        std::env::current_exe()?
            .parent()
            .ok_or("Missing app directory")?
            .join(".env")
    };
    if !root.join("dist/index.html").is_file() || !root.join("desktop/tauri-gateway.cjs").is_file()
    {
        return Err("Incomplete runtime".into());
    }
    let gateway = gateway::start(&root, &settings)?;
    let origin = gateway.origin.clone();
    app.manage(Mutex::new(Some(gateway)));
    app.manage(Mutex::new(pet::Pet {
        origin: origin.clone(),
        expanded: false,
        scale: 1.0,
    }));
    let capability = CapabilityBuilder::new("pet-window")
        .window("pet")
        .local(false)
        .remote(format!("{origin}/*"))
        .permission("allow-pet-action");
    let capability = if testing {
        capability
            .permission("allow-snapshot")
            .permission("allow-test-control")
    } else {
        capability
    };
    app.add_capability(capability)?;
    let navigation_origin = origin.clone();
    let permission_origin = origin.clone();
    let window = WebviewWindowBuilder::new(app, "pet", WebviewUrl::External(origin.parse()?))
        .data_directory(profile)
        .title("Rubber Duckie Tauri")
        .inner_size(204.0, 164.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .resizable(false)
        .maximizable(false)
        .initialization_script(include_str!("bridge.js"))
        .on_navigation(move |url| {
            url.origin().ascii_serialization() == navigation_origin && url.path() == "/"
        })
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_permission_request(move |webview, kind| {
            if kind == PermissionKind::Microphone
                && webview
                    .url()
                    .is_ok_and(|url| url.origin().ascii_serialization() == permission_origin)
            {
                PermissionResponse::Allow
            } else {
                PermissionResponse::Deny
            }
        })
        .build()?;
    if let Some(monitor) = window.primary_monitor()? {
        let area = monitor.work_area();
        let size = window.outer_size()?;
        window.set_position(tauri::PhysicalPosition::new(
            area.position.x + area.size.width as i32 - size.width as i32 - 20,
            area.position.y + area.size.height as i32 - size.height as i32 - 20,
        ))?;
    }
    lifecycle::install(&window)?;
    pet::track_pointer(window);
    tray::create(app)?;
    gateway::monitor(app.handle().clone());
    Ok(())
}

#[cfg(debug_assertions)]
#[tauri::command]
async fn test_control(window: tauri::WebviewWindow, action: String) -> Result<(), String> {
    if std::env::var("DUCKIE_TAURI_TEST").as_deref() != Ok("1") {
        return Err("Test mode required".into());
    }
    match action.as_str() {
        "pin" | "bring" => tray::action(&window, &action).map_err(|e| e.to_string())?,
        "quit" => window.app_handle().exit(0),
        _ => lifecycle::simulate(&window, &action)?,
    }
    Ok(())
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(debug_assertions)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        pet::pet_action,
        pet::snapshot,
        test_control
    ]);
    #[cfg(not(debug_assertions))]
    let builder = builder.invoke_handler(tauri::generate_handler![pet::pet_action]);
    builder
        .setup(|app| {
            if let Err(error) = setup(app) {
                eprintln!("Duckie startup failed: {error}");
                use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};
                unsafe {
                    MessageBoxW(std::ptr::null_mut(),
                        windows_sys::core::w!("Keep the runtime folder beside Duckie. Check WebView2 and your .env settings, then restart."),
                        windows_sys::core::w!("Duckie could not start"), MB_ICONERROR);
                }
                app.handle().exit(1);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Could not start Duckie")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(state) = app.try_state::<Mutex<Option<gateway::Gateway>>>() {
                    if let Ok(mut gateway) = state.lock() {
                        gateway.take();
                    }
                }
            }
        });
}
