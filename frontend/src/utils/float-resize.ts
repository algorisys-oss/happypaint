/**
 * float-resize — the geometry behind dragging a floating panel's edge or
 * corner (artist feedback round 15). Pure, so the rules live in tests rather
 * than in pointer handlers:
 *
 * - dragging the west or north edge moves that edge and keeps the opposite
 *   one where it was (so x/y change along with w/h);
 * - a panel never shrinks below `min` (its contents stop working first) and
 *   never grows past the viewport, less `margin`;
 * - results are whole pixels, so a panel's text never lands on a half pixel.
 *
 * The Reference window had a bottom-right corner handle since it shipped;
 * this generalises that one handle to every floating panel and every edge.
 */

export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function resizeRect(start: Rect, edge: ResizeEdge, dx: number, dy: number, min: Size, view: Size, margin = 4): Rect {
  let { x, y, w, h } = start;
  if (edge.includes('e')) {
    w = clamp(start.w + dx, min.w, Math.max(min.w, view.w - margin - start.x));
  } else if (edge.includes('w')) {
    const right = start.x + start.w;
    x = clamp(start.x + dx, margin, right - min.w);
    w = right - x;
  }
  if (edge.includes('s')) {
    h = clamp(start.h + dy, min.h, Math.max(min.h, view.h - margin - start.y));
  } else if (edge.includes('n')) {
    const bottom = start.y + start.h;
    y = clamp(start.y + dy, margin, bottom - min.h);
    h = bottom - y;
  }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/** Validate a stored size: null for junk, raised to `min` when too small. */
export function clampFloatSize(size: Size | null | undefined, min: Size): Size | null {
  if (!size || typeof size.w !== 'number' || typeof size.h !== 'number') return null;
  if (!Number.isFinite(size.w) || !Number.isFinite(size.h)) return null;
  return { w: Math.round(Math.max(min.w, size.w)), h: Math.round(Math.max(min.h, size.h)) };
}
