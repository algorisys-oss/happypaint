import { describe, expect, test } from 'bun:test';
import { createStabilizer } from './stabilizer';

const pt = (x: number) => ({ x, y: 0, pressure: 0.5 });

/** Feed the cursor along x to `to` (doc px); return how far the brush trails it. */
function trail(strength: number, viewScale: number | undefined, to: number): number {
  const s = createStabilizer(strength, viewScale);
  let brush = 0;
  for (let x = 0; x <= to; x += 0.5) for (const p of s.next(pt(x))) brush = p.x;
  return to - brush;
}

describe('stabilizer string length', () => {
  test('is measured in screen px: the same on screen at every zoom', () => {
    // strength 0.5 → a 60 px string on screen.
    for (const zoom of [0.5, 1, 2, 4, 8]) {
      const docTrail = trail(0.5, zoom, 400);
      expect(docTrail * zoom).toBeCloseTo(60, 0);
    }
  });

  test('defaults to 100% zoom when no view scale is given', () => {
    expect(trail(0.5, undefined, 400)).toBeCloseTo(60, 0);
  });

  test('a bad view scale falls back to 100% rather than an infinite string', () => {
    expect(trail(0.5, 0, 400)).toBeCloseTo(60, 0);
  });
});
