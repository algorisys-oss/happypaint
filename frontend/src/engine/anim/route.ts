/**
 * route — a line drawn on the canvas for a track to follow (animation A1,
 * slice 5; docs/animation-pro-plan.md §A1).
 *
 * The route is geometry only. WHEN the track is where on it is the keyed
 * property `along` (percent of the route's length), so the timeline, the
 * curve editor, copy / paste and every ease work on it like on any value.
 * Progress is measured by length: the points an artist adds to bend the line
 * never change the speed.
 *
 * Pure maths, testable without a GL context, and plain JSON for the files.
 */

import type { PathAnchor } from '../stroke/bezier-path';
import type { Key } from './keyframes';

export interface MotionRoute {
  /** At least two points, document px; handles relative, as on a Pen path. */
  anchors: PathAnchor[];
  /** A loop: past 100 % it goes round again. */
  closed?: true;
  /** Turn to face the way it goes (added to the keyed rotation; a drawing
   *  that faces right needs none). */
  orient?: true;
}

export interface RoutePoint {
  x: number;
  y: number;
  /** Direction of travel, radians, clockwise from the right as rotation is. */
  angle: number;
}

/** Straight pieces per curved segment when its length is measured. */
const SAMPLES = 64;

interface Seg {
  /** x0 y0 x1 y1 x2 y2 x3 y3 */
  c: number[];
  straight: boolean;
  /** Route length where the segment starts, and its own length. */
  from: number;
  len: number;
  /** Curved only: the length reached at each sample. */
  table: number[];
}

const at = (c: number[], o: 0 | 1, t: number) => {
  const m = 1 - t;
  return m * m * m * c[o] + 3 * m * m * t * c[2 + o] + 3 * m * t * t * c[4 + o] + t * t * t * c[6 + o];
};
const slope = (c: number[], o: 0 | 1, t: number) => {
  const m = 1 - t;
  return 3 * m * m * (c[2 + o] - c[o]) + 6 * m * t * (c[4 + o] - c[2 + o]) + 3 * t * t * (c[6 + o] - c[4 + o]);
};

function measure(route: MotionRoute): Seg[] {
  // Plain numbers first: the store hands out proxies, slow to read many times.
  const pts = route.anchors.map((a) => [a.x, a.y, a.inX, a.inY, a.outX, a.outY]);
  const n = pts.length;
  const segs: Seg[] = [];
  let from = 0;
  for (let i = 0; i < (route.closed ? n : n - 1); i++) {
    const [ax, ay, , , ox, oy] = pts[i] as number[];
    const [bx, by, ix, iy] = pts[(i + 1) % n] as number[];
    const straight = !ox && !oy && !ix && !iy;
    const c = [ax, ay, ax + (ox ?? 0), ay + (oy ?? 0), bx + (ix ?? 0), by + (iy ?? 0), bx, by];
    const table = [0];
    let len = 0;
    if (straight) len = Math.hypot(bx - ax, by - ay);
    else {
      let px = ax;
      let py = ay;
      for (let k = 1; k <= SAMPLES; k++) {
        const x = at(c, 0, k / SAMPLES);
        const y = at(c, 1, k / SAMPLES);
        len += Math.hypot(x - px, y - py);
        table.push(len);
        px = x;
        py = y;
      }
    }
    if (!(len > 1e-6)) continue; // two points on one spot
    segs.push({ c, straight, from, len, table });
    from += len;
  }
  return segs;
}

/** The point `s` px into a segment, and the way the line runs there. */
function pointIn(seg: Seg, s: number): RoutePoint {
  const { c } = seg;
  if (seg.straight) {
    const t = s / seg.len;
    return { x: c[0] + (c[6] - c[0]) * t, y: c[1] + (c[7] - c[1]) * t, angle: Math.atan2(c[7] - c[1], c[6] - c[0]) };
  }
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (seg.table[mid] <= s) lo = mid;
    else hi = mid;
  }
  const step = seg.table[hi] - seg.table[lo];
  const t = (lo + (step > 0 ? Math.min(1, Math.max(0, (s - seg.table[lo]) / step)) : 0)) / SAMPLES;
  let dx = slope(c, 0, t);
  let dy = slope(c, 1, t);
  if (Math.hypot(dx, dy) < 1e-3 * seg.len) {
    // A missing handle: the curve has no slope at that end. Look just inside.
    const a = Math.max(0, t - 0.01);
    const b = Math.min(1, t + 0.01);
    dx = at(c, 0, b) - at(c, 0, a);
    dy = at(c, 1, b) - at(c, 1, a);
  }
  return { x: at(c, 0, t), y: at(c, 1, t), angle: Math.atan2(dy, dx) };
}

/**
 * Measure a route once and ask for many points. `u` is the share of its
 * length, 0..1. An overshooting ease can leave that range: a loop then goes
 * round again, an open route runs straight on past its end.
 */
export function routeWalker(route: MotionRoute): (u: number) => RoutePoint | null {
  const segs = measure(route);
  const first = route.anchors[0];
  if (!segs.length) return () => (first ? { x: first.x, y: first.y, angle: 0 } : null);
  const lastSeg = segs[segs.length - 1];
  const total = lastSeg.from + lastSeg.len;
  return (u) => {
    let s = (Number.isFinite(u) ? u : 0) * total;
    if (route.closed) s = ((s % total) + total) % total;
    if (s < 0 || s > total) {
      const p = s < 0 ? pointIn(segs[0], 0) : pointIn(lastSeg, lastSeg.len);
      const over = s < 0 ? s : s - total;
      return { x: p.x + Math.cos(p.angle) * over, y: p.y + Math.sin(p.angle) * over, angle: p.angle };
    }
    const seg = segs.find((g) => s <= g.from + g.len) ?? lastSeg;
    return pointIn(seg, Math.min(seg.len, Math.max(0, s - seg.from)));
  };
}

export function routeAt(route: MotionRoute, u: number): RoutePoint | null {
  return routeWalker(route)(u);
}

const FIELDS = ['inX', 'inY', 'outX', 'outY'] as const;

export function cloneRoute(r: MotionRoute): MotionRoute {
  const out: MotionRoute = {
    anchors: r.anchors.map((a) => {
      const p: PathAnchor = { x: a.x, y: a.y, kind: a.kind };
      for (const f of FIELDS) if (a[f] !== undefined) p[f] = a[f];
      return p;
    }),
  };
  if (r.closed) out.closed = true;
  if (r.orient) out.orient = true;
  return out;
}

/** Read a stored route defensively; undefined with fewer than two points. */
export function sanitizeRoute(raw: unknown): MotionRoute | undefined {
  const r = raw as { anchors?: unknown; closed?: unknown; orient?: unknown } | null | undefined;
  if (!r || !Array.isArray(r.anchors)) return undefined;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const anchors: PathAnchor[] = [];
  for (const a of r.anchors as (Record<string, unknown> | null)[]) {
    if (!a || !num(a.x) || !num(a.y)) continue;
    const p: PathAnchor = { x: a.x, y: a.y, kind: a.kind === 'smooth' ? 'smooth' : 'corner' };
    for (const f of FIELDS) {
      const v = a[f];
      if (num(v)) p[f] = v;
    }
    anchors.push(p);
  }
  if (anchors.length < 2) return undefined;
  return { anchors, ...(r.closed === true ? { closed: true } : {}), ...(r.orient === true ? { orient: true } : {}) };
}

/** The same line walked the other way; a loop still starts at its first point. */
export function reversedRoute(r: MotionRoute): MotionRoute {
  const out = cloneRoute(r);
  out.anchors = out.anchors.reverse().map((a) => {
    const p: PathAnchor = { x: a.x, y: a.y, kind: a.kind };
    if (a.outX !== undefined) p.inX = a.outX;
    if (a.outY !== undefined) p.inY = a.outY;
    if (a.inX !== undefined) p.outX = a.inX;
    if (a.inY !== undefined) p.outY = a.inY;
    return p;
  });
  if (out.closed) out.anchors.unshift(out.anchors.pop()!);
  return out;
}

/** The frames to mark on the route: every one from the first Along key to the
 *  last, thinned evenly to about `most`. Marks far apart mean fast. */
export function routeFrames(along: readonly Key[] | undefined, most: number): number[] {
  if (!along?.length) return [0];
  const a = along[0].t;
  const b = along[along.length - 1].t;
  const step = Math.max(1, Math.ceil((b - a) / Math.max(1, most)));
  const out: number[] = [];
  for (let t = a; t < b; t += step) out.push(t);
  out.push(b);
  return out;
}
