/**
 * Shape tool — turn a single drag into an ideal line / ellipse / rectangle /
 * regular polygon (v0.172.0).
 *
 * The sibling of `quick-shape.ts`, from the other direction: QuickShape guesses
 * what you *drew*, this one builds what you *asked for*. Both produce the same
 * `QuickShape` value, so everything downstream — the handle editing, the
 * brush-textured re-stroke through `samplePath` — is shared.
 *
 * Why this exists alongside QuickShape: recognition can only return shapes it
 * can see in the stroke. A regular hexagon is not drawable freehand, an
 * unclosed drag recognises as nothing at all, and a rotated rectangle degrades
 * to a 4-point polygon. Picking the shape up front sidesteps all three.
 *
 * Pure geometry on document-space points — no GL, no store, no DOM.
 */

import type { Pt, QuickShape } from './quick-shape';
import { ANGLE_STEP, snap45 } from './quick-shape';

/** `pencil` (v0.244.0) is freehand: no drag geometry here — the canvas
 *  collects the pointer's path and fits it (`engine/vector/pencil.ts`). */
export type ShapeKind = 'line' | 'ellipse' | 'rect' | 'polygon' | 'star' | 'pencil' | 'blob' | 'connector' | 'arc' | 'spiral' | 'grid';

export const SHAPE_KINDS: readonly ShapeKind[] = ['line', 'ellipse', 'rect', 'polygon', 'star', 'pencil', 'blob', 'connector', 'arc', 'spiral', 'grid'];
/** Freehand kinds: the canvas collects the pointer's path and fits it — the
 *  Pencil (v0.244.0) and the Blob Brush (v0.252.15, engine/vector/blob-brush.ts). */
export const isFreehandKind = (k: ShapeKind): boolean => k === 'pencil' || k === 'blob';
/** Arc, Spiral and Rectangular Grid (v0.259.1): vector-only, built by
 *  `engine/vector/shape-extra.ts`, not by `dragShape`. */
export const isExtraShapeKind = (k: ShapeKind): boolean => k === 'arc' || k === 'spiral' || k === 'grid';
/** The kinds `dragShape` makes from a drag (all but the freehand and extra ones). */
export const DRAG_SHAPE_KINDS: readonly ShapeKind[] = SHAPE_KINDS.filter((k) => !isFreehandKind(k) && !isExtraShapeKind(k));

/** Pencil smoothing: how far (screen px) the fitted path may stray from the
 *  drawn one. Higher is smoother, with fewer points. */
export const MIN_PENCIL_SMOOTH = 0.5;
export const MAX_PENCIL_SMOOTH = 20;
export const DEFAULT_PENCIL_SMOOTH = 2.5;
export function clampPencilSmooth(n: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return DEFAULT_PENCIL_SMOOTH;
  return Math.max(MIN_PENCIL_SMOOTH, Math.min(MAX_PENCIL_SMOOTH, v));
}

export const MIN_SIDES = 3;
export const MAX_SIDES = 12;

/** Star inner radius as a fraction of the outer one (v0.242.0). */
export const MIN_INNER = 0.1;
export const MAX_INNER = 0.95;
export const DEFAULT_INNER = 0.5;

/** Below this the drag is a tap, not a shape — a stray click leaves nothing. */
const MIN_DRAG = 2; // doc px

export interface ShapeDragOpts {
  /** Shift — 45° line, perfect circle, square, polygon rotation in 15° steps. */
  constrain: boolean;
  /** Alt — the press point is the centre rather than a bounding-box corner.
   *  Ignored for polygons, which are always drawn centre-out. */
  fromCenter: boolean;
  /** Vertex count for `polygon`, point count for `star`. Ignored by the rest. */
  sides: number;
  /** `star` only: inner radius / outer radius. Absent ⇒ 0.5. */
  inner?: number;
}

/** A usable star inner ratio from any input — junk falls back to 0.5. */
export function clampInner(n: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return DEFAULT_INNER;
  return Math.max(MIN_INNER, Math.min(MAX_INNER, v));
}

/** A usable vertex count from any input — junk falls back to a triangle. */
export function clampSides(n: number): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return MIN_SIDES;
  return Math.max(MIN_SIDES, Math.min(MAX_SIDES, v));
}

/**
 * Build the shape for a drag from `a` (press) to `b` (cursor).
 *
 * Returns null when the drag is too short to mean anything, so a tap with the
 * tool active is a no-op instead of a one-pixel mark.
 */
export function dragShape(kind: ShapeKind, a: Pt, b: Pt, opts: ShapeDragOpts): QuickShape | null {
  if (isFreehandKind(kind) || isExtraShapeKind(kind)) return null; // freehand: fitted by the canvas; extras: shape-extra.ts
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < MIN_DRAG) return null;

  // A connector (v0.254.0) attaches only on a vector layer; on a paint layer
  // it draws as a line.
  if (kind === 'line' || kind === 'connector') {
    // From-centre grows the line both ways about the press point, so the press
    // is the midpoint — the way you place a construction line through a mark.
    const from = opts.fromCenter ? { x: a.x - dx, y: a.y - dy } : a;
    return { kind: 'line', a: from, b: opts.constrain ? snap45(from, b) : b };
  }

  if (kind === 'polygon' || kind === 'star') {
    // Always centre-out: the radius is the drag length and the drag angle spins
    // the polygon, so the first vertex sits under the cursor. That is the only
    // way to place a *rotated* regular polygon in one gesture (Photoshop's
    // polygon tool works the same way), which is why Alt has nothing to add.
    const r = Math.hypot(dx, dy);
    let rot = Math.atan2(dy, dx);
    if (opts.constrain) rot = Math.round(rot / ANGLE_STEP) * ANGLE_STEP;
    const n = clampSides(opts.sides);
    const pts: Pt[] = [];
    if (kind === 'star') {
      // A star is a polygon of 2n vertices alternating the outer and inner
      // radius, so all the polygon editing and the brush re-stroke apply as is.
      const ri = r * clampInner(opts.inner ?? DEFAULT_INNER);
      for (let i = 0; i < 2 * n; i++) {
        const t = rot + (i * Math.PI) / n;
        const rr = i % 2 === 0 ? r : ri;
        pts.push({ x: a.x + rr * Math.cos(t), y: a.y + rr * Math.sin(t) });
      }
      return { kind: 'polygon', pts };
    }
    for (let i = 0; i < n; i++) {
      const t = rot + (i * 2 * Math.PI) / n;
      pts.push({ x: a.x + r * Math.cos(t), y: a.y + r * Math.sin(t) });
    }
    return { kind: 'polygon', pts };
  }

  // Rect / ellipse: the drag is a bounding box (corner to corner), or a centre
  // plus half-extents under Alt.
  let hw: number;
  let hh: number;
  let cx: number;
  let cy: number;
  if (opts.constrain) {
    // Square/circle: size from the longer axis, grown in the drag's direction
    // so the shape still follows the pointer's quadrant.
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    hw = opts.fromCenter ? s : s / 2;
    hh = hw;
    cx = opts.fromCenter ? a.x : a.x + sx * hw;
    cy = opts.fromCenter ? a.y : a.y + sy * hh;
  } else if (opts.fromCenter) {
    hw = Math.abs(dx);
    hh = Math.abs(dy);
    cx = a.x;
    cy = a.y;
  } else {
    hw = Math.abs(dx) / 2;
    hh = Math.abs(dy) / 2;
    cx = a.x + dx / 2;
    cy = a.y + dy / 2;
  }
  hw = Math.max(1, hw);
  hh = Math.max(1, hh);
  // rot 0: the drag places an axis-aligned shape, and the rotate handle turns
  // it after release. Baking rotation into the drag would cost the box gesture.
  if (kind === 'ellipse') return { kind: 'ellipse', cx, cy, rx: hw, ry: hh, rot: 0 };
  return { kind: 'rect', cx, cy, hw, hh, rot: 0 };
}
