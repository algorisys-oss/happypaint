import { withoutRoughen } from './effects';
import { geometryOf } from './live-corners';
import polygonClipping from 'polygon-clipping';
import { segmentControls, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { refitClosedRing } from './curve-refit';

/**
 * pathfinder — Illustrator's shape modes on vector objects
 * (docs/pro-vector-roadmap.md): Unite, Minus Front, Intersect, Exclude, and
 * Divide. Ported from yappydraw (`frontend/src/utils/path-boolean.ts`, same
 * author), adapted to PathSpec.
 *
 * Polygon clipping only works on polygons, so each shape's area is flattened
 * (adaptively, to FLATTEN_TOLERANCE), the op runs through `polygon-clipping`,
 * and each result ring is refitted to Béziers with its real corners kept
 * sharp (`curve-refit.ts`), so a cut circle comes back as a few smooth
 * anchors, not forty corners. A shape's own subpaths combine even-odd (a hole
 * stays a hole), and an open subpath counts as closed, as Fill Path does.
 *
 * Which style the result takes (Illustrator's rule): Minus Front keeps the
 * backmost shape's; the others take the frontmost's. Divide gives each piece
 * the style of the frontmost shape covering it. Pure.
 */

export type PathfinderOp = 'union' | 'subtract' | 'intersect' | 'exclude' | 'divide';

export type Ring = [number, number][];
export type Poly = Ring[];
export type MultiPoly = Poly[];

/** How far a flattened curve may stray from the true one, in document px. */
const FLATTEN_TOLERANCE = 0.25;
const FLATTEN_MAX_DEPTH = 16;

/** Adaptively flatten a cubic into `out` (everything after p0). */
function flattenCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, out: Pt[], depth = 0): void {
  if (depth >= FLATTEN_MAX_DEPTH) {
    out.push(p3);
    return;
  }
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const chord = Math.hypot(dx, dy);
  let d1: number;
  let d2: number;
  if (chord < 1e-12) {
    // A loop back to the start: the chord test would read it as flat.
    d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    d2 = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  } else {
    d1 = Math.abs((p1.x - p0.x) * dy - (p1.y - p0.y) * dx) / chord;
    d2 = Math.abs((p2.x - p0.x) * dy - (p2.y - p0.y) * dx) / chord;
  }
  if (Math.max(d1, d2) <= FLATTEN_TOLERANCE) {
    out.push(p3);
    return;
  }
  const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const a1 = mid(p0, p1);
  const b1 = mid(p1, p2);
  const c1 = mid(p2, p3);
  const a2 = mid(a1, b1);
  const b2 = mid(b1, c1);
  const m = mid(a2, b2);
  flattenCubic(p0, a1, a2, m, out, depth + 1);
  flattenCubic(m, b2, c1, p3, out, depth + 1);
}

/**
 * A subpath flattened to points (curves to FLATTEN_TOLERANCE), without
 * repeating the first point at the end. `closed` as the subpath says.
 */
export function subpathPoints(sub: Subpath): { pts: Pt[]; closed: boolean } {
  const a = sub.anchors;
  if (!a.length) return { pts: [], closed: sub.closed };
  const pts: Pt[] = [{ x: a[0].x, y: a[0].y }];
  const segs = sub.closed ? a.length : a.length - 1;
  for (let i = 0; i < segs; i++) {
    const [p0, p1, p2, p3] = segmentControls(a[i], a[(i + 1) % a.length]);
    flattenCubic(p0, p1, p2, p3, pts);
  }
  const clean = pts.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (sub.closed && clean.length > 1) {
    const f = clean[0];
    const l = clean[clean.length - 1];
    if (Math.abs(f.x - l.x) < 1e-9 && Math.abs(f.y - l.y) < 1e-9) clean.pop();
  }
  return { pts: clean, closed: sub.closed };
}

/** A subpath as a closed ring (an open one is closed with a straight edge). */
export function subpathRing(sub: Subpath): Ring | null {
  const { pts } = subpathPoints(sub);
  const ring: Ring = pts.map((p) => [p.x, p.y]);
  // Drop a repeated end point; polygon-clipping closes rings itself.
  if (ring.length > 1) {
    const [fx, fy] = ring[0];
    const [lx, ly] = ring[ring.length - 1];
    if (fx === lx && fy === ly) ring.pop();
  }
  if (ring.length < 3) return null;
  // Three or more points all on one line enclose nothing.
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    area2 += x0 * y1 - x1 * y0;
  }
  return Math.abs(area2) > 1e-9 ? ring : null;
}

type ClipFn = (first: MultiPoly, ...rest: MultiPoly[]) => MultiPoly;
/* eslint-disable @typescript-eslint/no-explicit-any -- the library's Geom types are tuples we already match */
const CLIP: Record<Exclude<PathfinderOp, 'divide'>, ClipFn> = {
  union: (a, ...r) => polygonClipping.union(a as any, ...(r as any)) as MultiPoly,
  intersect: (a, ...r) => polygonClipping.intersection(a as any, ...(r as any)) as MultiPoly,
  exclude: (a, ...r) => polygonClipping.xor(a as any, ...(r as any)) as MultiPoly,
  subtract: (a, ...r) => polygonClipping.difference(a as any, ...(r as any)) as MultiPoly,
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Retry grid: 1e-6 px, far below the flattening tolerance, so the snap is invisible. */
const SNAP = 1e6;
const snapMultiPoly = (mp: MultiPoly): MultiPoly =>
  mp.map((poly) => poly.map((ring) => ring.map(([x, y]) => [Math.round(x * SNAP) / SNAP, Math.round(y * SNAP) / SNAP] as [number, number])));

/**
 * One clipping op, retried once on a snapped grid if it throws: polygon-
 * clipping can overflow its stack on nearly coincident edges (float noise on
 * duplicated, transformed shapes), and snapping fixes those. `failed` when the
 * retry throws too — the caller must say so, not report an empty result.
 */
export function clipMultiPolys(op: Exclude<PathfinderOp, 'divide'>, inputs: MultiPoly[]): { result: MultiPoly; failed: boolean } {
  if (!inputs.length) return { result: [], failed: false };
  const clip = CLIP[op];
  try {
    return { result: clip(inputs[0], ...inputs.slice(1)) || [], failed: false };
  } catch {
    try {
      const s = inputs.map(snapMultiPoly);
      return { result: clip(s[0], ...s.slice(1)) || [], failed: false };
    } catch {
      return { result: [], failed: true };
    }
  }
}

/**
 * A shape's area as a multipolygon: its subpaths combined by its fill rule —
 * even-odd (absent, the default: a nested subpath is a hole) or non-zero
 * (glyph outlines, SVG imports: overlapping contours wound the same way
 * stay filled; v0.241.8, before which they were read even-odd too).
 */
export function specArea(spec: PathSpec): MultiPoly {
  const rings = geometryOf(spec).map(subpathRing).filter((r): r is Ring => !!r);
  if (!rings.length) return [];
  if (rings.length === 1) return [[rings[0]]];
  if (spec.fillRule === 'nonzero') return nonZeroArea(rings);
  return clipMultiPolys('exclude', rings.map((r) => [[r]])).result;
}

/** Twice a ring's signed area (its winding direction is the sign). */
function signedArea2(ring: Ring): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    a += x0 * y1 - x1 * y0;
  }
  return a;
}

/**
 * The non-zero area of a set of rings, exactly. The covered plane is kept
 * as disjoint regions by winding number; each ring, with its direction as
 * ±1, moves the part of every region inside it one level up or down and
 * adds what no region covered yet at ±1. The area is every region whose
 * winding is not 0. Glyphs have a handful of levels, so this is a few clip
 * operations per contour.
 */
export function nonZeroArea(rings: Ring[]): MultiPoly {
  const levels = new Map<number, MultiPoly>();
  const put = (w: number, mp: MultiPoly) => {
    if (!mp.length) return;
    const had = levels.get(w);
    levels.set(w, had ? clipMultiPolys('union', [had, mp]).result : mp);
  };
  for (const ring of rings) {
    const s = signedArea2(ring) > 0 ? 1 : -1;
    const r: MultiPoly = [[ring]];
    const before = [...levels.entries()];
    levels.clear();
    const covered: MultiPoly[] = [];
    for (const [w, mp] of before) {
      covered.push(mp);
      put(w, clipMultiPolys('subtract', [mp, r]).result);
      put(w + s, clipMultiPolys('intersect', [mp, r]).result);
    }
    put(s, covered.length ? clipMultiPolys('subtract', [r, ...covered]).result : r);
  }
  const filled = [...levels.entries()].filter(([w]) => w !== 0).map(([, mp]) => mp);
  if (!filled.length) return [];
  return filled.length === 1 ? filled[0] : clipMultiPolys('union', filled).result;
}

export function area(mp: MultiPoly): number {
  let total = 0;
  for (const poly of mp) {
    for (const ring of poly) {
      let a = 0;
      for (let i = 0; i < ring.length; i++) {
        const [x0, y0] = ring[i];
        const [x1, y1] = ring[(i + 1) % ring.length];
        a += x0 * y1 - x1 * y0;
      }
      total += Math.abs(a) / 2;
    }
  }
  return total;
}

/** A result multipolygon as refitted closed subpaths (outer rings and holes). */
export function multiPolyToSubpaths(mp: MultiPoly): Subpath[] {
  const out: Subpath[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      let pts = ring.map(([x, y]) => ({ x, y }));
      if (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts = pts.slice(0, -1);
      if (pts.length < 3) continue;
      const anchors = refitClosedRing(pts);
      if (anchors.length >= 3) out.push({ closed: true, anchors });
    }
  }
  return out;
}

/** A style donor's stroke and fill on new geometry (deep copies). */
export function styled(donor: PathSpec, subpaths: Subpath[]): PathSpec {
  // A result is a new shape: not part of the donor's symbol instance, and
  // nothing links to it yet (no id).
  // Its contours are clean polygons with holes, so even-odd (the default)
  // fills them right whatever rule the donor had.
  // The result's outline is already roughened (v0.251.0): drop the effect.
  const { subpaths: _drop, symbol: _link, id: _id, fillRule: _rule, ...style } = JSON.parse(JSON.stringify(withoutRoughen(donor))) as PathSpec;
  void _drop;
  void _link;
  void _id;
  void _rule;
  return { ...style, subpaths };
}

/** Most shapes Divide takes: it checks every combination (2ⁿ). */
export const DIVIDE_MAX = 8;

/**
 * Run `op` over `specs` (paint order: index 0 is the backmost). Returns the
 * new objects, in paint order: one for the four shape modes (empty when the
 * result has no area — Intersect of shapes that do not touch), one per piece
 * for Divide. `failed` when the clipping could not be computed; `tooMany`
 * when Divide gets more than DIVIDE_MAX shapes.
 */
export function pathfinder(
  specs: readonly PathSpec[],
  op: PathfinderOp,
): { specs: PathSpec[]; failed: boolean; tooMany?: boolean } {
  const areas = specs.map(specArea);
  const usable = specs.map((_, i) => i).filter((i) => areas[i].length);
  if (usable.length < 2) return { specs: [], failed: false };
  if (op === 'divide') {
    const f = shapeFaces(specs);
    if (f.failed || f.tooMany) return { specs: [], failed: f.failed, tooMany: f.tooMany };
    // Paint order follows the shape each piece takes its style from.
    const out = [...f.faces]
      .sort((a, b) => a.top - b.top)
      .map((p) => ({ top: p.top, subpaths: multiPolyToSubpaths(p.region) }))
      .filter((p) => p.subpaths.length)
      .map((p) => styled(specs[p.top], p.subpaths));
    return { specs: out, failed: false };
  }
  const { result, failed } = clipMultiPolys(op, usable.map((i) => areas[i]));
  if (failed) return { specs: [], failed: true };
  const subpaths = multiPolyToSubpaths(result.filter((poly) => poly[0]?.length >= 3));
  if (!subpaths.length) return { specs: [], failed: false };
  const donor = op === 'subtract' ? specs[usable[0]] : specs[usable[usable.length - 1]];
  return { specs: [styled(donor, subpaths)], failed: false };
}

/** One piece of overlapping shapes: covered by exactly the shapes in `subset`. */
export interface ShapeFace {
  /** Indexes (into the input) of the shapes covering it, ascending. */
  subset: number[];
  /** The frontmost of them: the piece's colour. */
  top: number;
  /** Its area (one polygon, with any holes). */
  region: MultiPoly;
}

/**
 * Every piece the shapes' outlines make (Divide, Shape Builder): for every
 * non-empty subset S of the shapes, (∩ S) − (∪ the rest), split into separate
 * polygons; slivers under 0.5 px² from float noise are dropped. Up to
 * DIVIDE_MAX shapes with area (2ⁿ subsets).
 */
export function shapeFaces(specs: readonly PathSpec[]): { faces: ShapeFace[]; failed: boolean; tooMany?: boolean } {
  const areas = specs.map(specArea);
  const usable = specs.map((_, i) => i).filter((i) => areas[i].length);
  if (usable.length > DIVIDE_MAX) return { faces: [], failed: false, tooMany: true };
  const faces: ShapeFace[] = [];
  const n = usable.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const inside = usable.filter((_, k) => mask & (1 << k));
    const outside = usable.filter((_, k) => !(mask & (1 << k)));
    let region: MultiPoly = areas[inside[0]];
    if (inside.length > 1) {
      const r = clipMultiPolys('intersect', inside.map((i) => areas[i]));
      if (r.failed) return { faces: [], failed: true };
      region = r.result;
    }
    if (!region.length) continue;
    if (outside.length) {
      const r = clipMultiPolys('subtract', [region, ...outside.map((i) => areas[i])]);
      if (r.failed) return { faces: [], failed: true };
      region = r.result;
    }
    for (const poly of region) {
      if (poly[0]?.length >= 3 && area([poly]) >= 0.5) faces.push({ subset: inside, top: inside[inside.length - 1], region: [poly] });
    }
  }
  return { faces, failed: false };
}

/** Is (x, y) inside the region (even-odd over its rings)? */
export function pointInRegion(mp: MultiPoly, x: number, y: number): boolean {
  for (const poly of mp) {
    let inside = false;
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

/**
 * Shape Builder: merge the picked pieces into one shape (`remove` false) or
 * delete them (`remove` true). Every input shape keeps whatever the picked
 * pieces did not take, with its own style; a shape none of them touch is
 * returned unchanged. The merged shape takes the style of the first picked
 * piece and goes just above the frontmost shape it took from. Returns the new
 * list (paint order) and the merged shape's index (or -1).
 */
export function buildShapes(
  specs: readonly PathSpec[],
  faces: readonly ShapeFace[],
  picked: readonly number[],
  remove: boolean,
): { specs: PathSpec[]; merged: number; failed: boolean } {
  const chosen = [...new Set(picked)].map((k) => faces[k]).filter(Boolean);
  if (!chosen.length) return { specs: specs.map((s) => JSON.parse(JSON.stringify(s)) as PathSpec), merged: -1, failed: false };
  const u = chosen.length === 1 ? { result: chosen[0].region, failed: false } : clipMultiPolys('union', chosen.map((f) => f.region));
  if (u.failed) return { specs: [], merged: -1, failed: true };
  const taken = u.result;
  const touched = new Set(chosen.flatMap((f) => f.subset));
  const front = Math.max(...touched);
  const out: PathSpec[] = [];
  let merged = -1;
  for (let i = 0; i < specs.length; i++) {
    if (!touched.has(i)) out.push(JSON.parse(JSON.stringify(specs[i])) as PathSpec);
    else {
      const rest = clipMultiPolys('subtract', [specArea(specs[i]), taken]);
      if (rest.failed) return { specs: [], merged: -1, failed: true };
      const subpaths = multiPolyToSubpaths(rest.result.filter((p) => p[0]?.length >= 3 && area([p]) >= 0.5));
      if (subpaths.length) out.push(styled(specs[i], subpaths));
    }
    if (i === front && !remove) {
      const subpaths = multiPolyToSubpaths(taken);
      if (subpaths.length) {
        out.push(styled(specs[chosen[0].top], subpaths));
        merged = out.length - 1;
      }
    }
  }
  return { specs: out, merged, failed: false };
}
