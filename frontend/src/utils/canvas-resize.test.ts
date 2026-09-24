import { describe, expect, test } from 'bun:test';
import {
  CANVAS_MIN_SIZE,
  canvasHandlePoints,
  dragCanvasRect,
  resolveExtendColor,
  trimRect,
  type CanvasRect,
} from './canvas-resize';

/**
 * Canvas-resize geometry (v0.173.0) — dragging the canvas edges to expand or
 * contract the artboard. The rect is in the ORIGINAL document's coordinates, so
 * a negative x/y means the canvas grew past the old top-left; that sign is what
 * `resizeCanvas`'s offset is derived from, and getting it backwards silently
 * throws the artwork off the canvas.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const base: CanvasRect = { x: 0, y: 0, width: 100, height: 80 };

describe('dragCanvasRect', () => {
  test('the east edge only changes the width', () => {
    expect(dragCanvasRect(base, 'e', 20, 999)).toEqual({ x: 0, y: 0, width: 120, height: 80 });
  });

  test('the south edge only changes the height', () => {
    expect(dragCanvasRect(base, 's', 999, -30)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });

  test('the west edge moves the origin and keeps the opposite edge still', () => {
    const r = dragCanvasRect(base, 'w', -25, 0);
    expect(r).toEqual({ x: -25, y: 0, width: 125, height: 80 });
    expect(r.x + r.width).toBe(base.x + base.width); // east edge unmoved
  });

  test('the north edge moves the origin up and keeps the bottom still', () => {
    const r = dragCanvasRect(base, 'n', 0, 10);
    expect(r).toEqual({ x: 0, y: 10, width: 100, height: 70 });
    expect(r.y + r.height).toBe(base.y + base.height);
  });

  test('a corner moves both axes', () => {
    expect(dragCanvasRect(base, 'nw', -10, -20)).toEqual({ x: -10, y: -20, width: 110, height: 100 });
    expect(dragCanvasRect(base, 'se', 5, 5)).toEqual({ x: 0, y: 0, width: 105, height: 85 });
  });

  test('an edge cannot be dragged past its opposite — it stops at the minimum', () => {
    const r = dragCanvasRect(base, 'w', 500, 0);
    expect(r.width).toBe(CANVAS_MIN_SIZE);
    expect(r.x).toBe(base.width - CANVAS_MIN_SIZE); // still anchored to the east edge
    expect(dragCanvasRect(base, 'n', 0, 500).height).toBe(CANVAS_MIN_SIZE);
    expect(dragCanvasRect(base, 'se', -500, -500)).toEqual({
      x: 0, y: 0, width: CANVAS_MIN_SIZE, height: CANVAS_MIN_SIZE,
    });
  });

  test('drags are rounded to whole pixels — a canvas has no half column', () => {
    expect(dragCanvasRect(base, 'e', 10.4, 0).width).toBe(110);
    expect(dragCanvasRect(base, 'w', -10.6, 0)).toEqual({ x: -11, y: 0, width: 111, height: 80 });
  });
});

describe('canvasHandlePoints', () => {
  test('eight handles: four corners and four edge midpoints', () => {
    const pts = canvasHandlePoints({ x: 0, y: 0, width: 100, height: 80 });
    expect(pts).toHaveLength(8);
    const byId = Object.fromEntries(pts.map((p) => [p.id, p]));
    expect(byId.nw).toEqual({ id: 'nw', x: 0, y: 0 });
    expect(byId.se).toEqual({ id: 'se', x: 100, y: 80 });
    expect(byId.n).toEqual({ id: 'n', x: 50, y: 0 });
    expect(byId.w).toEqual({ id: 'w', x: 0, y: 40 });
  });

  test('handles follow a rect that has grown past the old origin', () => {
    const byId = Object.fromEntries(
      canvasHandlePoints({ x: -20, y: -10, width: 140, height: 100 }).map((p) => [p.id, p]),
    );
    expect(byId.nw).toEqual({ id: 'nw', x: -20, y: -10 });
    expect(byId.se).toEqual({ id: 'se', x: 120, y: 90 });
  });
});

/**
 * Canvas extension colour (v0.173.2) — what fills the area a grown canvas
 * exposes. Photoshop's Canvas Size calls this "Canvas extension color"; ours
 * defaults to Transparent, which is what the canvas did before the option
 * existed.
 */
describe('resolveExtendColor', () => {
  const FG = '#ff8800';
  const BG = '#0044cc';

  test('transparent is null — the caller skips the fill entirely', () => {
    expect(resolveExtendColor('transparent', FG, BG)).toBeNull();
  });

  test('foreground and background read the live colours', () => {
    expect(resolveExtendColor('foreground', FG, BG)).toEqual([1, 0x88 / 255, 0, 1]);
    expect(resolveExtendColor('background', FG, BG)).toEqual([0, 0x44 / 255, 0xcc / 255, 1]);
  });

  test('white and black ignore the current colours', () => {
    expect(resolveExtendColor('white', FG, BG)).toEqual([1, 1, 1, 1]);
    expect(resolveExtendColor('black', FG, BG)).toEqual([0, 0, 0, 1]);
  });

  test('every choice that fills is fully opaque', () => {
    for (const c of ['background', 'foreground', 'white', 'black'] as const) {
      expect(resolveExtendColor(c, FG, BG)![3]).toBe(1);
    }
  });
});

describe('trimRect (Trim to artwork preview, round 20)', () => {
  test('artwork bounds become the pending rect', () => {
    expect(trimRect({ x: 10, y: 5, width: 50, height: 40 }, 100, 80)).toEqual({ x: 10, y: 5, width: 50, height: 40 });
  });
  test('null when the artwork already fills the canvas', () => {
    expect(trimRect({ x: 0, y: 0, width: 100, height: 80 }, 100, 80)).toBeNull();
  });
  test('null for an empty document', () => {
    expect(trimRect(null, 100, 80)).toBeNull();
    expect(trimRect({ x: 3, y: 3, width: 0, height: 10 }, 100, 80)).toBeNull();
  });
});
