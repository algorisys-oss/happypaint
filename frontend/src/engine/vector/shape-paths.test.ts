import { describe, expect, test } from 'bun:test';
import { cubicAt, segmentControls } from '../stroke/bezier-path';
import { KAPPA, shapeToSubpath } from './shape-paths';

/**
 * Shape-tool shapes as editable paths (vector layers). What these pin: the
 * ellipse's four arcs stay on the ellipse (κ's error is ~0.03% of the radius),
 * rotation is applied to anchors and handles alike, rects and polygons are
 * closed corner paths, a line stays open.
 */

describe('shapeToSubpath', () => {
  test('a circle: every point of every arc is on the circle (within 0.03%)', () => {
    const r = 100;
    const sub = shapeToSubpath({ kind: 'ellipse', cx: 300, cy: 200, rx: r, ry: r, rot: 0 });
    expect(sub.closed).toBe(true);
    expect(sub.anchors.length).toBe(4);
    for (let i = 0; i < 4; i++) {
      const [p0, p1, p2, p3] = segmentControls(sub.anchors[i], sub.anchors[(i + 1) % 4]);
      for (let t = 0; t <= 1; t += 0.05) {
        const p = cubicAt(p0, p1, p2, p3, t);
        expect(Math.abs(Math.hypot(p.x - 300, p.y - 200) - r)).toBeLessThan(r * 0.0003);
      }
    }
  });

  test('anchors at 0°, 90°, 180°, 270°; handles κ·r long and tangent', () => {
    const sub = shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 40, ry: 20, rot: 0 });
    expect(sub.anchors.map((a) => [a.x, a.y])).toEqual([
      [40, 0],
      [0, 20],
      [-40, 0],
      [0, -20],
    ]);
    expect(sub.anchors[0].outY).toBeCloseTo(KAPPA * 20, 9);
    expect(sub.anchors[0].inY).toBeCloseTo(-KAPPA * 20, 9);
    expect(sub.anchors[1].outX).toBeCloseTo(-KAPPA * 40, 9);
  });

  test('rotation turns anchors about the centre and the handles with them', () => {
    const sub = shapeToSubpath({ kind: 'ellipse', cx: 10, cy: 10, rx: 40, ry: 20, rot: Math.PI / 2 });
    expect(sub.anchors[0].x).toBeCloseTo(10, 9);
    expect(sub.anchors[0].y).toBeCloseTo(50, 9);
    // The first handle pointed +y (down); a quarter turn points it −x.
    expect(sub.anchors[0].outX).toBeCloseTo(-KAPPA * 20, 9);
    expect(sub.anchors[0].outY).toBeCloseTo(0, 9);
  });

  test('a rect is four corners, closed, rotated about its centre', () => {
    const sub = shapeToSubpath({ kind: 'rect', cx: 0, cy: 0, hw: 30, hh: 10, rot: 0 });
    expect(sub.closed).toBe(true);
    expect(sub.anchors.map((a) => [a.x, a.y, a.kind])).toEqual([
      [-30, -10, 'corner'],
      [30, -10, 'corner'],
      [30, 10, 'corner'],
      [-30, 10, 'corner'],
    ]);
    const r = shapeToSubpath({ kind: 'rect', cx: 0, cy: 0, hw: 30, hh: 10, rot: Math.PI });
    expect(r.anchors[0].x).toBeCloseTo(30, 9);
    expect(r.anchors[0].y).toBeCloseTo(10, 9);
  });

  test('a polygon is closed; a line is open', () => {
    const tri = shapeToSubpath({ kind: 'polygon', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }] });
    expect(tri.closed).toBe(true);
    expect(tri.anchors.length).toBe(3);
    const line = shapeToSubpath({ kind: 'line', a: { x: 1, y: 2 }, b: { x: 3, y: 4 } });
    expect(line.closed).toBe(false);
    expect(line.anchors.map((a) => [a.x, a.y])).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});
