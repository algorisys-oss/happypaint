// Prevents an extra console window on Windows in release builds. DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    scrub_snap_env();
    happypaint_desktop_lib::run()
}

/// Undo the environment a snap-confined parent (e.g. the VS Code snap's
/// terminal) leaks into us, before GTK reads it. Left alone, GTK loads the
/// snap's modules and schemas instead of the system's and aborts — either with
/// `symbol lookup error: …/snap/core20/…/libpthread.so.0` or with "Settings
/// schema 'org.gnome.settings-daemon.plugins.xsettings' does not contain a key
/// named 'antialiasing'". A no-op outside a snap: only values that point into
/// a snap are touched. Runs first thing in `main`, while still single-threaded.
#[cfg(target_os = "linux")]
fn scrub_snap_env() {
    use std::env;

    const SNAP_ONLY: &[&str] = &[
        "GTK_PATH",
        "GTK_EXE_PREFIX",
        "GTK_IM_MODULE_FILE",
        "GDK_PIXBUF_MODULE_FILE",
        "GDK_PIXBUF_MODULEDIR",
        "GSETTINGS_SCHEMA_DIR",
        "GIO_MODULE_DIR",
        "LOCPATH",
        "GCONV_PATH",
    ];
    for key in SNAP_ONLY {
        if env::var(key).is_ok_and(|v| v.contains("/snap/")) {
            env::remove_var(key);
        }
    }

    // The snap prepends its own dirs to these; VS Code keeps the originals.
    for key in ["XDG_DATA_DIRS", "XDG_CONFIG_DIRS"] {
        if let Ok(orig) = env::var(format!("{key}_VSCODE_SNAP_ORIG")) {
            env::set_var(key, orig);
        }
    }
}
