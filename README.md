# happypaint 🎨

A browser-based **raster painting app for artists**, inspired primarily by
**Procreate** and **Krita**. Natural-media brushes, layers with blend modes,
pen pressure & tilt, and first-class multi-touch gestures — designed to feel
good with an Apple Pencil / stylus, a finger, and a mouse alike.

> **Status:** actively developed and usable. Painting, layers (blend modes,
> clipping masks, alpha lock), editable text layers, selections & transforms,
> drawing guides (grid / symmetry / perspective / H·V snap), undo/redo,
> record & replay, and local + `.happypaint` file persistence are all in.
> Runs in the browser **and** as a native desktop app (Tauri).

---

## Download

Use it in the browser at **[www.happypaint.art](https://www.happypaint.art)**,
or install the desktop app. Installers for every version are on the
**[Releases page](https://github.com/algorisys-oss/happypaint/releases/latest)**.

| System                      | File to download                       |
| --------------------------- | -------------------------------------- |
| Windows (64-bit)            | `HappyPaint_<version>_x64-setup.exe` (or `_x64_en-US.msi`) |
| macOS, Apple Silicon (M1+)  | `HappyPaint_<version>_aarch64.dmg`     |
| macOS, Intel                | `HappyPaint_<version>_x64.dmg`         |
| Ubuntu / Debian             | `HappyPaint_<version>_amd64.deb`       |
| Fedora / openSUSE           | `HappyPaint-<version>-1.x86_64.rpm`    |
| Any Linux (no install)      | `HappyPaint_<version>_amd64.AppImage`  |

The `.app.tar.gz` files are not installers; you can ignore them. Linux builds
are x86_64 only.

The installers are **not code-signed** yet, so the system warns the first time:

- **Windows:** in the SmartScreen prompt, click **More info**, then **Run anyway**.
- **macOS:** right-click (or Control-click) HappyPaint in Applications and
  choose **Open**, then **Open** again. If macOS says the app is damaged, run
  `xattr -dr com.apple.quarantine /Applications/HappyPaint.app` once.

**Updates:** from v0.214.0 the desktop app checks for new versions and offers
to install them (Install and restart). Earlier versions need one manual
download of the current version.

### Ubuntu / Debian (.deb)

```bash
sudo apt install ./HappyPaint_<version>_amd64.deb
```

Use `apt install ./…`, not `dpkg -i`: apt also installs the libraries the app
needs (WebKitGTK). HappyPaint then appears in the app menu. Remove it with
`sudo apt remove happy-paint`.

### Any Linux (.AppImage)

An AppImage is one file that runs without installing anything. Make it
executable, then run it:

```bash
chmod +x HappyPaint_<version>_amd64.AppImage
./HappyPaint_<version>_amd64.AppImage
```

In a file manager you can instead right-click the file → **Properties** →
**Permissions** → tick **Allow executing file as program**, then double-click it.

If it does not start and mentions FUSE (`dlopen(): error loading libfuse.so.2`),
install FUSE 2:

```bash
sudo apt install libfuse2t64   # Ubuntu 24.04 and later
sudo apt install libfuse2      # Ubuntu 22.04
```

The AppImage keeps its drawings separate from the `.deb` / `.rpm` install, in
`~/.local/share/com.happypaint.desktop/appimage-webview/`. Use Save and Open
to move a drawing between them.

Without FUSE you can also run it as
`./HappyPaint_<version>_amd64.AppImage --appimage-extract-and-run`.
To remove it, delete the file.

---

## Features

- **Brushes that feel alive** — pressure → size/opacity/flow, tilt, smoothing,
  stamp-based texture, wet/smudge mixing, a maximizable brush studio and a
  preset library.
- **Layers** — add/reorder/merge, groups, opacity, blend modes, clipping masks,
  **alpha (transparency) lock**, and editable **text layers** (vector until baked).
- **Selections & transforms** — rect/ellipse/lasso/polygon select, move/scale/
  rotate with handles, fill, gradients, adjustments (auto-rasterize).
- **Drawing guides** — grid, symmetry (mirror/radial), 1–5-point perspective with
  stroke snapping, and horizontal/vertical snap.
- **Record & replay** — capture a session as a command log and replay/export it.
- **Input that disappears** —
  - Apple Pencil / Wacom / Surface pen pressure, tilt & twist
  - Device-adaptive pressure: hardware without pressure gets velocity-derived
    taper, so strokes look right on any device
  - Procreate-style multi-finger gestures: pinch zoom/rotate, two-finger pan,
    two-finger tap = undo, three-finger tap = redo
  - Palm rejection while a pen is active
  - Full mouse + keyboard support
- **Fluid canvas** — pan / zoom / rotate at 60fps, large documents.
- **Save & export** — local persistence (IndexedDB), PNG/JPEG export.

Non-goals (for now): real-time collaboration, cloud accounts, animation,
mobile-native builds. Web-first, offline-capable.

## Tech stack

| Concern    | Choice                                          |
| ---------- | ----------------------------------------------- |
| UI         | [SolidJS](https://www.solidjs.com/) (latest)    |
| Routing    | [`@solidjs/router`](https://github.com/solidjs/solid-router) |
| State      | `solid-js/store` + signals (metadata & UI only) |
| Paint core | Framework-agnostic imperative engine — **WebGL2** (a texture per layer, GPU compositing) |
| Build      | Vite + TypeScript (strict)                      |
| Desktop    | [Tauri v2](https://v2.tauri.app/) (Rust) — wraps the web app in a native window (`desktop/`) |

The defining architecture decision: **pixel data never lives in reactive
state**. A standalone engine owns all bitmaps and paints imperatively; Solid
stores hold only metadata (layers, tools, color, viewport).

## Getting started

Uses [bun](https://bun.sh) as the package manager (lockfile: `bun.lock`).

```bash
cd frontend
bun install
bun run dev        # dev server at http://localhost:5173
bun run dev --host # also expose on the LAN — open the printed network URL on
                   # an iPad/tablet (same Wi-Fi) to test pen/touch on-device
```

Other scripts:

```bash
bun run build      # type-check + production build → frontend/dist/
bun run preview    # serve the production build locally
bun run deploy     # build + publish to GitHub Pages (gh-pages branch)
bun run package    # build + bundle a versioned static archive → dist-static/
```

Deployed builds use hash routing + relative asset paths so they work from
the repo's GitHub Pages URL (https://&lt;user&gt;.github.io/happypaint/). Enable
Pages for the `gh-pages` branch in the repo settings after the first deploy.

### Deploying to any static host (DigitalOcean, Hostinger, S3, Netlify, …)

happypaint is a **fully static** site — no backend, no server runtime. Because
the build uses **relative asset paths** (`base: './'`) and **hash routing**, the
output drops onto any "dumb" static host with **no SPA-rewrite rules and no path
config**. (Plain `BrowserRouter` SPAs 404 on refresh without rewrites; this one
doesn't.)

Quickest path — produce an upload-ready archive:

```bash
cd frontend
bun install
bun run package    # → dist-static/happypaint-<version>.zip  (and .tar.gz)
```

Then upload to your host:

- **Hostinger / cPanel** — upload the `.zip` in the File Manager (into
  `public_html/`) and "Extract" — or unzip locally and drag the files in.
- **DigitalOcean App Platform** — create a **Static Site**, point it at this repo
  with build command `cd frontend && bun install && bun run build` and output
  directory `frontend/dist`. (App Platform builds for you, so the archive is
  optional there.)
- **DigitalOcean Spaces / AWS S3 / any object store** — upload the *contents* of
  `frontend/dist/` (or the extracted archive folder) to the bucket and enable
  static-website hosting with `index.html` as the index document.
- **Netlify / Vercel / Cloudflare Pages (drag-and-drop)** — drop the
  `frontend/dist/` folder (no rewrite config needed thanks to hash routing).

> The archive's top level is the site root (`index.html` at the root of the
> `happypaint-<version>/` folder), so "extract here" puts the site live as-is.
> Each run wipes `dist-static/` first, so it only ever holds the current version.

## Desktop app (Tauri)

The same frontend also runs as a **native desktop app** via a thin [Tauri v2](https://v2.tauri.app/)
wrapper in [`desktop/`](desktop/) — no code is duplicated; the SolidJS + WebGL2
app is loaded as-is into the system webview (pen pressure/tilt included). The
frontend's `base: './'` makes the built assets load correctly in the webview, so
the desktop build uses the committed frontend unchanged.

```bash
# prerequisites: Rust toolchain + platform webview libs (see desktop/README.md)
cd desktop/src-tauri
cargo tauri dev          # auto-starts Vite, opens the native window (hot reload)
cargo tauri build        # builds the frontend + produces native installers
```

Full setup, prerequisites (incl. the Linux `webkit2gtk` packages), and notes are
in [desktop/README.md](desktop/README.md).

## Project layout

```
frontend/          SolidJS app (all client code)
  src/
    routes/        gallery (home) + editor (painting workspace)
    engine/        framework-agnostic paint engine — bitmaps, brushes, history
    input/         pointer router, gestures, palm rejection
    state/         solid-js/store stores (metadata + UI only, no pixels)
    components/    canvas, toolbar, panels, color picker
    storage/       IndexedDB + native .happypaint file + recording format
desktop/           Tauri v2 desktop wrapper (Rust) — see desktop/README.md
backend/           (future — none yet)
```

Conventions: lowercase-hyphenated file & folder names; components are
`PascalCase` symbols inside lowercase-hyphenated files; keep code simple and
prefer composition.


## License

HappyPaint's source code is licensed under the **PolyForm Noncommercial
License 1.0.0** ([LICENSE](LICENSE),
<https://polyformproject.org/licenses/noncommercial/1.0.0>). You may use, study,
share and modify it for any **noncommercial** purpose: personal use, research,
hobby projects, and use by charities, schools, public research and government
bodies. Commercial use needs a separate licence; ask
<support@algorisys.com>. Anyone you share a copy with must get the licence
terms and the `Required Notice:` line from [LICENSE](LICENSE).

Releases up to and including v0.204.5 were published under AGPL-3.0-only, and
copies obtained under those terms keep them.

The source lives at <https://github.com/algorisys-oss/happypaint>.
