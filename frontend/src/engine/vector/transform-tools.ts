import type { Affine, Pt } from '../stroke/bezier-path';

/**
 * transform-tools — the Rotate, Scale and Reflect tools of the vector toolbox
 * (Phase 1b, v0.259.1), as in Illustrator: the selection turns, grows or
 * mirrors about a reference point (its centre until you click elsewhere), by
 * how far the drag goes around, out from or across that point. Pure maths:
 * the affine map a drag means, in canvas order
 * (x' = a·x + c·y + e, y' = b·x + d·y + f), for `affinePathSpec`.
 */

/** Shift's steps: 15° for Rotate (as the rotate knob), 45° for Reflect. */
const ROT_STEP = Math.PI / 12;
const AXIS_STEP = Math.PI / 4;
/** Below this distance from the origin a drag has no direction or size. */
const MIN_ARM = 1;

/** Linear part [a c; b d] about `o`: x' = o + M·(x − o). */
function about(o: Pt, a: number, b: number, c: number, d: number): Affine {
  return { a, b, c, d, e: o.x - a * o.x - c * o.y, f: o.y - b * o.x - d * o.y };
}

const IDENTITY = (): Affine => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });

/** Rotate: the turn from the press to the cursor, around `o`. */
export function rotateToolMap(o: Pt, start: Pt, p: Pt, snap = false): { map: Affine; angle: number } {
  if (Math.hypot(start.x - o.x, start.y - o.y) < MIN_ARM || Math.hypot(p.x - o.x, p.y - o.y) < MIN_ARM) {
    return { map: IDENTITY(), angle: 0 };
  }
  let angle = Math.atan2(p.y - o.y, p.x - o.x) - Math.atan2(start.y - o.y, start.x - o.x);
  // The shortest way round, so a snap rounds the visible turn.
  angle = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (snap) angle = Math.round(angle / ROT_STEP) * ROT_STEP;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { map: about(o, cos, sin, -sin, cos), angle };
}

/**
 * Scale: how much further from `o` the cursor is than the press was. Even in
 * both directions with Shift (`uniform`); otherwise each axis by its own
 * ratio, unless the press was too close to that axis to measure it (then it
 * follows the other one).
 */
export function scaleToolMap(o: Pt, start: Pt, p: Pt, uniform = false): { map: Affine; sx: number; sy: number } {
  const d0 = Math.hypot(start.x - o.x, start.y - o.y);
  if (d0 < MIN_ARM) return { map: IDENTITY(), sx: 1, sy: 1 };
  const even = Math.hypot(p.x - o.x, p.y - o.y) / d0;
  let sx = even;
  let sy = even;
  if (!uniform) {
    const ax = start.x - o.x;
    const ay = start.y - o.y;
    const okX = Math.abs(ax) >= MIN_ARM * 4;
    const okY = Math.abs(ay) >= MIN_ARM * 4;
    if (okX) sx = (p.x - o.x) / ax;
    if (okY) sy = (p.y - o.y) / ay;
    if (okX && !okY) sy = Math.abs(sx);
    if (okY && !okX) sx = Math.abs(sy);
  }
  return { map: about(o, sx, 0, 0, sy), sx, sy };
}

/** Reflect: mirror across the line through `o` towards the cursor. */
export function reflectToolMap(o: Pt, p: Pt, snap = false): { map: Affine; axis: number } {
  let axis = Math.hypot(p.x - o.x, p.y - o.y) < MIN_ARM ? Math.PI / 2 : Math.atan2(p.y - o.y, p.x - o.x);
  if (snap) axis = Math.round(axis / AXIS_STEP) * AXIS_STEP;
  const c2 = Math.cos(2 * axis);
  const s2 = Math.sin(2 * axis);
  return { map: about(o, c2, s2, s2, -c2), axis };
}
