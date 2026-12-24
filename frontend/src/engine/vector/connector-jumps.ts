/**
 * connector-jumps — line jumps (v0.255.0; yappydraw's `connector-jumps.ts`,
 * Visio's line jumps): a small arc where a connector crosses another, so
 * two lines that only cross never read as a junction.
 *
 * Who jumps: a connector with `connector.jumps` on, over each straight or
 * elbow connector BELOW it on the layer (earlier in paint order). The one on
 * top jumps, so two connectors never both jump at the same crossing. Only
 * straight runs jump (a curved route is left alone), and a crossing too near
 * a run's end, a corner or another jump is skipped.
 *
 * Jumps are drawn, not stored: the connector's subpaths keep the route, and
 * every reader that draws a layer (canvas, SVG, PDF) asks `jumpedShapes` for
 * the shapes to draw in their place. The arc's height is the jump radius,
 * `JUMP_RADIUS` or 2 × the line width if wider. Crossings nearer each other
 * than a jump's width (lines in lanes side by side) share one wider jump.
 */

import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { isConnector } from './connectors';

export const JUMP_RADIUS = 6;

/** The jump radius for a stroke this wide. */
export function jumpRadius(width: number): number {
  return Math.max(JUMP_RADIUS, 2 * width);
}

/** Does this shape draw jumps? */
export function jumps(spec: PathSpec): boolean {
  return isConnector(spec) && spec.connector!.jumps === true && spec.connector!.route !== 'curved';
}

interface Seg {
  a: Pt;
  b: Pt;
}

/** The straight runs of a shape's subpaths (curved segments left out). */
function straightRuns(spec: PathSpec): Seg[] {
  const out: Seg[] = [];
  for (const sub of spec.subpaths) {
    const A = sub.anchors;
    for (let i = 0; i + 1 < A.length; i++) {
      const p = A[i];
      const q = A[i + 1];
      if (p.outX || p.outY || q.inX || q.inY) continue;
      out.push({ a: { x: p.x, y: p.y }, b: { x: q.x, y: q.y } });
    }
  }
  return out;
}

/** Where two segments cross, as t along `s` (null: they do not). */
function cross(s: Seg, o: Seg): number | null {
  const rx = s.b.x - s.a.x;
  const ry = s.b.y - s.a.y;
  const qx = o.b.x - o.a.x;
  const qy = o.b.y - o.a.y;
  const den = rx * qy - ry * qx;
  if (Math.abs(den) < 1e-9) return null; // parallel
  const t = ((o.a.x - s.a.x) * qy - (o.a.y - s.a.y) * qx) / den;
  const u = ((o.a.x - s.a.x) * ry - (o.a.y - s.a.y) * rx) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? t : null;
}

/**
 * One subpath with a jump at each usable crossing: the run is split at
 * c − r·u and c + r·u, the piece between becomes one cubic bulging r to the
 * run's upper (or left) side. Crossings within 2r + 2 of each other make one
 * jump from the first less r to the last plus r.
 */
export function jumpSubpath(sub: Subpath, others: readonly Seg[], r: number): Subpath {
  const A = sub.anchors;
  const out: PathAnchor[] = [];
  let any = false;
  for (let i = 0; i < A.length; i++) {
    const p = A[i];
    out.push({ ...p });
    if (i + 1 >= A.length) break;
    const q = A[i + 1];
    if (p.outX || p.outY || q.inX || q.inY) continue;
    const seg = { a: { x: p.x, y: p.y }, b: { x: q.x, y: q.y } };
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 4 * r) continue;
    // Clear of the run's ends and their rounded corners.
    const keep = r + Math.max(p.radius ?? 0, q.radius ?? 0) + 1;
    const ts = others
      .map((o) => cross(seg, o))
      .filter((t): t is number => t !== null && t * len > keep && (1 - t) * len > keep)
      .sort((x, y) => x - y);
    const ux = (q.x - p.x) / len;
    const uy = (q.y - p.y) / len;
    // The bulge goes up (or left, on a vertical run), whichever way the run runs.
    let nx = uy;
    let ny = -ux;
    if (ny > 1e-9 || (Math.abs(ny) <= 1e-9 && nx > 0)) {
      nx = -nx;
      ny = -ny;
    }
    const k = (4 / 3) * r;
    // Group crossings that are too near to jump apart.
    const groups: [number, number][] = [];
    for (const t of ts) {
      const d = t * len;
      const g = groups[groups.length - 1];
      if (g && d - g[1] < 2 * r + 2) g[1] = d;
      else groups.push([d, d]);
    }
    let end = -Infinity;
    for (const [d0, d1] of groups) {
      const a = d0 - r;
      const b = d1 + r;
      if (a < end + 1 || b > len - keep + r) continue; // overlaps the jump before, or runs into the end
      end = b;
      out.push(
        { x: p.x + ux * a, y: p.y + uy * a, kind: 'corner', outX: nx * k, outY: ny * k },
        { x: p.x + ux * b, y: p.y + uy * b, kind: 'corner', inX: nx * k, inY: ny * k },
      );
      any = true;
    }
  }
  return any ? { closed: sub.closed, anchors: out } : sub;
}

const cache = new WeakMap<readonly PathSpec[], Map<PathSpec, PathSpec>>();

/**
 * The shapes of a layer (in paint order) that draw differently because of
 * jumps, each mapped to what to draw in its place. Empty when no connector
 * jumps. Cached per list.
 */
export function jumpedShapes(specs: readonly PathSpec[]): Map<PathSpec, PathSpec> {
  const hit = cache.get(specs);
  if (hit) return hit;
  const out = new Map<PathSpec, PathSpec>();
  if (specs.some(jumps)) {
    const below: Seg[] = [];
    for (const s of specs) {
      if (!isConnector(s) || s.hidden) continue;
      if (jumps(s) && below.length) {
        const r = jumpRadius(s.stroke?.size ?? 1);
        const subpaths = s.subpaths.map((sub) => jumpSubpath(sub, below, r));
        if (subpaths.some((sp, i) => sp !== s.subpaths[i])) out.set(s, { ...s, subpaths });
      }
      if (s.connector!.route !== 'curved') below.push(...straightRuns(s));
    }
  }
  cache.set(specs, out);
  return out;
}
