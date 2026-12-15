import { describe, expect, test } from 'bun:test';
import { segmentControls, type PathSpec } from '../stroke/bezier-path';
import { shapeToSubpath } from './shape-paths';
import { buildShapes, pathfinder, pointInRegion, shapeFaces, specArea, subpathRing } from './pathfinder';
import { refitClosedRing } from './curve-refit';

/**
 * Pathfinder. What these pin: areas by op (two overlapping squares: unite
 * 300, minus front 100, intersect 100… measured on the flattened result),
 * the style rule (front for most, back for Minus Front), a hole stays a hole,
 * a circle's curve survives (few smooth anchors, on the circle), shapes that
 * do not touch intersect to nothing, Divide's pieces and their styles, and the
 * refit keeps a rectangle's corners as the bare polygon.
 */

const sq = (x: number, y: number, s: number, color: [number, number, number]): PathSpec => ({
  subpaths: [
    {
      closed: true,
      anchors: [
        { x, y, kind: 'corner' },
        { x: x + s, y, kind: 'corner' },
        { x: x + s, y: y + s, kind: 'corner' },
        { x, y: y + s, kind: 'corner' },
      ],
    },
  ],
  fill: { color, opacity: 1 },
});
const RED: [number, number, number] = [1, 0, 0];
const BLUE: [number, number, number] = [0, 0, 1];
const a = sq(0, 0, 20, RED); // back
const b = sq(10, 0, 20, BLUE); // front, overlapping a by 10 × 20

/** Area of a result spec (even-odd over its subpaths). */
const areaOf = (s: PathSpec) => {
  let t = 0;
  for (const poly of specArea(s)) for (const ring of poly) {
    let x = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[(i + 1) % ring.length];
      x += x0 * y1 - x1 * y0;
    }
    t += (poly.indexOf(ring) === 0 ? 1 : -1) * Math.abs(x) / 2;
  }
  return t;
};

describe('shape modes', () => {
  test('unite, minus front, intersect, exclude: areas and styles', () => {
    const u = pathfinder([a, b], 'union').specs;
    expect(u.length).toBe(1);
    expect(areaOf(u[0])).toBeCloseTo(600, 6);
    expect(u[0].fill!.color).toEqual(BLUE); // the frontmost's style
    const m = pathfinder([a, b], 'subtract').specs[0];
    expect(areaOf(m)).toBeCloseTo(200, 6);
    expect(m.fill!.color).toEqual(RED); // Minus Front keeps the back one's
    expect(areaOf(pathfinder([a, b], 'intersect').specs[0])).toBeCloseTo(200, 6);
    const x = pathfinder([a, b], 'exclude').specs[0];
    expect(areaOf(x)).toBeCloseTo(400, 6);
  });

  test('a rectangle refits to its four corners, no handles', () => {
    const r = pathfinder([a, b], 'union').specs[0];
    expect(r.subpaths[0].anchors.length).toBe(4);
    expect(r.subpaths[0].anchors.every((p) => p.kind === 'corner' && p.outX === undefined)).toBe(true);
  });

  test('a hole stays a hole: a big square minus a small one inside', () => {
    const big = sq(0, 0, 100, RED);
    const small = sq(40, 40, 20, BLUE);
    const r = pathfinder([big, small], 'subtract').specs[0];
    expect(r.subpaths.length).toBe(2);
    expect(areaOf(r)).toBeCloseTo(10000 - 400, 6);
  });

  test('curves survive: a circle minus a square keeps few smooth anchors on the circle', () => {
    const circle: PathSpec = { subpaths: [shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 100, ry: 100, rot: 0 })], fill: { color: RED, opacity: 1 } };
    const r = pathfinder([circle, sq(0, -200, 200, BLUE)], 'subtract').specs[0];
    const anchors = r.subpaths[0].anchors;
    expect(anchors.length).toBeLessThan(12);
    expect(anchors.some((p) => p.kind === 'smooth')).toBe(true);
    // A quadrant is gone: one corner at the centre, the rest on the circle.
    const rim = anchors.filter((p) => Math.hypot(p.x, p.y) > 1);
    expect(rim.length).toBe(anchors.length - 1);
    for (const p of rim) expect(Math.abs(Math.hypot(p.x, p.y) - 100)).toBeLessThan(1);
  });

  test('shapes that do not touch intersect to nothing; one shape is not enough', () => {
    expect(pathfinder([a, sq(100, 100, 5, BLUE)], 'intersect').specs).toEqual([]);
    expect(pathfinder([a], 'union').specs).toEqual([]);
  });
});

describe('divide', () => {
  test('two overlapping squares → three pieces, each styled by the front shape over it', () => {
    const out = pathfinder([a, b], 'divide').specs;
    expect(out.length).toBe(3);
    const byColor = (c: [number, number, number]) => out.filter((s) => JSON.stringify(s.fill!.color) === JSON.stringify(c));
    expect(byColor(RED).length).toBe(1); // only a's left part
    expect(byColor(BLUE).length).toBe(2); // the overlap (b on top) and b's right part
    expect(out.map(areaOf).reduce((s, x) => s + x, 0)).toBeCloseTo(600, 6);
  });
});

describe('rings', () => {
  test('an open path closes straight; a line encloses nothing', () => {
    expect(subpathRing({ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 10, y: 0, kind: 'corner' }, { x: 10, y: 10, kind: 'corner' }] })?.length).toBe(3);
    expect(subpathRing({ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 10, y: 0, kind: 'corner' }] })).toBeNull();
  });
  test('refit: a circle cut by Intersect keeps to the arc (v0.243.0; was 2.7 px off)', () => {
    const r = 50;
    const k = 0.5522847498 * r;
    const circle = { stroke: { color: [0, 0, 0, 1], width: 1 }, subpaths: [{ closed: true, anchors: [
      { x: r, y: 0, inX: 0, inY: -k, outX: 0, outY: k, kind: 'smooth' },
      { x: 0, y: r, inX: k, inY: 0, outX: -k, outY: 0, kind: 'smooth' },
      { x: -r, y: 0, inX: 0, inY: k, outX: 0, outY: -k, kind: 'smooth' },
      { x: 0, y: -r, inX: -k, inY: 0, outX: k, outY: 0, kind: 'smooth' },
    ] }] } as unknown as PathSpec;
    const half = { stroke: { color: [0, 0, 0, 1], width: 1 }, fill: { color: [1, 0, 0, 1] }, subpaths: [{ closed: true, anchors: [
      { x: 0, y: -80, kind: 'corner' }, { x: 100, y: -80, kind: 'corner' }, { x: 100, y: 80, kind: 'corner' }, { x: 0, y: 80, kind: 'corner' },
    ] }] } as unknown as PathSpec;
    const out = pathfinder([circle, half], 'intersect').specs[0];
    const A = out.subpaths[0].anchors;
    let worst = 0;
    for (let i = 0; i < A.length; i++) {
      const [p0, p1, p2, p3] = segmentControls(A[i], A[(i + 1) % A.length]);
      for (let s = 0; s <= 16; s++) {
        const t = s / 16;
        const mt = 1 - t;
        const x = mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x;
        const y = mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y;
        worst = Math.max(worst, Math.min(Math.abs(Math.hypot(x, y) - r), Math.abs(x)));
      }
    }
    expect(worst).toBeLessThan(0.3);
    expect(A.length).toBeLessThanOrEqual(5);
  });
  test('refit: a square stays the bare polygon', () => {
    const r = refitClosedRing([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
    expect(r.map((p) => [p.x, p.y, p.kind])).toEqual([[0, 0, 'corner'], [10, 0, 'corner'], [10, 10, 'corner'], [0, 10, 'corner']]);
  });
});

describe('shape builder', () => {
  // a (back, red) 0–20, b (front, blue) 10–30: pieces a-only, lens, b-only.
  const f = shapeFaces([a, b]).faces;
  const find = (subset: string) => f.findIndex((x) => x.subset.join() === subset);

  test('three pieces with their covering shapes', () => {
    expect(f.length).toBe(3);
    expect(find('0')).toBeGreaterThanOrEqual(0);
    expect(find('0,1')).toBeGreaterThanOrEqual(0);
    expect(find('1')).toBeGreaterThanOrEqual(0);
    expect(pointInRegion(f[find('0,1')].region, 15, 10)).toBe(true);
    expect(pointInRegion(f[find('0,1')].region, 5, 10)).toBe(false);
  });

  test('merge a-only with the lens: one red 20-wide shape, b keeps its right part', () => {
    const r = buildShapes([a, b], f, [find('0'), find('0,1')], false);
    expect(r.specs.length).toBe(2);
    const m = r.specs[r.merged];
    expect(m.fill!.color).toEqual(RED); // the first picked piece's colour
    expect(areaOf(m)).toBeCloseTo(400, 6);
    const rest = r.specs.find((_, i) => i !== r.merged)!;
    expect(rest.fill!.color).toEqual(BLUE);
    expect(areaOf(rest)).toBeCloseTo(200, 6);
    expect(r.merged).toBe(1); // above the frontmost shape it took from
  });

  test('delete the lens: both keep their outer parts, nothing merged', () => {
    const r = buildShapes([a, b], f, [find('0,1')], true);
    expect(r.merged).toBe(-1);
    expect(r.specs.map(areaOf).map((x) => Math.round(x))).toEqual([200, 200]);
  });

  test('a shape no piece touches comes back unchanged', () => {
    const far = sq(100, 100, 10, BLUE);
    const ff = shapeFaces([a, b, far]).faces;
    const lens = ff.findIndex((x) => x.subset.join() === '0,1');
    const r = buildShapes([a, b, far], ff, [lens], true);
    expect(r.specs[r.specs.length - 1]).toEqual(far);
  });
});

describe('non-zero shapes (v0.241.8)', () => {
  /** A closed square subpath, clockwise on screen (y down) or not. */
  const ring = (x: number, y: number, s: number, cw = true) => {
    const pts = [
      { x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s },
    ];
    const ordered = cw ? pts : [...pts].reverse();
    return { closed: true, anchors: ordered.map((p) => ({ ...p, kind: 'corner' as const })) };
  };
  const spec = (subpaths: ReturnType<typeof ring>[], fillRule?: 'nonzero'): PathSpec => ({
    subpaths, fill: { color: RED, opacity: 1 }, ...(fillRule ? { fillRule } : {}),
  });
  /** Area with holes subtracted (outer ring minus the rest, per polygon). */
  const net = (mp: ReturnType<typeof specArea>) => {
    let t = 0;
    for (const poly of mp) poly.forEach((r, i) => {
      let a = 0;
      for (let k = 0; k < r.length; k++) a += r[k][0] * r[(k + 1) % r.length][1] - r[(k + 1) % r.length][0] * r[k][1];
      t += (i === 0 ? 1 : -1) * Math.abs(a) / 2;
    });
    return t;
  };

  test('overlapping contours wound the same way stay filled', () => {
    const subs = [ring(0, 0, 20), ring(10, 0, 20)];
    expect(net(specArea(spec(subs, 'nonzero')))).toBeCloseTo(600, 6); // the union
    expect(net(specArea(spec(subs)))).toBeCloseTo(400, 6); // even-odd: the overlap is a hole
  });

  test('a counter-wound inner contour is a hole; a same-wound one is not', () => {
    expect(net(specArea(spec([ring(0, 0, 30), ring(10, 10, 10, false)], 'nonzero')))).toBeCloseTo(800, 6);
    expect(net(specArea(spec([ring(0, 0, 30), ring(10, 10, 10, true)], 'nonzero')))).toBeCloseTo(900, 6);
    expect(net(specArea(spec([ring(0, 0, 30), ring(10, 10, 10, true)])))).toBeCloseTo(800, 6);
  });

  test('winding is counted, not guessed: a contour over part of a hole fills it there', () => {
    // +1 outer, −1 hole, +1 square inside the hole: winding 1 in that square.
    const subs = [ring(0, 0, 30), ring(10, 10, 10, false), ring(12, 12, 6)];
    expect(net(specArea(spec(subs, 'nonzero')))).toBeCloseTo(900 - 100 + 36, 6);
    expect(pointInRegion(specArea(spec(subs, 'nonzero')), 15, 15)).toBe(true);
    expect(pointInRegion(specArea(spec(subs, 'nonzero')), 11, 11)).toBe(false);
  });

  test('Unite with a non-zero glyph keeps its overlap filled', () => {
    const glyph = spec([ring(0, 0, 20), ring(10, 0, 20)], 'nonzero');
    const box = sq(0, 30, 10, BLUE);
    const out = pathfinder([glyph, box], 'union');
    expect(out.failed).toBe(false);
    const total = out.specs.reduce((t, s) => t + net(specArea(s)), 0);
    expect(total).toBeCloseTo(600 + 100, 0);
  });
});
