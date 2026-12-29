/**
 * perspective-grid — the vector Perspective Grid (vector Phase 3, part 8,
 * v0.270.0; Illustrator's Perspective Grid and Perspective Selection tools).
 *
 * The grid is the drawing's perspective guide (1, 2 or 3 vanishing points,
 * Guides panel) plus an origin: the point where the walls meet the floor.
 * It is held as a 3×4 camera matrix whose columns are the X, Y and Z axes
 * and the origin, in homogeneous screen (document) coordinates:
 *
 *   world (X, Y, Z) → cam · (X, Y, Z, 1) → document (x / w, y / w)
 *
 * An axis that runs to a vanishing point V is the column α·(Vx, Vy, 1); one
 * that stays parallel on the page (1P's across and up, 2P's up) is the
 * direction (dx, dy, 0). α = 1 / |V − O|, so one world unit is one document
 * pixel at the origin and shrinks toward V.
 *
 *   1P: X across, Y up, Z → the vanishing point
 *   2P: X → the right point, Z → the left point, Y up
 *   3P: as 2P, Y → the third point
 *
 * A plane is named by its normal: `y` the floor (X–Z), `z` the X–Y wall (the
 * right wall in 2P/3P, the front in 1P), `x` the Z–Y wall (left / side).
 *
 * A shape on a plane is a perspective envelope (envelope.ts) whose four
 * corners are the plane's map of the envelope frame's corners: a projective
 * map is fixed by four points, so the envelope draws the shape exactly as
 * the plane would. The envelope keeps a `plane` mark (additive file field,
 * approved for all of Phase 3) with the plane's own 3×3 map, so the shape
 * stays on its plane when the grid is moved later, and sliding it along the
 * plane (the Perspective tool) changes only where its flat outline sits on
 * the plane. Its points stay flat: point editing, export and every other
 * operation go through the envelope as before.
 */

import type { Affine, Pt } from '../stroke/bezier-path';
import type { EnvelopeEffect } from './envelope';

export type PlaneAxis = 'x' | 'y' | 'z';
export const PLANE_AXES: readonly PlaneAxis[] = ['x', 'z', 'y'];

/** The plane a shape sits on (stored on its envelope). */
export interface PlaneMark {
  axis: PlaneAxis;
  /** The plane through the grid origin: (u, v, 1) → document, column-major
   *  [u-col, v-col, origin-col], each column (x, y, w). */
  h: number[];
  /** The normal axis column (x, y, w): `offset` world units along it move
   *  the plane in depth. */
  n: number[];
  offset: number;
  /** The shape's flat points → (u, v) on the plane. */
  basis: Affine;
}

/** The grid: 3×4, column-major [X, Y, Z, O], each column (x, y, w). */
export type Camera = number[];

/** Smallest w a point may have (how close to the horizon a shape may go). */
export const MIN_W = 0.05;

/**
 * The grid camera from the vanishing points and the origin (document px),
 * or null when it cannot be built (no points, too many, or the origin on a
 * vanishing point).
 */
export function gridCamera(points: readonly Pt[], origin: Pt): Camera | null {
  const k = points.length;
  if (k < 1 || k > 3) return null;
  if (![origin.x, origin.y].every(Number.isFinite)) return null;
  const toward = (v: Pt, up = false): number[] | null => {
    const dx = v.x - origin.x;
    const dy = v.y - origin.y;
    const l = Math.hypot(dx, dy);
    if (!(l > 1) || !Number.isFinite(l)) return null;
    // The up axis runs up the page at the origin, whichever side the point is on.
    const a = (up && dy > 0 ? -1 : 1) / l;
    return [a * v.x, a * v.y, a];
  };
  const across = [1, 0, 0];
  const upDir = [0, -1, 0];
  const O = [origin.x, origin.y, 1];
  if (k === 1) {
    const z = toward(points[0]);
    return z ? [...across, ...upDir, ...z, ...O] : null;
  }
  const z = toward(points[0]);
  const x = toward(points[1]);
  const y = k === 3 ? toward(points[2], true) : upDir;
  return x && y && z ? [...x, ...y, ...z, ...O] : null;
}

const col = (cam: Camera, i: number): number[] => cam.slice(i * 3, i * 3 + 3);
/** The axes a plane spans and its normal: indices of cam's columns. */
const SPAN: Record<PlaneAxis, [number, number, number]> = { y: [0, 2, 1], z: [0, 1, 2], x: [2, 1, 0] };

/** A column's direction on the page at a point with w = 1 there. */
const tangent = (c: number[], o: number[]): Pt => ({ x: c[0] - o[0] * c[2], y: c[1] - o[1] * c[2] });

/**
 * The plane through the origin, oriented like the page: u runs the more
 * across of its two axes, rightward, and v turns from u the way y turns
 * from x (so a shape put on it is not mirrored).
 */
export function planeOf(cam: Camera, axis: PlaneAxis): { h: number[]; n: number[] } {
  const [i, j, k] = SPAN[axis];
  const O = col(cam, 3);
  let a = col(cam, i);
  let b = col(cam, j);
  let ta = tangent(a, O);
  let tb = tangent(b, O);
  const across = (t: Pt) => Math.abs(t.x) / (Math.hypot(t.x, t.y) || 1);
  if (across(tb) > across(ta)) {
    [a, b] = [b, a];
    [ta, tb] = [tb, ta];
  }
  if (ta.x < 0) {
    a = a.map((q) => -q);
    ta = { x: -ta.x, y: -ta.y };
  }
  if (ta.x * tb.y - ta.y * tb.x < 0) b = b.map((q) => -q);
  return { h: [...a, ...b, ...O], n: col(cam, k) };
}

/** The plane's 3×3 (column-major) at its offset. */
function planeMatrix(m: Pick<PlaneMark, 'h' | 'n' | 'offset'>): number[] {
  const h = m.h.slice();
  h[6] += m.offset * m.n[0];
  h[7] += m.offset * m.n[1];
  h[8] += m.offset * m.n[2];
  return h;
}

/** (u, v) on the plane → document, with its w (≤ 0: behind the horizon). */
export function planeToDoc(m: Pick<PlaneMark, 'h' | 'n' | 'offset'>, u: number, v: number): { p: Pt; w: number } {
  const H = planeMatrix(m);
  const x = H[0] * u + H[3] * v + H[6];
  const y = H[1] * u + H[4] * v + H[7];
  const w = H[2] * u + H[5] * v + H[8];
  return { p: { x: x / w, y: y / w }, w };
}

/** Document → (u, v) on the plane; null when the point is not on the
 *  plane's visible side (at or past its horizon). */
export function docToPlane(m: Pick<PlaneMark, 'h' | 'n' | 'offset'>, p: Pt): Pt | null {
  const H = planeMatrix(m);
  // Rows of the 3×3 (H is column-major).
  const a = H[0], b = H[3], c = H[6];
  const d = H[1], e = H[4], f = H[7];
  const g = H[2], h = H[5], k = H[8];
  const A = e * k - f * h;
  const B = c * h - b * k;
  const C = b * f - c * e;
  const D = f * g - d * k;
  const E = a * k - c * g;
  const F = c * d - a * f;
  const G = d * h - e * g;
  const Hh = b * g - a * h;
  const K = a * e - b * d;
  const det = a * A + b * D + c * G;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const X = A * p.x + B * p.y + C;
  const Y = D * p.x + E * p.y + F;
  const W = G * p.x + Hh * p.y + K;
  if (Math.abs(W) < 1e-12) return null;
  const u = X / W;
  const v = Y / W;
  if (!(planeToDoc(m, u, v).w > MIN_W) || !Number.isFinite(u) || !Number.isFinite(v)) return null;
  return { x: u, y: v };
}

const applyA = (m: Affine, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });

/** The frame's corners in the envelope's order (top left, top right,
 *  bottom left, bottom right). */
const frameCorners = (f: Affine): Pt[] => [applyA(f, { x: 0, y: 0 }), applyA(f, { x: 1, y: 0 }), applyA(f, { x: 0, y: 1 }), applyA(f, { x: 1, y: 1 })];

/** Where the mark puts the frame's four corners; null if one would be at or
 *  past the horizon, or the quad folds. */
export function planeCorners(mark: PlaneMark, frame: Affine): Pt[] | null {
  const out: Pt[] = [];
  for (const c of frameCorners(frame)) {
    const q = applyA(mark.basis, c);
    const r = planeToDoc(mark, q.x, q.y);
    if (!(r.w > MIN_W) || !Number.isFinite(r.p.x) || !Number.isFinite(r.p.y)) return null;
    out.push(r.p);
  }
  // Corners in envelope order: 0 1 / 2 3. The quad 0 1 3 2 must turn one way.
  const ring = [out[0], out[1], out[3], out[2]];
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    const c = ring[(i + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) return null;
    if (sign === 0) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return null;
  }
  return out;
}

/** A plane mark that can be used (finite numbers, a known axis). */
export function validPlane(m: unknown): m is PlaneMark {
  const p = m as PlaneMark | null;
  if (!p || typeof p !== 'object') return false;
  if (p.axis !== 'x' && p.axis !== 'y' && p.axis !== 'z') return false;
  if (!Array.isArray(p.h) || p.h.length !== 9 || !p.h.every(Number.isFinite)) return false;
  if (!Array.isArray(p.n) || p.n.length !== 3 || !p.n.every(Number.isFinite)) return false;
  if (!Number.isFinite(p.offset)) return false;
  const b = p.basis;
  return !!b && [b.a, b.b, b.c, b.d, b.e, b.f].every(Number.isFinite) && Math.abs(b.a * b.d - b.b * b.c) > 1e-12;
}

/** The envelope still sits on its plane: perspective, a valid mark, and its
 *  corners where the mark puts them (a Distort drag of a corner takes the
 *  shape off the grid, keeping how it looks). */
export function onPlane(e: EnvelopeEffect | null | undefined): PlaneMark | null {
  if (!e || e.mode !== 'perspective' || !validPlane(e.plane)) return null;
  const want = planeCorners(e.plane, e.frame);
  if (!want) return null;
  const tol = 0.5;
  for (let i = 0; i < 4; i++) if (Math.hypot(want[i].x - e.pts[i].x, want[i].y - e.pts[i].y) > tol) return null;
  return e.plane;
}

/** The envelope for `frame` on the plane `mark`; null if it would not fit
 *  in front of the horizon. */
export function planeEnvelope(frame: Affine, mark: PlaneMark, group?: string): EnvelopeEffect | null {
  const pts = planeCorners(mark, frame);
  if (!pts) return null;
  return {
    kind: 'envelope',
    mode: 'perspective',
    frame: { ...frame },
    rows: 1,
    cols: 1,
    pts,
    plane: { ...mark, h: mark.h.slice(), n: mark.n.slice(), basis: { ...mark.basis } },
    ...(group ? { group } : {}),
  };
}

/** The plane's local scale at (u, v): document px per plane unit (√ of the
 *  map's area change). */
function localScale(m: PlaneMark, u: number, v: number): number {
  const eps = 1;
  const o = planeToDoc(m, u, v).p;
  const a = planeToDoc(m, u + eps, v).p;
  const b = planeToDoc(m, u, v + eps).p;
  const det = (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  return Math.sqrt(Math.abs(det)) / eps;
}

/**
 * Put a flat box on a plane where it shows: its centre lands on the plane
 * point under its centre, at the size the plane has there. Null when the
 * centre is not on the plane's visible side, or the box would cross the
 * horizon.
 */
export function placeOnPlane(
  cam: Camera,
  axis: PlaneAxis,
  box: { x: number; y: number; w: number; h: number },
  offset = 0,
  group?: string,
): EnvelopeEffect | null {
  const { h, n } = planeOf(cam, axis);
  const base: PlaneMark = { axis, h, n, offset, basis: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } };
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const q = docToPlane(base, c);
  if (!q) return null;
  const k = localScale(base, q.x, q.y);
  if (!(k > 1e-6)) return null;
  const s = 1 / k;
  const mark: PlaneMark = { ...base, basis: { a: s, b: 0, c: 0, d: s, e: q.x - s * c.x, f: q.y - s * c.y } };
  const frame: Affine = { a: Math.max(box.w, 1e-6), b: 0, c: 0, d: Math.max(box.h, 1e-6), e: box.x, f: box.y };
  return planeEnvelope(frame, mark, group);
}

/** The box drawn on a plane between two document points (a rectangle on
 *  the plane): the flat outline (in plane units, laid out from `a`) and its
 *  envelope. Null when either point is past the horizon or it is too thin. */
export function planeRect(
  cam: Camera,
  axis: PlaneAxis,
  a: Pt,
  b: Pt,
  offset = 0,
): { box: { x: number; y: number; w: number; h: number }; env: EnvelopeEffect } | null {
  const { h, n } = planeOf(cam, axis);
  const base: PlaneMark = { axis, h, n, offset, basis: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } };
  const qa = docToPlane(base, a);
  const qb = docToPlane(base, b);
  if (!qa || !qb) return null;
  // The flat points sit at the press, one plane unit to one pixel; the
  // basis carries them onto the plane.
  const w = Math.abs(qb.x - qa.x);
  const ht = Math.abs(qb.y - qa.y);
  if (w < 0.5 || ht < 0.5) return null;
  const box = { x: a.x, y: a.y, w, h: ht };
  const u0 = Math.min(qa.x, qb.x);
  const v0 = Math.min(qa.y, qb.y);
  const mark: PlaneMark = { ...base, basis: { a: 1, b: 0, c: 0, d: 1, e: u0 - box.x, f: v0 - box.y } };
  const frame: Affine = { a: w, b: 0, c: 0, d: ht, e: box.x, f: box.y };
  const env = planeEnvelope(frame, mark);
  return env ? { box, env } : null;
}

/** The envelope slid along its plane by the drag from → to (document
 *  points); null when it would leave the visible side. */
export function slideOnPlane(e: EnvelopeEffect, mark: PlaneMark, from: Pt, to: Pt): EnvelopeEffect | null {
  const a = docToPlane(mark, from);
  const b = docToPlane(mark, to);
  if (!a || !b) return null;
  const basis = { ...mark.basis, e: mark.basis.e + (b.x - a.x), f: mark.basis.f + (b.y - a.y) };
  return planeEnvelope(e.frame, { ...mark, basis }, e.group);
}

/** The envelope with its plane moved `offset` world units along the normal
 *  (the plane's depth); null when that would cross the horizon. */
export function planeAtDepth(e: EnvelopeEffect, mark: PlaneMark, offset: number): EnvelopeEffect | null {
  if (!Number.isFinite(offset)) return null;
  return planeEnvelope(e.frame, { ...mark, offset }, e.group);
}

/** The mark under an affine map of the shape (its flat points and the page
 *  move together): the plane takes the map on the page side, the basis its
 *  inverse on the shape side, so the shape keeps the same plane. */
export function affinePlane(m: PlaneMark, A: Affine): PlaneMark | null {
  const det = A.a * A.d - A.b * A.c;
  if (Math.abs(det) < 1e-12) return null;
  const lift = (c: number[]): number[] => [A.a * c[0] + A.c * c[1] + A.e * c[2], A.b * c[0] + A.d * c[1] + A.f * c[2], c[2]];
  const h = [...lift(m.h.slice(0, 3)), ...lift(m.h.slice(3, 6)), ...lift(m.h.slice(6, 9))];
  const n = lift(m.n);
  // basis' = basis ∘ A⁻¹
  const ia = A.d / det;
  const ib = -A.b / det;
  const ic = -A.c / det;
  const id = A.a / det;
  const ie = -(ia * A.e + ic * A.f);
  const iff = -(ib * A.e + id * A.f);
  const B = m.basis;
  const basis: Affine = {
    a: B.a * ia + B.c * ib,
    b: B.b * ia + B.d * ib,
    c: B.a * ic + B.c * id,
    d: B.b * ic + B.d * id,
    e: B.a * ie + B.c * iff + B.e,
    f: B.b * ie + B.d * iff + B.f,
  };
  return { ...m, h, n, basis };
}

/** A plane's grid lines for the overlay (document px): straight segments,
 *  cut where they reach the horizon. Walls run `up` cells up from the floor
 *  and back toward their points; the floor spreads both ways. */
export function gridPlaneLines(cam: Camera, axis: PlaneAxis, cell: number, count: number, up = Math.min(count, 12)): [Pt, Pt][] {
  const [i, j] = SPAN[axis];
  const ci = col(cam, i);
  const cj = col(cam, j);
  const O = col(cam, 3);
  // Which side of each axis to draw: up only, back only, or both ways.
  const range = (idx: number): [number, number] => (idx === 1 ? [0, up] : axis === 'y' ? [-count, count] : [0, count]);
  const [i0, i1] = range(i);
  const [j0, j1] = range(j);
  const hp = (s: number, t: number): number[] => [O[0] + s * ci[0] + t * cj[0], O[1] + s * ci[1] + t * cj[1], O[2] + s * ci[2] + t * cj[2]];
  const seg = (a: number[], b: number[]): [Pt, Pt] | null => {
    // Keep the part with w ≥ MIN_W (w is linear along the segment).
    let t0 = 0;
    let t1 = 1;
    const wa = a[2];
    const wb = b[2];
    if (wa < MIN_W && wb < MIN_W) return null;
    if (wa < MIN_W) t0 = (MIN_W - wa) / (wb - wa);
    if (wb < MIN_W) t1 = (MIN_W - wa) / (wb - wa);
    const at = (t: number): Pt => {
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const w = a[2] + (b[2] - a[2]) * t;
      return { x: x / w, y: y / w };
    };
    return [at(t0), at(t1)];
  };
  const out: [Pt, Pt][] = [];
  for (let s = i0; s <= i1; s++) {
    const l = seg(hp(s * cell, j0 * cell), hp(s * cell, j1 * cell));
    if (l) out.push(l);
  }
  for (let t = j0; t <= j1; t++) {
    const l = seg(hp(i0 * cell, t * cell), hp(i1 * cell, t * cell));
    if (l) out.push(l);
  }
  return out;
}

/** The plane's name in a grid of `kind` points. */
export function planeName(axis: PlaneAxis, kind: number): string {
  if (axis === 'y') return 'Floor';
  if (kind === 1) return axis === 'z' ? 'Front' : 'Side';
  return axis === 'z' ? 'Right' : 'Left';
}
