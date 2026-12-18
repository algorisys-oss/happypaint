import { describe, expect, test } from 'bun:test';
import type { PathAnchor, PathSpec, Subpath } from '../stroke/bezier-path';
import { cubicAt, segmentControls } from '../stroke/bezier-path';
import { roundSpecCorners, roundSubpathCorners } from './round-corners';
import { shapeToSubpath } from './shape-paths';
import { expectWithinBudget } from '../../../test-support/timing-budget';

/**
 * Round Corners (v0.242.0). The oracle is the circle: every point of a
 * fillet must lie on the circle of radius r tangent to both sides.
 */

const corner = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });
const square = (s = 100): Subpath => ({ closed: true, anchors: [corner(0, 0), corner(s, 0), corner(s, s), corner(0, s)] });

/** Worst distance of a segment's points from the circle (cx, cy, r). */
function offCircle(a: PathAnchor, b: PathAnchor, cx: number, cy: number, r: number): number {
  const [p0, p1, p2, p3] = segmentControls(a, b);
  let worst = 0;
  for (let i = 0; i <= 20; i++) {
    const p = cubicAt(p0, p1, p2, p3, i / 20);
    worst = Math.max(worst, Math.abs(Math.hypot(p.x - cx, p.y - cy) - r));
  }
  return worst;
}

describe('roundSubpathCorners', () => {
  test('a square with r = 10 gets 8 anchors and quarter-circle fillets', () => {
    const s = roundSubpathCorners(square(), 10);
    expect(s.anchors).toHaveLength(8);
    // The first corner (0,0) becomes q1 at the end of the left side and q2 on the top.
    const pts = s.anchors.map((a) => [Math.round(a.x * 1e6) / 1e6, Math.round(a.y * 1e6) / 1e6]);
    expect(pts).toContainEqual([0, 10]);
    expect(pts).toContainEqual([10, 0]);
    expect(pts).toContainEqual([90, 0]);
    expect(pts).toContainEqual([100, 10]);
    // Fillet at the top-left corner: centre (10, 10), radius 10.
    const i = s.anchors.findIndex((a) => Math.abs(a.x) < 1e-9 && Math.abs(a.y - 10) < 1e-9);
    expect(offCircle(s.anchors[i], s.anchors[(i + 1) % 8], 10, 10, 10)).toBeLessThan(0.03);
  });

  test('a radius past half the side clamps: the square becomes a circle of 4 anchors', () => {
    const s = roundSubpathCorners(square(100), 1000);
    expect(s.anchors).toHaveLength(4);
    for (let k = 0; k < 4; k++) expect(offCircle(s.anchors[k], s.anchors[(k + 1) % 4], 50, 50, 50)).toBeLessThan(0.03);
    for (const a of s.anchors) expect(a.kind).toBe('smooth');
  });

  test('a triangle corner of 60° cuts back r / tan(30°)', () => {
    const h = 100 * Math.sqrt(3);
    const tri: Subpath = { closed: true, anchors: [corner(0, 0), corner(200, 0), corner(100, h)] };
    const s = roundSubpathCorners(tri, 10);
    expect(s.anchors).toHaveLength(6);
    const d = 10 / Math.tan(Math.PI / 6);
    expect(s.anchors.some((a) => Math.abs(a.x - d) < 1e-6 && Math.abs(a.y) < 1e-6)).toBe(true);
    // Fillet centre at (d, r) from the corner at the origin.
    const i = s.anchors.findIndex((a) => Math.abs(a.x - d) < 1e-6 && Math.abs(a.y) < 1e-6);
    const prev = s.anchors[(i + 5) % 6];
    expect(offCircle(prev, s.anchors[i], d, 10, 10)).toBeLessThan(0.05);
  });

  test('smooth shapes, r = 0 and the ends of open paths are left alone', () => {
    const ell = shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 50, ry: 30, rot: 0 });
    expect(roundSubpathCorners(ell, 10)).toBe(ell);
    const sq = square();
    expect(roundSubpathCorners(sq, 0)).toBe(sq);
    const open: Subpath = { closed: false, anchors: [corner(0, 0), corner(100, 0), corner(100, 100)] };
    const s = roundSubpathCorners(open, 10);
    expect(s.closed).toBe(false);
    expect(s.anchors).toHaveLength(4);
    expect([s.anchors[0].x, s.anchors[0].y]).toEqual([0, 0]);
    expect([s.anchors[3].x, s.anchors[3].y]).toEqual([100, 100]);
    expect(offCircle(s.anchors[1], s.anchors[2], 90, 10, 10)).toBeLessThan(0.03);
  });

  test('a corner between two curved sides keeps those sides on their curves', () => {
    // Two quarter-ellipse-like arcs meeting at a pointed tip (a lens / leaf).
    const leaf: Subpath = {
      closed: true,
      anchors: [
        { x: 0, y: 0, kind: 'corner', outX: 40, outY: -40, inX: 40, inY: 40 },
        { x: 200, y: 0, kind: 'corner', inX: -40, inY: -40, outX: -40, outY: 40 },
      ],
    };
    const s = roundSubpathCorners(leaf, 5);
    expect(s.anchors).toHaveLength(4);
    // Every new anchor lies on the original outline (the sides were only cut).
    const orig = [segmentControls(leaf.anchors[0], leaf.anchors[1]), segmentControls(leaf.anchors[1], leaf.anchors[0])];
    for (const a of s.anchors) {
      let best = Infinity;
      for (const c of orig) for (let i = 0; i <= 2000; i++) {
        const p = cubicAt(c[0], c[1], c[2], c[3], i / 2000);
        best = Math.min(best, Math.hypot(p.x - a.x, p.y - a.y));
      }
      expect(best).toBeLessThan(0.2);
    }
  });

  test('a star rounds every tip and valley', () => {
    const anchors: PathAnchor[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 40 : 100;
      anchors.push(corner(r * Math.cos((i * Math.PI) / 5), r * Math.sin((i * Math.PI) / 5)));
    }
    expect(roundSubpathCorners({ closed: true, anchors }, 4).anchors).toHaveLength(20);
  });
});

describe('roundSpecCorners', () => {
  test('keeps style; same object when there is nothing to round', () => {
    const spec: PathSpec = { subpaths: [square()], fill: { color: [0, 0, 1], opacity: 0.5 } };
    const r = roundSpecCorners(spec, 8);
    expect(r).not.toBe(spec);
    expect(r.fill).toEqual(spec.fill);
    const ell: PathSpec = { subpaths: [shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 5, ry: 5, rot: 0 })] };
    expect(roundSpecCorners(ell, 8)).toBe(ell);
  });

  test('performance: a 20 000-corner staircase rounds in under 100 ms', () => {
    // Right-angle steps (every anchor a 90° corner), closed back along the axes.
    const anchors: PathAnchor[] = [];
    for (let i = 0; i < 10000; i++) anchors.push(corner(i * 10, i * 10), corner(i * 10 + 10, i * 10));
    anchors.push(corner(100000, 0));
    const spec: PathSpec = { subpaths: [{ closed: true, anchors }] };
    // Best of three: the budget is for the code, not for a busy machine.
    let best = Infinity;
    let out = spec;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      out = roundSpecCorners(spec, 2);
      best = Math.min(best, performance.now() - t0);
    }
    expectWithinBudget('roundSpecCorners 20 000 corners', best, 100);
    expect(out.subpaths[0].anchors.length).toBeGreaterThanOrEqual(40000);
  });

  test('a rounded shape leaves its symbol instance; its id stays', () => {
    const spec: PathSpec = {
      subpaths: [square()],
      symbol: { id: 'sym', instance: 'i1', transform: [1, 0, 0, 1, 0, 0] } as unknown as PathSpec['symbol'],
      id: 'keep-me',
    };
    const r = roundSpecCorners(spec, 5);
    expect(r.symbol).toBeUndefined();
    expect(r.id).toBe('keep-me');
  });
});
