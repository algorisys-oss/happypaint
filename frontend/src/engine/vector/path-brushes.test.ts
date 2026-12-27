import { describe, expect, test } from 'bun:test';
import type { PathAnchor, PathSpec, Subpath } from '../stroke/bezier-path';
import { distToPolyline, eraseAlong, joinEnds, openEndNear, smoothAlong } from './path-brushes';

const corner = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });
const spec = (subpaths: Subpath[], extra: Partial<PathSpec> = {}): PathSpec =>
  ({ id: 'p1', subpaths, stroke: { color: '#000', width: 2 }, ...extra }) as unknown as PathSpec;
const line = (pts: [number, number][]): Subpath => ({ closed: false, anchors: pts.map(([x, y]) => corner(x, y)) });
const square: Subpath = { closed: true, anchors: [corner(0, 0), corner(100, 0), corner(100, 100), corner(0, 100)] };

describe('distToPolyline', () => {
  test('distance to a segment and to a dot', () => {
    expect(distToPolyline({ x: 5, y: 3 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBeCloseTo(3);
    expect(distToPolyline({ x: 3, y: 4 }, [{ x: 0, y: 0 }])).toBeCloseTo(5);
  });
});

describe('Path Eraser', () => {
  test('a drag across the middle of an open line splits it into two shapes', () => {
    const r = eraseAlong(spec([line([[0, 0], [100, 0]])]), [{ x: 50, y: -20 }, { x: 50, y: 20 }], 5)!;
    expect(r).toHaveLength(2);
    const [a, b] = r;
    expect(a.id).toBe('p1');
    expect(b.id).toBeUndefined();
    const aEnd = a.subpaths[0].anchors.at(-1)!;
    const bStart = b.subpaths[0].anchors[0];
    expect(aEnd.x).toBeCloseTo(45, 1);
    expect(bStart.x).toBeCloseTo(55, 1);
    // A straight line stays straight: no handles appear.
    expect(a.subpaths[0].anchors.every((p) => p.outX === undefined && p.inX === undefined)).toBe(true);
  });

  test('a drag across one side of a closed square opens it into one open path', () => {
    const r = eraseAlong(spec([square]), [{ x: 50, y: -10 }, { x: 50, y: 10 }], 4)!;
    expect(r).toHaveLength(1);
    const sp = r[0].subpaths[0];
    expect(sp.closed).toBe(false);
    // From x≈54 on the top edge, round the three other sides, back to x≈46.
    expect(sp.anchors[0].x).toBeCloseTo(54, 1);
    expect(sp.anchors.at(-1)!.x).toBeCloseTo(46, 1);
    expect(sp.anchors).toHaveLength(6);
  });

  test('a drag that misses changes nothing; one over the whole line erases it', () => {
    const s = spec([line([[0, 0], [100, 0]])]);
    expect(eraseAlong(s, [{ x: 50, y: 50 }, { x: 60, y: 50 }], 5)).toBeNull();
    expect(eraseAlong(s, [{ x: -10, y: 0 }, { x: 110, y: 0 }], 5)).toEqual([]);
  });

  test('a curved segment keeps its curve on both sides of the gap', () => {
    const arc: Subpath = { closed: false, anchors: [{ x: 0, y: 0, outX: 0, outY: -55, kind: 'corner' }, { x: 100, y: 0, inX: 0, inY: -55, kind: 'corner' }] };
    const r = eraseAlong(spec([arc]), [{ x: 50, y: -60 }, { x: 50, y: 0 }], 4)!;
    expect(r).toHaveLength(2);
    expect(r[0].subpaths[0].anchors[0].outY).toBeLessThan(0);
    expect(r[1].subpaths[0].anchors.at(-1)!.inY).toBeLessThan(0);
  });
});

describe('Smooth', () => {
  // A zigzag of corners along y = 0 ± 4.
  const zig = line(Array.from({ length: 21 }, (_, i) => [i * 10, i % 2 ? 4 : -4] as [number, number]));

  test('smoothing along a zigzag leaves fewer points and a flatter line', () => {
    const r = smoothAlong(spec([zig]), [{ x: -10, y: 0 }, { x: 210, y: 0 }], 20, 1, 10)!;
    expect(r).not.toBeNull();
    const A = r.subpaths[0].anchors;
    expect(A.length).toBeLessThan(zig.anchors.length);
    // The ends stay where they were.
    expect(A[0]).toMatchObject({ x: 0, y: -4 });
    expect(A.at(-1)).toMatchObject({ x: 200, y: -4 });
    // Inner points sit closer to the middle line than the zigzag did.
    for (const p of A.slice(1, -1)) expect(Math.abs(p.y)).toBeLessThan(4);
  });

  test('only the part under the drag changes', () => {
    const r = smoothAlong(spec([zig]), [{ x: 140, y: 0 }, { x: 210, y: 0 }], 12, 1, 10)!;
    const A = r.subpaths[0].anchors;
    // The first ten anchors are as they were.
    for (let i = 0; i < 10; i++) expect(A[i]).toMatchObject({ x: zig.anchors[i].x, y: zig.anchors[i].y });
    expect(A.length).toBeLessThan(zig.anchors.length);
  });

  test('a drag that misses returns null', () => {
    expect(smoothAlong(spec([zig]), [{ x: 0, y: 300 }], 10)).toBeNull();
  });

  test('a whole closed outline stays closed', () => {
    const ring: Subpath = { closed: true, anchors: Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      const r = i % 2 ? 46 : 54;
      return corner(100 + r * Math.cos(a), 100 + r * Math.sin(a));
    }) };
    const r = smoothAlong(spec([ring]), [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }, { x: 0, y: 0 }], 200, 1, 12)!;
    expect(r.subpaths[0].closed).toBe(true);
    expect(r.subpaths[0].anchors.length).toBeLessThan(24);
  });
});

describe('Join', () => {
  const a = spec([line([[0, 0], [50, 0]])], { id: 'a' });
  const b = spec([line([[100, 0], [150, 0]])], { id: 'b' });

  test('the open end nearest the press, skipping one already taken', () => {
    const pool = [{ index: 0, spec: a }, { index: 1, spec: b }];
    expect(openEndNear(pool, { x: 52, y: 1 }, 6)).toEqual({ index: 0, atStart: false });
    expect(openEndNear(pool, { x: 52, y: 1 }, 1)).toBeNull();
    const first = openEndNear(pool, { x: 98, y: 0 }, 6)!;
    expect(first).toEqual({ index: 1, atStart: true });
    expect(openEndNear([{ index: 1, spec: b }], { x: 98, y: 0 }, 6, first)).toBeNull();
  });

  test('two shapes join at the dragged ends, whatever their direction', () => {
    const r = joinEnds(a, false, b, true)!;
    expect(r.id).toBe('b');
    expect(r.subpaths[0].anchors.map((p) => p.x)).toEqual([0, 50, 100, 150]);
    // a's start to b's end: a is walked backwards, then b backwards.
    const r2 = joinEnds(a, true, b, false)!;
    expect(r2.subpaths[0].anchors.map((p) => p.x)).toEqual([50, 0, 150, 100]);
  });

  test('touching ends merge into one point; one shape closes', () => {
    const c = spec([line([[50, 0], [80, 30]])], { id: 'c' });
    expect(joinEnds(a, false, c, true)!.subpaths[0].anchors).toHaveLength(3);
    const closed = joinEnds(spec([line([[0, 0], [50, 0], [25, 40]])]), true, null, false)!;
    expect(closed.subpaths[0].closed).toBe(true);
  });
});
