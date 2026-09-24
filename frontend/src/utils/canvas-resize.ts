/**
 * canvas-resize — geometry for dragging the canvas edges to expand or contract
 * the artboard (v0.173.0, artist feedback round 10). Pure math, no GL and no
 * store: the canvas component drags a rect around, the engine's `resizeCanvas`
 * does the work.
 *
 * The rect lives in the ORIGINAL document's coordinate space, so growing past
 * the old top-left gives a negative x/y — `resizeCanvas` then takes the old
 * content's offset as `(-x, -y)`.
 */

import { hexToRgb01 } from '../engine/color/color';

/**
 * What fills the area a grown canvas exposes — Photoshop's "Canvas extension
 * color". `transparent` is the default and the historical behaviour.
 */
export type CanvasExtendColor = 'transparent' | 'background' | 'foreground' | 'white' | 'black';

/** Human labels for the picker, in the order they are offered. One-word each:
 *  the picker also lives in the 86px tool rail, where "Background colour"
 *  truncates to nonsense. */
export const CANVAS_EXTEND_CHOICES: { id: CanvasExtendColor; label: string }[] = [
  { id: 'transparent', label: 'Transparent' },
  { id: 'background', label: 'Background' },
  { id: 'foreground', label: 'Foreground' },
  { id: 'white', label: 'White' },
  { id: 'black', label: 'Black' },
];

/**
 * Resolve a choice to an RGBA fill (0..1, opaque), or null for "leave it
 * transparent". The two live colours are passed in rather than read from the
 * colour store so this stays pure — and so the engine never imports UI state.
 */
export function resolveExtendColor(
  choice: CanvasExtendColor,
  foregroundHex: string,
  backgroundHex: string,
): [number, number, number, number] | null {
  switch (choice) {
    case 'transparent':
      return null;
    case 'white':
      return [1, 1, 1, 1];
    case 'black':
      return [0, 0, 0, 1];
    case 'foreground':
      return [...hexToRgb01(foregroundHex), 1];
    case 'background':
      return [...hexToRgb01(backgroundHex), 1];
  }
}

/** Smallest canvas an edge drag can leave behind. */
export const CANVAS_MIN_SIZE = 1;

/** Which edge or corner a drag grabbed (compass points). */
export type CanvasHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface CanvasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MOVES_WEST = new Set<CanvasHandle>(['nw', 'w', 'sw']);
const MOVES_EAST = new Set<CanvasHandle>(['ne', 'e', 'se']);
const MOVES_NORTH = new Set<CanvasHandle>(['nw', 'n', 'ne']);
const MOVES_SOUTH = new Set<CanvasHandle>(['sw', 's', 'se']);

/**
 * Move one edge/corner of `base` by (dx, dy) document px. The opposite edge
 * stays put, and an edge dragged past it stops at {@link CANVAS_MIN_SIZE}
 * rather than inverting the rect.
 */
export function dragCanvasRect(base: CanvasRect, handle: CanvasHandle, dx: number, dy: number): CanvasRect {
  const rdx = Math.round(dx);
  const rdy = Math.round(dy);
  let { x, y, width, height } = base;

  if (MOVES_WEST.has(handle)) {
    const nx = Math.min(x + rdx, x + width - CANVAS_MIN_SIZE);
    width += x - nx;
    x = nx;
  } else if (MOVES_EAST.has(handle)) {
    width = Math.max(CANVAS_MIN_SIZE, width + rdx);
  }

  if (MOVES_NORTH.has(handle)) {
    const ny = Math.min(y + rdy, y + height - CANVAS_MIN_SIZE);
    height += y - ny;
    y = ny;
  } else if (MOVES_SOUTH.has(handle)) {
    height = Math.max(CANVAS_MIN_SIZE, height + rdy);
  }

  return { x, y, width, height };
}

/** The eight grab points — four corners, four edge midpoints. */
export function canvasHandlePoints(r: CanvasRect): { id: CanvasHandle; x: number; y: number }[] {
  const midX = r.x + r.width / 2;
  const midY = r.y + r.height / 2;
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  return [
    { id: 'nw', x: r.x, y: r.y },
    { id: 'n', x: midX, y: r.y },
    { id: 'ne', x: right, y: r.y },
    { id: 'e', x: right, y: midY },
    { id: 'se', x: right, y: bottom },
    { id: 's', x: midX, y: bottom },
    { id: 'sw', x: r.x, y: bottom },
    { id: 'w', x: r.x, y: midY },
  ];
}

/**
 * The pending rect a Trim-to-artwork preview starts from (round 20): the
 * artwork's bounds, or null when there is nothing to trim (an empty document,
 * or artwork that already fills the canvas). Trim used to apply at once; now
 * it opens the edge-drag session on this rect so it can be checked, nudged,
 * applied or cancelled.
 */
export function trimRect(
  bounds: CanvasRect | null,
  width: number,
  height: number,
): CanvasRect | null {
  if (!bounds || bounds.width < 1 || bounds.height < 1) return null;
  if (bounds.x === 0 && bounds.y === 0 && bounds.width === width && bounds.height === height) return null;
  return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
}
