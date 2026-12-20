import { describe, expect, test } from 'bun:test';
import { againMap, isIdentityMap } from './transform-again';
import { applyMap, rotateAbout, scaleMap, type Box } from './selection-transform';

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });
const close = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe('Transform Again (v0.252.11)', () => {
  test('a move repeats as the same distance, wherever the selection is now', () => {
    const m = againMap({ a: 1, b: 0, c: 0, d: 1, e: 40, f: -5 }, box(0, 0, 10, 10), box(500, 300, 10, 10));
    close(applyMap(m, { x: 500, y: 300 }), 540, 295);
  });

  test('a turn about the centre turns about the new centre', () => {
    const was = box(0, 0, 100, 50);
    const now = box(200, 200, 60, 60);
    const m = againMap(rotateAbout(was, Math.PI / 6), was, now);
    close(applyMap(m, { x: 230, y: 230 }), 230, 230); // the new centre stays put
    // and the angle is the same
    expect(Math.atan2(m.b, m.a)).toBeCloseTo(Math.PI / 6, 9);
  });

  test('a corner scale pins the same corner of the new box', () => {
    const was = box(10, 10, 100, 100);
    // drag the SE handle to (210, 210): ×2, NW pinned
    const s = scaleMap(was, 'se', { x: 210, y: 210 });
    const now = box(10, 10, 200, 200);
    const m = againMap(s, was, now);
    close(applyMap(m, { x: 10, y: 10 }), 10, 10);
    close(applyMap(m, { x: 210, y: 210 }), 410, 410);
  });

  test('an edge scale keeps the far edge and leaves the other axis alone', () => {
    const was = box(0, 0, 100, 40);
    const s = scaleMap(was, 'e', { x: 150, y: 20 }); // ×1.5 in x, west pinned
    const now = box(0, 0, 150, 40);
    const m = againMap(s, was, now);
    close(applyMap(m, { x: 0, y: 7 }), 0, 7);
    close(applyMap(m, { x: 150, y: 40 }), 225, 40);
  });

  test('identity is recognised', () => {
    expect(isIdentityMap({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })).toBe(true);
    expect(isIdentityMap({ a: 1, b: 0, c: 0, d: 1, e: 0.5, f: 0 })).toBe(false);
  });

  test('a reflection that also slides keeps its slide about the new centre', () => {
    const was = box(0, 0, 10, 10);
    // reflect across x = 5, then slide 3 along y: no single fixed point
    const m = againMap({ a: -1, b: 0, c: 0, d: 1, e: 10, f: 3 }, was, box(100, 100, 20, 20));
    close(applyMap(m, { x: 110, y: 110 }), 110, 113);
  });
});
