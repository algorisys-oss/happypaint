import { bakeCorners } from './live-corners';
import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { cubicAt, segmentControls, segmentIsCurved, segmentLength } from '../stroke/bezier-path';

/**
 * simplify — Simplify for vector shapes (Path ▾ ▸ Simplify…, v0.242.0;
 * docs/pro-vector-roadmap.md, parity phase 1).
 *
 * Fewer anchors, same outline, within a distance tolerance:
 *
 * 1. Split each subpath at its real corners: anchors where the curve arriving
 *    and the curve leaving point different ways (more than CORNER_DEG). They
 *    are kept exactly, as Illustrator and Inkscape keep them.
 * 2. Flatten each run between corners to a polyline.
 * 3. Fit the fewest cubics that stay within `tolerance` of the polyline:
 *    Schneider's algorithm ("An Algorithm for Automatically Fitting Digitized
 *    Curves", Graphics Gems, 1990), the one Inkscape uses. Fit, measure the
 *    worst point, refine the parameters by Newton steps if close, else split
 *    at the worst point with a shared tangent so the join stays smooth.
 *
 * Never returns more anchors than a subpath had: where the fit cannot beat
 * the original, the subpath is kept as it was. `fitCubics` is reused by the
 * Pencil (phase 3) and Image Trace (phase 7).
 *
 * Cost: O(n log n) in the flattened points for a typical run, iterative (no
 * recursion depth). 20 000 anchors simplify in well under 100 ms (tested).
 */

/** An anchor where the tangent turns more than this is a corner, kept as is. */
export const CORNER_DEG = 10;
/** Newton reparameterization passes before splitting (Schneider uses 4). */
const MAX_ITER = 4;
/** Refine only when the worst squared error is within this factor of the
 *  squared tolerance (worst error < 64 × tolerance); a fit further off splits
 *  straight away. Schneider used 4. Measured on a 20 000-point loop
 *  (2026-12-14): band 4 took 122 ms and left 149 anchors, always refining
 *  148 ms / 110, this band ~65 ms / 98 — refining a near miss saves a split,
 *  and a split costs a fit of both halves. It also lets points sampled from
 *  one cubic come back as one cubic. */
const ITER_BAND = 4096;

type Cubic = [Pt, Pt, Pt, Pt];

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Pt, s: number): Pt => ({ x: a.x * s, y: a.y * s });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const len = (a: Pt) => Math.hypot(a.x, a.y);
function unit(a: Pt): Pt {
  const l = len(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

/** Cubic derivative at t. */
function deriv(c: Cubic, t: number): Pt {
  const mt = 1 - t;
  const a = scale(sub(c[1], c[0]), 3 * mt * mt);
  const b = scale(sub(c[2], c[1]), 6 * mt * t);
  const d = scale(sub(c[3], c[2]), 3 * t * t);
  return add(add(a, b), d);
}
/** Cubic second derivative at t. */
function deriv2(c: Cubic, t: number): Pt {
  const a = scale(add(sub(c[2], scale(c[1], 2)), c[0]), 6 * (1 - t));
  const b = scale(add(sub(c[3], scale(c[2], 2)), c[1]), 6 * t);
  return add(a, b);
}

/** Least-squares cubic through pts[first..last] with fixed end tangents. */
function generateBezier(pts: Pt[], first: number, last: number, u: Float64Array, t1: Pt, t2: Pt): Cubic {
  const p0 = pts[first];
  const p3 = pts[last];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < u.length; i++) {
    const t = u[i];
    const mt = 1 - t;
    const b0 = mt * mt * mt, b1 = 3 * t * mt * mt, b2 = 3 * t * t * mt, b3 = t * t * t;
    const a1x = t1.x * b1, a1y = t1.y * b1;
    const a2x = t2.x * b2, a2y = t2.y * b2;
    c00 += a1x * a1x + a1y * a1y;
    c01 += a1x * a2x + a1y * a2y;
    c11 += a2x * a2x + a2y * a2y;
    const p = pts[first + i];
    const tx = p.x - (p0.x * (b0 + b1) + p3.x * (b2 + b3));
    const ty = p.y - (p0.y * (b0 + b1) + p3.y * (b2 + b3));
    x0 += a1x * tx + a1y * ty;
    x1 += a2x * tx + a2y * ty;
  }
  const det = c00 * c11 - c01 * c01;
  let al = 0, ar = 0;
  if (Math.abs(det) > 1e-12) {
    al = (x0 * c11 - x1 * c01) / det;
    ar = (c00 * x1 - c01 * x0) / det;
  }
  const segLen = len(sub(p3, p0));
  const eps = 1e-6 * segLen;
  // Wilson's heuristic (Schneider's fallback): a non-positive or tiny alpha
  // means the least-squares answer is unusable — use a third of the chord.
  if (al < eps || ar < eps) al = ar = segLen / 3;
  return [p0, add(p0, scale(t1, al)), add(p3, scale(t2, ar)), p3];
}

/** Worst squared distance from pts to the curve at their parameters, and where. */
function maxError(pts: Pt[], first: number, last: number, c: Cubic, u: Float64Array): { err: number; at: number } {
  let err = 0;
  let at = Math.floor((first + last) / 2);
  for (let i = 1; i < u.length - 1; i++) {
    const p = cubicAt(c[0], c[1], c[2], c[3], u[i]);
    const d = (p.x - pts[first + i].x) ** 2 + (p.y - pts[first + i].y) ** 2;
    if (d >= err) {
      err = d;
      at = first + i;
    }
  }
  return { err, at };
}

function chordParams(pts: Pt[], first: number, last: number): Float64Array {
  const u = new Float64Array(last - first + 1);
  for (let i = first + 1; i <= last; i++) u[i - first] = u[i - first - 1] + len(sub(pts[i], pts[i - 1]));
  const total = u[u.length - 1];
  if (total > 0) for (let i = 1; i < u.length; i++) u[i] /= total;
  return u;
}

/** One Newton–Raphson step per point toward its nearest spot on the curve. */
function reparameterize(pts: Pt[], first: number, c: Cubic, u: Float64Array): Float64Array {
  const out = new Float64Array(u.length);
  for (let i = 0; i < u.length; i++) {
    const t = u[i];
    const d = sub(cubicAt(c[0], c[1], c[2], c[3], t), pts[first + i]);
    const q1 = deriv(c, t);
    const q2 = deriv2(c, t);
    const num = dot(d, q1);
    const den = dot(q1, q1) + dot(d, q2);
    const nt = Math.abs(den) > 1e-12 ? t - num / den : t;
    out[i] = Math.max(0, Math.min(1, nt));
  }
  return out;
}

/**
 * Fit cubics to a polyline within `tolerance` (doc px). `t1` is the unit
 * tangent leaving pts[0], `t2` the unit tangent leaving pts[last] backwards
 * (pointing into the run). Absent tangents are taken from the polyline.
 */
export function fitCubics(
  pts: Pt[],
  tolerance: number,
  t1?: Pt,
  t2?: Pt,
  /** The unit tangent through pts[i] where the fit splits (pointing forward).
   *  Absent: from the two neighbours, which suits clean input (Simplify); a
   *  hand-drawn stroke wants a wider estimate (the Pencil, v0.244.0). */
  splitTangent?: (i: number) => Pt,
): Cubic[] {
  const n = pts.length;
  if (n < 2) return [];
  const tol2 = Math.max(1e-6, tolerance) ** 2;
  const lt = t1 && len(t1) > 0 ? t1 : unit(sub(pts[1], pts[0]));
  const rt = t2 && len(t2) > 0 ? t2 : unit(sub(pts[n - 2], pts[n - 1]));
  const out: Cubic[] = [];
  // Explicit stack, last pushed = leftmost piece, so output stays in order.
  const stack: [number, number, Pt, Pt][] = [[0, n - 1, lt, rt]];
  while (stack.length) {
    const [first, last, ta, tb] = stack.pop()!;
    if (last - first === 1) {
      const d = len(sub(pts[last], pts[first])) / 3;
      out.push([pts[first], add(pts[first], scale(ta, d)), add(pts[last], scale(tb, d)), pts[last]]);
      continue;
    }
    let u = chordParams(pts, first, last);
    let c = generateBezier(pts, first, last, u, ta, tb);
    let { err, at } = maxError(pts, first, last, c, u);
    // Always refine before splitting: a split costs an anchor, a Newton pass
    // costs O(n) and often makes the split unnecessary.
    if (err > tol2 && err < tol2 * ITER_BAND) {
      for (let k = 0; k < MAX_ITER && err > tol2; k++) {
        u = reparameterize(pts, first, c, u);
        c = generateBezier(pts, first, last, u, ta, tb);
        ({ err, at } = maxError(pts, first, last, c, u));
      }
    }
    if (err <= tol2) {
      out.push(c);
      continue;
    }
    // Split at the worst point, sharing a tangent so the join is smooth.
    const split = Math.max(first + 1, Math.min(last - 1, at));
    let tc = splitTangent ? scale(splitTangent(split), -1) : unit(sub(pts[split - 1], pts[split + 1]));
    if (len(tc) === 0) tc = unit(sub(pts[split - 1], pts[split]));
    stack.push([split, last, scale(tc, -1), tb]);
    stack.push([first, split, ta, tc]);
  }
  return out;
}

/** Unit tangent leaving anchor `a` along segment a→b. */
function outTangent(a: PathAnchor, b: PathAnchor): Pt {
  const [p0, p1, p2, p3] = segmentControls(a, b);
  for (const q of [p1, p2, p3]) {
    const v = sub(q, p0);
    if (len(v) > 1e-9) return unit(v);
  }
  return { x: 0, y: 0 };
}
/** Unit tangent arriving at anchor `b` along a→b, pointing backwards (into the segment). */
function inTangent(a: PathAnchor, b: PathAnchor): Pt {
  const [p0, p1, p2, p3] = segmentControls(a, b);
  for (const q of [p2, p1, p0]) {
    const v = sub(q, p3);
    if (len(v) > 1e-9) return unit(v);
  }
  return { x: 0, y: 0 };
}

/** Is anchor i of the subpath a corner (tangent break)? Ends of an open path always are. */
export function isCornerAnchor(sp: Subpath, i: number): boolean {
  const A = sp.anchors;
  const n = A.length;
  if (!sp.closed && (i === 0 || i === n - 1)) return true;
  const back = inTangent(A[(i - 1 + n) % n], A[i]);
  const fwd = outTangent(A[i], A[(i + 1) % n]);
  if (len(back) === 0 || len(fwd) === 0) return true;
  // Smooth when leaving is the exact opposite of arriving-backwards.
  const c = Math.max(-1, Math.min(1, -dot(back, fwd)));
  return (Math.acos(c) * 180) / Math.PI > CORNER_DEG;
}

/** Flatten segments [from, from+count) of the subpath to points (shared joints once). */
function flattenRun(A: PathAnchor[], from: number, count: number, step: number): Pt[] {
  const n = A.length;
  const out: Pt[] = [{ x: A[from % n].x, y: A[from % n].y }];
  for (let s = 0; s < count; s++) {
    const a = A[(from + s) % n];
    const b = A[(from + s + 1) % n];
    if (!segmentIsCurved(a, b)) {
      out.push({ x: b.x, y: b.y });
      continue;
    }
    const [p0, p1, p2, p3] = segmentControls(a, b);
    const k = Math.max(2, Math.min(256, Math.ceil(segmentLength(p0, p1, p2, p3) / step)));
    for (let j = 1; j <= k; j++) out.push(cubicAt(p0, p1, p2, p3, j / k));
  }
  // Drop repeated points: they carry no shape and break the parameterization.
  const clean: Pt[] = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const p = out[i];
    const q = clean[clean.length - 1];
    if (Math.abs(p.x - q.x) > 1e-7 || Math.abs(p.y - q.y) > 1e-7) clean.push(p);
  }
  return clean;
}

/** A cubic whose handles lie on its chord (within 0.01 px) is a straight line. */
function isStraight(c: Cubic): boolean {
  const d = sub(c[3], c[0]);
  const L = len(d);
  if (L < 1e-9) return false;
  const off = (q: Pt) => Math.abs((q.x - c[0].x) * d.y - (q.y - c[0].y) * d.x) / L;
  const along = (q: Pt) => dot(sub(q, c[0]), d) / (L * L);
  return off(c[1]) < 0.01 && off(c[2]) < 0.01 && along(c[1]) >= 0 && along(c[1]) <= 1 && along(c[2]) >= 0 && along(c[2]) <= 1;
}

/** One output segment: straight (no handles) or a cubic. `kind` is the start anchor's. */
interface Seg {
  c: Cubic;
  straight: boolean;
  kind: PathAnchor['kind'];
}

/** Simplify one subpath; returns the original object when nothing is gained. */
export function simplifySubpath(sp: Subpath, tolerance: number): Subpath {
  const A = sp.anchors;
  const n = A.length;
  if (n < 3) return sp;
  const corners: number[] = [];
  for (let i = 0; i < n; i++) if (isCornerAnchor(sp, i)) corners.push(i);
  // A closed loop with no corner: cut it into quarters at anchors, fitted as
  // four runs (one cubic cannot close on itself, and fewer than four anchors
  // make a loop that is miserable to edit — an ellipse has four); the joins
  // stay smooth because every run is fitted to the anchors' own tangents.
  const breaks =
    sp.closed && corners.length === 0 ? [...new Set([0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4)])] : corners;
  const runs: { from: number; count: number }[] = [];
  if (sp.closed) {
    for (let k = 0; k < breaks.length; k++) {
      const to = k + 1 < breaks.length ? breaks[k + 1] : breaks[0] + n;
      runs.push({ from: breaks[k], count: to - breaks[k] });
    }
  } else {
    for (let k = 0; k + 1 < breaks.length; k++) runs.push({ from: breaks[k], count: breaks[k + 1] - breaks[k] });
  }
  const step = Math.max(0.5, Math.min(4, tolerance));
  const segs: Seg[] = [];
  for (const r of runs) {
    const at = (k: number) => A[(r.from + k) % n];
    let cubics: Cubic[] | null = null;
    if (r.count > 1) {
      const pts = flattenRun(A, r.from, r.count, step);
      if (pts.length >= 2) cubics = fitCubics(pts, tolerance, outTangent(at(0), at(1)), inTangent(at(r.count - 1), at(r.count)));
    }
    if (!cubics || cubics.length >= r.count) {
      // No gain: the run's own segments, exactly.
      for (let k = 0; k < r.count; k++) {
        const a = at(k);
        const b = at(k + 1);
        segs.push({ c: segmentControls(a, b), straight: !segmentIsCurved(a, b), kind: a.kind });
      }
      continue;
    }
    cubics.forEach((c, k) => {
      // Snap the run's ends onto the original anchors (the fit keeps them, but
      // floating-point drift must not open a gap at a corner).
      if (k === 0) c[0] = { x: at(0).x, y: at(0).y };
      if (k === cubics!.length - 1) c[3] = { x: at(r.count).x, y: at(r.count).y };
      segs.push({ c, straight: isStraight(c), kind: k === 0 ? at(0).kind : 'smooth' });
    });
  }
  const total = sp.closed ? segs.length : segs.length + 1;
  if (total >= n || total < 2) return sp;
  const out: PathAnchor[] = segs.map((g) => {
    const a: PathAnchor = { x: g.c[0].x, y: g.c[0].y, kind: g.kind };
    if (!g.straight) {
      a.outX = g.c[1].x - g.c[0].x;
      a.outY = g.c[1].y - g.c[0].y;
    }
    return a;
  });
  if (!sp.closed) {
    const last = A[n - 1];
    out.push({ x: last.x, y: last.y, kind: last.kind });
  }
  // In-handles come from the segment arriving at each anchor.
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    const target = out[(i + 1) % out.length];
    if (!g.straight) {
      target.inX = g.c[2].x - g.c[3].x;
      target.inY = g.c[2].y - g.c[3].y;
    }
  }
  // An open path's first anchor keeps the in-handle it had (it draws nothing).
  if (!sp.closed && A[0].inX !== undefined) {
    out[0].inX = A[0].inX;
    out[0].inY = A[0].inY;
  }
  return { closed: sp.closed, anchors: out };
}

/** Simplify a shape: every subpath, style untouched. Same object if nothing changed. */
export function simplifySpec(spec: PathSpec, tolerance: number): PathSpec {
  spec = bakeCorners(spec); // live corners become real points first (v0.247.0)
  let changed = false;
  const subpaths = spec.subpaths.map((sp) => {
    const s = simplifySubpath(sp, tolerance);
    if (s !== sp) changed = true;
    return s;
  });
  if (!changed) return spec;
  // New geometry no longer matches the symbol master: the shape leaves its
  // instance, as Offset Path and Outline Stroke do. Its id (a type-on-path
  // link) stays — it is the same shape, edited.
  const { symbol: _link, ...rest } = spec;
  void _link;
  return { ...rest, subpaths };
}

/** Total anchors in a shape (for the "N → M points" notice). */
export function anchorCount(spec: PathSpec): number {
  return spec.subpaths.reduce((s, sp) => s + sp.anchors.length, 0);
}
