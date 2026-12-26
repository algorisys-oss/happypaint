import { describe, expect, test } from 'bun:test';
import { createIdleHold, type IdleHoldClock } from './idle-hold';

/** A hand-cranked clock: timers and frames run only when the test says so. */
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const frames = new Map<number, () => void>();
  const clock: IdleHoldClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => void timers.delete(id as number),
    requestFrame: (fn) => {
      const id = nextId++;
      frames.set(id, fn);
      return id;
    },
    cancelFrame: (id) => void frames.delete(id),
  };
  /** Let `ms` pass, firing due timers in order (a free main thread). */
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = end;
  };
  /** The main thread was blocked for `ms`: no timer ran during it. */
  const stall = (ms: number) => void (now += ms);
  /** Run expired timers without moving time (the task after a stall). */
  const runDueTimers = () => advance(0);
  const frame = () => {
    const fs = [...frames.values()];
    frames.clear();
    for (const f of fs) f();
  };
  return { clock, advance, stall, runDueTimers, frame, now: () => now };
}

describe('createIdleHold', () => {
  test('fires once the pointer has been still for the hold time', () => {
    const c = fakeClock();
    let fired = 0;
    const hold = createIdleHold(600, () => fired++, c.clock);
    hold.arm(c.now());
    c.advance(599);
    c.frame();
    expect(fired).toBe(0);
    c.advance(1);
    expect(fired).toBe(0); // confirmed on the next frame, not in the timer
    c.frame();
    expect(fired).toBe(1);
  });

  test('a move re-arms, so steady drawing never snaps', () => {
    const c = fakeClock();
    let fired = 0;
    const hold = createIdleHold(600, () => fired++, c.clock);
    hold.arm(c.now());
    for (let i = 0; i < 20; i++) {
      c.advance(100);
      hold.arm(c.now());
      c.frame();
    }
    expect(fired).toBe(0);
  });

  test('a render stall with moves queued behind it does not snap', () => {
    // The regression: a 900 ms frame blocks the thread mid-stroke. The timer
    // is overdue when the thread frees up and runs before the queued moves are
    // dispatched — but those moves land before the next frame's callbacks.
    const c = fakeClock();
    let fired = 0;
    const hold = createIdleHold(600, () => fired++, c.clock);
    hold.arm(c.now());
    c.stall(900);
    c.runDueTimers(); // overdue timer runs first
    hold.arm(c.now() - 50); // queued move (stamped during the stall) dispatched
    c.frame();
    expect(fired).toBe(0);
  });

  test('a queued move stamped earlier still counts its own time', () => {
    // Moves are judged by their timestamp: the last one was 450 ms ago, so the
    // hold resolves 150 ms later, not a full 600 ms from now.
    const c = fakeClock();
    let fired = 0;
    const hold = createIdleHold(600, () => fired++, c.clock);
    hold.arm(c.now());
    c.stall(900);
    hold.arm(c.now() - 450);
    c.runDueTimers();
    c.frame();
    expect(fired).toBe(0);
    c.advance(150);
    c.frame();
    expect(fired).toBe(1);
  });

  test('a stall with nothing queued is a real hold and still snaps', () => {
    const c = fakeClock();
    let fired = 0;
    const hold = createIdleHold(600, () => fired++, c.clock);
    hold.arm(c.now());
    c.stall(900);
    c.runDueTimers();
    c.frame();
    expect(fired).toBe(1);
  });

  test('clear cancels a pending confirmation too', () => {
    const c = fakeClock();
    let fired = 0;
    const hold = createIdleHold(600, () => fired++, c.clock);
    hold.arm(c.now());
    c.advance(600); // timer ran, frame pending
    hold.clear(); // pen dip / stroke end
    c.frame();
    c.advance(2000);
    c.frame();
    expect(fired).toBe(0);
  });

  test('a hold time read live: a longer setting waits longer (Settings ▸ QuickShape, v0.258.1)', () => {
    const c = fakeClock();
    let fired = 0;
    let ms = 1500;
    const hold = createIdleHold(() => ms, () => fired++, c.clock);
    hold.arm(c.now());
    c.advance(700);
    c.frame();
    expect(fired).toBe(0); // 0.6 s would have snapped here
    c.advance(800);
    c.frame();
    expect(fired).toBe(1);
    ms = 400; // changed in Settings: the next stroke uses it
    hold.arm(c.now());
    c.advance(400);
    c.frame();
    expect(fired).toBe(2);
  });
});
