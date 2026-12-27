/**
 * blend — Blend (vector Phase 3 part 2, v0.262.0; plan approved 2026-12-27):
 * in-between shapes from one shape to the next, Illustrator's Object › Blend.
 *
 * A blend is a group (`VectorGroupInfo.blend`) whose shapes are its ends, in
 * stacking order. The steps between each pair of ends are real shapes in the
 * same group, marked `blendStep`, so everything that draws, exports or
 * hit-tests a shape takes them with no change; an older version of the app
 * opens them as plain shapes where they were. `settleBlends` makes them again
 * from the ends after every change, in the same undo step — the way
 * `settleConnectors` routes connectors — so a blend stays live: edit an end,
 * change the options, and the steps follow.
 *
 * Shapes are matched outline to outline: subpath i of one end goes to
 * subpath i of the other (a subpath with no partner shrinks to its centre);
 * each pair is split at its longest segments until both have as many
 * segments, then a closed pair is turned so the starts line up (and one
 * reversed if they wind opposite ways), so the in-betweens do not twist.
 * Points and handles go straight from one end to the other; so do fill and
 * stroke colour, opacity and stroke width. What cannot be in between (a cap
 * style, an effect) comes from the nearer end.
 *
 * Spine: without one, the steps go in a straight line. With one (Replace
 * Spine), step centres follow that path by arc length; if the ends are not on
 * its ends, the path is bent along with them, so moving an end still works.
 * Orientation 'path' turns each step with the spine's direction there.
 *
 * Pure: specs and trees in, specs and trees out.
 */
import { segmentControls, flattenSubpath, affinePathSpec, type PathAnchor, type PathSpec, type Pt, type Subpath, type PathFillStyle, type PathStrokeStyle, type GradientStop } from '../stroke/bezier-path';
import type { VectorGroupInfo, VectorNode } from './vector-tree';

/** How a blend decides its number of steps (Illustrator's Spacing). */
export type BlendSpacing = 'steps' | 'distance' | 'smooth';

export interface BlendOptions {
  spacing: BlendSpacing;
  /** Steps between each pair of ends ('steps'). */
  steps: number;
  /** Document px between step centres ('distance'). */
  distance: number;
  /** 'path': each step turns with the spine. Absent = 'page'. */
  orient?: 'page' | 'path';
  /** The id of the shape in the group used as the spine. Absent = straight. */
  spine?: string;
}

/** On a step shape: the blend group it belongs to. */
export interface BlendStepMark {
  blend: string;
}

export const MAX_BLEND_STEPS = 256;
export const DEFAULT_BLEND: BlendOptions = { spacing: 'steps', steps: 5, distance: 20 };

/** The blend options a group carries, cleaned (null when it is no blend). */
export function blendOf(group: VectorGroupInfo | undefined): BlendOptions | null {
  const b = group?.blend;
  if (!b || typeof b !== 'object') return null;
  const spacing: BlendSpacing = b.spacing === 'distance' || b.spacing === 'smooth' ? b.spacing : 'steps';
  const steps = Math.max(1, Math.min(MAX_BLEND_STEPS, Math.round(Number.isFinite(b.steps) ? b.steps : DEFAULT_BLEND.steps)));
  const distance = Math.max(0.5, Number.isFinite(b.distance) ? b.distance : DEFAULT_BLEND.distance);
  return {
    spacing,
    steps,
    distance,
    ...(b.orient === 'path' ? { orient: 'path' as const } : {}),
    ...(typeof b.spine === 'string' && b.spine ? { spine: b.spine } : {}),
  };
}

export const isBlendStep = (s: PathSpec | undefined): boolean => !!s?.blendStep;

// ── Outline matching ──

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const handle = (v: number | undefined) => v ?? 0;
const hasIn = (a: PathAnchor) => a.inX !== undefined || a.inY !== undefined;
const hasOut = (a: PathAnchor) => a.outX !== undefined || a.outY !== undefined;

/** Split the a→b segment at its middle (de Casteljau): new a, the middle
 *  anchor, new b. A straight segment stays straight. */
function splitSegment(a: PathAnchor, b: PathAnchor): [PathAnchor, PathAnchor, PathAnchor] {
  if (!hasOut(a) && !hasIn(b)) {
    return [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, kind: 'corner' }, b];
  }
  const [p0, p1, p2, p3] = segmentControls(a, b);
  const m = (p: Pt, q: Pt) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const q0 = m(p0, p1);
  const q1 = m(p1, p2);
  const q2 = m(p2, p3);
  const r0 = m(q0, q1);
  const r1 = m(q1, q2);
  const s = m(r0, r1);
  return [
    { ...a, outX: q0.x - p0.x, outY: q0.y - p0.y },
    { x: s.x, y: s.y, kind: 'smooth', inX: r0.x - s.x, inY: r0.y - s.y, outX: r1.x - s.x, outY: r1.y - s.y },
    { ...b, inX: q2.x - p3.x, inY: q2.y - p3.y },
  ];
}

const segCount = (s: Subpath) => (s.closed ? s.anchors.length : Math.max(0, s.anchors.length - 1));

function segLen(a: PathAnchor, b: PathAnchor): number {
  const [p0, p1, p2, p3] = segmentControls(a, b);
  return (Math.hypot(p3.x - p0.x, p3.y - p0.y) + Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y) + Math.hypot(p3.x - p2.x, p3.y - p2.y)) / 2;
}

/** Split the longest segment of `sub` (a copy). */
function splitLongest(sub: Subpath): Subpath {
  const A = sub.anchors.map((a) => ({ ...a }));
  const n = segCount(sub);
  let best = 0;
  let bl = -1;
  for (let s = 0; s < n; s++) {
    const l = segLen(A[s], A[(s + 1) % A.length]);
    if (l > bl) {
      bl = l;
      best = s;
    }
  }
  const j = (best + 1) % A.length;
  const [na, mid, nb] = splitSegment(A[best], A[j]);
  A[best] = na;
  A[j] = nb;
  A.splice(best + 1, 0, mid);
  return { closed: sub.closed, anchors: A };
}

/** A closed subpath drawn as an open one: the closing segment made explicit. */
function opened(sub: Subpath): Subpath {
  if (!sub.closed || !sub.anchors.length) return sub;
  const first = sub.anchors[0];
  const close: PathAnchor = { x: first.x, y: first.y, kind: first.kind, ...(hasIn(first) ? { inX: first.inX, inY: first.inY } : {}) };
  const start: PathAnchor = { ...first };
  delete start.inX;
  delete start.inY;
  return { closed: false, anchors: [start, ...sub.anchors.slice(1), close] };
}

function reversed(sub: Subpath): Subpath {
  const A = [...sub.anchors].reverse().map((a) => {
    const r: PathAnchor = { x: a.x, y: a.y, kind: a.kind, ...(a.radius ? { radius: a.radius } : {}) };
    if (hasOut(a)) {
      r.inX = a.outX;
      r.inY = a.outY;
    }
    if (hasIn(a)) {
      r.outX = a.inX;
      r.outY = a.inY;
    }
    return r;
  });
  return { closed: sub.closed, anchors: A };
}

function signedArea(sub: Subpath): number {
  const P = flattenSubpath(sub, 4);
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const q = P[(i + 1) % P.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

function centreOf(subs: readonly Subpath[]): Pt | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of subs) {
    for (const p of flattenSubpath(s, 4)) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
  }
  return x1 >= x0 ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : null;
}

/** A subpath shrunk to a point, with `n` anchors (no partner on the other end). */
const pointLike = (c: Pt, n: number, closed: boolean): Subpath => ({ closed, anchors: Array.from({ length: Math.max(1, n) }, () => ({ x: c.x, y: c.y, kind: 'corner' as const })) });

/**
 * Two subpaths made ready to blend: as many anchors each, the starts lined
 * up, wound the same way. Open with closed: both open, the closed one's
 * closing segment explicit.
 */
export function matchSubpaths(aIn: Subpath, bIn: Subpath): [Subpath, Subpath] {
  let a = aIn;
  let b = bIn;
  if (a.closed !== b.closed) {
    a = opened(a);
    b = opened(b);
  }
  if (!a.anchors.length || !b.anchors.length) return [a, b];
  // Same winding for closed pairs.
  if (a.closed && b.closed && a.anchors.length > 2 && b.anchors.length > 2 && Math.sign(signedArea(a)) !== Math.sign(signedArea(b)) && signedArea(a) && signedArea(b)) b = reversed(b);
  let guard = 0;
  while (segCount(a) !== segCount(b) && guard++ < 4096) {
    if (segCount(a) < segCount(b)) a = splitLongest(a);
    else b = splitLongest(b);
  }
  if (a.closed && b.closed && a.anchors.length === b.anchors.length) {
    // Turn b so its points sit nearest a's, relative to each centre.
    const ca = centreOf([a])!;
    const cb = centreOf([b])!;
    const n = a.anchors.length;
    let best = 0;
    let bd = Infinity;
    for (let r = 0; r < n; r++) {
      let d = 0;
      for (let i = 0; i < n; i++) {
        const p = a.anchors[i];
        const q = b.anchors[(i + r) % n];
        d += (p.x - ca.x - (q.x - cb.x)) ** 2 + (p.y - ca.y - (q.y - cb.y)) ** 2;
      }
      if (d < bd - 1e-9) {
        bd = d;
        best = r;
      }
    }
    if (best) b = { closed: true, anchors: [...b.anchors.slice(best), ...b.anchors.slice(0, best)] };
  }
  return [a, b];
}

/** Matched subpath lists for two whole shapes. */
export function matchShapes(A: PathSpec, B: PathSpec): [Subpath[], Subpath[]] {
  const as = A.subpaths.filter((s) => s.anchors.length);
  const bs = B.subpaths.filter((s) => s.anchors.length);
  const n = Math.max(as.length, bs.length);
  const outA: Subpath[] = [];
  const outB: Subpath[] = [];
  for (let i = 0; i < n; i++) {
    const sa = as[i];
    const sb = bs[i];
    if (sa && sb) {
      const [x, y] = matchSubpaths(sa, sb);
      outA.push(x);
      outB.push(y);
    } else if (sa) {
      outA.push(sa);
      outB.push(pointLike(centreOf([sa]) ?? { x: 0, y: 0 }, sa.anchors.length, sa.closed));
    } else if (sb) {
      outA.push(pointLike(centreOf([sb]) ?? { x: 0, y: 0 }, sb.anchors.length, sb.closed));
      outB.push(sb);
    }
  }
  return [outA, outB];
}

function lerpAnchor(p: PathAnchor, q: PathAnchor, t: number): PathAnchor {
  const out: PathAnchor = { x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), kind: t < 0.5 ? p.kind : q.kind };
  if (hasIn(p) || hasIn(q)) {
    out.inX = lerp(handle(p.inX), handle(q.inX), t);
    out.inY = lerp(handle(p.inY), handle(q.inY), t);
  }
  if (hasOut(p) || hasOut(q)) {
    out.outX = lerp(handle(p.outX), handle(q.outX), t);
    out.outY = lerp(handle(p.outY), handle(q.outY), t);
  }
  const r = lerp(p.radius ?? 0, q.radius ?? 0, t);
  if (r > 1e-6) out.radius = r;
  return out;
}

function lerpSubpaths(as: readonly Subpath[], bs: readonly Subpath[], t: number): Subpath[] {
  return as.map((a, i) => {
    const b = bs[i];
    const n = Math.min(a.anchors.length, b.anchors.length);
    return { closed: t < 0.5 ? a.closed : b.closed, anchors: Array.from({ length: n }, (_, k) => lerpAnchor(a.anchors[k], b.anchors[k], t)) };
  });
}

// ── Paint ──

const lerpRgb = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function lerpStops(a: readonly GradientStop[], b: readonly GradientStop[], t: number): GradientStop[] {
  return a.map((s, i) => {
    const o = b[i];
    const mid = lerp(s.mid ?? 0.5, o.mid ?? 0.5, t);
    return { offset: lerp(s.offset, o.offset, t), color: lerpRgb(s.color, o.color, t), opacity: lerp(s.opacity, o.opacity, t), ...(Math.abs(mid - 0.5) > 1e-6 ? { mid } : {}) };
  });
}

function lerpFill(a: PathFillStyle | undefined, b: PathFillStyle | undefined, t: number): PathFillStyle | undefined {
  if (!a && !b) return undefined;
  // A missing fill blends as the other one gone clear.
  const p = a ?? { ...b!, opacity: 0 };
  const q = b ?? { ...a!, opacity: 0 };
  const near = t < 0.5 ? p : q;
  const out: PathFillStyle = { color: lerpRgb(p.color, q.color, t), opacity: lerp(p.opacity, q.opacity, t) };
  const ga = p.gradient;
  const gb = q.gradient;
  if (ga && gb && ga.kind === gb.kind && ga.stops.length === gb.stops.length) {
    const T = ga.transform;
    const U = gb.transform;
    out.gradient = {
      ...(t < 0.5 ? ga : gb),
      transform: { a: lerp(T.a, U.a, t), b: lerp(T.b, U.b, t), c: lerp(T.c, U.c, t), d: lerp(T.d, U.d, t), e: lerp(T.e, U.e, t), f: lerp(T.f, U.f, t) },
      stops: lerpStops(ga.stops, gb.stops, t),
    };
  } else if (near.gradient) out.gradient = near.gradient;
  return out;
}

function lerpStroke(a: PathStrokeStyle | undefined, b: PathStrokeStyle | undefined, t: number): PathStrokeStyle | undefined {
  if (!a && !b) return undefined;
  const p = a ?? { ...b!, opacity: 0 };
  const q = b ?? { ...a!, opacity: 0 };
  const near = t < 0.5 ? p : q;
  const { swatch: _s, ...rest } = near;
  void _s;
  return { ...rest, size: lerp(p.size, q.size, t), color: lerpRgb(p.color, q.color, t), opacity: lerp(p.opacity, q.opacity, t) };
}

/** Fields a step never carries: links, ids and the end's own flags. */
const DROP = ['id', 'symbol', 'connector', 'labelFor', 'glue', 'hidden', 'locked', 'blendStep'] as const;

/** The shape `t` of the way from A to B (0 = A, 1 = B). */
export function lerpShape(A: PathSpec, B: PathSpec, t: number, matched?: [Subpath[], Subpath[]]): PathSpec {
  const [as, bs] = matched ?? matchShapes(A, B);
  const near = t < 0.5 ? A : B;
  const out: PathSpec = { ...near, subpaths: lerpSubpaths(as, bs, t) };
  for (const k of DROP) delete (out as unknown as Record<string, unknown>)[k];
  const fill = lerpFill(A.fill, B.fill, t);
  if (fill) out.fill = fill;
  else delete out.fill;
  const stroke = lerpStroke(A.stroke, B.stroke, t);
  if (stroke) out.stroke = stroke;
  else delete out.stroke;
  if (A.opacity !== undefined || B.opacity !== undefined) {
    const o = lerp(A.opacity ?? 1, B.opacity ?? 1, t);
    if (o < 1 - 1e-6) out.opacity = o;
    else delete out.opacity;
  }
  return out;
}

// ── Spine ──

interface SpineWalk {
  at(u: number): Pt;
  angle(u: number): number;
  length: number;
}

/** A spine shape's first subpath as a walk by arc length. */
export function spineWalk(spine: PathSpec): SpineWalk | null {
  const sub = spine.subpaths.find((s) => s.anchors.length >= 2);
  if (!sub) return null;
  const P = flattenSubpath(sub.closed ? opened(sub) : sub, 2);
  if (P.length < 2) return null;
  const acc = [0];
  for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
  const L = acc[acc.length - 1];
  if (L < 1e-6) return null;
  const find = (u: number) => {
    const d = Math.min(1, Math.max(0, u)) * L;
    let lo = 0;
    let hi = acc.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (acc[mid] <= d) lo = mid;
      else hi = mid;
    }
    const seg = acc[hi] - acc[lo] || 1;
    return { i: lo, f: (d - acc[lo]) / seg };
  };
  return {
    length: L,
    at(u) {
      const { i, f } = find(u);
      const j = Math.min(P.length - 1, i + 1);
      return { x: lerp(P[i].x, P[j].x, f), y: lerp(P[i].y, P[j].y, f) };
    },
    angle(u) {
      const { i } = find(u);
      const j = Math.min(P.length - 1, i + 1);
      const k = j === i ? Math.max(0, i - 1) : i;
      return Math.atan2(P[j].y - P[k].y, P[j].x - P[k].x);
    },
  };
}

// ── Step counts ──

function mainColour(s: PathSpec): readonly number[] | null {
  return s.fill?.color ?? s.stroke?.color ?? null;
}

/** Steps between two ends for these options (`len`: the path the steps run along). */
export function stepCount(o: BlendOptions, A: PathSpec, B: PathSpec, len: number): number {
  if (o.spacing === 'steps') return o.steps;
  if (o.spacing === 'distance') return Math.max(1, Math.min(MAX_BLEND_STEPS, Math.floor(len / o.distance) - 1 || 1));
  // Smooth colour: about one step per two levels (of 255) of the largest
  // colour change, so no band shows; same colour → one step every 2 px.
  const ca = mainColour(A);
  const cb = mainColour(B);
  const diff = ca && cb ? Math.max(Math.abs(ca[0] - cb[0]), Math.abs(ca[1] - cb[1]), Math.abs(ca[2] - cb[2])) : 0;
  const byColour = Math.ceil((diff * 255) / 2);
  const byLength = Math.ceil(len / 2);
  const n = byColour > 0 ? Math.min(byColour, Math.max(1, byLength)) : byLength;
  return Math.max(1, Math.min(MAX_BLEND_STEPS, n));
}

/**
 * The steps of a blend: for each pair of neighbouring ends, the in-between
 * shapes, bottom to top. `spine`: the spine shape, if any.
 */
export function blendSteps(ends: readonly PathSpec[], o: BlendOptions, spine?: PathSpec | null, counts?: readonly (number | undefined)[]): PathSpec[][] {
  if (ends.length < 2) return [];
  const walk = spine ? spineWalk(spine) : null;
  const centres = ends.map((e) => centreOf(e.subpaths) ?? { x: 0, y: 0 });
  const gaps = ends.length - 1;
  const out: PathSpec[][] = [];
  const angle0 = walk ? walk.angle(0) : 0;
  const angle1 = walk ? walk.angle(1) : 0;
  let dA = angle1 - angle0;
  while (dA > Math.PI) dA -= 2 * Math.PI;
  while (dA < -Math.PI) dA += 2 * Math.PI;
  for (let g = 0; g < gaps; g++) {
    const A = ends[g];
    const B = ends[g + 1];
    const len = walk ? walk.length / gaps : Math.hypot(centres[g + 1].x - centres[g].x, centres[g + 1].y - centres[g].y);
    const n = counts?.[g] ?? stepCount(o, A, B, len);
    const matched = matchShapes(A, B);
    const steps: PathSpec[] = [];
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      let s = lerpShape(A, B, t, matched);
      if (walk) {
        // Where the straight blend would put it, and where the spine does —
        // bent by however far the ends are off the spine's ends.
        const u = (g + t) / gaps;
        const c0 = centres[0];
        const c1 = centres[centres.length - 1];
        const s0 = walk.at(0);
        const s1 = walk.at(1);
        const on = walk.at(u);
        const want = { x: on.x + (1 - u) * (c0.x - s0.x) + u * (c1.x - s1.x), y: on.y + (1 - u) * (c0.y - s0.y) + u * (c1.y - s1.y) };
        const have = centreOf(s.subpaths) ?? want;
        let rot = 0;
        if (o.orient === 'path') {
          let d = walk.angle(u) - angle0;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          rot = d - u * dA;
        }
        const cos = Math.cos(rot);
        const sin = Math.sin(rot);
        // Turn about its own centre, then move the centre onto the spine.
        s = affinePathSpec(s, { a: cos, b: sin, c: -sin, d: cos, e: want.x - (cos * have.x - sin * have.y), f: want.y - (sin * have.x + cos * have.y) });
      }
      steps.push(s);
    }
    out.push(steps);
  }
  return out;
}

// ── Settling a layer ──

interface BlendGroupRef {
  group: VectorGroupInfo;
  node: VectorNode & { kind: 'group' };
}

function blendGroups(tree: readonly VectorNode[]): BlendGroupRef[] {
  const out: BlendGroupRef[] = [];
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (n.kind !== 'group') continue;
      if (blendOf(n.group)) out.push({ group: n.group, node: n });
      walk(n.children);
    }
  };
  walk(tree);
  return out;
}

const stepId = (groupId: string, g: number, k: number) => `${groupId}~b${g}~${k}`;

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Make every blend's steps again from its ends (see the module comment).
 * Each blend group's children become: end, its steps, end, its steps, …,
 * end, then the spine (when it has one). A blend left with fewer than two
 * ends stops being one: its steps go and the group stays a plain group.
 * Returns the same objects when nothing changed.
 */
export function settleBlends(
  tree: readonly VectorNode[] | undefined,
  paths: readonly PathSpec[],
  /** A drag preview: keep each gap's number of steps, so no shape changes
   *  its place in the list mid-drag (the commit settles for real). */
  opts: { keepCounts?: boolean } = {},
): { tree: VectorNode[] | undefined; paths: PathSpec[] } {
  const same = { tree: tree as VectorNode[] | undefined, paths: paths as PathSpec[] };
  if (!tree?.length) {
    // No groups: no blends; stray steps (a blend released elsewhere) stay as plain shapes.
    return same;
  }
  const groups = blendGroups(tree);
  const strays = paths.some((p) => p.blendStep && !groups.some((g) => g.group.id === p.blendStep!.blend));
  if (!groups.length && !strays) return same;
  const byId = new Map<string, PathSpec>();
  for (const p of paths) if (p.id) byId.set(p.id, p);
  const made = new Map<string, PathSpec>();
  const nextChildren = new Map<string, VectorNode[]>();
  const dissolve = new Set<string>();
  for (const { group, node } of groups) {
    const o = blendOf(group)!;
    const shapes = node.children.filter((c): c is { kind: 'shape'; id: string } => c.kind === 'shape');
    const others = node.children.filter((c) => c.kind !== 'shape');
    const spine = o.spine ? byId.get(o.spine) : undefined;
    const ends = shapes.map((c) => byId.get(c.id)).filter((p): p is PathSpec => !!p && !(p.blendStep?.blend === group.id) && p.id !== o.spine);
    if (ends.length < 2) {
      dissolve.add(group.id);
      nextChildren.set(group.id, [...shapes.filter((c) => !(byId.get(c.id)?.blendStep?.blend === group.id)), ...others]);
      continue;
    }
    let counts: (number | undefined)[] | undefined;
    if (opts.keepCounts) {
      counts = ends.slice(1).map(() => 0);
      for (const c of shapes) {
        const m = /~b(\d+)~\d+$/.exec(c.id);
        if (m && byId.get(c.id)?.blendStep?.blend === group.id && +m[1] < counts.length) counts[+m[1]]!++;
      }
      counts = counts.map((n) => (n ? n : undefined));
    }
    const steps = blendSteps(ends, o, spine, counts);
    const kids: VectorNode[] = [];
    ends.forEach((e, g) => {
      kids.push({ kind: 'shape', id: e.id! });
      (steps[g] ?? []).forEach((s, k) => {
        const id = stepId(group.id, g, k);
        made.set(id, { ...s, id, blendStep: { blend: group.id } });
        kids.push({ kind: 'shape', id });
      });
    });
    if (spine?.id) kids.push({ kind: 'shape', id: spine.id });
    kids.push(...others);
    nextChildren.set(group.id, kids);
  }
  // Rebuild the tree with the new children.
  const rebuild = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n) => {
      if (n.kind === 'shape') return n;
      const kids = nextChildren.get(n.group.id);
      const group = dissolve.has(n.group.id) ? (({ blend: _b, ...g }) => (void _b, g))(n.group) : n.group;
      return { kind: 'group', group, children: rebuild(kids ?? n.children) };
    });
  const nextTree = rebuild(tree);
  // The list in the new tree's order; old steps not made again are gone, and
  // a stray step is a plain shape.
  const ids: string[] = [];
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (n.kind === 'shape') ids.push(n.id);
      else walk(n.children);
    }
  };
  walk(nextTree);
  const nextPaths: PathSpec[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const m = made.get(id);
    if (m) {
      const old = byId.get(id);
      nextPaths.push(old && sameJson(old, m) ? old : m);
      continue;
    }
    const p = byId.get(id);
    if (!p) continue;
    if (p.blendStep && !groups.some((g) => g.group.id === p.blendStep!.blend && !dissolve.has(g.group.id))) {
      if (dissolve.has(p.blendStep.blend)) continue; // a dissolved blend's steps go
      const { blendStep: _s, ...plain } = p;
      void _s;
      nextPaths.push(plain);
      continue;
    }
    if (p.blendStep) continue; // an old step this pass did not make
    nextPaths.push(p);
  }
  // Shapes not in the tree (should not happen after reconcile) keep their place at the end.
  for (const p of paths) if (!p.id || !seen.has(p.id)) if (!p.blendStep) nextPaths.push(p);
  const changed = nextPaths.length !== paths.length || nextPaths.some((p, i) => p !== paths[i]) || !sameJson(nextTree, tree);
  return changed ? { tree: nextTree, paths: nextPaths } : same;
}

/** Expand: the steps become plain shapes and the group a plain group. */
export function expandBlend(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const nextTree = tree.map(function strip(n: VectorNode): VectorNode {
    if (n.kind === 'shape') return n;
    const group = n.group.id === groupId ? (({ blend: _b, ...g }) => (void _b, g))(n.group) : n.group;
    return { kind: 'group', group, children: n.children.map(strip) };
  });
  const nextPaths = paths.map((p) => {
    if (p.blendStep?.blend !== groupId) return p;
    const { blendStep: _s, ...plain } = p;
    void _s;
    return plain as PathSpec;
  });
  return { tree: nextTree, paths: nextPaths };
}

/** Release: the steps go; the ends stay, still grouped, as plain shapes. */
export function releaseBlend(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const nextTree = tree.map(function strip(n: VectorNode): VectorNode {
    if (n.kind === 'shape') return n;
    const group = n.group.id === groupId ? (({ blend: _b, ...g }) => (void _b, g))(n.group) : n.group;
    return { kind: 'group', group, children: n.children.map(strip) };
  });
  return { tree: nextTree, paths: paths.filter((p) => p.blendStep?.blend !== groupId) };
}
