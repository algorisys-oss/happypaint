/**
 * connectors — lines that join two shapes and follow them (v0.254.0; the
 * Shape tool's Connector, CorelDRAW / TraceDraw's connectors, Visio's
 * dynamic connectors).
 *
 * File format (approved 2026-12-23, additive): `PathSpec.connector`
 * `{ route, from?, to?, radius? }`. Each end that is attached names the
 * shape by id and a point ON its outline — subpath, segment and the segment's
 * parameter t — so it follows anything done to the shape: moves, scaling,
 * rotation, skew, point edits. The connector's own subpaths always hold the
 * last route, so an older version of the app shows it as a plain line.
 *
 * Routes:
 * - straight: one segment;
 * - elbow: horizontal and vertical runs that leave and enter each shape
 *   square to its side and steer around the other shapes on the layer (A*
 *   on a sparse grid, ported from yappydraw's `utils/routing.ts`), corners
 *   rounded by `radius` through live corners;
 * - curved: one cubic whose handles leave each shape along its outward
 *   normal.
 *
 * Staying attached follows TraceDraw (`docs/behavior/connectors-and-anchors
 * .md`), applied by `settleConnectors` after every change to a layer:
 * - its shapes changed and the connector did not: it is routed again;
 * - moved together with its shapes: it stays attached;
 * - moved or edited on its own: the end whose shape did not move lets go
 *   (undo attaches it again);
 * - a shape it joins is deleted: that end stays where it is and keeps the
 *   link, so undoing the delete makes it follow again.
 */

import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { cubicAt, segmentControls } from '../stroke/bezier-path';

export type ConnectorRoute = 'straight' | 'elbow' | 'curved';
export const CONNECTOR_ROUTES: readonly ConnectorRoute[] = ['straight', 'elbow', 'curved'];

/** Where an end sits: on shape `id`'s outline, subpath `sub`, segment `seg`
 *  (from anchor `seg` to the next), at the segment's parameter `t`. */
export interface ConnectorEnd {
  id: string;
  sub: number;
  seg: number;
  t: number;
}

export interface ConnectorSpec {
  route: ConnectorRoute;
  from?: ConnectorEnd;
  to?: ConnectorEnd;
  /** Elbow corners' radius in document px (absent = 0, square corners). */
  radius?: number;
}

export function isConnector(spec: PathSpec | undefined): boolean {
  return !!spec?.connector && CONNECTOR_ROUTES.includes(spec.connector.route);
}

type Side = 'left' | 'right' | 'top' | 'bottom';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ── Points on an outline ──

function segCount(sub: Subpath): number {
  const n = sub.anchors.length;
  return n < 2 ? 0 : sub.closed ? n : n - 1;
}

function controlsOf(sub: Subpath, seg: number): [Pt, Pt, Pt, Pt] | null {
  const A = sub.anchors;
  if (seg < 0 || seg >= segCount(sub)) return null;
  return segmentControls(A[seg], A[(seg + 1) % A.length]);
}

/** The anchor box of a shape (its points and handles). */
export function shapeBox(spec: PathSpec): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const sub of spec.subpaths)
    for (const a of sub.anchors) {
      x0 = Math.min(x0, a.x);
      y0 = Math.min(y0, a.y);
      x1 = Math.max(x1, a.x);
      y1 = Math.max(y1, a.y);
    }
  return x1 >= x0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** The point an end names and the outward normal there (null: the shape
 *  has no such segment any more). */
export function endPoint(target: PathSpec, end: ConnectorEnd): { p: Pt; n: Pt } | null {
  const sub = target.subpaths[end.sub];
  if (!sub) return null;
  const c = controlsOf(sub, end.seg);
  if (!c) return null;
  const t = Math.min(1, Math.max(0, end.t));
  const p = cubicAt(c[0], c[1], c[2], c[3], t);
  // Tangent by a small central difference (a straight side's cubic has a
  // zero derivative at its ends).
  const e = 1e-3;
  const a = cubicAt(c[0], c[1], c[2], c[3], Math.max(0, t - e));
  const b = cubicAt(c[0], c[1], c[2], c[3], Math.min(1, t + e));
  let tx = b.x - a.x;
  let ty = b.y - a.y;
  let len = Math.hypot(tx, ty);
  if (len < 1e-9) {
    tx = c[3].x - c[0].x;
    ty = c[3].y - c[0].y;
    len = Math.hypot(tx, ty) || 1;
  }
  let n = { x: ty / len, y: -tx / len };
  // Outward: away from the shape's middle.
  const box = shapeBox(target);
  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    if (n.x * (p.x - cx) + n.y * (p.y - cy) < 0) n = { x: -n.x, y: -n.y };
  }
  return { p, n };
}

/** The points an end can snap to: every anchor and every segment's middle. */
export function attachPoints(target: PathSpec, id: string): { end: ConnectorEnd; p: Pt }[] {
  const out: { end: ConnectorEnd; p: Pt }[] = [];
  target.subpaths.forEach((sub, si) => {
    const m = segCount(sub);
    for (let s = 0; s < m; s++) {
      const c = controlsOf(sub, s)!;
      out.push({ end: { id, sub: si, seg: s, t: 0 }, p: c[0] });
      out.push({ end: { id, sub: si, seg: s, t: 0.5 }, p: cubicAt(c[0], c[1], c[2], c[3], 0.5) });
      if (!sub.closed && s === m - 1) out.push({ end: { id, sub: si, seg: s, t: 1 }, p: c[3] });
    }
  });
  return out;
}

/** The attach point nearest `p` within `r`, or null. */
export function nearestAttach(target: PathSpec, id: string, p: Pt, r: number): { end: ConnectorEnd; p: Pt } | null {
  let best: { end: ConnectorEnd; p: Pt } | null = null;
  let bd = r;
  for (const c of attachPoints(target, id)) {
    const d = Math.hypot(c.p.x - p.x, c.p.y - p.y);
    if (d <= bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** The closest pair of attach points between two shapes (TraceDraw's rule
 *  for a drag that did not start or end on one). Side middles only, where a
 *  shape has them: a connector into a corner reads badly and an elbow has to
 *  jog into it. A corner is still there to aim at. */
export function closestPair(a: PathSpec, aId: string, b: PathSpec, bId: string): [ConnectorEnd, ConnectorEnd] | null {
  const mids = (list: { end: ConnectorEnd; p: Pt }[]) => {
    const m = list.filter((x) => x.end.t === 0.5);
    return m.length ? m : list;
  };
  const pa = mids(attachPoints(a, aId));
  const pb = mids(attachPoints(b, bId));
  let best: [ConnectorEnd, ConnectorEnd] | null = null;
  let bd = Infinity;
  for (const x of pa)
    for (const y of pb) {
      const d = Math.hypot(x.p.x - y.p.x, x.p.y - y.p.y);
      if (d < bd) {
        bd = d;
        best = [x.end, y.end];
      }
    }
  return best;
}

/** The side middle of `target` nearest a free point (any attach point when
 *  it has no sides). */
export function nearestTo(target: PathSpec, id: string, p: Pt): ConnectorEnd | null {
  const all = attachPoints(target, id);
  const mids = all.filter((x) => x.end.t === 0.5);
  let best: ConnectorEnd | null = null;
  let bd = Infinity;
  for (const c of mids.length ? mids : all) {
    const d = Math.hypot(c.p.x - p.x, c.p.y - p.y);
    if (d < bd) {
      bd = d;
      best = c.end;
    }
  }
  return best;
}

function sideOf(n: Pt): Side {
  return Math.abs(n.x) >= Math.abs(n.y) ? (n.x >= 0 ? 'right' : 'left') : n.y >= 0 ? 'bottom' : 'top';
}

// ── Elbow routing (port of yappydraw utils/routing.ts) ──

const MARGIN = 15;
const GRID_OFFSET = 20;
const OBSTACLE_CLEARANCE = 10;
const MIN_RUN = 12;
const JOG_PENALTY = 400;
const MAX_ROUTE_ITERATIONS = 8000;
const GRID_MERGE = 2;
/** A grid beyond this many lines a side is not searched (plain elbow). */
const MAX_GRID = 256;

interface Obstacle extends Box {
  id: string;
}

function cleanPath(points: Pt[]): Pt[] {
  if (points.length < 2) return points;
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const p1 = out[out.length - 1];
    const p2 = points[i];
    if (Math.abs(p1.x - p2.x) < 0.1 && Math.abs(p1.y - p2.y) < 0.1) continue;
    if (out.length >= 2) {
      const p0 = out[out.length - 2];
      const collinear = (Math.abs(p0.x - p1.x) < 0.1 && Math.abs(p1.x - p2.x) < 0.1) || (Math.abs(p0.y - p1.y) < 0.1 && Math.abs(p1.y - p2.y) < 0.1);
      if (collinear) {
        out[out.length - 1] = p2;
        continue;
      }
    }
    out.push(p2);
  }
  return out;
}

const EXIT: Record<Side, Pt> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** An elbow with no obstacles: out of each side, then one or two turns. */
export function simpleElbow(start: Pt, end: Pt, s0?: Side, s1?: Side): Pt[] {
  const pts: Pt[] = [start];
  if (!s0 && !s1) {
    const mx = (start.x + end.x) / 2;
    pts.push({ x: mx, y: start.y }, { x: mx, y: end.y }, end);
    return cleanPath(pts);
  }
  let a = start;
  if (s0) {
    a = { x: start.x + EXIT[s0].x * GRID_OFFSET, y: start.y + EXIT[s0].y * GRID_OFFSET };
    pts.push(a);
  }
  const b = s1 ? { x: end.x + EXIT[s1].x * GRID_OFFSET, y: end.y + EXIT[s1].y * GRID_OFFSET } : end;
  const isV = (s?: Side) => s === 'top' || s === 'bottom';
  const isH = (s?: Side) => s === 'left' || s === 'right';
  if (isV(s1)) pts.push({ x: b.x, y: a.y });
  else if (isH(s1)) pts.push({ x: a.x, y: b.y });
  else if (isV(s0)) pts.push({ x: end.x, y: a.y });
  else if (isH(s0)) pts.push({ x: a.x, y: end.y });
  else if (Math.abs(end.y - start.y) > Math.abs(end.x - start.x)) pts.push({ x: a.x, y: end.y });
  else pts.push({ x: end.x, y: a.y });
  if (s1) pts.push(b);
  pts.push(end);
  return cleanPath(pts);
}

function mergeCoords(sorted: number[], ...keep: number[]): number[] {
  const out: number[] = [];
  const kept = (v: number) => keep.some((k) => Math.abs(k - v) < 0.1);
  for (const v of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && v - last < GRID_MERGE) {
      if (kept(v) && !kept(last)) out[out.length - 1] = v;
      continue;
    }
    out.push(v);
  }
  return out;
}

/**
 * An orthogonal route from `start` (leaving side `s0`) to `end` (arriving on
 * side `s1`) around `obstacles` (boxes). `own` are the ids of the shapes the
 * connector joins: they block only a run that goes into them.
 */
export function elbowRoute(start: Pt, end: Pt, obstacles: readonly Obstacle[], own: ReadonlySet<string>, s0?: Side, s1?: Side): Pt[] {
  if (!obstacles.length) return simpleElbow(start, end, s0, s1);
  const xs = new Set<number>([start.x, end.x]);
  const ys = new Set<number>([start.y, end.y]);
  for (const o of obstacles) {
    xs.add(o.x - MARGIN);
    xs.add(o.x + o.width + MARGIN);
    ys.add(o.y - MARGIN);
    ys.add(o.y + o.height + MARGIN);
    xs.add(o.x + o.width / 2);
    ys.add(o.y + o.height / 2);
  }
  const buffer = (p: Pt, s?: Side) => {
    if (!s) return;
    if (s === 'top' || s === 'bottom') {
      xs.add(p.x);
      ys.add(p.y + EXIT[s].y * GRID_OFFSET);
    } else {
      ys.add(p.y);
      xs.add(p.x + EXIT[s].x * GRID_OFFSET);
    }
  };
  buffer(start, s0);
  buffer(end, s1);
  const X = mergeCoords([...xs].sort((a, b) => a - b), start.x, end.x);
  const Y = mergeCoords([...ys].sort((a, b) => a - b), start.y, end.y);
  if (X.length > MAX_GRID || Y.length > MAX_GRID) return simpleElbow(start, end, s0, s1);
  const sx = X.findIndex((x) => Math.abs(x - start.x) < 0.1);
  const sy = Y.findIndex((y) => Math.abs(y - start.y) < 0.1);
  const ex = X.findIndex((x) => Math.abs(x - end.x) < 0.1);
  const ey = Y.findIndex((y) => Math.abs(y - end.y) < 0.1);
  if (sx < 0 || sy < 0 || ex < 0 || ey < 0) return simpleElbow(start, end, s0, s1);

  const W = X.length;
  const H = Y.length;
  const N = W * H;
  const g = new Float64Array(N).fill(Infinity);
  const f = new Float64Array(N);
  const parent = new Int32Array(N).fill(-1);
  const dirOf = new Int8Array(N);
  const runLen = new Float64Array(N);
  const closed = new Uint8Array(N);
  const heap: number[] = [];
  const push = (i: number) => {
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (f[heap[p]] <= f[heap[k]]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l;
        if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  const si = sy * W + sx;
  const ei = ey * W + ex;
  g[si] = 0;
  f[si] = Math.abs(start.x - end.x) + Math.abs(start.y - end.y);
  push(si);
  const insideAny = (x: number, y: number) => obstacles.some((o) => x > o.x + 1 && x < o.x + o.width - 1 && y > o.y + 1 && y < o.y + o.height - 1);
  const blocked = (x1: number, y1: number, x2: number, y2: number, lenient: boolean) => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    return obstacles.some((o) => {
      if (own.has(o.id) || lenient) return mx > o.x + 3 && mx < o.x + o.width - 3 && my > o.y + 3 && my < o.y + o.height - 3;
      return mx > o.x - OBSTACLE_CLEARANCE && mx < o.x + o.width + OBSTACLE_CLEARANCE && my > o.y - OBSTACLE_CLEARANCE && my < o.y + o.height + OBSTACLE_CLEARANCE;
    });
  };
  const need: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
  const endRequired = s1 ? need[s1] : null;
  const nbs = [
    { dx: -1, dy: 0, dir: 1, name: 'left' as Side },
    { dx: 1, dy: 0, dir: 1, name: 'right' as Side },
    { dx: 0, dy: -1, dir: 2, name: 'top' as Side },
    { dx: 0, dy: 1, dir: 2, name: 'bottom' as Side },
  ];
  let iter = 0;
  while (heap.length && iter < MAX_ROUTE_ITERATIONS) {
    iter++;
    const cur = pop();
    if (closed[cur]) continue;
    if (cur === ei) {
      const path: Pt[] = [];
      for (let c = cur; c >= 0; c = parent[c]) path.push({ x: X[c % W], y: Y[(c / W) | 0] });
      return cleanPath(path.reverse());
    }
    closed[cur] = 1;
    const cx = cur % W;
    const cy = (cur / W) | 0;
    const xp = X[cx];
    const yp = Y[cy];
    const cd = dirOf[cur];
    for (const nb of nbs) {
      const nx = cx + nb.dx;
      const ny = cy + nb.dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      if (closed[ni]) continue;
      if (cur === si && s0 && nb.name !== s0) continue;
      if (ni === ei && endRequired && nb.name !== endRequired) continue;
      const xn = X[nx];
      const yn = Y[ny];
      const ends = cur === si || ni === si || cur === ei || ni === ei;
      if (blocked(xp, yp, xn, yn, ends)) continue;
      const dist = Math.abs(xn - xp) + Math.abs(yn - yp);
      const turning = cd !== 0 && cd !== nb.dir;
      const jog = turning && runLen[cur] > 0 && runLen[cur] < MIN_RUN;
      const ng = g[cur] + dist + (turning ? (jog ? 100 + JOG_PENALTY : 100) : 0) + (insideAny(xn, yn) ? 500 : 0);
      if (ng < g[ni]) {
        g[ni] = ng;
        f[ni] = ng + Math.abs(xn - end.x) + Math.abs(yn - end.y);
        parent[ni] = cur;
        dirOf[ni] = nb.dir;
        runLen[ni] = turning || cd === 0 ? dist : runLen[cur] + dist;
        push(ni);
      }
    }
  }
  return simpleElbow(start, end, s0, s1);
}

/**
 * The shapes a route steers around: every other visible shape on the layer
 * near the route, not a connector, and not one that holds an end (a frame
 * the connector runs inside is where it lives, not something to go round).
 */
function obstaclesFor(start: Pt, end: Pt, all: readonly PathSpec[], own: ReadonlySet<string>): Obstacle[] {
  const pad = 100;
  const b = { x0: Math.min(start.x, end.x) - pad, y0: Math.min(start.y, end.y) - pad, x1: Math.max(start.x, end.x) + pad, y1: Math.max(start.y, end.y) + pad };
  const cands: Obstacle[] = [];
  const holds = (o: Box, p: Pt) => p.x > o.x + 1 && p.x < o.x + o.width - 1 && p.y > o.y + 1 && p.y < o.y + o.height - 1;
  for (const s of all) {
    if (!s.id || s.hidden || isConnector(s)) continue;
    const box = shapeBox(s);
    if (!box || (box.width < 1 && box.height < 1)) continue;
    if (!own.has(s.id) && (holds(box, start) || holds(box, end))) continue;
    cands.push({ id: s.id, ...box });
  }
  // Grow the region by each shape taken (its grid lines reach MARGIN past it).
  const out: Obstacle[] = [];
  const taken = new Set<string>();
  for (let pass = 0; pass < 4; pass++) {
    let grew = false;
    for (const o of cands) {
      if (taken.has(o.id)) continue;
      if (o.x > b.x1 || o.x + o.width < b.x0 || o.y > b.y1 || o.y + o.height < b.y0) continue;
      taken.add(o.id);
      out.push(o);
      if (o.x - MARGIN < b.x0) (b.x0 = o.x - MARGIN), (grew = true);
      if (o.x + o.width + MARGIN > b.x1) (b.x1 = o.x + o.width + MARGIN), (grew = true);
      if (o.y - MARGIN < b.y0) (b.y0 = o.y - MARGIN), (grew = true);
      if (o.y + o.height + MARGIN > b.y1) (b.y1 = o.y + o.height + MARGIN), (grew = true);
    }
    if (!grew) break;
  }
  return out;
}

// ── A connector's geometry ──

const corner = (p: Pt): PathAnchor => ({ x: p.x, y: p.y, kind: 'corner' });

/**
 * The route between two points as one open subpath. `n0` / `n1` are the
 * outward normals of attached ends (absent: a free end).
 */
export function routeSubpath(route: ConnectorRoute, p0: Pt, p1: Pt, n0: Pt | null, n1: Pt | null, opts: { all?: readonly PathSpec[]; own?: ReadonlySet<string>; radius?: number } = {}): Subpath {
  if (route === 'elbow') {
    const own = opts.own ?? new Set<string>();
    const obs = obstaclesFor(p0, p1, opts.all ?? [], own);
    const pts = elbowRoute(p0, p1, obs, own, n0 ? sideOf(n0) : undefined, n1 ? sideOf(n1) : undefined);
    const r = Math.max(0, opts.radius ?? 0);
    return {
      closed: false,
      anchors: pts.map((p, i) => (r > 0 && i > 0 && i < pts.length - 1 ? { ...corner(p), radius: r } : corner(p))),
    };
  }
  if (route === 'curved') {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const d = Math.hypot(dx, dy);
    const k = Math.max(12, d * 0.4);
    const u = d > 1e-9 ? { x: dx / d, y: dy / d } : { x: 1, y: 0 };
    // A free end leaves along the chord.
    const a = n0 ?? u;
    const b = n1 ?? { x: -u.x, y: -u.y };
    return {
      closed: false,
      anchors: [
        { x: p0.x, y: p0.y, outX: a.x * k, outY: a.y * k, kind: 'corner' },
        { x: p1.x, y: p1.y, inX: b.x * k, inY: b.y * k, kind: 'corner' },
      ],
    };
  }
  return { closed: false, anchors: [corner(p0), corner(p1)] };
}

function firstPoint(spec: PathSpec): Pt | null {
  const a = spec.subpaths[0]?.anchors[0];
  return a ? { x: a.x, y: a.y } : null;
}

function lastPoint(spec: PathSpec): Pt | null {
  const sub = spec.subpaths[spec.subpaths.length - 1];
  const a = sub?.anchors[sub.anchors.length - 1];
  return a ? { x: a.x, y: a.y } : null;
}

/**
 * The connector routed against the shapes as they are now, or the same
 * object when nothing changes. An end whose shape is gone (or has lost that
 * segment) stays where it is.
 */
export function routeConnector(spec: PathSpec, byId: ReadonlyMap<string, PathSpec>, all: readonly PathSpec[]): PathSpec {
  const c = spec.connector;
  if (!c || !isConnector(spec)) return spec;
  const resolve = (end: ConnectorEnd | undefined) => {
    if (!end) return null;
    const t = byId.get(end.id);
    return t ? endPoint(t, end) : null;
  };
  const a = resolve(c.from);
  const b = resolve(c.to);
  const p0 = a?.p ?? firstPoint(spec);
  const p1 = b?.p ?? lastPoint(spec);
  if (!p0 || !p1) return spec;
  const own = new Set([c.from?.id, c.to?.id].filter((x): x is string => !!x));
  const sub = routeSubpath(c.route, p0, p1, a?.n ?? null, b?.n ?? null, { all, own, radius: c.radius });
  if (spec.subpaths.length === 1 && sameSubpath(spec.subpaths[0], sub)) return spec;
  return { ...spec, subpaths: [sub] };
}

function sameSubpath(a: Subpath, b: Subpath): boolean {
  if (a.closed !== b.closed || a.anchors.length !== b.anchors.length) return false;
  const eq = (x: number | undefined, y: number | undefined) => Math.abs((x ?? 0) - (y ?? 0)) < 1e-6;
  return a.anchors.every((p, i) => {
    const q = b.anchors[i];
    return eq(p.x, q.x) && eq(p.y, q.y) && eq(p.inX, q.inX) && eq(p.inY, q.inY) && eq(p.outX, q.outX) && eq(p.outY, q.outY) && eq(p.radius, q.radius);
  });
}

function sameGeometry(a: PathSpec | undefined, b: PathSpec | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.subpaths.length !== b.subpaths.length) return false;
  return a.subpaths.every((s, i) => sameSubpath(s, b.subpaths[i]));
}

/**
 * After a change to a layer's shapes (`before` → `after`, each with ids):
 * connectors moved on their own let go of the shapes that stayed, then every
 * connector is routed against the new shapes. Returns `after` itself when
 * nothing changes.
 */
export function settleConnectors(before: readonly PathSpec[] | undefined, after: readonly PathSpec[]): PathSpec[] {
  if (!after.some(isConnector)) return after as PathSpec[];
  const was = new Map<string, PathSpec>();
  for (const s of before ?? []) if (s.id) was.set(s.id, s);
  const byId = new Map<string, PathSpec>();
  for (const s of after) if (s.id) byId.set(s.id, s);
  let changed = false;
  const out = after.map((s) => {
    if (!isConnector(s)) return s;
    let spec = s;
    const prev = s.id ? was.get(s.id) : undefined;
    // Changed, and not just routed to its moved shapes (a drag preview does
    // that before the commit): the user moved or edited it.
    if (prev && isConnector(prev) && !sameGeometry(prev, s) && !sameGeometry(routeConnector(s, byId, after), s)) {
      // The connector itself was moved or edited: an end whose shape did not
      // change lets go.
      const c = { ...s.connector! };
      for (const k of ['from', 'to'] as const) {
        const end = c[k];
        if (end && sameGeometry(was.get(end.id), byId.get(end.id))) delete c[k];
      }
      if (!c.from !== !s.connector!.from || !c.to !== !s.connector!.to) spec = { ...s, connector: c };
      // Its own geometry stands: route again only what is still attached.
      if (!c.from && !c.to) {
        if (spec !== s) changed = true;
        return spec;
      }
    }
    const r = routeConnector(spec, byId, after);
    if (!prev && r !== spec) {
      // New here but not on its route: a pasted or duplicated copy, put
      // beside the original. It stays where it was put, as a plain line
      // (routing it would lay it exactly over the original).
      const { connector: _c, ...plain } = spec;
      void _c;
      changed = true;
      return plain;
    }
    if (r !== s) changed = true;
    return r;
  });
  return changed ? out : (after as PathSpec[]);
}

/**
 * Live drag preview: the connectors attached to the shapes in `changed`
 * (index → new spec), routed against the layer with those changes. The
 * connectors being dragged themselves are left as they are.
 */
export function previewConnectors(paths: readonly PathSpec[], changed: ReadonlyMap<number, PathSpec>): Map<number, PathSpec> {
  const out = new Map<number, PathSpec>();
  if (!paths.some(isConnector)) return out;
  const next = paths.map((p, i) => changed.get(i) ?? p);
  const moved = new Set<string>();
  for (const [i, s] of changed) {
    const id = s.id ?? paths[i]?.id;
    if (id) moved.add(id);
  }
  if (!moved.size) return out;
  const byId = new Map<string, PathSpec>();
  for (const s of next) if (s.id) byId.set(s.id, s);
  next.forEach((s, i) => {
    if (changed.has(i) || !isConnector(s)) return;
    const c = s.connector!;
    if (!(c.from && moved.has(c.from.id)) && !(c.to && moved.has(c.to.id))) return;
    const r = routeConnector(s, byId, next);
    if (r !== s) out.set(i, r);
  });
  return out;
}
