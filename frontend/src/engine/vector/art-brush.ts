import { affinePathSpec, composeAffine, flattenSubpath, type Affine, type PathSpec, type PathStrokeStyle, type Pt, type Subpath } from '../stroke/bezier-path';
import { warpSubpath } from './envelope';
import { geometryOf } from './live-corners';
import { widthAt } from './stroke-width';

/**
 * art-brush — Illustrator's art, scatter and pattern brushes on vector
 * strokes (v0.265.0, vector Phase 3 part 5).
 *
 * A brush is artwork: a few plain shapes in *brush space*, x running along
 * the path from 0 to `w`, y across it from −h/2 to h/2. A plain stroke that
 * carries a brush (`stroke.art`) draws that artwork instead of a line:
 *
 * - **art**: the artwork stretched once along the whole path, bent to it;
 * - **pattern**: the artwork as a tile, repeated a whole number of times
 *   along the path (each tile stretched a little to fit), bent to it;
 * - **scatter**: copies of the artwork placed along the path, each kept
 *   rigid (turned to the path, or upright), with optional random spacing
 *   across the path, size and turn.
 *
 * The art's height becomes the stroke's width, so the Width field (and the
 * Width tool's profile, for art and pattern) sizes the brush.
 *
 * The stroke keeps its own copy of the artwork (as Brush strokes keep their
 * brush, v0.241.26): a shape draws the same when it is pasted into another
 * drawing, and an older build that drops the field draws the plain line.
 * The drawing's brush list (`PaintEngine.artBrushes`) is only for picking.
 *
 * Drawing goes through `artParts`, which `paintsOf` calls: everything that
 * draws a shape (canvas, SVG, PDF, the drop shadow, Expand Appearance) gets
 * the artwork as ordinary single-paint parts.
 */

export type ArtBrushKind = 'art' | 'scatter' | 'pattern';
export const ART_BRUSH_KINDS: readonly ArtBrushKind[] = ['art', 'scatter', 'pattern'];

export interface StrokeArt {
  /** The brush in the drawing's list (or a built-in) it was copied from. */
  id: string;
  name: string;
  kind: ArtBrushKind;
  /** Plain single-paint shapes in brush space. */
  shapes: PathSpec[];
  /** The artwork's size in brush space. */
  w: number;
  h: number;
  /** 'tint': the art in tints of the stroke colour — black becomes the
   *  stroke colour, white stays white (Illustrator's Tints). Absent = the
   *  art's own colours. */
  colorize?: 'tint';
  /** Mirrored across the path. */
  flip?: boolean;
  /** Scatter: the distance from one copy to the next, in art widths (1 =
   *  touching). Absent = 1. */
  spacing?: number;
  /** Scatter: copies move up to this many stroke widths off the path, to
   *  either side, at random. Absent = 0. */
  scatter?: number;
  /** Scatter: each copy's size varies by up to this fraction (0..1). */
  sizeJitter?: number;
  /** Scatter: each copy turns by up to ± this many degrees at random. */
  turn?: number;
  /** Scatter: copies stay upright instead of turning with the path. */
  upright?: boolean;
}

export const MAX_ART_SHAPES = 64;
export const MAX_ART_ANCHORS = 4000;
/** Copies (scatter) or tiles (pattern) one subpath can draw. */
export const MAX_ART_COPIES = 2000;
export const SPACING_MIN = 0.1;
export const SPACING_MAX = 10;
export const SCATTER_MAX = 5;
export const TURN_MAX = 180;

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined;

/** Does this stroke draw a brush's artwork? */
export function hasArt(s: PathStrokeStyle | undefined): s is PathStrokeStyle & { art: StrokeArt } {
  return !!s && s.kind === 'plain' && !!s.art && s.art.shapes.length > 0 && s.art.w > 0 && s.art.h > 0;
}

/** A stored brush, cleaned: null when it is not one. */
export function sanitizeArt(raw: unknown): StrokeArt | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = ART_BRUSH_KINDS.includes(r.kind as ArtBrushKind) ? (r.kind as ArtBrushKind) : null;
  const w = num(r.w, 0, 1e6);
  const h = num(r.h, 0, 1e6);
  if (!kind || !w || !h || !Array.isArray(r.shapes)) return null;
  let anchors = 0;
  const shapes: PathSpec[] = [];
  for (const s of r.shapes.slice(0, MAX_ART_SHAPES)) {
    if (!s || typeof s !== 'object' || !Array.isArray((s as PathSpec).subpaths)) continue;
    const spec = s as PathSpec;
    anchors += spec.subpaths.reduce((n, sp) => n + (Array.isArray(sp?.anchors) ? sp.anchors.length : 0), 0);
    if (anchors > MAX_ART_ANCHORS) break;
    // Art shapes are single-paint and plain: no nested brushes or marks.
    const { stroke, fill, fillRule } = spec;
    const out: PathSpec = { subpaths: spec.subpaths };
    // No pattern fills inside a brush (v0.266.0): one level of artwork.
    if (fill) {
      // Nor freeform gradients or meshes (v0.268.0): a brush bends its art,
      // and a field only follows affine maps.
      const { pattern: _p, field: _f, ...plainFill } = fill;
      void _p;
      void _f;
      out.fill = plainFill;
    }
    if (stroke) {
      const { art: _a, startHead: _s, endHead: _e, widths: _w, brush: _b, swatch: _sw, ...rest } = stroke;
      void _a;
      void _s;
      void _e;
      void _w;
      void _b;
      void _sw;
      out.stroke = { ...rest, kind: 'plain' };
    }
    if (fillRule) out.fillRule = fillRule;
    if (out.fill || out.stroke) shapes.push(out);
  }
  if (!shapes.length) return null;
  const out: StrokeArt = {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 64) : 'brush',
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 64) : 'Brush',
    kind,
    shapes,
    w,
    h,
  };
  if (r.colorize === 'tint') out.colorize = 'tint';
  if (r.flip === true) out.flip = true;
  const spacing = num(r.spacing, SPACING_MIN, SPACING_MAX);
  if (spacing !== undefined && spacing !== 1) out.spacing = spacing;
  const scatter = num(r.scatter, 0, SCATTER_MAX);
  if (scatter) out.scatter = scatter;
  const sj = num(r.sizeJitter, 0, 1);
  if (sj) out.sizeJitter = sj;
  const turn = num(r.turn, 0, TURN_MAX);
  if (turn) out.turn = turn;
  if (r.upright === true) out.upright = true;
  return out;
}

/** A clean brush list (the drawing's), ids unique. */
export function sanitizeArtList(raw: unknown): StrokeArt[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: StrokeArt[] = [];
  for (const r of raw) {
    const a = sanitizeArt(r);
    if (!a || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

/** The outline box of shapes, with half of each stroke's width. */
export function shapesBox(specs: readonly PathSpec[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of specs) {
    const pad = s.stroke ? s.stroke.size / 2 : 0;
    for (const sub of s.subpaths) {
      for (const p of flattenSubpath(sub, 1)) {
        x0 = Math.min(x0, p.x - pad);
        y0 = Math.min(y0, p.y - pad);
        x1 = Math.max(x1, p.x + pad);
        y1 = Math.max(y1, p.y + pad);
      }
    }
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * A brush from shapes (New Brush from the selection): the shapes' own paint
 * parts, moved into brush space. `parts` are single-paint shapes (the
 * caller passes `paintsOf` of each selected shape, so stacks and arrowheads
 * come out as plain parts). Null when nothing has an area.
 */
export function artFromShapes(parts: readonly PathSpec[], kind: ArtBrushKind, name: string, id: string): StrokeArt | null {
  const plain = parts.filter((p) => (p.fill && p.fill.opacity > 0) || (p.stroke && p.stroke.kind === 'plain' && p.stroke.size > 0 && p.stroke.opacity > 0));
  const box = shapesBox(plain);
  if (!box) return null;
  const m: Affine = { a: 1, b: 0, c: 0, d: 1, e: -box.x, f: -(box.y + box.h / 2) };
  const shapes = plain.map((p) => {
    const moved = affinePathSpec({ subpaths: p.subpaths, ...(p.fill ? { fill: p.fill } : {}), ...(p.stroke ? { stroke: p.stroke } : {}) }, m);
    return p.fillRule ? { ...moved, fillRule: p.fillRule } : moved;
  });
  return sanitizeArt({ id, name, kind, shapes, w: box.w, h: box.h });
}

// ── The path as a ribbon ──

interface Ribbon {
  pts: Pt[];
  /** Arc length at each point. */
  at: number[];
  /** Unit normal at each point (left of travel, y-down), miter-scaled. */
  nrm: Pt[];
  len: number;
  closed: boolean;
}

function ribbonOf(sub: Subpath): Ribbon | null {
  const raw = flattenSubpath(sub, 2);
  const pts: Pt[] = [];
  for (const p of raw) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 1e-6) pts.push(p);
  const closed = sub.closed && pts.length >= 3;
  if (closed && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) > 1e-6) pts.push({ ...pts[0] });
  if (pts.length < 2) return null;
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const len = at[at.length - 1];
  if (!(len > 1e-6)) return null;
  const segN: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    const l = Math.hypot(dx, dy);
    segN.push({ x: -dy / l, y: dx / l });
  }
  const nrm: Pt[] = [];
  const last = segN.length - 1;
  for (let i = 0; i < pts.length; i++) {
    const a = i > 0 ? segN[i - 1] : closed ? segN[last] : segN[0];
    const b = i <= last ? segN[i] : closed ? segN[0] : segN[last];
    let nx = a.x + b.x;
    let ny = a.y + b.y;
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) {
      nrm.push({ ...b });
      continue;
    }
    nx /= l;
    ny /= l;
    // Keep the ribbon's width round a corner (a miter, up to 2×).
    const c = nx * b.x + ny * b.y;
    const k = c > 0.5 ? 1 / c : 2;
    nrm.push({ x: nx * k, y: ny * k });
  }
  return { pts, at, nrm, len, closed };
}

/** Where arc length `s` is on the ribbon, and the normal there. Past an open
 *  end the ribbon runs on straight. */
function along(r: Ribbon, s: number): { p: Pt; n: Pt; t: Pt } {
  const N = r.pts.length;
  if (r.closed) s = ((s % r.len) + r.len) % r.len;
  if (s <= 0 || s >= r.len) {
    const i = s <= 0 ? 0 : N - 2;
    const a = r.pts[i];
    const b = r.pts[i + 1];
    const l = r.at[i + 1] - r.at[i];
    const t = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    const from = s <= 0 ? a : b;
    const d = s <= 0 ? s : s - r.len;
    return { p: { x: from.x + t.x * d, y: from.y + t.y * d }, n: { x: -t.y, y: t.x }, t };
  }
  let lo = 0;
  let hi = N - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (r.at[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = r.pts[lo];
  const b = r.pts[lo + 1];
  const l = r.at[lo + 1] - r.at[lo];
  const u = l > 0 ? (s - r.at[lo]) / l : 0;
  const na = r.nrm[lo];
  const nb = r.nrm[lo + 1];
  return {
    p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u },
    n: { x: na.x + (nb.x - na.x) * u, y: na.y + (nb.y - na.y) * u },
    t: { x: (b.x - a.x) / l, y: (b.y - a.y) / l },
  };
}

// ── Colour ──

type Rgb = [number, number, number];
const tint = (c: readonly number[], to: Rgb): Rgb => {
  // Black → the stroke colour, white stays white (Illustrator's Tints).
  // Rounded: the weights sum to 1 only up to float error, and white must
  // stay exactly white.
  const L = Math.round((0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) * 1e9) / 1e9;
  return [to[0] + (1 - to[0]) * L, to[1] + (1 - to[1]) * L, to[2] + (1 - to[2]) * L];
};

/** A shape in tints of `to` (black → `to`, white stays white). */
export function recolour(spec: PathSpec, to: Rgb): PathSpec {
  const out: PathSpec = { ...spec };
  if (spec.fill) {
    out.fill = { ...spec.fill, color: tint(spec.fill.color, to) };
    if (spec.fill.gradient) out.fill.gradient = { ...spec.fill.gradient, stops: spec.fill.gradient.stops.map((s) => ({ ...s, color: tint(s.color, to) })) };
    if (spec.fill.field) out.fill.field = { ...spec.fill.field, points: spec.fill.field.points.map((p) => ({ ...p, color: tint(p.color, to) })) };
  }
  if (spec.stroke) out.stroke = { ...spec.stroke, color: tint(spec.stroke.color, to) };
  return out;
}

// ── Random, from the stroke's seed ──

function rng(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

// ── The artwork along a path ──

/** Shapes of the brush bent along one ribbon: brush-space x in [x0, x0+span)
 *  maps to arc length [s0, s0+len). */
function bent(art: StrokeArt, r: Ribbon, s0: number, len: number, k: number, ws: PathStrokeStyle['widths'], out: PathSpec[]): void {
  const sx = len / art.w;
  const sy = (art.flip ? -1 : 1) * k;
  const toPath: Affine = { a: sx, b: 0, c: 0, d: sy, e: s0, f: 0 };
  const map = (q: Pt): Pt => {
    const g = along(r, q.x);
    const w = ws?.length ? widthAt(ws, Math.max(0, Math.min(1, q.x / r.len))) : 1;
    return { x: g.p.x + g.n.x * q.y * w, y: g.p.y + g.n.y * q.y * w };
  };
  for (const shape of art.shapes) {
    const inPath = affinePathSpec(shape, toPath);
    // Paint (gradients, stroke widths) takes the local frame at the shape's
    // middle: turned to the path, at the brush's scale.
    const b = shapesBox([shape]);
    const cx = b ? b.x + b.w / 2 : art.w / 2;
    const g = along(r, s0 + cx * sx);
    const frame: Affine = { a: g.t.x * k, b: g.t.y * k, c: g.n.x * sy, d: g.n.y * sy, e: g.p.x - (g.t.x * k * cx), f: g.p.y - (g.t.y * k * cx) };
    const painted = affinePathSpec(shape, frame);
    out.push({ ...painted, subpaths: inPath.subpaths.map((sp) => warpSubpath(sp, map)) });
  }
}

function scattered(art: StrokeArt, r: Ribbon, k: number, seed: number, out: PathSpec[]): void {
  const rand = rng(seed);
  const step = Math.max(art.w * k * (art.spacing ?? 1), 0.5);
  let n = Math.floor(r.len / step) + (r.closed ? 0 : 1);
  n = Math.max(1, Math.min(MAX_ART_COPIES, n));
  // Spread evenly: an open path has a copy at each end.
  const gap = r.closed ? r.len / n : n > 1 ? r.len / (n - 1) : 0;
  const start = n === 1 && !r.closed ? r.len / 2 : 0;
  for (let i = 0; i < n; i++) {
    const g = along(r, start + i * gap);
    const size = k * (1 + (art.sizeJitter ?? 0) * (rand() * 2 - 1));
    const off = (art.scatter ?? 0) * art.h * k * (rand() * 2 - 1);
    const turn = ((art.turn ?? 0) * (rand() * 2 - 1) * Math.PI) / 180;
    const base = art.upright ? 0 : Math.atan2(g.t.y, g.t.x);
    const ang = base + turn;
    const cos = Math.cos(ang) * size;
    const sin = Math.sin(ang) * size;
    const fy = art.flip ? -1 : 1;
    const nn = Math.hypot(g.n.x, g.n.y) || 1;
    const px = g.p.x + (g.n.x / nn) * off;
    const py = g.p.y + (g.n.y / nn) * off;
    // Brush space → page: the art's middle on the point.
    const m: Affine = { a: cos, b: sin, c: -sin * fy, d: cos * fy, e: 0, f: 0 };
    const centred = composeAffine({ a: 1, b: 0, c: 0, d: 1, e: px, f: py }, composeAffine(m, { a: 1, b: 0, c: 0, d: 1, e: -art.w / 2, f: 0 }));
    for (const shape of art.shapes) out.push(affinePathSpec(shape, centred));
  }
}

/** The brush's artwork for one stroke over `subs` (the drawn outline). */
export function artShapes(subs: readonly Subpath[], s: PathStrokeStyle & { art: StrokeArt }): PathSpec[] {
  const art = s.art;
  const k = s.size / art.h;
  if (!(k > 0) || !(s.opacity > 0)) return [];
  const out: PathSpec[] = [];
  const ws = s.widths;
  for (const sub of subs) {
    const r = ribbonOf(sub);
    if (!r) continue;
    if (art.kind === 'art') bent(art, r, 0, r.len, k, ws, out);
    else if (art.kind === 'pattern') {
      const tile = art.w * k;
      const n = Math.max(1, Math.min(MAX_ART_COPIES, Math.round(r.len / tile)));
      const each = r.len / n;
      for (let i = 0; i < n; i++) bent(art, r, i * each, each, k, ws, out);
    } else scattered(art, r, k, (s.seed ?? 1) + subs.indexOf(sub) * 7919, out);
  }
  return art.colorize === 'tint' ? out.map((p) => recolour(p, s.color)) : out;
}

const artPartSet = new WeakSet<PathSpec>();
const artGroupOf = new WeakMap<PathSpec, { members: PathSpec[]; opacity: number }>();
const cache = new WeakMap<PathSpec, { key: string; parts: PathSpec[] }>();

/** What the art depends on. Not identity: the UI's store copies of a shape
 *  keep their identity when edited in place. The artwork itself is named by
 *  its brush id and kind; options and geometry are compared whole. */
function artKey(part: PathSpec, s: PathStrokeStyle & { art: StrokeArt }): string {
  const { shapes: _sh, ...opts } = s.art;
  void _sh;
  const { art: _a, ...stroke } = s;
  void _a;
  return JSON.stringify([part.subpaths, part.effects ?? null, part.fill ?? null, stroke, opts, s.art.shapes.length]);
}

/** Is this part one of a brush's art shapes (from `artParts`)? */
export function isArtPart(spec: PathSpec): boolean {
  return artPartSet.has(spec);
}

/** A translucent brush stroke's art shapes: drawn opaque together, then
 *  put down at the stroke's opacity, so overlaps do not show darker. */
export function artGroup(spec: PathSpec): { members: PathSpec[]; opacity: number } | undefined {
  return artGroupOf.get(spec);
}

/**
 * A single-paint part with a brush stroke, as the parts that draw it: its
 * fill (if any) under the brush's art shapes. Any other part comes back as
 * it is.
 */
export function artParts(part: PathSpec): PathSpec[] {
  const s = part.stroke;
  if (!hasArt(s)) return [part];
  const key = artKey(part, s);
  const hit = cache.get(part);
  if (hit && hit.key === key) return hit.parts;
  const { stroke: _s, fill: _f, effects: _e, appearance: _ap, ...bare } = part;
  void _s;
  void _f;
  void _e;
  void _ap;
  const out: PathSpec[] = [];
  if (part.fill) out.push({ ...part, stroke: undefined });
  const shapes = artShapes(geometryOf(part), s).map((p): PathSpec => ({
    ...bare,
    subpaths: p.subpaths,
    ...(p.fill ? { fill: p.fill } : {}),
    ...(p.stroke ? { stroke: p.stroke } : {}),
    fillRule: p.fillRule ?? 'evenodd',
  }));
  const o = Math.max(0, Math.min(1, s.opacity));
  const members = shapes;
  for (const p of members) artPartSet.add(p);
  if (o < 1 && members.length) {
    const g = { members, opacity: o };
    for (const p of members) artGroupOf.set(p, g);
  }
  out.push(...members);
  cache.set(part, { key, parts: out });
  return out;
}
