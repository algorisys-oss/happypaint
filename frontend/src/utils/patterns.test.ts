import { describe, expect, test } from 'bun:test';
import { PATTERNS, PATTERN_TILE, patternCoverage, patternPixels } from './patterns';

/**
 * Built-in fill patterns (v0.191.0). Each is a coverage function over one
 * tile — 1 = colour A, 0 = colour B — so a pattern recolours with two
 * swatches and costs nothing to store. A tile must repeat seamlessly, or the
 * fill shows a seam every tile.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const A: [number, number, number] = [1, 0, 0];
const B: [number, number, number] = [0, 0, 1];
const S = PATTERN_TILE;

describe('every built-in pattern', () => {
  for (const p of PATTERNS) {
    test(`${p.id}: tiles seamlessly (period ${S} in x and y)`, () => {
      for (let i = 0; i < 64; i++) {
        const x = (i * 7.31) % S;
        const y = (i * 3.77) % S;
        const c = patternCoverage(p.id, x, y);
        expect(patternCoverage(p.id, x + S, y)).toBeCloseTo(c, 9);
        expect(patternCoverage(p.id, x, y + S)).toBeCloseTo(c, 9);
        expect(patternCoverage(p.id, x - S, y - S)).toBeCloseTo(c, 9);
      }
    });
    test(`${p.id}: uses both colours, coverage stays in 0..1`, () => {
      const { data } = patternPixels(p.id, A, B);
      let red = 0;
      let blue = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 200 && data[i + 2] < 55) red++;
        if (data[i + 2] > 200 && data[i] < 55) blue++;
        expect(data[i + 3]).toBe(255);
      }
      expect(red).toBeGreaterThan(0);
      expect(blue).toBeGreaterThan(0);
    });
  }
});

describe('patternPixels', () => {
  test(`one ${S}×${S} RGBA tile`, () => {
    const t = patternPixels('checker', A, B);
    expect([t.width, t.height, t.data.length]).toEqual([S, S, S * S * 4]);
  });

  test('checker: colour A in the first cell, B in the next', () => {
    const { data } = patternPixels('checker', A, B);
    const px = (x: number, y: number) => Array.from(data.slice((y * S + x) * 4, (y * S + x) * 4 + 3));
    expect(px(2, 2)).toEqual([255, 0, 0]);
    expect(px(S / 2 + 2, 2)).toEqual([0, 0, 255]);
  });

  test('edges are antialiased (supersampled), not stair-stepped', () => {
    const { data } = patternPixels('dots', A, B);
    let mixed = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 20 && data[i] < 235) mixed++;
    expect(mixed).toBeGreaterThan(0);
  });

  test('an unknown pattern id falls back to the first pattern, never throws', () => {
    expect(patternPixels('nope' as never, A, B).data).toEqual(patternPixels(PATTERNS[0].id, A, B).data);
  });
});
