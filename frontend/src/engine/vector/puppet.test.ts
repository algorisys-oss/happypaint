import { describe, expect, test } from 'bun:test';
import { affinePathSpec, cubicAt, segmentControls, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { bakeCorners, geometryOf } from './live-corners';
import {
  addPin,
  affinePuppet,
  mlsPoint,
  movePin,
  newPuppet,
  pinsOnPage,
  puppetOf,
  puppetPoint,
  removePin,
  resetPins,
  storedPuppet,
  unwarp,
  validPuppet,
  withPuppet,
  withoutPuppet,
  type PuppetEffect,
  type PuppetPin,
} from './puppet';

const rect = (x: number, y: number, w: number, h: number): PathSpec => ({
  subpaths: [{ closed: true, anchors: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => ({ x: px, y: py, kind: 'corner' as const })) }],
  fill: { color: [1, 0, 0], opacity: 1 },
});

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

const pin = (x: number, y: number, tx = x, ty = y): PuppetPin => ({ x, y, tx, ty });
const near = (a: Pt, b: Pt, tol = 1e-6) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
const warp = (pins: PuppetPin[], stretch = false): PuppetEffect => ({ ...newPuppet(undefined, stretch), pins });

describe('Puppet Warp map (v0.263.0)', () => {
  test('no pins, or pins left where they were, change nothing', () => {
    const v = { x: 37, y: -12 };
    expect(mlsPoint([], v)).toEqual(v);
    const still = [pin(0, 0), pin(100, 0), pin(50, 80)];
    expect(near(mlsPoint(still, v), v, 1e-9)).toBe(true);
    expect(near(mlsPoint(still, v, true), v, 1e-9)).toBe(true);
  });

  test('every pin lands exactly where it was put', () => {
    const pins = [pin(0, 0, 10, 5), pin(100, 0, 120, 40), pin(50, 80, 30, 90)];
    for (const p of pins) expect(near(mlsPoint(pins, { x: p.x, y: p.y }), { x: p.tx, y: p.ty }, 1e-9)).toBe(true);
    // And close by it, close by where it went: the map is continuous.
    const q = mlsPoint(pins, { x: 100.001, y: 0 });
    expect(near(q, { x: 120, y: 40 }, 0.05)).toBe(true);
  });

  test('one pin only moves the shape', () => {
    const pins = [pin(10, 10, 40, -20)];
    expect(near(mlsPoint(pins, { x: 200, y: 300 }), { x: 230, y: 270 }, 1e-9)).toBe(true);
  });

  test('two pins turned together turn the shape rigidly', () => {
    // Both pins turned 90° about (50, 0): every point turns with them.
    const pins = [pin(0, 0, 50, -50), pin(100, 0, 50, 50)];
    const out = mlsPoint(pins, { x: 50, y: 30 });
    expect(near(out, { x: 20, y: 0 }, 1e-9)).toBe(true);
  });

  test('rigid keeps the size; Stretch scales with the pins', () => {
    const pins = [pin(0, 0, -50, 0), pin(100, 0, 150, 0)]; // pulled apart to twice the gap
    // Halfway along and 20 above: rigid keeps the 20, stretch doubles it.
    expect(near(mlsPoint(pins, { x: 50, y: -20 }), { x: 50, y: -20 }, 1e-9)).toBe(true);
    expect(near(mlsPoint(pins, { x: 50, y: -20 }, true), { x: 50, y: -40 }, 1e-9)).toBe(true);
  });

  test('a held pin keeps its side still while another is dragged', () => {
    const pins = [pin(0, 0), pin(200, 0, 200, 80)];
    const left = mlsPoint(pins, { x: 5, y: 0 });
    const right = mlsPoint(pins, { x: 195, y: 0 });
    expect(Math.hypot(left.x - 5, left.y)).toBeLessThan(3);
    expect(right.y).toBeGreaterThan(70);
  });
});

describe('Puppet Warp on a shape (v0.263.0)', () => {
  test('geometryOf bends the outline; the pins land on it', () => {
    const w = warp([pin(100, 100), pin(300, 100, 300, 40), pin(300, 200), pin(100, 200)]);
    const g = geometryOf(withPuppet(rect(100, 100, 200, 100), w));
    // The top right corner went where its pin went.
    expect(g[0].anchors.some((a) => near(a, { x: 300, y: 40 }, 1e-6))).toBe(true);
    // The outline follows the exact map within the fit tolerance.
    const exact = sample(rect(100, 100, 200, 100).subpaths, 32).map((p) => puppetPoint(w, p));
    const drawn = sample(g, 64);
    let worst = 0;
    for (const p of exact) worst = Math.max(worst, Math.min(...drawn.map((q) => Math.hypot(p.x - q.x, p.y - q.y))));
    expect(worst).toBeLessThan(1);
  });

  test('no pins, or a hidden warp, draws the shape as it is', () => {
    const r = rect(0, 0, 10, 10);
    expect(geometryOf(withPuppet(r, newPuppet()))).toBe(r.subpaths);
    const hidden = { ...warp([pin(0, 0, 50, 50)]), hidden: true };
    expect(puppetOf(withPuppet(r, hidden))).toBeNull();
    expect(storedPuppet(withPuppet(r, hidden))).not.toBeNull();
  });

  test('a pin added where the shape is drawn now does not move it', () => {
    const w = warp([pin(0, 0, 20, 10), pin(200, 0, 210, 60)]);
    const at = puppetPoint(w, { x: 100, y: 50 });
    const r = unwarp(w, at);
    expect(near(r, { x: 100, y: 50 }, 1e-3)).toBe(true);
    const w2 = addPin(w, at)!;
    expect(w2.pins.length).toBe(3);
    expect(near(puppetPoint(w2, { x: 100, y: 50 }), at, 1e-3)).toBe(true);
  });

  test('move, remove and reset pins', () => {
    let w = warp([pin(0, 0), pin(100, 0)]);
    w = movePin(w, 1, { x: 100, y: 50 });
    expect(w.pins[1]).toEqual({ x: 100, y: 0, tx: 100, ty: 50 });
    expect(resetPins(w).pins[1]).toEqual({ x: 100, y: 0, tx: 100, ty: 0 });
    expect(removePin(w, 0).pins).toEqual([{ x: 100, y: 0, tx: 100, ty: 50 }]);
  });

  test('moving, turning or resizing the shape moves its pins exactly with it', () => {
    const w = warp([pin(100, 100), pin(300, 100, 320, 60), pin(200, 200, 180, 230)]);
    const spec = withPuppet(rect(100, 100, 200, 100), w);
    // A non-uniform scale and a turn, then a move.
    const m = { a: 1.5 * Math.cos(0.4), b: 1.5 * Math.sin(0.4), c: -0.7 * Math.sin(0.4), d: 0.7 * Math.cos(0.4), e: 40, f: -25 };
    const moved = affinePathSpec(spec, m);
    const ap = (p: Pt) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });
    // The map commutes with the move: warp(m v) = m warp(v), for any v.
    const mw = puppetOf(moved)!;
    for (const v of sample(rect(100, 100, 200, 100).subpaths, 8)) expect(near(puppetPoint(mw, ap(v)), ap(puppetPoint(w, v)), 1e-6)).toBe(true);
    // And the drawn corners are where the moved map puts them.
    const corners = geometryOf(moved)[0].anchors.filter((a) => a.kind === 'corner');
    for (const c of geometryOf(spec)[0].anchors.filter((a) => a.kind === 'corner')) expect(corners.some((d) => near(d, ap(c), 1e-6))).toBe(true);
    const pins = pinsOnPage(puppetOf(moved)!);
    expect(near(pins[1].at, ap({ x: 320, y: 60 }), 1e-9)).toBe(true);
    expect(near(pins[1].rest, ap({ x: 300, y: 100 }), 1e-9)).toBe(true);
    expect(affinePuppet(w, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }).frame).toEqual(w.frame);
  });

  test('Expand makes the warp real points and removes it', () => {
    const spec = withPuppet(rect(100, 100, 200, 100), warp([pin(100, 100), pin(300, 200, 360, 260)]));
    const flat = bakeCorners(spec);
    expect(flat.effects).toBeUndefined();
    expect(sample(flat.subpaths)).toEqual(sample(geometryOf(spec)));
    expect(withoutPuppet(spec).effects).toBeUndefined();
  });

  test('stored warps are checked before use', () => {
    expect(validPuppet(warp([pin(0, 0, 1, 1)]))).toBe(true);
    expect(validPuppet({ ...warp([pin(0, 0, Number.NaN, 1)]) })).toBe(false);
    expect(validPuppet({ ...warp([]), frame: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 } })).toBe(false);
    expect(validPuppet({ ...warp([]), pins: 'x' as unknown as PuppetPin[] })).toBe(false);
    const bad = { ...warp([pin(0, 0, 50, 50)]), frame: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 } };
    const r = rect(0, 0, 10, 10);
    expect(geometryOf(withPuppet(r, bad))).toBe(r.subpaths);
  });
});

describe('the paint bounds cover a warped outline (v0.263.0)', () => {
  test('a corner pulled outside the box is inside the bounds', async () => {
    const { vectorSpecBounds } = await import('./vector-paths');
    const w = warp([pin(400, 400), pin(600, 400, 680, 330), pin(400, 600), pin(600, 600)]);
    const b = vectorSpecBounds(withPuppet(rect(400, 400, 200, 200), w))!;
    expect(b.x + b.width).toBeGreaterThanOrEqual(680);
    expect(b.y).toBeLessThanOrEqual(330);
  });
});
