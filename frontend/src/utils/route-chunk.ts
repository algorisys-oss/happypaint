/**
 * Route chunks that fail to load (moved out of `index.tsx`, v0.241.21).
 *
 * Every route is a lazy chunk. A load can fail for two everyday reasons:
 * production redeployed under an open tab (Hostinger builds on every mirror
 * push, and the old hashed filenames stop existing), or the network changed
 * mid-load (Chromium aborts every request in flight with
 * `ERR_NETWORK_CHANGED` when an interface comes or goes — Wi-Fi roaming, a
 * VPN, a Docker container restarting). A rejected lazy inside a router
 * transition is *silent*: the URL changes, the old route stays, and every
 * later attempt reuses the same rejected promise — a frozen tab (artist
 * report, 2026-09-03).
 *
 * A reload is the only real recovery, so do it — once, guarded by a session
 * flag so a genuinely broken build cannot reload-loop. The flag is cleared
 * when a chunk LOADS. Through v0.241.20 it was never cleared, so after one
 * blip a tab could not recover from a second one. Clearing on a successful
 * load (not on "a route landed") keeps the loop guard: a reload that lands on
 * the same broken chunk fails before anything loads, finds the flag still
 * set, and shows the error screen instead.
 *
 * The reload lands where the user was GOING (2026-12-13). `navigate()` writes
 * the new address only after the route's chunk has loaded (@solidjs/router
 * `navigateEnd`), so a failed chunk used to reload the page being LEFT — the
 * gallery, with the new drawing in it. `noteNavigation` (fed by a leave
 * listener in `app.tsx`) records the target, and the tab moves there before
 * reloading unless the address bar already shows it (a typed address). The
 * note is cleared when a navigation lands and on Back/Forward, so it is only
 * ever the navigation in progress. A navigation the editor holds back to save
 * first is retried with `force`, which skips leave listeners: the note from
 * its first pass still applies.
 */
import { noteRouteStep } from './route-progress';

export const CHUNK_RELOAD_KEY = 'happypaint-chunk-reload';

type FlagStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface ChunkEnv {
  storage: FlagStore;
  reload: () => void;
  log: (...args: unknown[]) => void;
  /** The address bar's hash (`#/editor/x`). */
  hash?: () => string;
  /** Put `hash` in the address bar without a navigation. */
  goTo?: (hash: string, replace: boolean) => void;
}

const browserEnv = (): ChunkEnv => ({
  storage: sessionStorage,
  reload: () => window.location.reload(),
  log: (...args) => console.error(...args),
  hash: () => window.location.hash,
  goTo: (hash, replace) => {
    if (replace) history.replaceState(history.state, '', hash);
    else history.pushState(null, '', hash);
  },
});

/** The navigation in progress. */
let heading: { to: string; replace: boolean } | null = null;

/** Record an in-app navigation's target (router path, e.g. `/editor/x`). */
export function noteNavigation(to: string, replace = false): void {
  heading = { to, replace };
}

/** Where the navigation in progress is going, if noted (for the stuck-route log). */
export function navigationTarget(): string | null {
  return heading?.to ?? null;
}

export function clearNavigationNote(): void {
  heading = null;
}

/**
 * Before any recovery reload: put the noted destination in the address bar,
 * so the reload lands where the user was going. Used by the stuck-route
 * watchdog (app.tsx) as well: a chunk that is slow rather than failed has the
 * same unwritten address (v0.252.3; it reloaded to the gallery).
 */
export function moveToNavigationTarget(env: ChunkEnv = browserEnv()): void {
  moveToTarget(env);
}

/** Move to the noted target if the address bar has not got there itself. */
function moveToTarget(env: ChunkEnv): void {
  const h = heading;
  heading = null;
  if (!h || !env.hash || !env.goTo) return;
  const target = `#${h.to}`;
  if (env.hash() === target) return;
  try {
    env.goTo(target, h.replace);
  } catch {
    /* history unavailable: reload where we are */
  }
}

export function routeChunk<T>(load: () => Promise<T>, env: ChunkEnv = browserEnv()): () => Promise<T> {
  return () => {
    noteRouteStep('loading the page code');
    return load().then(
      (mod) => {
        try {
          env.storage.removeItem(CHUNK_RELOAD_KEY); // a chunk loaded: re-arm
        } catch {
          /* storage unavailable */
        }
        noteRouteStep('page code loaded');
        return mod;
      },
      (err) => {
        let reloaded = false;
        try {
          reloaded = env.storage.getItem(CHUNK_RELOAD_KEY) === '1';
          env.storage.setItem(CHUNK_RELOAD_KEY, '1');
        } catch {
          /* storage unavailable — fall through and reload anyway */
        }
        env.log('[route] chunk failed to load', err);
        if (!reloaded) {
          moveToTarget(env);
          env.reload();
        }
        throw err; // ErrorBoundary shows the recoverable screen if we don't reload
      },
    );
  };
}
