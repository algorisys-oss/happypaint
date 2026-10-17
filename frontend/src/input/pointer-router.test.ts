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
