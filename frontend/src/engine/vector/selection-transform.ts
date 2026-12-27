import { geometryOf } from './live-corners';
import { flattenSubpath, type Affine, type PathSpec, type Pt } from '../stroke/bezier-path';

/**
 * selection-transform — the Select Shape tool's handles: scale the selected
 * objects from a corner or an edge, or rotate them about their centre
 * (docs/pro-vector-roadmap.md). Pure maths: a box, the handle under the
 * pointer, and the affine map a drag means. The canvas applies the map to each
 * object with `affinePathSpec` (exact for Béziers; the stroke width follows
 * the area scale), previews it live and commits one undo step.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot';

/** The geometry's box (no stroke padding: the handles sit on the shape). */
export function geometryBox(specs: readonly PathSpec[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of specs) {
    for (const sub of geometryOf(s)) {
      for (const p of flattenSubpath(sub, 2)) {
        if (p.x < x0) x0 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.x > x1) x1 = p.x;
        if (p.y > y1) y1 = p.y;
      }
    }
  }
  return x1 >= x0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** Where each handle sits. The rotate knob is `knob` document px above the
 *  top edge's middle (the caller passes a screen distance ÷ zoom). */
export function handlePoints(b: Box, knob: number): Record<HandleId, Pt> {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const r = b.x + b.width;
  const bot = b.y + b.height;
  return {
    nw: { x: b.x, y: b.y },
    n: { x: cx, y: b.y },
    ne: { x: r, y: b.y },
    e: { x: r, y: cy },
    se: { x: r, y: bot },
    s: { x: cx, y: bot },
    sw: { x: b.x, y: bot },
    w: { x: b.x, y: cy },
    rot: { x: cx, y: b.y - knob },
  };
}

/** The handle within `tol` of `p` (the knob first, then corners, then edges). */
export function handleAt(b: Box, p: Pt, tol: number, knob: number): HandleId | null {
  const pts = handlePoints(b, knob);
  const order: HandleId[] = ['rot', 'nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
  for (const id of order) if (Math.hypot(p.x - pts[id].x, p.y - pts[id].y) <= tol) return id;
  return null;
}

/** The handle opposite another (the point a scale keeps still). */
const OPPOSITE: Record<Exclude<HandleId, 'rot'>, Exclude<HandleId, 'rot'>> = {
  nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e',
};

/** Smallest a dragged side may get, in document px — never 0, which would
 *  collapse the shapes beyond recovery. */
const MIN_SIDE = 1;

/**
 * The map a scale drag means: the dragged handle follows `p`, the opposite
 * one stays (or the centre, `fromCenter`). Corners scale both ways, edges one
 * way. `keepAspect` (corners) uses the larger of the two factors for both.
 * Dragging past the fixed point mirrors, as in Illustrator.
 */
export function scaleMap(b: Box, handle: Exclude<HandleId, 'rot'>, p: Pt, opts: { fromCenter?: boolean; keepAspect?: boolean } = {}): Affine {
  const pts = handlePoints(b, 0);
  const h = pts[handle];
  const fixed = opts.fromCenter ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : pts[OPPOSITE[handle]];
  const usesX = handle !== 'n' && handle !== 's';
  const usesY = handle !== 'e' && handle !== 'w';
  const factor = (to: number, from: number, origin: number, size: number) => {
    const span = from - origin;
    if (Math.abs(span) < 1e-9) return 1;
    let f = (to - origin) / span;
    // Keep at least MIN_SIDE px, on whichever side of the fixed point.
    const min = MIN_SIDE / Math.max(size, MIN_SIDE);
    if (Math.abs(f) < min) f = f < 0 ? -min : min;
    return f;
  };
  let sx = usesX ? factor(p.x, h.x, fixed.x, b.width) : 1;
  let sy = usesY ? factor(p.y, h.y, fixed.y, b.height) : 1;
  if (opts.keepAspect && usesX && usesY) {
    const m = Math.max(Math.abs(sx), Math.abs(sy));
    sx = Math.sign(sx) * m;
    sy = Math.sign(sy) * m;
  }
  // x' = fixed + s·(x − fixed)
  return { a: sx, b: 0, c: 0, d: sy, e: fixed.x - sx * fixed.x, f: fixed.y - sy * fixed.y };
}

/**
 * The map a rotate drag means: about the box centre, by the angle the pointer
 * swept from `start` to `p` (`snap` rounds it to 15°).
 */
/**
 * Free Transform's side handle (v0.259.1): a drag across the side scales
 * that axis, a drag along it shears, both at once, about the opposite side
 * (Alt: the centre). Shift keeps only the larger of the two.
 *
 * East handle, fixed x0, span = hx − x0: sx = (p.x − x0)/span and
 * k = (p.y − hy)/span, so x' = x0 + sx·(x − x0) and y' = y + k·(x − x0).
 */
export function sideShearMap(b: Box, handle: 'n' | 'e' | 's' | 'w', p: Pt, opts: { fromCenter?: boolean; constrain?: boolean } = {}): Affine {
  const pts = handlePoints(b, 0);
  const h = pts[handle];
  const fixed = opts.fromCenter ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : pts[OPPOSITE[handle]];
  const horizontal = handle === 'e' || handle === 'w';
  const span = horizontal ? h.x - fixed.x : h.y - fixed.y;
  if (Math.abs(span) < 1e-9) return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const size = horizontal ? b.width : b.height;
  let s = ((horizontal ? p.x - fixed.x : p.y - fixed.y) / span);
  const min = MIN_SIDE / Math.max(size, MIN_SIDE);
  if (Math.abs(s) < min) s = s < 0 ? -min : min;
  let k = (horizontal ? p.y - h.y : p.x - h.x) / span;
  if (opts.constrain) {
    if (Math.abs(k) > Math.abs(s - 1)) s = 1;
    else k = 0;
  }
  if (horizontal) return { a: s, b: k, c: 0, d: 1, e: fixed.x - s * fixed.x, f: -k * fixed.x };
  return { a: 1, b: 0, c: k, d: s, e: -k * fixed.y, f: fixed.y - s * fixed.y };
}

export function rotateMap(b: Box, start: Pt, p: Pt, snap = false): { map: Affine; angle: number } {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  let angle = Math.atan2(p.y - cy, p.x - cx) - Math.atan2(start.y - cy, start.x - cx);
  if (snap) angle = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
  return { map: rotateAbout(b, angle), angle };
}

/** Rotation by `angle` (radians) about the box's centre (v0.241.10: a
 *  smart-guide snap picks the angle itself). */
export function rotateAbout(b: Box, angle: number): Affine {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // x' = c + R·(x − c)
  return { a: cos, b: sin, c: -sin, d: cos, e: cx - cos * cx + sin * cy, f: cy - sin * cx - cos * cy };
}

/** Apply an affine map to a point (canvas order). */
export function applyMap(m: Affine, p: Pt): Pt {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}
