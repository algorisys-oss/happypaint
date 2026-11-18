import { describe, expect, test } from 'bun:test';
import { ANGLE_STEP, holdDragShape, moveHandle } from './quick-shape';
import type { QuickShape } from './quick-shape';

/**
 * QuickShape's "keep dragging after the snap" geometry: the pen is still down
 * when the stroke snaps, and what it does next reshapes the snapped shape
 * (`holdDragShape`). Pure math; the canvas only supplies the pen positions.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const LINE: QuickShape = { kind: 'line', a: { x: 100, y: 100 }, b: { x: 200, y: 100 } };
const ELLIPSE: QuickShape = { kind: 'ellipse', cx: 200, cy: 200, rx: 100, ry: 50, rot: 0 };
const RECT: QuickShape = { kind: 'rect', cx: 200, cy: 200, hw: 100, hh: 50, rot: 0 };
const SQUARE_POLY: QuickShape = {
  kind: 'polygon',
  pts: [
    { x: 300, y: 200 },
    { x: 200, y: 300 },
    { x: 100, y: 200 },
    { x: 200, y: 100 },
  ],
};

describe('holdDragShape — line', () => {
  test('the free end follows the pen; the start stays put', () => {
    const s = holdDragShape(LINE, { x: 200, y: 100 }, { x: 320, y: 180 });
    expect(s).toEqual({ kind: 'line', a: { x: 100, y: 100 }, b: { x: 320, y: 180 } });
  });

  test('where the pen was at the snap does not matter for a line', () => {
    const near = holdDragShape(LINE, { x: 198, y: 101 }, { x: 320, y: 180 });
    const far = holdDragShape(LINE, { x: 0, y: 0 }, { x: 320, y: 180 });
    expect(near).toEqual(far);
  });

  test('constrain locks to the nearest 45° ray from the start, keeping the length', () => {
    const s = holdDragShape(LINE, { x: 200, y: 100 }, { x: 300, y: 110 }, true);
    if (s.kind !== 'line') throw new Error('expected a line');
    expect(s.a).toEqual({ x: 100, y: 100 });
    expect(s.b.x).toBeCloseTo(100 + Math.hypot(200, 10), 6);
    expect(s.b.y).toBeCloseTo(100, 6);
  });

  test('does not mutate the shape it was given', () => {
    const before = JSON.stringify(LINE);
    holdDragShape(LINE, { x: 200, y: 100 }, { x: 5, y: 5 }, true);
    expect(JSON.stringify(LINE)).toBe(before);
  });
});

describe('holdDragShape — closed shapes scale and turn about their centre', () => {
  test('pulling straight out from the centre scales, without turning', () => {
    // Pen on the ellipse's right edge (100 from centre), pulled out to 150.
    const s = holdDragShape(ELLIPSE, { x: 300, y: 200 }, { x: 350, y: 200 });
    if (s.kind !== 'ellipse') throw new Error('expected an ellipse');
    expect(s.cx).toBe(200);
    expect(s.cy).toBe(200);
    expect(s.rx).toBeCloseTo(150, 6);
    expect(s.ry).toBeCloseTo(75, 6);
    expect(s.rot).toBeCloseTo(0, 6);
  });

  test('swinging round the centre turns, without scaling', () => {
    // Same distance from the centre, a quarter turn clockwise (y is down).
    const s = holdDragShape(RECT, { x: 300, y: 200 }, { x: 200, y: 300 });
    if (s.kind !== 'rect') throw new Error('expected a rect');
    expect(s.cx).toBe(200);
    expect(s.cy).toBe(200);
    expect(s.hw).toBeCloseTo(100, 6);
    expect(s.hh).toBeCloseTo(50, 6);
    expect(s.rot).toBeCloseTo(Math.PI / 2, 6);
  });

  test('the outline point under the pen stays under the pen', () => {
    // The pen held vertex 0 of the polygon; wherever it goes, vertex 0 goes.
    const to = { x: 260, y: 330 };
    const s = holdDragShape(SQUARE_POLY, { x: 300, y: 200 }, to);
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    expect(s.pts[0].x).toBeCloseTo(to.x, 6);
    expect(s.pts[0].y).toBeCloseTo(to.y, 6);
    // A rigid similarity: still a square about the same centre.
    const r = Math.hypot(to.x - 200, to.y - 200);
    for (const p of s.pts) expect(Math.hypot(p.x - 200, p.y - 200)).toBeCloseTo(r, 6);
    expect(s.pts.length).toBe(4);
  });

  test('no pen travel leaves the shape exactly as it snapped', () => {
    const at = { x: 300, y: 200 };
    expect(holdDragShape(ELLIPSE, at, at)).toEqual(ELLIPSE);
    expect(holdDragShape(RECT, at, at)).toEqual(RECT);
    const p = holdDragShape(SQUARE_POLY, at, at);
    if (p.kind !== 'polygon') throw new Error('expected a polygon');
    p.pts.forEach((v, i) => {
      expect(v.x).toBeCloseTo((SQUARE_POLY as { pts: { x: number; y: number }[] }).pts[i].x, 6);
      expect(v.y).toBeCloseTo((SQUARE_POLY as { pts: { x: number; y: number }[] }).pts[i].y, 6);
    });
  });

  test('constrain snaps the turn to 15° steps and still scales', () => {
    // 20° round from the right edge, at 1.5× the distance.
    const a = (20 * Math.PI) / 180;
    const to = { x: 200 + 150 * Math.cos(a), y: 200 + 150 * Math.sin(a) };
    const s = holdDragShape(RECT, { x: 300, y: 200 }, to, true);
    if (s.kind !== 'rect') throw new Error('expected a rect');
    expect(s.rot).toBeCloseTo(ANGLE_STEP, 6);
    expect(s.hw).toBeCloseTo(150, 6);
    expect(s.hh).toBeCloseTo(75, 6);
  });

  test('constrain snaps a polygon by its first vertex, like the rotate knob', () => {
    const a = (20 * Math.PI) / 180;
    const to = { x: 200 + 100 * Math.cos(a), y: 200 + 100 * Math.sin(a) };
    const s = holdDragShape(SQUARE_POLY, { x: 300, y: 200 }, to, true);
    if (s.kind !== 'polygon') throw new Error('expected a polygon');
    const bearing = Math.atan2(s.pts[0].y - 200, s.pts[0].x - 200);
    expect(bearing).toBeCloseTo(ANGLE_STEP, 6);
  });

  test('a pen that snapped on the centre cannot scale or turn the shape', () => {
    // No lever arm: the ratio and the angle are both meaningless there.
    expect(holdDragShape(ELLIPSE, { x: 200, y: 200 }, { x: 400, y: 90 })).toEqual(ELLIPSE);
    expect(holdDragShape(SQUARE_POLY, { x: 200, y: 200 }, { x: 400, y: 90 })).toEqual(SQUARE_POLY);
  });

  test('dragging onto the centre never collapses the shape to nothing', () => {
    const e = holdDragShape(ELLIPSE, { x: 300, y: 200 }, { x: 200, y: 200 });
    if (e.kind !== 'ellipse') throw new Error('expected an ellipse');
    expect(e.rx).toBeGreaterThanOrEqual(1);
    expect(e.ry).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(e.rot)).toBe(true);
    const p = holdDragShape(SQUARE_POLY, { x: 300, y: 200 }, { x: 200, y: 200 });
    if (p.kind !== 'polygon') throw new Error('expected a polygon');
    for (const v of p.pts) {
      expect(Number.isFinite(v.x)).toBe(true);
      expect(Number.isFinite(v.y)).toBe(true);
    }
    expect(Math.hypot(p.pts[0].x - 200, p.pts[0].y - 200)).toBeGreaterThan(0);
  });
});

describe('moveHandle — a line end under Shift', () => {
  test('locks to 45° about the OTHER end, whichever end is dragged', () => {
    const b = moveHandle(LINE, 'b', { x: 300, y: 110 }, true);
    if (b.kind !== 'line') throw new Error('expected a line');
    expect(b.a).toEqual({ x: 100, y: 100 });
    expect(b.b.y).toBeCloseTo(100, 6);

    const a = moveHandle(LINE, 'a', { x: 195, y: 0 }, true);
    if (a.kind !== 'line') throw new Error('expected a line');
    expect(a.b).toEqual({ x: 200, y: 100 });
    expect(a.a.x).toBeCloseTo(200, 6);
    expect(a.a.y).toBeCloseTo(100 - Math.hypot(5, 100), 6);
  });

  test('without Shift the end goes exactly where the pointer is', () => {
    expect(moveHandle(LINE, 'b', { x: 300, y: 110 })).toEqual({
      kind: 'line',
      a: { x: 100, y: 100 },
      b: { x: 300, y: 110 },
    });
  });
});
