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
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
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
        // real file, not the SPA shell.
        navigateFallbackDenylist: [/oauth-callback\.html$/, /privacy\.html$/, /terms\.html$/],
      },
      // Hash router + relative base (GitHub Pages friendly).
      manifest: {
        name: 'HappyPaint',
        short_name: 'HappyPaint',
        description: 'A browser-based raster painting app for artists.',
        start_url: '.',
        scope: '.',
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
  server: {
    port: 5173,
  },
});
