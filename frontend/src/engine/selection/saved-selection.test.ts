import { describe, expect, test } from 'bun:test';
import { decodeMaskRle, encodeMaskRle, MAX_RLE_RUNS, resampleMask, shiftMask } from './saved-selection';

/**
 * Saved selections (v0.194.0, Photoshop's Select › Save / Load Selection).
 * A selection is a binary mask, so a saved one is stored as run lengths in
 * the document's JSON metadata — where guides already live, so it travels
 * through autosave, the .happypaint file, import and export with no extra
 * plumbing. These are the pure pieces: the codec, and keeping a saved mask
 * aligned when the canvas is cropped / extended (shift) or scaled (resample).
 *
 * Run with `bun run test` (from `frontend/`).
 */

const mask = (w: number, h: number, on: (x: number, y: number) => boolean) => {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = on(x, y) ? 1 : 0;
  return m;
};

describe('RLE codec', () => {
  test('round-trips a shape exactly', () => {
    const m = mask(40, 30, (x, y) => (x - 20) ** 2 + (y - 15) ** 2 < 100);
    const s = encodeMaskRle(m)!;
    expect(Array.from(decodeMaskRle(s, 40, 30)!)).toEqual(Array.from(m));
  });

  test('a simple shape is compact (a few runs per row)', () => {
    const m = mask(400, 300, (x, y) => x > 50 && x < 350 && y > 40 && y < 260);
    expect(encodeMaskRle(m)!.length).toBeLessThan(3000);
  });

  test('empty and full masks', () => {
    for (const v of [0, 1]) {
      const m = new Uint8Array(64).fill(v);
      expect(Array.from(decodeMaskRle(encodeMaskRle(m)!, 8, 8)!)).toEqual(Array.from(m));
    }
  });

  test('a mask of the wrong size, or junk, decodes to null (never a wrong selection)', () => {
    const s = encodeMaskRle(new Uint8Array(100).fill(1))!;
    expect(decodeMaskRle(s, 20, 20)).toBeNull();
    expect(decodeMaskRle('not,rle,!!', 10, 10)).toBeNull();
    expect(decodeMaskRle('', 10, 10)).toBeNull();
  });

  test(`a noise-like mask past ${MAX_RLE_RUNS} runs is refused (null), not stored huge`, () => {
    const n = MAX_RLE_RUNS + 10;
    const m = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = i % 2;
    expect(encodeMaskRle(m)).toBeNull();
  });
});

describe('shiftMask (Canvas Size / crop / trim)', () => {
  test('extending the canvas moves the mask by the offset and pads with unselected', () => {
    const m = mask(4, 3, (x, y) => x === 1 && y === 1);
    const out = shiftMask(m, 4, 3, 6, 5, 2, 1); // new 6×5, old origin lands at (2,1)
    expect(out[(1 + 1) * 6 + (1 + 2)]).toBe(1);
    expect(out.reduce((a, v) => a + v, 0)).toBe(1);
  });

  test('cropping drops what falls outside', () => {
    const m = mask(4, 4, (x) => x >= 2);
    const out = shiftMask(m, 4, 4, 2, 4, -2, 0); // keep the right half
    expect(Array.from(out)).toEqual(new Array(8).fill(1));
  });
});

describe('resampleMask (Image Size)', () => {
  test('doubling keeps the shape, scaled', () => {
    const m = mask(4, 4, (x, y) => x < 2 && y < 2);
    const out = resampleMask(m, 4, 4, 8, 8);
    expect(out[0]).toBe(1);
    expect(out[3 * 8 + 3]).toBe(1);
    expect(out[4 * 8 + 4]).toBe(0);
  });
  test('identity size returns an equal mask', () => {
    const m = mask(5, 3, (x) => x % 2 === 0);
    expect(Array.from(resampleMask(m, 5, 3, 5, 3))).toEqual(Array.from(m));
  });
});
