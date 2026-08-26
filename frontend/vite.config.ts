import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json';

export default defineConfig({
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
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      workbox: {
        // woff alongside woff2: @fontsource emits both, and a fallback that
        // isn't precached is a fallback that 404s offline on older browsers.
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2}'],
        // Google Fonts added via the Text panel (a fonts.googleapis.com
        // stylesheet URL) are network-loaded; cache them at runtime so a font
        // used once keeps rendering offline. Stylesheet: stale-while-revalidate
        // (Google rotates the CSS to serve newer formats). Font binaries:
        // cache-first (immutable, hashed URLs) with a long expiry.
        runtimeCaching: [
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
        navigateFallback: 'app/index.html',
        navigateFallbackAllowlist: [/\/app\//],
      },
      // Hash router + relative base (GitHub Pages friendly).
      // `start_url`/`scope` are 'app/' — RELATIVE, and resolved against the
      // manifest's own URL (Vite emits manifest.webmanifest at the build root).
      // So they land on /app/ at a root deploy and /<repo>/app/ from a subpath,
      // keeping the "works from any host path" property. They must NOT stay '.'
      // now that the root document is the landing page: an installed PWA would
      // open the marketing page instead of the app.
      manifest: {
        name: 'HappyPaint',
        short_name: 'HappyPaint',
        description: 'A browser-based raster painting app for artists.',
        start_url: 'app/',
        scope: 'app/',
        display: 'standalone',
        background_color: '#1a1a1a',
        theme_color: '#1a1a1a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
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
  },
});
