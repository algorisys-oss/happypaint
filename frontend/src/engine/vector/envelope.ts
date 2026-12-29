/**
 * envelope — Free Distort, Perspective Distort and Envelope (mesh) as a live
 * effect on a shape (vector Phase 3, part 1, v0.261.0; Illustrator's
 * Effect ▸ Distort & Transform ▸ Free Distort and Object ▸ Envelope Distort
 * ▸ Make with Mesh).
 *
 * File format (approved 2026-12-27 for all of Phase 3, additive): one more
 * kind in `PathSpec.effects`. Absent = no distortion, so every saved drawing
 * looks as before; an older app version ignores the unknown effect and
 * draws the shape undistorted.
 *
 * An envelope is a lattice laid over a rectangle (`frame`: the unit square
 * mapped into document space, so it survives any move, turn or shear of the
 * shape). The lattice points (`pts`) start on a regular grid over the frame;
 * dragging them bends everything inside:
 *
 * - **free**: four corners, bilinear. Straight lines bend unless parallel to
 *   a side (Illustrator's Free Distort is the same map).
 * - **perspective**: four corners, a projective map (homography): straight
 *   lines stay straight, the far side shrinks.
 * - **mesh**: (rows + 1) × (cols + 1) points; a smooth surface through them
 *   (tensor-product Catmull-Rom), so the envelope passes through every point
 *   and bends without kinks at the lattice lines.
 *
 * The outline is warped after live corners and Roughen (`geometryOf`), so
 * drawing, hit testing, bounds, export and the operations that bake the
 * outline all see the distorted shape, while point editing keeps the clean
 * points (as Roughen does). Each segment is sampled, mapped and refitted
 * with cubics within a quarter pixel; a straight segment under a
 * perspective map stays one straight segment.
 *
 * Several shapes distorted together share one frame and lattice (same
 * `group`), so they bend as one piece.
 */

import { cubicAt, segmentControls, type Affine, type PathAnchor, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { fitCubics } from './simplify';
import { affinePlane, type PlaneMark } from './perspective-grid';

export type EnvelopeMode = 'free' | 'perspective' | 'mesh';

export interface EnvelopeEffect {
  kind: 'envelope';
  mode: EnvelopeMode;
  /** The unit square → the rectangle the lattice was laid over (document px). */
  frame: Affine;
  /** Lattice cells down and across (1 × 1 for free and perspective). */
  rows: number;
  cols: number;
  /** (rows + 1) × (cols + 1) points, row by row from the top left, document px. */
  pts: Pt[];
  /** Shapes distorted together carry the same group id. */
  group?: string;
  hidden?: boolean;
  /** On a Perspective Grid plane (v0.270.0, perspective-grid.ts): the
   *  plane's map, so the corners can be worked out again when the shape
   *  slides along it. Absent: a plain distort. */
  plane?: PlaneMark;
}

/** Most cells a mesh may have on a side. */
export const MAX_MESH = 8;
/** How closely the refitted outline follows the exact warp (document px). */
const FIT_TOL = 0.25;

/** The shape's envelope, if one is on. */
export function envelopeOf(spec: PathSpec): EnvelopeEffect | null {
  for (const e of spec.effects ?? []) if (e.kind === 'envelope' && !e.hidden && validEnvelope(e)) return e;
  return null;
}

/** A stored envelope that can be used (right point count, finite numbers). */
export function validEnvelope(e: EnvelopeEffect): boolean {
  const okMode = e.mode === 'free' || e.mode === 'perspective' || e.mode === 'mesh';
  const r = e.mode === 'mesh' ? e.rows : 1;
  const c = e.mode === 'mesh' ? e.cols : 1;
  if (!okMode || !Number.isInteger(r) || !Number.isInteger(c) || r < 1 || c < 1 || r > MAX_MESH || c > MAX_MESH) return false;
  if (!Array.isArray(e.pts) || e.pts.length !== (r + 1) * (c + 1)) return false;
  const f = e.frame;
  if (!f || ![f.a, f.b, f.c, f.d, f.e, f.f].every(Number.isFinite) || Math.abs(f.a * f.d - f.b * f.c) < 1e-9) return false;
  return e.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** The shape without its envelope (the same object when it has none). */
export function withoutEnvelope(spec: PathSpec): PathSpec {
  if (!spec.effects?.some((e) => e.kind === 'envelope')) return spec;
  const rest = spec.effects.filter((e) => e.kind !== 'envelope');
  const { effects: _e, ...out } = spec;
  void _e;
  return rest.length ? { ...out, effects: rest } : out;
}

/** The shape with `env` as its envelope (replacing any it had). */
export function withEnvelope(spec: PathSpec, env: EnvelopeEffect): PathSpec {
  const rest = (spec.effects ?? []).filter((e) => e.kind !== 'envelope');
  return { ...spec, effects: [...rest, env] };
}

const apply = (m: Affine, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });

function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}

/** The frame of an axis-aligned box. */
export function boxFrame(b: { x: number; y: number; w: number; h: number }): Affine {
  return { a: Math.max(b.w, 1e-6), b: 0, c: 0, d: Math.max(b.h, 1e-6), e: b.x, f: b.y };
}

/** An envelope that changes nothing yet: the lattice on a regular grid. */
export function flatEnvelope(frame: Affine, mode: EnvelopeMode, rows = 1, cols = 1, group?: string): EnvelopeEffect {
  const r = mode === 'mesh' ? clampCells(rows) : 1;
  const c = mode === 'mesh' ? clampCells(cols) : 1;
  const pts: Pt[] = [];
  for (let i = 0; i <= r; i++) for (let j = 0; j <= c; j++) pts.push(apply(frame, { x: j / c, y: i / r }));
  return { kind: 'envelope', mode, frame: { ...frame }, rows: r, cols: c, pts, ...(group ? { group } : {}) };
}

const clampCells = (n: number) => Math.max(1, Math.min(MAX_MESH, Math.round(n) || 1));

/** The 3×3 projective map taking the unit square to the quad p00 p10 p01 p11
 *  (top left, top right, bottom left, bottom right). Heckbert's square→quad. */
function squareToQuad(p00: Pt, p10: Pt, p01: Pt, p11: Pt): number[] | null {
  const dx1 = p10.x - p11.x;
  const dx2 = p01.x - p11.x;
  const dy1 = p10.y - p11.y;
  const dy2 = p01.y - p11.y;
  const sx = p00.x - p10.x + p11.x - p01.x;
  const sy = p00.y - p10.y + p11.y - p01.y;
  let g = 0;
  let h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-12) return null;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  return [
    p10.x - p00.x + g * p10.x, p01.x - p00.x + h * p01.x, p00.x,
    p10.y - p00.y + g * p10.y, p01.y - p00.y + h * p01.y, p00.y,
    g, h, 1,
  ];
}

/** Catmull-Rom through q0..q3 at t in the q1→q2 span. */
const cr = (q0: number, q1: number, q2: number, q3: number, t: number) =>
  0.5 * (2 * q1 + (-q0 + q2) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t * t + (-q0 + 3 * q1 - 3 * q2 + q3) * t * t * t);

/**
 * The warp in lattice coordinates: (u, v) in the unit square (u across, v
 * down) → document space. Points outside the square extend the edge cells.
 */
export function warpUV(e: EnvelopeEffect, u: number, v: number): Pt {
  const P = e.pts;
  if (e.mode === 'perspective') {
    const H = squareToQuad(P[0], P[1], P[2], P[3]);
    const w = H ? H[6] * u + H[7] * v + 1 : 0;
    if (H && Math.abs(w) > 1e-9) return { x: (H[0] * u + H[1] * v + H[2]) / w, y: (H[3] * u + H[4] * v + H[5]) / w };
    // A quad folded through itself: fall back to the free map.
  }
  if (e.mode !== 'mesh' || (e.rows === 1 && e.cols === 1)) {
    const top = { x: P[0].x + (P[1].x - P[0].x) * u, y: P[0].y + (P[1].y - P[0].y) * u };
    const bot = { x: P[2].x + (P[3].x - P[2].x) * u, y: P[2].y + (P[3].y - P[2].y) * u };
    return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v };
  }
  const R = e.rows;
  const C = e.cols;
  const W = C + 1;
  // A lattice point, extended linearly one step past each edge.
  const raw = (i: number, j: number): Pt => P[i * W + j];
  const ext = (a: Pt, b: Pt): Pt => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y });
  const atRow = (i: number, j: number): Pt => (j < 0 ? ext(raw(i, 0), raw(i, 1)) : j > C ? ext(raw(i, C), raw(i, C - 1)) : raw(i, j));
  const at = (i: number, j: number): Pt => (i < 0 ? ext(atRow(0, j), atRow(1, j)) : i > R ? ext(atRow(R, j), atRow(R - 1, j)) : atRow(i, j));
  const fu = u * C;
  const fv = v * R;
  const j = Math.max(0, Math.min(C - 1, Math.floor(fu)));
  const i = Math.max(0, Math.min(R - 1, Math.floor(fv)));
  const s = fu - j;
  const t = fv - i;
  const rowAt = (ii: number): Pt => {
    const a = at(ii, j - 1);
    const b = at(ii, j);
    const c = at(ii, j + 1);
    const d = at(ii, j + 2);
    return { x: cr(a.x, b.x, c.x, d.x, s), y: cr(a.y, b.y, c.y, d.y, s) };
  };
  const r0 = rowAt(i - 1);
  const r1 = rowAt(i);
  const r2 = rowAt(i + 1);
  const r3 = rowAt(i + 2);
  return { x: cr(r0.x, r1.x, r2.x, r3.x, t), y: cr(r0.y, r1.y, r2.y, r3.y, t) };
}

/** The warp in document space. */
export function warpPoint(e: EnvelopeEffect, p: Pt, inv = invert(e.frame)): Pt {
  const q = apply(inv, p);
  return warpUV(e, q.x, q.y);
}

const unit = (v: Pt): Pt | undefined => {
  const l = Math.hypot(v.x, v.y);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l } : undefined;
};

/** One subpath through the envelope. */
export function envelopeSubpath(sub: Subpath, e: EnvelopeEffect, inv = invert(e.frame)): Subpath {
  return warpSubpath(sub, (p) => warpPoint(e, p, inv), e.mode === 'perspective');
}

/**
 * One subpath through any smooth point map (the envelope's, Puppet Warp's,
 * v0.263.0): each segment is sampled, mapped and refitted with cubics
 * within a quarter pixel. `keepStraight`: the map keeps straight lines
 * straight (a perspective), so a straight segment stays one segment.
 */
export function warpSubpath(sub: Subpath, map: (p: Pt) => Pt, keepStraight = false): Subpath {
  const A = sub.anchors;
  const n = A.length;
  if (n === 0) return sub;
  if (n === 1) {
    const p = map(A[0]);
    return { closed: sub.closed, anchors: [{ x: p.x, y: p.y, kind: A[0].kind }] };
  }
  const segs = sub.closed ? n : n - 1;
  const out: PathAnchor[] = A.map((a) => {
    const p = map(a);
    return { x: p.x, y: p.y, kind: a.kind };
  });
  // Segments the fit splits get extra anchors: collect each segment's run of
  // new anchors (between its two ends) and stitch them in after.
  const inserts: PathAnchor[][] = [];
  for (let s = 0; s < segs; s++) {
    const a = A[s];
    const b = A[(s + 1) % n];
    const [p0, p1, p2, p3] = segmentControls(a, b);
    const straight = a.outX === undefined && a.outY === undefined && b.inX === undefined && b.inY === undefined;
    const from = out[s];
    const to = out[(s + 1) % n];
    if (straight && keepStraight) {
      inserts.push([]);
      continue;
    }
    // Sample densely enough for the fit: by the control polygon's length.
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y) + Math.hypot(p3.x - p2.x, p3.y - p2.y);
    const k = Math.max(8, Math.min(256, Math.ceil(len / 3)));
    const pts: Pt[] = [];
    for (let i = 0; i <= k; i++) pts.push(map(cubicAt(p0, p1, p2, p3, i / k)));
    pts[0] = { x: from.x, y: from.y };
    pts[k] = { x: to.x, y: to.y };
    const eps = 1e-3;
    const ahead = map(cubicAt(p0, p1, p2, p3, eps));
    const t1 = unit({ x: ahead.x - from.x, y: ahead.y - from.y });
    const back = map(cubicAt(p0, p1, p2, p3, 1 - eps));
    const t2 = unit({ x: back.x - to.x, y: back.y - to.y });
    const cubics = fitCubics(pts, FIT_TOL, t1, t2);
    if (!cubics.length) {
      inserts.push([]);
      continue;
    }
    const first = cubics[0];
    from.outX = first[1].x - first[0].x;
    from.outY = first[1].y - first[0].y;
    const mid: PathAnchor[] = [];
    for (let c = 0; c < cubics.length - 1; c++) {
      const cur = cubics[c];
      const nxt = cubics[c + 1];
      mid.push({ x: cur[3].x, y: cur[3].y, kind: 'smooth', inX: cur[2].x - cur[3].x, inY: cur[2].y - cur[3].y, outX: nxt[1].x - nxt[0].x, outY: nxt[1].y - nxt[0].y });
    }
    const last = cubics[cubics.length - 1];
    to.inX = last[2].x - last[3].x;
    to.inY = last[2].y - last[3].y;
    inserts.push(mid);
  }
  const anchors: PathAnchor[] = [];
  for (let i = 0; i < n; i++) {
    anchors.push(out[i]);
    if (i < segs) anchors.push(...inserts[i]);
  }
  return { closed: sub.closed, anchors };
}

const cache = new WeakMap<readonly Subpath[], { key: string; out: Subpath[] }>();

/** `subs` through the envelope (cached per outline array and envelope). */
export function envelopeSubpaths(subs: readonly Subpath[], e: EnvelopeEffect): Subpath[] {
  const key = JSON.stringify([e.mode, e.frame, e.rows, e.cols, e.pts]);
  const hit = cache.get(subs);
  if (hit && hit.key === key) return hit.out;
  const inv = invert(e.frame);
  const out = subs.map((s) => envelopeSubpath(s, e, inv));
  cache.set(subs, { key, out });
  return out;
}

/** The envelope under an affine map of the shape: the frame and the lattice
 *  move with it, so the distorted shape takes exactly the same map. */
export function affineEnvelope(e: EnvelopeEffect, m: Affine): EnvelopeEffect {
  const frame: Affine = {
    a: m.a * e.frame.a + m.c * e.frame.b,
    b: m.b * e.frame.a + m.d * e.frame.b,
    c: m.a * e.frame.c + m.c * e.frame.d,
    d: m.b * e.frame.c + m.d * e.frame.d,
    e: m.a * e.frame.e + m.c * e.frame.f + m.e,
    f: m.b * e.frame.e + m.d * e.frame.f + m.f,
  };
  const out: EnvelopeEffect = { ...e, frame, pts: e.pts.map((p) => apply(m, p)) };
  // A shape on a perspective plane keeps its plane, moved with it (v0.270.0).
  if (e.plane) {
    const plane = affinePlane(e.plane, m);
    if (plane) out.plane = plane;
    else delete out.plane;
  }
  return out;
}

/**
 * The same distortion on another lattice: a different mode or cell count
 * keeps the shape's look as far as the new lattice can (each new point is
 * where the old warp put it). Perspective and free keep the four corners.
 */
export function relattice(e: EnvelopeEffect, mode: EnvelopeMode, rows = e.rows, cols = e.cols): EnvelopeEffect {
  const next = flatEnvelope(e.frame, mode, rows, cols, e.group);
  const r = next.rows;
  const c = next.cols;
  next.pts = [];
  for (let i = 0; i <= r; i++) for (let j = 0; j <= c; j++) next.pts.push(warpUV(e, j / c, i / r));
  return { ...next, ...(e.hidden ? { hidden: true } : {}) };
}

/** The lattice lines as polylines in document space (for the on-canvas
 *  overlay): every row and column line, sampled along the warp. */
export function latticeLines(e: EnvelopeEffect, samples = 24): Pt[][] {
  const lines: Pt[][] = [];
  const R = e.mode === 'mesh' ? e.rows : 1;
  const C = e.mode === 'mesh' ? e.cols : 1;
  for (let i = 0; i <= R; i++) {
    const v = i / R;
    const line: Pt[] = [];
    for (let s = 0; s <= samples; s++) line.push(warpUV(e, s / samples, v));
    lines.push(line);
  }
  for (let j = 0; j <= C; j++) {
    const u = j / C;
    const line: Pt[] = [];
    for (let s = 0; s <= samples; s++) line.push(warpUV(e, u, s / samples));
    lines.push(line);
  }
  return lines;
}
