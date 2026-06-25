import type { Component } from 'solid-js';
import { useRegisterSW } from 'virtual:pwa-register/solid';

/** Re-check for a new service worker this often (ms) for long-lived sessions. */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly

/**
 * PwaUpdate — owns service-worker registration and keeps the app current.
 *
 * The SW is registered in `autoUpdate` mode (see vite.config): a new build
 * installs in the background, takes over immediately (skipWaiting + clientsClaim),
 * and `useRegisterSW` reloads the page into it. We auto-update rather than prompt
 * because a stale SW could otherwise keep hijacking the OAuth popup until the user
 * happened to accept an update toast. Documents autosave to IndexedDB, so the
 * occasional reload is safe.
 *
 * Registration lives here (not the injected script — `injectRegister: null`) so we
 * own the lifecycle callbacks: on first registration we poll periodically so a
 * long-open tab still picks up a deploy without a manual refresh.
 *
 * Renders nothing — there's no toast in autoUpdate mode.
 */
const PwaUpdate: Component = () => {
  useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      setInterval(() => {
        // `update()` is a no-op when offline / already current.
        void registration.update();
      }, UPDATE_CHECK_INTERVAL_MS);
    },
  });

  return null;
};

export default PwaUpdate;
