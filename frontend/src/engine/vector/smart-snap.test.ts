import { describe, expect, test } from 'bun:test';
import { buildSnapTargets, nearestAnchor, snapMove, snapPoint, snapValue, snapRotation, straightEdges } from './smart-snap';
import { expectWithinBudget } from '../../../test-support/timing-budget';

// A 100×50 box at (200, 100): x 200 / 250 / 300, y 100 / 125 / 150.
const other = { x: 200, y: 100, width: 100, height: 50 };

describe('snapMove', () => {
  const t = buildSnapTargets({ boxes: [other] });

  test('an edge within the tolerance lands on the nearest target, per axis', () => {
    // Left edge 303 is 3 from the other's right edge 300; top 98 is 2 from 100.
    const r = snapMove(t, { x: 303, y: 98, width: 40, height: 40 }, 6);
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(2);
    const xl = r.hint.lines.find((l) => l.axis === 'x' && l.at === 300)!;
    // The line spans the other box (100–150) and the moved one (100–140).
    expect(xl).toEqual({ axis: 'x', at: 300, from: 100, to: 150 });
    expect(r.hint.lines.some((l) => l.axis === 'y' && l.at === 100)).toBe(true);
  });

  test('centres snap to centres', () => {
    // Centre x 247 → 250.
    const r = snapMove(t, { x: 227, y: 400, width: 40, height: 40 }, 6);
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(0);
  });

  test('nothing beyond the tolerance', () => {
    const r = snapMove(t, { x: 310, y: 300, width: 40, height: 40 }, 6);
    expect(r.dx).toBe(0);
    expect(r.dy).toBe(0);
    expect(r.hint.lines).toEqual([]);
  });

  test('the nearest of several candidates wins', () => {
    // Left 296 (4 from 300) vs right 336 (no target): left wins; centre 316 none.
    const r = snapMove(t, { x: 296, y: 300, width: 40, height: 40 }, 6);
    expect(r.dx).toBe(4);
  });
});

describe('snapPoint', () => {
  const t = buildSnapTargets({ boxes: [other], anchors: [{ x: 500, y: 500 }] });

  test('an anchor within the tolerance wins outright, with a ring', () => {
    const r = snapPoint(t, { x: 503, y: 498 }, 6);
    expect(r.p).toEqual({ x: 500, y: 500 });
    expect(r.hint.ring).toEqual({ x: 500, y: 500 });
  });

  test('otherwise each axis aligns on its own, to anchors as well as boxes', () => {
    const r = snapPoint(t, { x: 502, y: 300 }, 6);
    expect(r.p).toEqual({ x: 500, y: 300 });
    expect(r.hint.lines[0]).toEqual({ axis: 'x', at: 500, from: 300, to: 500 });
  });

  test('a side handle moves one axis only', () => {
    const r = snapPoint(t, { x: 302, y: 102 }, 6, { x: true, y: false });
    expect(r.p).toEqual({ x: 300, y: 102 });
  });

  test('nothing near: unchanged', () => {
    const r = snapPoint(t, { x: 700, y: 700 }, 6);
    expect(r.snapped).toBe(false);
    expect(r.p).toEqual({ x: 700, y: 700 });
  });
});

describe('guides and grid', () => {
  test('axis-aligned guides are targets; their lines are full length', () => {
    const t = buildSnapTargets({ boxes: [], guides: [{ x: 400 }] });
    const r = snapMove(t, { x: 397, y: 0, width: 40, height: 10 }, 6);
    expect(r.dx).toBe(3);
    expect(r.hint.lines[0].from).toBe(-Infinity);
  });

  test('the grid snaps but draws no line; a shape beats it at the same distance', () => {
    const g = buildSnapTargets({ boxes: [], grid: 50 });
    expect(snapValue(g, 'x', 103, 6)).toBe(100);
    expect(snapMove(g, { x: 103, y: 0, width: 10, height: 10 }, 6).hint.lines).toEqual([]);
    const both = buildSnapTargets({ boxes: [{ x: 106, y: 0, width: 1, height: 1 }], grid: 100 });
    // 103 is 3 from the grid line 100 and 3 from the shape's edge 106.
    expect(snapValue(both, 'x', 103, 6)).toBe(106);
    expect(snapValue(both, 'x', 102, 6)).toBe(100); // nearer the grid
  });
});

describe('scale', () => {
  test('2 000 shapes: build once, query fast', () => {
    const boxes = Array.from({ length: 2000 }, (_, i) => ({ x: (i % 50) * 37, y: Math.floor(i / 50) * 41, width: 20, height: 25 }));
    const anchors = boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]);
    const t0 = performance.now();
    const t = buildSnapTargets({ boxes, anchors });
    for (let i = 0; i < 1000; i++) {
      snapMove(t, { x: i * 1.7, y: i * 1.3, width: 30, height: 30 }, 6);
      snapPoint(t, { x: i * 2.1, y: i * 0.9 }, 6);
    }
    // Measured alone: build ~3 ms, the 1 000 move + point queries 70–95 ms
    // (equal spacing included). Inside a full `bun run test` it reached
    // 288 ms under load (2026-12-05), so the limit leaves room for that and
    // still catches a per-query scan of every shape.
    expectWithinBudget('snap targets: build + 1 000 move and point queries', performance.now() - t0, 600);
    expect(nearestAnchor(t, { x: 1, y: 1 }, 6)).toEqual({ x: 0, y: 0 });
  });
});

describe('equal spacing', () => {
  // A row: L at 0–100, R at 300–400 (y 0–50); the moving box is 50 wide.
  const L = { x: 0, y: 0, width: 100, height: 50 };
  const R = { x: 300, y: 0, width: 100, height: 50 };
  test('between two neighbours: both gaps equal (75)', () => {
    const t = buildSnapTargets({ boxes: [L, R] });
    const r = snapMove(t, { x: 172, y: 10, width: 50, height: 30 }, 6);
    expect(r.dx).toBeCloseTo(3, 9); // 175 − 172
    expect(r.hint.gaps?.length).toBe(2);
    expect(r.hint.gaps![0]).toMatchObject({ axis: 'x', from: 100, to: 175 });
    expect(r.hint.gaps![1]).toMatchObject({ axis: 'x', from: 225, to: 300 });
  });
  test('repeating a gap already in the row', () => {
    // A 0–100, B 140–240 (gap 40); the box after B lands 40 past it.
    const A = { x: 0, y: 0, width: 100, height: 50 };
    const B = { x: 140, y: 0, width: 100, height: 50 };
    const t = buildSnapTargets({ boxes: [A, B] });
    const r = snapMove(t, { x: 283, y: 0, width: 60, height: 50 }, 6);
    expect(r.dx).toBeCloseTo(-3, 9); // 280 − 283
    expect(r.hint.gaps?.some((g) => g.from === 100 && g.to === 140)).toBe(true);
  });
  test('boxes out of the row, or too far, do nothing', () => {
    const t = buildSnapTargets({ boxes: [L, { ...R, y: 500 }] });
    expect(snapMove(t, { x: 172, y: 10, width: 50, height: 30 }, 6).hint.gaps).toBeUndefined();
    const t2 = buildSnapTargets({ boxes: [L, R] });
    expect(snapMove(t2, { x: 150, y: 10, width: 50, height: 30 }, 6).dx).toBe(0);
  });
});

describe('rotation snapping (v0.241.10)', () => {
  const rect = (x: number, y: number, w: number, h: number) => ({
    subpaths: [{ closed: true, anchors: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }],
  });
  const line = (ax: number, ay: number, bx: number, by: number) => ({ subpaths: [{ closed: false, anchors: [{ x: ax, y: ay }, { x: bx, y: by }] }] });
  const deg = (r: number) => (r * 180) / Math.PI;

  test('straight edges: a rectangle has four, folded to two directions; curves have none', () => {
    const e = straightEdges([rect(0, 0, 40, 20)]);
    expect(e.length).toBe(4);
    expect(new Set(e.map((x) => Math.round(deg(x.angle)))).size).toBe(2);
    const curve = { subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, out: { x: 10, y: 20 } }, { x: 40, y: 0, in: { x: 30, y: 20 } }] }] };
    expect(straightEdges([curve]).length).toBe(0);
    // Handles lying on the segment keep it straight.
    const flat = { subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, out: { x: 10, y: 0 } }, { x: 40, y: 0, in: { x: 30, y: 0 } }] }] };
    expect(straightEdges([flat]).length).toBe(1);
  });

  test('a turn near a target edge snaps parallel to it, and names it', () => {
    const own = straightEdges([rect(0, 0, 40, 20)]);
    const target = straightEdges([line(0, 0, 100, 100 * Math.tan((30 * Math.PI) / 180))]); // a 30° edge
    const r = snapRotation(own, target, (28.5 * Math.PI) / 180, (3 * Math.PI) / 180);
    expect(r).not.toBeNull();
    expect(deg(r!.angle)).toBeCloseTo(30, 6);
    expect(r!.target).toBe(target[0]);
  });

  test('either of the shape’s directions can line up; far turns are left alone', () => {
    const own = straightEdges([rect(0, 0, 40, 20)]);
    const target = straightEdges([line(0, 0, 100, 100 * Math.tan((30 * Math.PI) / 180))]);
    // 30° − 90° = −60°: the rectangle's vertical edges come parallel to the target.
    expect(deg(snapRotation(own, target, (-61 * Math.PI) / 180, (3 * Math.PI) / 180)!.angle)).toBeCloseTo(-60, 6);
    expect(snapRotation(own, target, (10 * Math.PI) / 180, (3 * Math.PI) / 180)).toBeNull();
  });
});
