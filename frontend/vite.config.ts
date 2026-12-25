import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json';

// Node's `process` without pulling in @types/node (see `input` below): the
// config only reads one env flag, HP_BROWSER_SUITE.
declare const process: { env: Record<string, string | undefined> };

export default defineConfig(({ mode }) => ({
  plugins: [
    solid(),
    // PWA: installable + offline app shell. User documents already persist in
    // IndexedDB; the service worker precaches the built shell so the app loads
    // offline. `autoUpdate` mode (with skipWaiting + clientsClaim) installs a new
    // build in the background and takes over immediately, then the <PwaUpdate>
    // component reloads into it. We switched off `prompt` mode because critical
    // SW fixes (e.g. the oauth-callback navigation denylist below) otherwise sat
    // dormant until each user happened to accept the update toast — a stale SW
    // kept hijacking the OAuth popup for them. Documents autosave to IndexedDB, so
    // the occasional mid-session reload is safe. Registration is owned by the
    // <PwaUpdate> component (via virtual:pwa-register/solid), so we disable
    // auto-inject.
    VitePWA({
      disable: mode === 'desktop',
      registerType: 'autoUpdate',
      injectRegister: null,
      // The service worker lives NEXT TO THE APP, at /app/sw.js, and is
      // therefore scoped to /app/ (a worker can only control its own directory
      // and below). Two reasons, one forced and one chosen:
      //   - Forced: registration is relative (`base: './'`), so the shell at
      //     /app/ asks for ./sw.js. With the worker at the site root that is a
      //     404 and the PWA silently stops existing — no offline, no install.
      //   - Chosen: a worker scoped to /app/ *cannot* answer a navigation to
      //     `/`, so the landing page is always served fresh from the host and
      //     can never be replaced by a cached app shell (or vice versa).
      // `base`/`scope` are absolute here even though Vite's own `base` stays
      // './'. VitePWA builds the registration URL as base + filename, and a
      // RELATIVE one is resolved against the page — from /app/ that gives
      // /app/app/sw.js. Absolute is the only form that is correct from a page
      // one directory deep. Cost: a subpath deploy (a GitHub Pages *project*
      // site at /<repo>/) would look for /app/sw.js at the domain root and fail
      // to register — the app itself still runs, it just loses offline and
      // install there. Production is a root deploy, and `bun run deploy` is
      // disabled anyway (CLAUDE.md), so this is the right trade.
      base: '/',
      filename: 'app/sw.js',
      scope: '/app/',
      workbox: {
        // The precache manifest must use ABSOLUTE urls. The worker is emitted at
        // /app/sw.js, and Workbox resolves a relative precache url against the
        // worker's own directory — so `assets/app-x.js` became /app/assets/
        // app-x.js and `app/index.html` became /app/app/index.html. Every entry
        // 404'd, precaching threw `bad-precaching-response`, install failed, and
        // the PWA silently did not exist from v0.165.0 (when the app moved to
        // /app/) until v0.170.4. Cost of the '/' prefix: a subpath deploy would
        // need its own base — production is a root deploy and `bun run deploy`
        // is disabled (CLAUDE.md), so this is the right trade.
        modifyURLPrefix: { '': '/' },
        // Precache the APP, not the site. A worker scoped to /app/ has no
        // business holding the landing page, the legal pages, the OAuth
        // callback, or the 153KB prerendered manual + its screenshots — those
        // are separate documents it must never answer for, and they added ~1.4MB
        // of dead weight. woff alongside woff2: @fontsource emits both, and a
        // fallback that isn't precached is a fallback that 404s offline on
        // older browsers.
        globPatterns: [
          'app/**/*.html',
          'assets/**/*.{js,css,woff,woff2}',
          'favicon.svg',
          'apple-touch-icon.png',
          'icon-*.png',
          'icon-*.svg',
          'manifest.webmanifest',
        ],
        // Google Fonts added via the Text panel (a fonts.googleapis.com
        // stylesheet URL) are network-loaded; cache them at runtime so a font
        // used once keeps rendering offline. Stylesheet: stale-while-revalidate
        // (Google rotates the CSS to serve newer formats). Font binaries:
        // cache-first (immutable, hashed URLs) with a long expiry.
        runtimeCaching: [
          // Drawing-sound recordings (hashed, immutable): fetched the first
          // time sounds are used, then kept, so they work offline. Not
          // precached: the feature is off by default.
          {
            urlPattern: /\/assets\/[^/]+\.mp3$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'drawing-sounds',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-stylesheets' },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
        // The WebGL bundle is sizeable — don't skip precaching it.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // Take control on first activation and claim open clients, so a freshly
        // installed SW (with up-to-date caches + the denylist below) governs
        // fetches without waiting for every tab to close first.
        skipWaiting: true,
        clientsClaim: true,
        // Workbox's default navigation fallback serves the cached index.html for
        // EVERY navigation request. That breaks the Google Drive OAuth popup: its
        // navigation to /oauth-callback.html was being answered with the SPA shell
        // (the app gallery loaded in the popup, the callback script never ran, so
        // the auth code was never posted back and the dialog hung on "Connecting…").
        // Exclude the callback page so the real static file is served instead.
        // Same reason for the static legal pages (privacy.html / terms.html):
        // they're the crawler-accessible, hash-free Privacy/Terms URLs registered
        // on the Google OAuth consent screen, so navigations to them must hit the
        // real file, not the SPA shell. robots.txt / sitemap.xml likewise: a
        // browser (or an SEO checker) opening one of them must see the file, not
        // the app. Crawlers don't run the SW, so this is belt-and-braces.
        navigateFallbackDenylist: [
          /oauth-callback\.html$/,
          /privacy\.html$/,
          /terms\.html$/,
          /robots\.txt$/,
          /sitemap\.xml$/,
        ],
        // The app lives at /app/ and the LANDING PAGE is the root index.html
        // (docs/landing-page-spec.md). Without these two lines Workbox would
        // answer every navigation with the precached root document — i.e. serve
        // the marketing page to someone opening /app/#/editor/abc offline.
        // Fall back to the app shell, and only for navigations inside /app/;
        // everything else (/, the legal pages, robots, sitemap) hits the real
        // file. The allowlist pattern is deliberately un-anchored so it still
        // matches when the site is served from a subpath (GitHub Pages project
        // site), where the path is /<repo>/app/….
        // Absolute, to match the precache urls that `modifyURLPrefix` now writes.
        navigateFallback: '/app/index.html',
        navigateFallbackAllowlist: [/\/app\//],
      },
      // The webmanifest is a STATIC file (public/manifest.webmanifest), not
      // generated. vite-plugin-pwa injects its own webmanifest — and its icons —
      // into the precache with RELATIVE urls that `modifyURLPrefix` does not
      // reach, and a worker at /app/sw.js resolves those against /app/, so each
      // one 404'd and took the whole precache down with it. Owning the file
      // means every precache entry comes from the globs, absolute.
      // `start_url`/`scope` are '/app/': the root document is the landing page,
      // so an installed PWA must open the app, not the marketing page. Absolute
      // rather than relative — a subpath deploy would need its own values, and
      // production is a root deploy (CLAUDE.md).
      manifest: false,
      devOptions: { enabled: false },
    }),
  ],
  // App version (from package.json) baked in at build time — shown in the status bar.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // Relative asset paths so the build works from any host path (GitHub Pages).
  base: './',
  // Two HTML entries (docs/landing-page-spec.md): the marketing page at `/` and
  // the app shell at `/app/`. Same origin — that is the whole point, since
  // IndexedDB documents, the service worker and the Google OAuth redirect URIs
  // are all origin-scoped and a subdomain would strand every one of them.
  // fontkit is imported only when Create Outlines runs (a lazy chunk). Listed
  // here so the dev server pre-bundles it at start instead of discovering it
  // on first use and reloading the page mid-session.
  optimizeDeps: { include: ['fontkit'] },
  build: {
    rollupOptions: {
      // Paths are relative to Vite's `root` (this directory) — which avoids
      // pulling @types/node in just to call resolve(__dirname, …).
      input: {
        landing: 'index.html',
        app: 'app/index.html',
      },
    },
  },
  server: {
    port: 5173,
    // The browser suite (`scripts/run-browser-tests.mjs`) sets this. Its pages
    // must never reload under a test: when the network changes (an interface
    // comes or goes, e.g. a crash-looping Docker container), Vite's client
    // loses its websocket and reloads the page on reconnect, and the test is
    // left waiting on a page that went back to the gallery. Tests import
    // modules directly and never use hot updates, so they lose nothing.
    // `hmr: false` alone is not enough in Vite 6: the client still opens the
    // websocket and still reloads on reconnect. `ws: false` removes it; the
    // client then logs one "failed to connect" console error and stops
    // (checked 2026-12-08: one page load in 15 s, no page error).
    // It also transforms the editor's module graph at startup. Cold, the
    // editor route took 14–17 s to arrive (paint-canvas.tsx alone is over
    // 500 KB through Babel), past the app's 12 s stuck-route watchdog, which
    // then reloaded the page back to the gallery: the suite's warm-up failed
    // every time at load 5–8 (2026-12-18, logs/browser-suite/*/warm-up.*).
    ...(process.env.HP_BROWSER_SUITE
      ? { hmr: false, ws: false, warmup: { clientFiles: ['./src/routes/editor.tsx', './src/routes/gallery.tsx'] } }
      : {}),
  },
}));
