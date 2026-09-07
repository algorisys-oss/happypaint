import { describe, expect, test } from 'bun:test';
import {
  alignOffsets,
  distributeOffsets,
  spacingOffsets,
  unionBounds,
  type AlignItem,
} from './layer-align';

/**
 * Layer align / distribute geometry (v0.177.0). Every function returns the
 * DELTA to move each item by, never a new rect — the engine applies deltas as
 * one undoable translate per layer, so a wrong sign here silently throws
 * artwork off the canvas the way the canvas-resize offsets could.
 *
 * All rects are document space, top-left origin.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const item = (id: string, x: number, y: number, width: number, height: number): AlignItem => ({
  id,
  bounds: { x, y, width, height },
});

const dx = (m: Map<string, { dx: number; dy: number }>, id: string) => m.get(id)!.dx;
const dy = (m: Map<string, { dx: number; dy: number }>, id: string) => m.get(id)!.dy;

const canvas = { x: 0, y: 0, width: 200, height: 100 };

describe('unionBounds', () => {
  test('encloses every item', () => {
    expect(unionBounds([item('a', 10, 20, 30, 40), item('b', 50, 5, 10, 10)])).toEqual({
      x: 10,
      y: 5,
      width: 50, // 10 → 60
      height: 55, // 5 → 60
    });
  });

  test('a single item is its own union', () => {
    expect(unionBounds([item('a', 7, 8, 9, 10)])).toEqual({ x: 7, y: 8, width: 9, height: 10 });
  });

  test('nothing to enclose is null, not a zero rect', () => {
    expect(unionBounds([])).toBeNull();
  });
});

describe('alignOffsets', () => {
  const items = [item('a', 10, 10, 20, 20), item('b', 100, 60, 40, 30)];

  test('left pins every item to the target left edge', () => {
    const m = alignOffsets(items, 'left', canvas);
    expect(dx(m, 'a')).toBe(-10);
    expect(dx(m, 'b')).toBe(-100);
    expect(dy(m, 'a')).toBe(0); // a horizontal mode never moves vertically
    expect(dy(m, 'b')).toBe(0);
  });

  test('right pins the far edges, not the origins', () => {
    const m = alignOffsets(items, 'right', canvas);
    expect(dx(m, 'a')).toBe(170); // 10 + 20 → 200
    expect(dx(m, 'b')).toBe(60); // 100 + 40 → 200
  });

  test('hcenter centres each item on the target centre', () => {
    const m = alignOffsets(items, 'hcenter', canvas);
    expect(dx(m, 'a')).toBe(80); // centre 20 → 100
    expect(dx(m, 'b')).toBe(-20); // centre 120 → 100
  });

  test('top / bottom / vcenter move only vertically', () => {
    const top = alignOffsets(items, 'top', canvas);
    expect(dy(top, 'a')).toBe(-10);
    expect(dy(top, 'b')).toBe(-60);
    expect(dx(top, 'a')).toBe(0);

    const bottom = alignOffsets(items, 'bottom', canvas);
    expect(dy(bottom, 'a')).toBe(70); // 10 + 20 → 100
    expect(dy(bottom, 'b')).toBe(10); // 60 + 30 → 100

    const mid = alignOffsets(items, 'vcenter', canvas);
    expect(dy(mid, 'a')).toBe(30); // centre 20 → 50
    expect(dy(mid, 'b')).toBe(-25); // centre 75 → 50
  });

  test('offsets are whole pixels — a half-pixel translate would resample', () => {
    const m = alignOffsets([item('a', 0, 0, 21, 21)], 'hcenter', { x: 0, y: 0, width: 100, height: 100 });
    expect(Number.isInteger(dx(m, 'a'))).toBe(true);
  });

  test('an item already in place gets a zero delta', () => {
    const m = alignOffsets([item('a', 0, 0, 10, 10)], 'left', canvas);
    expect(dx(m, 'a')).toBe(0);
  });

  test('no items is an empty map, not a throw', () => {
    expect(alignOffsets([], 'left', canvas).size).toBe(0);
  });
});

describe('distributeOffsets', () => {
  test('spaces the middle centres evenly and leaves the extremes alone', () => {
    // centres at 5, 30, 95 → the outer two stay, the middle goes to 50.
    const items = [item('a', 0, 0, 10, 10), item('b', 25, 0, 10, 10), item('c', 90, 0, 10, 10)];
    const m = distributeOffsets(items, 'h');
    expect(dx(m, 'a')).toBe(0);
    expect(dx(m, 'c')).toBe(0);
    expect(dx(m, 'b')).toBe(20); // centre 30 → 50
  });

  test('input order does not matter — position does', () => {
    const items = [item('c', 90, 0, 10, 10), item('b', 25, 0, 10, 10), item('a', 0, 0, 10, 10)];
    const m = distributeOffsets(items, 'h');
    expect(dx(m, 'b')).toBe(20);
  });

  test('the vertical axis distributes vertically and never sideways', () => {
    const items = [item('a', 0, 0, 10, 10), item('b', 0, 25, 10, 10), item('c', 0, 90, 10, 10)];
    const m = distributeOffsets(items, 'v');
    expect(dy(m, 'b')).toBe(20);
    expect(dx(m, 'b')).toBe(0);
  });

  test('fewer than three items has nothing to distribute', () => {
    expect(distributeOffsets([item('a', 0, 0, 10, 10), item('b', 50, 0, 10, 10)], 'h').size).toBe(0);
  });
});

describe('spacingOffsets', () => {
  test('equalises the gaps between edges, keeping the extremes', () => {
    // widths 10/30/10 over 0..100 → free space 100 − 50 = 50, two gaps of 25.
    const items = [item('a', 0, 0, 10, 10), item('b', 20, 0, 30, 10), item('c', 90, 0, 10, 10)];
    const m = spacingOffsets(items, 'h');
    expect(dx(m, 'a')).toBe(0);
    expect(dx(m, 'c')).toBe(0);
    expect(dx(m, 'b')).toBe(15); // 10 + 25 = 35, from 20
  });

  test('unequal widths still come out with equal gaps', () => {
    const items = [item('a', 0, 0, 10, 10), item('b', 30, 0, 5, 10), item('c', 40, 0, 20, 10), item('d', 100, 0, 10, 10)];
    const m = spacingOffsets(items, 'h');
    const moved = items
      .map((it) => ({ ...it, x: it.bounds.x + dx(m, it.id), w: it.bounds.width }))
      .sort((p, q) => p.x - q.x);
    const gaps = moved.slice(1).map((it, i) => it.x - (moved[i].x + moved[i].w));
    // Whole-pixel offsets can only land the gaps within a pixel of each other.
    for (const g of gaps) expect(Math.abs(g - gaps[0])).toBeLessThanOrEqual(1);
  });

  test('overlapping items get negative gaps rather than being clamped', () => {
    // Total width 90 in a 60-wide span → the gaps must go negative, evenly.
    const items = [item('a', 0, 0, 30, 10), item('b', 5, 0, 30, 10), item('c', 30, 0, 30, 10)];
    const m = spacingOffsets(items, 'h');
    expect(dx(m, 'a')).toBe(0);
    expect(dx(m, 'c')).toBe(0);
    expect(dx(m, 'b')).toBe(10); // gap −15 each: b starts at 30 − 15 = 15
  });

  test('fewer than three items has no interior gap to equalise', () => {
    expect(spacingOffsets([item('a', 0, 0, 10, 10), item('b', 50, 0, 10, 10)], 'v').size).toBe(0);
  });
});
