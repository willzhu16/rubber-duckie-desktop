fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["pet_action", "snapshot", "test_control"]),
    ))
    .expect("Could not generate app permissions");
}
