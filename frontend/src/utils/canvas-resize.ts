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
