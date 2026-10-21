import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createPointerRouter, type PaintSink, type PointerRouter } from './pointer-router';

// No DOM in `bun test`: the router only needs addEventListener on the canvas,
// `window` and `document`, so plain EventTargets stand in for all three. A
// canvas EventTarget has no parent, so an event dispatched on it never reaches
// `window` — dispatch on `window` to model a press that landed elsewhere.

type Fake = EventTarget & Record<string, unknown>;
const g = globalThis as unknown as Record<string, unknown>;
const saved = { window: g.window, document: g.document };

function pointer(type: string, init: Partial<Record<'pointerId' | 'buttons' | 'button' | 'pressure' | 'clientX' | 'clientY', number>> & { pointerType?: string } = {}): PointerEvent {
  const e = new Event(type, { bubbles: true, cancelable: true });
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
    ...init,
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
});

describe('pointer-router: pen end-grace dip recovery', () => {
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
    router = createPointerRouter(canvas as unknown as HTMLCanvasElement, paint, {} as never);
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

  test('the anchor slides with the hover, so a long dip trace keeps following the pen', () => {
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 10 }));
    canvas.dispatchEvent(lift(10));
    // Each hop is within reach of the last hover, and the end lands 60px from the lift.
    for (const x of [30, 50, 70]) canvas.dispatchEvent(hover(x));
    canvas.dispatchEvent(pointer('pointerdown', { clientX: 70 }));
    expect(calls).toEqual(['begin@10', 'extend@30', 'extend@50', 'extend@70', 'extend@70']);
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
