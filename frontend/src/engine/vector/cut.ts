import { bakeCorners } from './live-corners';
import { cubicAt, segmentControls, type PathAnchor, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { unlinkSymbol } from './join';
import { clipMultiPolys, multiPolyToSubpaths, specArea, styled, type MultiPoly, type Ring } from './pathfinder';

/**
 * cut — Scissors and Knife for vector shapes (Select Shape's Cut mode,
 * v0.243.0; docs/pro-vector-roadmap.md, parity phase 2).
 *
 * Scissors cuts a path where you click, on the real outline — inside a curve
 * too, split exactly by de Casteljau, so nothing moves. A closed path opens
 * there; an open one becomes two (two objects, or two subpaths of a compound
 * shape). Ported in spirit from yappydraw's `utils/path-cut.ts` (same author).
 *
 * Knife cuts closed shapes along a drag. The drag is a polyline; a hair-thin
 * band around it (KNIFE_GAP wide) is subtracted from the shape's area, so the
 * pieces on either side come apart and each becomes its own object with the
 * shape's style. A drag that does not cross a shape all the way leaves it
 * alone (Illustrator's rule), rather than notching it. Like Divide, the cut
 * pieces are flattened and refitted (`multiPolyToSubpaths`). Pure.
 */

/** Where on a shape's outline a point lands. */
export interface PathLocation {
  sub: number;
  seg: number;
  /** Parameter along the segment's cubic, 0..1. */
  t: number;
  /** Distance from the query point to the outline. */
  dist: number;
  x: number;
  y: number;
}

const COARSE = 24;
const PHI = (Math.sqrt(5) - 1) / 2;

/**
 * The point of `spec`'s outline nearest `p`, within `tol`, or null. A coarse
 * scan per segment, then golden-section refinement inside the best cell (the
 * distance along a cubic has no two minima inside one cell), so the cut lands
 * under the pointer rather than on the nearest 1/24th of a segment.
 */
export function locateOnSpec(spec: PathSpec, p: Pt, tol: number): PathLocation | null {
  spec = bakeCorners(spec); // cut the outline as drawn (live corners, v0.247.0)
  let best: PathLocation | null = null;
  spec.subpaths.forEach((sp, s) => {
    const A = sp.anchors;
    const n = A.length;
    const segs = n < 2 ? 0 : sp.closed ? n : n - 1;
    for (let g = 0; g < segs; g++) {
      const [p0, p1, p2, p3] = segmentControls(A[g], A[(g + 1) % n]);
      // Cheap reject: the control hull is farther than tol (and the best).
      const lim = Math.min(tol, best?.dist ?? Infinity);
      const minX = Math.min(p0.x, p1.x, p2.x, p3.x) - lim;
      const maxX = Math.max(p0.x, p1.x, p2.x, p3.x) + lim;
      const minY = Math.min(p0.y, p1.y, p2.y, p3.y) - lim;
      const maxY = Math.max(p0.y, p1.y, p2.y, p3.y) + lim;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const distAt = (t: number) => {
        const q = cubicAt(p0, p1, p2, p3, t);
        return Math.hypot(q.x - p.x, q.y - p.y);
      };
      let bt = 0;
      let bd = Infinity;
      for (let k = 0; k <= COARSE; k++) {
        const d = distAt(k / COARSE);
        if (d < bd) {
          bd = d;
          bt = k / COARSE;
        }
      }
      let lo = Math.max(0, bt - 1 / COARSE);
      let hi = Math.min(1, bt + 1 / COARSE);
      let c = hi - PHI * (hi - lo);
      let d = lo + PHI * (hi - lo);
      let fc = distAt(c);
      let fd = distAt(d);
      for (let i = 0; i < 30 && hi - lo > 1e-9; i++) {
        if (fc < fd) {
          hi = d;
          d = c;
          fd = fc;
          c = hi - PHI * (hi - lo);
          fc = distAt(c);
        } else {
          lo = c;
          c = d;
          fc = fd;
          d = lo + PHI * (hi - lo);
          fd = distAt(d);
        }
      }
      let t = (lo + hi) / 2;
      let dist = distAt(t);
      // The ends of the cell may beat the interior (a minimum at t = 0 or 1).
      if (bd < dist) {
        t = bt;
        dist = bd;
      }
      if (dist <= tol && (!best || dist < best.dist)) {
        const q = cubicAt(p0, p1, p2, p3, t);
        best = { sub: s, seg: g, t, dist, x: q.x, y: q.y };
      }
    }
  });
  return best;
}

/** Cuts within this parameter distance of an anchor cut at the anchor. */
const T_EPS = 1e-4;

const copy = (a: PathAnchor): PathAnchor => ({ ...a });
const noIn = (a: PathAnchor): PathAnchor => {
  const { inX: _x, inY: _y, ...r } = a;
  void _x;
  void _y;
  return r;
};
const noOut = (a: PathAnchor): PathAnchor => {
  const { outX: _x, outY: _y, ...r } = a;
  void _x;
  void _y;
  return r;
};

/** The anchors with one split in segment `seg` at `t`; and where the cut is. */
function splitAt(anchors: readonly PathAnchor[], seg: number, t: number): { A: PathAnchor[]; k: number } {
  const A = anchors.map(copy);
  const n = A.length;
  if (t <= T_EPS) return { A, k: seg };
  if (t >= 1 - T_EPS) return { A, k: (seg + 1) % n };
  const a = A[seg];
  const b = A[(seg + 1) % n];
  const curved = a.outX !== undefined || b.inX !== undefined;
  const lerp = (p: Pt, q: Pt): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  let mid: PathAnchor;
  if (!curved) {
    // A straight segment's cubic has its handles collapsed onto the ends, so
    // the point at parameter t is 3t² − 2t³ of the way along, not t.
    const u = t * t * (3 - 2 * t);
    mid = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, kind: 'corner' };
  } else {
    const [p0, p1, p2, p3] = segmentControls(a, b);
    const P = lerp(p0, p1);
    const Q = lerp(p1, p2);
    const R = lerp(p2, p3);
    const S = lerp(P, Q);
    const T = lerp(Q, R);
    const F = lerp(S, T);
    A[seg] = { ...a, outX: P.x - a.x, outY: P.y - a.y };
    const bi = (seg + 1) % n;
    A[bi] = { ...A[bi], inX: R.x - b.x, inY: R.y - b.y };
    mid = { x: F.x, y: F.y, inX: S.x - F.x, inY: S.y - F.y, outX: T.x - F.x, outY: T.y - F.y, kind: 'smooth' };
  }
  A.splice(seg + 1, 0, mid);
  return { A, k: seg + 1 };
}

/**
 * Scissors: `spec` cut at `loc`. A closed subpath opens there (its first and
 * last anchors are the cut point); an open one splits in two — two objects
 * when it was the shape's only subpath (the second has no id: it is a new
 * object), two subpaths otherwise. Null when the cut divides nothing (an open
 * path's very end). The result leaves any symbol instance; the first piece
 * keeps the id.
 */
export function cutSpecAt(spec: PathSpec, loc: Pick<PathLocation, 'sub' | 'seg' | 't'>): PathSpec[] | null {
  spec = bakeCorners(spec); // cut the outline as drawn (live corners, v0.247.0)
  const sp = spec.subpaths[loc.sub];
  if (!sp || sp.anchors.length < 2) return null;
  const { A, k } = splitAt(sp.anchors, loc.seg, loc.t);
  const base = unlinkSymbol(spec);
  const withSubs = (subs: Subpath[]): PathSpec => ({ ...base, subpaths: subs });
  if (sp.closed) {
    const m = A.length;
    const ring: PathAnchor[] = [];
    for (let i = 0; i <= m; i++) ring.push(copy(A[(k + i) % m]));
    ring[0] = noIn(ring[0]);
    ring[m] = noOut(ring[m]);
    return [withSubs(spec.subpaths.map((s, i) => (i === loc.sub ? { closed: false, anchors: ring } : s)))];
  }
  if (k <= 0 || k >= A.length - 1) return null;
  const first: Subpath = { closed: false, anchors: [...A.slice(0, k), noOut(A[k])] };
  const second: Subpath = { closed: false, anchors: [noIn(A[k]), ...A.slice(k + 1)].map(copy) };
  if (spec.subpaths.length === 1) {
    const { id: _id, ...noId } = base;
    void _id;
    return [withSubs([first]), { ...noId, subpaths: [second] }];
  }
  const subs = spec.subpaths.flatMap((s, i) => (i === loc.sub ? [first, second] : [s]));
  return [withSubs(subs)];
}

/** Width of the band the Knife removes, in document px: far below a pixel. */
export const KNIFE_GAP = 0.02;
/** Pieces smaller than this (px²) are float slivers, not pieces. */
const MIN_PIECE = 0.5;

/** Ramer–Douglas–Peucker: the drag thinned to what matters (`eps` px). */
export function thinPolyline(pts: readonly Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    const a = pts[lo];
    const b = pts[hi];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = lo + 1; i < hi; i++) {
      const p = pts[i];
      const d = len < 1e-12 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > eps && at > 0) {
      keep[at] = 1;
      stack.push([lo, at], [at, hi]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * The band around the cut as one multipolygon, a rectangle per segment, each
 * reaching `KNIFE_GAP / 2` past its ends so consecutive ones overlap at every
 * bend: the band covers the whole drag, so nothing joins across it.
 */
function bandAround(cut: readonly Pt[]): MultiPoly {
  const h = KNIFE_GAP / 2;
  const out: MultiPoly = [];
  for (let i = 0; i + 1 < cut.length; i++) {
    const a = cut[i];
    const b = cut[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    const ux = ((b.x - a.x) / len) * h;
    const uy = ((b.y - a.y) / len) * h;
    const ax = a.x - ux;
    const ay = a.y - uy;
    const bx = b.x + ux;
    const by = b.y + uy;
    const ring: Ring = [
      [ax - uy, ay + ux],
      [bx - uy, by + ux],
      [bx + uy, by - ux],
      [ax + uy, ay - ux],
      [ax - uy, ay + ux],
    ];
    out.push([ring]);
  }
  return out;
}

/** The outer ring's area of one polygon. */
function outerArea(poly: Ring[]): number {
  const r = poly[0];
  if (!r) return 0;
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, y0] = r[i];
    const [x1, y1] = r[(i + 1) % r.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

/** Does the cut's box meet the shape's area box? (A cheap skip.) */
function boxesMeet(mp: MultiPoly, cut: readonly Pt[]): boolean {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of cut) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  for (const poly of mp) {
    for (const [x, y] of poly[0] ?? []) if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
  }
  // The cut may lie entirely inside a big shape's outline points' box.
  let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
  for (const poly of mp) {
    for (const [x, y] of poly[0] ?? []) {
      if (x < sx0) sx0 = x;
      if (x > sx1) sx1 = x;
      if (y < sy0) sy0 = y;
      if (y > sy1) sy1 = y;
    }
  }
  return !(x1 < sx0 || x0 > sx1 || y1 < sy0 || y0 > sy1);
}

/** A shape the Knife can cut: it encloses an area (a closed path, or a filled one). */
export function knifeable(spec: PathSpec): boolean {
  return !!spec.fill || spec.subpaths.some((s) => s.closed);
}

/**
 * Knife: `spec` cut along the polyline `cut` (document px, already thinned),
 * as its pieces in paint order — or null when the cut does not divide it
 * (it misses, stops inside, or the clipping failed). Each piece is a new
 * object with the shape's style.
 */
export function knifeSpec(spec: PathSpec, cut: readonly Pt[]): PathSpec[] | null {
  spec = bakeCorners(spec); // cut the outline as drawn (live corners, v0.247.0)
  if (cut.length < 2 || !knifeable(spec)) return null;
  const areaMp = specArea(spec);
  if (!areaMp.length || !boxesMeet(areaMp, cut)) return null;
  const band = bandAround(cut);
  if (!band.length) return null;
  const before = areaMp.filter((p) => outerArea(p) >= MIN_PIECE).length;
  // One multipolygon of overlapping rectangles, not one input per rectangle:
  // polygon-clipping unions a multipolygon's parts in the same sweep, and an
  // 80-segment drag across 2 000 anchors clips in ~9 ms instead of 18–60.
  const r = clipMultiPolys('subtract', [areaMp, band]);
  if (r.failed) return null;
  const pieces = r.result.filter((p) => p[0]?.length >= 3 && outerArea(p) >= MIN_PIECE);
  if (pieces.length <= before) return null;
  const out: PathSpec[] = [];
  for (const poly of pieces) {
    const subpaths = multiPolyToSubpaths([poly]);
    if (subpaths.length) out.push(styled(spec, subpaths));
  }
  return out.length > 1 ? out : null;
}
