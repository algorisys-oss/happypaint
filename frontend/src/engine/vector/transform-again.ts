import type { Affine } from '../stroke/bezier-path';
import type { Box } from './selection-transform';
import type { TransformEachOptions } from './transform-each';

/**
 * transform-again — Illustrator's Object ▸ Transform ▸ Transform Again
 * (Ctrl+D; v0.252.11). The last transform of the selection is remembered
 * and repeated on whatever is selected now: an Alt-drag copy moved 40 px
 * right, repeated, makes evenly spaced copies; a 15° turn, repeated, keeps
 * turning.
 *
 * A move repeats as the same distance. A scale or a turn repeats about the
 * same point of the *current* selection's box as it used on the old one: a
 * corner-handle scale pinned the opposite corner, so the repeat pins that
 * corner of the new box; a turn about the centre turns about the new centre.
 * That point is the map's fixed point, found from the map itself, so the
 * canvas needs to remember only the map and the box it was applied to.
 */

export type AgainStep =
  | { kind: 'map'; map: Affine; box: Box; copy: boolean }
  | { kind: 'each'; options: TransformEachOptions; seed: number; copy: boolean };

const EPS = 1e-9;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** True when the map changes nothing. */
export function isIdentityMap(m: Affine): boolean {
  return near(m.a, 1) && near(m.b, 0) && near(m.c, 0) && near(m.d, 1) && near(m.e, 0) && near(m.f, 0);
}

/**
 * Where `p` (on the old box) sits on the new box: the same fraction of its
 * width and height. A box with no width keeps the offset instead.
 */
function carry(p: number, o0: number, s0: number, o1: number, s1: number): number {
  return s0 > EPS ? o1 + ((p - o0) / s0) * s1 : o1 + (p - o0);
}

/**
 * The map that repeats `step.map` on a selection whose box is now `now`.
 * The linear part (scale, turn, reflect, shear) is the same; the fixed point
 * moves with the box. A move is just the same move.
 */
export function againMap(m: Affine, was: Box, now: Box): Affine {
  const { a, b, c, d } = m;
  // A pure move, or a move plus nothing linear.
  if (near(a, 1) && near(b, 0) && near(c, 0) && near(d, 1)) return { a, b, c, d, e: m.e, f: m.f };
  // Diagonal (every handle scale): each axis on its own. An axis the scale
  // leaves alone keeps its move; a scaled axis has a fixed coordinate.
  if (near(b, 0) && near(c, 0)) {
    const axis = (l: number, t: number, o0: number, s0: number, o1: number, s1: number) => {
      if (near(l, 1)) return t;
      const p = carry(t / (1 - l), o0, s0, o1, s1);
      return p * (1 - l);
    };
    return { a, b, c, d, e: axis(a, m.e, was.x, was.width, now.x, now.width), f: axis(d, m.f, was.y, was.height, now.y, now.height) };
  }
  // General: solve (I − L)·p = t for the fixed point.
  const i00 = 1 - a;
  const i01 = -c;
  const i10 = -b;
  const i11 = 1 - d;
  const det = i00 * i11 - i01 * i10;
  let px: number;
  let py: number;
  if (Math.abs(det) > 1e-9) {
    const fx = (i11 * m.e - i01 * m.f) / det;
    const fy = (-i10 * m.e + i00 * m.f) / det;
    px = carry(fx, was.x, was.width, now.x, now.width);
    py = carry(fy, was.y, was.height, now.y, now.height);
    return { a, b, c, d, e: px - (a * px + c * py), f: py - (b * px + d * py) };
  }
  // No single fixed point (a reflection with a slide): keep the centre's
  // own move, about the new centre.
  const cx0 = was.x + was.width / 2;
  const cy0 = was.y + was.height / 2;
  const tx = a * cx0 + c * cy0 + m.e - cx0;
  const ty = b * cx0 + d * cy0 + m.f - cy0;
  px = now.x + now.width / 2;
  py = now.y + now.height / 2;
  return { a, b, c, d, e: px - (a * px + c * py) + tx, f: py - (b * px + d * py) + ty };
}
