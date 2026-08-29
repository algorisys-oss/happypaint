/**
 * Autosave run ordering — one save at a time, and something for teardown to
 * wait on.
 *
 * Extracted from `paint-canvas.tsx` (v0.171.3) because two bugs lived in the
 * three lines it replaces, and both of them lost artwork:
 *
 * 1. A save requested while one was running was **dropped** (`if (saving)
 *    return`). Edits made during a save stayed unwritten until some later
 *    content change happened to re-arm the debounce.
 * 2. Teardown checked only for a *scheduled* save, so a save already **in
 *    flight** was not waited for. Disposing the engine under it deleted the
 *    textures mid-read, and a read from a deleted framebuffer returns
 *    transparent black rather than failing — so the document that was switched
 *    away from got written back empty.
 *
 * The queue owns exactly that: never two runs at once, remember a request that
 * lands mid-run, and expose `settled()` so a caller can wait for the running
 * save before freeing what it is reading.
 */
export interface SaveQueue {
  /**
   * Run the save, or — if one is already running — mark that another is wanted
   * and return the running one. Rejects if `save` does.
   */
  request(): Promise<void>;
  /**
   * Resolves when nothing is in flight, whether that save succeeded or failed.
   * Safe to call when nothing is running. Never rejects: a caller waiting to
   * free resources must run either way.
   */
  settled(): Promise<void>;
  /** True while a save is running. */
  readonly busy: boolean;
  /**
   * Consume the "a save was requested mid-run" flag. Teardown reads it to
   * decide whether one more write is owed after the running save finishes.
   */
  takePending(): boolean;
}

export function createSaveQueue(options: {
  save: () => Promise<void>;
  /** Re-arm the debounce for a request that arrived mid-save. */
  rearm: () => void;
}): SaveQueue {
  let inFlight: Promise<void> | null = null;
  let again = false;

  const request = (): Promise<void> => {
    if (inFlight) {
      again = true;
      return inFlight;
    }
    const p = Promise.resolve()
      .then(options.save)
      .finally(() => {
        inFlight = null;
        if (again) {
          again = false;
          options.rearm();
        }
      });
    inFlight = p;
    return p;
  };

  return {
    request,
    settled: () => (inFlight ?? Promise.resolve()).catch(() => {}),
    get busy() {
      return inFlight !== null;
    },
    takePending: () => {
      const p = again;
      again = false;
      return p;
    },
  };
}
