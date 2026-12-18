import { describe, expect, test } from 'bun:test';
import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { cubicAt, flattenSubpath } from '../stroke/bezier-path';
import { anchorCount, fitCubics, isCornerAnchor, simplifySpec, simplifySubpath } from './simplify';
import { shapeToSubpath } from './shape-paths';
import { expectWithinBudget } from '../../../test-support/timing-budget';

/**
 * Simplify (v0.242.0): fewer anchors, the same outline within the tolerance,
 * corners kept exactly, never more anchors than before. The oracle is the
 * original outline itself: every point of the old shape must lie within the
 * tolerance of the new one, and the new one within tolerance of the old.
 */

const corner = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });

/** Worst distance from any point of `a` to the polyline `b` (one-sided Hausdorff). */
function hausdorff(a: Pt[], b: Pt[]): number {
  let worst = 0;
  for (const p of a) {
    let best = Infinity;
    for (let i = 0; i + 1 < b.length; i++) {
      const q = b[i], r = b[i + 1];
      const dx = r.x - q.x, dy = r.y - q.y;
      const L2 = dx * dx + dy * dy;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(p.x - (q.x + t * dx), p.y - (q.y + t * dy)));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}
const outline = (sp: Subpath) => {
  const pts = flattenSubpath(sp, 0.5);
  return sp.closed ? [...pts, pts[0]] : pts;
};
const both = (a: Subpath, b: Subpath) => Math.max(hausdorff(outline(a), outline(b)), hausdorff(outline(b), outline(a)));

/** A circle as a dense corner polygon (what a trace or an SVG import gives). */
function densePolygonCircle(n: number, r = 100, cx = 200, cy = 200): Subpath {
  const anchors: PathAnchor[] = [];
  for (let i = 0; i < n; i++) anchors.push(corner(cx + r * Math.cos((i * 2 * Math.PI) / n), cy + r * Math.sin((i * 2 * Math.PI) / n)));
  return { closed: true, anchors };
}

describe('fitCubics', () => {
  test('points on one cubic come back as one cubic', () => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 50; i++) {
      const t = i / 50;
      pts.push(cubicAt({ x: 0, y: 0 }, { x: 80, y: 150 }, { x: 220, y: 150 }, { x: 300, y: 0 }, t));
    }
    // With the true end tangents (Simplify passes the anchors' own).
    const n = Math.hypot(80, 150);
    const c = fitCubics(pts, 0.25, { x: 80 / n, y: 150 / n }, { x: -80 / n, y: 150 / n });
    expect(c.length).toBe(1);
    expect(c[0][0]).toEqual(pts[0]);
    expect(c[0][3]).toEqual(pts[50]);
  });

  test('a long wiggly line splits into several cubics, all joined end to end', () => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 2000; i++) pts.push({ x: i, y: 40 * Math.sin(i / 30) });
    const c = fitCubics(pts, 0.5);
    expect(c.length).toBeGreaterThan(5);
    for (let k = 1; k < c.length; k++) expect(c[k][0]).toEqual(c[k - 1][3]);
  });
});

describe('corners', () => {
  test('rectangle corners are corners; ellipse anchors are not', () => {
    const rect = shapeToSubpath({ kind: 'rect', cx: 0, cy: 0, hw: 50, hh: 30, rot: 0 });
    for (let i = 0; i < 4; i++) expect(isCornerAnchor(rect, i)).toBe(true);
    const ell = shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 50, ry: 30, rot: 0 });
    for (let i = 0; i < 4; i++) expect(isCornerAnchor(ell, i)).toBe(false);
  });
  test('the ends of an open path are corners', () => {
    const sp: Subpath = { closed: false, anchors: [corner(0, 0), corner(10, 0), corner(20, 0)] };
    expect(isCornerAnchor(sp, 0)).toBe(true);
    expect(isCornerAnchor(sp, 2)).toBe(true);
    expect(isCornerAnchor(sp, 1)).toBe(false);
  });
});

describe('simplifySubpath', () => {
  test('a 360-point polygon circle drops to a handful of smooth anchors within tolerance', () => {
    const sp = densePolygonCircle(360);
    const s = simplifySubpath(sp, 1);
    expect(s.anchors.length).toBeLessThanOrEqual(12);
    expect(s.closed).toBe(true);
    expect(both(sp, s)).toBeLessThan(1.05);
  });

  test('a rectangle with collinear in-between points keeps exactly its 4 corners', () => {
    const anchors: PathAnchor[] = [];
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      for (let i = 0; i < 10; i++) anchors.push(corner(x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10));
    };
    edge(0, 0, 200, 0);
    edge(200, 0, 200, 100);
    edge(200, 100, 0, 100);
    edge(0, 100, 0, 0);
    const s = simplifySubpath({ closed: true, anchors }, 1);
    expect(s.anchors.map((a) => [a.x, a.y])).toEqual([[0, 0], [200, 0], [200, 100], [0, 100]]);
    for (const a of s.anchors) expect(a.outX ?? a.inX).toBeUndefined();
  });

  test('a clean shape is returned as the same object — Simplify never adds anchors', () => {
    const ell = shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 80, ry: 40, rot: 0.3 });
    expect(simplifySubpath(ell, 1)).toBe(ell);
    const rect = shapeToSubpath({ kind: 'rect', cx: 0, cy: 0, hw: 50, hh: 30, rot: 0 });
    expect(simplifySubpath(rect, 1)).toBe(rect);
    const two: Subpath = { closed: false, anchors: [corner(0, 0), corner(5, 5)] };
    expect(simplifySubpath(two, 1)).toBe(two);
  });

  test('an open dense wave keeps its two ends and its shape', () => {
    const anchors: PathAnchor[] = [];
    for (let i = 0; i <= 400; i++) anchors.push(corner(i, 30 * Math.sin(i / 25)));
    const sp: Subpath = { closed: false, anchors };
    const s = simplifySubpath(sp, 0.5);
    expect(s.closed).toBe(false);
    expect(s.anchors.length).toBeLessThan(40);
    expect([s.anchors[0].x, s.anchors[0].y]).toEqual([0, 0]);
    const end = s.anchors[s.anchors.length - 1];
    expect(end.x).toBe(400);
    expect(end.y).toBeCloseTo(30 * Math.sin(16), 9);
    expect(both(sp, s)).toBeLessThan(0.6);
  });

  test('a star keeps every tip and valley exactly', () => {
    const anchors: PathAnchor[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 40 : 100;
      const t = (i * Math.PI) / 5;
      // Each edge carries 4 collinear extra points the simplify should drop.
      const a = { x: r * Math.cos(t), y: r * Math.sin(t) };
      const r2 = (i + 1) % 2 ? 40 : 100;
      const t2 = ((i + 1) * Math.PI) / 5;
      const b = { x: r2 * Math.cos(t2), y: r2 * Math.sin(t2) };
      for (let k = 0; k < 5; k++) anchors.push(corner(a.x + ((b.x - a.x) * k) / 5, a.y + ((b.y - a.y) * k) / 5));
    }
    const s = simplifySubpath({ closed: true, anchors }, 0.5);
    expect(s.anchors.length).toBe(10);
  });

  test('a coarser tolerance gives fewer anchors', () => {
    const anchors: PathAnchor[] = [];
    for (let i = 0; i < 1000; i++) {
      const t = (i * 2 * Math.PI) / 1000;
      const r = 100 + 15 * Math.sin(7 * t);
      anchors.push(corner(r * Math.cos(t), r * Math.sin(t)));
    }
    const sp: Subpath = { closed: true, anchors };
    const fine = simplifySubpath(sp, 0.25);
    const coarse = simplifySubpath(sp, 4);
    expect(coarse.anchors.length).toBeLessThan(fine.anchors.length);
    expect(both(sp, fine)).toBeLessThan(0.3);
    expect(both(sp, coarse)).toBeLessThan(4.2);
  });
});

describe('simplifySpec', () => {
  test('keeps the style and every subpath; same object when nothing changes', () => {
    const spec: PathSpec = {
      subpaths: [densePolygonCircle(200), densePolygonCircle(120, 40)],
      fill: { color: [1, 0, 0], opacity: 1 },
      fillRule: 'nonzero',
    };
    const s = simplifySpec(spec, 1);
    expect(s).not.toBe(spec);
    expect(s.fill).toEqual(spec.fill);
    expect(s.fillRule).toBe('nonzero');
    expect(s.subpaths).toHaveLength(2);
    expect(anchorCount(s)).toBeLessThan(30);
    expect(simplifySpec(s, 1)).toBe(s);
  });

  test('performance: 20 000 anchors simplify in under 150 ms', () => {
    const anchors: PathAnchor[] = [];
    for (let i = 0; i < 20000; i++) {
      const t = (i * 2 * Math.PI) / 20000;
      const r = 1000 + 80 * Math.sin(13 * t) + 30 * Math.cos(41 * t);
      anchors.push(corner(r * Math.cos(t), r * Math.sin(t)));
    }
    const spec: PathSpec = { subpaths: [{ closed: true, anchors }] };
    // Best of three: the budget is for the code, not for a busy machine.
    let ms = Infinity;
    let s = spec;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      s = simplifySpec(spec, 1);
      ms = Math.min(ms, performance.now() - t0);
    }
    expect(anchorCount(s)).toBeLessThan(2000);
    expectWithinBudget('simplifySpec', ms, 150);
  });

  test('a changed shape leaves its symbol instance (its geometry no longer matches)', () => {
    const spec: PathSpec = {
      subpaths: [densePolygonCircle(200)],
      symbol: { id: 'sym', instance: 'i1', transform: [1, 0, 0, 1, 0, 0] } as unknown as PathSpec['symbol'],
      id: 'keep-me',
    };
    const s = simplifySpec(spec, 1);
    expect(s.symbol).toBeUndefined();
    expect(s.id).toBe('keep-me');
  });
});
