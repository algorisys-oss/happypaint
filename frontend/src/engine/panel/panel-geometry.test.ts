import { describe, expect, test } from 'bun:test';
import {
  insetPolygon,
  panelBorderOutline,
  panelMaskCoverage,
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

/**
 * The coverage map is where "what does a panel look like" is decided, so it is
 * deliberately pure — the GPU side only uploads the buffer. The rasteriser is
 * injected so this needs nothing from the engine.
 */
describe('panelMaskCoverage', () => {
  // Stand-in for rasterizeContoursCoverage: fills the polygon's bounding box,
  // which is exact for the axis-aligned rectangles used here.
  const fillBox = (cov: Uint8Array, w: number, h: number, contours: Pt[][]) => {
    for (const poly of contours) {
      const x0 = Math.round(Math.min(...poly.map((p) => p.x)));
      const x1 = Math.round(Math.max(...poly.map((p) => p.x)));
      const y0 = Math.round(Math.min(...poly.map((p) => p.y)));
      const y1 = Math.round(Math.max(...poly.map((p) => p.y)));
      for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) cov[y * w + x] = 255;
      }
    }
  };
  const at = (cov: Uint8Array, x: number, y: number, w = 200) => cov[y * w + x];

  test('a panel with no gutter covers its whole outline', () => {
    const cov = panelMaskCoverage(rectOutline({ x: 20, y: 20 }, { x: 120, y: 100 }), 0, 200, 150, fillBox)!;
    expect(at(cov, 60, 60)).toBe(255);
    expect(at(cov, 5, 5)).toBe(0);
  });

  /** A gutter is the gap BETWEEN panels, so each gives up half of it. */
  test('the gutter is halved — each of a pair gives up half the gap', () => {
    const cov = panelMaskCoverage(rectOutline({ x: 20, y: 20 }, { x: 120, y: 100 }), 20, 200, 150, fillBox)!;
    expect(at(cov, 25, 60)).toBe(0);   // inside the outline, inside the half-gutter
    expect(at(cov, 35, 60)).toBe(255); // past it
  });

  test('two neighbouring panels leave exactly one gutter between them', () => {
    // The property that makes a page read correctly: split a frame, inset both
    // halves by half the gutter, and the gap between them is the gutter itself.
    const whole = rectOutline({ x: 0, y: 0 }, { x: 200, y: 100 });
    const { left, right } = splitPolygonByLine(whole, { x: 100, y: -10 }, { x: 100, y: 110 });
    const g = 20;
    const li = insetPolygon(left, g / 2);
    const ri = insetPolygon(right, g / 2);
    const leftEdge = Math.max(...li.map((p) => p.x));
    const rightEdge = Math.min(...ri.map((p) => p.x));
    expect(rightEdge - leftEdge).toBeCloseTo(g, 6);
  });

  test('a frame thinner than its own gutter has no interior', () => {
    expect(panelMaskCoverage(rectOutline({ x: 0, y: 0 }, { x: 100, y: 30 }), 80, 200, 150, fillBox)).toBeNull();
  });

  test('degenerate input returns null rather than throwing', () => {
    expect(panelMaskCoverage([], 0, 200, 150, fillBox)).toBeNull();
    expect(panelMaskCoverage(R, 0, 0, 150, fillBox)).toBeNull();
    expect(panelMaskCoverage(R, 0, 200, 0, fillBox)).toBeNull();
  });
});

describe('panelBorderOutline', () => {
  test('follows the clip edge, so the ink sits on the frame', () => {
    // Same ring the mask cuts at — the stroke then straddles it, half over the
    // art and half over the gutter, which is what a drawn frame does on paper.
    const border = panelBorderOutline(R, 20)!;
    const inset = insetPolygon(R, 10);
    expect(border).toEqual(inset);
  });

  test('no gutter means the border sits on the outline itself', () => {
    expect(panelBorderOutline(R, 0)).toEqual(R);
  });

  test('a frame with no interior has nothing to outline', () => {
    expect(panelBorderOutline(rectOutline({ x: 0, y: 0 }, { x: 100, y: 30 }), 80)).toBeNull();
    expect(panelBorderOutline([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0)).toBeNull();
  });
});
