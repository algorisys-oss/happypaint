import { describe, expect, test } from 'bun:test';
import {
  distanceToPolygonEdge,
  distanceToSegment,
  insetPolygon,
  nearestVertex,
  panelBorderOutline,
  ringClearsPolygon,
  panelMaskCoverage,
  pointInPolygon,
  polygonArea,
  rectOutline,
  splitPolygonByLine,
  translateOutline,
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

/**
 * The panel tool's hit-test (docs/manga-spec.md P6, handles v0.175.1).
 *
 * One tool has to tell four gestures apart from a single press — corner, frame
 * line, interior, bare page — so the two distance tests below are what decides
 * which of them you get. Getting the precedence wrong is not a crash; it is a
 * tool that cuts a panel in half when you meant to move it.
 */
describe('nearestVertex', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];

  test('finds the corner under the point', () => {
    expect(nearestVertex(square, { x: 98, y: 3 }, 10)).toBe(1);
  });

  test('returns -1 when nothing is within reach', () => {
    expect(nearestVertex(square, { x: 50, y: 50 }, 10)).toBe(-1);
  });

  test('the threshold is inclusive at exactly maxDist', () => {
    expect(nearestVertex(square, { x: 0, y: 10 }, 10)).toBe(0);
  });

  test('picks the nearest when two corners are both in range', () => {
    // A grab radius wide enough to touch two corners must not just take the
    // first one it walks past.
    expect(nearestVertex(square, { x: 60, y: 0 }, 60)).toBe(1);
  });

  test('an empty outline has no vertex', () => {
    expect(nearestVertex([], { x: 0, y: 0 }, 10)).toBe(-1);
  });
});

describe('distanceToSegment', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };

  test('measures perpendicular distance from alongside the segment', () => {
    expect(distanceToSegment({ x: 50, y: 7 }, a, b)).toBeCloseTo(7);
  });

  test('past an end it measures to the ENDPOINT, not the infinite line', () => {
    // The whole reason for the clamp: without it, a point far off the end of a
    // frame edge would read as "on the frame".
    expect(distanceToSegment({ x: 200, y: 0 }, a, b)).toBeCloseTo(100);
  });

  test('a zero-length segment measures to the point', () => {
    expect(distanceToSegment({ x: 3, y: 4 }, a, a)).toBeCloseTo(5);
  });
});

describe('distanceToPolygonEdge', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];

  test('is near zero on an edge', () => {
    expect(distanceToPolygonEdge(square, { x: 50, y: 0 })).toBeCloseTo(0);
  });

  test('is unsigned — just inside and just outside read alike', () => {
    // The grab band has to straddle the line, the way the drawn border does.
    expect(distanceToPolygonEdge(square, { x: 50, y: 3 })).toBeCloseTo(3);
    expect(distanceToPolygonEdge(square, { x: 50, y: -3 })).toBeCloseTo(3);
  });

  test('the centre of a frame is far from every edge', () => {
    expect(distanceToPolygonEdge(square, { x: 50, y: 50 })).toBeCloseTo(50);
  });

  test('closes the polygon — the last→first edge counts', () => {
    expect(distanceToPolygonEdge(square, { x: 0, y: 50 })).toBeCloseTo(0);
  });
});

describe('translateOutline', () => {
  const tri = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 0, y: 10 },
  ];

  test('slides every point by the delta', () => {
    expect(translateOutline(tri, 5, -2)).toEqual([
      { x: 5, y: -2 },
      { x: 15, y: -2 },
      { x: 5, y: 8 },
    ]);
  });

  test('area is unchanged — a move is not a resize', () => {
    expect(polygonArea(translateOutline(tri, 100, 100))).toBeCloseTo(polygonArea(tri));
  });

  test('copies rather than aliasing the input', () => {
    const out = translateOutline(tri, 1, 1);
    out[0].x = 999;
    expect(tri[0].x).toBe(0);
  });
});

describe('ringClearsPolygon', () => {
  const square = (x: number, y: number, w: number, h: number) => rectOutline({ x, y }, { x: x + w, y: y + h });
  test('two frames a gutter apart are clear of each other', () => {
    // Split halves: inset rings 24 px apart, a 4 px border.
    expect(ringClearsPolygon(square(112, 12, 276, 276), square(412, 12, 276, 276), 2 + 1.5)).toBe(true);
  });
  test('a frame line reaching into the other panel is not clear', () => {
    expect(ringClearsPolygon(square(0, 0, 100, 100), square(102, 0, 100, 100), 3.5)).toBe(false);
  });
  test('overlapping frames are not clear', () => {
    expect(ringClearsPolygon(square(0, 0, 100, 100), square(50, 50, 100, 100), 1)).toBe(false);
  });
  test('a slanted cut keeps both halves clear when the gutter is wider than the ink', () => {
    const page = rectOutline({ x: 20, y: 192 }, { x: 492, y: 364 });
    const { left, right } = splitPolygonByLine(page, { x: 300, y: 150 }, { x: 220, y: 400 });
    const a = panelBorderOutline(left, 24)!;
    const b = panelBorderOutline(right, 24)!;
    expect(ringClearsPolygon(a, b, 3.5)).toBe(true);
    expect(ringClearsPolygon(b, a, 3.5)).toBe(true);
    // The rings are one gutter (24 px) apart: ink reaching past that is not clear.
    expect(ringClearsPolygon(a, b, 23)).toBe(true);
    expect(ringClearsPolygon(a, b, 25)).toBe(false);
  });
});

describe('splitPolygonByLine shares no points (v0.256.4)', () => {
  test('the halves and the input are separate objects throughout', () => {
    const page = rectOutline({ x: 0, y: 0 }, { x: 100, y: 50 });
    const { left, right } = splitPolygonByLine(page, { x: 50, y: -10 }, { x: 50, y: 60 });
    const all = [...page, ...left, ...right];
    expect(new Set(all).size).toBe(all.length);
    // Writing into one half (as the store's reconcile did) leaves the rest alone.
    for (const p of left) { p.x = -1; p.y = -1; }
    expect(right.every((p) => p.x >= 50)).toBe(true);
    expect(page.map((p) => p.x)).toEqual([0, 100, 100, 0]);
  });
});
