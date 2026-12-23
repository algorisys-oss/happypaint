import { describe, expect, test } from 'bun:test';
import { createStallMonitor, stallDetail, type StallClock } from './stall-monitor';
import { withEvent, type HealthEntry } from './diagnostics';

function fakeClock() {
  let t = 0;
  let fn: (() => void) | null = null;
  let vis = true;
  let visFn: (() => void) | null = null;
  const clock: StallClock = {
    now: () => t,
    every: (_ms, f) => {
      fn = f;
      return () => (fn = null);
    },
    visible: () => vis,
    onVisibility: (f) => {
      visFn = f;
      return () => (visFn = null);
    },
  };
  return {
    clock,
    /** Advance time and fire one tick. */
    tick(ms: number) {
      t += ms;
      fn?.();
    },
    advance(ms: number) {
      t += ms;
    },
    hide() {
      vis = false;
      visFn?.();
    },
    show() {
      vis = true;
      visFn?.();
    },
    get ticking() {
      return fn !== null;
    },
  };
}

describe('stall-monitor', () => {
  test('on-time ticks report nothing; a late one reports how late', () => {
    const c = fakeClock();
    const seen: [number, string[]][] = [];
    createStallMonitor((ms, tags) => seen.push([ms, tags]), { clock: c.clock });
    for (let i = 0; i < 10; i++) c.tick(100);
    c.tick(150); // 50 ms late: noise
    expect(seen).toEqual([]);
    c.tick(900); // 800 ms late
    expect(seen).toEqual([[800, []]]);
  });

  test('names the work that was running during the stall', () => {
    const c = fakeClock();
    const seen: string[][] = [];
    const m = createStallMonitor((_ms, tags) => seen.push(tags), { clock: c.clock });
    const doneStroke = m.busy('stroke');
    m.busy('save');
    c.tick(700);
    doneStroke();
    expect(seen).toEqual([['save', 'stroke']]);
  });

  test('work that finished during the stall still counts; earlier work does not', () => {
    const c = fakeClock();
    const seen: string[][] = [];
    const m = createStallMonitor((_ms, tags) => seen.push(tags), { clock: c.clock });
    const early = m.busy('open');
    c.advance(50);
    early();
    c.tick(50); // on time: 'open' ended before this tick
    const save = m.busy('save');
    c.advance(600);
    save(); // ends just before the late tick fires
    c.tick(100);
    expect(seen).toEqual([['save']]);
  });

  test('time spent hidden is not a stall', () => {
    const c = fakeClock();
    const seen: number[] = [];
    createStallMonitor((ms) => seen.push(ms), { clock: c.clock });
    c.tick(100);
    c.hide();
    c.tick(30_000); // a tick arriving while hidden
    c.advance(60_000); // iOS paused timers in the background
    c.show();
    c.tick(100);
    expect(seen).toEqual([]);
  });

  test('summary keeps the count and the worst stall', () => {
    const c = fakeClock();
    const m = createStallMonitor(() => {}, { clock: c.clock });
    m.busy('save');
    c.tick(500);
    c.tick(2100);
    c.tick(800);
    expect(m.summary()).toEqual({ count: 3, worstMs: 2000, worstTags: ['save'] });
  });

  test('stop ends the heartbeat', () => {
    const c = fakeClock();
    const m = createStallMonitor(() => {}, { clock: c.clock });
    expect(c.ticking).toBe(true);
    m.stop();
    expect(c.ticking).toBe(false);
  });

  test('a done() called twice closes the work once', () => {
    const c = fakeClock();
    const seen: string[][] = [];
    const m = createStallMonitor((_ms, tags) => seen.push(tags), { clock: c.clock });
    const a = m.busy('save');
    m.busy('save');
    a();
    a();
    c.tick(100);
    c.tick(600);
    expect(seen).toEqual([['save']]);
  });

  test('stalls in the same bucket with the same work merge into one counted log line', () => {
    const e = (detail: string): HealthEntry => ({ t: '2026-12-23T00:00:00Z', kind: 'stall', v: '0.253.11', detail });
    let log: HealthEntry[] = [];
    log = withEvent(log, e(stallDetail(420, ['save', 'stroke'])));
    log = withEvent(log, e(stallDetail(910, ['save', 'stroke'])));
    log = withEvent(log, e(stallDetail(1500, ['save', 'stroke'])));
    log = withEvent(log, e(stallDetail(450, ['stroke-end'])));
    expect(log.length).toBe(3);
    expect(log[0].n).toBe(2);
    expect(log[0].detail).toBe('0.3–1 s (420 ms) · during: save, stroke');
    expect(log[1].detail).toBe('1–3 s (1500 ms) · during: save, stroke');
  });

  test('the detail carries the drawing context when given', () => {
    expect(stallDetail(3200, [], '1600×1200 · 16-bit-float · 3 layers')).toBe(
      '≥3 s (3200 ms) · during: nothing tagged · 1600×1200 · 16-bit-float · 3 layers',
    );
  });
});
