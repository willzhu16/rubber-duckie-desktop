use std::{sync::Mutex, time::Duration};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

pub struct Pet {
    pub origin: String,
    pub expanded: bool,
    pub scale: f64,
}

#[tauri::command]
pub async fn pet_action(
    window: WebviewWindow,
    state: tauri::State<'_, Mutex<Pet>>,
    action: String,
    value: serde_json::Value,
) -> Result<(), String> {
    let mut pet = state.lock().map_err(|_| "Window state unavailable")?;
    if window.label() != "pet"
        || window
            .url()
            .map_err(|e| e.to_string())?
            .origin()
            .ascii_serialization()
            != pet.origin
    {
        return Err("Untrusted window".into());
    }
    match action.as_str() {
        "quit" => {
            drop(pet);
            window.app_handle().exit(0);
            return Ok(());
        }
        "shortcut" => {
            drop(pet);
            return crate::lifecycle::shortcut(
                &window,
                value.as_bool().ok_or("Invalid shortcut state")?,
            );
        }
        "expand" => pet.expanded = value.as_bool().ok_or("Invalid expanded state")?,
        "resize" => {
            pet.scale = value
                .as_f64()
                .filter(|v| v.is_finite())
                .ok_or("Invalid size")?
                .clamp(0.6, 1.8)
        }
        "drag" => return window.start_dragging().map_err(|e| e.to_string()),
        _ => return Err("Unknown window action".into()),
    }
    resize(&window, &pet).map_err(|e| e.to_string())?;
    window
        .set_focusable(pet.expanded)
        .map_err(|e| e.to_string())?;
    if pet.expanded {
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn resize(window: &WebviewWindow, pet: &Pet) -> Result<(), Box<dyn std::error::Error>> {
    let factor = window.scale_factor()?;
    let monitor = window.current_monitor()?.ok_or("No monitor available")?;
    let area = monitor.work_area();
    let position = window.outer_position()?;
    let old = window.outer_size()?;
    let width = ((if pet.expanded {
        374.0
    } else {
        24.0 + 180.0 * pet.scale
    }) * factor)
        .round() as u32;
    let height =
        (((if pet.expanded { 554.0 } else { 24.0 }) + 140.0 * pet.scale) * factor).round() as u32;
    let width = width.min(area.size.width);
    let height = height.min(area.size.height);
    let x = (position.x + old.width as i32 - width as i32).clamp(
        area.position.x,
        area.position.x + (area.size.width - width) as i32,
    );
    let y = position.y.clamp(
        area.position.y,
        area.position.y + (area.size.height - height) as i32,
    );
    window.set_size(PhysicalSize::new(width, height))?;
    window.set_position(PhysicalPosition::new(x, y))?;
    Ok(())
}

// Polling restores input when the pointer re-enters an ignored window; WebView2 does not forward hover.
pub fn track_pointer(window: WebviewWindow) {
    std::thread::spawn(move || {
        let mut ignored = false;
        loop {
            std::thread::sleep(Duration::from_millis(33));
            let Ok(position) = window.outer_position() else {
                break;
            };
            let Ok(size) = window.outer_size() else { break };
            let Ok(cursor) = window.cursor_position() else {
                continue;
            };
            let Ok(factor) = window.scale_factor() else {
                continue;
            };
            let state = window.state::<Mutex<Pet>>();
            let Ok(pet) = state.lock() else { break };
            let x = (cursor.x - position.x as f64) / factor;
            let y = (cursor.y - position.y as f64) / factor;
            let width = size.width as f64 / factor;
            let height = size.height as f64 / factor;
            let inside = hit_test(x, y, width, height, pet.expanded, pet.scale);
            drop(pet);
            if ignored == inside {
                if window.set_ignore_cursor_events(!inside).is_err() {
                    break;
                }
                ignored = !inside;
            }
        }
    });
}

fn hit_test(x: f64, y: f64, width: f64, height: f64, expanded: bool, scale: f64) -> bool {
    let pet = x >= width - 12.0 - 180.0 * scale
        && x < width - 12.0
        && y >= 10.0
        && y < 10.0 + 140.0 * scale;
    pet || (expanded
        && x >= 12.0
        && x < width - 12.0
        && y >= 20.0 + 140.0 * scale
        && y < height - 18.0)
}

#[cfg(debug_assertions)]
#[tauri::command]
pub async fn snapshot(window: WebviewWindow) -> Result<serde_json::Value, String> {
    if std::env::var("DUCKIE_TAURI_TEST").as_deref() != Ok("1") {
        return Err("Test mode required".into());
    }
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let factor = window.scale_factor().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "width": size.width as f64 / factor,
        "height": size.height as f64 / factor, "topmost": window.is_always_on_top().map_err(|e| e.to_string())? }))
}

#[cfg(test)]
mod tests {
    use super::hit_test;
    #[test]
    fn blank_margins_pass_through_and_pet_remains_reachable() {
        assert!(!hit_test(2.0, 50.0, 204.0, 164.0, false, 1.0));
        assert!(hit_test(100.0, 70.0, 204.0, 164.0, false, 1.0));
        assert!(!hit_test(100.0, 300.0, 374.0, 694.0, false, 1.0));
        assert!(hit_test(100.0, 300.0, 374.0, 694.0, true, 1.0));
    }
}
