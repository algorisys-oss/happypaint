import { describe, expect, test } from 'bun:test';
import { affinePathSpec, cubicAt, segmentControls, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { boxFrame, envelopeOf, flatEnvelope, relattice, validEnvelope, warpPoint, warpUV, withEnvelope, withoutEnvelope, type EnvelopeEffect } from './envelope';
import { bakeCorners, geometryOf } from './live-corners';

const rect = (x: number, y: number, w: number, h: number): PathSpec => ({
  subpaths: [{ closed: true, anchors: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => ({ x: px, y: py, kind: 'corner' as const })) }],
  fill: { color: [1, 0, 0], opacity: 1 },
});

/** Points along every segment of the outline (for comparing two outlines). */
function sample(subs: readonly Subpath[], per = 16): Pt[] {
  const out: Pt[] = [];
  for (const s of subs) {
    const n = s.anchors.length;
    const segs = s.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const [p0, p1, p2, p3] = segmentControls(s.anchors[i], s.anchors[(i + 1) % n]);
      for (let k = 0; k < per; k++) out.push(cubicAt(p0, p1, p2, p3, k / per));
    }
  }
  return out;
}

/** Largest distance from each point of `a` to the polyline through `b`'s samples. */
function maxDev(a: Pt[], bSubs: readonly Subpath[]): number {
  const b = sample(bSubs, 64);
  let worst = 0;
  for (const p of a) {
    let best = Infinity;
    for (let i = 0; i < b.length; i++) {
      const q = b[i];
      const r = b[(i + 1) % b.length];
      const dx = r.x - q.x;
      const dy = r.y - q.y;
      const L = dx * dx + dy * dy;
      const t = L > 0 ? Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / L)) : 0;
      best = Math.min(best, Math.hypot(p.x - (q.x + dx * t), p.y - (q.y + dy * t)));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

const frame = boxFrame({ x: 100, y: 100, w: 200, h: 100 });

describe('envelope (v0.261.0)', () => {
  test('a flat lattice changes nothing', () => {
    for (const mode of ['free', 'perspective', 'mesh'] as const) {
      const env = flatEnvelope(frame, mode, 3, 2);
      const spec = withEnvelope(rect(100, 100, 200, 100), env);
      expect(maxDev(sample(geometryOf(spec)), rect(100, 100, 200, 100).subpaths)).toBeLessThan(0.3);
    }
  });

  test('free distort moves a corner exactly where its point went', () => {
    const env = flatEnvelope(frame, 'free');
    env.pts[1] = { x: 350, y: 60 }; // top right
    const g = geometryOf(withEnvelope(rect(100, 100, 200, 100), env));
    const corners = g[0].anchors.filter((a) => a.kind === 'corner');
    expect(corners.some((a) => Math.abs(a.x - 350) < 1e-9 && Math.abs(a.y - 60) < 1e-9)).toBe(true);
    expect(corners.some((a) => Math.abs(a.x - 100) < 1e-9 && Math.abs(a.y - 200) < 1e-9)).toBe(true);
  });

  test('perspective keeps straight sides straight and as single segments', () => {
    const env = flatEnvelope(frame, 'perspective');
    env.pts[0] = { x: 150, y: 100 };
    env.pts[1] = { x: 250, y: 100 }; // top narrower: a trapezoid
    const g = geometryOf(withEnvelope(rect(100, 100, 200, 100), env));
    expect(g[0].anchors.length).toBe(4);
    expect(g[0].anchors.every((a) => a.outX === undefined && a.inX === undefined)).toBe(true);
    // A projective map is not bilinear: the box's centre goes where the
    // trapezoid's diagonals cross, a third of the way down (sides 100 and
    // 200), not half way as a bilinear map would put it.
    const c = warpUV(env, 0.5, 0.5);
    expect(c.x).toBeCloseTo(200, 9);
    expect(c.y).toBeCloseTo(100 + 100 / 3, 9);
    // A line through the frame stays a line: three points on the diagonal stay collinear.
    const [a, b, d] = [warpUV(env, 0, 0), warpUV(env, 0.3, 0.3), warpUV(env, 1, 1)];
    expect(Math.abs((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x))).toBeLessThan(1e-6);
  });

  test('a mesh passes through every lattice point and bends smoothly', () => {
    const env = flatEnvelope(frame, 'mesh', 2, 2);
    env.pts[4] = { x: 230, y: 130 }; // the middle point
    for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) {
      const p = warpUV(env, j / 2, i / 2);
      const q = env.pts[i * 3 + j];
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-9);
    }
    // The outline follows the exact warp within the fit tolerance.
    const spec = withEnvelope(rect(120, 120, 160, 60), env);
    const exact = sample(rect(120, 120, 160, 60).subpaths, 32).map((p) => warpPoint(env, p));
    expect(maxDev(exact, geometryOf(spec))).toBeLessThan(0.35);
  });

  test('moving or turning the shape takes its distortion along exactly', () => {
    const env = flatEnvelope(frame, 'mesh', 2, 3);
    env.pts[5] = { x: 260, y: 170 };
    const spec = withEnvelope(rect(100, 100, 200, 100), env);
    const m = { a: Math.cos(0.7) * 1.5, b: Math.sin(0.7) * 1.5, c: -Math.sin(0.7) * 1.5, d: Math.cos(0.7) * 1.5, e: 40, f: -25 };
    const moved = geometryOf(affinePathSpec(spec, m));
    const expected = sample(geometryOf(spec), 32).map((p) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f }));
    expect(maxDev(expected, moved)).toBeLessThan(0.6);
  });

  test('another lattice keeps the look: free → mesh 2×2 reproduces a bilinear warp', () => {
    const env = flatEnvelope(frame, 'free');
    env.pts[3] = { x: 330, y: 240 };
    const mesh = relattice(env, 'mesh', 2, 2);
    expect(mesh.pts.length).toBe(9);
    for (const [u, v] of [[0.25, 0.25], [0.5, 0.8], [0.9, 0.1]]) {
      const a = warpUV(env, u, v);
      const b = warpUV(mesh, u, v);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
    }
  });

  test('Expand makes the distorted outline the points and drops the effect', () => {
    const env = flatEnvelope(frame, 'free');
    env.pts[2] = { x: 60, y: 230 };
    const spec = withEnvelope(rect(100, 100, 200, 100), env);
    const baked = bakeCorners(spec);
    expect(envelopeOf(baked)).toBeNull();
    expect(baked.effects).toBeUndefined();
    expect(maxDev(sample(geometryOf(spec)), baked.subpaths)).toBeLessThan(1e-6);
  });

  test('a stored envelope that cannot be used is ignored', () => {
    const env = flatEnvelope(frame, 'mesh', 2, 2);
    expect(validEnvelope(env)).toBe(true);
    const bad: EnvelopeEffect = { ...env, pts: env.pts.slice(1) };
    expect(validEnvelope(bad)).toBe(false);
    expect(envelopeOf(withEnvelope(rect(0, 0, 10, 10), bad))).toBeNull();
    expect(validEnvelope({ ...env, rows: 99 })).toBe(false);
    expect(validEnvelope({ ...env, frame: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 } })).toBe(false);
    // Hidden: not drawn, kept.
    const hidden = withEnvelope(rect(0, 0, 10, 10), { ...env, hidden: true });
    expect(envelopeOf(hidden)).toBeNull();
    expect(hidden.effects?.length).toBe(1);
  });

  test('withoutEnvelope keeps the other effects', () => {
    const spec: PathSpec = { ...rect(0, 0, 10, 10), effects: [{ kind: 'shadow', dx: 1, dy: 1, blur: 0, color: [0, 0, 0], opacity: 1 }, flatEnvelope(boxFrame({ x: 0, y: 0, w: 10, h: 10 }), 'free')] };
    const out = withoutEnvelope(spec);
    expect(out.effects?.map((e) => e.kind)).toEqual(['shadow']);
    expect(withoutEnvelope(rect(0, 0, 1, 1))).toEqual(rect(0, 0, 1, 1));
  });
});

describe('the paint bounds cover a distorted outline (v0.261.0)', () => {
  test('a corner dragged outside the box is inside the bounds', async () => {
    const { vectorSpecBounds } = await import('./vector-paths');
    const sq: PathSpec = {
      subpaths: [{ closed: true, anchors: [[400, 400], [600, 400], [600, 600], [400, 600]].map(([x, y]) => ({ x, y, kind: 'corner' as const })) }],
      fill: { color: [0.2, 0.5, 0.9], opacity: 1 },
    };
    const env = flatEnvelope(boxFrame({ x: 400, y: 400, w: 200, h: 200 }), 'free', 1, 1);
    const k = env.pts.findIndex((p) => p.x === 600 && p.y === 400);
    const bent = withEnvelope(sq, { ...env, pts: env.pts.map((p, i) => (i === k ? { x: 660, y: 360 } : p)) });
    const b = vectorSpecBounds(bent)!;
    expect(b.x + b.width).toBeGreaterThanOrEqual(660);
    expect(b.y).toBeLessThanOrEqual(360);
  });
});
