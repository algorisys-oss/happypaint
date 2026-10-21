import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createGestureRecognizer, type GestureCallbacks, type GestureRecognizer } from './gesture-recognizer';

// Touch events only need the fields the recognizer reads; timeStamp is set
// explicitly so tap timing is deterministic.
function touch(type: string, pointerId: number, timeStamp: number, clientX = 100, clientY = 100): PointerEvent {
  return { type, pointerId, pointerType: 'touch', clientX, clientY, timeStamp } as unknown as PointerEvent;
}

describe('gesture-recognizer: cancellation disqualifies tap actions', () => {
  let calls: string[];
  let rec: GestureRecognizer;

  beforeEach(() => {
    calls = [];
    const log = (name: string) => () => calls.push(name);
    const cb: GestureCallbacks = {
      strokeBegin: log('strokeBegin'),
      strokeMove: log('strokeMove'),
      strokeEnd: log('strokeEnd'),
      strokeCancel: log('strokeCancel'),
      transform: log('transform'),
      transformEnd: log('transformEnd'),
      quickPinchIn: log('quickPinchIn'),
      twoFingerTap: log('undo'),
      threeFingerTap: log('redo'),
      fourFingerTap: log('toggleUi'),
      threeFingerSwipeDown: log('swipeDown'),
      threeFingerScrub: log('scrub'),
      holdBegin: log('holdBegin'),
      holdMove: log('holdMove'),
      holdEnd: log('holdEnd'),
    };
    rec = createGestureRecognizer(cb);
  });

  afterEach(() => rec.dispose());

  test('a quick two-finger tap undoes', () => {
    rec.down(touch('pointerdown', 1, 0));
    rec.down(touch('pointerdown', 2, 10, 140));
    rec.up(touch('pointerup', 1, 80));
    rec.up(touch('pointerup', 2, 90, 140));
    expect(calls).toEqual(['strokeBegin', 'strokeCancel', 'undo']);
  });

  test('cancelling the first finger, then lifting the second, does not undo', () => {
    rec.down(touch('pointerdown', 1, 0));
    rec.down(touch('pointerdown', 2, 10, 140));
    rec.cancel(touch('pointercancel', 1, 80));
    rec.up(touch('pointerup', 2, 90, 140));
    expect(calls).toEqual(['strokeBegin', 'strokeCancel']);
  });

  test('cancelling the last finger does not undo (existing behaviour)', () => {
    rec.down(touch('pointerdown', 1, 0));
    rec.down(touch('pointerdown', 2, 10, 140));
    rec.up(touch('pointerup', 1, 80));
    rec.cancel(touch('pointercancel', 2, 90, 140));
    expect(calls).toEqual(['strokeBegin', 'strokeCancel']);
  });

  test('a three-finger tap with one cancelled finger does not redo', () => {
    rec.down(touch('pointerdown', 1, 0));
    rec.down(touch('pointerdown', 2, 5, 140));
    rec.down(touch('pointerdown', 3, 10, 180));
    rec.up(touch('pointerup', 1, 70));
    rec.cancel(touch('pointercancel', 2, 80, 140));
    rec.up(touch('pointerup', 3, 90, 180));
    expect(calls).toEqual(['strokeBegin', 'strokeCancel']);
  });

  test('a four-finger tap with one cancelled finger does not toggle the UI', () => {
    for (const [id, t] of [[1, 0], [2, 5], [3, 10], [4, 15]]) rec.down(touch('pointerdown', id, t, 100 + id * 40));
    rec.cancel(touch('pointercancel', 3, 60, 220));
    for (const [id, t] of [[1, 70], [2, 80], [4, 90]]) rec.up(touch('pointerup', id, t, 100 + id * 40));
    expect(calls).toEqual(['strokeBegin', 'strokeCancel']);
  });
});
