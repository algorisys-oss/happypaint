import { cubicAt, segmentControls, type PathAnchor, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { bakeCorners } from './live-corners';
import { JOIN_SNAP, mergeAnchors, reverseSubpath, unlinkSymbol } from './join';
import { fitCubics } from './simplify';

/**
 * path-brushes — the vector toolbox's Smooth, Path Eraser and Join tools
 * (v0.259.1, as Illustrator's). Each works along a drag in document space:
 *
 * - **Smooth**: the part of an outline under the drag is resampled, relaxed
 *   and refitted with fewer points; each pass smooths more. The ends of the
 *   smoothed part keep their tangents, so it joins the rest without a kink.
 * - **Path Eraser**: the part of an outline under the drag goes; a closed
 *   outline opens, an open one splits.
 * - **Join**: a drag from one open end to another joins them (the same
 *   shape's two ends close it).
 *
 * Pure: specs in, specs out. Live corners and roughen are baked first, as
 * Scissors does, so the tools work on the outline as drawn.
 */

type Cubic = [Pt, Pt, Pt, Pt];

const lerp = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** Distance from `p` to the polyline (a single point is a dot). */
export function distToPolyline(p: Pt, poly: readonly Pt[]): number {
  if (!poly.length) return Infinity;
  if (poly.length === 1) return Math.hypot(p.x - poly[0].x, p.y - poly[0].y);
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

const isStraight = (a: PathAnchor, b: PathAnchor) => a.outX === undefined && b.inX === undefined;

/** The part of a cubic between t0 and t1 (de Casteljau twice). */
function subCubic(c: Cubic, t0: number, t1: number): Cubic {
  const left = (q: Cubic, t: number): Cubic => {
    const P = lerp(q[0], q[1], t);
    const Q = lerp(q[1], q[2], t);
    const R = lerp(q[2], q[3], t);
    const S = lerp(P, Q, t);
    const T = lerp(Q, R, t);
    return [q[0], P, S, lerp(S, T, t)];
  };
  const right = (q: Cubic, t: number): Cubic => {
    const P = lerp(q[0], q[1], t);
    const Q = lerp(q[1], q[2], t);
    const R = lerp(q[2], q[3], t);
    const S = lerp(P, Q, t);
    const T = lerp(Q, R, t);
    return [lerp(S, T, t), T, R, q[3]];
  };
  const a = t1 < 1 ? left(c, t1) : c;
  return t0 > 0 ? right(a, t0 / t1) : a;
}

/** Points along one segment, about `step` apart (at least 8). */
function samples(c: Cubic, step: number): number {
  const L = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y) + Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y);
  return Math.max(8, Math.min(512, Math.ceil(L / Math.max(0.25, step))));
}

const segCount = (sp: Subpath) => (sp.anchors.length < 2 ? 0 : sp.closed ? sp.anchors.length : sp.anchors.length - 1);

// ── Path Eraser ─────────────────────────────────────────────────────────

interface Span {
  seg: number;
  t0: number;
  t1: number;
}

/** The kept spans of each segment: where the outline is farther than `r` from the drag. */
function keptSpans(sp: Subpath, poly: readonly Pt[], r: number): { spans: Span[][]; erased: boolean } {
  const A = sp.anchors;
  const n = A.length;
  const spans: Span[][] = [];
  let erased = false;
  for (let g = 0; g < segCount(sp); g++) {
    const c = segmentControls(A[g], A[(g + 1) % n]) as Cubic;
    const inside = (t: number) => distToPolyline(cubicAt(c[0], c[1], c[2], c[3], t), poly) <= r;
    const k = samples(c, r / 4);
    const out: Span[] = [];
    let prevT = 0;
    let prevIn = inside(0);
    let start: number | null = prevIn ? null : 0;
    const edge = (lo: number, hi: number, loIn: boolean) => {
      for (let i = 0; i < 18; i++) {
        const m = (lo + hi) / 2;
        if (inside(m) === loIn) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    };
    for (let j = 1; j <= k; j++) {
      const t = j / k;
      const isIn = inside(t);
      if (isIn !== prevIn) {
        const e = edge(prevT, t, prevIn);
        if (isIn && start !== null) {
          out.push({ seg: g, t0: start, t1: e });
          start = null;
        } else if (!isIn) start = e;
      }
      if (isIn) erased = true;
      prevT = t;
      prevIn = isIn;
    }
    if (start !== null) out.push({ seg: g, t0: start, t1: 1 });
    if (inside(0)) erased = true;
    spans.push(out);
  }
  return { spans, erased };
}

/** One run of spans as an open subpath. */
function spansToSubpath(A: readonly PathAnchor[], run: Span[]): Subpath | null {
  const n = A.length;
  const out: PathAnchor[] = [];
  let length = 0;
  for (let i = 0; i < run.length; i++) {
    const s = run[i];
    const a = A[s.seg];
    const b = A[(s.seg + 1) % n];
    const c = subCubic(segmentControls(a, b) as Cubic, s.t0, s.t1);
    length += Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y);
    const straight = isStraight(a, b);
    if (i === 0) {
      const first: PathAnchor = { x: c[0].x, y: c[0].y, kind: s.t0 === 0 ? a.kind : 'corner' };
      if (!straight) {
        first.outX = c[1].x - c[0].x;
        first.outY = c[1].y - c[0].y;
      }
      out.push(first);
    } else if (!straight) {
      const prev = out[out.length - 1];
      prev.outX = c[1].x - c[0].x;
      prev.outY = c[1].y - c[0].y;
    }
    const end: PathAnchor = { x: c[3].x, y: c[3].y, kind: s.t1 === 1 && i < run.length - 1 ? b.kind : 'corner' };
    if (!straight) {
      end.inX = c[2].x - c[3].x;
      end.inY = c[2].y - c[3].y;
    }
    out.push(end);
  }
  if (out.length < 2 || length < 0.5) return null;
  return { closed: false, anchors: out };
}

/** The open subpaths left of `sp` once the outline within `r` of the drag goes; null when untouched. */
function eraseSubpath(sp: Subpath, poly: readonly Pt[], r: number): Subpath[] | null {
  const { spans, erased } = keptSpans(sp, poly, r);
  if (!erased) return null;
  const runs: Span[][] = [];
  let cur: Span[] | null = null;
  for (const segSpans of spans) {
    for (const s of segSpans) {
      if (cur && s.t0 === 0 && cur[cur.length - 1].t1 === 1) cur.push(s);
      else runs.push((cur = [s]));
      if (s.t1 < 1) cur = null;
    }
    if (!segSpans.length) cur = null;
  }
  // A closed outline: the run through its first anchor continues the last one.
  if (sp.closed && runs.length > 1) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (first[0].seg === 0 && first[0].t0 === 0 && last[last.length - 1].seg === spans.length - 1 && last[last.length - 1].t1 === 1) {
      runs[0] = [...last, ...first];
      runs.pop();
    }
  }
  return runs.map((run) => spansToSubpath(sp.anchors, run)).filter((s): s is Subpath => !!s);
}

/**
 * The Path Eraser on one shape: null when the drag missed its outline,
 * else what is left — several shapes when a one-outline shape splits (the
 * first keeps the id; the rest are new objects), one shape for a shape with
 * several outlines, none when all of it went.
 */
export function eraseAlong(spec: PathSpec, poly: readonly Pt[], radius: number): PathSpec[] | null {
  const baked = bakeCorners(spec);
  let touched = false;
  const subs: Subpath[][] = baked.subpaths.map((sp) => {
    const r = eraseSubpath(sp, poly, radius);
    if (!r) return [sp];
    touched = true;
    return r;
  });
  if (!touched) return null;
  const rest = unlinkSymbol(baked);
  // A width profile runs along the whole old outline: the pieces lose it.
  if (rest.stroke && 'widths' in rest.stroke) {
    const { widths: _w, ...st } = rest.stroke;
    void _w;
    rest.stroke = st as typeof rest.stroke;
  }
  if (baked.subpaths.length === 1) {
    return subs[0].map((sp, i) => {
      if (i === 0) return { ...rest, subpaths: [sp] };
      const { id: _id, ...noId } = rest;
      void _id;
      return { ...noId, subpaths: [sp] };
    });
  }
  const all = subs.flat();
  return all.length ? [{ ...rest, subpaths: all }] : [];
}

// ── Smooth ──────────────────────────────────────────────────────────────

/** Points every `step` along a polyline, both ends kept. */
function resample(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    let d = step - carry;
    while (d < L) {
      out.push(lerp(a, b, d / L));
      d += step;
    }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) < step * 0.4 && out.length > 1) out[out.length - 1] = last;
  else out.push(last);
  return out;
}

/** Tangent leaving anchor `a` toward `b` (unit), or null when it has none. */
function leaving(a: PathAnchor, b: PathAnchor): Pt | null {
  const [p0, p1, p2, p3] = segmentControls(a, b);
  for (const q of [p1, p2, p3]) {
    const L = Math.hypot(q.x - p0.x, q.y - p0.y);
    if (L > 1e-9) return { x: (q.x - p0.x) / L, y: (q.y - p0.y) / L };
  }
  return null;
}

/**
 * Smooth the anchors `from..to` (index order, wrapping on a closed outline)
 * of `sp`: the run is flattened, relaxed and refitted. Ends stay put; an end
 * keeps the tangent of the outline beyond it, so the join stays smooth.
 */
function smoothRun(sp: Subpath, from: number, count: number, step: number, tol: number): PathAnchor[] | null {
  const A = sp.anchors;
  const n = A.length;
  const at = (k: number) => A[(from + k) % n];
  const pts: Pt[] = [{ x: at(0).x, y: at(0).y }];
  for (let s = 0; s < count; s++) {
    const c = segmentControls(at(s), at(s + 1)) as Cubic;
    const k = samples(c, 1);
    for (let j = 1; j <= k; j++) pts.push(cubicAt(c[0], c[1], c[2], c[3], j / k));
  }
  let q = resample(pts, step);
  if (q.length < 3) return null;
  // Relax: each inner point moves toward its neighbours' midpoint.
  for (let pass = 0; pass < 4; pass++) {
    const nq = q.map((p) => ({ ...p }));
    for (let i = 1; i + 1 < q.length; i++) {
      nq[i].x = (q[i - 1].x + 2 * q[i].x + q[i + 1].x) / 4;
      nq[i].y = (q[i - 1].y + 2 * q[i].y + q[i + 1].y) / 4;
    }
    q = nq;
  }
  // The outline beyond each end decides its tangent (an end of an open path
  // has nothing beyond it: the fit picks one).
  const startOpenEnd = !sp.closed && from === 0;
  const endIdx = (from + count) % n;
  const endOpenEnd = !sp.closed && endIdx === n - 1;
  const t1 = startOpenEnd || at(0).kind === 'corner' ? undefined : (() => {
    const back = leaving(at(0), A[(from - 1 + n) % n]);
    return back ? { x: -back.x, y: -back.y } : undefined;
  })();
  const t2 = endOpenEnd || at(count).kind === 'corner' ? undefined : (() => {
    const fwd = leaving(at(count), A[(endIdx + 1) % n]);
    return fwd ? { x: -fwd.x, y: -fwd.y } : undefined;
  })();
  const cubics = fitCubics(q, tol, t1, t2);
  if (!cubics.length || cubics.length >= count + 1) {
    // No fewer segments than before: still take it if the old run had corners
    // inside it (the point of the tool is to round them off).
    let innerCorners = false;
    for (let k = 1; k < count; k++) if (at(k).kind === 'corner') innerCorners = true;
    if (!cubics.length || !innerCorners) return null;
  }
  const out: PathAnchor[] = [];
  cubics.forEach((c, i) => {
    if (i === 0) {
      const s0 = at(0);
      out.push({ ...s0, outX: c[1].x - c[0].x, outY: c[1].y - c[0].y });
    } else {
      const prev = out[out.length - 1];
      prev.outX = c[1].x - c[0].x;
      prev.outY = c[1].y - c[0].y;
    }
    const last = i === cubics.length - 1;
    const end: PathAnchor = last ? { ...at(count) } : { x: c[3].x, y: c[3].y, kind: 'smooth' };
    end.inX = c[2].x - c[3].x;
    end.inY = c[2].y - c[3].y;
    out.push(end);
  });
  // The run's ends are the original anchors at their original place.
  out[0].x = at(0).x;
  out[0].y = at(0).y;
  out[out.length - 1].x = at(count).x;
  out[out.length - 1].y = at(count).y;
  return out;
}

/**
 * Smooth on one shape: the outline segments within `radius` of the drag,
 * resampled every `step` px, relaxed and refitted within `tol`. Null when
 * the drag missed or nothing changed.
 */
export function smoothAlong(spec: PathSpec, poly: readonly Pt[], radius: number, tol = 1, step = Math.max(2, radius / 3)): PathSpec | null {
  const baked = bakeCorners(spec);
  let changed = false;
  const subpaths = baked.subpaths.map((sp) => {
    const A = sp.anchors;
    const n = A.length;
    const segs = segCount(sp);
    if (segs < 2) return sp;
    const hit: boolean[] = [];
    for (let g = 0; g < segs; g++) {
      const c = segmentControls(A[g], A[(g + 1) % n]) as Cubic;
      const k = samples(c, radius / 3);
      let h = false;
      for (let j = 0; j <= k && !h; j++) h = distToPolyline(cubicAt(c[0], c[1], c[2], c[3], j / k), poly) <= radius;
      hit.push(h);
    }
    if (!hit.some(Boolean)) return sp;
    // Runs of touched segments; on a closed outline start after an untouched one.
    const all = hit.every(Boolean);
    const offset = sp.closed && !all ? (hit.lastIndexOf(false) + 1) % segs : 0;
    const runs: { from: number; count: number }[] = [];
    for (let k = 0; k < segs; k++) {
      const g = (offset + k) % segs;
      if (!hit[g]) continue;
      const last = runs[runs.length - 1];
      if (last && (last.from + last.count) % n === g && k > 0 && hit[(g - 1 + segs) % segs]) last.count++;
      else runs.push({ from: g, count: 1 });
    }
    if (sp.closed && all) {
      // The whole loop: smooth it as two halves, so the fit has ends to hold.
      const half = Math.max(1, Math.floor(segs / 2));
      runs.length = 0;
      runs.push({ from: 0, count: half }, { from: half, count: segs - half });
    }
    // Replace runs from the last to the first, so earlier indexes stay put. A
    // run that wraps past the first anchor goes last, moved by what the
    // others added or removed before it, then splices through the wrap.
    let anchors = A.map((a) => ({ ...a }));
    let touched = false;
    const wraps = (r: { from: number; count: number }) => r.from + r.count > n - 1;
    const plain = runs.filter((r) => !wraps(r)).sort((x, y) => y.from - x.from);
    const wrap = runs.find(wraps);
    let shift = 0;
    for (const r of plain) {
      const repl = smoothRun({ closed: sp.closed, anchors }, r.from, r.count, step, tol);
      if (!repl) continue;
      touched = true;
      anchors = [...anchors.slice(0, r.from), ...repl, ...anchors.slice(r.from + r.count + 1)];
      if (wrap && r.from < wrap.from) shift += repl.length - (r.count + 1);
    }
    if (wrap) {
      const from = wrap.from + shift;
      const repl = smoothRun({ closed: sp.closed, anchors }, from, wrap.count, step, tol);
      if (repl) {
        touched = true;
        const rot = [...anchors.slice(from), ...anchors.slice(0, from)];
        anchors = [...repl, ...rot.slice(wrap.count + 1)];
      }
    }
    if (!touched) return sp;
    changed = true;
    return { closed: sp.closed, anchors };
  });
  if (!changed) return null;
  return { ...unlinkSymbol(baked), subpaths };
}

// ── Join ────────────────────────────────────────────────────────────────

/** An open end of a shape: which shape, and its first or last anchor. */
export interface OpenEnd {
  index: number;
  atStart: boolean;
}

/** The open end nearest `p` within `tol`, among one-outline open shapes. */
export function openEndNear(specs: readonly { index: number; spec: PathSpec }[], p: Pt, tol: number, not?: OpenEnd): OpenEnd | null {
  let best: OpenEnd | null = null;
  let bestD = tol;
  for (const { index, spec } of specs) {
    if (spec.subpaths.length !== 1 || spec.subpaths[0].closed) continue;
    const A = spec.subpaths[0].anchors;
    if (A.length < 2) continue;
    for (const atStart of [true, false]) {
      if (not && not.index === index && not.atStart === atStart) continue;
      const a = atStart ? A[0] : A[A.length - 1];
      const d = Math.hypot(a.x - p.x, a.y - p.y);
      if (d <= bestD) {
        bestD = d;
        best = { index, atStart };
      }
    }
  }
  return best;
}

/**
 * Join two ends: of the same shape, close it; of two shapes, one open path
 * running from `a`'s other end through the joined ends to `b`'s other end.
 * Ends within a hair merge into one anchor; farther ends get a straight
 * segment. The result keeps `keep`'s style and id.
 */
export function joinEnds(aSpec: PathSpec, aAtStart: boolean, bSpec: PathSpec | null, bAtStart: boolean, keep: 'a' | 'b' = 'b'): PathSpec | null {
  const a = aSpec.subpaths[0];
  if (!a || a.closed || aSpec.subpaths.length !== 1) return null;
  if (!bSpec) {
    const A = a.anchors.map((x) => ({ ...x }));
    if (A.length < 2) return null;
    if (A.length > 2 && Math.hypot(A[0].x - A[A.length - 1].x, A[0].y - A[A.length - 1].y) <= JOIN_SNAP) {
      const last = A.pop()!;
      A[0] = mergeAnchors(last, A[0]);
    }
    return { ...unlinkSymbol(aSpec), subpaths: [{ closed: true, anchors: A }] };
  }
  const b = bSpec.subpaths[0];
  if (!b || b.closed || bSpec.subpaths.length !== 1) return null;
  const A = (aAtStart ? reverseSubpath(a) : a).anchors.map((x) => ({ ...x }));
  const B = (bAtStart ? b : reverseSubpath(b)).anchors.map((x) => ({ ...x }));
  const ae = A[A.length - 1];
  const bs = B[0];
  const anchors = Math.hypot(ae.x - bs.x, ae.y - bs.y) <= JOIN_SNAP ? [...A.slice(0, -1), mergeAnchors(ae, bs), ...B.slice(1)] : [...A, ...B];
  return { ...unlinkSymbol(keep === 'a' ? aSpec : bSpec), subpaths: [{ closed: false, anchors }] };
}
