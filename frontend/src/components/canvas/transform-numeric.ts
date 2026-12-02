import { applyDocTransform, boundsCorners, type RectLike } from './transform-overlay';
import { applyM, normT } from './transform-drag';
import type { Point, Size } from '../../utils/coords';
import type { DocTransform } from '../../engine/paint-engine';

/**
 * transform-numeric — the Transform panel's typed values (artist feedback
 * round 35: "manually enter exact X and Y positions, Width and Height in
 * pixels, rotation angle, and maintain aspect ratio").
 *
 * The fields describe the Move tool's live box, the same `DocTransform` the
 * handles edit, so typing and dragging drive one transform:
 *  - **W / H** — the content's own size in px (|scale| × bounds), before
 *    rotation, so the aspect link means what it says on a rotated box.
 *  - **Angle** — degrees, normalised to (−180, 180].
 *  - **X / Y** — the top-left of what the box covers on the canvas (its
 *    axis-aligned bounds). With no rotation that is simply the box corner.
 *
 * Editing W/H keeps X/Y where they were; editing the angle turns the box
 * about its centre, as the rotate handle does; editing X/Y only moves it.
 * Mirroring (a negative scale) is Flip's job and survives a resize.
 *
 * **Reference point** (Pro workspace phase 2, the 3×3 grid of Illustrator and
 * yappydraw): which point of those bounds X/Y measure — a corner, an edge
 * middle or the centre — and therefore which point stays put when W/H
 * change. The default is the top-left, which is everything above.
 *
 * Pure (no DOM/GL), like `transform-drag.ts` — see `transform-numeric.test.ts`.
 */

export interface TransformFields {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees. */
  angle: number;
}

/** A point of a box as fractions of its size: (0,0) top-left … (1,1) bottom-right. */
export interface RefPoint {
  fx: 0 | 0.5 | 1;
  fy: 0 | 0.5 | 1;
}
export const REF_TOP_LEFT: RefPoint = { fx: 0, fy: 0 };

/** The reference point of the transformed box's axis-aligned bounds. */
function aabbPoint(b: RectLike, t: DocTransform, doc: Size, ref: RefPoint): Point {
  const cs = boundsCorners(b).map((p) => applyDocTransform(p, t, doc));
  const xs = cs.map((p) => p.x);
  const ys = cs.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX + ref.fx * (Math.max(...xs) - minX), y: minY + ref.fy * (Math.max(...ys) - minY) };
}

/** Radians → degrees in (−180, 180]. */
function toDegrees(rad: number): number {
  let d = ((rad * 180) / Math.PI) % 360;
  if (d <= -180) d += 360;
  else if (d > 180) d -= 360;
  return d;
}

/** Read the panel's values off a live transform. */
export function readTransformFields(b: RectLike, t: DocTransform, doc: Size, ref: RefPoint = REF_TOP_LEFT): TransformFields {
  const n = normT(t);
  const at = aabbPoint(b, n, doc, ref);
  return { x: at.x, y: at.y, w: Math.abs(n.scale) * b.width, h: Math.abs(n.scaleY) * b.height, angle: toDegrees(n.rotation) };
}

/**
 * The transform that shows `patch` (any subset of the fields; non-finite
 * values are ignored). `lockAspect` makes a lone W or H edit scale the other
 * side by the same factor. Sizes are floored at 1 px.
 */
export function applyTransformFields(
  b: RectLike,
  t: DocTransform,
  doc: Size,
  patch: Partial<TransformFields>,
  lockAspect: boolean,
  ref: RefPoint = REF_TOP_LEFT,
): Required<DocTransform> {
  const t0 = normT(t);
  if (!(b.width > 0 && b.height > 0)) return t0;
  const given = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v);
  const sign = (v: number) => (v < 0 ? -1 : 1);

  let sx = t0.scale;
  let sy = t0.scaleY;
  const hasW = given(patch.w);
  const hasH = given(patch.h);
  if (hasW) sx = (sign(sx) * Math.max(1, patch.w!)) / b.width;
  if (hasH) sy = (sign(sy) * Math.max(1, patch.h!)) / b.height;
  if (lockAspect && hasW !== hasH) {
    if (hasW) sy = t0.scaleY * Math.abs(sx / t0.scale);
    else sx = t0.scale * Math.abs(sy / t0.scaleY);
  }
  const rotation = given(patch.angle) ? (patch.angle * Math.PI) / 180 : t0.rotation;

  // Scale and turn about the box centre, which stays put…
  const C = { x: doc.width / 2, y: doc.height / 2 };
  const cb = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const q = applyDocTransform(cb, t0, doc);
  const m = applyM(sx, sy, rotation, cb.x - C.x, cb.y - C.y);
  const out = { scale: sx, scaleY: sy, rotation, dx: q.x - C.x - m.x, dy: q.y - C.y - m.y };

  // …then a resize puts the reference point back where it was, and X/Y go
  // where typed.
  const now = aabbPoint(b, out, doc, ref);
  const before = aabbPoint(b, t0, doc, ref);
  const resized = hasW || hasH;
  const wantX = given(patch.x) ? patch.x : resized ? before.x : now.x;
  const wantY = given(patch.y) ? patch.y : resized ? before.y : now.y;
  out.dx += wantX - now.x;
  out.dy += wantY - now.y;
  return out;
}
