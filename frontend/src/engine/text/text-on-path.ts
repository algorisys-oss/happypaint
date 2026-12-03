import { cubicAt, segmentControls, segmentIsCurved, segmentLength, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';

/**
 * text-on-path — type on a path (Illustrator's Type on a Path, Inkscape's
 * Put on Path). A text object with `onPath` sets its characters one by one
 * along a curve instead of in lines: each glyph sits with its baseline on the
 * path, centred on its own arc-length position and turned to the path's
 * direction there.
 *
 * The path is stored in the text object's LOCAL frame (relative to its anchor
 * x, y and before its rotation) and in **em units** (divided by fontSizePx).
 * That choice means every transform the text tool already does just works:
 * moving changes x, y; rotating changes rotation; a corner-scale multiplies
 * fontSizePx, which scales the path with it. No transform site has to learn
 * about the path.
 *
 * Pure geometry, no canvas: the caller passes a measure function, so the
 * placement maths is testable headlessly.
 */

/** The path a text object follows. */
export interface TextPath {
  /** One subpath, LOCAL frame, em units (multiply by fontSizePx for px). */
  path: Subpath;
  /** Where the text starts, as a fraction 0..1 of the path length. */
  start?: number;
  /** Run the text the other way along the path, on its other side. */
  flip?: boolean;
  /**
   * The vector shape the path comes from (v0.228.6). While it is set, `path`
   * is derived: the engine re-derives it from the shape whenever either
   * layer renders, so editing, moving or undoing the shape moves the text.
   * `path` keeps the last derived copy, for a shape that is gone.
   */
  source?: TextPathSource;
}

/** Which shape a text on a path follows: its layer and its `PathSpec.id`. */
export interface TextPathSource {
  layer: string;
  shape: string;
}

/** A flattened path: points, cumulative arc length, total length. */
export interface Polyline {
  pts: Pt[];
  cum: number[];
  length: number;
  closed: boolean;
}

/** Flatten a subpath scaled by `scale` into an arc-length-indexed polyline. */
export function pathPolyline(sub: Subpath, scale: number, flip = false): Polyline {
  const A = sub.anchors;
  const pts: Pt[] = [];
  if (A.length) {
    const s = (p: Pt): Pt => ({ x: p.x * scale, y: p.y * scale });
    pts.push(s(A[0]));
    const segs = sub.closed ? A.length : A.length - 1;
    for (let i = 0; i < segs; i++) {
      const a = A[i];
      const b = A[(i + 1) % A.length];
      const [p0, p1, p2, p3] = segmentControls(a, b).map(s) as [Pt, Pt, Pt, Pt];
      if (!segmentIsCurved(a, b)) {
        pts.push(p3);
        continue;
      }
      const n = Math.max(4, Math.min(256, Math.ceil(segmentLength(p0, p1, p2, p3) / 1.5)));
      for (let k = 1; k <= n; k++) pts.push(cubicAt(p0, p1, p2, p3, k / n));
    }
    if (sub.closed && A.length > 1) {
      const f = pts[0];
      const l = pts[pts.length - 1];
      if (Math.hypot(f.x - l.x, f.y - l.y) > 1e-9) pts.push({ ...f });
    }
  }
  const clean = pts.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (flip) clean.reverse();
  const cum = [0];
  for (let i = 1; i < clean.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(clean[i].x - clean[i - 1].x, clean[i].y - clean[i - 1].y));
  }
  return { pts: clean, cum, length: cum[cum.length - 1] ?? 0, closed: sub.closed };
}

/** The point at arc length `s` (clamped; wrapped on a closed path). */
export function pointAtLength(poly: Polyline, s: number): Pt {
  const { pts, cum, length } = poly;
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1 || length <= 0) return { ...pts[0] };
  if (poly.closed) s = ((s % length) + length) % length;
  else s = Math.max(0, Math.min(length, s));
  // Binary search for the segment holding s.
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const t = seg > 0 ? (s - cum[lo]) / seg : 0;
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * t, y: pts[lo].y + (pts[hi].y - pts[lo].y) * t };
}

/** One glyph placed on the path, in the text's local frame. */
export interface PlacedGlyph {
  /** Index into the caller's glyph list. */
  index: number;
  /** Glyph centre on the path (its baseline midpoint). */
  x: number;
  y: number;
  /** Direction of the path there, radians. */
  angle: number;
}

/**
 * Place glyphs of the given advance widths along `poly`.
 *
 * The text runs from `start` (a 0..1 fraction of the length) to the path's
 * end; `align` positions it within that span, as it does within a line.
 * On a closed path the span is one full lap from `start`. Glyphs that fall
 * past the end are dropped — overflow is hidden, as in Illustrator.
 *
 * Each glyph turns to the chord across its own width, not the tangent at its
 * centre, so wide letters on a tight curve sit on the path rather than
 * cutting into it.
 */
export function placeGlyphs(
  widths: number[],
  poly: Polyline,
  start = 0,
  align: 'left' | 'center' | 'right' = 'left',
): PlacedGlyph[] {
  const L = poly.length;
  if (L <= 0 || poly.pts.length < 2) return [];
  const total = widths.reduce((a, b) => a + b, 0);
  const s0 = Math.max(0, Math.min(1, start)) * L;
  const end = poly.closed ? s0 + L : L;
  const span = end - s0;
  const begin = align === 'center' ? s0 + (span - total) / 2 : align === 'right' ? end - total : s0;
  const out: PlacedGlyph[] = [];
  let acc = 0;
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i];
    const s = begin + acc + w / 2;
    acc += w;
    if (s < s0 - 1e-6 || s > end + 1e-6) continue;
    if (!poly.closed && (s < 0 || s > L)) continue;
    const c = pointAtLength(poly, s);
    const h = Math.max(w / 2, 0.5);
    let a = poly.closed ? pointAtLength(poly, s - h) : pointAtLength(poly, Math.max(0, s - h));
    let b = poly.closed ? pointAtLength(poly, s + h) : pointAtLength(poly, Math.min(L, s + h));
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) {
      a = pointAtLength(poly, s - 1);
      b = pointAtLength(poly, s + 1);
    }
    out.push({ index: i, x: c.x, y: c.y, angle: Math.atan2(b.y - a.y, b.x - a.x) });
  }
  return out;
}

/** A local-space box: [lo, hi] corners. */
export interface LocalBox {
  lo: Pt;
  hi: Pt;
}

/**
 * Bounds (local frame) of placed glyphs, each a box from `ascent` above its
 * baseline to `descent` below, `w` wide, turned with its glyph. Falls back to
 * the path's own bounds when nothing is placed, so an object whose text has
 * all run off the end can still be grabbed.
 */
export function placedBounds(
  placed: PlacedGlyph[],
  widths: number[],
  sizes: number[],
  poly: Polyline,
  pad = 0,
): LocalBox | null {
  let lo = { x: Infinity, y: Infinity };
  let hi = { x: -Infinity, y: -Infinity };
  const add = (x: number, y: number) => {
    lo = { x: Math.min(lo.x, x), y: Math.min(lo.y, y) };
    hi = { x: Math.max(hi.x, x), y: Math.max(hi.y, y) };
  };
  for (const g of placed) {
    const w = widths[g.index] / 2;
    const size = sizes[g.index];
    const up = size * 0.95 + pad;
    const down = size * 0.3 + pad;
    const cos = Math.cos(g.angle);
    const sin = Math.sin(g.angle);
    for (const [lx, ly] of [[-w - pad, -up], [w + pad, -up], [w + pad, down], [-w - pad, down]]) {
      add(g.x + lx * cos - ly * sin, g.y + lx * sin + ly * cos);
    }
  }
  if (!placed.length) for (const p of poly.pts) add(p.x, p.y);
  return Number.isFinite(lo.x) ? { lo, hi } : null;
}

/**
 * Convert a document-space subpath into the local em-unit frame of a text
 * object anchored at `origin` with font size `size` (rotation 0).
 */
export function toTextPath(sub: Subpath, origin: Pt, size: number): Subpath {
  const k = 1 / (size || 1);
  return {
    closed: sub.closed,
    anchors: sub.anchors.map((a) => {
      const out = { ...a, x: (a.x - origin.x) * k, y: (a.y - origin.y) * k };
      if (a.inX !== undefined) out.inX = a.inX * k;
      if (a.inY !== undefined) out.inY = a.inY * k;
      if (a.outX !== undefined) out.outX = a.outX * k;
      if (a.outY !== undefined) out.outY = a.outY * k;
      return out;
    }),
  };
}

/** Deep copy of a TextPath. */
export function cloneTextPath(p: TextPath): TextPath {
  return {
    ...p,
    path: { closed: p.path.closed, anchors: p.path.anchors.map((a) => ({ ...a })) },
    ...(p.source ? { source: { ...p.source } } : {}),
  };
}

/** Arc length of the point on `poly` nearest to `p`. */
export function nearestLength(poly: Polyline, p: Pt): number {
  let best = Infinity;
  let at = 0;
  for (let i = 1; i < poly.pts.length; i++) {
    const a = poly.pts[i - 1];
    const b = poly.pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
    if (d < best) {
      best = d;
      at = poly.cum[i - 1] + (poly.cum[i] - poly.cum[i - 1]) * t;
    }
  }
  return at;
}

/** The parts of a text object that place its path in the document. */
export interface PathTextFrame {
  x: number;
  y: number;
  rotation: number;
  fontSizePx: number;
  onPath?: TextPath;
}

/**
 * A text object's path in DOCUMENT space, in the direction the text runs
 * (reversed when flipped, as the start fraction is measured that way), plus
 * local↔document mappings.
 */
export function docTextPath(spec: PathTextFrame): {
  poly: Polyline;
  toDoc: (p: Pt) => Pt;
  toLocal: (p: Pt) => Pt;
} | null {
  if (!spec.onPath) return null;
  const local = pathPolyline(spec.onPath.path, spec.fontSizePx, spec.onPath.flip);
  const cos = Math.cos(spec.rotation);
  const sin = Math.sin(spec.rotation);
  const toDoc = (p: Pt): Pt => ({ x: spec.x + p.x * cos - p.y * sin, y: spec.y + p.x * sin + p.y * cos });
  const toLocal = (p: Pt): Pt => {
    const dx = p.x - spec.x;
    const dy = p.y - spec.y;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  };
  return { poly: { ...local, pts: local.pts.map(toDoc) }, toDoc, toLocal };
}

/** Document point of the start marker of a text object on a path. */
export function textPathStartPoint(spec: PathTextFrame): Pt | null {
  const d = docTextPath(spec);
  if (!d || d.poly.length <= 0) return null;
  return pointAtLength(d.poly, (spec.onPath!.start ?? 0) * d.poly.length);
}

/**
 * The path a linked text object follows, from its shape: the shape's first
 * subpath with at least two points, taken into the text's local frame
 * (undo its anchor and rotation) and into ems. Null when the shape has no
 * such subpath.
 */
export function shapeToTextPath(shape: Pick<PathSpec, 'subpaths'>, frame: PathTextFrame): Subpath | null {
  const sub = shape.subpaths.find((s) => s.anchors.length >= 2);
  if (!sub) return null;
  const k = 1 / (frame.fontSizePx || 1);
  const cos = Math.cos(frame.rotation);
  const sin = Math.sin(frame.rotation);
  // Inverse rotation of a vector, then scale to ems.
  const rot = (x: number, y: number) => ({ x: (x * cos + y * sin) * k, y: (-x * sin + y * cos) * k });
  return {
    closed: sub.closed,
    anchors: sub.anchors.map((a) => {
      const p = rot(a.x - frame.x, a.y - frame.y);
      const out = { ...a, x: p.x, y: p.y };
      if (a.inX !== undefined || a.inY !== undefined) {
        const h = rot(a.inX ?? 0, a.inY ?? 0);
        out.inX = h.x;
        out.inY = h.y;
      }
      if (a.outX !== undefined || a.outY !== undefined) {
        const h = rot(a.outX ?? 0, a.outY ?? 0);
        out.outX = h.x;
        out.outY = h.y;
      }
      return out;
    }),
  };
}

/** True when two subpaths are the same to within float noise. */
export function sameSubpath(a: Subpath, b: Subpath): boolean {
  if (a.closed !== b.closed || a.anchors.length !== b.anchors.length) return false;
  const eq = (u: number | undefined, v: number | undefined) => (u === undefined ? v === undefined : v !== undefined && Math.abs(u - v) < 1e-9);
  return a.anchors.every((p, i) => {
    const q = b.anchors[i];
    return eq(p.x, q.x) && eq(p.y, q.y) && eq(p.inX, q.inX) && eq(p.inY, q.inY) && eq(p.outX, q.outX) && eq(p.outY, q.outY);
  });
}
