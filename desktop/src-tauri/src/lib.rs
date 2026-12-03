// HappyPaint desktop wrapper.
//
// This is intentionally minimal: the whole UI/engine lives in the SolidJS web
// frontend (`frontend/`), which Tauri loads in the system webview. Pointer/pen/
// touch events flow through the standard webview untouched. On Linux and
// Windows the system title bar is turned off and the app draws its own.
//
// The one thing the webview cannot do is Save: WebKitGTK and WKWebView have no
// File System Access API, so the frontend's Save dialog would degrade to a
// download. Two commands fill that gap (frontend `src/storage/save-file.ts`):
//
//   pick_save_path    — the native Save dialog; remembers the chosen path here
//                       and hands the page back only an opaque id + file name.
//   write_save_target — writes raw bytes to a remembered path, atomically.
//
// The page never names a path itself, so it can only ever write to a file the
// user picked in the dialog — the same guarantee a FileSystemFileHandle gives.
//
// Updates: two more commands drive tauri-plugin-updater (frontend
// `components/desktop-update`). The manifest is `latest.json` on the newest
// GitHub release of the OSS mirror, and every download is checked against the
// public key in tauri.conf.json before it is installed.
//
//   check_update   — asks for a newer version; keeps the found update here.
//   install_update — downloads it (progress over a channel), installs it and
//                    restarts. On Windows the installer takes over and quits
//                    the app itself.
//
// Interface size: `set_ui_scale` sets the webview's page zoom (Settings ▸
// Interface size), as Krita and Photoshop scale their UI.
//
// Licence: `licence_request` makes the licence server calls (frontend
// `licence/licence-api.ts`). From the webview they would be cross-origin, and
// the server does not allow the Tauri origins; from Rust there is no CORS.
// The page names only the call; the URL is fixed here, so the command cannot
// be used to reach any other address.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::{AppHandle, State, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::{Update, UpdaterExt};

/// Paths the user picked this session; a target id is an index into this.
#[derive(Default)]
struct SaveTargets(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
struct Picked {
    id: usize,
    name: String,
}

/// Show the native Save dialog. `None` when the user cancels.
#[tauri::command]
async fn pick_save_path(
    app: AppHandle,
    window: WebviewWindow,
    targets: State<'_, SaveTargets>,
    suggested_name: String,
    description: String,
    extension: String,
) -> Result<Option<Picked>, String> {
    let ext = extension.trim_start_matches('.').to_string();
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(&suggested_name)
        .add_filter(&description, &[ext.as_str()])
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let mut path = picked.into_path().map_err(|e| e.to_string())?;
    // GTK's dialog does not append the filter's extension when the user types
    // a bare name; without it the gallery's Open wouldn't offer the file.
    if !ext.is_empty() && path.extension().and_then(|e| e.to_str()) != Some(ext.as_str()) {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(format!(".{ext}"));
        path.set_file_name(name);
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mut list = targets.0.lock().map_err(|e| e.to_string())?;
    list.push(path);
    Ok(Some(Picked { id: list.len() - 1, name }))
}

/// Write the raw request body to the picked path `x-save-target` names.
///
/// Written to a sibling `.part` file and renamed over the target, so a crash
/// or a full disk mid-write leaves the previous save intact instead of a
/// truncated document.
#[tauri::command]
fn write_save_target(request: Request<'_>, targets: State<'_, SaveTargets>) -> Result<(), String> {
    let id: usize = request
        .headers()
        .get("x-save-target")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse().ok())
        .ok_or("missing save target")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let path = targets
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .get(id)
        .cloned()
        .ok_or("unknown save target")?;
    let mut part = path.clone().into_os_string();
    part.push(".part");
    let part = PathBuf::from(part);
    fs::write(&part, bytes)
        .and_then(|_| fs::rename(&part, &path))
        .map_err(|e| {
            let _ = fs::remove_file(&part);
            format!("{}: {e}", path.display())
        })
}

/// The AppImage keeps its webview data in its own folder.
///
/// Every other Linux build (`.deb`, `.rpm`, `cargo tauri dev`) runs on the
/// system's WebKitGTK and shares `~/.local/share/com.happypaint.desktop`. The
/// AppImage bundles the WebKitGTK of the distro it was built on (Ubuntu 22.04),
/// which is usually older, and WebKit cannot open IndexedDB files a newer
/// WebKit wrote ("Unable to establish IDB database file" — v0.213.1, a 2.50
/// AppImage on a folder 2.52 had upgraded). A folder of its own means the
/// bundled WebKit only ever sees files it wrote itself.
///
/// `APPIMAGE` is set by the AppImage runtime to the image's path.
fn appimage_data_dir(app: &AppHandle) -> Option<PathBuf> {
    if !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_none() {
        return None;
    }
    use tauri::Manager;
    app.path()
        .app_local_data_dir()
        .ok()
        .map(|d| d.join("appimage-webview"))
}

/// The update `check_update` found, waiting for `install_update`.
#[derive(Default)]
struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
}

#[derive(Clone, Serialize)]
struct DownloadProgress {
    downloaded: u64,
    total: Option<u64>,
}

/// Is there a newer version? `None` when this one is current.
///
/// Debug builds (`cargo tauri dev`) always answer "current": there is no
/// installed app to replace, and a dev build must never install a release.
#[tauri::command]
async fn check_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    if cfg!(debug_assertions) {
        return Ok(None);
    }
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
    });
    *pending.0.lock().map_err(|e| e.to_string())? = update;
    Ok(info)
}

/// Download, verify and install the update `check_update` found, then restart.
/// The page saves the open drawing before it calls this.
#[tauri::command]
async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    on_progress: Channel<DownloadProgress>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or("no update to install; check again")?;
    let mut downloaded: u64 = 0;
    update
        .download_and_install(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = on_progress.send(DownloadProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}

/// The licence server (docs: wp-algorisys-web shared-docs/happypaint-licence-api.md).
const LICENCE_API: &str = "https://algorisys.com/wp-json/algo-license/v1";

#[derive(Serialize)]
struct LicenceReply {
    status: u16,
    body: String,
}

/// POST `body` to the licence server's `call` (activate, check, deactivate).
/// Returns the HTTP status and raw body; the page reads them as it would a
/// fetch. A network failure is an `Err`, which the page treats as "no answer".
#[tauri::command]
async fn licence_request(call: String, body: serde_json::Value) -> Result<LicenceReply, String> {
    if !matches!(call.as_str(), "activate" | "check" | "deactivate") {
        return Err(format!("unknown licence call: {call}"));
    }
    // reqwest is built without a default TLS crypto provider (shared with the
    // updater, which installs ring the same way before its first request).
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let res = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?
        .post(format!("{LICENCE_API}/{call}"))
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(LicenceReply { status, body })
}

/// Interface size (frontend Settings ▸ Interface size; artist round 44): the
/// webview's own page zoom, exactly what a browser's zoom does. The page reads
/// the new devicePixelRatio and keeps drawing the canvas at full resolution,
/// so nothing in the app needs to know it is scaled. Clamped to 50–300%.
#[tauri::command]
fn set_ui_scale(window: tauri::WebviewWindow, scale: f64) -> Result<(), String> {
    if !scale.is_finite() {
        return Err("scale must be a number".into());
    }
    window.set_zoom(scale.clamp(0.5, 3.0)).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // On Linux and Windows the app draws its own title bar in the header's
        // first row (frontend `components/window-controls`), so the system one
        // goes. The window starts hidden (tauri.conf.json) and is shown after,
        // or the system title bar would flash up first. macOS keeps its own.
        .setup(|app| {
            let config = app.config().app.windows.first().ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::NotFound, "main window config missing")
            })?;
            let mut builder = WebviewWindowBuilder::from_config(app.handle(), config)?
                .initialization_script(include_str!("desktop-webview-cleanup.js"));
            if let Some(dir) = appimage_data_dir(app.handle()) {
                builder = builder.data_directory(dir);
            }
            let window = builder.build()?;
            #[cfg(not(target_os = "macos"))]
            window.set_decorations(false)?;
            window.show()?;
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(SaveTargets::default())
        .manage(PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            pick_save_path,
            write_save_target,
            check_update,
            install_update,
            licence_request,
            set_ui_scale
        ])
        .run(tauri::generate_context!())
        .expect("error while running HappyPaint");
}
