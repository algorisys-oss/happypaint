import { describe, expect, test } from 'bun:test';
import {
  insetPolygon,
  pointInPolygon,
  polygonArea,
  rectOutline,
  splitPolygonByLine,
  type Pt,
} from './panel-geometry';

/**
 * Panel polygon maths (docs/manga-spec.md P6). Pure — no GL, no document — so
 * this is the half of panels that can be proven rather than eyeballed.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const R = rectOutline({ x: 0, y: 0 }, { x: 100, y: 80 });
const area = (p: Pt[]) => Math.abs(polygonArea(p));
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;

describe('rectOutline', () => {
  test('four corners from any two opposite ones', () => {
    expect(R).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ]);
  });

  test('corner order does not matter', () => {
    expect(rectOutline({ x: 100, y: 80 }, { x: 0, y: 0 })).toEqual(R);
    expect(rectOutline({ x: 0, y: 80 }, { x: 100, y: 0 })).toEqual(R);
  });
});

describe('polygonArea', () => {
  test('magnitude is the real area', () => {
    expect(area(R)).toBeCloseTo(8000, 6);
  });

  test('sign flips with winding — which is how "inward" is decided', () => {
    expect(Math.sign(polygonArea(R))).toBe(-Math.sign(polygonArea([...R].reverse())));
  });

  test('degenerate rings have no area', () => {
    expect(polygonArea([])).toBe(0);
    expect(polygonArea([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(0);
  });
});

describe('pointInPolygon', () => {
  test('inside and outside', () => {
    expect(pointInPolygon({ x: 50, y: 40 }, R)).toBe(true);
    expect(pointInPolygon({ x: -5, y: 40 }, R)).toBe(false);
    expect(pointInPolygon({ x: 50, y: 200 }, R)).toBe(false);
  });

  test('works on a non-rectangular panel', () => {
    const tri = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }];
    expect(pointInPolygon({ x: 10, y: 10 }, tri)).toBe(true);
    expect(pointInPolygon({ x: 90, y: 90 }, tri)).toBe(false);
  });
});

describe('insetPolygon — where gutter width lives', () => {
  test('a rectangle insets to the obvious smaller rectangle', () => {
    const got = insetPolygon(R, 10);
    const xs = got.map((p) => p.x).sort((a, b) => a - b);
    const ys = got.map((p) => p.y).sort((a, b) => a - b);
    expect(near(xs[0], 10)).toBe(true);
    expect(near(xs[3], 90)).toBe(true);
    expect(near(ys[0], 10)).toBe(true);
    expect(near(ys[3], 70)).toBe(true);
  });

  test('corners stay sharp — four in, four out', () => {
    expect(insetPolygon(R, 10)).toHaveLength(4);
  });

  test('inset is independent of winding', () => {
    const cw = insetPolygon(R, 12);
    const ccw = insetPolygon([...R].reverse(), 12);
    expect(area(cw)).toBeCloseTo(area(ccw), 6);
  });

  test('zero or negative leaves the polygon alone', () => {
    expect(insetPolygon(R, 0)).toEqual(R);
    expect(insetPolygon(R, -5)).toEqual(R);
  });

  /**
   * A panel narrower than its own gutter has no interior. Returning the
   * self-intersecting husk the offset maths produces would draw a bow-tie.
   */
  test('an inset that consumes the polygon returns nothing', () => {
    expect(insetPolygon(R, 40)).toEqual([]); // exactly consumed (height 80)
    expect(insetPolygon(R, 41)).toEqual([]); // just past
    // Over-shooting on BOTH axes folds the polygon inside out while leaving the
    // area's sign unchanged and every vertex still inside the original — so
    // neither of those is a usable test, and this case is the one that catches
    // a naive implementation.
    expect(insetPolygon(R, 60)).toEqual([]);
    expect(insetPolygon(R, 500)).toEqual([]);
  });

  test('the result always fits inside the original', () => {
    for (const d of [1, 5, 20, 35]) {
      for (const p of insetPolygon(R, d)) expect(pointInPolygon(p, R)).toBe(true);
    }
  });
});

describe('splitPolygonByLine', () => {
  test('a vertical cut halves a rectangle', () => {
    const { left, right } = splitPolygonByLine(R, { x: 50, y: -10 }, { x: 50, y: 90 });
    expect(area(left)).toBeCloseTo(4000, 6);
    expect(area(right)).toBeCloseTo(4000, 6);
  });

  test('the halves add back up to the whole, at any angle', () => {
    // The real invariant: a cut loses nothing and duplicates nothing.
    for (const [a, b] of [
      [{ x: 50, y: -10 }, { x: 50, y: 90 }],
      [{ x: -10, y: 40 }, { x: 110, y: 40 }],
      [{ x: -10, y: -10 }, { x: 110, y: 90 }],
      [{ x: 0, y: 80 }, { x: 100, y: 0 }],
    ] as [Pt, Pt][]) {
      const { left, right } = splitPolygonByLine(R, a, b);
      expect(area(left) + area(right)).toBeCloseTo(8000, 4);
    }
  });

  test('the cut edge is shared exactly, leaving no sliver between panels', () => {
    const { left, right } = splitPolygonByLine(R, { x: 30, y: -10 }, { x: 70, y: 90 });
    const onCut = (pts: Pt[]) => pts.filter((p) => near(p.y, 0, 1e-6) || near(p.y, 80, 1e-6));
    // Both halves carry the identical intersection points.
    for (const p of onCut(left)) {
      if (p.x === 0 || p.x === 100) continue;
      expect(onCut(right).some((q) => near(q.x, p.x) && near(q.y, p.y))).toBe(true);
    }
  });

  test('a cut that misses returns the whole polygon on one side', () => {
    const { left, right } = splitPolygonByLine(R, { x: 500, y: -10 }, { x: 500, y: 90 });
    expect(area(left) + area(right)).toBeCloseTo(8000, 6);
    expect(left.length === 0 || right.length === 0).toBe(true);
  });

  test('a degenerate line is a no-op, not a throw', () => {
    const { left, right } = splitPolygonByLine(R, { x: 10, y: 10 }, { x: 10, y: 10 });
    expect(area(left)).toBeCloseTo(8000, 6);
    expect(right).toEqual([]);
  });

  test('splitting twice tiles the original exactly', () => {
    // What a three-panel row actually is.
    const first = splitPolygonByLine(R, { x: 33, y: -10 }, { x: 33, y: 90 });
    const second = splitPolygonByLine(first.right, { x: 66, y: -10 }, { x: 66, y: 90 });
    expect(area(first.left) + area(second.left) + area(second.right)).toBeCloseTo(8000, 4);
  });

  test('each half stays convex, so it can be split and inset again', () => {
    // The assumption the whole module rests on: a straight cut through a convex
    // polygon yields convex polygons, so panels can be subdivided repeatedly.
    const { left, right } = splitPolygonByLine(R, { x: -10, y: -10 }, { x: 110, y: 90 });
    for (const poly of [left, right]) {
      let sign = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const c = poly[(i + 2) % poly.length];
        const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cross) < 1e-9) continue;
        const s = Math.sign(cross);
        if (sign === 0) sign = s;
        else expect(s).toBe(sign);
      }
    }
  });
});
