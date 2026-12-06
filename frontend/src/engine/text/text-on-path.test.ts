import { describe, expect, it } from 'bun:test';
import {
  cloneTextPath,
  sameSubpath,
  shapeToTextPath,
  docTextPath,
  nearestLength,
  pathPolyline,
  placeGlyphs,
  placedBounds,
  pointAtLength,
  textPathStartPoint,
  textPathEndPoint,
  toTextPath,
  alignToPath,
  pathCaret,
  pathOffsetAt,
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

describe('linked to a shape', () => {
  const shape = {
    subpaths: [
      { closed: false, anchors: [{ x: 0, y: 0 }] }, // too short: skipped
      { closed: true, anchors: [{ x: 120, y: 60, outX: 10, outY: -5 }, { x: 220, y: 90, inX: -8, inY: 4 }, { x: 160, y: 160 }] },
    ],
  };
  const frame = { x: 100, y: 50, rotation: 0.5, fontSizePx: 20 };

  it('derives the first usable subpath into the text frame, exactly invertible', () => {
    const sub = shapeToTextPath(shape, frame)!;
    expect(sub.closed).toBe(true);
    const cos = Math.cos(frame.rotation), sin = Math.sin(frame.rotation);
    const toDoc = (x: number, y: number) => ({ x: frame.x + (x * cos - y * sin) * frame.fontSizePx, y: frame.y + (x * sin + y * cos) * frame.fontSizePx });
    const vec = (x: number, y: number) => ({ x: (x * cos - y * sin) * frame.fontSizePx, y: (x * sin + y * cos) * frame.fontSizePx });
    sub.anchors.forEach((a, i) => {
      const o = shape.subpaths[1].anchors[i] as { x: number; y: number; inX?: number; inY?: number; outX?: number; outY?: number };
      const d = toDoc(a.x, a.y);
      expect(d.x).toBeCloseTo(o.x, 9);
      expect(d.y).toBeCloseTo(o.y, 9);
      if (o.outX !== undefined) {
        const h = vec(a.outX!, a.outY!);
        expect(h.x).toBeCloseTo(o.outX, 9);
        expect(h.y).toBeCloseTo(o.outY!, 9);
      }
      if (o.inX !== undefined) {
        const h = vec(a.inX!, a.inY!);
        expect(h.x).toBeCloseTo(o.inX, 9);
      }
    });
  });

  it('matches toTextPath for an unrotated frame', () => {
    const f0 = { ...frame, rotation: 0 };
    const a = shapeToTextPath(shape, f0)!;
    const b = toTextPath(shape.subpaths[1], { x: f0.x, y: f0.y }, f0.fontSizePx);
    expect(sameSubpath(a, b)).toBe(true);
  });

  it('no usable subpath → null; sameSubpath sees a moved point', () => {
    expect(shapeToTextPath({ subpaths: [{ closed: false, anchors: [{ x: 1, y: 1 }] }] }, frame)).toBeNull();
    const a = shapeToTextPath(shape, frame)!;
    const b = { ...a, anchors: a.anchors.map((p, i) => (i === 1 ? { ...p, x: p.x + 0.01 } : p)) };
    expect(sameSubpath(a, a)).toBe(true);
    expect(sameSubpath(a, b)).toBe(false);
  });

  it('cloneTextPath copies the link', () => {
    const tp = { path: shape.subpaths[1], source: { layer: 'L', shape: 'S' } };
    const c = cloneTextPath(tp);
    expect(c.source).toEqual(tp.source);
    expect(c.source).not.toBe(tp.source);
  });
});

describe('placeGlyphs with an end bracket', () => {
  const poly = pathPolyline(line, 1);
  it('drops glyphs past the end fraction on an open path', () => {
    // Ten 10-wide glyphs on a 100-long line, end at 0.5: five fit.
    const placed = placeGlyphs(Array(10).fill(10), poly, 0, 'left', 0.5);
    expect(placed.map((g) => g.index)).toEqual([0, 1, 2, 3, 4]);
  });
  it('centres within start..end', () => {
    const placed = placeGlyphs([10, 10], poly, 0.2, 'center', 0.6);
    // Span 20..60, text 20 wide: begins at 30, centres at 35 and 45.
    expect(placed[0].x).toBeCloseTo(35, 5);
    expect(placed[1].x).toBeCloseTo(45, 5);
  });
  it('right-aligns to the end bracket', () => {
    const placed = placeGlyphs([10], poly, 0, 'right', 0.5);
    expect(placed[0].x).toBeCloseTo(45, 5);
  });
  it('an end before the start leaves no span on an open path', () => {
    expect(placeGlyphs([10], poly, 0.6, 'left', 0.4)).toEqual([]);
  });
  it('wraps past the seam on a closed path', () => {
    const c = pathPolyline(circle(100), 1);
    const L = c.length;
    // Start at 0.9, end at 0.1: a span of 0.2 L across the seam.
    const w = (0.2 * L) / 4;
    const placed = placeGlyphs(Array(8).fill(w), c, 0.9, 'left', 0.1);
    expect(placed.length).toBe(4);
  });
  it('absent end keeps the old behaviour', () => {
    expect(placeGlyphs(Array(10).fill(10), poly, 0, 'left', undefined).length).toBe(10);
  });
});

describe('textPathEndPoint', () => {
  it('is the path end by default and the end fraction when set', () => {
    const frame = { x: 0, y: 0, rotation: 0, fontSizePx: 1, onPath: { path: line } };
    expect(textPathEndPoint(frame)!.x).toBeCloseTo(100, 5);
    expect(textPathEndPoint({ ...frame, onPath: { path: line, end: 0.25 } })!.x).toBeCloseTo(25, 5);
  });
});

describe('alignToPath', () => {
  const placed = [{ index: 0, x: 50, y: 0, angle: 0 }];
  it('baseline leaves glyphs where they are', () => {
    expect(alignToPath(placed, [8], [2], 'baseline')).toEqual(placed);
    expect(alignToPath(placed, [8], [2], undefined)).toEqual(placed);
  });
  it('ascender hangs the text below the path (canvas y down)', () => {
    expect(alignToPath(placed, [8], [2], 'ascender')[0].y).toBeCloseTo(8, 9);
  });
  it('descender lifts the text above the path', () => {
    expect(alignToPath(placed, [8], [2], 'descender')[0].y).toBeCloseTo(-2, 9);
  });
  it('center puts the middle of ascender..descender on the path', () => {
    expect(alignToPath(placed, [8], [2], 'center')[0].y).toBeCloseTo(3, 9);
  });
  it('shifts along the glyph normal on a turned glyph', () => {
    const g = alignToPath([{ index: 0, x: 0, y: 0, angle: Math.PI / 2 }], [8], [2], 'ascender')[0];
    // Direction +y, so "down" in the glyph frame is −x.
    expect(g.x).toBeCloseTo(-8, 9);
    expect(g.y).toBeCloseTo(0, 9);
  });
});

describe('pathCaret / pathOffsetAt', () => {
  const poly = pathPolyline(line, 1);
  const widths = [10, 10, 10];
  const placed = placeGlyphs(widths, poly, 0.1, 'left');
  it('the caret sits at the left edge of the glyph at the offset', () => {
    expect(pathCaret(placed, widths, 0)!.x).toBeCloseTo(10, 5);
    expect(pathCaret(placed, widths, 1)!.x).toBeCloseTo(20, 5);
  });
  it('at the end, the right edge of the last glyph', () => {
    expect(pathCaret(placed, widths, 3)!.x).toBeCloseTo(40, 5);
  });
  it('past hidden overflow, the last placed glyph', () => {
    const cut = placeGlyphs(widths, poly, 0, 'left', 0.24); // two fit
    expect(cut.length).toBe(2);
    expect(pathCaret(cut, widths, 3)!.x).toBeCloseTo(20, 5);
  });
  it('null with nothing placed', () => {
    expect(pathCaret([], widths, 0)).toBeNull();
  });
  it('offset from a point: nearest glyph, before or after its centre', () => {
    expect(pathOffsetAt(placed, { x: 12, y: 3 })).toBe(0);
    expect(pathOffsetAt(placed, { x: 18, y: -3 })).toBe(1);
    expect(pathOffsetAt(placed, { x: 99, y: 0 })).toBe(3);
    expect(pathOffsetAt([], { x: 0, y: 0 })).toBe(0);
  });
});
