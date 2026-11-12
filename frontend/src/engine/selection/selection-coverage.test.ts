import { describe, expect, test } from 'bun:test';
import { combineCoverage, dilateMask, erodeMask, featherMask, invertCoverage, isFullCoverage, smoothMask, type SelMode } from './selection';

/**
 * Soft selection (v0.195.0): the selection mask holds coverage 0..255 instead
 * of 0/1, so a pixel can be partly selected (Photoshop / Krita semantics).
 *
 * The rule that keeps every existing feature intact: on a HARD mask (only 0
 * and 255) each operation must give exactly the old binary answer — union,
 * difference, intersection, complement, grow, shrink. These tests check that
 * against naive references, then pin the soft behaviour.
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** Deterministic pseudo-random (so a failure reproduces). */
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
const hardMask = (n: number, seed: number) => {
  const r = rng(seed);
  return Uint8Array.from({ length: n }, () => (r() < 0.4 ? 255 : 0));
};
const softMask = (n: number, seed: number) => {
  const r = rng(seed);
  return Uint8Array.from({ length: n }, () => Math.floor(r() * 256));
};

describe('combineCoverage', () => {
  const binary: Record<Exclude<SelMode, 'replace'>, (a: boolean, b: boolean) => boolean> = {
    add: (a, b) => a || b,
    subtract: (a, b) => a && !b,
    intersect: (a, b) => a && b,
  };
  for (const mode of ['add', 'subtract', 'intersect'] as const) {
    test(`${mode} on hard masks is the binary ${mode}`, () => {
      const a = hardMask(500, 1);
      const b = hardMask(500, 2);
      const out = combineCoverage(a, b, mode);
      for (let i = 0; i < a.length; i++) expect(out[i]).toBe(binary[mode](a[i] === 255, b[i] === 255) ? 255 : 0);
    });
  }

  test('replace is the new selection, a copy', () => {
    const b = softMask(50, 3);
    const out = combineCoverage(softMask(50, 4), b, 'replace');
    expect(Array.from(out)).toEqual(Array.from(b));
    expect(out).not.toBe(b);
  });

  test('soft rules: add = max, intersect = min, subtract = a × (1 − b)', () => {
    const a = Uint8Array.from([200, 100, 255, 0, 128]);
    const b = Uint8Array.from([100, 200, 128, 128, 255]);
    expect(Array.from(combineCoverage(a, b, 'add'))).toEqual([200, 200, 255, 128, 255]);
    expect(Array.from(combineCoverage(a, b, 'intersect'))).toEqual([100, 100, 128, 0, 128]);
    expect(Array.from(combineCoverage(a, b, 'subtract'))).toEqual([
      Math.round((200 * 155) / 255), Math.round((100 * 55) / 255), Math.round((255 * 127) / 255), 0, 0,
    ]);
  });

  test('no committed selection: add is the new one, subtract / intersect are empty', () => {
    const b = softMask(20, 5);
    expect(Array.from(combineCoverage(null, b, 'add'))).toEqual(Array.from(b));
    expect(combineCoverage(null, b, 'subtract').every((v) => v === 0)).toBe(true);
    expect(combineCoverage(null, b, 'intersect').every((v) => v === 0)).toBe(true);
  });

  test('inputs are left alone', () => {
    const a = softMask(30, 6);
    const b = softMask(30, 7);
    const a0 = a.slice();
    const b0 = b.slice();
    for (const mode of ['replace', 'add', 'subtract', 'intersect'] as const) combineCoverage(a, b, mode);
    expect(Array.from(a)).toEqual(Array.from(a0));
    expect(Array.from(b)).toEqual(Array.from(b0));
  });
});

describe('invertCoverage / isFullCoverage', () => {
  test('255 − v, self-inverse', () => {
    const m = softMask(100, 8);
    const inv = invertCoverage(m);
    for (let i = 0; i < m.length; i++) expect(inv[i]).toBe(255 - m[i]);
    expect(Array.from(invertCoverage(inv))).toEqual(Array.from(m));
  });
  test('full means every pixel at 255', () => {
    expect(isFullCoverage(new Uint8Array(10).fill(255))).toBe(true);
    const m = new Uint8Array(10).fill(255);
    m[4] = 254;
    expect(isFullCoverage(m)).toBe(false);
  });
});

/** Naive square-window extreme, window clipped to the canvas. */
const naive = (m: Uint8Array, w: number, h: number, r: number, max: boolean) => {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = max ? 0 : 255;
      for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) {
        for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) {
          v = max ? Math.max(v, m[yy * w + xx]) : Math.min(v, m[yy * w + xx]);
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
};

describe('grow / shrink (greyscale dilate / erode)', () => {
  const W = 23;
  const H = 17;
  for (const r of [1, 2, 5, 30]) {
    test(`radius ${r}: matches the square-window max / min, hard and soft`, () => {
      for (const m of [hardMask(W * H, r), softMask(W * H, r + 100)]) {
        expect(Array.from(dilateMask(m, W, H, r))).toEqual(Array.from(naive(m, W, H, r, true)));
        expect(Array.from(erodeMask(m, W, H, r))).toEqual(Array.from(naive(m, W, H, r, false)));
      }
    });
  }

  test('shrinking a full selection keeps it full (the canvas edge is not eaten)', () => {
    const m = new Uint8Array(W * H).fill(255);
    expect(isFullCoverage(erodeMask(m, W, H, 4))).toBe(true);
  });

  test('a soft edge moves outward keeping its softness', () => {
    const row = Uint8Array.from([0, 0, 0, 64, 128, 255, 255, 255, 255]);
    expect(Array.from(dilateMask(row, 9, 1, 1))).toEqual([0, 0, 64, 128, 255, 255, 255, 255, 255]);
  });
});

describe('feather / smooth', () => {
  // Photoshop's feather radius is a Gaussian's sigma (artist feedback round
  // 35: a 50 px feather looked like nothing). A hard edge feathered by R must
  // therefore follow the normal CDF: 50% on the edge, ~16% at R outside it,
  // ~2% at 2R, and nothing left by 4R.
  test('feather radius is a Gaussian sigma (Photoshop parity)', () => {
    const W = 1200;
    const edge = 600; // pixels [edge, W) selected
    const m = new Uint8Array(W);
    m.fill(255, edge);
    for (const R of [10, 50, 100]) {
      const f = featherMask(m, W, 1, R);
      // Pixel centres sit at i + 0.5, so the edge falls between edge-1 and edge.
      expect(Math.abs((f[edge - 1] + f[edge]) / 2 - 127.5)).toBeLessThan(4);
      expect(Math.abs(f[edge - R] / 255 - 0.159)).toBeLessThan(0.03);
      expect(Math.abs(f[edge + R - 1] / 255 - 0.841)).toBeLessThan(0.03);
      expect(f[edge - 2 * R] / 255).toBeLessThan(0.05);
      expect(f[edge - 4 * R]).toBe(0);
      expect(f[edge + 4 * R]).toBe(255);
    }
  });
  test('a large feather is visibly soft — the 50 px case the artist reported', () => {
    const m = new Uint8Array(400 * 400);
    for (let y = 100; y < 300; y++) m.fill(255, y * 400 + 100, y * 400 + 300);
    const f = featherMask(m, 400, 400, 50);
    expect(f[200 * 400 + 200]).toBeGreaterThan(200); // centre still mostly selected
    expect(f[200 * 400 + 100]).toBeLessThan(160); // on the edge: about half
    expect(f[200 * 400 + 60]).toBeGreaterThan(20); // 40 px outside still catches some
  });
  test('radius up to 1000 px stays finite and monotone across an edge', () => {
    const W = 3000;
    const m = new Uint8Array(W);
    m.fill(255, 1500);
    const f = featherMask(m, W, 1, 1000);
    for (let i = 1; i < W; i++) expect(f[i]).toBeGreaterThanOrEqual(f[i - 1]);
  });
  test('cropping to the selection does not change the result', () => {
    // A blob feathered alone in a big canvas must match the same blob in a
    // canvas just large enough to hold its blur.
    const blob = (w: number, h: number, ox: number, oy: number) => {
      const m = new Uint8Array(w * h);
      for (let y = 0; y < 12; y++) for (let x = 0; x < 9; x++) m[(oy + y) * w + ox + x] = (x * 31 + y * 17) % 256;
      return m;
    };
    const big = featherMask(blob(300, 200, 140, 90), 300, 200, 6);
    const small = featherMask(blob(80, 80, 30, 30), 80, 80, 6);
    for (let y = 0; y < 80; y++) {
      for (let x = 0; x < 80; x++) expect(big[(y + 60) * 300 + x + 110]).toBe(small[y * 80 + x]);
    }
  });
  test('feather blurs soft coverage proportionally', () => {
    const m = new Uint8Array(9).fill(102); // 40%
    expect(Array.from(featherMask(m, 9, 1, 2))).toEqual(new Array(9).fill(102));
  });
  test('smooth gives a hard result (0 / 255)', () => {
    const out = smoothMask(softMask(400, 9), 20, 20, 2);
    expect(out.every((v) => v === 0 || v === 255)).toBe(true);
  });
});
