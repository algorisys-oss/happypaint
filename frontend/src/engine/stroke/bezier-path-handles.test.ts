import { describe, expect, test } from 'bun:test';
import { cutOutHandle, setOutHandleOnly, type PathAnchor } from './bezier-path';

/**
 * Photoshop's mid-draw Pen gestures (artist round 32, Sumedh): after
 * click-dragging an anchor, Alt+click it to drop the out-handle so the next
 * segment starts fresh, or Alt+drag to aim the out-handle alone. The in-handle
 * (the curve already drawn) must not move in either case.
 */
const smooth = (): PathAnchor[] => [
  { x: 0, y: 0, kind: 'corner' },
  { x: 100, y: 0, inX: -30, inY: -10, outX: 30, outY: 10, kind: 'smooth' },
];

describe('cutOutHandle', () => {
  test('drops the out-handle, keeps the in-handle, makes a corner', () => {
    const a = cutOutHandle(smooth(), 1)[1];
    expect(a.outX).toBeUndefined();
    expect(a.outY).toBeUndefined();
    expect([a.inX, a.inY]).toEqual([-30, -10]);
    expect(a.kind).toBe('corner');
  });

  test('does not mutate its input, and ignores a bad index', () => {
    const src = smooth();
    cutOutHandle(src, 1);
    expect(src[1].outX).toBe(30);
    expect(cutOutHandle(src, 5)).toEqual(src);
  });
});

describe('setOutHandleOnly', () => {
  test('moves the out-handle alone — the in-handle stays put', () => {
    const a = setOutHandleOnly(smooth(), 1, 0, 50)[1];
    expect([a.outX, a.outY]).toEqual([0, 50]);
    expect([a.inX, a.inY]).toEqual([-30, -10]);
    expect(a.kind).toBe('corner');
  });

  test('on an anchor with no in-handle, adds just the out-handle', () => {
    const a = setOutHandleOnly(smooth(), 0, 20, 5)[0];
    expect([a.outX, a.outY]).toEqual([20, 5]);
    expect(a.inX).toBeUndefined();
  });
});
