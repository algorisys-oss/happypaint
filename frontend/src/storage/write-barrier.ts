/**
 * "Don't read a document while its own write is still in the air."
 *
 * A document's last autosave is fired from the editor's teardown and is
 * deliberately **not** awaited by the navigation that triggered it — the
 * incoming document starts loading immediately so a tab switch stays quick. So
 * switching away from a document and straight back can read its record before
 * that final write lands, hand the engine the older pixels, and then save those
 * back over the good ones.
 *
 * The barrier makes a read wait for the write it would otherwise overtake. The
 * wait is the tail of a write already in progress — tens of milliseconds — not
 * a new round trip.
 */
export interface WriteBarrier {
  /** Register a write for `key`. Returns the same promise, for the caller to await. */
  track<T>(key: string, write: Promise<T>): Promise<T>;
  /** Resolves once no write for `key` is in flight. Never rejects. */
  drain(key: string): Promise<void>;
  /** True while a write for `key` is in flight (diagnostics and tests). */
  pending(key: string): boolean;
}

export function createWriteBarrier(): WriteBarrier {
  const inFlight = new Map<string, Promise<unknown>>();

  return {
    track<T>(key: string, write: Promise<T>): Promise<T> {
      // Chain onto any write already running for this key so `drain` waits for
      // the last one, not just the first. A rejected predecessor must not stop
      // the successor from being tracked, hence the swallow.
      const prev = inFlight.get(key);
      const chained: Promise<unknown> = prev
        ? prev.then(
            () => write,
            () => write,
          )
        : write;
      const settled = chained.then(
        () => {},
        () => {},
      );
      inFlight.set(key, settled);
      void settled.then(() => {
        // Only clear if nothing newer took the slot.
        if (inFlight.get(key) === settled) inFlight.delete(key);
      });
      return write;
    },
    drain(key: string): Promise<void> {
      const p = inFlight.get(key);
      return p ? p.then(() => {}) : Promise.resolve();
    },
    pending: (key) => inFlight.has(key),
  };
}
