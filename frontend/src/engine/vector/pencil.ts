import type { PathAnchor, Pt, Subpath } from '../stroke/bezier-path';
import { fitCubics } from './simplify';

/**
 * pencil — a freehand drag as an editable path (the Shape tool's Pencil,
 * v0.244.0; docs/pro-vector-roadmap.md, parity phase 3). Illustrator's Pencil,
 * Inkscape's Pencil with its smoothing.
 *
 * The pointer's points are fitted with Schneider's least squares
 * (`fitCubics`, shared with Simplify) to within `tol` document px, so a hand-
 * drawn curve comes back as a handful of smooth anchors rather than hundreds
 * of corners. Sharp turns in the drawing stay sharp: a point where the
 * direction over a window of the stroke turns more than CORNER_DEG is a
 * corner, and the runs between corners are fitted on their own. A stroke that
 * ends near where it began closes. Pure, O(points).
 */

/** A turn sharper than this over the corner window is a corner, not a bend. */
export const CORNER_DEG = 60;

export interface FreehandOpts {
  /** Ends closer than this (doc px) close the path; 0 never closes. */
  closeDist?: number;
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: Pt) => Math.hypot(a.x, a.y);
function unit(a: Pt): Pt {
  const l = len(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

/** The points with near-duplicates (closer than `min`) dropped; the last kept. */
function dedupe(pts: readonly Pt[], min: number): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) >= min) out.push({ x: p.x, y: p.y });
  }
  const last = pts[pts.length - 1];
  const q = out[out.length - 1];
  if (last && q && (q.x !== last.x || q.y !== last.y) && Number.isFinite(last.x) && Number.isFinite(last.y)) out[out.length - 1] = { x: last.x, y: last.y };
  return out;
}

/** Cumulative arc length at each point. */
function arcLengths(pts: readonly Pt[]): Float64Array {
  const s = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) s[i] = s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return s;
}

/**
 * Corner indexes of an open run: where the direction from `w` behind to here
 * and from here to `w` ahead turns more than CORNER_DEG, at the sharpest point
 * of each such stretch, at least `w` apart. Two pointers: O(n).
 */
function findCorners(pts: readonly Pt[], s: Float64Array, w: number): number[] {
  const n = pts.length;
  const limit = Math.cos((CORNER_DEG * Math.PI) / 180);
  const turn: number[] = new Array(n).fill(1);
  let j = 0;
  let k = 0;
  for (let i = 1; i < n - 1; i++) {
    while (j < i && s[i] - s[j + 1] >= w) j++;
    if (k < i) k = i;
    while (k < n - 1 && s[k] - s[i] < w) k++;
    if (s[i] - s[j] < w * 0.5 || s[k] - s[i] < w * 0.5) continue; // too near an end
    const a = unit(sub(pts[i], pts[j]));
    const b = unit(sub(pts[k], pts[i]));
    turn[i] = a.x * b.x + a.y * b.y; // cos of the turn
  }
  const corners: number[] = [];
  let i = 1;
  while (i < n - 1) {
    if (turn[i] >= limit) {
      i++;
      continue;
    }
    // The sharpest point of this stretch of sharp turning.
    let best = i;
    while (i < n - 1 && turn[i] < limit) {
      if (turn[i] < turn[best]) best = i;
      i++;
    }
    if (!corners.length || s[best] - s[corners[corners.length - 1]] >= w) corners.push(best);
  }
  return corners;
}

/**
 * Unit tangent at pts[i], looking forward (`dir` 1) or backward (-1) over arc
 * length `w`: a least-squares quadratic through pts[i], q(s) = a·s + b·s², fitted
 * to the points within the window (s their arc distance). The quadratic term
 * takes up the bend, so the window can be long enough to average a hand's
 * wobble out (a chord over a few px of a jittery stroke is off by degrees, and
 * a fixed end tangent that far off forces the fit to split again and again).
 * `dir` -1 returns the tangent pointing back into the stroke, as fitCubics
 * wants for a run's end.
 */
function tangentAt(pts: readonly Pt[], s: Float64Array, i: number, dir: 1 | -1, w: number): Pt {
  let s2 = 0, s3 = 0, s4 = 0, xs = 0, ys = 0, xs2 = 0, ys2 = 0;
  let k = i + dir;
  let far = i;
  for (; k >= 0 && k < pts.length; k += dir) {
    const d = Math.abs(s[k] - s[i]);
    if (d > w) break;
    const dx = pts[k].x - pts[i].x;
    const dy = pts[k].y - pts[i].y;
    const d2 = d * d;
    s2 += d2;
    s3 += d2 * d;
    s4 += d2 * d2;
    xs += dx * d;
    ys += dy * d;
    xs2 += dx * d2;
    ys2 += dy * d2;
    far = k;
  }
  const det = s2 * s4 - s3 * s3;
  if (far === i) {
    const j = Math.max(0, Math.min(pts.length - 1, i + dir));
    return unit(sub(pts[j], pts[i]));
  }
  if (Math.abs(det) < 1e-12 * Math.max(1, s4 * s2)) return unit(sub(pts[far], pts[i]));
  // a = (Σd·s · Σs⁴ − Σd·s² · Σs³) / det, per coordinate.
  return unit({ x: (xs * s4 - xs2 * s3) / det, y: (ys * s4 - ys2 * s3) / det });
}

/**
 * The run with its wobble averaged out: each interior point becomes the mean
 * of the points within arc distance `h` of it (two passes, close to a
 * Gaussian), the ends pinned. fitCubics takes the tangent at a split from the
 * split point's two neighbours, which on a hand-drawn line is off by tens of
 * degrees and makes every later piece split again; smoothed, a 4 000 px wavy
 * stroke fits in ~40 anchors instead of ~300. A curve of radius R shrinks by
 * about h²/(6R): 0.005 px for h = 1.5, R = 80. O(n) with prefix sums.
 */
function smoothRun(run: Pt[], h: number): Pt[] {
  let cur = run;
  for (let pass = 0; pass < 2; pass++) {
    const n = cur.length;
    if (n < 3) return cur;
    const s = arcLengths(cur);
    const px = new Float64Array(n + 1);
    const py = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      px[i + 1] = px[i] + cur[i].x;
      py[i + 1] = py[i] + cur[i].y;
    }
    const out: Pt[] = [cur[0]];
    let lo = 0;
    let hi = 0;
    for (let i = 1; i < n - 1; i++) {
      while (s[i] - s[lo] > h) lo++;
      if (hi < i) hi = i;
      while (hi + 1 < n && s[hi + 1] - s[i] <= h) hi++;
      // Symmetric about i, so a point near an end is not dragged inward.
      const r = Math.min(i - lo, hi - i);
      const a = i - r;
      const b = i + r;
      const m = b - a + 1;
      out.push({ x: (px[b + 1] - px[a]) / m, y: (py[b + 1] - py[a]) / m });
    }
    out.push(cur[n - 1]);
    cur = out;
  }
  return cur;
}

/** The tangent window for a run of arc length `runLen`: long enough to
 *  average out wobble, at most half the run. */
const windowFor = (runLen: number, t: number, w: number) => Math.max(w, Math.min(runLen * 0.5, 40 * t));

/** Cubics → anchors: the first is `firstKind`, joins between cubics smooth. */
function anchorsOf(cubics: [Pt, Pt, Pt, Pt][], firstKind: 'corner' | 'smooth'): { anchors: PathAnchor[]; endIn: Pt } {
  const anchors: PathAnchor[] = cubics.map(([p0, p1], k) => {
    const a: PathAnchor = { x: p0.x, y: p0.y, kind: k === 0 ? firstKind : 'smooth', outX: p1.x - p0.x, outY: p1.y - p0.y };
    if (k > 0) {
      const q2 = cubics[k - 1][2];
      a.inX = q2.x - p0.x;
      a.inY = q2.y - p0.y;
    }
    return a;
  });
  const last = cubics[cubics.length - 1];
  return { anchors, endIn: { x: last[2].x - last[3].x, y: last[2].y - last[3].y } };
}

/**
 * A freehand stroke (document px, in drawing order) as one subpath fitted to
 * within `tol` px, or null for a tap (shorter than twice `tol`, or fewer than
 * two distinct points).
 */
export function fitFreehand(raw: readonly Pt[], tol: number, opts: FreehandOpts = {}): Subpath | null {
  const t = Math.max(0.05, tol);
  let pts = dedupe(raw, t * 0.25);
  if (pts.length < 2) return null;
  let s = arcLengths(pts);
  const total = s[s.length - 1];
  if (total < 2 * t) return null;
  const w = Math.max(3 * t, 2);
  const closeDist = opts.closeDist ?? 0;
  const ends = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  const closed = closeDist > 0 && ends <= closeDist && total > 4 * closeDist && pts.length >= 4;

  if (!closed) {
    const corners = findCorners(pts, s, w);
    const cuts = [0, ...corners, pts.length - 1];
    const anchors: PathAnchor[] = [];
    let pendingIn: Pt | null = null;
    for (let c = 0; c + 1 < cuts.length; c++) {
      const a = cuts[c];
      const b = cuts[c + 1];
      const run = smoothRun(pts.slice(a, b + 1), t);
      const rs = arcLengths(run);
      const runW = windowFor(rs[rs.length - 1] - rs[0], t, w);
      const t1 = tangentAt(run, rs, 0, 1, runW);
      const t2 = tangentAt(run, rs, run.length - 1, -1, runW);
      const through = (i: number) => unit(sub(tangentAt(run, rs, i, 1, runW), tangentAt(run, rs, i, -1, runW)));
      const { anchors: part, endIn } = anchorsOf(fitCubics(run, t, t1, t2, through), 'corner');
      if (pendingIn) {
        part[0].inX = pendingIn.x;
        part[0].inY = pendingIn.y;
      }
      if (c === 0) part[0].kind = 'corner';
      anchors.push(...part);
      pendingIn = endIn;
    }
    const end = pts[pts.length - 1];
    const lastA: PathAnchor = { x: end.x, y: end.y, kind: 'corner' };
    if (pendingIn) {
      lastA.inX = pendingIn.x;
      lastA.inY = pendingIn.y;
    }
    anchors.push(lastA);
    return { closed: false, anchors };
  }

  // Closed: the ends meet. Drop the stretch that doubles back over the start,
  // then find corners on the loop by looking across the seam (the run walked
  // twice), and start the loop at a corner, or anywhere when there is none.
  pts = pts.slice(0, -1);
  while (pts.length > 3 && Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y) < t * 0.5) pts.pop();
  const n = pts.length;
  const twice = [...pts, ...pts, pts[0]];
  const s2 = arcLengths(twice);
  const cs = findCorners(twice, s2, w)
    .filter((i) => i >= Math.floor(n / 2) && i < Math.floor(n / 2) + n)
    .map((i) => i % n);
  const loopCorners = [...new Set(cs)].sort((a, b) => a - b);
  const start = loopCorners.length ? loopCorners[0] : 0;
  const ring = [...pts.slice(start), ...pts.slice(0, start), pts[start]];
  const rs = arcLengths(ring);
  // Cut points on the ring: its corners, or (none) two opposite points so
  // each run is an open curve with a shared smooth tangent at the cuts.
  let cuts: number[];
  let smoothCuts = false;
  if (loopCorners.length) cuts = [...loopCorners.map((c) => (c - start + n) % n), n];
  else {
    smoothCuts = true;
    cuts = [0, Math.floor(n / 2), n];
  }
  cuts = [...new Set(cuts)].sort((a, b) => a - b);
  const loopW = windowFor(rs[rs.length - 1] / 2, t, w);
  const tanThrough = (i: number): Pt => {
    // A smooth cut: the tangent looking ahead and (reversed) looking back,
    // averaged.
    const back = tangentAt(ring, rs, i === 0 ? n : i, -1, loopW);
    const fwd = tangentAt(ring, rs, i === n ? 0 : i, 1, loopW);
    return unit(sub(fwd, back));
  };
  const anchors: PathAnchor[] = [];
  let pendingIn: Pt | null = null;
  for (let c = 0; c + 1 < cuts.length; c++) {
    const a = cuts[c];
    const b = cuts[c + 1];
    const run = smoothRun(ring.slice(a, b + 1), t);
    if (run.length < 2) continue;
    const runS = arcLengths(run);
    const runW = windowFor(runS[runS.length - 1] - runS[0], t, w);
    let t1: Pt;
    let t2: Pt;
    if (smoothCuts) {
      t1 = tanThrough(a);
      const tb = tanThrough(b);
      t2 = { x: -tb.x, y: -tb.y };
    } else {
      t1 = tangentAt(run, runS, 0, 1, runW);
      t2 = tangentAt(run, runS, run.length - 1, -1, runW);
    }
    const through = (i: number) => unit(sub(tangentAt(run, runS, i, 1, runW), tangentAt(run, runS, i, -1, runW)));
    const { anchors: part, endIn } = anchorsOf(fitCubics(run, t, t1, t2, through), smoothCuts ? 'smooth' : 'corner');
    if (pendingIn) {
      part[0].inX = pendingIn.x;
      part[0].inY = pendingIn.y;
    }
    anchors.push(...part);
    pendingIn = endIn;
  }
  if (pendingIn && anchors.length) {
    anchors[0].inX = pendingIn.x;
    anchors[0].inY = pendingIn.y;
  }
  return anchors.length >= 2 ? { closed: true, anchors } : null;
}
