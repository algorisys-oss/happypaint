import { createSignal } from 'solid-js';

/**
 * Online / offline, as the browser (or the desktop webview) reports it:
 * `navigator.onLine` plus its `online` / `offline` events. "Offline" is
 * reliable (no network at all); "online" only means a network is up, not that
 * a given server answers, so callers that need a server still handle failure.
 *
 * One module-level signal, listeners attached once on first import in a
 * browser; outside one (tests) it reads as online.
 */
const initial = typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
const [online, setOnline] = createSignal(initial);

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('online', () => setOnline(true));
  window.addEventListener('offline', () => setOnline(false));
}

/** Reactive: is the device online? */
export const isOnline = online;
