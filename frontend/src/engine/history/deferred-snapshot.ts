/**
 * deferred-snapshot — an undo step whose pixels arrive later (round 42 #2).
 *
 * The stroke's before/after reads are queued on the GPU (async-readback.ts).
 * Until they are taken, this entry holds nothing in main memory (`bytes` is 0)
 * and *settles* when the engine is idle: take the pixels, build exactly the
 * entry the old synchronous path built (`build`), free the GPU buffers.
 * Undo/redo before that settles it on the spot, so correctness never depends
 * on timing; only the wait moves off the stroke's last frame.
 */
import type { HistoryEntry } from './history';

export interface DeferredSnapshot extends HistoryEntry {
  /** Build the real entry if the reads are done (or `force`). True once settled. */
  settle(force?: boolean): boolean;
  readonly settled: boolean;
}

export function createDeferredSnapshot<T>(o: {
  /** The GPU has finished the reads (never waits). */
  ready: () => boolean;
  /** Take the pixels (waits if not ready). */
  take: () => T;
  /** The entry the synchronous path would have built from them. */
  build: (data: T) => HistoryEntry;
  /** Free the GPU side, after taking or on failure. */
  release: () => void;
}): DeferredSnapshot {
  let real: HistoryEntry | null = null;
  let done = false;
  const settle = (force = false): boolean => {
    if (done) return true;
    if (!force && !o.ready()) return false;
    done = true;
    try {
      real = o.build(o.take());
    } catch (err) {
      // A lost context takes the buffers with it: the step can no longer be
      // undone, and pretending otherwise would write wrong pixels.
      console.error('[history] a stroke snapshot could not be read back:', err);
    } finally {
      o.release();
    }
    return true;
  };
  return {
    get bytes() {
      return real?.bytes ?? 0;
    },
    get settled() {
      return done;
    },
    settle,
    undo() {
      settle(true);
      real?.undo();
    },
    redo() {
      settle(true);
      real?.redo();
    },
  };
}
