import { describe, expect, test } from 'bun:test';
import { patchCoverage, patchSwatch } from './mixer-patch';

/**
 * Mixer patch load (artist feedback round 20): Alt-click with the Mixer loads
 * the brush with the brush-sized area under it, not one colour. The GPU holds
 * the patch; these helpers turn the read-back pickup (premultiplied, GL
 * bottom-up rows, float linear or 8-bit sRGB) into the strip's swatch and
 * decide whether there was anything to load.
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** size×size premultiplied 8-bit pixels from a (x, y-from-bottom) → rgba fn. */
const u8 = (size: number, f: (x: number, y: number) => [number, number, number, number]) => {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) px.set(f(x, y), (y * size + x) * 4);
  return px;
};

describe('patchSwatch', () => {
  test('flips GL rows so the top of the patch is the top of the swatch', () => {
    // Bottom row red, top row blue (GL row 0 = bottom).
    const px = u8(2, (_x, y) => (y === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const s = patchSwatch(px, 2, false, 2);
    expect([...s.slice(0, 4)]).toEqual([0, 0, 255, 255]); // top-left = blue
    expect([...s.slice(8, 12)]).toEqual([255, 0, 0, 255]); // bottom-left = red
  });

  test('keeps a horizontal gradient left to right', () => {
    const px = u8(4, (x) => [x * 80, 0, 0, 255]);
    const s = patchSwatch(px, 4, false, 4);
    const reds = [0, 1, 2, 3].map((x) => s[x * 4]);
    expect(reds).toEqual([0, 80, 160, 240]);
  });

  test('un-premultiplies', () => {
    const px = u8(1, () => [100, 50, 0, 128]);
    const s = patchSwatch(px, 1, false, 1);
    expect(s[0]).toBeCloseTo(199, -1);
    expect(s[3]).toBe(128);
  });

  test('float pixels are linear light: 0.5 linear encodes to ~188 sRGB', () => {
    const px = new Float32Array([0.5, 0.5, 0.5, 1]);
    const s = patchSwatch(px, 1, true, 1);
    expect(s[0]).toBeGreaterThan(185);
    expect(s[0]).toBeLessThan(191);
    expect(s[3]).toBe(255);
  });

  test('downsamples by averaging, weighting by coverage', () => {
    // 2×2 → 1×1: two opaque white, two transparent. Colour stays white.
    const px = u8(2, (x) => (x === 0 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const s = patchSwatch(px, 2, false, 1);
    expect(s[0]).toBe(255);
    expect(s[3]).toBeCloseTo(128, -1);
  });
});

describe('patchCoverage', () => {
  test('mean alpha, 0..1', () => {
    expect(patchCoverage(u8(2, () => [0, 0, 0, 0]), false)).toBe(0);
    expect(patchCoverage(u8(2, () => [9, 9, 9, 255]), false)).toBe(1);
    expect(patchCoverage(new Float32Array([0, 0, 0, 0.5, 0, 0, 0, 0]), true)).toBe(0.25);
  });
});
