import type { Affine } from '../stroke/bezier-path';
import type { Box } from './selection-transform';

/**
 * shape-fields — the Properties panel's typed X / Y / W / H / angle for the
 * selected vector shapes (v0.260.0), as Illustrator's Transform panel.
 *
 * Shapes keep no rotation of their own, so the fields read the selection's
 * box: X / Y are its reference point, W / H its size. The angle is a turn to
 * apply (positive = clockwise on screen, as the Move tool's angle field),
 * about the reference point; it reads 0 again afterwards.
 */

export interface ShapeFields {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RefPt {
  fx: number;
  fy: number;
}

export type ShapeFieldKey = keyof ShapeFields | 'angle';

/** The reference point of `b`. */
export function refPointOf(b: Box, ref: RefPt): { x: number; y: number } {
  return { x: b.x + ref.fx * b.width, y: b.y + ref.fy * b.height };
}

export function readShapeFields(b: Box, ref: RefPt): ShapeFields {
  const p = refPointOf(b, ref);
  return { x: p.x, y: p.y, w: b.width, h: b.height };
}

/** Smallest size a typed W / H can make, in px. */
export const SHAPE_FIELD_MIN = 0.01;

/**
 * The map that makes field `key` read `value`, or null when nothing would
 * change (or the value cannot apply: a W on a zero-width line). `uniform`
 * makes a W or H edit scale the other side by the same factor.
 */
export function shapeFieldMap(b: Box, ref: RefPt, key: ShapeFieldKey, value: number, uniform: boolean): Affine | null {
  if (!Number.isFinite(value)) return null;
  const p = refPointOf(b, ref);
  if (key === 'x' || key === 'y') {
    const dx = key === 'x' ? value - p.x : 0;
    const dy = key === 'y' ? value - p.y : 0;
    if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return null;
    return { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy };
  }
  if (key === 'w' || key === 'h') {
    const size = key === 'w' ? b.width : b.height;
    if (!(size > 1e-9)) return null;
    const s = Math.max(SHAPE_FIELD_MIN, value) / size;
    if (Math.abs(s - 1) < 1e-9) return null;
    const sx = key === 'w' || uniform ? s : 1;
    const sy = key === 'h' || uniform ? s : 1;
    // x' = p + s·(x − p)
    return { a: sx, b: 0, c: 0, d: sy, e: p.x - sx * p.x, f: p.y - sy * p.y };
  }
  const rad = (value * Math.PI) / 180;
  if (Math.abs(rad) < 1e-9) return null;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { a: cos, b: sin, c: -sin, d: cos, e: p.x - cos * p.x + sin * p.y, f: p.y - sin * p.x - cos * p.y };
}
