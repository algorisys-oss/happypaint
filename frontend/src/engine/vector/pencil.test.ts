import { describe, expect, it } from 'bun:test';
import { cubicAt, segmentControls, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { locateOnSpec } from './cut';
import { fitFreehand } from './pencil';
import { expectWithinBudget } from '../../../test-support/timing-budget';

/** A deterministic wobble, like a hand: ±amp px. */
function jitter(seed: number) {
  let s = seed;
  return (amp: number) => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return ((s / 0x7fffffff) * 2 - 1) * amp;
  };
}
const asSpec = (sp: Subpath): PathSpec => ({ subpaths: [sp] }) as unknown as PathSpec;
/** The farthest any drawn point lies from the fitted outline. */
const worstOff = (pts: Pt[], sp: Subpath) => Math.max(...pts.map((p) => locateOnSpec(asSpec(sp), p, 1e9)!.dist));
/** The farthest the fitted outline strays from a reference curve f (distance function). */
function strays(sp: Subpath, dist: (p: Pt) => number): number {
  let worst = 0;
  const A = sp.anchors;
  const segs = sp.closed ? A.length : A.length - 1;
  for (let i = 0; i < segs; i++) {
    const [p0, p1, p2, p3] = segmentControls(A[i], A[(i + 1) % A.length]);
    for (let k = 0; k <= 16; k++) worst = Math.max(worst, dist(cubicAt(p0, p1, p2, p3, k / 16)));
  }
  return worst;
}

describe('fitFreehand', () => {
  it('a hand-drawn circle closes, with few smooth anchors, on the circle', () => {
    const j = jitter(7);
    const pts: Pt[] = [];
    for (let i = 0; i <= 400; i++) {
      const a = (i / 400) * Math.PI * 2;
      pts.push({ x: 300 + 100 * Math.cos(a) + j(0.6), y: 300 + 100 * Math.sin(a) + j(0.6) });
    }
    const sp = fitFreehand(pts, 2, { closeDist: 10 })!;
    expect(sp.closed).toBe(true);
    expect(sp.anchors.length).toBeLessThanOrEqual(8);
    expect(sp.anchors.every((a) => a.kind === 'smooth')).toBe(true);
    expect(strays(sp, (p) => Math.abs(Math.hypot(p.x - 300, p.y - 300) - 100))).toBeLessThan(2.5);
  });

  it('keeps a sharp turn as a corner (a V)', () => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 100; i++) pts.push({ x: i, y: i * 2 });
    for (let i = 1; i <= 100; i++) pts.push({ x: 100 + i, y: 200 - i * 2 });
    const sp = fitFreehand(pts, 1)!;
    expect(sp.closed).toBe(false);
    const tip = sp.anchors.find((a) => Math.hypot(a.x - 100, a.y - 200) < 3);
    expect(tip?.kind).toBe('corner');
    expect(sp.anchors.length).toBeLessThanOrEqual(4);
    expect(worstOff(pts, sp)).toBeLessThan(1.5);
  });

  it('a wobbly straight line is two anchors', () => {
    const j = jitter(3);
    const pts = Array.from({ length: 300 }, (_, i) => ({ x: i, y: 50 + j(0.4) }));
    const sp = fitFreehand(pts, 1.5)!;
    expect(sp.anchors.length).toBe(2);
    expect(sp.anchors[0].x).toBe(0);
    expect(sp.anchors[1].x).toBe(299);
  });

  it('an open curve stays open and follows the drawing within tolerance', () => {
    const pts = Array.from({ length: 600 }, (_, i) => ({ x: i, y: 100 + 60 * Math.sin(i / 60) }));
    const sp = fitFreehand(pts, 1, { closeDist: 10 })!;
    expect(sp.closed).toBe(false);
    expect(sp.anchors.length).toBeLessThan(14);
    expect(worstOff(pts, sp)).toBeLessThan(1.2);
  });

  it('a tap is nothing', () => {
    expect(fitFreehand([{ x: 1, y: 1 }], 1)).toBeNull();
    expect(fitFreehand([{ x: 1, y: 1 }, { x: 1.5, y: 1.2 }], 1)).toBeNull();
  });

  it('a looser tolerance gives fewer anchors', () => {
    const j = jitter(11);
    const pts = Array.from({ length: 800 }, (_, i) => ({ x: i, y: 100 + 40 * Math.sin(i / 25) + j(1) }));
    const tight = fitFreehand(pts, 0.75)!;
    const loose = fitFreehand(pts, 4)!;
    expect(loose.anchors.length).toBeLessThan(tight.anchors.length);
  });

  it('a square drawn by hand closes with four corners', () => {
    const j = jitter(5);
    const pts: Pt[] = [];
    const side = (ax: number, ay: number, bx: number, by: number) => {
      for (let i = 0; i < 100; i++) pts.push({ x: ax + ((bx - ax) * i) / 100 + j(0.3), y: ay + ((by - ay) * i) / 100 + j(0.3) });
    };
    side(0, 0, 200, 0);
    side(200, 0, 200, 200);
    side(200, 200, 0, 200);
    side(0, 200, 0, 0);
    pts.push({ x: 1, y: 1 });
    const sp = fitFreehand(pts, 1.5, { closeDist: 8 })!;
    expect(sp.closed).toBe(true);
    const corners = sp.anchors.filter((a) => a.kind === 'corner');
    expect(corners.length).toBe(4);
    expect(sp.anchors.length).toBeLessThanOrEqual(8);
  });

  it('is fast and sparse: 20 000 points in under 60 ms (best of 3), ~2 anchors per wave', () => {
    const j = jitter(9);
    const pts = Array.from({ length: 20000 }, (_, i) => ({ x: i * 0.2, y: 200 + 80 * Math.sin(i / 400) + j(0.5) }));
    let best = Infinity;
    let sp: Subpath | null = null;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      sp = fitFreehand(pts, 1.5);
      best = Math.min(best, performance.now() - t0);
    }
    expect(sp).not.toBeNull();
    // 4 000 px of a 502 px wave: 8 waves. Before split tangents were taken
    // over a window, the wobble made it ~200 anchors.
    expect(sp!.anchors.length).toBeLessThanOrEqual(30);
    // ~20 ms alone; the full parallel suite runs up to 2.5× slower.
    expectWithinBudget('fitFreehand 20 000 points', best, 60);
  });
});
