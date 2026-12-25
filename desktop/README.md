# HappyPaint — Desktop (Tauri v2)

A thin **Tauri v2** desktop wrapper around the existing browser-based painting
app in `../frontend`. It does **not** reimplement anything: the SolidJS + WebGL2
frontend is loaded as-is into the system webview. Pointer / pen / touch
(pressure, tilt) events flow through the standard webview untouched.

```
desktop/
├── README.md                 ← you are here
└── src-tauri/
    ├── Cargo.toml            Rust crate (binary + lib)
    ├── build.rs              tauri-build codegen
    ├── tauri.conf.json       app config (window, bundle, dev/build hooks)
    ├── .gitignore            ignores target/, gen/
    ├── Cargo.lock            committed (this is an app, not a library)
    ├── src/
    │   ├── main.rs           thin binary entry → lib::run()
    │   └── lib.rs            Tauri builder, native Save dialog commands, title bar off (Linux/Windows)
    ├── capabilities/
    │   └── default.json      core permissions for the main window
    └── icons/                app icons, generated from the logo & committed
        └── README.md         how to regenerate them
```

## How it wraps the frontend

Mind the two different base directories:

| Config key            | Value                          | Resolved relative to | Purpose                              |
| --------------------- | ------------------------------ | -------------------- | ------------------------------------ |
| `build.devUrl`        | `http://localhost:1420`        | —                    | Vite dev server (dev mode)           |
| `build.beforeDevCommand`  | `cd ../frontend && bun run dev -- --port 1420 --strictPort`   | `desktop/` (the parent of `src-tauri/`) | auto-starts Vite before `tauri dev` |
| `build.beforeBuildCommand`| `cd ../frontend && bun run build:desktop` | `desktop/`           | builds the frontend without the browser service worker |
| `build.frontendDist`  | `../../frontend/dist`          | `src-tauri/` (the config file's dir) | static assets bundled into the app (prod) |

> **Why port 1420, not 5173?** The frontend's Vite defaults to `5173` *without*
> `strictPort`, so if `5173` is taken (a very common port) it silently drifts to
> `5174/5175…` while `devUrl` still pointed at `5173` — loading **whatever else**
> runs there. The desktop dev pins Vite to **1420** (Tauri's conventional port)
> with `--strictPort` via CLI args (the frontend config is left untouched), so the
> window always loads HappyPaint. The web `bun run dev`/deploy are unaffected.

**Important:** Tauri runs the `before*Command` hooks from the **parent of
`src-tauri/`** (i.e. `desktop/`), so they use `../frontend`. But config *paths*
like `frontendDist` are resolved relative to the **config file** (`src-tauri/`),
so it uses `../../frontend/dist`. Both land on `happypaint/frontend`.
`bun run dev` runs Vite on port **5173** (set in `frontend/vite.config.ts`), and
`bun run build` runs `tsc -b && vite build` → `frontend/dist`. Tauri uses
`bun run build:desktop`, which builds the same frontend in `desktop` mode.

## The Vite `base` path — already handled, no action needed

The task brief flagged a potential GitHub Pages subpath problem. **It does not
apply here.** `frontend/vite.config.ts` sets:

```ts
base: './',   // relative asset paths
```

Because `base` is `'./'` (relative), the built `frontend/dist/index.html`
references assets as `./assets/...` and `./favicon.svg`. The Tauri webview serves
the bundle from its root (`tauri://localhost` / `https://tauri.localhost`), and
relative paths resolve correctly there. Verified directly against a build:
`index.html` contains `src="./assets/index-*.js"` and `href="./favicon.svg"`.

The desktop build keeps this relative base unchanged; its dedicated Vite mode
only disables the browser PWA service worker.

## Auto-update

Since v0.214.0 the desktop app updates itself through
[tauri-plugin-updater](https://v2.tauri.app/plugin/updater/):

- **Feed:** `https://github.com/algorisys-oss/happypaint/releases/latest/download/latest.json`
  (`plugins.updater.endpoints` in `tauri.conf.json`). It only changes when a
  release is **published**, so a draft is never offered.
- **Flow:** the page (`frontend/src/components/desktop-update`) calls
  `check_update` about 10 s after start and every 6 h. On **Install and
  restart** it saves the drawing, then calls `install_update`, which downloads
  with progress, verifies the signature, installs and restarts.
- **Per install type** (`latest.json` keys): `windows-x86_64-nsis` / `-msi`
  (passive installer, reopens the app), `darwin-aarch64-app` /
  `darwin-x86_64-app` (replaces the `.app`), `linux-x86_64-appimage` (replaces
  the file), `linux-x86_64-deb` / `-rpm` (`dpkg -i` / `rpm -U` through a
  `pkexec` password prompt). There is deliberately **no** bare
  `linux-x86_64` key: the updater falls back to it, and a `.deb` install must
  never be handed the AppImage.
- **Signing:** CI signs every update package with the minisign key in the
  mirror's secrets `TAURI_SIGNING_PRIVATE_KEY` and
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the public half is
  `plugins.updater.pubkey`. **If the private key is lost, installed apps can
  never be updated again** (they only accept that key); a new key means every
  user downloads by hand once. Keep it backed up outside this machine.
- **Manifest:** the workflow's `updater-manifest` job, after all builds,
  collects the `.sig` files into `latest.json` and fails if one is missing.
- Dev builds (`cargo tauri dev`) never find an update: `check_update` answers
  "current" in debug builds.
- **Testing an update end to end** (Linux, done for v0.215.0): build an
  AppImage that claims an older version and polls a local feed, e.g.
  `--config '{"version":"0.213.99","plugins":{"updater":{"endpoints":["http://127.0.0.1:8765/latest.json"],"dangerousInsecureTransportProtocol":true}}}'`
  with the signing key in the environment, serve a `latest.json` that points
  at the new AppImage and its `.sig`, run the old one, and drive it with
  `WEBKIT_INSPECTOR_HTTP_SERVER` set. Locally `linuxdeploy` needs
  `APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=true`.

## Interface size (UI scaling)

Settings ▸ Interface size (75–200%, v0.228.4) calls the `set_ui_scale`
command (`src/lib.rs`), which sets the webview's page zoom
(`WebviewWindow::set_zoom`) — the same thing a browser's zoom does. The page
sees a new `devicePixelRatio`, so the canvas keeps rendering at the screen's
full resolution and pointer mapping needs no change. The webview starts at
100% on every launch; the frontend re-applies the stored size at startup
(`frontend/src/utils/ui-scale.ts`). Checked on WebKitGTK under Xvfb; WebView2
and WKWebView implement the same call.

To test a build under Xvfb, unset `WAYLAND_DISPLAY` and set
`GDK_BACKEND=x11` (otherwise GTK opens the window on the real Wayland screen),
point `XDG_DATA_HOME` / `XDG_CONFIG_HOME` / `XDG_CACHE_HOME` at a scratch
directory (otherwise it shares the installed app's drawings), and leave
`WEBKIT_DISABLE_COMPOSITING_MODE` unset (it stops fixed overlays painting).

## Where the desktop app keeps its data (Linux)

The `.deb`, `.rpm` and dev builds share `~/.local/share/com.happypaint.desktop`.
The **AppImage** uses `~/.local/share/com.happypaint.desktop/appimage-webview/`
instead (`appimage_data_dir` in `src-tauri/src/lib.rs`, keyed on the `APPIMAGE`
variable its runtime sets). The AppImage bundles the WebKitGTK of Ubuntu 22.04,
and WebKit cannot open IndexedDB files that a newer WebKit wrote: in v0.213.1 a
shared folder upgraded by the system's WebKitGTK 2.52 failed with "Unable to
establish IDB database file". So drawings in the AppImage and in the `.deb`
build are separate; Save and Open move a drawing between them.

## Desktop upgrades and the WebView cache

Browser/PWA builds use a service worker to cache the app shell and update it
while online. Desktop builds disable that worker because the NSIS/MSI/DMG
installer replaces the bundled frontend. The WebView profile survives an
in-place install, so startup also removes any service-worker registration and
CacheStorage left by older desktop builds, then reloads once from the installed
bundle. This cleanup does not clear IndexedDB or local storage, where documents
and settings are kept. Desktop updates are installed by running the new
installer over the existing installation; the What's New dialog does not offer
the browser service-worker update check in desktop mode.

### Follow-up (only if `base` ever changes to a non-root subpath)

If someone later changes `frontend/vite.config.ts` to a hard subpath such as
`base: '/happypaint/'` (for GitHub Pages), the webview would request assets at
`/happypaint/assets/...` and fail to find them. The clean fix — **without**
breaking the GitHub Pages deploy — is to make `base` conditional on an env var:

```ts
// frontend/vite.config.ts (illustrative)
base: mode === 'desktop' ? './' : '/happypaint/',
```

The Tauri build already selects `desktop` mode with:

```sh
bun run build:desktop
```

With the current `base: './'`, no base-path change is needed.

## Opens straight into the app, not the landing page

`frontend/dist/` is the whole website: `index.html` at its root is the marketing
landing page, and the painting app lives at `app/index.html`. The desktop window
has no use for the landing page, so `app.windows[0].url` is `"app/index.html"`.
That path is resolved against `frontendDist` in a release build
(`tauri://localhost/app/index.html`) and against `devUrl` in dev
(`http://localhost:1420/app/index.html`), so both modes open the gallery directly.

## Version follows the web app

`"version"` in `tauri.conf.json` is `"../../frontend/package.json"`, not a
literal. Tauri reads the version from that file, so the installers are named
after the app version (`HappyPaint_0.204.0_amd64.AppImage`) and never need a
separate bump.

## Prerequisites

- **Rust toolchain** (stable): https://rustup.rs — `rustc`, `cargo`.
- **Tauri CLI** — either:
  - Rust CLI: `cargo install tauri-cli --version "^2"` → use `cargo tauri …`
  - or the bun/npm CLI (no install): `bunx @tauri-apps/cli …`
- **bun** (the frontend package manager): https://bun.sh. Run
  `cd ../frontend && bun install` once so the dev/build hooks work.
- **Platform webview / build deps:**
  - **Linux:** WebKitGTK and friends. On Debian/Ubuntu:
    ```sh
    sudo apt install libwebkit2gtk-4.1-dev librsvg2-dev \
      build-essential curl wget file libxdo-dev libssl-dev \
      libayatana-appindicator3-dev
    ```
    (Tauri v2 needs `webkit2gtk-4.1`, not the older `-4.0`.)
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`).
  - **Windows:** WebView2 runtime (preinstalled on Win 11) + MSVC Build Tools.

  See https://v2.tauri.app/start/prerequisites/ for the authoritative list.

## Run in development

From `desktop/src-tauri/`:

```sh
cargo tauri dev
# or, without the Rust CLI:
bunx @tauri-apps/cli dev
```

This runs `beforeDevCommand` (starts Vite on :1420), waits for `devUrl`, then
launches the native window pointed at the live dev server — so hot reload of the
frontend works inside the desktop window.

> You do **not** need to start Vite yourself; Tauri starts and stops it. A web
> `bun run dev` on :5173 can keep running alongside — the desktop dev server
> uses its own port (:1420).

> **Running from a snap-confined terminal (e.g. the VS Code snap):** the snap
> injects `GTK_PATH` / `GDK_PIXBUF_MODULE_FILE` / `GSETTINGS_SCHEMA_DIR` pointing
> into the snap runtime and prepends its own dirs to `XDG_DATA_DIRS`. A GTK app
> started from there loads the snap's modules and schemas instead of the
> system's and aborts, with either `symbol lookup error: …/snap/core20/…/
> libpthread.so.0: undefined symbol __libc_pthread_init` or *"Settings schema
> 'org.gnome.settings-daemon.plugins.xsettings' does not contain a key named
> 'antialiasing'"*.
>
> **This is handled in the app:** `scrub_snap_env()` in `src/main.rs` removes
> those vars (only when they point into `/snap/`) and restores the pre-snap
> `XDG_*_DIRS` that VS Code saves in `*_VSCODE_SNAP_ORIG`, before GTK starts. So
> plain `cargo tauri dev` works from any terminal, and so does the built binary.
> `./dev.sh` does the same scrub at the shell level
> and still works, but is no longer needed.
>
> The built binary links only system libraries (`ldd` shows no `/snap` paths);
> this is purely a launch-environment issue, not a build problem.
>
> The desktop dev server is pinned to **:1420** with `--strictPort`, so if that
> port is somehow taken the before-command fails fast (rather than drifting to a
> port `devUrl` isn't watching). Free :1420 (`pkill -f 1420`) or change the port
> in both `beforeDevCommand` and `devUrl`.

## Build a release bundle

From `desktop/src-tauri/`:

```sh
cargo tauri build
# or:
bunx @tauri-apps/cli build
```

This runs `beforeBuildCommand` (builds the frontend to `frontend/dist`), bundles
those static assets, and produces native installers under
`src-tauri/target/release/bundle/` (`.deb`/`.AppImage` on Linux, `.dmg`/`.app`
on macOS, `.msi`/`.exe` on Windows).

### Distributable single file

Tauri does **not** emit one literal static executable (the web assets + webview
glue need a container), but each platform has a genuine single-file
distributable:

| Platform    | Single-file artifact          | Notes                                                        |
| ----------- | ----------------------------- | ----------------------------------------------------------- |
| **Linux**   | **AppImage** (`.AppImage`)    | True self-contained, double-clickable file. Also emits `.deb`/`.rpm`, which are packages, not single files. |
| **Windows** | NSIS installer (`.exe`)       | One installer file. `.msi` is also produced.                |
| **macOS**   | `.dmg`                        | Single distributable; the `.app` inside is a folder bundle. |

To build **only** the Linux single-file AppImage (skip `.deb`/`.rpm`):

```sh
cargo tauri build --bundles appimage
# → src-tauri/target/release/bundle/appimage/HappyPaint_<version>_amd64.AppImage
```

Notes:

- **No cross-compilation in practice** — build each OS's artifact on that OS (or
  in CI). You can't produce a Windows `.exe` or macOS `.dmg` from Linux.
- **glibc portability (Linux)** — an AppImage is not perfectly portable across
  very different glibc versions. Build on the **oldest** Linux you want to
  support for the widest compatibility.
- The **first** release build is slow (it compiles the whole Rust/Tauri
  dependency tree in release mode); later builds are incremental.

## Release builds in CI (Windows, macOS, Linux)

Tauri cannot cross-compile, so the installers for all three systems are built on
GitHub's runners, in the **public OSS mirror** (`algorisys-oss/happypaint`). The
workflow is `.github/workflows/desktop-release.yml`; it runs only in the mirror.

**Windows installer version.** An MSI version's middle number cannot pass 255,
so from 0.256.0 the Windows job first runs `desktop/msi-version.mjs`, which
writes `src-tauri/tauri.windows.conf.json` with a still-rising MSI version
(0.256.0 → 0.255.25600, 0.256.1 → 0.255.25601). The app, `latest.json` and the
other installers keep the real version. The script fails the build for a
patch over 99, for 1.0 and past 0.655.35; change the mapping before those.

From the work repo, after a normal ship (the mirror must already carry the
version):

```sh
./scripts/release.sh --dry-run   # checks only
./scripts/release.sh --watch     # start the builds and follow them
```

`release.sh` refuses when the mirror's `frontend/package.json` version differs
from the local one, when the workflow is not in the mirror yet, or when
`v<version>` is already published. The run builds four jobs at once:

| Job            | Runner          | Artifacts                         |
| -------------- | --------------- | --------------------------------- |
| `linux-x64`    | `ubuntu-22.04`  | `.AppImage`, `.deb`, `.rpm`       |
| `windows-x64`  | `windows-latest`| `.exe` (NSIS), `.msi`             |
| `macos-arm64`  | `macos-latest`  | `.dmg` (Apple Silicon)            |
| `macos-x64`    | `macos-latest`  | `.dmg` (Intel)                    |

All of them land in one **draft** release `v<version>`. Check the installers,
then publish the draft by hand; publishing creates the tag.

Notes:

- The builds are **not code-signed** yet. macOS Gatekeeper and Windows
  SmartScreen warn on first launch. Signing needs an Apple Developer ID with
  notarization and a Windows certificate, stored as repo secrets.
- Optional build config comes from the mirror's Actions settings:
  variables `VITE_LICENCE_API_URL`, `VITE_GOOGLE_CLIENT_ID`, secret
  `VITE_GOOGLE_CLIENT_SECRET`. Unset means the feature is off in the build.
- The mirror's `frontend/package.json` keeps the `build:desktop` script
  (`publish-oss.sh` patches the scripts block); `beforeBuildCommand` needs it.
- Dependencies install with `npm install` (no `bun.lock` in the mirror), the
  same as the web host, from `frontend/package-lock.json` — which
  `scripts/sync-package-lock.mjs` keeps at bun.lock's versions (v0.241.25).
- A macOS job that ends **cancelled** after ~15 minutes with no steps, and the
  annotation "The job was not acquired by Runner of type hosted even after
  multiple attempts", never started: GitHub had no free macOS runner (seen on
  v0.215.6 and v0.215.7). The other jobs are fine; `gh run rerun <id> -R
  algorisys-oss/happypaint --failed` builds the missing one and then the
  update manifest. Publish only once every job and the manifest succeeded.

## Icons

The desktop icon set under `src-tauri/icons/` is **generated from the frontend
logo (`frontend/public/favicon.svg`) and committed**, so the app builds out of
the box. To regenerate them after the logo changes (run from `desktop/src-tauri/`):

```sh
# rasterize the SVG logo to a 1024² PNG, then regenerate every icon:
inkscape ../../frontend/public/favicon.svg -w 1024 -h 1024 -o /tmp/app-icon.png
#   (or: rsvg-convert -w 1024 -h 1024 ../../frontend/public/favicon.svg -o /tmp/app-icon.png)
cargo tauri icon /tmp/app-icon.png        # or: bunx @tauri-apps/cli icon /tmp/app-icon.png
```

This v1 targets desktop only, so the generated Android/iOS icon folders were
removed; re-running `tauri icon` regenerates them if you ever add mobile targets.

## What was validated

- `tauri.conf.json` and `capabilities/default.json` are valid JSON; the Tauri
  CLI parses the config (`tauri info` reports the correct `frontendDist` and
  `devUrl`).
- `cargo fetch` succeeds — the dependency graph resolves and `Cargo.lock` is
  committed. The crates are cached locally.
- Icons are generated from the logo and committed.
- A full `cargo build` / `cargo tauri build` still requires the platform webview
  libs above. On a fresh Linux box **without** `webkit2gtk-4.1` the Rust build
  stops at a pkg-config error like *"The system library `webkit2gtk-4.1` …
  was not found"* — that is the missing-deps gap (run the `apt install` above),
  not a project-config problem.

## Content Security Policy

`src-tauri/tauri.conf.json` sets a CSP for the webview (review F22, v0.208.2;
it was `null`). Each source is there for a feature:

| Directive | Allows | Why |
| --- | --- | --- |
| `script-src 'self'` | the bundled scripts only | no inline scripts, no `eval`, no WebAssembly in the app |
| `worker-src 'self' blob:` | the PNG encoder worker | PSD import / export encode tiles off the main thread |
| `style-src 'self' 'unsafe-inline' https:` | inline style attributes; stylesheet links | Solid templates carry static `style="…"`; custom Google Fonts are added as `<link>` to the URL the artist pastes |
| `img-src` / `font-src 'self' data: blob: https:` | decoded tiles, thumbnails, fonts | blobs and data URLs throughout; fonts and images loaded from a URL |
| `connect-src 'self' ipc: http://ipc.localhost https: data: blob:` | Tauri IPC; fetches | the native Save/Open commands; Insert image from URL, font and pattern URLs, Google Drive; `fetch(dataURL)` in replay |
| `media-src 'self' data: blob:` | recorded video | timelapse export |
| `object-src`, `frame-src 'none'`; `base-uri`, `form-action 'self'` | nothing else | containment |

`https:` on connect/img/font/style is deliberate: the URL features accept any
https address. Narrow it if those features go. `docs/testing/csp-2026-11-12/
test-csp.mjs` serves the production build with this exact policy as a header
and drives the main workflows, failing on any violation — it runs in Chromium,
so check a release build in the native webview (WebKitGTK / WKWebView /
WebView2) on each platform too.

### Two drafts for one version

Occasionally two build jobs create the draft release at the same moment and
GitHub keeps both: the installers split between two drafts named `v<version>`,
and `updater-manifest` fails with "Missing signatures". Move the smaller
draft's assets into the other (download each asset through the API, check its
size, upload it to the other draft), confirm all 16 build files are on one
draft, delete the emptied draft, and re-run the failed job. Seen with
v0.215.15.
