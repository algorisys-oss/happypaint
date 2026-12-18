import { describe, expect, it } from 'bun:test';
import { cubicAt, segmentControls, type PathAnchor, type PathSpec, type Pt } from '../stroke/bezier-path';
import { cutSpecAt, knifeSpec, locateOnSpec, thinPolyline, KNIFE_GAP } from './cut';
import { area, specArea } from './pathfinder';
import { expectWithinBudget } from '../../../test-support/timing-budget';

const c = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });
const style = { color: [0, 0, 0, 1] as [number, number, number, number], width: 2 };
const square = (s = 100): PathSpec =>
  ({ id: 'sq', stroke: style, fill: { color: [1, 0, 0, 1] }, subpaths: [{ closed: true, anchors: [c(0, 0), c(s, 0), c(s, s), c(0, s)] }] }) as unknown as PathSpec;
const K = 0.5522847498;
const circle = (r = 50): PathSpec =>
  ({
    id: 'ci',
    stroke: style,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: r, y: 0, inX: 0, inY: -r * K, outX: 0, outY: r * K, kind: 'smooth' },
          { x: 0, y: r, inX: r * K, inY: 0, outX: -r * K, outY: 0, kind: 'smooth' },
          { x: -r, y: 0, inX: 0, inY: r * K, outX: 0, outY: -r * K, kind: 'smooth' },
          { x: 0, y: -r, inX: -r * K, inY: 0, outX: r * K, outY: 0, kind: 'smooth' },
        ],
      },
    ],
  }) as unknown as PathSpec;
const line = (): PathSpec => ({ id: 'ln', stroke: style, subpaths: [{ closed: false, anchors: [c(0, 0), c(50, 0), c(100, 0)] }] }) as unknown as PathSpec;

/** Points along every segment of every subpath (for "nothing moved" checks). */
function outline(spec: PathSpec, per = 16): Pt[] {
  const out: Pt[] = [];
  for (const sp of spec.subpaths) {
    const n = sp.anchors.length;
    const segs = sp.closed ? n : n - 1;
    for (let g = 0; g < segs; g++) {
      const [p0, p1, p2, p3] = segmentControls(sp.anchors[g], sp.anchors[(g + 1) % n]);
      for (let k = 0; k <= per; k++) out.push(cubicAt(p0, p1, p2, p3, k / per));
    }
  }
  return out;
}
/** How far the outline `a` strays from the outline of `b`, at most. */
const farthest = (a: Pt[], b: PathSpec) => Math.max(...a.map((p) => locateOnSpec(b, p, 1e9)!.dist));

describe('locateOnSpec', () => {
  it('finds the point under the pointer inside a curve, not the nearest sample', () => {
    const ci = circle(50);
    const a = Math.PI / 5;
    const loc = locateOnSpec(ci, { x: 50 * Math.cos(a) * 1.02, y: 50 * Math.sin(a) * 1.02 }, 5)!;
    expect(loc).not.toBeNull();
    expect(Math.hypot(loc.x, loc.y)).toBeCloseTo(50, 0);
    expect(Math.atan2(loc.y, loc.x)).toBeCloseTo(a, 2);
  });
  it('is null off the outline', () => {
    expect(locateOnSpec(square(), { x: 50, y: 50 }, 4)).toBeNull();
  });
});

describe('Scissors (cutSpecAt)', () => {
  it('opens a closed square at the cut point, outline unchanged', () => {
    const sq = square();
    const out = cutSpecAt(sq, { sub: 0, seg: 0, t: 0.5 })!;
    expect(out).toHaveLength(1);
    const sp = out[0].subpaths[0];
    expect(sp.closed).toBe(false);
    expect(sp.anchors).toHaveLength(6);
    expect(sp.anchors[0]).toMatchObject({ x: 50, y: 0 });
    expect(sp.anchors[5]).toMatchObject({ x: 50, y: 0 });
    expect(out[0].id).toBe('sq');
    expect(farthest(outline(sq), out[0])).toBeLessThan(1e-4);
  });
  it('cuts a closed path at an existing anchor without a new point', () => {
    const out = cutSpecAt(square(), { sub: 0, seg: 1, t: 0 })!;
    const sp = out[0].subpaths[0];
    expect(sp.anchors).toHaveLength(5);
    expect(sp.anchors[0]).toMatchObject({ x: 100, y: 0 });
    expect(sp.anchors[4]).toMatchObject({ x: 100, y: 0 });
  });
  it('splits a circle inside a curve exactly (de Casteljau), the ends free of stray handles', () => {
    const ci = circle();
    const out = cutSpecAt(ci, { sub: 0, seg: 0, t: 0.3 })!;
    const sp = out[0].subpaths[0];
    expect(sp.closed).toBe(false);
    expect(sp.anchors[0].inX).toBeUndefined();
    expect(sp.anchors[sp.anchors.length - 1].outX).toBeUndefined();
    expect(farthest(outline(ci, 64), out[0])).toBeLessThan(1e-4);
    expect(farthest(outline(out[0], 64), ci)).toBeLessThan(1e-4);
  });
  it('splits an open path into two objects; the second is new (no id)', () => {
    const out = cutSpecAt(line(), { sub: 0, seg: 0, t: 0.5 })!;
    expect(out).toHaveLength(2);
    expect(out[0].subpaths[0].anchors.map((a) => a.x)).toEqual([0, 25]);
    expect(out[1].subpaths[0].anchors.map((a) => a.x)).toEqual([25, 50, 100]);
    expect(out[0].id).toBe('ln');
    expect(out[1].id).toBeUndefined();
    expect(out[1].stroke).toEqual(line().stroke);
  });
  it('splits an open subpath of a compound shape into two subpaths of it', () => {
    const sq = square();
    const comp = { ...sq, subpaths: [...sq.subpaths, line().subpaths[0]] };
    const out = cutSpecAt(comp, { sub: 1, seg: 1, t: 0 })!;
    expect(out).toHaveLength(1);
    expect(out[0].subpaths).toHaveLength(3);
  });
  it('refuses a cut at an open path end', () => {
    expect(cutSpecAt(line(), { sub: 0, seg: 0, t: 0 })).toBeNull();
    expect(cutSpecAt(line(), { sub: 0, seg: 1, t: 1 })).toBeNull();
  });
  it('leaves a symbol copy', () => {
    const sq = { ...square(), symbol: { id: 's', instance: 'i' } } as unknown as PathSpec;
    expect(cutSpecAt(sq, { sub: 0, seg: 0, t: 0.5 })![0].symbol).toBeUndefined();
  });
});

describe('Knife (knifeSpec)', () => {
  it('cuts a square in two along a straight drag across it', () => {
    const sq = square();
    const out = knifeSpec(sq, [{ x: 50, y: -20 }, { x: 50, y: 120 }])!;
    expect(out).toHaveLength(2);
    const areas = out.map((s) => area(specArea(s)));
    for (const a of areas) expect(a).toBeCloseTo(5000, -1);
    // The gap is invisible: together they cover the square but a sliver.
    expect(areas[0] + areas[1]).toBeGreaterThan(10000 - 100 * KNIFE_GAP - 0.1);
    for (const s of out) {
      expect(s.fill).toEqual(sq.fill);
      expect(s.stroke).toEqual(sq.stroke);
      expect(s.id).toBeUndefined();
    }
  });
  it('a bent drag makes bent pieces; a zig-zag across makes more', () => {
    const sq = square();
    const out = knifeSpec(sq, [{ x: -10, y: 30 }, { x: 50, y: 70 }, { x: 110, y: 30 }])!;
    expect(out).toHaveLength(2);
    const zig = knifeSpec(sq, [{ x: 20, y: -10 }, { x: 40, y: 110 }, { x: 60, y: -10 }, { x: 80, y: 110 }])!;
    expect(zig).toHaveLength(4);
  });
  it('keeps a circle curved: few anchors, still on the circle', () => {
    const out = knifeSpec(circle(50), [{ x: 0, y: -80 }, { x: 0, y: 80 }])!;
    expect(out).toHaveLength(2);
    let worst = 0;
    for (const s of out) {
      expect(s.subpaths[0].anchors.length).toBeLessThan(12);
      for (const p of outline(s, 8)) {
        const r = Math.hypot(p.x, p.y);
        // On the arc, or on the straight cut (x ≈ 0).
        const off = Math.min(Math.abs(r - 50), Math.abs(p.x));
        if (off > worst) worst = off;
      }
    }
    // 2.7 px before the refit used Schneider's fit (v0.243.0).
    expect(worst).toBeLessThan(0.3);
  });
  it('leaves a shape alone when the drag stops inside it or misses', () => {
    expect(knifeSpec(square(), [{ x: 50, y: -20 }, { x: 50, y: 60 }])).toBeNull();
    expect(knifeSpec(square(), [{ x: 200, y: -20 }, { x: 200, y: 120 }])).toBeNull();
    expect(knifeSpec(square(), [{ x: 20, y: 20 }, { x: 80, y: 80 }])).toBeNull();
  });
  it('ignores an open, unfilled path', () => {
    expect(knifeSpec(line(), [{ x: 50, y: -20 }, { x: 50, y: 20 }])).toBeNull();
  });
  it('a ring (a hole) cut across gives two C-shapes', () => {
    const outer = square(100).subpaths[0];
    const hole = { closed: true, anchors: [c(30, 30), c(70, 30), c(70, 70), c(30, 70)] };
    const ring = { ...square(), subpaths: [outer, hole] };
    const out = knifeSpec(ring, [{ x: 50, y: -10 }, { x: 50, y: 110 }])!;
    expect(out).toHaveLength(2);
    for (const s of out) expect(area(specArea(s))).toBeCloseTo((10000 - 1600) / 2, -1);
  });
  it('is fast: a 400-point drag across a 2 000-anchor shape in under 60 ms', () => {
    const N = 2000;
    const anchors: PathAnchor[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const r = 300 + 20 * Math.sin(a * 40);
      anchors.push(c(r * Math.cos(a), r * Math.sin(a)));
    }
    const big = { id: 'b', stroke: style, fill: { color: [0, 0, 1, 1] }, subpaths: [{ closed: true, anchors }] } as unknown as PathSpec;
    const drag: Pt[] = [];
    for (let i = 0; i <= 400; i++) drag.push({ x: -400 + i * 2, y: 30 * Math.sin(i / 20) + (i % 2) * 0.05 });
    let best = Infinity;
    let out: PathSpec[] | null = null;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      out = knifeSpec(big, thinPolyline(drag, 0.25));
      best = Math.min(best, performance.now() - t0);
    }
    expect(out).not.toBeNull();
    expect(out!.length).toBeGreaterThanOrEqual(2);
    expectWithinBudget('knifeSpec, 400-point drag across 2 000 anchors', best, 60);
  });
});

describe('thinPolyline', () => {
  it('drops points on a straight run, keeps bends', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: 0 }));
    pts.push({ x: 49, y: 30 });
    const thin = thinPolyline(pts, 0.25);
    expect(thin).toEqual([{ x: 0, y: 0 }, { x: 49, y: 0 }, { x: 49, y: 30 }]);
  });
});

describe('Scissors on a straight segment (v0.243.0)', () => {
  it('cuts where the click is, not at the cubic parameter', () => {
    const ln = line();
    const loc = locateOnSpec(ln, { x: 20, y: 1 }, 4)!;
    const out = cutSpecAt(ln, loc)!;
    expect(out[0].subpaths[0].anchors[1].x).toBeCloseTo(20, 3);
    expect(out[1].subpaths[0].anchors[0].x).toBeCloseTo(20, 3);
  });
});
