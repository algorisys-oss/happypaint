import { flattenSubpath, type PathSpec, type PathStrokeStyle, type Pt, type Subpath } from '../stroke/bezier-path';
import { refitClosedRing } from './curve-refit';
import { geometryOf } from './live-corners';
import { clipMultiPolys, subpathPoints, type MultiPoly, type Ring } from './pathfinder';

/**
 * stroke-width — variable-width plain strokes (vector parity phase 6,
 * v0.248.0; Illustrator's Width tool and width profiles).
 *
 * A plain stroke may carry `widths`: points along each subpath (`t`, 0..1 of
 * its length) with a width multiplier (`w`, × `size`). Between two points the
 * width eases (smoothstep); before the first and after the last it holds. A
 * stroke without `widths` is drawn exactly as before (canvas `stroke()`).
 *
 * A stroke with widths is drawn as a fill. Its shape is the union of
 * pieces — per flattened segment the hull of two discs (radius = half the
 * width at each end), plus a wedge or join piece at each bend and the caps —
 * all wound the same way, so a nonzero fill of the pieces IS their union
 * (cheap; what the canvas draws). Export and Outline Stroke unite them
 * properly (`widthOutline`).
 *
 * Pure.
 */

export interface WidthPoint {
  /** Position along the subpath, 0..1 of its length. */
  t: number;
  /** Width there, as a multiple of the stroke's size (0 = a point). */
  w: number;
}

/** The widest a width point may make a stroke (× its size). */
export const MAX_WIDTH_MUL = 20;
/** Most width points one stroke keeps. */
export const MAX_WIDTH_POINTS = 64;

/** Does this stroke draw with a width profile? (Plain strokes only.) */
export function hasWidths(s: PathStrokeStyle | undefined): s is PathStrokeStyle & { widths: WidthPoint[] } {
  return !!s && s.kind === 'plain' && !!s.widths && s.widths.length > 0;
}

/**
 * Width points as stored: finite, `t` in 0..1, `w` in 0..MAX_WIDTH_MUL,
 * sorted, one per `t`, at most MAX_WIDTH_POINTS. Undefined when nothing is
 * left, or when every point is 1 (the plain stroke).
 */
export function cleanWidths(list: unknown): WidthPoint[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out: WidthPoint[] = [];
  for (const p of list) {
    const t = Number((p as WidthPoint)?.t);
    const w = Number((p as WidthPoint)?.w);
    if (!Number.isFinite(t) || !Number.isFinite(w)) continue;
    out.push({ t: Math.min(1, Math.max(0, t)), w: Math.min(MAX_WIDTH_MUL, Math.max(0, w)) });
  }
  out.sort((a, b) => a.t - b.t);
  const uniq = out.filter((p, i) => i === 0 || p.t - out[i - 1].t > 1e-6).slice(0, MAX_WIDTH_POINTS);
  if (!uniq.length || uniq.every((p) => Math.abs(p.w - 1) < 1e-9)) return undefined;
  return uniq;
}

/** The width multiplier at `t` (eased between points, held past the ends). */
export function widthAt(ws: readonly WidthPoint[], t: number): number {
  if (!ws.length) return 1;
  if (t <= ws[0].t) return ws[0].w;
  const last = ws[ws.length - 1];
  if (t >= last.t) return last.w;
  let i = 1;
  while (i < ws.length && ws[i].t < t) i++;
  const a = ws[i - 1];
  const b = ws[i];
  const span = b.t - a.t;
  if (span <= 1e-12) return b.w;
  const u = (t - a.t) / span;
  return a.w + (b.w - a.w) * u * u * (3 - 2 * u);
}

/** The largest multiplier the profile reaches (1 for a plain stroke). */
export function maxWidthMul(s: PathStrokeStyle | undefined): number {
  if (!hasWidths(s)) return 1;
  const ws = cleanWidths(s.widths);
  if (!ws) return 1;
  let m = 0;
  for (const p of ws) if (p.w > m) m = p.w;
  return m;
}

/** Ready-made profiles (Illustrator's Width Profile menu, roughly). */
export type WidthProfile = 'uniform' | 'taper-both' | 'taper-start' | 'taper-end' | 'bulge' | 'pinch';
export const WIDTH_PROFILES: Record<WidthProfile, { label: string; widths: WidthPoint[] | undefined }> = {
  uniform: { label: 'Uniform', widths: undefined },
  'taper-both': { label: 'Taper both ends', widths: [{ t: 0, w: 0 }, { t: 0.5, w: 1 }, { t: 1, w: 0 }] },
  'taper-start': { label: 'Taper start', widths: [{ t: 0, w: 0 }, { t: 1, w: 1 }] },
  'taper-end': { label: 'Taper end', widths: [{ t: 0, w: 1 }, { t: 1, w: 0 }] },
  bulge: { label: 'Bulge', widths: [{ t: 0, w: 0.4 }, { t: 0.5, w: 1.6 }, { t: 1, w: 0.4 }] },
  pinch: { label: 'Pinch', widths: [{ t: 0, w: 1.4 }, { t: 0.5, w: 0.3 }, { t: 1, w: 1.4 }] },
};

/** A flattened run of the stroke with the half-width at each point. */
export interface WidthLine {
  pts: Pt[];
  r: number[];
  closed: boolean;
}

/** Valid dash list, or null. */
function dashOf(s: PathStrokeStyle): number[] | null {
  const d = s.dash;
  if (!d || !d.length || !d.every((v) => Number.isFinite(v) && v >= 0) || !d.some((v) => v > 0)) return null;
  return d.length % 2 ? [...d, ...d] : [...d];
}

/** The "on" stretches [s0, s1] of a dash pattern over a run of length L. */
function dashIntervals(L: number, dash: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  let s = 0;
  let k = 0;
  let guard = 0;
  while (s < L && guard++ < 100000) {
    const len = dash[k % dash.length];
    if (k % 2 === 0 && len > 0) out.push([s, Math.min(L, s + len)]);
    s += len;
    k++;
  }
  return out;
}

/**
 * The stroke's runs, flattened (0.25 px), resampled so the width is followed
 * (no piece longer than L/128, nor than 8 px), dashed, with half-widths.
 */
export function widthLines(spec: PathSpec): WidthLine[] {
  const s = spec.stroke;
  if (!s || !(s.size > 0)) return [];
  const ws = cleanWidths(s.widths) ?? [];
  const half = s.size / 2;
  const dash = dashOf(s);
  const out: WidthLine[] = [];
  for (const sub of geometryOf(spec)) {
    const { pts: raw, closed } = subpathPoints(sub);
    if (!raw.length) continue;
    const ring = closed && raw.length > 2 ? [...raw, raw[0]] : raw;
    // Cumulative length.
    const cum = [0];
    for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + Math.hypot(ring[i].x - ring[i - 1].x, ring[i].y - ring[i - 1].y));
    const L = cum[cum.length - 1];
    if (!(L > 1e-9)) {
      out.push({ pts: [ring[0]], r: [half * widthAt(ws, 0)], closed: false });
      continue;
    }
    const step = Math.max(1, Math.min(8, L / 128));
    // Resampled points with their arc length.
    const P: Pt[] = [ring[0]];
    const S: number[] = [0];
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1];
      const b = ring[i];
      const seg = cum[i] - cum[i - 1];
      const n = Math.max(1, Math.ceil(seg / step));
      for (let k = 1; k <= n; k++) {
        const u = k / n;
        P.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
        S.push(cum[i - 1] + seg * u);
      }
    }
    const rAt = (len: number) => half * widthAt(ws, len / L);
    if (!dash) {
      const pts = closed && ring.length > raw.length ? P.slice(0, -1) : P;
      out.push({ pts, r: pts.map((_, i) => rAt(S[i])), closed: closed && raw.length > 2 });
      continue;
    }
    // Dashes: each "on" stretch is an open run of its own.
    const at = (len: number): Pt => {
      let lo = 0;
      let hi = S.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (S[mid] <= len) lo = mid;
        else hi = mid;
      }
      const span = S[hi] - S[lo] || 1;
      const u = Math.min(1, Math.max(0, (len - S[lo]) / span));
      return { x: P[lo].x + (P[hi].x - P[lo].x) * u, y: P[lo].y + (P[hi].y - P[lo].y) * u };
    };
    for (const [s0, s1] of dashIntervals(L, dash)) {
      const pts: Pt[] = [at(s0)];
      const r: number[] = [rAt(s0)];
      for (let i = 0; i < S.length; i++) {
        if (S[i] > s0 + 1e-9 && S[i] < s1 - 1e-9) {
          pts.push(P[i]);
          r.push(rAt(S[i]));
        }
      }
      if (s1 - s0 > 1e-9) {
        pts.push(at(s1));
        r.push(rAt(s1));
      }
      out.push({ pts, r, closed: false });
    }
  }
  return out;
}

const discSegments = (r: number) => (r <= 0.25 ? 12 : Math.max(16, Math.min(96, Math.ceil(Math.PI / Math.acos(1 - 0.25 / r)))));
/** Bends whose normals turn less than this get a wedge, not a disc (the
 *  wedge's chord strays under 0.25 px from the round join). */
const discTurn = (r: number) => 2 * Math.acos(Math.max(0, 1 - 0.25 / Math.max(r, 0.25)));

function disc(c: Pt, r: number): Ring {
  const n = discSegments(r);
  const ring: Ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring.push([c.x + Math.cos(a) * r, c.y + Math.sin(a) * r]);
  }
  return ring;
}

/** Twice the signed area. */
function area2(ring: Ring): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return s;
}

/**
 * The stroke's pieces, every one wound the same way (positive area), so a
 * nonzero fill of them all is their union. Empty for a stroke without size.
 */
export function widthRings(spec: PathSpec): Ring[] {
  const s = spec.stroke;
  if (!s || !(s.size > 0)) return [];
  const cap = s.cap ?? 'round';
  const join = s.join ?? 'round';
  const miterLimit = Math.max(1, s.miterLimit ?? 4);
  const rings: Ring[] = [];
  const push = (ring: Ring) => {
    if (ring.length < 3) return;
    const a = area2(ring);
    if (Math.abs(a) < 1e-12) return;
    rings.push(a > 0 ? ring : ring.reverse());
  };
  for (const line of widthLines(spec)) {
    const { pts, r, closed } = line;
    const n = pts.length;
    if (n === 1) {
      if (cap === 'round' && r[0] > 0) push(disc(pts[0], r[0]));
      continue;
    }
    const segs = closed ? n : n - 1;
    // Per segment: the two side normals (unit), or null when one end's disc
    // holds the other.
    const N: ({ n1: Pt; n2: Pt } | null)[] = [];
    for (let i = 0; i < segs; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const ra = r[i];
      const rb = r[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-9 || (ra <= 1e-9 && rb <= 1e-9)) {
        N.push(null);
        continue;
      }
      const ux = (b.x - a.x) / L;
      const uy = (b.y - a.y) / L;
      const k = (ra - rb) / L;
      if (Math.abs(k) >= 1) {
        push(ra > rb ? disc(a, ra) : disc(b, rb));
        N.push(null);
        continue;
      }
      const q = Math.sqrt(1 - k * k);
      const n1 = { x: k * ux - q * uy, y: k * uy + q * ux };
      const n2 = { x: k * ux + q * uy, y: k * uy - q * ux };
      N.push({ n1, n2 });
      // Through the centre points too, so neighbouring pieces share exact
      // vertices (and the bend pieces below fill exactly the gap between
      // them): a clean union for export, no slivers.
      push([
        [a.x, a.y],
        [a.x + ra * n1.x, a.y + ra * n1.y],
        [b.x + rb * n1.x, b.y + rb * n1.y],
        [b.x, b.y],
        [b.x + rb * n2.x, b.y + rb * n2.y],
        [a.x + ra * n2.x, a.y + ra * n2.y],
      ]);
    }
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const ri = r[i];
      const end = !closed && (i === 0 || i === n - 1);
      if (end) {
        if (ri <= 1e-9) continue;
        if (cap === 'round') push(disc(p, ri));
        else if (cap === 'square') {
          const q = pts[i === 0 ? 1 : n - 2];
          const l = Math.hypot(p.x - q.x, p.y - q.y) || 1;
          const tx = ((p.x - q.x) / l) * ri;
          const ty = ((p.y - q.y) / l) * ri;
          push([
            [p.x - ty, p.y + tx],
            [p.x - ty + tx, p.y + tx + ty],
            [p.x + ty + tx, p.y - tx + ty],
            [p.x + ty, p.y - tx],
          ]);
        }
        continue;
      }
      if (ri <= 1e-9) continue;
      const before = N[(i - 1 + segs) % segs];
      const after = N[i % segs];
      if (!before || !after) {
        push(disc(p, ri));
        continue;
      }
      // Both sides get the gap between the two pieces filled; the outside
      // of the bend in the join's style, the inside (overlapped anyway) as a
      // plain wedge, so a miter never spikes inward.
      const pv = pts[(i - 1 + n) % n];
      const nx = pts[(i + 1) % n];
      const cross = (p.x - pv.x) * (nx.y - p.y) - (p.y - pv.y) * (nx.x - p.x);
      let round = false;
      for (const [na, nb, side] of [[before.n1, after.n1, -1], [before.n2, after.n2, 1]] as [Pt, Pt, number][]) {
        const th = Math.acos(Math.max(-1, Math.min(1, na.x * nb.x + na.y * nb.y)));
        if (th < 1e-9) continue;
        const A: [number, number] = [p.x + ri * na.x, p.y + ri * na.y];
        const B: [number, number] = [p.x + ri * nb.x, p.y + ri * nb.y];
        const outer = cross === 0 || Math.sign(cross) === side;
        if (!outer || th <= discTurn(ri) || join === 'bevel') {
          push([[p.x, p.y], A, B]);
        } else if (join === 'round') {
          push([[p.x, p.y], A, B]);
          round = true;
        } else {
          // Miter: the tip where the two outer edges meet, within the limit.
          const mx = na.x + nb.x;
          const my = na.y + nb.y;
          const ml = Math.hypot(mx, my);
          const c = Math.cos(th / 2);
          if (ml > 1e-9 && c > 1e-9 && 1 / c <= miterLimit) {
            const reach = ri / c;
            push([[p.x, p.y], A, [p.x + (mx / ml) * reach, p.y + (my / ml) * reach], B]);
          } else push([[p.x, p.y], A, B]);
        }
      }
      if (round) push(disc(p, ri));
    }
  }
  return rings;
}

/** The stroke's shape as one clean multipolygon (export, Outline Stroke). */
export function widthOutline(spec: PathSpec): MultiPoly | null {
  const rings = widthRings(spec);
  if (!rings.length) return [];
  const { result, failed } = clipMultiPolys('union', rings.map((r) => [[r]]));
  return failed ? null : result;
}

/** Distance from p to segment ab, and where along it (0..1). */
function segParam(p: Pt, a: Pt, b: Pt): { d: number; u: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const u = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return { d: Math.hypot(p.x - (a.x + dx * u), p.y - (a.y + dy * u)), u };
}

/** Does the variable-width stroke cover `p` (within `slack`)? */
export function widthStrokeHit(spec: PathSpec, p: Pt, slack: number): boolean {
  for (const line of widthLines(spec)) {
    const { pts, r, closed } = line;
    const n = pts.length;
    if (n === 1) {
      if (Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= r[0] + slack) return true;
      continue;
    }
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const { d, u } = segParam(p, pts[i], pts[j]);
      if (d <= r[i] + (r[j] - r[i]) * u + slack) return true;
    }
  }
  return false;
}

/** The nearest point of a shape's outline (as drawn) to `p`. */
export interface StrokeSpot {
  /** Which subpath, and how far along it (0..1 of its length). */
  sub: number;
  t: number;
  point: Pt;
  /** Unit normal of the path there. */
  normal: Pt;
  dist: number;
}

/** Each subpath flattened, with its cumulative lengths. */
function runs(spec: PathSpec): { pts: Pt[]; cum: number[] }[] {
  return geometryOf(spec).map((sub) => {
    const { pts: raw, closed } = subpathPoints(sub);
    const pts = closed && raw.length > 2 ? [...raw, raw[0]] : raw;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { pts, cum };
  });
}

/** Where on the shape's outline `p` is nearest. Null for an empty shape. */
export function locateOnStroke(spec: PathSpec, p: Pt): StrokeSpot | null {
  let best: StrokeSpot | null = null;
  runs(spec).forEach(({ pts, cum }, si) => {
    const L = cum[cum.length - 1];
    if (!(L > 0)) return;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const { d, u } = segParam(p, a, b);
      if (best && d >= best.dist) continue;
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      best = {
        sub: si,
        t: (cum[i - 1] + (cum[i] - cum[i - 1]) * u) / L,
        point: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u },
        normal: { x: -(b.y - a.y) / l, y: (b.x - a.x) / l },
        dist: d,
      };
    }
  });
  return best;
}

/** The point `t` of the way along subpath `sub` of the shape's outline. */
export function pointAlong(spec: PathSpec, sub: number, t: number): { point: Pt; normal: Pt } | null {
  const run = runs(spec)[sub];
  if (!run || run.pts.length < 2) return null;
  const { pts, cum } = run;
  const target = t * cum[cum.length - 1];
  let i = 1;
  while (i < pts.length - 1 && cum[i] < target) i++;
  const a = pts[i - 1];
  const b = pts[i];
  const seg = cum[i] - cum[i - 1] || 1;
  const u = Math.min(1, Math.max(0, (target - cum[i - 1]) / seg));
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { point: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, normal: { x: -(b.y - a.y) / l, y: (b.x - a.x) / l } };
}

/** The stroke with a width point at `t` set to `w` (added if none is near). */
export function setWidthPoint(s: PathStrokeStyle, t: number, w: number, near = 1e-6): PathStrokeStyle {
  const list = (s.widths ?? [{ t: 0, w: 1 }, { t: 1, w: 1 }]).filter((p) => Math.abs(p.t - t) > near);
  const widths = cleanWidths([...list, { t, w }]);
  return withWidths(s, widths ?? undefined);
}

/** The stroke without the width point at index `i`. */
export function removeWidthPoint(s: PathStrokeStyle, i: number): PathStrokeStyle {
  if (!s.widths) return s;
  return withWidths(s, cleanWidths(s.widths.filter((_, k) => k !== i)));
}

/** The stroke with `widths` set (undefined = a plain, even stroke). */
export function withWidths(s: PathStrokeStyle, widths: WidthPoint[] | undefined): PathStrokeStyle {
  const { widths: _old, ...rest } = s;
  void _old;
  return widths && widths.length ? { ...rest, widths: widths.map((p) => ({ ...p })) } : rest;
}

/**
 * A width-profile stroke as a filled shape in its colour (for SVG / PDF,
 * which have no variable-width stroke). Null when there is nothing to draw.
 */
export function widthStrokeAsFill(spec: PathSpec): PathSpec | null {
  const s = spec.stroke;
  if (!hasWidths(s) || !(s.size > 0) || !(s.opacity > 0)) return null;
  const area = widthOutline(spec);
  if (!area || !area.length) return null;
  const subpaths = widthSubpaths(area);
  if (!subpaths.length) return null;
  return { subpaths, fill: { color: [...s.color] as [number, number, number], opacity: s.opacity }, fillRule: 'nonzero' };
}

const polyArea = (pts: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x - pts[i].x) * (pts[j].y + pts[i].y);
  return a / 2;
};

/** Douglas–Peucker on a closed ring: no dropped point strays over `tol`. */
function thinRing(pts: Pt[], tol: number): Pt[] {
  const n = pts.length;
  if (n <= 3) return pts;
  // Split at point 0 and the point farthest from it: two open chains.
  let far = 0;
  let fd = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, n]];
  while (stack.length) {
    const [i0, i1] = stack.pop()!;
    const A = pts[i0];
    const B = pts[i1 % n];
    const lx = B.x - A.x;
    const ly = B.y - A.y;
    const l = Math.hypot(lx, ly);
    let worst = -1;
    let wd = tol;
    for (let i = i0 + 1; i < i1; i++) {
      const P = pts[i];
      const d = l > 1e-12 ? Math.abs(lx * (A.y - P.y) - (A.x - P.x) * ly) / l : Math.hypot(P.x - A.x, P.y - A.y);
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([i0, worst], [worst, i1]);
    }
  }
  const out = pts.filter((_, i) => keep[i]);
  return out.length >= 3 ? out : pts;
}

/**
 * A width outline as subpaths: refitted to curves where the refit keeps the
 * area (within 1 %), else the polygon itself, thinned to 0.05 px — the refit
 * reads a long thin taper's gently curving sides as straight and loses it.
 */
export function widthSubpaths(mp: MultiPoly): Subpath[] {
  const out: Subpath[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      let pts = ring.map(([x, y]) => ({ x, y }));
      if (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts = pts.slice(0, -1);
      if (pts.length < 3) continue;
      const want = Math.abs(polyArea(pts));
      const anchors = refitClosedRing(pts);
      if (anchors.length >= 3) {
        const got = Math.abs(polyArea(flattenSubpath({ closed: true, anchors }, 1)));
        if (Math.abs(got - want) <= want * 0.01 + 0.5) {
          out.push({ closed: true, anchors });
          continue;
        }
      }
      const kept = thinRing(pts, 0.05);
      if (kept.length >= 3) out.push({ closed: true, anchors: kept.map((p) => ({ x: p.x, y: p.y, kind: 'corner' as const })) });
    }
  }
  return out;
}
