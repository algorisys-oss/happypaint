import type { Component } from 'solid-js';
import { useRegisterSW } from 'virtual:pwa-register/solid';
import { leaveDocument, stayOnDocument } from '../../state/document-store';
import { flashNotice } from '../../state/ui-store';
import { reloadWhenSafe } from './update-reload';

/** Re-check for a new service worker this often (ms) for long-lived sessions. */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly
/** Don't fire more than one update() check within this window (debounce focus
 *  events, which can fire in bursts). */
const MIN_CHECK_GAP_MS = 30 * 1000;

/** The live SW registration, captured on registration so other UI (e.g. the
 *  status-bar version label) can trigger a manual update check. */
let swRegistration: ServiceWorkerRegistration | undefined;
let lastCheck = 0;

/** Pointers pressed right now — the update reload waits for them to lift. */
const pressed = new Set<number>();
let updateReloadStarted = false;

/** A new build took over: reload into it once the drawing is saved (F12). */
function reloadForUpdate(): void {
  if (updateReloadStarted) return;
  updateReloadStarted = true;
  void reloadWhenSafe({
    pointerDown: () => pressed.size > 0,
    leave: leaveDocument,
    stay: stayOnDocument,
    reload: () => window.location.reload(),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    saveFailed: () =>
      flashNotice('Update waiting: this drawing can’t be saved yet. Use File ▸ Save to keep a copy.', 8000),
  });
}

/** Ask the service worker to re-fetch and compare itself. A no-op (and harmless)
 *  when offline or already current; debounced so rapid focus events don't spam
 *  the network. */
function runUpdateCheck(force = false): void {
  if (!swRegistration) return;
  const now = Date.now();
  if (!force && now - lastCheck < MIN_CHECK_GAP_MS) return;
  lastCheck = now;
  void swRegistration.update();
}

/**
 * Manual "check for updates" — wired to a tap on the version label. Forces a SW
 * update check (bypassing the debounce). In autoUpdate mode a newly-found build
 * activates immediately (skipWaiting + clientsClaim) and `useRegisterSW` reloads
 * the page into it, so the caller doesn't reload itself.
 *
 * Returns what happened so the UI can give feedback:
 *  - `'updating'`  — a new build is installing; an auto-reload is imminent.
 *  - `'current'`   — already on the latest build.
 *  - `'unavailable'` — no service worker (dev server, or registration failed).
 */
export async function checkForAppUpdate(): Promise<'updating' | 'current' | 'unavailable'> {
  if (!swRegistration) return 'unavailable';
  try {
    await swRegistration.update();
  } catch {
    return 'unavailable';
  }
  // A new worker downloading/installing means autoUpdate will reload us shortly.
  return swRegistration.installing || swRegistration.waiting ? 'updating' : 'current';
}

/**
 * PwaUpdate — owns service-worker registration and keeps the app current.
 *
 * The SW is registered in `autoUpdate` mode (see vite.config): a new build
 * installs in the background, takes over immediately (skipWaiting + clientsClaim),
 * and `useRegisterSW` reloads the page into it. We auto-update rather than prompt
 * because a stale SW could otherwise keep hijacking the OAuth popup until the user
 * happened to accept an update toast. The reload waits for the pen to lift and
 * for the open drawing to save (`update-reload.ts`, review F12) — autosave alone
 * left the last couple of seconds of work to chance.
 *
 * Registration lives here (not the injected script — `injectRegister: null`) so we
 * own the lifecycle callbacks. Detecting a new build is the lazy part on iOS:
 *  - the hourly timer is *suspended* while a standalone PWA is backgrounded, so a
 *    long-open tab can't rely on it;
 *  - so we also re-check on `visibilitychange`→visible (returning to the app — the
 *    common case) and on `online`. These fire exactly when an update would matter.
 * A manual check is exposed via `checkForAppUpdate()` (status-bar version tap).
 *
 * Renders nothing — there's no toast in autoUpdate mode.
 */
const PwaUpdate: Component = () => {
  if (import.meta.env.MODE === 'desktop') return null;

  useRegisterSW({
    onNeedReload: reloadForUpdate,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      swRegistration = registration;

      // Fallback poll for sessions that stay foregrounded for hours.
      setInterval(() => runUpdateCheck(), UPDATE_CHECK_INTERVAL_MS);

      // The reliable iOS triggers: re-check whenever the app comes back to the
      // foreground or the network returns. Debounced inside runUpdateCheck().
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') runUpdateCheck();
      });
      window.addEventListener('focus', () => runUpdateCheck());
      window.addEventListener('online', () => runUpdateCheck(true));
      window.addEventListener('pointerdown', (e) => pressed.add(e.pointerId), { capture: true, passive: true });
      const lift = (e: PointerEvent) => pressed.delete(e.pointerId);
      window.addEventListener('pointerup', lift, { capture: true, passive: true });
      window.addEventListener('pointercancel', lift, { capture: true, passive: true });
      window.addEventListener('blur', () => pressed.clear());
    },
  });

  return null;
};

export default PwaUpdate;
