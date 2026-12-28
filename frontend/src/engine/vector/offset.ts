import { roughenOf, withoutRoughen } from './effects';
import { hasWidths, widthOutline, widthSubpaths } from './stroke-width';
import { anyArt, anyHeads, expandAppearance, hasAppearance } from './appearance';
import { bakeCorners, geometryOf } from './live-corners';
import type { PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { clipMultiPolys, multiPolyToSubpaths, specArea, subpathPoints, type MultiPoly, type Ring } from './pathfinder';

/**
 * offset — Offset Path and Outline Stroke for vector objects
 * (docs/pro-vector-roadmap.md). Built on the Pathfinder machinery (flatten,
 * `polygon-clipping`, refit), after yappydraw's `path-offset.ts` (same
 * author), but with a sweep in place of its per-vertex miter offset:
 *
 * - A **sweep** of polylines by radius r is the union of a rectangle along
 *   every segment and a disc at every bend and open end: exactly the set of
 *   points within r of the lines (a Minkowski sum with a disc), so it never
 *   self-intersects however far it reaches.
 * - **Offset Path** by d: the shape's area united with the sweep of its own
 *   outline by d (outward), or with that sweep cut away (inward, d < 0). Joins
 *   come out round. An open path has no inside: a positive d gives the shape
 *   running d round it, as in Illustrator; a negative one gives nothing.
 * - **Outline Stroke**: the sweep of the path by half its stroke width; caps,
 *   joins (round, miter with its limit, bevel) and dashes follow the stroke.
 *
 * Pure. Results are refitted to Béziers with corners kept (`curve-refit.ts`).
 */

/**
 * Disc segments for radius r: the polygon strays under 0.25 px, and there are
 * at least 24 sides (15° each), so the curve refit reads a rounded join as a
 * curve, not a ring of corners (it calls a turn of 32° or more a corner).
 */
function discSegments(r: number): number {
  if (r <= 0.25) return 24;
  return Math.max(24, Math.min(96, Math.ceil(Math.PI / Math.acos(1 - 0.25 / r))));
}

function disc(c: Pt, r: number): Ring {
  const n = discSegments(r);
  const ring: Ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring.push([c.x + Math.cos(a) * r, c.y + Math.sin(a) * r]);
  }
  return ring;
}

/** Turn at b going a → b → c, in radians. */
function turn(a: Pt, b: Pt, c: Pt): number {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (lu < 1e-12 || lv < 1e-12) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv))));
}

/** Bends under this get two thin wedges instead of a disc: the wedges' outer
 *  edge is a chord that strays < 0.25 px from the true round join. */
const discTurn = (r: number) => 2 * Math.acos(Math.max(0, 1 - 0.25 / Math.max(r, 0.25)));

/**
 * Everything within `r` of the polylines, as a multipolygon. `cap` decides
 * the open ends: a disc (round), nothing (butt), or the end pushed out by r
 * (square). Null when the union could not be computed.
 */
export function sweep(
  lines: readonly { pts: Pt[]; closed: boolean }[],
  r: number,
  cap: 'round' | 'butt' | 'square' = 'round',
  join: 'round' | 'miter' | 'bevel' = 'round',
  miterLimit = 4,
): MultiPoly | null {
  if (!(r > 0)) return [];
  const parts: MultiPoly[] = [];
  const minTurn = discTurn(r);
  for (const line of lines) {
    let pts = line.pts.filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1e-9);
    if (line.closed && pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-9) pts = pts.slice(0, -1);
    if (!pts.length) continue;
    if (pts.length === 1) {
      if (cap === 'round') parts.push([[disc(pts[0], r)]]);
      continue;
    }
    if (!line.closed && cap === 'square') {
      // Push each end out by r along its segment.
      const ext = (p: Pt, q: Pt): Pt => {
        const l = Math.hypot(p.x - q.x, p.y - q.y) || 1;
        return { x: p.x + ((p.x - q.x) / l) * r, y: p.y + ((p.y - q.y) / l) * r };
      };
      pts = [ext(pts[0], pts[1]), ...pts.slice(1, -1), ext(pts[pts.length - 1], pts[pts.length - 2])];
    }
    const n = pts.length;
    const segs = line.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-9) continue;
      const nx = (-(b.y - a.y) / len) * r;
      const ny = ((b.x - a.x) / len) * r;
      parts.push([[[[a.x + nx, a.y + ny], [b.x + nx, b.y + ny], [b.x - nx, b.y - ny], [a.x - nx, a.y - ny]]]]);
    }
    for (let i = 0; i < n; i++) {
      const end = !line.closed && (i === 0 || i === n - 1);
      if (end) {
        if (cap === 'round') parts.push([[disc(pts[i], r)]]);
        continue;
      }
      const prev = pts[(i - 1 + n) % n];
      const cur = pts[i];
      const next = pts[(i + 1) % n];
      const t = turn(prev, cur, next);
      if (t > minTurn) {
        if (join === 'round') parts.push([[disc(cur, r)]]);
        else parts.push(joinPiece(prev, cur, next, r, t, join === 'miter' && 1 / Math.cos(t / 2) <= miterLimit));
        continue;
      }
      if (t < 1e-6) continue; // straight on: the rectangles meet flush
      // A gentle bend: the two rectangles leave a wedge on the outside whose
      // tip reaches the line itself. Fill both sides' wedges (one of them is
      // inside the rectangles anyway).
      const nrm = (a: Pt, b: Pt) => {
        const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: (-(b.y - a.y) / l) * r, y: ((b.x - a.x) / l) * r };
      };
      const n1 = nrm(prev, cur);
      const n2 = nrm(cur, next);
      parts.push([[[[cur.x, cur.y], [cur.x + n1.x, cur.y + n1.y], [cur.x + n2.x, cur.y + n2.y]]]]);
      parts.push([[[[cur.x, cur.y], [cur.x - n2.x, cur.y - n2.y], [cur.x - n1.x, cur.y - n1.y]]]]);
    }
  }
  if (!parts.length) return [];
  const { result, failed } = clipMultiPolys('union', parts);
  return failed ? null : result;
}

/**
 * The corner piece of a miter or bevel join at `cur`, on the outside of the
 * bend (the inside is covered by the two segments' rectangles): a triangle
 * between the two rectangles' outer corners (bevel), plus the miter tip when
 * `miter` (SVG: a miter longer than miterLimit × width/2 falls back to bevel).
 */
function joinPiece(prev: Pt, cur: Pt, next: Pt, r: number, t: number, miter: boolean): MultiPoly {
  const unit = (a: Pt, b: Pt) => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };
  const e1 = unit(prev, cur);
  const e2 = unit(cur, next);
  // The outside of the bend is opposite the way it turns.
  const s = e1.x * e2.y - e1.y * e2.x > 0 ? -1 : 1;
  const a = { x: cur.x + s * -e1.y * r, y: cur.y + s * e1.x * r };
  const b = { x: cur.x + s * -e2.y * r, y: cur.y + s * e2.x * r };
  const ring: Ring = [[cur.x, cur.y], [a.x, a.y]];
  if (miter) {
    const mx = (a.x + b.x) / 2 - cur.x;
    const my = (a.y + b.y) / 2 - cur.y;
    const ml = Math.hypot(mx, my) || 1;
    const reach = r / Math.cos(t / 2);
    ring.push([cur.x + (mx / ml) * reach, cur.y + (my / ml) * reach]);
  }
  ring.push([b.x, b.y]);
  return [[ring]];
}

/**
 * Cut polylines into their dashes (SVG's dash rules: the pattern runs along
 * each subpath from its start, an odd-length list repeats twice, and a closed
 * one includes its closing segment). Every dash comes back as an open line.
 */
export function dashLines(lines: readonly { pts: Pt[]; closed: boolean }[], dash: readonly number[]): { pts: Pt[]; closed: boolean }[] {
  const pattern = dash.length % 2 ? [...dash, ...dash] : [...dash];
  const total = pattern.reduce((x, y) => x + y, 0);
  if (!pattern.length || !(total > 0) || pattern.some((d) => !(d >= 0))) return [...lines];
  const out: { pts: Pt[]; closed: boolean }[] = [];
  for (const line of lines) {
    const pts = line.closed && line.pts.length > 1 ? [...line.pts, line.pts[0]] : line.pts;
    let k = 0; // index in the pattern
    let left = pattern[0]; // length left in this dash or gap
    let on = true;
    let cur: Pt[] = [pts[0]];
    for (let i = 0; i + 1 < pts.length; i++) {
      let a = pts[i];
      const b = pts[i + 1];
      let seg = Math.hypot(b.x - a.x, b.y - a.y);
      while (seg > 1e-12) {
        const step = Math.min(seg, left);
        const t = step / seg;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (on) cur.push(p);
        a = p;
        seg -= step;
        left -= step;
        if (left <= 1e-12) {
          if (on && cur.length > 1) out.push({ pts: cur, closed: false });
          on = !on;
          k = (k + 1) % pattern.length;
          left = pattern[k];
          cur = [p];
        }
      }
    }
    if (on && cur.length > 1) out.push({ pts: cur, closed: false });
  }
  return out;
}

/** The area's outline rings as closed polylines. */
function outlineOf(area: MultiPoly): { pts: Pt[]; closed: boolean }[] {
  return area.flatMap((poly) => poly.map((ring) => ({ pts: ring.map(([x, y]) => ({ x, y })), closed: true })));
}

/**
 * The shape `d` px outside (d > 0) or inside (d < 0) `spec`, with its style,
 * or null when nothing is left (or it could not be computed: `failed`).
 */
export function offsetSpec(spec: PathSpec, d: number): { spec: PathSpec | null; failed: boolean } {
  if (!Number.isFinite(d) || d === 0) return { spec: null, failed: false };
  const area = specArea(spec);
  let result: MultiPoly | null;
  if (!area.length) {
    // An open path: only outward, as the shape running d round it.
    if (d < 0) return { spec: null, failed: false };
    result = sweep(geometryOf(spec).map(subpathPoints), d, 'round');
  } else {
    const band = sweep(outlineOf(area), Math.abs(d), 'round');
    if (!band) return { spec: null, failed: true };
    const r = clipMultiPolys(d > 0 ? 'union' : 'subtract', [area, band]);
    result = r.failed ? null : r.result;
  }
  if (!result) return { spec: null, failed: true };
  const subpaths = multiPolyToSubpaths(result.filter((p) => p[0]?.length >= 3));
  if (!subpaths.length) return { spec: null, failed: false };
  // The offset is a new shape, outside any symbol instance, with no id.
  // The result's outline is already roughened (v0.251.0): drop the effect.
  const { subpaths: _s, symbol: _link, id: _id, ...style } = JSON.parse(JSON.stringify(withoutRoughen(spec))) as PathSpec;
  void _s;
  void _link;
  void _id;
  // An open path's offset is a closed shape: give it the stroke colour as a
  // fill when it had none, or it would draw as a bare outline.
  if (!area.length && !style.fill && style.stroke) {
    return { spec: { ...style, subpaths, fill: { color: [...style.stroke.color] as [number, number, number], opacity: style.stroke.opacity } }, failed: false };
  }
  return { spec: { ...style, subpaths }, failed: false };
}

/**
 * Outline Stroke: the stroke as filled shapes, in paint order — the fill (if
 * any) as its own shape with no stroke, then the stroke's outline filled with
 * the stroke's colour and opacity. Null when there is no stroke to outline.
 */
export function outlineStrokeSpecs(spec: PathSpec): { specs: PathSpec[]; failed: boolean } {
  // Roughen (v0.251.0) becomes real points, so the outline and the kept fill
  // follow the rough edge once (not roughened again).
  if (roughenOf(spec)) spec = bakeCorners(spec);
  // An appearance stack (v0.250.0): every stroke in it is outlined, each
  // fill kept as a shape, in drawing order.
  // A stack, or arrowheads (v0.254.0): each part outlined on its own.
  // A brush stroke (v0.265.0): its art shapes, each outlined.
  if (hasAppearance(spec) || anyHeads(spec) || anyArt(spec)) {
    const out: PathSpec[] = [];
    let failed = false;
    let any = false;
    for (const part of expandAppearance(spec)) {
      if (!part.stroke) {
        out.push(part);
        continue;
      }
      const r = outlineStrokeSpecs(part);
      failed ||= r.failed;
      if (r.specs.length) {
        any = true;
        out.push(...r.specs);
      } else out.push(part);
    }
    return { specs: any ? out : [], failed };
  }
  const s = spec.stroke;
  if (!s || !(s.size > 0)) return { specs: [], failed: false };
  const plain = s.kind === 'plain';
  if (hasWidths(s)) return finishOutline(spec, widthOutline(spec), widthSubpaths);
  const solid = geometryOf(spec).map(subpathPoints);
  const valid = plain && s.dash && s.dash.length && s.dash.every((d) => Number.isFinite(d) && d >= 0) && s.dash.some((d) => d > 0);
  const lines = valid ? dashLines(solid, s.dash!) : solid;
  const cap = plain ? (s.cap ?? 'round') : 'round';
  const join = plain ? (s.join ?? 'round') : 'round';
  return finishOutline(spec, sweep(lines, s.size / 2, cap, join, plain ? (s.miterLimit ?? 4) : 4));
}

/** Outline Stroke's result from the stroke's area (null: union failed). */
function finishOutline(spec: PathSpec, band: MultiPoly | null, toSubpaths: (mp: MultiPoly) => Subpath[] = multiPolyToSubpaths): { specs: PathSpec[]; failed: boolean } {
  const s = spec.stroke!;
  if (!band) return { specs: [], failed: true };
  const subpaths = toSubpaths(band.filter((p) => p[0]?.length >= 3));
  if (!subpaths.length) return { specs: [], failed: false };
  const out: PathSpec[] = [];
  if (spec.fill) {
    // Outlining changes the shape, so it leaves its symbol instance.
    const { stroke: _st, symbol: _link, ...rest } = JSON.parse(JSON.stringify(spec)) as PathSpec;
    void _st;
    void _link;
    out.push(rest);
  }
  out.push({ subpaths, fill: { color: [...s.color] as [number, number, number], opacity: s.opacity } });
  return { specs: out, failed: false };
}
