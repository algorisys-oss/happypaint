/**
 * Draw-and-hold detection (QuickShape): fire once the pointer has been still
 * for `holdMs` of INPUT time, not of timer time.
 *
 * A bare `setTimeout(snap, holdMs)` re-armed on every move snaps whenever a
 * long frame (a heavy brush on a slow GPU, swiftshader) blocks the main thread
 * past `holdMs`: the overdue timer runs as soon as the thread frees up, before
 * the moves queued behind the stall are dispatched, and part of a stroke still
 * in progress turns into a straight line.
 *
 * So the timer only *proposes* a hold. The decision waits for the next frame —
 * queued pointer events are dispatched before frame callbacks run — and is
 * made from the last move's own timestamp: still for `holdMs` since then →
 * fire; otherwise wait out the remainder. A stall with nothing queued is a
 * real hold and still fires.
 */

export interface IdleHoldClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  requestFrame(fn: () => void): number;
  cancelFrame(id: number): void;
}

const browserClock: IdleHoldClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  requestFrame: (fn) => requestAnimationFrame(fn),
  cancelFrame: (id) => cancelAnimationFrame(id),
};

export interface IdleHold {
  /** The pointer moved at `at` (an event `timeStamp`, same clock as `performance.now()`). */
  arm(at: number): void;
  /** Stop waiting: stroke ended, pen dipped, shape fired elsewhere. */
  clear(): void;
}

/** `holdMs` may be a function, read on every arm and check, so a setting
 *  changed between strokes applies to the next one (Settings ▸ QuickShape). */
export function createIdleHold(holdMs: number | (() => number), onHold: () => void, clock: IdleHoldClock = browserClock): IdleHold {
  const hold = typeof holdMs === 'function' ? holdMs : () => holdMs;
  let lastMove = 0;
  let timer: unknown = null;
  let frame: number | null = null;

  const clear = () => {
    if (timer !== null) clock.clearTimeout(timer);
    if (frame !== null) clock.cancelFrame(frame);
    timer = null;
    frame = null;
  };
  const schedule = (ms: number) => {
    timer = clock.setTimeout(() => {
      timer = null;
      frame = clock.requestFrame(confirm);
    }, Math.max(0, ms));
  };
  const confirm = () => {
    frame = null;
    const still = clock.now() - lastMove;
    const ms = hold();
    if (still >= ms) onHold();
    else schedule(ms - still);
  };

  return {
    arm(at) {
      clear();
      lastMove = at;
      schedule(hold() - (clock.now() - at));
    },
    clear,
  };
}
