import { describe, expect, test } from 'bun:test';
import { rasterizePolygon, rasterizePolygonCoverage, resolveSelMode, type SelPoint } from './selection';

/**
 * Polygon rasterization. `rasterizePolygon` is the binary selection fill;
 * `rasterizePolygonCoverage` is the anti-aliased variant Fill mode commits
 * through (v0.164.4) — added because the hard mask gave fill-mode silhouettes
 * jagged, stair-stepped edges next to the brush's own smooth ones.
 *
 * The two must agree on what is *inside*; they differ only at the boundary.
 *
 * Run with `bun test` (from `frontend/`).
 */

const W = 8;
const H = 8;

/** Axis-aligned rectangle as a closed polygon. */
const box = (x0: number, y0: number, x1: number, y1: number): SelPoint[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const coverageOf = (points: SelPoint[], w = W, h = H): Uint8Array => {
  const cov = new Uint8Array(w * h);
  rasterizePolygonCoverage(cov, w, h, points);
  return cov;
};

const at = (cov: Uint8Array, x: number, y: number, w = W): number => cov[y * w + x];

describe('rasterizePolygonCoverage — interior and exterior', () => {
  test('pixel-aligned interior is fully covered', () => {
    const cov = coverageOf(box(2, 2, 6, 6));
    expect(at(cov, 3, 3)).toBe(255);
    expect(at(cov, 5, 5)).toBe(255);
  });

  test('outside the polygon stays empty', () => {
    const cov = coverageOf(box(2, 2, 6, 6));
    expect(at(cov, 0, 0)).toBe(0);
    expect(at(cov, 7, 7)).toBe(0);
    expect(at(cov, 1, 3)).toBe(0);
    expect(at(cov, 6, 3)).toBe(0); // the box ends *at* x=6, so pixel 6 is outside
  });

  test('agrees with the binary rasterizer on pixel-aligned interiors', () => {
    const points = box(2, 1, 7, 5);
    const cov = coverageOf(points);
    const bin = new Uint8Array(W * H);
    rasterizePolygon(bin, W, H, points, 1);
    for (let i = 0; i < bin.length; i++) {
      if (bin[i]) expect(cov[i]).toBe(255);
    }
  });
});

describe('rasterizePolygonCoverage — anti-aliasing', () => {
  test('a half-pixel edge lands near half coverage', () => {
    const cov = coverageOf(box(1, 1, 4.5, 5));
    expect(at(cov, 3, 3)).toBe(255); // whole interior pixel
    expect(at(cov, 4, 3)).toBeGreaterThan(100); // the half-covered edge column
    expect(at(cov, 4, 3)).toBeLessThan(155);
    expect(at(cov, 5, 3)).toBe(0);
  });

  test('a quarter-pixel edge lands near quarter coverage', () => {
    const cov = coverageOf(box(1, 1, 4.25, 5));
    expect(at(cov, 4, 3)).toBeGreaterThan(30);
    expect(at(cov, 4, 3)).toBeLessThan(95);
  });

  test('a sloped edge produces a gradient, not a staircase', () => {
    // A triangle: the diagonal must show intermediate values.
    const cov = coverageOf([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 0, y: 8 }]);
    const partial = Array.from(cov).filter((v) => v > 0 && v < 255);
    expect(partial.length).toBeGreaterThan(4);
  });

  test('the binary rasterizer has no partial values (this is the difference)', () => {
    const bin = new Uint8Array(W * H);
    rasterizePolygon(bin, W, H, box(1, 1, 4.5, 5), 1);
    expect(Array.from(bin).every((v) => v === 0 || v === 1)).toBe(true);
  });
});

describe('rasterizePolygonCoverage — merging copies', () => {
  test('overlapping copies union to max, never summing past opaque', () => {
    const cov = new Uint8Array(W * H);
    rasterizePolygonCoverage(cov, W, H, box(1, 1, 5, 5));
    rasterizePolygonCoverage(cov, W, H, box(3, 3, 7, 7));
    expect(at(cov, 4, 4)).toBe(255); // in both copies — still exactly opaque
    expect(at(cov, 2, 2)).toBe(255);
    expect(at(cov, 6, 6)).toBe(255);
  });

  test('a soft edge is not darkened twice by an overlapping copy', () => {
    const edge = coverageOf(box(1, 1, 4.5, 5));
    const cov = new Uint8Array(W * H);
    rasterizePolygonCoverage(cov, W, H, box(1, 1, 4.5, 5));
    rasterizePolygonCoverage(cov, W, H, box(1, 1, 4.5, 5));
    expect(at(cov, 4, 3)).toBe(at(edge, 4, 3));
  });
});

describe('rasterizePolygonCoverage — even-odd', () => {
  test('a self-crossing scribble leaves its pockets unfilled', () => {
    // Bowtie: the two lobes fill, the crossing point does not double-fill.
    const cov = coverageOf([
      { x: 0, y: 0 },
      { x: 8, y: 8 },
      { x: 8, y: 0 },
      { x: 0, y: 8 },
    ]);
    expect(Array.from(cov).every((v) => v <= 255)).toBe(true);
    expect(at(cov, 1, 4)).toBeGreaterThan(0); // left lobe
    expect(at(cov, 6, 4)).toBeGreaterThan(0); // right lobe
    expect(at(cov, 4, 1)).toBe(0); // the gap above the crossing
  });
});

describe('rasterizePolygonCoverage — degenerate input', () => {
  test('fewer than three points is a no-op', () => {
    const cov = new Uint8Array(W * H);
    rasterizePolygonCoverage(cov, W, H, [{ x: 1, y: 1 }, { x: 5, y: 5 }]);
    expect(Array.from(cov).every((v) => v === 0)).toBe(true);
  });

  test('a polygon entirely off-canvas writes nothing and does not throw', () => {
    const cov = new Uint8Array(W * H);
    rasterizePolygonCoverage(cov, W, H, box(-40, -40, -20, -20));
    rasterizePolygonCoverage(cov, W, H, box(20, 20, 40, 40));
    expect(Array.from(cov).every((v) => v === 0)).toBe(true);
  });

  test('a polygon straddling the edge is clipped to the canvas', () => {
    const cov = coverageOf(box(-4, -4, 3, 3));
    expect(at(cov, 0, 0)).toBe(255);
    expect(at(cov, 2, 2)).toBe(255);
    expect(at(cov, 4, 4)).toBe(0);
    expect(cov.length).toBe(W * H); // nothing written out of bounds
  });

  test('a zero-area polygon writes nothing', () => {
    const cov = new Uint8Array(W * H);
    rasterizePolygonCoverage(cov, W, H, box(3, 3, 3, 3));
    expect(Array.from(cov).every((v) => v === 0)).toBe(true);
  });
});

/**
 * `resolveSelMode` — the sticky toolbar mode combined with the live Shift/Alt
 * modifiers (v0.173.0). Before the toolbar modes existed the modifiers were the
 * ONLY way to reach add/subtract/intersect, which left a pen-only tablet with
 * no way to reach them at all. Modifiers keep winning so the old muscle memory
 * still works on top of whatever the toolbar says.
 */
describe('resolveSelMode', () => {
  test('no modifiers → the sticky toolbar mode, whatever it is', () => {
    expect(resolveSelMode('replace', false, false)).toBe('replace');
    expect(resolveSelMode('add', false, false)).toBe('add');
    expect(resolveSelMode('subtract', false, false)).toBe('subtract');
    expect(resolveSelMode('intersect', false, false)).toBe('intersect');
  });

  test('modifiers override the sticky mode (Photoshop rules)', () => {
    expect(resolveSelMode('replace', true, false)).toBe('add');
    expect(resolveSelMode('replace', false, true)).toBe('subtract');
    expect(resolveSelMode('replace', true, true)).toBe('intersect');
  });

  test('a modifier overrides a non-replace sticky mode too', () => {
    expect(resolveSelMode('add', false, true)).toBe('subtract');
    expect(resolveSelMode('subtract', true, false)).toBe('add');
    expect(resolveSelMode('intersect', true, false)).toBe('add');
    expect(resolveSelMode('add', true, true)).toBe('intersect');
  });
});
