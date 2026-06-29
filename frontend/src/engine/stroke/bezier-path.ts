/**
 * bezier-path — pure cubic-bezier path geometry for the Pen / Path tool
 * (vector "object" layer kind #2, after Text). Phase 1: framework-agnostic
 * geometry only — no GL, no UI, no store. Ported from the sibling app **yappy**'s
 * production-proven path tool (`utils/types.ts`, `curve-fit.ts`,
 * `tool-handlers/pen-path-handler.ts`, `tool-handlers/selection-handler.ts`),
 * adapted to operate on the anchor model directly (we rasterize through the brush
 * engine instead of emitting SVG, so we never build SVG path-command strings).
 *
 * Anchors are in **document space**. Handles are stored as **relative offsets**
 * from their anchor; an absent handle on a side ⇒ that side is straight. A
 * `smooth` anchor keeps the two handles collinear mirrors (`in = -out`); a
 * `corner` anchor lets them move independently.
 */

export interface Pt {
  x: number;
  y: number;
}

/** One editable anchor (cf. yappy `PathAnchor`, types.ts:45-53). */
export interface PathAnchor {
  x: number;
  y: number;
  /** In-handle, relative to the anchor. Absent ⇒ straight segment into here. */
  inX?: number;
  inY?: number;
  /** Out-handle, relative to the anchor. Absent ⇒ straight segment out of here. */
  outX?: number;
  outY?: number;
  kind: 'corner' | 'smooth';
}

/** One subpath — an ordered anchor list + a closed flag (islands/holes). */
export interface Subpath {
  anchors: PathAnchor[];
  closed: boolean;
}

/** How a path's outline is stroked: a snapshot of the brush at commit time. */
export interface PathStrokeStyle {
  /** Brush preset id (the textured nib/grain comes from the preset). */
  brushId: string;
  /** Stroke size in document px. */
  size: number;
  /** Straight RGB 0..1. */
  color: [number, number, number];
  /** Stroke opacity 0..1. */
  opacity: number;
}

/** How a closed path is filled (a solid colour). Absent ⇒ no fill. */
export interface PathFillStyle {
  /** Straight RGB 0..1. */
  color: [number, number, number];
  opacity: number;
}

/**
 * A path object: one or more subpaths plus optional stroke/fill style. Plain
 * JSON (serializes like a TextSpec). The layer rasterizes it into its texture
 * for compositing while keeping the spec for re-editing (resolution-independent).
 */
export interface PathSpec {
  subpaths: Subpath[];
  stroke?: PathStrokeStyle;
  fill?: PathFillStyle;
}

// ── Cubic segment helpers ──

/** The four control points of the cubic between consecutive anchors `a`→`b`
 *  (an absent handle collapses to its endpoint, making the side straight). */
export function segmentControls(a: PathAnchor, b: PathAnchor): [Pt, Pt, Pt, Pt] {
  return [
    { x: a.x, y: a.y },
    { x: a.x + (a.outX ?? 0), y: a.y + (a.outY ?? 0) },
    { x: b.x + (b.inX ?? 0), y: b.y + (b.inY ?? 0) },
    { x: b.x, y: b.y },
  ];
}

/** True when the `a`→`b` segment carries any handle (i.e. it's curved). */
export function segmentIsCurved(a: PathAnchor, b: PathAnchor): boolean {
  return a.outX !== undefined || a.outY !== undefined || b.inX !== undefined || b.inY !== undefined;
}

/** Cubic Bézier point at parameter `t` (0..1). */
export function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Cheap length estimate (chord + control-net, averaged) — for adaptive
 *  flattening + even stamp spacing (cf. yappy path-utils length estimate). */
export function segmentLength(p0: Pt, p1: Pt, p2: Pt, p3: Pt): number {
  const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const net =
    Math.hypot(p1.x - p0.x, p1.y - p0.y) +
    Math.hypot(p2.x - p1.x, p2.y - p1.y) +
    Math.hypot(p3.x - p2.x, p3.y - p2.y);
  return (chord + net) / 2;
}

/**
 * Flatten a subpath into a polyline (document space) for the brush engine to
 * re-stroke. Each curved segment is sampled into ~`length/step` points; straight
 * segments emit just their endpoint. The brush sampler resamples to dab spacing,
 * so `step` only needs to be fine enough to capture the curve shape.
 */
export function flattenSubpath(sub: Subpath, step = 4): Pt[] {
  const A = sub.anchors;
  const n = A.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: A[0].x, y: A[0].y }];
  const out: Pt[] = [{ x: A[0].x, y: A[0].y }];
  const segCount = sub.closed ? n : n - 1;
  for (let s = 0; s < segCount; s++) {
    const a = A[s];
    const b = A[(s + 1) % n];
    const [p0, p1, p2, p3] = segmentControls(a, b);
    if (!segmentIsCurved(a, b)) {
      out.push({ x: b.x, y: b.y });
      continue;
    }
    const steps = Math.max(2, Math.min(96, Math.ceil(segmentLength(p0, p1, p2, p3) / step)));
    for (let k = 1; k <= steps; k++) out.push(cubicAt(p0, p1, p2, p3, k / steps));
  }
  return out;
}

// ── Handle constrain — the "clock method" (yappy pen-path-handler.ts:34-40) ──

/** Quantize a handle vector to the nearest 45° (12/3/6/9 o'clock + diagonals),
 *  preserving its length. Shift-while-dragging / second-finger / on-screen toggle. */
export function constrainHandleVec(dx: number, dy: number): Pt {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: dx, y: dy };
  const step = Math.PI / 4;
  const ang = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: Math.cos(ang) * len, y: Math.sin(ang) * len };
}

// ── Curvature tool fitter (yappy curve-fit.ts) ──

/** Smooth anchors (with Bézier handles) passing THROUGH `points` — a
 *  Catmull-Rom→Bézier conversion (handle length = neighbour chord / 6).
 *  `closed` wraps the tangents. Verbatim port of yappy `catmullRomAnchors`. */
export function catmullRomAnchors(points: Pt[], closed = false): PathAnchor[] {
  const n = points.length;
  if (n < 2) return points.map((p) => ({ x: p.x, y: p.y, kind: 'corner' as const }));
  const at = (i: number): Pt => {
    if (closed) return points[((i % n) + n) % n];
    return points[Math.max(0, Math.min(n - 1, i))];
  };
  const anchors: PathAnchor[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = at(i - 1);
    const next = at(i + 1);
    const tx = (next.x - prev.x) / 6;
    const ty = (next.y - prev.y) / 6;
    const isEnd = !closed && (i === 0 || i === n - 1);
    anchors.push({
      x: p.x,
      y: p.y,
      inX: -tx,
      inY: -ty,
      outX: tx,
      outY: ty,
      kind: isEnd && tx === 0 && ty === 0 ? 'corner' : 'smooth',
    });
  }
  return anchors;
}

// ── Edit ops (pure: take anchors/subpath, return a new copy) ──

/** Move anchor `i` to (x,y); its relative handles travel with it automatically. */
export function moveAnchor(anchors: PathAnchor[], i: number, x: number, y: number): PathAnchor[] {
  const out = anchors.map((p) => ({ ...p }));
  out[i] = { ...out[i], x, y };
  return out;
}

/** Set anchor `i`'s in/out handle (relative offset). A smooth anchor mirrors the
 *  partner handle (collinear, equal length) — yappy's smooth invariant. */
export function setHandle(
  anchors: PathAnchor[],
  i: number,
  side: 'in' | 'out',
  hx: number,
  hy: number,
): PathAnchor[] {
  const out = anchors.map((p) => ({ ...p }));
  const a = out[i];
  if (side === 'out') {
    a.outX = hx;
    a.outY = hy;
    if (a.kind === 'smooth') {
      a.inX = -hx;
      a.inY = -hy;
    }
  } else {
    a.inX = hx;
    a.inY = hy;
    if (a.kind === 'smooth') {
      a.outX = -hx;
      a.outY = -hy;
    }
  }
  return out;
}

/** Convert anchor `i` corner↔smooth. Smoothing derives collinear handles from
 *  the neighbour tangent (⅓ of each adjacent chord); corner-ing drops handles.
 *  Port of yappy `convertPathAnchor` (neighbours wrap modulo n). */
export function toggleAnchorKind(anchors: PathAnchor[], i: number): PathAnchor[] {
  const out = anchors.map((p) => ({ ...p }));
  const a = out[i];
  const n = out.length;
  if (a.kind === 'smooth') {
    delete a.inX;
    delete a.inY;
    delete a.outX;
    delete a.outY;
    a.kind = 'corner';
  } else {
    const prev = out[(i - 1 + n) % n];
    const next = out[(i + 1) % n];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const dOut = Math.hypot(next.x - a.x, next.y - a.y) / 3 || 20;
    const dIn = Math.hypot(a.x - prev.x, a.y - prev.y) / 3 || 20;
    a.outX = tx * dOut;
    a.outY = ty * dOut;
    a.inX = -tx * dIn;
    a.inY = -ty * dIn;
    a.kind = 'smooth';
  }
  return out;
}

/** Append an anchor to a subpath. */
export function addAnchor(sub: Subpath, anchor: PathAnchor): Subpath {
  return { ...sub, anchors: [...sub.anchors, anchor] };
}

/** Mark a subpath closed. */
export function closeSubpath(sub: Subpath): Subpath {
  return { ...sub, anchors: sub.anchors.map((p) => ({ ...p })), closed: true };
}

/** Delete anchor `i` (no-op if the subpath would drop below 2 anchors). */
export function deleteAnchor(sub: Subpath, i: number): Subpath {
  if (sub.anchors.length <= 2 || i < 0 || i >= sub.anchors.length) return sub;
  const anchors = sub.anchors.slice();
  anchors.splice(i, 1);
  return { ...sub, anchors };
}

/** Nearest segment + parameter `t` to a document point, or null beyond `tol`.
 *  Port of yappy `findClosestPathSegment` (single subpath, doc space). */
export function closestSegment(
  sub: Subpath,
  x: number,
  y: number,
  tol: number,
): { seg: number; t: number; dist: number } | null {
  const A = sub.anchors;
  const n = A.length;
  if (n < 2) return null;
  const segCount = sub.closed ? n : n - 1;
  const N = 24;
  let best: { seg: number; t: number; dist: number } | null = null;
  for (let s = 0; s < segCount; s++) {
    const [p0, p1, p2, p3] = segmentControls(A[s], A[(s + 1) % n]);
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const p = cubicAt(p0, p1, p2, p3, t);
      const d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.dist) best = { seg: s, t, dist: d };
    }
  }
  return best && best.dist <= tol ? best : null;
}

/** Insert an anchor on segment `seg` at parameter `t`, preserving the curve via
 *  a de Casteljau split (straight segments stay straight as a corner anchor).
 *  Port of yappy `insertPathAnchorAt`. */
export function insertAnchorAtSegment(sub: Subpath, seg: number, t: number): Subpath {
  const anchors = sub.anchors.map((p) => ({ ...p }));
  const n = anchors.length;
  const a = anchors[seg];
  const b = anchors[(seg + 1) % n];
  const lerp = (px: number, py: number, qx: number, qy: number): Pt => ({
    x: px + (qx - px) * t,
    y: py + (qy - py) * t,
  });
  let na: PathAnchor;
  if (!segmentIsCurved(a, b)) {
    const m = lerp(a.x, a.y, b.x, b.y);
    na = { x: m.x, y: m.y, kind: 'corner' };
  } else {
    const [p0, p1, p2, p3] = segmentControls(a, b);
    const A1 = lerp(p0.x, p0.y, p1.x, p1.y);
    const B1 = lerp(p1.x, p1.y, p2.x, p2.y);
    const C1 = lerp(p2.x, p2.y, p3.x, p3.y);
    const D1 = lerp(A1.x, A1.y, B1.x, B1.y);
    const E1 = lerp(B1.x, B1.y, C1.x, C1.y);
    const F = lerp(D1.x, D1.y, E1.x, E1.y); // split point on the curve
    // Retract the neighbours' handles to the split tangents.
    a.outX = A1.x - a.x;
    a.outY = A1.y - a.y;
    b.inX = C1.x - b.x;
    b.inY = C1.y - b.y;
    na = { x: F.x, y: F.y, inX: D1.x - F.x, inY: D1.y - F.y, outX: E1.x - F.x, outY: E1.y - F.y, kind: 'smooth' };
  }
  anchors.splice(seg + 1, 0, na);
  return { ...sub, anchors };
}
