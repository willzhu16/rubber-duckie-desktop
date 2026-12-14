use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, WebviewWindow,
};

pub struct TrayState(pub CheckMenuItem<tauri::Wry>);

pub fn action(window: &WebviewWindow, action: &str) -> tauri::Result<()> {
    match action {
        "pin" => {
            let pinned = !window.is_always_on_top()?;
            window.set_always_on_top(pinned)?;
            window.state::<TrayState>().0.set_checked(pinned)?;
        }
        "bring" => {
            let cursor = window.cursor_position()?;
            if let Some(monitor) = window.monitor_from_point(cursor.x, cursor.y)? {
                let area = monitor.work_area();
                let size = window.outer_size()?;
                let width = size.width.min(area.size.width);
                let height = size.height.min(area.size.height);
                window.set_size(tauri::PhysicalSize::new(width, height))?;
                window.set_position(tauri::PhysicalPosition::new(
                    area.position.x + (area.size.width - width).saturating_sub(20) as i32,
                    area.position.y + (area.size.height - height).saturating_sub(20) as i32,
                ))?;
            }
            window.show()?;
        }
        _ => {}
    }
    Ok(())
}

pub fn create(app: &tauri::App) -> tauri::Result<()> {
    let quit = MenuItem::with_id(app, "quit", "Quit Duckie", true, None::<&str>)?;
    let bring = MenuItem::with_id(app, "bring", "Bring Duckie here", true, None::<&str>)?;
    let pin = CheckMenuItem::with_id(
        app,
        "pin",
        "Stay above other windows",
        true,
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&bring, &pin, &quit])?;
    app.manage(TrayState(pin));
    let pixels = [242, 190, 79, 255].repeat(32 * 32);
    TrayIconBuilder::new().tooltip("Rubber Duckie Tauri")
        .icon(tauri::image::Image::new_owned(pixels, 32, 32)).menu(&menu)
        .on_menu_event(|app, event| {
            if event.id.as_ref() == "quit" { app.exit(0); }
            else if let Some(window) = app.get_webview_window("pet") {
                if action(&window, event.id.as_ref()).is_err() {
                    let _ = window.eval("document.getElementById('error').textContent = 'Duckie could not update its desktop window.'");
                }
            }
        }).build(app)?;
    Ok(())
}
