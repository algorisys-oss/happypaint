import { describe, expect, it } from 'bun:test';
import {
  docTextPath,
  nearestLength,
  pathPolyline,
  placeGlyphs,
  placedBounds,
  pointAtLength,
  textPathStartPoint,
  toTextPath,
} from './text-on-path';
import type { Subpath } from '../stroke/bezier-path';

const line: Subpath = {
  closed: false,
  anchors: [
    { x: 0, y: 0, kind: 'corner' },
    { x: 100, y: 0, kind: 'corner' },
  ],
};

/** A circle of radius r about the origin, four smooth anchors (k ≈ 0.5523). */
const circle = (r: number): Subpath => {
  const k = 0.5523 * r;
  return {
    closed: true,
    anchors: [
      { x: r, y: 0, inX: 0, inY: -k, outX: 0, outY: k, kind: 'smooth' },
      { x: 0, y: r, inX: k, inY: 0, outX: -k, outY: 0, kind: 'smooth' },
      { x: -r, y: 0, inX: 0, inY: k, outX: 0, outY: -k, kind: 'smooth' },
      { x: 0, y: -r, inX: -k, inY: 0, outX: k, outY: 0, kind: 'smooth' },
    ],
  };
};

describe('pathPolyline', () => {
  it('measures a straight path, scaled', () => {
    const p = pathPolyline(line, 2);
    expect(p.length).toBeCloseTo(200, 6);
    expect(pointAtLength(p, 50)).toEqual({ x: 50, y: 0 });
  });

  it('closes a closed path and measures its circumference', () => {
    const p = pathPolyline(circle(50), 1);
    expect(p.length).toBeCloseTo(2 * Math.PI * 50, 0);
    const first = p.pts[0];
    const last = p.pts[p.pts.length - 1];
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(1e-9);
  });

  it('flip runs it backwards', () => {
    const p = pathPolyline(line, 1, true);
    expect(p.pts[0]).toEqual({ x: 100, y: 0 });
  });

  it('wraps lengths on a closed path and clamps on an open one', () => {
    const c = pathPolyline(circle(10), 1);
    const a = pointAtLength(c, 1);
    const b = pointAtLength(c, c.length + 1);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    expect(pointAtLength(pathPolyline(line, 1), 500)).toEqual({ x: 100, y: 0 });
  });
});

describe('placeGlyphs', () => {
  const poly = pathPolyline(line, 1);

  it('lays glyphs from the start, centred on their own advance, along the path', () => {
    const g = placeGlyphs([10, 10, 10], poly);
    expect(g.map((q) => q.x)).toEqual([5, 15, 25]);
    for (const q of g) {
      expect(q.y).toBeCloseTo(0, 9);
      expect(q.angle).toBeCloseTo(0, 9);
    }
  });

  it('honours the start fraction and the alignment', () => {
    const xs = (g: { x: number }[]) => g.map((q) => Math.round(q.x * 1e6) / 1e6);
    expect(xs(placeGlyphs([10], poly, 0.5))).toEqual([55]);
    expect(xs(placeGlyphs([10, 10], poly, 0, 'center'))).toEqual([45, 55]);
    expect(xs(placeGlyphs([10, 10], poly, 0, 'right'))).toEqual([85, 95]);
  });

  it('drops glyphs that run off the end of an open path', () => {
    const g = placeGlyphs(Array(15).fill(10), poly);
    expect(g.length).toBe(10);
    expect(g[g.length - 1].index).toBe(9);
  });

  it('turns glyphs to the path direction: on a circle they face along the tangent', () => {
    const c = pathPolyline(circle(100), 1);
    // Start at (100, 0), running clockwise in screen space (towards +y).
    const [g] = placeGlyphs([4], c);
    expect(g.x).toBeCloseTo(100, 0);
    expect(g.angle).toBeCloseTo(Math.PI / 2, 1);
  });

  it('wraps around a closed path from a late start', () => {
    const c = pathPolyline(circle(100), 1);
    const g = placeGlyphs([10, 10], c, 0.999);
    expect(g.length).toBe(2);
    expect(g[1].x).toBeCloseTo(100, -1);
  });
});

describe('bounds and helpers', () => {
  it('bounds a glyph from its ascent above the path to its descent below', () => {
    const poly = pathPolyline(line, 1);
    const placed = placeGlyphs([20], poly);
    const box = placedBounds(placed, [20], [10], poly)!;
    expect(box.lo.x).toBeCloseTo(0, 9);
    expect(box.hi.x).toBeCloseTo(20, 9);
    expect(box.lo.y).toBeCloseTo(-9.5, 9);
    expect(box.hi.y).toBeCloseTo(3, 9);
  });

  it('falls back to the path bounds when nothing fits', () => {
    const poly = pathPolyline(line, 1);
    const box = placedBounds([], [], [], poly)!;
    expect(box).toEqual({ lo: { x: 0, y: 0 }, hi: { x: 100, y: 0 } });
  });

  it('round-trips a document path through the em-unit local frame', () => {
    const doc: Subpath = {
      closed: false,
      anchors: [
        { x: 50, y: 60, outX: 10, outY: 0, kind: 'smooth' },
        { x: 150, y: 60, inX: -10, inY: 0, kind: 'smooth' },
      ],
    };
    const tp = toTextPath(doc, { x: 50, y: 60 }, 20);
    expect(tp.anchors[1]).toMatchObject({ x: 5, y: 0, inX: -0.5 });
    const spec = { x: 50, y: 60, rotation: 0, fontSizePx: 20, onPath: { path: tp, start: 0.5 } };
    const d = docTextPath(spec)!;
    expect(d.poly.pts[0]).toEqual({ x: 50, y: 60 });
    expect(d.poly.pts[d.poly.pts.length - 1].x).toBeCloseTo(150, 9);
    const start = textPathStartPoint(spec)!;
    expect(start.x).toBeCloseTo(100, 6);
    expect(nearestLength(d.poly, { x: 125, y: 90 })).toBeCloseTo(75, 6);
    // A rotated object rotates its path about the anchor.
    const r = docTextPath({ ...spec, rotation: Math.PI / 2 })!;
    const end = r.poly.pts[r.poly.pts.length - 1];
    expect(end.x).toBeCloseTo(50, 6);
    expect(end.y).toBeCloseTo(160, 6);
    const back = r.toLocal(end);
    expect(back.x).toBeCloseTo(100, 6);
    expect(back.y).toBeCloseTo(0, 6);
  });
});
