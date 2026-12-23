import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createPointerRouter, type PaintSink, type PointerRouter } from './pointer-router';

// No DOM in `bun test`: the router only needs addEventListener on the canvas,
// `window` and `document`, so plain EventTargets stand in for all three. A
// canvas EventTarget has no parent, so an event dispatched on it never reaches
// `window` — dispatch on `window` to model a press that landed elsewhere.

type Fake = EventTarget & Record<string, unknown>;
const g = globalThis as unknown as Record<string, unknown>;
const saved = { window: g.window, document: g.document };

function pointer(type: string, init: Partial<Record<'pointerId' | 'buttons' | 'button' | 'pressure' | 'clientX' | 'clientY' | 'timeStamp', number>> & { pointerType?: string } = {}): PointerEvent {
  const e = new Event(type, { bubbles: true, cancelable: true });
  // `timeStamp` is a read-only accessor on Event: define it on the instance.
  const { timeStamp, ...rest } = init;
  if (timeStamp !== undefined) Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  Object.assign(e, {
    pointerType: 'pen',
    pointerId: 2,
    button: 0,
    buttons: 1,
    pressure: 0.5,
    clientX: 10,
    clientY: 10,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    ...rest,
  });
  return e as unknown as PointerEvent;
}

describe('pointer-router: missed-pointerdown self-heal', () => {
  let canvas: Fake;
  let calls: string[];
  let router: PointerRouter;

  beforeEach(() => {
    g.window = Object.assign(new EventTarget(), { location: { search: '' } });
    g.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    canvas = Object.assign(new EventTarget(), { setPointerCapture() {}, releasePointerCapture() {} });
    calls = [];
    const paint: PaintSink = {
      begin: () => calls.push('begin'),
      extend: () => calls.push('extend'),
      end: () => calls.push('end'),
      cancel: () => calls.push('cancel'),
    };
    router = createPointerRouter(canvas as unknown as HTMLCanvasElement, paint, {} as never);
  });

  afterEach(() => {
    router.dispose();
    g.window = saved.window;
    g.document = saved.document;
  });

  test('a tip-down pen move with no pointerdown heals into a stroke (iPadOS dropped it)', () => {
    canvas.dispatchEvent(pointer('pointermove'));
    expect(calls).toEqual(['begin']);
  });

  test('a pen pressed on the UI and dragged over the canvas paints nothing (dock tab tear-off)', () => {
    // The press lands on a dock tab; the tab unmounts as the panel floats, the
    // browser drops implicit capture, and the drag's moves hit the canvas.
    (g.window as EventTarget).dispatchEvent(pointer('pointerdown'));
    canvas.dispatchEvent(pointer('pointermove', { clientX: 40 }));
    canvas.dispatchEvent(pointer('pointermove', { clientX: 80 }));
    expect(calls).toEqual([]);
  });

  test('once that pen lifts, the next tip-down move heals again', () => {
    const w = g.window as EventTarget;
    w.dispatchEvent(pointer('pointerdown'));
    w.dispatchEvent(pointer('pointerup', { buttons: 0, pressure: 0 }));
    canvas.dispatchEvent(pointer('pointermove'));
    expect(calls).toEqual(['begin']);
  });

  test('a press elsewhere by a different pointer does not block this one', () => {
    (g.window as EventTarget).dispatchEvent(pointer('pointerdown', { pointerId: 7 }));
    canvas.dispatchEvent(pointer('pointermove'));
    expect(calls).toEqual(['begin']);
  });

  // Chromium delivers a pen press as a tip-down move first and the pointerdown
  // ~30 ms later. The move heals into a stroke; the late pointerdown used to
  // end it as "stale" and begin again, so every pen stroke made two undo
  // entries — for the Gradient, a full-canvas one-colour fill that stayed
  // after one Undo (v0.241.35).
  test('the late pointerdown of a healed press continues the same stroke', () => {
    canvas.dispatchEvent(pointer('pointermove', { timeStamp: 1000 }));
    canvas.dispatchEvent(pointer('pointerdown', { timeStamp: 1030, clientX: 12 }));
    canvas.dispatchEvent(pointer('pointermove', { timeStamp: 1046, clientX: 40 }));
    canvas.dispatchEvent(pointer('pointerup', { timeStamp: 1100, clientX: 40, buttons: 0, pressure: 0 }));
    expect(calls.filter((c) => c === 'begin' || c === 'end')).toEqual(['begin', 'end']);
  });

  test('a pointerdown long after a healed stroke began is a new stroke (its lift was missed)', () => {
    canvas.dispatchEvent(pointer('pointermove', { timeStamp: 1000 }));
    canvas.dispatchEvent(pointer('pointerdown', { timeStamp: 2000 }));
    expect(calls).toEqual(['begin', 'end', 'begin']);
  });

  test('a pointerdown far from where a healed stroke began is a new stroke', () => {
    canvas.dispatchEvent(pointer('pointermove', { timeStamp: 1000 }));
    canvas.dispatchEvent(pointer('pointerdown', { timeStamp: 1030, clientX: 300 }));
    expect(calls).toEqual(['begin', 'end', 'begin']);
  });

  test('a second pointerdown on a stroke begun by a pointerdown is still a new stroke', () => {
    canvas.dispatchEvent(pointer('pointerdown', { timeStamp: 1000 }));
    canvas.dispatchEvent(pointer('pointerdown', { timeStamp: 1030 }));
    expect(calls).toEqual(['begin', 'end', 'begin']);
  });
});

describe('pointer-router: pen end-grace dip recovery (opted in)', () => {
  let canvas: Fake;
  let calls: string[];
  let router: PointerRouter;

  beforeEach(() => {
    g.window = Object.assign(new EventTarget(), { location: { search: '' } });
    g.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    canvas = Object.assign(new EventTarget(), { setPointerCapture() {}, releasePointerCapture() {} });
    calls = [];
    const paint: PaintSink = {
      begin: (e) => calls.push(`begin@${e.clientX}`),
      extend: (e) => calls.push(`extend@${e.clientX}`),
      end: () => calls.push('end'),
      cancel: () => calls.push('cancel'),
    };
    router = createPointerRouter(canvas as unknown as HTMLCanvasElement, paint, {} as never, {
      dipRecovery: () => true,
    });
  });

  afterEach(() => {
    router.dispose();
    g.window = saved.window;
    g.document = saved.document;
  });

  const hover = (clientX: number) => pointer('pointermove', { clientX, buttons: 0, pressure: 0 });
  const lift = (clientX: number) => pointer('pointerup', { clientX, buttons: 0, pressure: 0 });

  test('hover during the dip is buffered and replayed when the tip re-contacts', () => {
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 10 }));
    canvas.dispatchEvent(lift(10));
    canvas.dispatchEvent(hover(14));
    canvas.dispatchEvent(hover(18));
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 22 }));
    expect(calls).toEqual(['begin@10', 'extend@14', 'extend@18', 'extend@22']);
  });

  test('a tip-down move after a buffered dip also resumes the stroke', () => {
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 10 }));
    canvas.dispatchEvent(lift(10));
    canvas.dispatchEvent(hover(14));
    canvas.dispatchEvent(pointer('pointermove', { clientX: 18 }));
    expect(calls).toEqual(['begin@10', 'extend@14', 'extend@18']);
  });

  // Timed events: a dip happens during SLOW tracing, so these move ~0.1 px/ms.
  const at = (type: string, clientX: number, timeStamp: number, tip: boolean) =>
    pointer(type, tip ? { clientX, timeStamp } : { clientX, timeStamp, buttons: 0, pressure: 0 });

  test('the anchor slides with the hover, so a slow dip trace keeps following the pen', () => {
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1000, false));
    // Each hop is within reach of the last hover, and the end lands 30px from the lift.
    for (const [x, t] of [[20, 1100], [30, 1200], [40, 1300]]) canvas.dispatchEvent(at('pointermove', x, t, false));
    canvas.dispatchEvent(at('pointerdown', 40, 1310, true));
    expect(calls).toEqual(['begin@10', 'extend@20', 'extend@30', 'extend@40', 'extend@40']);
  });

  test('a fast hop after a lift is a new stroke, not a dip — its hover path is never inked', () => {
    // Field video 2026-11-06: write a letter, lift, hop away, tap — the hover
    // path was replayed as ink, joining every new stroke to the last one.
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1000, false));
    for (const [x, t] of [[20, 1008], [30, 1016], [40, 1024]]) canvas.dispatchEvent(at('pointermove', x, t, false));
    canvas.dispatchEvent(at('pointerdown', 40, 1040, true));
    expect(calls).toEqual(['begin@10', 'end', 'begin@40']);
  });

  test('a slow hover that wanders too far from the lift is a new stroke too', () => {
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1000, false));
    for (let i = 1; i <= 7; i++) canvas.dispatchEvent(at('pointermove', 10 + i * 10, 1000 + i * 60, false));
    canvas.dispatchEvent(at('pointerdown', 80, 1430, true));
    expect(calls).toEqual(['begin@10', 'end', 'begin@80']);
  });

  test('a re-contact with no captured hover is a fresh stroke, never a blind bridge', () => {
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 10 }));
    canvas.dispatchEvent(lift(10));
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 14 }));
    expect(calls).toEqual(['begin@10', 'end', 'begin@14']);
  });

  test('a far hover is not buffered, so a later re-contact starts a new stroke', () => {
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 10 }));
    canvas.dispatchEvent(lift(10));
    canvas.dispatchEvent(hover(200));
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 200 }));
    expect(calls).toEqual(['begin@10', 'end', 'begin@200']);
  });

  test('a genuine lift commits after the grace window and discards the buffered hover', async () => {
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 10 }));
    canvas.dispatchEvent(lift(10));
    canvas.dispatchEvent(hover(14));
    await new Promise((r) => setTimeout(r, 160)); // past RECONNECT_MS (110)
    expect(calls).toEqual(['begin@10', 'end']);
  });
});

// Dip recovery is opt-in (field report 2026-11-19: zoomed-in inking, every
// short slow hop between two marks was fused into one stroke). Off, a pen lift
// ends the stroke there and then, as in Krita.
describe('pointer-router: pen lift with dip recovery off (the default)', () => {
  let canvas: Fake;
  let calls: string[];
  let deferred: number;
  let on: boolean;
  let router: PointerRouter;

  beforeEach(() => {
    g.window = Object.assign(new EventTarget(), { location: { search: '' } });
    g.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    canvas = Object.assign(new EventTarget(), { setPointerCapture() {}, releasePointerCapture() {} });
    calls = [];
    deferred = 0;
    on = false;
    const paint: PaintSink = {
      begin: (e) => calls.push(`begin@${e.clientX}`),
      extend: (e) => calls.push(`extend@${e.clientX}`),
      end: () => calls.push('end'),
      cancel: () => calls.push('cancel'),
      strokeDeferred: () => deferred++,
    };
    router = createPointerRouter(canvas as unknown as HTMLCanvasElement, paint, {} as never, {
      dipRecovery: () => on,
    });
  });

  afterEach(() => {
    router.dispose();
    g.window = saved.window;
    g.document = saved.document;
  });

  const at = (type: string, clientX: number, timeStamp: number, tip: boolean) =>
    pointer(type, tip ? { clientX, timeStamp } : { clientX, timeStamp, buttons: 0, pressure: 0 });

  test('a lift ends the stroke at once, with no deferral', () => {
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1050, false));
    expect(calls).toEqual(['begin@10', 'end']);
    expect(deferred).toBe(0);
  });

  test('a short slow hop to the next mark is two strokes, and its hover is never inked', () => {
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1000, false));
    for (const [x, t] of [[20, 1100], [30, 1200], [40, 1300]]) canvas.dispatchEvent(at('pointermove', x, t, false));
    canvas.dispatchEvent(at('pointerdown', 40, 1310, true));
    expect(calls).toEqual(['begin@10', 'end', 'begin@40']);
  });

  test('a pointercancel still commits pen ink', () => {
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointercancel', 10, 1050, false));
    expect(calls).toEqual(['begin@10', 'end']);
  });

  test('no options at all means off', () => {
    router.dispose();
    calls = [];
    router = createPointerRouter(canvas as unknown as HTMLCanvasElement, {
      begin: (e) => calls.push(`begin@${e.clientX}`),
      extend: (e) => calls.push(`extend@${e.clientX}`),
      end: () => calls.push('end'),
      cancel: () => calls.push('cancel'),
    }, {} as never);
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1000, false));
    canvas.dispatchEvent(at('pointermove', 14, 1100, false));
    canvas.dispatchEvent(at('pointerdown', 18, 1110, true));
    expect(calls).toEqual(['begin@10', 'end', 'begin@18']);
  });

  test('the setting is read at each lift, so turning it on needs no reload', () => {
    on = true;
    canvas.dispatchEvent(at('pointerdown', 10, 1000, true));
    canvas.dispatchEvent(at('pointerup', 10, 1000, false));
    canvas.dispatchEvent(at('pointermove', 14, 1100, false));
    canvas.dispatchEvent(at('pointerdown', 18, 1110, true));
    expect(calls).toEqual(['begin@10', 'extend@14', 'extend@18']);
    expect(deferred).toBe(1);
  });
});

// iPadOS: Touch Events own the Pencil's press and lift (Safari's Pointer
// Events drop them on fast taps), but a touchmove carries one sample per
// screen frame — 60 a second on a 60 Hz iPad, a quarter of what the Pencil
// reports. The Pencil's own pen pointermoves carry every sample through
// getCoalescedEvents, so while a stylus stroke is open they feed it, and a
// touchmove only paints when no pointer samples came since the last one.
describe('pointer-router: iPad Pencil samples from Pointer Events', () => {
  let canvas: Fake;
  let calls: string[];
  let extended: { x: number; t: number; pressure: number; tiltX: number; twist: number }[][];
  let router: PointerRouter;

  const touch = (type: string, x: number, t: number, opts: { force?: number; altitude?: number; rotation?: number; stylus?: boolean } = {}) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'timeStamp', { value: t });
    const tp = {
      identifier: 7,
      touchType: opts.stylus === false ? 'direct' : 'stylus',
      force: opts.force ?? 0.4,
      clientX: x,
      clientY: 10,
      altitudeAngle: opts.altitude ?? Math.PI / 2,
      azimuthAngle: 0,
      rotationAngle: opts.rotation ?? 0,
    };
    Object.assign(e, { changedTouches: [tp] });
    return e;
  };
  /** A pen pointermove whose coalesced list holds one sample per x. */
  const penMove = (xs: number[], t0: number, opts: { pressure?: number; coalesced?: boolean } = {}) => {
    const samples = xs.map((x, i) => pointer('pointermove', { clientX: x, timeStamp: t0 + i * 4, pressure: opts.pressure ?? 0.6, pointerId: 3 }));
    const last = samples[samples.length - 1];
    if (opts.coalesced !== false) Object.assign(last, { getCoalescedEvents: () => samples });
    return last;
  };

  beforeEach(() => {
    g.window = Object.assign(new EventTarget(), { location: { search: '' } });
    g.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    canvas = Object.assign(new EventTarget(), { setPointerCapture() {}, releasePointerCapture() {} });
    calls = [];
    extended = [];
    const paint: PaintSink = {
      begin: (e) => calls.push(`begin@${e.clientX}`),
      extend: (e) => {
        const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
        extended.push(evs.map((s) => ({ x: s.clientX, t: s.timeStamp, pressure: s.pressure, tiltX: s.tiltX, twist: s.twist })));
        calls.push(`extend@${evs.map((s) => s.clientX).join(',')}`);
      },
      end: () => calls.push('end'),
      cancel: () => calls.push('cancel'),
    };
    router = createPointerRouter(canvas as unknown as HTMLCanvasElement, paint, {} as never);
  });

  afterEach(() => {
    router.dispose();
    g.window = saved.window;
    g.document = saved.document;
  });

  test('every coalesced pen sample reaches the stroke, and that frame\'s touchmove adds nothing', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000));
    canvas.dispatchEvent(penMove([11, 12, 13, 14], 1004));
    canvas.dispatchEvent(touch('touchmove', 14, 1017));
    canvas.dispatchEvent(penMove([15, 16, 17, 18], 1020));
    canvas.dispatchEvent(touch('touchmove', 18, 1033));
    canvas.dispatchEvent(touch('touchend', 18, 1040));
    expect(calls).toEqual(['begin@10', 'extend@11,12,13,14', 'extend@15,16,17,18', 'end']);
  });

  test('with no pen pointermoves the touchmoves still paint (nothing worse than before)', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000));
    canvas.dispatchEvent(touch('touchmove', 20, 1017));
    canvas.dispatchEvent(touch('touchmove', 30, 1033));
    canvas.dispatchEvent(touch('touchend', 30, 1040));
    expect(calls).toEqual(['begin@10', 'extend@20', 'extend@30', 'end']);
  });

  test('pointer samples stopping mid-stroke hands the stroke back to the touchmoves', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000));
    canvas.dispatchEvent(penMove([11, 12], 1004));
    canvas.dispatchEvent(touch('touchmove', 12, 1017));
    canvas.dispatchEvent(touch('touchmove', 20, 1033));
    expect(calls).toEqual(['begin@10', 'extend@11,12', 'extend@20']);
  });

  test('a sample already fed is not fed twice', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000));
    canvas.dispatchEvent(penMove([11, 12], 1004));
    // The same samples again (a re-dispatched list), then one newer.
    canvas.dispatchEvent(penMove([11, 12, 13], 1004));
    expect(calls).toEqual(['begin@10', 'extend@11,12', 'extend@13']);
  });

  test('a pen pointermove without a coalesced list still counts as one sample', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000));
    canvas.dispatchEvent(penMove([15], 1010, { coalesced: false }));
    canvas.dispatchEvent(touch('touchmove', 15, 1017));
    expect(calls).toEqual(['begin@10', 'extend@15']);
  });

  test('pen pointermoves outside a stylus stroke paint nothing (hover, after the lift)', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000));
    canvas.dispatchEvent(touch('touchend', 10, 1010));
    canvas.dispatchEvent(penMove([20, 21], 1020));
    expect(calls).toEqual(['begin@10', 'end']);
  });

  test('tilt and barrel rotation come from the latest stylus touch; pressure from the sample', () => {
    // altitude 0 = laid flat (tilt 90° toward azimuth 0); rotation π = 180°.
    canvas.dispatchEvent(touch('touchstart', 10, 1000, { altitude: 0, rotation: Math.PI }));
    canvas.dispatchEvent(penMove([11, 12], 1004, { pressure: 0.7 }));
    const batch = extended[0];
    expect(batch.map((s) => s.x)).toEqual([11, 12]);
    expect(batch.every((s) => Math.abs(s.tiltX - 90) < 1e-9)).toBe(true);
    expect(batch.every((s) => Math.abs(s.twist - 180) < 1e-9)).toBe(true);
    expect(batch.every((s) => s.pressure === 0.7)).toBe(true);
  });

  test('a sample with no pressure takes the touch force instead of dropping to zero', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000, { force: 0.45 }));
    canvas.dispatchEvent(penMove([11], 1004, { pressure: 0 }));
    expect(extended[0][0].pressure).toBe(0.45);
  });

  test('finger touches are untouched by this: a pen pointermove during a finger stroke paints nothing', () => {
    canvas.dispatchEvent(touch('touchstart', 10, 1000, { stylus: false }));
    canvas.dispatchEvent(penMove([20], 1004));
    expect(calls.filter((c) => c.startsWith('extend@20'))).toEqual([]);
  });
});
