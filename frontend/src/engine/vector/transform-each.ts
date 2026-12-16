import { affinePathSpec, pathSpecsBounds, type Affine, type PathSpec } from '../stroke/bezier-path';

/**
 * transform-each — Illustrator's Object ▸ Transform ▸ Transform Each
 * (vector parity Phase 9, v0.252.0).
 *
 * Every selected object (a shape, or a whole group) is scaled, moved,
 * rotated and reflected about its *own* reference point — the point of its
 * own bounding box the 3×3 grid names — instead of about the selection's
 * box. With Random, each object gets its own amount between none and the
 * value given: scale between 100 % and the percentage, move between 0 and
 * the distance, rotate between 0° and the angle.
 */

export interface TransformEachOptions {
  /** Percent (100 = unchanged). */
  scaleX: number;
  scaleY: number;
  /** Document px. */
  moveX: number;
  moveY: number;
  /** Degrees, clockwise on screen (y down). */
  angle: number;
  reflectX: boolean;
  reflectY: boolean;
  /** Reference point within each object's box: 0 = left / top, 1 = right / bottom. */
  fx: number;
  fy: number;
  random: boolean;
}

export const TRANSFORM_EACH_DEFAULTS: TransformEachOptions = {
  scaleX: 100,
  scaleY: 100,
  moveX: 0,
  moveY: 0,
  angle: 0,
  reflectX: false,
  reflectY: false,
  fx: 0.5,
  fy: 0.5,
  random: false,
};

/** a·b: apply b, then a. */
const mul = (a: Affine, b: Affine): Affine => ({
  a: a.a * b.a + a.c * b.b,
  b: a.b * b.a + a.d * b.b,
  c: a.a * b.c + a.c * b.d,
  d: a.b * b.c + a.d * b.d,
  e: a.a * b.e + a.c * b.f + a.e,
  f: a.b * b.e + a.d * b.f + a.f,
});

/**
 * The map for one object whose reference point is (px, py): scale and
 * reflect, then rotate, about that point, then move. `t` in [0, 1] is the
 * Random amount (1 = the full values).
 */
export function eachMatrix(o: TransformEachOptions, px: number, py: number, t = 1): Affine {
  const sx = (1 + (o.scaleX / 100 - 1) * t) * (o.reflectX ? -1 : 1);
  const sy = (1 + (o.scaleY / 100 - 1) * t) * (o.reflectY ? -1 : 1);
  const th = (o.angle * t * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const toOrigin: Affine = { a: 1, b: 0, c: 0, d: 1, e: -px, f: -py };
  const scale: Affine = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
  const rot: Affine = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
  const back: Affine = { a: 1, b: 0, c: 0, d: 1, e: px + o.moveX * t, f: py + o.moveY * t };
  return mul(back, mul(rot, mul(scale, toOrigin)));
}

/**
 * Each unit (indices into `specs` that move together: a shape, or a group's
 * shapes) transformed about its own reference point. Returns new specs for
 * every index in the units, in a map; `rand` gives each unit's Random amount.
 * A unit with no geometry is left out.
 */
export function transformEach(
  specs: readonly PathSpec[],
  units: readonly (readonly number[])[],
  o: TransformEachOptions,
  rand: () => number = Math.random,
): Map<number, PathSpec> {
  const out = new Map<number, PathSpec>();
  for (const unit of units) {
    const members = unit.map((i) => specs[i]).filter((s): s is PathSpec => !!s);
    const b = pathSpecsBounds(members);
    if (!b) continue;
    const t = o.random ? rand() : 1;
    const m = eachMatrix(o, b.x + b.width * o.fx, b.y + b.height * o.fy, t);
    for (const i of unit) if (specs[i]) out.set(i, affinePathSpec(specs[i], m));
  }
  return out;
}

/** Whether the options change anything. */
export function isIdentity(o: TransformEachOptions): boolean {
  return o.scaleX === 100 && o.scaleY === 100 && !o.moveX && !o.moveY && !o.angle && !o.reflectX && !o.reflectY;
}
