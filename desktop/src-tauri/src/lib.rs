// HappyPaint desktop wrapper.
//
// This is intentionally minimal: the whole UI/engine lives in the SolidJS web
// frontend (`frontend/`), which Tauri loads in the system webview. No custom
// commands are needed — pointer/pen/touch events flow through the standard
// webview untouched.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running HappyPaint");
}
