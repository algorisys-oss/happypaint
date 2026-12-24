/**
 * update-reload — when a new build takes over, reload only once the open
 * drawing is safely written.
 *
 * The service worker auto-updates (vite.config `registerType: 'autoUpdate'`),
 * and the library reloaded the page the moment the new worker activated —
 * mid-stroke, or inside autosave's debounce, with no save first (review F12,
 * 2026-11-11). Now the reload waits for the pen to lift, writes the drawing
 * the way switching documents does, and only reloads if that worked; on a
 * failed save it stays and tries again later.
 */

export interface ReloadDeps {
  /** Is a pointer pressed right now (a stroke or drag in progress)? */
  pointerDown: () => boolean;
  /** Save and stop taking input (document-store `leaveDocument`). */
  leave: () => Promise<boolean>;
  /** Undo a failed leave (document-store `stayOnDocument`). */
  stay: () => void;
  reload: () => void;
  wait: (ms: number) => Promise<void>;
  /** Told after each failed save, with how many have failed so far — the
   *  update waits, and the artist should know why (v0.255.5: in Chrome on an
   *  iPad every save failed, and "reloading…" just never happened). */
  saveFailed?: (failures: number) => void;
}

/** Tell the artist on the first failed save, then every this-many. */
export const TELL_EVERY = 10;

/** Poll for a lifted pen this often. */
export const POINTER_POLL_MS = 250;
/** After a failed save, try the update again this much later. */
export const RETRY_MS = 30_000;

/** Resolves once it has reloaded, or after `maxAttempts` failed saves. */
export async function reloadWhenSafe(deps: ReloadDeps, maxAttempts = Infinity): Promise<boolean> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    while (deps.pointerDown()) await deps.wait(POINTER_POLL_MS);
    if (await deps.leave()) {
      deps.reload();
      return true;
    }
    deps.stay();
    if (attempt % TELL_EVERY === 0) deps.saveFailed?.(attempt + 1);
    await deps.wait(RETRY_MS);
  }
  return false;
}
