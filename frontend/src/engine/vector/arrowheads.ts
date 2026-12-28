/**
 * arrowheads — heads at the ends of an open plain stroke (v0.254.0; the
 * stroke bar's Start / End lists, Illustrator's Arrowheads, CorelDRAW's
 * Outline Pen arrows).
 *
 * File format (approved 2026-12-23, additive): `stroke.startHead` /
 * `stroke.endHead`, each `{ kind, scale? }`. Absent = no head, so every saved
 * drawing draws as before; an older version of the app ignores the fields
 * and shows the plain line.
 *
 * Every reader goes through one place: `paintsOf` (appearance.ts) turns a
 * part whose stroke has heads into its fill, the line cut back so it never
 * pokes past a head, and the heads as one filled shape in the stroke's colour
 * (`headedParts`). Canvas, SVG, PDF, Outline Stroke and Expand Appearance
 * therefore all show the same head without knowing heads exist.
 *
 * A head is built in its own frame — tip at the origin, the line leaving the
 * end along +x, its left along +y — and sized from the stroke width (one
 * "unit" is the width, at least 2 px): an arrow is 4 units long and 3 wide,
 * the size TraceDraw and Illustrator both start from, times `scale`. It
 * points along the chord from the point one head length back along the line
 * to the end, so a head on a curved end sits on the curve instead of along
 * its last tangent.
 */

import { artGroup } from './art-brush';
import type { PathAnchor, PathSpec, PathStrokeStyle, Pt, Subpath } from '../stroke/bezier-path';
import { cubicAt, segmentControls, segmentIsCurved } from '../stroke/bezier-path';
import { geometryOf } from './live-corners';

export type ArrowHeadKind = 'arrow' | 'triangle' | 'diamond' | 'dot' | 'circle' | 'bar';

export const ARROW_HEAD_KINDS: readonly ArrowHeadKind[] = ['arrow', 'triangle', 'diamond', 'dot', 'circle', 'bar'];

/**
 * One end's head. `scale` 1 = 100 % (absent = 1). `offset` (v0.255.0, px,
 * absent = 0) moves the head along the line: positive pushes it out past the
 * line's end, leaving a gap; negative pulls it back over the line. `flip`
 * (v0.255.0) turns an Arrow or Triangle round, so it points back into the
 * line (TraceDraw's Mirror horizontally); the other kinds look the same
 * either way.
 */
export interface ArrowHead {
  kind: ArrowHeadKind;
  scale?: number;
  offset?: number;
  flip?: boolean;
}

export const HEAD_SCALE_MIN = 0.1;
export const HEAD_SCALE_MAX = 10;
export const HEAD_OFFSET_MAX = 1000;

function validHead(h: ArrowHead | undefined): h is ArrowHead {
  return !!h && ARROW_HEAD_KINDS.includes(h.kind);
}

/** Does this stroke draw a head at either end? (Plain strokes only.) */
export function hasHeads(s: PathStrokeStyle | undefined): boolean {
  return !!s && s.kind === 'plain' && s.size > 0 && (validHead(s.startHead) || validHead(s.endHead));
}

function headScale(h: ArrowHead): number {
  const k = h.scale;
  return typeof k === 'number' && Number.isFinite(k) ? Math.min(HEAD_SCALE_MAX, Math.max(HEAD_SCALE_MIN, k)) : 1;
}

export function headOffset(h: ArrowHead): number {
  const o = h.offset;
  return typeof o === 'number' && Number.isFinite(o) ? Math.min(HEAD_OFFSET_MAX, Math.max(-HEAD_OFFSET_MAX, o)) : 0;
}

/** Does flipping change this kind? (Only the pointed ones.) */
export function flips(kind: ArrowHeadKind): boolean {
  return kind === 'arrow' || kind === 'triangle';
}

/** One unit of a head: the stroke width (at least 2 px) times the scale. */
function unitOf(s: PathStrokeStyle, h: ArrowHead): number {
  return Math.max(2, s.size) * headScale(h);
}

/** How far any head of this stroke reaches from its line end (for bounds). */
export function headReach(s: PathStrokeStyle): number {
  if (!hasHeads(s)) return 0;
  let r = 0;
  for (const h of [s.startHead, s.endHead]) if (validHead(h)) r = Math.max(r, 4.3 * unitOf(s, h) + s.size + Math.max(0, headOffset(h)));
  return r;
}

// ── Heads in their own frame ──

const KAPPA = 0.5522847498;

function poly(pts: [number, number][]): Subpath {
  return { closed: true, anchors: pts.map(([x, y]) => ({ x, y, kind: 'corner' as const })) };
}

/** A circle of radius r about (cx, 0), wound clockwise (cw) or not. */
function circle(cx: number, r: number, cw: boolean): Subpath {
  const k = r * KAPPA;
  const pts: PathAnchor[] = [
    { x: cx + r, y: 0, inX: 0, inY: -k, outX: 0, outY: k, kind: 'smooth' },
    { x: cx, y: r, inX: k, inY: 0, outX: -k, outY: 0, kind: 'smooth' },
    { x: cx - r, y: 0, inX: 0, inY: k, outX: 0, outY: -k, kind: 'smooth' },
    { x: cx, y: -r, inX: -k, inY: 0, outX: k, outY: 0, kind: 'smooth' },
  ];
  if (!cw) return { closed: true, anchors: pts };
  // Reversed: swap each anchor's handles and the order.
  return { closed: true, anchors: pts.reverse().map((a) => ({ ...a, inX: a.outX, inY: a.outY, outX: a.inX, outY: a.inY })) };
}

/**
 * The head's outline in its frame (tip at the origin, pointing +x) and how
 * far back from the tip the line stops (`trim`), so its cap ends inside the
 * head. `w` is the stroke width, `u` the head unit.
 */
export function headShape(kind: ArrowHeadKind, w: number, u: number): { subpaths: Subpath[]; trim: number } {
  const L = 4 * u;
  const H = 1.5 * u;
  switch (kind) {
    case 'triangle':
      return { subpaths: [poly([[0, 0], [-L, H], [-L, -H]])], trim: Math.max(0, L - w / 2) };
    case 'diamond': {
      // As long as the triangle, its widest point halfway.
      return { subpaths: [poly([[0, 0], [-L / 2, H], [-L, 0], [-L / 2, -H]])], trim: Math.max(0, L - w / 2) };
    }
    case 'dot': {
      const r = 1.25 * u;
      return { subpaths: [circle(-r, r, false)], trim: r };
    }
    case 'circle': {
      // A ring as thick as the line; the line stops at its back edge.
      const r = 1.25 * u;
      const t = Math.min(w, r * 0.8);
      return { subpaths: [circle(-r, r, false), circle(-r, r - t, true)], trim: 2 * r - t / 2 };
    }
    case 'bar': {
      const t = Math.max(w, 1);
      return { subpaths: [poly([[0, -H], [0, H], [-t, H], [-t, -H]])], trim: t / 2 };
    }
    case 'arrow':
    default: {
      // An open V as thick as the line: the outer edges run from the tip to
      // the wing ends, the inner ones parallel at the line's width.
      const t = Math.max(w, 1);
      const len = Math.hypot(L, H);
      const sinA = H / len;
      const inner = -t / sinA; // where the inner edges meet, on the axis
      // The wing ends, cut square to the wing.
      const nx = -H / len;
      const ny = -L / len; // unit normal of the upper wing, toward the axis
      const w1: [number, number] = [-L, H];
      const w2: [number, number] = [-L + nx * t, H + ny * t];
      return {
        subpaths: [poly([[0, 0], w1, w2, [inner, 0], [w2[0], -w2[1]], [-L, -H]])],
        trim: Math.max(0, -inner),
      };
    }
  }
}

/**
 * The head turned round within the same length (x → −L − x), pointing back
 * into the line; the line then runs up to the head's back edge, at the end,
 * less half its width so a round cap stops there.
 */
export function flippedShape(kind: ArrowHeadKind, w: number, u: number): { subpaths: Subpath[]; trim: number } {
  const base = headShape(kind, w, u);
  if (!flips(kind)) return base;
  const L = 4 * u;
  return {
    subpaths: base.subpaths.map((sp) => ({
      closed: sp.closed,
      anchors: sp.anchors.map((a) => ({ ...a, x: -L - a.x })).reverse(),
    })),
    trim: Math.min(w / 2, L),
  };
}

// ── Lengths and cuts along a subpath ──

const SAMPLES = 24;

interface Seg {
  p: [Pt, Pt, Pt, Pt];
  curved: boolean;
  /** Cumulative arc length at each sample (curved) or [0, len] (straight). */
  acc: number[];
  len: number;
}

function segsOf(sub: Subpath): Seg[] {
  const A = sub.anchors;
  const out: Seg[] = [];
  for (let i = 0; i + 1 < A.length; i++) {
    const a = A[i];
    const b = A[i + 1];
    const p = segmentControls(a, b);
    const curved = segmentIsCurved(a, b);
    if (!curved) {
      const len = Math.hypot(p[3].x - p[0].x, p[3].y - p[0].y);
      out.push({ p, curved, acc: [0, len], len });
      continue;
    }
    const acc = [0];
    let prev = p[0];
    for (let k = 1; k <= SAMPLES; k++) {
      const q = cubicAt(p[0], p[1], p[2], p[3], k / SAMPLES);
      acc.push(acc[k - 1] + Math.hypot(q.x - prev.x, q.y - prev.y));
      prev = q;
    }
    out.push({ p, curved, acc, len: acc[SAMPLES] });
  }
  return out;
}

/** The parameter at arc length `d` into a segment. */
function paramAt(seg: Seg, d: number): number {
  if (seg.len <= 0) return 0;
  if (!seg.curved) return Math.min(1, Math.max(0, d / seg.len));
  const acc = seg.acc;
  let k = 1;
  while (k < SAMPLES && acc[k] < d) k++;
  const span = acc[k] - acc[k - 1];
  const f = span > 0 ? (d - acc[k - 1]) / span : 0;
  return Math.min(1, Math.max(0, (k - 1 + f) / SAMPLES));
}

function pointOn(seg: Seg, t: number): Pt {
  const [p0, p1, p2, p3] = seg.p;
  if (!seg.curved) return { x: p0.x + (p3.x - p0.x) * t, y: p0.y + (p3.y - p0.y) * t };
  return cubicAt(p0, p1, p2, p3, t);
}

/** De Casteljau: the cubic's controls on [0, t] and on [t, 1]. */
function split(p: [Pt, Pt, Pt, Pt], t: number): [[Pt, Pt, Pt, Pt], [Pt, Pt, Pt, Pt]] {
  const l = (a: Pt, b: Pt): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const a = l(p[0], p[1]);
  const b = l(p[1], p[2]);
  const c = l(p[2], p[3]);
  const d = l(a, b);
  const e = l(b, c);
  const f = l(d, e);
  return [
    [p[0], a, d, f],
    [f, e, c, p[3]],
  ];
}

/** The point `d` along the subpath from its start (or its end, `fromEnd`). */
function pointAlong(segs: Seg[], d: number, fromEnd: boolean): Pt {
  const order = fromEnd ? [...segs].reverse() : segs;
  let left = d;
  for (const s of order) {
    if (left <= s.len) return pointOn(s, paramAt(s, fromEnd ? s.len - left : left));
    left -= s.len;
  }
  const last = order[order.length - 1];
  return fromEnd ? last.p[0] : last.p[3];
}

/**
 * The subpath with `d0` of its length cut off its start and `d1` off its end
 * (exact: the cut segments are split, not flattened). Null when nothing is
 * left.
 */
export function trimSubpath(sub: Subpath, d0: number, d1: number): Subpath | null {
  const segs = segsOf(sub);
  const total = segs.reduce((s, g) => s + g.len, 0);
  if (!(total > d0 + d1 + 1e-6)) return null;
  if (d0 <= 0 && d1 <= 0) return sub;
  // Where each cut falls: segment index and parameter.
  const find = (dist: number): { i: number; t: number } => {
    let left = dist;
    for (let i = 0; i < segs.length; i++) {
      if (left <= segs[i].len) return { i, t: paramAt(segs[i], left) };
      left -= segs[i].len;
    }
    return { i: segs.length - 1, t: 1 };
  };
  const a = find(Math.max(0, d0));
  const b = find(total - Math.max(0, d1));
  const ctrls: [Pt, Pt, Pt, Pt][] = [];
  for (let i = a.i; i <= b.i; i++) {
    let p = segs[i].p;
    let t0 = i === a.i ? a.t : 0;
    const t1 = i === b.i ? b.t : 1;
    if (!segs[i].curved) {
      // A straight side's cubic (handles on its ends) is not linear in t:
      // cut it by straight interpolation (paramAt's t is a length fraction).
      const q0 = pointOn(segs[i], t0);
      const q1 = pointOn(segs[i], t1);
      ctrls.push([q0, q0, q1, q1]);
      continue;
    }
    if (t1 < 1) p = split(p, t1)[0];
    if (t0 > 0) {
      // t0 on the original segment is t0 / t1 on the part kept.
      t0 = t1 > 0 ? t0 / t1 : 0;
      p = split(p, Math.min(1, t0))[1];
    }
    ctrls.push(p);
  }
  // Back to anchors with relative handles; a straight segment stays straight.
  const anchors: PathAnchor[] = [];
  ctrls.forEach((c, k) => {
    const i = a.i + k;
    const curved = segs[i].curved;
    // An open path's first in-handle draws nothing, so the start has none.
    if (k === 0) anchors.push({ x: c[0].x, y: c[0].y, kind: a.t > 0 ? 'corner' : sub.anchors[a.i].kind });
    const prev = anchors[anchors.length - 1];
    if (curved) {
      prev.outX = c[1].x - c[0].x;
      prev.outY = c[1].y - c[0].y;
    }
    const src = sub.anchors[i + 1];
    const next: PathAnchor = { x: c[3].x, y: c[3].y, kind: k === ctrls.length - 1 && b.t < 1 ? 'corner' : src.kind };
    if (curved) {
      next.inX = c[2].x - c[3].x;
      next.inY = c[2].y - c[3].y;
    }
    anchors.push(next);
  });
  return { closed: false, anchors };
}

// ── Placing heads on a shape ──

/** Unit direction out of the line at one end (null: no length there). */
function endDirection(segs: Seg[], tip: Pt, back: number, atEnd: boolean): Pt | null {
  const p = pointAlong(segs, Math.max(back, 1e-3), atEnd);
  let dx = tip.x - p.x;
  let dy = tip.y - p.y;
  let n = Math.hypot(dx, dy);
  if (n < 1e-6) {
    // A tiny loop or a handle that folds back: fall back to the end segment's
    // far control point that differs from the tip.
    const s = atEnd ? segs[segs.length - 1] : segs[0];
    const cands = atEnd ? [s.p[2], s.p[1], s.p[0]] : [s.p[1], s.p[2], s.p[3]];
    for (const c of cands) {
      dx = tip.x - c.x;
      dy = tip.y - c.y;
      n = Math.hypot(dx, dy);
      if (n > 1e-6) break;
    }
    if (n < 1e-6) return null;
  }
  return { x: dx / n, y: dy / n };
}

function placeSubpath(sub: Subpath, tip: Pt, d: Pt): Subpath {
  // Frame: x along d, y along d's left normal.
  const nx = -d.y;
  const ny = d.x;
  const pt = (x: number, y: number) => ({ x: tip.x + x * d.x + y * nx, y: tip.y + x * d.y + y * ny });
  const vec = (x: number, y: number) => ({ x: x * d.x + y * nx, y: x * d.y + y * ny });
  return {
    closed: true,
    anchors: sub.anchors.map((a) => {
      const p = pt(a.x, a.y);
      const out: PathAnchor = { x: p.x, y: p.y, kind: a.kind };
      if (a.inX !== undefined) {
        const v = vec(a.inX, a.inY ?? 0);
        out.inX = v.x;
        out.inY = v.y;
      }
      if (a.outX !== undefined) {
        const v = vec(a.outX, a.outY ?? 0);
        out.outX = v.x;
        out.outY = v.y;
      }
      return out;
    }),
  };
}

/** Head parts drawn as the stroke (white in the engine's stroke-only pass). */
const headParts = new WeakSet<PathSpec>();

/** A cut line's heads part, for drawing the two as one (see `paintGroups`). */
const headOfLine = new WeakMap<PathSpec, PathSpec>();

/** Is this part a shape's heads (a fill in the stroke's colour)? */
export function isHeadPart(spec: PathSpec): boolean {
  return headParts.has(spec);
}

interface Headed {
  lines: Subpath[];
  heads: Subpath[];
}

/** The drawn subpaths with the heads' room cut off, and the heads. */
export function headGeometry(subpaths: readonly Subpath[], s: PathStrokeStyle): Headed {
  const lines: Subpath[] = [];
  const heads: Subpath[] = [];
  const start = validHead(s.startHead) ? s.startHead : null;
  const end = validHead(s.endHead) ? s.endHead : null;
  for (const sub of subpaths) {
    if (sub.closed || sub.anchors.length < 2 || (!start && !end)) {
      lines.push(sub);
      continue;
    }
    const segs = segsOf(sub);
    const total = segs.reduce((a, g) => a + g.len, 0);
    if (!(total > 1e-6)) {
      lines.push(sub);
      continue;
    }
    let d0 = 0;
    let d1 = 0;
    for (const [h, atEnd] of [
      [start, false],
      [end, true],
    ] as const) {
      if (!h) continue;
      const u = unitOf(s, h);
      const shape = h.flip ? flippedShape(h.kind, s.size, u) : headShape(h.kind, s.size, u);
      const off = headOffset(h);
      const A = sub.anchors;
      const end = atEnd ? { x: A[A.length - 1].x, y: A[A.length - 1].y } : { x: A[0].x, y: A[0].y };
      // On a line shorter than two heads, aim along what there is.
      const dir = endDirection(segs, end, Math.min(4 * u, total / 2), atEnd);
      if (!dir) continue;
      // The offset moves the tip along the end's direction; the line is cut
      // back by what of the head still covers it.
      const tip = { x: end.x + dir.x * off, y: end.y + dir.y * off };
      for (const hs of shape.subpaths) heads.push(placeSubpath(hs, tip, dir));
      const trim = Math.max(0, shape.trim - off);
      if (atEnd) d1 = trim;
      else d0 = trim;
    }
    const cut = trimSubpath(sub, d0, d1);
    if (cut) lines.push(cut);
  }
  return { lines, heads };
}

const cache = new WeakMap<PathSpec, { subpaths: readonly Subpath[]; stroke: PathStrokeStyle; parts: PathSpec[] }>();

/**
 * A part whose stroke has heads as parts in drawing order: its fill (on the
 * whole outline), the line cut back at its heads, then the heads, filled in
 * the stroke's colour. The line and heads keep no effects: the drawn
 * geometry (live corners, Roughen) is already in them. A part without heads
 * is returned alone, as the same object.
 */
export function headedParts(part: PathSpec): PathSpec[] {
  const s = part.stroke;
  if (!s || !hasHeads(s)) return [part];
  const hit = cache.get(part);
  if (hit && hit.subpaths === part.subpaths && hit.stroke === s) return hit.parts;
  const { lines, heads } = headGeometry(geometryOf(part), s);
  const { startHead: _a, endHead: _b, ...bareStroke } = s;
  void _a;
  void _b;
  const { stroke: _s, fill: _f, effects: _e, appearance: _ap, ...bare } = part;
  void _s;
  void _f;
  void _e;
  void _ap;
  const out: PathSpec[] = [];
  if (part.fill) out.push({ ...part, stroke: undefined });
  const ln: PathSpec | null = lines.length ? { ...bare, subpaths: lines.map(stripRadius), stroke: bareStroke } : null;
  if (ln) out.push(ln);
  if (heads.length) {
    const h: PathSpec = { ...bare, subpaths: heads, fill: { color: [...s.color] as [number, number, number], opacity: s.opacity }, fillRule: 'nonzero' };
    headParts.add(h);
    if (ln) headOfLine.set(ln, h);
    out.push(h);
  }
  cache.set(part, { subpaths: part.subpaths, stroke: s, parts: out });
  return out;
}

/** Drawn geometry carries no live-corner radii (they are already applied). */
function stripRadius(sub: Subpath): Subpath {
  if (!sub.anchors.some((a) => a.radius !== undefined)) return sub;
  return {
    ...sub,
    anchors: sub.anchors.map((a) => {
      if (a.radius === undefined) return a;
      const { radius: _r, ...rest } = a;
      void _r;
      return rest;
    }),
  };
}

/** Paint parts in order, with a translucent line and its heads as one group. */
export type PaintGroup = { part: PathSpec } | { group: PathSpec[]; opacity: number };

/**
 * The parts as drawing units. A cut line and its heads overlap a little (the
 * line's end sits inside the head so no gap shows); drawn one after the
 * other at the stroke's opacity, that overlap would show darker. So a
 * translucent pair comes back as one group: draw both opaque, then the group
 * at `opacity` (a scratch canvas, an SVG `<g opacity>`).
 */
export function paintGroups(parts: readonly PathSpec[]): PaintGroup[] {
  const out: PaintGroup[] = [];
  const skip = new Set<PathSpec>();
  for (const p of parts) {
    if (skip.has(p)) continue;
    // A translucent brush stroke's art shapes (v0.265.0): one group.
    const ag = artGroup(p);
    if (ag) {
      const members = ag.members.filter((m) => parts.includes(m));
      for (const m of members) skip.add(m);
      out.push({ group: members, opacity: ag.opacity });
      continue;
    }
    const h = headOfLine.get(p);
    const o = p.stroke?.opacity ?? 1;
    if (h && o < 1 && parts.includes(h)) {
      skip.add(h);
      out.push({ group: [{ ...p, stroke: { ...p.stroke!, opacity: 1 } }, { ...h, fill: { ...h.fill!, opacity: 1 } }], opacity: o });
    } else out.push({ part: p });
  }
  return out;
}
