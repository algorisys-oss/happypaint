import { describe, expect, test } from 'bun:test';
import {
  ellipsePolygon,
  rasterizeContoursCoverage,
  rasterizeContoursEvenOdd,
  rasterizePolygon,
  rasterizePolygonCoverage,
  resolveSelMode,
  type SelPoint,
} from './selection';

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
 * `rasterizeContoursCoverage` — the anti-aliased sibling of
 * `rasterizeContoursEvenOdd`, for a *vector path* fill (one PathSpec is many
 * subpaths). It exists because the two things a path fill needs cannot be had
 * from the functions that came before it:
 *
 *  - `rasterizeContoursEvenOdd` shares one scanline tally across every contour,
 *    so a nested subpath cancels to a hole — but it writes a hard 0/1 mask, so
 *    every closed Pen fill had stair-stepped edges next to the brush's smooth
 *    ones.
 *  - `rasterizePolygonCoverage` is antialiased, but it is per-polygon and merges
 *    with **max**, so calling it once per contour *unions* them — a hole fills
 *    solid instead of being punched out.
 *
 * So this one gathers crossings from all contours into a single tally, like the
 * even-odd version, and accumulates partial coverage, like the coverage version.
 */

const contourCoverageOf = (contours: SelPoint[][], w = W, h = H): Uint8Array => {
  const cov = new Uint8Array(w * h);
  rasterizeContoursCoverage(cov, w, h, contours);
  return cov;
};

describe('rasterizeContoursCoverage — one contour', () => {
  test('a single contour is identical to the single-polygon rasterizer', () => {
    // Not merely similar: the shared-tally path must reduce exactly to the
    // existing one when there is nothing to share with.
    const poly = box(1.5, 1.25, 6.5, 6.75);
    expect(contourCoverageOf([poly])).toEqual(coverageOf(poly));
  });

  test('interior is fully covered and the outside stays empty', () => {
    const cov = contourCoverageOf([box(2, 2, 6, 6)]);
    expect(at(cov, 3, 3)).toBe(255);
    expect(at(cov, 5, 5)).toBe(255);
    expect(at(cov, 0, 0)).toBe(0);
    expect(at(cov, 7, 7)).toBe(0);
  });
});

describe('rasterizeContoursCoverage — nested contours punch holes', () => {
  test('a contour inside another cancels to a hole', () => {
    const cov = contourCoverageOf([box(1, 1, 7, 7), box(3, 3, 5, 5)]);
    expect(at(cov, 2, 2)).toBe(255); // ring
    expect(at(cov, 6, 6)).toBe(255); // ring
    expect(at(cov, 4, 4)).toBe(0); // hole
  });

  test('unioning per-contour would fill the hole — this is why the tally is shared', () => {
    // The bug this function exists to avoid, pinned so nobody "simplifies" it
    // back into a loop over rasterizePolygonCoverage.
    const unioned = new Uint8Array(W * H);
    rasterizePolygonCoverage(unioned, W, H, box(1, 1, 7, 7));
    rasterizePolygonCoverage(unioned, W, H, box(3, 3, 5, 5));
    expect(at(unioned, 4, 4)).toBe(255); // hole lost
    expect(at(contourCoverageOf([box(1, 1, 7, 7), box(3, 3, 5, 5)]), 4, 4)).toBe(0);
  });

  test('a hole edge is antialiased like an outer edge', () => {
    // Half-pixel hole boundary ⇒ the straddled column is partially covered,
    // not snapped to solid or empty.
    const cov = contourCoverageOf([box(1, 1, 7, 7), box(3.5, 2, 5, 6)]);
    const v = at(cov, 3, 3);
    expect(v).toBeGreaterThan(60);
    expect(v).toBeLessThan(195);
  });

  test('two disjoint contours both fill', () => {
    const cov = contourCoverageOf([box(0, 0, 3, 3), box(5, 5, 8, 8)]);
    expect(at(cov, 1, 1)).toBe(255);
    expect(at(cov, 6, 6)).toBe(255);
    expect(at(cov, 4, 4)).toBe(0);
  });
});

describe('rasterizeContoursCoverage — agreement with the binary version', () => {
  test('pixel-aligned interiors match rasterizeContoursEvenOdd exactly', () => {
    const contours = [box(1, 1, 7, 7), box(3, 3, 5, 5)];
    const cov = contourCoverageOf(contours);
    const mask = new Uint8Array(W * H);
    rasterizeContoursEvenOdd(mask, W, H, contours);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // Only the interior/exterior is required to agree; boundaries are where
        // the two deliberately differ.
        const c = at(cov, x, y);
        if (c === 255) expect(mask[y * W + x]).toBe(1);
        if (c === 0) expect(mask[y * W + x]).toBe(0);
      }
    }
  });

  test('the binary version has no partial values (this is the difference)', () => {
    const contours = [box(1.5, 1.5, 6.5, 6.5)];
    const mask = new Uint8Array(W * H);
    rasterizeContoursEvenOdd(mask, W, H, contours);
    expect([...mask].every((v) => v === 0 || v === 1)).toBe(true);
    expect([...contourCoverageOf(contours)].some((v) => v > 0 && v < 255)).toBe(true);
  });
});

describe('rasterizeContoursCoverage — merging and degenerate input', () => {
  test('a second call merges with max, never summing past opaque', () => {
    const cov = new Uint8Array(W * H);
    rasterizeContoursCoverage(cov, W, H, [box(1, 1, 5, 5)]);
    rasterizeContoursCoverage(cov, W, H, [box(3, 3, 7, 7)]);
    expect(at(cov, 4, 4)).toBe(255);
    expect(at(cov, 2, 2)).toBe(255);
    expect(at(cov, 6, 6)).toBe(255);
  });

  test('an overlapping repeat does not darken a soft edge twice', () => {
    const cov = new Uint8Array(W * H);
    rasterizeContoursCoverage(cov, W, H, [box(1, 1, 4.5, 5)]);
    const once = at(cov, 4, 3);
    rasterizeContoursCoverage(cov, W, H, [box(1, 1, 4.5, 5)]);
    expect(at(cov, 4, 3)).toBe(once);
  });

  test('no contours is a no-op and does not throw', () => {
    const cov = new Uint8Array(W * H);
    rasterizeContoursCoverage(cov, W, H, []);
    expect([...cov].every((v) => v === 0)).toBe(true);
  });

  test('contours with fewer than three points contribute nothing', () => {
    const cov = contourCoverageOf([[{ x: 1, y: 1 }, { x: 5, y: 5 }], [{ x: 2, y: 2 }]]);
    expect([...cov].every((v) => v === 0)).toBe(true);
  });

  test('a degenerate contour does not disturb a real one beside it', () => {
    const real = [box(2, 2, 6, 6)];
    const withJunk = [box(2, 2, 6, 6), [{ x: 3, y: 3 }, { x: 4, y: 4 }]];
    expect(contourCoverageOf(withJunk)).toEqual(contourCoverageOf(real));
  });

  test('contours entirely off-canvas write nothing and do not throw', () => {
    const cov = contourCoverageOf([box(-40, -40, -20, -20), box(20, 20, 40, 40)]);
    expect([...cov].every((v) => v === 0)).toBe(true);
  });

  test('a contour straddling the canvas edge is clipped', () => {
    const cov = contourCoverageOf([box(-3, -3, 3, 3)]);
    expect(at(cov, 0, 0)).toBe(255);
    expect(at(cov, 2, 2)).toBe(255);
    expect(at(cov, 5, 5)).toBe(0);
  });

  test('a zero-area contour writes nothing', () => {
    const cov = contourCoverageOf([box(3, 3, 3, 3)]);
    expect([...cov].every((v) => v === 0)).toBe(true);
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

describe('ellipsePolygon — segment count follows the size', () => {
  // A fixed 64-gon left 1 px+ flats on big ellipses (round 35). The chord's
  // sagitta must stay within ~0.1 px at any radius.
  const sagitta = (r: number, n: number) => r * (1 - Math.cos(Math.PI / n));
  test.each([10, 100, 1000, 4000])('radius %p keeps flats under 0.15 px', (r) => {
    const poly = ellipsePolygon({ x: 0, y: 0 }, { x: 2 * r, y: 2 * r });
    expect(poly.length).toBeGreaterThanOrEqual(64);
    expect(sagitta(r, poly.length)).toBeLessThan(0.15);
  });
  test('an explicit segment count is honoured', () => {
    expect(ellipsePolygon({ x: 0, y: 0 }, { x: 10, y: 10 }, 12)).toHaveLength(12);
  });
});
