import { describe, expect, test } from 'bun:test';
import { dragShape, DRAG_SHAPE_KINDS, clampSides, clampInner, MIN_INNER, MAX_INNER } from './shape-tool';
import { moveHandle, samplePath, shapeContains, shapeHandles, translateShape } from './quick-shape';

/**
 * Shape tool geometry — the drag → ideal-shape mapping behind the Shape tool
 * (v0.172.0). Pure math, so it tests directly; the canvas wiring on top of it
 * only chooses `a`, `b` and the modifier flags.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const A = { x: 100, y: 100 };
const OPTS = { constrain: false, fromCenter: false, sides: 6 };

describe('degenerate drags', () => {
  test('a tap (no travel) makes no shape — a stray click must not leave a dot', () => {
    for (const kind of DRAG_SHAPE_KINDS) {
      expect(dragShape(kind, A, { x: 100.5, y: 100.5 }, OPTS)).toBeNull();
    }
  });

  test('a drag just past the threshold does make a shape', () => {
    for (const kind of DRAG_SHAPE_KINDS) {
      expect(dragShape(kind, A, { x: 140, y: 130 }, OPTS)).not.toBeNull();
    }
  });
});

describe('line', () => {
  test('runs from the press point to the cursor', () => {
    const s = dragShape('line', A, { x: 200, y: 160 }, OPTS)!;
    expect(s).toEqual({ kind: 'line', a: { x: 100, y: 100 }, b: { x: 200, y: 160 } });
  });

  test('constrain snaps to the nearest 45° ray, keeping the drag length', () => {
    // 100 right, 10 down → snaps to horizontal; length is preserved, not projected.
    const s = dragShape('line', A, { x: 200, y: 110 }, { ...OPTS, constrain: true })!;
    if (s.kind !== 'line') throw new Error('expected a line');
    expect(s.b.x).toBeCloseTo(100 + Math.hypot(100, 10), 6);
    expect(s.b.y).toBeCloseTo(100, 6);
  });

  test('from centre grows both ways, so the press point is the midpoint', () => {
    const s = dragShape('line', A, { x: 160, y: 100 }, { ...OPTS, fromCenter: true })!;
    if (s.kind !== 'line') throw new Error('expected a line');
    expect(s.a).toEqual({ x: 40, y: 100 });
    expect(s.b).toEqual({ x: 160, y: 100 });
    expect((s.a.x + s.b.x) / 2).toBe(A.x);
  });
});

describe('rect', () => {
  test('spans the drag as a bounding box, axis-aligned', () => {
    const s = dragShape('rect', A, { x: 300, y: 200 }, OPTS)!;
    expect(s).toEqual({ kind: 'rect', cx: 200, cy: 150, hw: 100, hh: 50, rot: 0 });
  });

  test('dragging up-left is the same box as dragging down-right', () => {
    const down = dragShape('rect', A, { x: 300, y: 200 }, OPTS);
    const up = dragShape('rect', { x: 300, y: 200 }, A, OPTS);
    expect(up).toEqual(down);
  });

  test('constrain gives a square sized by the longer axis', () => {
    const s = dragShape('rect', A, { x: 300, y: 200 }, { ...OPTS, constrain: true })!;
    if (s.kind !== 'rect') throw new Error('expected a rect');
    expect(s.hw).toBe(100);
    expect(s.hh).toBe(100);
    // The square keeps the drag's direction: it grows down-right from the press.
    expect(s.cx).toBe(200);
    expect(s.cy).toBe(200);
  });

  test('a square dragged up-left grows up-left', () => {
    const s = dragShape('rect', A, { x: -100, y: 40 }, { ...OPTS, constrain: true })!;
    if (s.kind !== 'rect') throw new Error('expected a rect');
    expect(s.hw).toBe(100);
    expect(s.hh).toBe(100);
    expect(s.cx).toBe(0);
    expect(s.cy).toBe(0);
  });

  test('from centre keeps the press point at the middle', () => {
    const s = dragShape('rect', A, { x: 160, y: 130 }, { ...OPTS, fromCenter: true })!;
    expect(s).toEqual({ kind: 'rect', cx: 100, cy: 100, hw: 60, hh: 30, rot: 0 });
  });

  test('starts unrotated — rotation is the job of the handle, after release', () => {
    const s = dragShape('rect', A, { x: 300, y: 200 }, OPTS)!;
    if (s.kind !== 'rect') throw new Error('expected a rect');
    expect(s.rot).toBe(0);
  });
});

describe('ellipse', () => {
  test('is inscribed in the drag box', () => {
    const s = dragShape('ellipse', A, { x: 300, y: 200 }, OPTS)!;
    expect(s).toEqual({ kind: 'ellipse', cx: 200, cy: 150, rx: 100, ry: 50, rot: 0 });
  });

  test('constrain gives a circle', () => {
    const s = dragShape('ellipse', A, { x: 300, y: 200 }, { ...OPTS, constrain: true })!;
    if (s.kind !== 'ellipse') throw new Error('expected an ellipse');
    expect(s.rx).toBe(s.ry);
    expect(s.rx).toBe(100);
  });
});

describe('regular polygon', () => {
  test('has exactly the requested number of vertices', () => {
    for (let n = 3; n <= 12; n++) {
      const s = dragShape('polygon', A, { x: 200, y: 100 }, { ...OPTS, sides: n })!;
      if (s.kind !== 'polygon') throw new Error('expected a polygon');
      expect(s.pts).toHaveLength(n);
    }
  });

  test('is regular — every vertex sits on one circle about the press point', () => {
    const s = dragShape('polygon', A, { x: 100, y: 20 }, { ...OPTS, sides: 7 })!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    for (const p of s.pts) expect(Math.hypot(p.x - A.x, p.y - A.y)).toBeCloseTo(80, 6);
  });

  test('is regular — every edge is the same length', () => {
    const s = dragShape('polygon', A, { x: 190, y: 130 }, { ...OPTS, sides: 5 })!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    const edge = (i: number) =>
      Math.hypot(
        s.pts[(i + 1) % s.pts.length].x - s.pts[i].x,
        s.pts[(i + 1) % s.pts.length].y - s.pts[i].y,
      );
    for (let i = 1; i < s.pts.length; i++) expect(edge(i)).toBeCloseTo(edge(0), 6);
  });

  test('the first vertex points at the cursor, so the drag angle rotates it', () => {
    const s = dragShape('polygon', A, { x: 100, y: 180 }, { ...OPTS, sides: 6 })!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    expect(s.pts[0].x).toBeCloseTo(100, 6);
    expect(s.pts[0].y).toBeCloseTo(180, 6);
  });

  test('constrain snaps the rotation to 15° steps', () => {
    // 20° off horizontal → snaps to 15°.
    const r = 100;
    const ang = (20 * Math.PI) / 180;
    const cur = { x: A.x + r * Math.cos(ang), y: A.y + r * Math.sin(ang) };
    const s = dragShape('polygon', A, cur, { ...OPTS, constrain: true, sides: 6 })!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    const got = Math.atan2(s.pts[0].y - A.y, s.pts[0].x - A.x);
    expect((got * 180) / Math.PI).toBeCloseTo(15, 6);
  });

  test('a triangle is a triangle, not a degenerate sliver', () => {
    const s = dragShape('polygon', A, { x: 100, y: 0 }, { ...OPTS, sides: 3 })!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    const [p0, p1, p2] = s.pts;
    const area = Math.abs((p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y)) / 2;
    // Equilateral triangle in a circle of r=100: (3√3/4)r² ≈ 12990.
    expect(area).toBeCloseTo((3 * Math.sqrt(3) * 100 * 100) / 4, 3);
  });

  test('is unaffected by from-centre — polygons are always centre-out', () => {
    const plain = dragShape('polygon', A, { x: 200, y: 140 }, OPTS);
    const alt = dragShape('polygon', A, { x: 200, y: 140 }, { ...OPTS, fromCenter: true });
    expect(alt).toEqual(plain);
  });
});

describe('clampSides', () => {
  test('holds the count inside 3..12 and rejects junk', () => {
    expect(clampSides(6)).toBe(6);
    expect(clampSides(2)).toBe(3);
    expect(clampSides(99)).toBe(12);
    expect(clampSides(5.7)).toBe(6);
    expect(clampSides(Number.NaN)).toBe(3);
  });
});

describe('every kind feeds the existing re-stroke path', () => {
  test('samplePath returns a usable polyline for each', () => {
    for (const kind of DRAG_SHAPE_KINDS) {
      const s = dragShape(kind, A, { x: 260, y: 210 }, OPTS)!;
      const path = samplePath(s, 2);
      expect(path.length).toBeGreaterThan(1);
      for (const p of path) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
      }
    }
  });

  test('closed kinds come back closed, so a fill has a watertight contour', () => {
    for (const kind of ['ellipse', 'rect', 'polygon'] as const) {
      const path = samplePath(dragShape(kind, A, { x: 260, y: 210 }, OPTS)!, 2);
      const first = path[0];
      const last = path[path.length - 1];
      expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(1e-6);
    }
  });
});

describe('rotate knob', () => {
  const hexAt = (deg: number) => {
    const r = 100;
    const a = (deg * Math.PI) / 180;
    return dragShape('polygon', A, { x: A.x + r * Math.cos(a), y: A.y + r * Math.sin(a) }, { ...OPTS, sides: 6 })!;
  };
  const knob = (shape: ReturnType<typeof hexAt>, margin = 28) =>
    shapeHandles(shape, margin).find((h) => h.id === 'rot')!;

  test('a polygon gets one — every vertex plus the knob', () => {
    const hs = shapeHandles(hexAt(0), 28);
    expect(hs.filter((h) => h.id === 'rot')).toHaveLength(1);
    expect(hs.filter((h) => h.id.startsWith('v'))).toHaveLength(6);
  });

  test('it sits beyond vertex 0, pointing the way the polygon faces', () => {
    const k = knob(hexAt(0));
    // Vertex 0 is 100px to the right of the centre; the knob is 28 further out.
    expect(k.x).toBeCloseTo(A.x + 128, 6);
    expect(k.y).toBeCloseTo(A.y, 6);
  });

  test('a bigger margin pushes it further out — the caller sets the offset', () => {
    expect(knob(hexAt(0), 60).x).toBeCloseTo(A.x + 160, 6);
  });

  test('dragging it rotates the whole polygon rigidly', () => {
    const before = hexAt(0);
    // Drag the knob to straight-down = a 90° turn.
    const after = moveHandle(before, 'rot', { x: A.x, y: A.y + 200 });
    if (after.kind !== 'polygon') throw new Error('expected a polygon');
    expect(after.pts[0].x).toBeCloseTo(A.x, 6);
    expect(after.pts[0].y).toBeCloseTo(A.y + 100, 6);
    // Rigid: the circumradius and every edge length are untouched.
    for (const p of after.pts) expect(Math.hypot(p.x - A.x, p.y - A.y)).toBeCloseTo(100, 6);
    const edge = (s: typeof after, i: number) =>
      Math.hypot(s.pts[(i + 1) % 6].x - s.pts[i].x, s.pts[(i + 1) % 6].y - s.pts[i].y);
    for (let i = 0; i < 6; i++) expect(edge(after, i)).toBeCloseTo(edge(before, i), 6);
  });

  test('it is idempotent — dragging the knob onto itself changes nothing', () => {
    const before = hexAt(37);
    const k = knob(before);
    const after = moveHandle(before, 'rot', { x: k.x, y: k.y });
    if (after.kind !== 'polygon') throw new Error('expected a polygon');
    after.pts.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before.pts[i].x, 6);
      expect(p.y).toBeCloseTo(before.pts[i].y, 6);
    });
  });

  test('constrain snaps the polygon to a 15° multiple', () => {
    const after = moveHandle(hexAt(0), 'rot', { x: A.x + 100, y: A.y + 36 }, true); // ~20°
    if (after.kind !== 'polygon') throw new Error('expected a polygon');
    const deg = (Math.atan2(after.pts[0].y - A.y, after.pts[0].x - A.x) * 180) / Math.PI;
    expect(deg).toBeCloseTo(15, 6);
  });

  test('dragging a vertex still moves only that vertex', () => {
    const before = hexAt(0);
    const after = moveHandle(before, 'v2', { x: 500, y: 500 });
    if (after.kind !== 'polygon') throw new Error('expected a polygon');
    expect(after.pts[2]).toEqual({ x: 500, y: 500 });
    expect(after.pts[3]).toEqual(before.pts[3]);
  });

  test('a rect keeps its own knob, and Shift snaps that rotation too', () => {
    const rect = dragShape('rect', A, { x: 300, y: 200 }, OPTS)!;
    expect(shapeHandles(rect, 28).filter((h) => h.id === 'rot')).toHaveLength(1);
    const turned = moveHandle(rect, 'rot', { x: 260, y: 130 }, true);
    if (turned.kind !== 'rect') throw new Error('expected a rect');
    const step = Math.PI / 12;
    expect(Math.abs(turned.rot / step - Math.round(turned.rot / step))).toBeLessThan(1e-9);
  });

  test('a line has no rotate knob — its two ends already set the angle', () => {
    const line = dragShape('line', A, { x: 200, y: 160 }, OPTS)!;
    expect(shapeHandles(line, 28).some((h) => h.id === 'rot')).toBe(false);
  });
});

describe('moving a shape', () => {
  const rect = () => dragShape('rect', A, { x: 300, y: 200 }, OPTS)!; // cx200 cy150 hw100 hh50
  const hex = () => dragShape('polygon', A, { x: 200, y: 100 }, { ...OPTS, sides: 6 })!;
  const line = () => dragShape('line', A, { x: 300, y: 100 }, OPTS)!;

  test('a press inside counts as on the shape, outside does not', () => {
    expect(shapeContains(rect(), { x: 200, y: 150 }, 0)).toBe(true);
    expect(shapeContains(rect(), { x: 400, y: 150 }, 0)).toBe(false);
  });

  test('an unfilled shape is still grabbable by its whole inside', () => {
    // The outline is a thin target; the interior is what a user aims at.
    expect(shapeContains(hex(), { x: 100, y: 100 }, 0)).toBe(true);
    expect(shapeContains(dragShape('ellipse', A, { x: 300, y: 200 }, OPTS)!, { x: 200, y: 150 }, 0)).toBe(true);
  });

  test('slack widens the target but does not swallow the canvas', () => {
    expect(shapeContains(rect(), { x: 308, y: 150 }, 0)).toBe(false);
    expect(shapeContains(rect(), { x: 308, y: 150 }, 13)).toBe(true);
    expect(shapeContains(rect(), { x: 340, y: 150 }, 13)).toBe(false);
  });

  test('a line has no interior — you grab the line itself', () => {
    expect(shapeContains(line(), { x: 200, y: 100 }, 2)).toBe(true);
    expect(shapeContains(line(), { x: 200, y: 140 }, 2)).toBe(false);
    expect(shapeContains(line(), { x: 200, y: 140 }, 50)).toBe(true);
  });

  test('a rotated rectangle is tested in its own frame, not its bbox', () => {
    // The knob starts straight above the box, so dragging it to the RIGHT of
    // the centre is the 90° turn (straight up would be a no-op).
    const turned = moveHandle(rect(), 'rot', { x: 300, y: 150 }, false);
    if (turned.kind !== 'rect') throw new Error('expected a rect');
    // Now 100 tall by 200 wide about (200,150): a point 80 ABOVE centre is in,
    // 80 to the SIDE is out — the reverse of the unrotated box.
    expect(shapeContains(turned, { x: 200, y: 70 }, 0)).toBe(true);
    expect(shapeContains(turned, { x: 280, y: 150 }, 0)).toBe(false);
  });

  test('translate slides every kind by the same offset', () => {
    const r = translateShape(rect(), 40, -25);
    if (r.kind !== 'rect') throw new Error('expected a rect');
    expect({ cx: r.cx, cy: r.cy, hw: r.hw, hh: r.hh }).toEqual({ cx: 240, cy: 125, hw: 100, hh: 50 });

    const before = hex();
    const h = translateShape(before, 40, -25);
    if (h.kind !== 'polygon' || before.kind !== 'polygon') throw new Error('expected polygons');
    h.pts.forEach((p, i) => {
      expect(p.x).toBeCloseTo(before.pts[i].x + 40, 6);
      expect(p.y).toBeCloseTo(before.pts[i].y - 25, 6);
    });

    expect(translateShape(line(), 40, -25)).toEqual({
      kind: 'line',
      a: { x: 140, y: 75 },
      b: { x: 340, y: 75 },
    });
  });

  test('translate is rigid — size, angle and vertex count all survive', () => {
    const turned = moveHandle(rect(), 'rot', { x: 260, y: 60 }, false);
    if (turned.kind !== 'rect') throw new Error('expected a rect');
    const moved = translateShape(turned, 130, 70);
    if (moved.kind !== 'rect') throw new Error('expected a rect');
    expect(moved.hw).toBe(turned.hw);
    expect(moved.hh).toBe(turned.hh);
    expect(moved.rot).toBe(turned.rot);
  });

  test('moving then moving again composes (the drag rebuilds from the press)', () => {
    const once = translateShape(rect(), 10, 10);
    const twice = translateShape(once, 5, -5);
    if (twice.kind !== 'rect') throw new Error('expected a rect');
    expect({ cx: twice.cx, cy: twice.cy }).toEqual({ cx: 215, cy: 155 });
  });

  test('a moved shape carries its handles with it', () => {
    const moved = translateShape(hex(), 50, 50);
    const before = shapeHandles(hex(), 28);
    const after = shapeHandles(moved, 28);
    after.forEach((h, i) => {
      expect(h.id).toBe(before[i].id);
      expect(h.x).toBeCloseTo(before[i].x + 50, 6);
      expect(h.y).toBeCloseTo(before[i].y + 50, 6);
    });
  });
});

describe('star (v0.242.0)', () => {
  const STAR = { ...OPTS, sides: 5, inner: 0.4 };

  test('a 5-point star has 10 vertices alternating outer and inner radius', () => {
    const s = dragShape('star', A, { x: 200, y: 100 }, STAR)!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    expect(s.pts).toHaveLength(10);
    s.pts.forEach((p, i) => {
      const r = Math.hypot(p.x - A.x, p.y - A.y);
      expect(r).toBeCloseTo(i % 2 === 0 ? 100 : 40, 6);
    });
  });

  test('the first point sits under the cursor and inner points bisect the tips', () => {
    const s = dragShape('star', A, { x: 100, y: 20 }, STAR)!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    expect(s.pts[0].x).toBeCloseTo(100, 6);
    expect(s.pts[0].y).toBeCloseTo(20, 6);
    const a0 = Math.atan2(s.pts[0].y - A.y, s.pts[0].x - A.x);
    const a1 = Math.atan2(s.pts[1].y - A.y, s.pts[1].x - A.x);
    expect(a1 - a0).toBeCloseTo(Math.PI / 5, 6);
  });

  test('junk inner ratios are clamped into a drawable star', () => {
    expect(clampInner(Number.NaN)).toBe(0.5);
    expect(clampInner(0)).toBe(MIN_INNER);
    expect(clampInner(5)).toBe(MAX_INNER);
    const s = dragShape('star', A, { x: 200, y: 100 }, { ...STAR, inner: Number.NaN })!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    expect(Math.hypot(s.pts[1].x - A.x, s.pts[1].y - A.y)).toBeCloseTo(50, 6);
  });

  test('a star without an inner ratio uses the default half radius', () => {
    const s = dragShape('star', A, { x: 200, y: 100 }, OPTS)!;
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    expect(s.pts).toHaveLength(12);
    expect(Math.hypot(s.pts[1].x - A.x, s.pts[1].y - A.y)).toBeCloseTo(50, 6);
  });
});

describe('pencil', () => {
  test('has no drag geometry: the canvas fits the freehand path instead', () => {
    expect(dragShape('pencil', { x: 0, y: 0 }, { x: 100, y: 80 }, { constrain: false, fromCenter: false })).toBeNull();
  });
});
