import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { envelopeOf, warpPoint, type EnvelopeEffect } from './envelope';
import {
  docToPlane,
  gridCamera,
  gridPlaneLines,
  onPlane,
  placeOnPlane,
  planeAtDepth,
  planeOf,
  planeRect,
  planeToDoc,
  slideOnPlane,
  type PlaneMark,
} from './perspective-grid';

const two = gridCamera([{ x: -800, y: 500 }, { x: 1800, y: 500 }], { x: 500, y: 800 })!;
const one = gridCamera([{ x: 700, y: 400 }], { x: 400, y: 800 })!;
const three = gridCamera([{ x: -800, y: 300 }, { x: 1800, y: 300 }, { x: 500, y: 2400 }], { x: 500, y: 800 })!;

const near = (a: { x: number; y: number }, b: { x: number; y: number }, tol = 1e-6) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

const rectSpec = (x: number, y: number, w: number, h: number): PathSpec => ({
  subpaths: [
    {
      closed: true,
      anchors: [
        { x, y, kind: 'corner' },
        { x: x + w, y, kind: 'corner' },
        { x: x + w, y: y + h, kind: 'corner' },
        { x, y: y + h, kind: 'corner' },
      ],
    },
  ],
  fill: { color: [1, 0, 0], opacity: 1 },
});

/** Where the mark itself puts a flat point. */
const markMap = (m: PlaneMark, p: { x: number; y: number }) => {
  const q = { x: m.basis.a * p.x + m.basis.c * p.y + m.basis.e, y: m.basis.b * p.x + m.basis.d * p.y + m.basis.f };
  return planeToDoc(m, q.x, q.y).p;
};

describe('perspective grid', () => {
  test('cameras for 1, 2 and 3 points; none for 0, 4 or an origin on a point', () => {
    expect(one).not.toBeNull();
    expect(two).not.toBeNull();
    expect(three).not.toBeNull();
    expect(gridCamera([], { x: 0, y: 0 })).toBeNull();
    expect(gridCamera([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], { x: 9, y: 9 })).toBeNull();
    expect(gridCamera([{ x: 500, y: 800 }], { x: 500, y: 800 })).toBeNull();
  });

  test('a floor line runs to its vanishing point; one unit is one pixel at the origin', () => {
    const { h, n } = planeOf(two, 'y');
    const m = { h, n, offset: 0 };
    expect(near(planeToDoc(m, 0, 0).p, { x: 500, y: 800 })).toBe(true);
    // Far along u: toward one of the two points.
    const far = planeToDoc(m, 1e9, 0).p;
    const toR = Math.hypot(far.x - 1800, far.y - 500);
    const toL = Math.hypot(far.x + 800, far.y - 500);
    expect(Math.min(toR, toL)).toBeLessThan(0.01);
    const step = planeToDoc(m, 1, 0).p;
    expect(Math.hypot(step.x - 500, step.y - 800)).toBeCloseTo(1, 2);
  });

  test('planes are oriented like the page: u goes right, not mirrored', () => {
    for (const cam of [one, two, three]) {
      for (const axis of ['x', 'y', 'z'] as const) {
        const { h, n } = planeOf(cam, axis);
        const m = { h, n, offset: 0 };
        const o = planeToDoc(m, 0, 0).p;
        const u = planeToDoc(m, 1, 0).p;
        const v = planeToDoc(m, 0, 1).p;
        expect(u.x - o.x).toBeGreaterThan(0);
        const cross = (u.x - o.x) * (v.y - o.y) - (u.y - o.y) * (v.x - o.x);
        expect(cross).toBeGreaterThan(0);
      }
    }
  });

  test('doc → plane → doc round trips; past the horizon is null', () => {
    const { h, n } = planeOf(two, 'y');
    const m = { h, n, offset: 0 };
    const q = docToPlane(m, { x: 640, y: 900 })!;
    expect(near(planeToDoc(m, q.x, q.y).p, { x: 640, y: 900 }, 1e-6)).toBe(true);
    // Above the horizon (y < 500) is not on the floor.
    expect(docToPlane(m, { x: 640, y: 400 })).toBeNull();
  });

  test('a shape put on a plane draws exactly where the plane puts its points', () => {
    const env = placeOnPlane(two, 'x', { x: 300, y: 600, w: 120, h: 80 })!;
    expect(env).not.toBeNull();
    const mark = onPlane(env)!;
    expect(mark).not.toBeNull();
    // Every flat point, not only the corners: the envelope's homography is the plane's.
    for (const p of [{ x: 300, y: 600 }, { x: 360, y: 640 }, { x: 410, y: 610 }, { x: 330, y: 675 }]) {
      expect(near(warpPoint(env, p), markMap(mark, p), 1e-6)).toBe(true);
    }
    // Its centre stays where it was.
    expect(near(warpPoint(env, { x: 360, y: 640 }), { x: 360, y: 640 }, 1e-6)).toBe(true);
  });

  test('sliding keeps it on the plane and moves the point under the pen', () => {
    const env = placeOnPlane(two, 'y', { x: 450, y: 850, w: 60, h: 40 })!;
    const mark = onPlane(env)!;
    const from = { x: 480, y: 870 };
    const to = { x: 700, y: 950 };
    const next = slideOnPlane(env, mark, from, to)!;
    expect(onPlane(next)).not.toBeNull();
    expect(near(warpPoint(next, { x: 480, y: 870 }), to, 1e-6)).toBe(true);
    // Toward the horizon it shrinks.
    const up = slideOnPlane(env, mark, from, { x: 480, y: 560 })!;
    const w0 = Math.hypot(env.pts[1].x - env.pts[0].x, env.pts[1].y - env.pts[0].y);
    const w1 = Math.hypot(up.pts[1].x - up.pts[0].x, up.pts[1].y - up.pts[0].y);
    expect(w1).toBeLessThan(w0 * 0.5);
    // Past the horizon: refused.
    expect(slideOnPlane(env, mark, from, { x: 480, y: 450 })).toBeNull();
  });

  test('a rectangle drawn on the plane has its corners under the press and the release', () => {
    const r = planeRect(two, 'y', { x: 400, y: 850 }, { x: 640, y: 950 })!;
    expect(r).not.toBeNull();
    // The press and release are corners of the plane rectangle.
    const all = r.env.pts;
    expect(all.some((c) => near(c, { x: 400, y: 850 }, 1e-6))).toBe(true);
    expect(all.some((c) => near(c, { x: 640, y: 950 }, 1e-6))).toBe(true);
    // The flat box is the rectangle's size in plane units.
    expect(r.box.w).toBeGreaterThan(0);
    expect(planeRect(two, 'y', { x: 400, y: 850 }, { x: 400, y: 400 })).toBeNull();
  });

  test('depth moves the plane along its normal; the shape stays on it', () => {
    const env = placeOnPlane(two, 'z', { x: 600, y: 600, w: 80, h: 80 })!;
    const mark = onPlane(env)!;
    const deeper = planeAtDepth(env, mark, 300)!;
    expect(onPlane(deeper)).not.toBeNull();
    expect(onPlane(deeper)!.offset).toBe(300);
    const moved = deeper.pts.some((p, k) => !near(p, env.pts[k], 1));
    expect(moved).toBe(true);
  });

  test('moving the shape with Select keeps it on its plane (no jump on the next slide)', () => {
    const env = placeOnPlane(two, 'x', { x: 300, y: 600, w: 120, h: 80 })!;
    const spec: PathSpec = { ...rectSpec(300, 600, 120, 80), effects: [env] };
    const A = { a: 0.8, b: 0.3, c: -0.2, d: 1.1, e: 40, f: -25 };
    const moved = affinePathSpec(spec, A);
    const e2 = envelopeOf(moved)!;
    const mark = onPlane(e2);
    expect(mark).not.toBeNull();
    // A zero-length slide changes nothing.
    const still = slideOnPlane(e2, mark!, { x: 350, y: 640 }, { x: 350, y: 640 })!;
    for (let k = 0; k < 4; k++) expect(near(still.pts[k], e2.pts[k], 1e-6)).toBe(true);
  });

  test('a corner dragged in Distort takes the shape off the grid', () => {
    const env = placeOnPlane(two, 'x', { x: 300, y: 600, w: 120, h: 80 })!;
    const bent: EnvelopeEffect = { ...env, pts: env.pts.map((p, k) => (k === 0 ? { x: p.x + 20, y: p.y } : p)) };
    expect(onPlane(bent)).toBeNull();
  });

  test('grid lines stop at the horizon', () => {
    const lines = gridPlaneLines(two, 'y', 64, 20);
    expect(lines.length).toBeGreaterThan(20);
    for (const [a, b] of lines) {
      expect(a.y).toBeGreaterThan(500 - 1e-6);
      expect(b.y).toBeGreaterThan(500 - 1e-6);
    }
    // A wall rises from the floor line.
    const wall = gridPlaneLines(two, 'x', 64, 10);
    expect(wall.some(([a, b]) => a.y < 800 - 10 || b.y < 800 - 10)).toBe(true);
  });
});
