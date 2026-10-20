/* @refresh reload */
import { render } from 'solid-js/web';
// Hash routing so the app works from any static host path (GitHub Pages).
import { HashRouter, Route } from '@solidjs/router';
import { lazy } from 'solid-js';
import App from './app';
import { initCloudStorage } from './storage/cloud';
import { flashNotice } from './state/ui-store';
import { installTooltips } from './components/tooltip/tooltip-layer';
import { installPenScroll } from './input/pen-scroll';
// Bundled OFL cursive font so the built-in "Cursive" text style renders the same
// everywhere (the old stack named proprietary system fonts absent on Linux/iPad,
// falling back to a non-cursive generic). 400 + 700 so bold has a real weight.
import '@fontsource/dancing-script/400.css';
import '@fontsource/dancing-script/700.css';
import './styles/global.css';

// Register cloud storage providers + restore the last-used session (once).
initCloudStorage();
installTooltips();
installPenScroll();

// Surface otherwise-invisible async failures (rejected promises, errors thrown
// from timers/handlers) as a toast — the render <ErrorBoundary> only catches
// synchronous render errors. Debounced + filtered so benign/noisy events don't
// spam; the real error still goes to the console for debugging.
let lastAsyncNotice = 0;
function surfaceAsyncError(reason: unknown): void {
  const name = typeof reason === 'object' && reason ? (reason as { name?: string }).name : undefined;
  const msg = reason instanceof Error ? reason.message : String(reason ?? '');
  if (name === 'AbortError') return; // navigated-away fetch, cancelled work
  if (/ResizeObserver loop/i.test(msg)) return; // benign browser warning
  const now = Date.now();
  if (now - lastAsyncNotice < 6000) return; // at most one toast per ~6s
  lastAsyncNotice = now;
  console.error('[unhandled]', reason);
  flashNotice('Something went wrong — your latest changes are autosaved', 4000);
}
window.addEventListener('unhandledrejection', (e) => surfaceAsyncError(e.reason));
window.addEventListener('error', (e) => {
  // Bubble-phase window 'error' carries real JS runtime errors (resource-load
  // errors only reach window in the capture phase, which we don't listen on).
  if (e.error) surfaceAsyncError(e.error);
});

/**
 * Route chunks that survive a deploy under an open tab. Every route is a lazy
 * chunk with a hashed filename; production redeploys itself (Hostinger builds
 * on every mirror push) and the old hashes stop existing. A tab left open
 * across that then fails to import the route it navigates to — and a rejected
 * lazy inside a router transition is *silent*: the URL changes, the previous
 * route stays on screen, and every later attempt reuses the same rejected
 * promise. That reads as a frozen tab, which is exactly what an artist
 * reported (2026-09-03): clicking Create did nothing, yet after a manual
 * reload the drawings had all been created.
 *
 * A reload is the only real recovery — a fresh index.html is what names the
 * new chunks — so do it for them, once per tab (the guard is what keeps a
 * genuinely broken build from reload-looping).
 */
const CHUNK_RELOAD_KEY = 'happypaint-chunk-reload';

function routeChunk<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((err) => {
      let reloaded = false;
      try {
        reloaded = sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1';
        sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
      } catch {
        /* storage unavailable — fall through and reload anyway */
      }
      console.error('[route] chunk failed to load', err);
      if (!reloaded) window.location.reload();
      throw err; // ErrorBoundary shows the recoverable screen if we don't reload
    });
}

const Gallery = lazy(routeChunk(() => import('./routes/gallery')));
const Editor = lazy(routeChunk(() => import('./routes/editor')));
const Docs = lazy(routeChunk(() => import('./routes/docs')));
const Privacy = lazy(routeChunk(() => import('./routes/privacy')));
const Terms = lazy(routeChunk(() => import('./routes/terms')));

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element #root not found in index.html');
}

render(
  () => (
    <HashRouter root={App}>
      <Route path="/" component={Gallery} />
      {/* The gallery IS the home route, but `#/gallery` is what everyone types
          (and what the landing page linked to) — it used to render a blank
          page. Aliased rather than redirected so the URL keeps working. */}
      <Route path="/gallery" component={Gallery} />
      <Route path="/editor/:id?" component={Editor} />
      <Route path="/docs" component={Docs} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/terms" component={Terms} />
      {/* Anything unmatched lands on the gallery. A mistyped or stale hash used
          to render nothing at all, which reads as "the app is broken". */}
      <Route path="*" component={Gallery} />
    </HashRouter>
  ),
  root,
);

// Fade out the boot splash (index.html) now that the app has mounted. Kept
// defensive: the CSS transitionend removes it, with a timeout fallback in case
// the event never fires (reduced-motion, backgrounded tab).
const splash = document.getElementById('splash');
if (splash) {
  requestAnimationFrame(() => {
    splash.classList.add('splash--done');
    splash.addEventListener('transitionend', () => splash.remove(), { once: true });
    setTimeout(() => splash.remove(), 900);
  });
}
