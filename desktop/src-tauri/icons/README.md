# Icons

This directory is intentionally (almost) empty. Tauri needs platform icon
binaries (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`)
that are **not committed** (see `../.gitignore`) — generate them locally.

The frontend ships an app logo as an SVG at
`frontend/public/favicon.svg` (a rounded blue→purple "HP" mark). Tauri's icon
generator wants a square raster source (1024×1024 PNG recommended), so:

1. Rasterize the SVG to a PNG once (any of these works):

   ```sh
   # ImageMagick
   magick -background none -density 384 ../../../frontend/public/favicon.svg -resize 1024x1024 app-icon.png

   # or rsvg-convert
   rsvg-convert -w 1024 -h 1024 ../../../frontend/public/favicon.svg -o app-icon.png

   # or Inkscape
   inkscape ../../../frontend/public/favicon.svg -w 1024 -h 1024 -o app-icon.png
   ```

2. Generate every platform icon from it (run from `desktop/src-tauri/`):

   ```sh
   cargo tauri icon app-icon.png
   # or, without the Rust CLI:
   bunx @tauri-apps/cli icon app-icon.png
   ```

   This writes `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`,
   `icon.ico`, and Windows Store logos into this folder — exactly the paths
   listed under `bundle.icon` in `tauri.conf.json`.

Until you generate them, `cargo tauri dev` still runs (icons are only required
for `cargo tauri build` bundling).
