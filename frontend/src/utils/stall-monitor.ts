/**
 * stall-monitor (v0.253.11) — notice when the page stops responding, and say
 * what was running at the time.
 *
 * Artist round 49 (iPad 9th gen): "drawing occasionally stops responding for
 * a few moments". Nothing in the diagnostic report could tell an autosave from
 * a slow stroke commit or memory pressure. WebKit has no `longtask` entries, so
 * this keeps a heartbeat instead: a timer every `tickMs`. A tick that comes
 * late by `minStallMs` or more means the main thread was busy that long.
 *
 * Work that might be the cause marks itself with `busy(tag)` and calls the
 * returned `done()` when it finishes. A stall names every tag that was running
 * or finished during it, so a save that ended just before the late tick still
 * counts.
 *
 * A hidden page does not count: iOS pauses timers in the background, and the
 * first tick back would look like a stall of the whole time away.
 */

export interface StallClock {
  now(): number;
  every(ms: number, fn: () => void): () => void;
  visible(): boolean;
  /** Subscribe to visibility changes; returns the unsubscribe. */
  onVisibility(fn: () => void): () => void;
}

export interface StallMonitor {
  /** Mark work that may block; call the result when it ends. */
  busy(tag: string): () => void;
  /** Stalls seen since this monitor started. */
  summary(): { count: number; worstMs: number; worstTags: string[] };
  stop(): void;
}

export interface StallMonitorOptions {
  tickMs?: number;
  minStallMs?: number;
  clock?: StallClock;
}

const browserClock = (): StallClock => ({
  now: () => performance.now(),
  every(ms, fn) {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  },
  visible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
  onVisibility(fn) {
    if (typeof document === 'undefined') return () => {};
    document.addEventListener('visibilitychange', fn);
    window.addEventListener('pageshow', fn);
    return () => {
      document.removeEventListener('visibilitychange', fn);
      window.removeEventListener('pageshow', fn);
    };
  },
});

/** The monitor the editor runs, for the diagnostic report. */
let live: StallMonitor | null = null;
export function liveStallSummary(): ReturnType<StallMonitor['summary']> | null {
  return live ? live.summary() : null;
}

export function createStallMonitor(
  report: (ms: number, tags: string[]) => void,
  opts: StallMonitorOptions = {},
): StallMonitor {
  const tickMs = opts.tickMs ?? 100;
  const minStallMs = opts.minStallMs ?? 300;
  const clock = opts.clock ?? browserClock();
  /** Running work: tag → how many are open. */
  const running = new Map<string, number>();
  /** Work that ended, with when — kept until the next on-time tick. */
  let ended: { tag: string; at: number }[] = [];
  let last = clock.now();
  let count = 0;
  let worstMs = 0;
  let worstTags: string[] = [];

  const tick = () => {
    const now = clock.now();
    const late = now - last - tickMs;
    const since = last;
    last = now;
    if (!clock.visible()) {
      ended = [];
      return;
    }
    if (late >= minStallMs) {
      const tags = new Set<string>(running.keys());
      for (const e of ended) if (e.at >= since) tags.add(e.tag);
      const list = [...tags].sort();
      count++;
      if (late > worstMs) {
        worstMs = late;
        worstTags = list;
      }
      try {
        report(late, list);
      } catch {
        /* the report is best-effort */
      }
    }
    ended = ended.filter((e) => e.at >= now);
  };
  const stopTicks = clock.every(tickMs, tick);
  // Back from the background (or a bfcache restore): start counting afresh.
  const stopVis = clock.onVisibility(() => {
    last = clock.now();
    ended = [];
  });

  const monitor: StallMonitor = {
    busy(tag) {
      running.set(tag, (running.get(tag) ?? 0) + 1);
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        const n = (running.get(tag) ?? 1) - 1;
        if (n <= 0) running.delete(tag);
        else running.set(tag, n);
        ended.push({ tag, at: clock.now() });
      };
    },
    summary: () => ({ count, worstMs, worstTags: [...worstTags] }),
    stop() {
      stopTicks();
      stopVis();
      if (live === monitor) live = null;
    },
  };
  live = monitor;
  return monitor;
}

/** A stall's health-log detail. The bucket and tags (not the exact ms) decide
 * which stalls merge into one counted line (see `diagnostics.ts` sameKey). */
export function stallDetail(ms: number, tags: string[], context?: string): string {
  const bucket = ms >= 3000 ? '≥3 s' : ms >= 1000 ? '1–3 s' : '0.3–1 s';
  const during = tags.length ? tags.join(', ') : 'nothing tagged';
  return `${bucket} (${Math.round(ms)} ms) · during: ${during}${context ? ` · ${context}` : ''}`;
}
