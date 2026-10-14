#!/usr/bin/env bash
# Launch the HappyPaint desktop app in dev mode.
#
# Strips the snap-injected GTK/GDK/GIO env vars so the GTK app doesn't load
# snap's `core20` runtime and crash with:
#   symbol lookup error: .../snap/core20/.../libpthread.so.0:
#   undefined symbol: __libc_pthread_init, version GLIBC_PRIVATE
# (happens when launched from a snap-confined shell, e.g. the VS Code snap
# terminal). Harmless to run from a normal terminal too.
#
# The snap also prepends its own dirs to XDG_DATA_DIRS / XDG_CONFIG_DIRS, so GTK
# picks up snap's older GSettings schemas and aborts with "Settings schema
# 'org.gnome.settings-daemon.plugins.xsettings' does not contain a key named
# 'antialiasing'". VS Code keeps the pre-snap values in *_VSCODE_SNAP_ORIG;
# restore them when present.
#
# Usage:  ./dev.sh            (from desktop/src-tauri/)
set -euo pipefail
cd "$(dirname "$0")"
if [[ -n "${XDG_DATA_DIRS_VSCODE_SNAP_ORIG:-}" ]]; then
  export XDG_DATA_DIRS="$XDG_DATA_DIRS_VSCODE_SNAP_ORIG"
fi
if [[ -n "${XDG_CONFIG_DIRS_VSCODE_SNAP_ORIG:-}" ]]; then
  export XDG_CONFIG_DIRS="$XDG_CONFIG_DIRS_VSCODE_SNAP_ORIG"
fi
exec env \
  -u GTK_PATH \
  -u GTK_EXE_PREFIX \
  -u GDK_PIXBUF_MODULE_FILE \
  -u GDK_PIXBUF_MODULEDIR \
  -u GSETTINGS_SCHEMA_DIR \
  -u GIO_MODULE_DIR \
  -u GTK_IM_MODULE_FILE \
  -u LOCPATH \
  -u GCONV_PATH \
  cargo tauri dev "$@"
