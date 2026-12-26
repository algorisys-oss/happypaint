import type { ParentComponent } from 'solid-js';
import { createEffect, ErrorBoundary, onCleanup, Show, Suspense } from 'solid-js';
import { useBeforeLeave, useIsRouting, useLocation } from '@solidjs/router';
import { clearNavigationNote, moveToNavigationTarget, navigationTarget, noteNavigation } from './utils/route-chunk';
import { flashNotice } from './state/ui-store';
import { noteRouteProgress, noteRouteStep, routeStalled, routeStepReport } from './utils/route-progress';
import PwaUpdate from './components/pwa-update/pwa-update';
import Notice from './components/notice/notice';
import WhatsNewDialog from './components/whats-new-dialog/whats-new-dialog';
import AboutDialog from './components/about-dialog/about-dialog';
import LicenceDialog from './components/licence-dialog/licence-dialog';
import LockedPrompt from './components/licence-dialog/locked-prompt';
import { StorageWarning } from './components/storage-warning/storage-warning';
import DesktopUpdate from './components/desktop-update/desktop-update';
import { initLicence } from './state/licence-store';
import { settingsState } from './state/settings-store';
import { applyUiScale } from './utils/ui-scale';
import AskDialog from './components/ask-dialog/ask-dialog';
import SavedPictureDialog from './components/saved-picture-dialog/saved-picture-dialog';
import { ErrorFallback } from './components/error-boundary/error-fallback';
import { CUSTOM_TITLE_BAR, DesktopTitleBar } from './components/window-controls/window-controls';

/**
 * Route-load screen — shown by the <Suspense> boundary while a lazy route
 * chunk (editor, docs, …) downloads/parses, or a route's initial resource
 * resolves. Without this boundary a lazy component renders *nothing*, so
 * navigating gallery → editor flashed an entirely blank page until the editor
 * bundle arrived. Mirrors the index.html boot splash (same mascot + dots) so
 * boot and route loads read as one continuous experience.
 */
const RouteLoading: ParentComponent = () => (
  <div class="route-loading" role="status" aria-label="Loading">
    <img class="route-loading__dragon" src="/dragon-mascot.svg" alt="" aria-hidden="true" />
    <div class="route-loading__dots" aria-hidden="true">
      <i></i>
      <i></i>
      <i></i>
    </div>
  </div>
);

/**
 * Stuck-navigation watchdog. A route transition normally settles in well under
 * a second; if one is still pending this long, it is never going to settle —
 * the route's chunk or its initial resource has hung, and Solid's transition
 * keeps the OLD route on screen while the URL already points at the new one.
 * The tab looks alive and is completely unusable (artist report, 2026-09-03:
 * "clicking the controls did nothing" on a new page; after a manual reload the
 * page had in fact been created). Generous, because a big document on a slow
 * tablet legitimately takes a few seconds to decode, and it only counts silence:
 * a load that keeps reporting progress (utils/route-progress) is left to finish.
 * A 50-layer 2048² drawing takes ~20 s to open, and a reload at 12 s made it 43.
 */
const STUCK_ROUTE_MS = 12_000;
const STUCK_CHECK_MS = 1_000;
const STUCK_RELOAD_KEY = 'happypaint-route-reload';

function recoverStuckRoute(): void {
  // The step it stalled in, and where it was going: a bare "still pending"
  // could not be traced (2026-12-25).
  console.error('[route] navigation still pending after', STUCK_ROUTE_MS, 'ms; last step:', routeStepReport(), '; going to', navigationTarget() ?? location.hash);
  let reloaded = false;
  try {
    reloaded = sessionStorage.getItem(STUCK_RELOAD_KEY) === '1';
    sessionStorage.setItem(STUCK_RELOAD_KEY, '1');
  } catch {
    /* storage unavailable */
  }
  // Reload once per tab, at the destination (moved there below), so the
  // reload lands where the artist was going (what they had to do by hand).
  // A second time we only say so — a reload loop would be worse than a stall.
  if (reloaded) {
    flashNotice('Still opening — reload the tab to continue', 8000);
    return;
  }
  flashNotice('Still opening — reloading…', 3000);
  // The router writes the new address only once the route's chunk has
  // loaded, so here the address bar still shows the page being LEFT: go to
  // the destination first, as a failed chunk does (route-chunk.ts). Through
  // v0.252.2 a slow editor load reloaded to the gallery (2026-12-18).
  setTimeout(() => {
    moveToNavigationTarget();
    window.location.reload();
  }, 500);
}

/**
 * App shell — the layout passed as `root` to <Router>. It wraps whatever route
 * is currently matched (`props.children`). The <ErrorBoundary> catches a throw
 * from any route's render and shows a recoverable screen instead of a blank
 * white page (PwaUpdate stays outside it so update prompts survive a crash).
 */
const App: ParentComponent = (props) => {
  // Load the stored licence and start its background re-check (no-op offline).
  initLicence();
  // Interface size (desktop app): the webview starts at 100% each launch.
  if (settingsState.uiScale !== 1) void applyUiScale(settingsState.uiScale);
  const isRouting = useIsRouting();
  const location = useLocation();
  // Where an in-app navigation is heading, so a route chunk that fails to load
  // reloads THERE (the router writes the address only after the chunk loads):
  // `utils/route-chunk.ts`. Every leave listener runs, even when another one
  // (the editor's save-first) holds the navigation back. A number is a
  // history step (Back): the address bar already shows it. The note is
  // dropped once a navigation lands, so it is only ever the one in progress.
  useBeforeLeave((e) => {
    if (typeof e.to === 'string') noteNavigation(e.to, !!e.options?.replace);
    else clearNavigationNote();
  });
  createEffect(() => {
    void location.pathname;
    clearNavigationNote();
  });
  createEffect(() => {
    if (!isRouting()) {
      try {
        sessionStorage.removeItem(STUCK_RELOAD_KEY); // a route landed: re-arm
      } catch {
        /* storage unavailable */
      }
      return;
    }
    // The silence window starts now, not at the last report from some earlier
    // load (or page load): otherwise a slow first step, like reading a big
    // drawing out of IndexedDB, counts time from before the click.
    noteRouteStep('navigation started');
    // Looked at every second, so it acts after 12 s of silence: looking every
    // 12 s let a step reported just after the start push it to 24 s (measured
    // 2026-12-26 with a hung tab lock).
    let timer: ReturnType<typeof setTimeout>;
    let due = Date.now() + STUCK_CHECK_MS;
    const check = () => {
      if (!isRouting()) return;
      // A timer that fires well past its due time means the main thread was
      // busy (building a big drawing's textures blocks it for seconds): that is
      // work, not the idle wait of a hung chunk or request this guards against.
      if (Date.now() - due > 1000) noteRouteProgress(); // keeps the step's name
      if (routeStalled(STUCK_ROUTE_MS)) {
        recoverStuckRoute();
        return;
      }
      due = Date.now() + STUCK_CHECK_MS; // still moving: look again soon
      timer = setTimeout(check, STUCK_CHECK_MS);
    };
    timer = setTimeout(check, STUCK_CHECK_MS);
    onCleanup(() => clearTimeout(timer));
  });
  return (
    <div class="app-shell" classList={{ 'app-shell--titlebar': CUSTOM_TITLE_BAR }}>
      {/* Desktop (Linux/Windows) has no system title bar: the editor's first
          row is the title bar, and every other page gets this strip. */}
      <Show when={CUSTOM_TITLE_BAR && !location.pathname.startsWith('/editor')}>
        <DesktopTitleBar />
      </Show>
      <div class="app-shell__page">
        <ErrorBoundary fallback={(err, reset) => <ErrorFallback err={err} reset={reset} />}>
          <Suspense fallback={<RouteLoading />}>{props.children}</Suspense>
        </ErrorBoundary>
      </div>
      {/* App-wide toast: mounted once here so flashNotice() shows on every route
          (gallery, editor, …), including global async-error surfacing. */}
      <Notice />
      {/* What's-New popup: mounted once here so tapping the version opens it on
          any route (gallery footer or editor status bar). Self-gated (renders
          nothing until opened). */}
      <WhatsNewDialog />
      {/* About dialog: mounted once here for the same reason — the gallery
          footer and the editor's View menu both open it. Self-gated. */}
      <AboutDialog />
      {/* Licence activation + status, with the online/offline indicator.
          Self-gated, same reason as About. */}
      <LicenceDialog />
      {/* A licensed feature used without a licence (state/features.ts). */}
      <LockedPrompt />
      {/* Drawings database fell back to memory (storage/idb-open.ts): say so
          on every route. Self-gated. */}
      <StorageWarning />
      {/* Desktop app only: offers a newer version from the release feed. */}
      <DesktopUpdate />
      {/* In-app confirm/prompt (askConfirm / askText) — replaces the native
          boxes, which the browser can silently block. Self-gated. */}
      <AskDialog />
      {/* The saved picture of a drawing that can't be opened (R4). Self-gated. */}
      <SavedPictureDialog />
      <PwaUpdate />
    </div>
  );
};

export default App;
