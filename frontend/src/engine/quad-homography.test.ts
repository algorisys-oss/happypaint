import { describe, expect, test } from 'bun:test';
import { quadHomography } from './compositor';

/**
 * `quadHomography` feeds DISTORT_VERTEX_SRC, which sets `gl_Position.w = p.z`
 * so the hardware interpolates uv perspective-correctly. That only rasterizes
 * as a quad while w > 0 across the unit square — let w touch or cross zero and
 * the quad wraps through infinity, smearing the source over the whole target.
 * Mesh warp hits this easily: a wide, shallow content bbox subdivides into
 * sliver cells whose near-parallel edges make the homography ill-conditioned.
 *
 * Run with `bun test` (from `frontend/`).
 */

/** w = g·u + h·v + 1 is affine in (u,v), so the corners bound it exactly. */
const minW = (m: Float32Array) => Math.min(1, m[2] + 1, m[5] + 1, m[2] + m[5] + 1);

const at = (m: Float32Array, u: number, v: number) => {
  const x = m[0] * u + m[3] * v + m[6];
  const y = m[1] * u + m[4] * v + m[7];
  const w = m[2] * u + m[5] * v + m[8];
  return { x: x / w, y: y / w };
};

const UNIT = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

describe('quadHomography', () => {
  test('an axis-aligned rectangle maps corner-for-corner', () => {
    const m = quadHomography([
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ]);
    UNIT.forEach((p, i) => {
      const got = at(m, p.x, p.y);
      const want = [
        { x: -0.5, y: -0.5 },
        { x: 0.5, y: -0.5 },
        { x: 0.5, y: 0.5 },
        { x: -0.5, y: 0.5 },
      ][i];
      expect(got.x).toBeCloseTo(want.x, 5);
      expect(got.y).toBeCloseTo(want.y, 5);
    });
  });

  test('a well-conditioned perspective quad keeps its projective term', () => {
    // A trapezoid — the 4-corner Distort case, where perspective is the point.
    const corners = [
      { x: -0.6, y: -0.5 },
      { x: 0.6, y: -0.5 },
      { x: 0.3, y: 0.5 },
      { x: -0.3, y: 0.5 },
    ];
    const m = quadHomography(corners);
    expect(minW(m)).toBeGreaterThan(0);
    // Projective, not affine: the g/h row must actually carry the perspective.
    expect(Math.abs(m[2]) + Math.abs(m[5])).toBeGreaterThan(1e-6);
    corners.forEach((want, i) => {
      const got = at(m, UNIT[i].x, UNIT[i].y);
      expect(got.x).toBeCloseTo(want.x, 5);
      expect(got.y).toBeCloseTo(want.y, 5);
    });
  });

  test('the sliver cell that smeared mesh warp across the canvas stays finite', () => {
    // Verbatim from a WARP_GRID cell that produced w = [1, −1.18, −0.59, 1.59]
    // before the guard, wrapping the quad through infinity (v0.164.1).
    const m = quadHomography([
      { x: -0.33433982025054676, y: -0.2419068844852338 },
      { x: -0.282552500373521, y: -0.2378537131950943 },
      { x: -0.2699168489877075, y: -0.2323724373579351 },
      { x: -0.31976897901285195, y: -0.24243548331966092 },
    ]);
    expect(minW(m)).toBeGreaterThan(0);
    for (const p of UNIT) {
      const got = at(m, p.x, p.y);
      expect(Number.isFinite(got.x)).toBe(true);
      expect(Number.isFinite(got.y)).toBe(true);
      // The cell must stay put, not stretch off toward infinity.
      expect(Math.abs(got.x)).toBeLessThan(1);
      expect(Math.abs(got.y)).toBeLessThan(1);
    }
  });

  test('w stays positive over every cell of a warped 12×12 mesh', () => {
    // A shallow, wide bbox (the shape that broke: a hatched band) sampled the way
    // redrawTransformed does, with one interior lattice point pulled hard.
    const N = 4;
    const pts: { x: number; y: number }[] = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        pts.push({ x: -0.45 + (0.9 * c) / (N - 1), y: -0.25 + (0.05 * r) / (N - 1) });
      }
    }
    pts[N + 2] = { x: pts[N + 2].x + 0.04, y: pts[N + 2].y + 0.3 };

    const cr = (a: number, b: number, c: number, d: number, t: number) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    };
    const sample = (u: number, v: number) => {
      const seg = N - 1;
      const clamp = (i: number) => (i < 0 ? 0 : i > N - 1 ? N - 1 : i);
      const grab = (cx: number, cy: number) => pts[clamp(cy) * N + clamp(cx)];
      const gu = u * seg, ix = Math.min(seg - 1, Math.max(0, Math.floor(gu))), tx = gu - ix;
      const gv = v * seg, iy = Math.min(seg - 1, Math.max(0, Math.floor(gv))), ty = gv - iy;
      const row = (cy: number, ax: 'x' | 'y') =>
        cr(grab(ix - 1, cy)[ax], grab(ix, cy)[ax], grab(ix + 1, cy)[ax], grab(ix + 2, cy)[ax], tx);
      return {
        x: cr(row(iy - 1, 'x'), row(iy, 'x'), row(iy + 1, 'x'), row(iy + 2, 'x'), ty),
        y: cr(row(iy - 1, 'y'), row(iy, 'y'), row(iy + 1, 'y'), row(iy + 2, 'y'), ty),
      };
    };

    const G = 12;
    for (let gy = 0; gy < G; gy++) {
      for (let gx = 0; gx < G; gx++) {
        const u0 = gx / G, u1 = (gx + 1) / G, v0 = gy / G, v1 = (gy + 1) / G;
        const m = quadHomography([
          sample(u0, v0), sample(u1, v0), sample(u1, v1), sample(u0, v1),
        ]);
        expect(minW(m)).toBeGreaterThan(0);
      }
    }
  });
});
