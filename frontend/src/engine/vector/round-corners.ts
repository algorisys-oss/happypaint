import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { cubicAt, segmentControls, segmentIsCurved } from '../stroke/bezier-path';
import { CORNER_DEG } from './simplify';
import { bakeCorners } from './live-corners';

/**
 * round-corners — Round Corners for vector shapes (Path ▾ ▸ Round Corners…,
 * v0.242.0; docs/pro-vector-roadmap.md, parity phase 1). Illustrator's Round
 * Corners effect, expanded; Inkscape's fillet.
 *
 * Every corner anchor (a tangent break; the ends of an open path are left
 * alone) is replaced by a circular arc of radius `r` tangent to both sides:
 *
 *   interior angle α between the two sides, cut-back d = r / tan(α/2)
 *
 * The cut-back is clamped to half of each neighbouring side, so the corners of
 * a short side meet in its middle instead of overlapping (a square rounded by
 * more than half its side becomes a circle). The arc is one cubic whose
 * handles are h = (4/3)·tan(φ/4)·r along the side tangents (φ = π − α, the
 * turn), the standard circular-arc cubic; with the clamp, r = d·tan(α/2).
 * Curved sides are cut at the matching arc length and keep their shape.
 *
 * Pure; O(anchors). Cusps (α < 1°) are skipped: no arc fits them.
 */

type Cubic = [Pt, Pt, Pt, Pt];

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: Pt) => Math.hypot(a.x, a.y);
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function unit(a: Pt): Pt {
  const l = len(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

/** de Casteljau split of a cubic at t. */
function split(c: Cubic, t: number): [Cubic, Cubic] {
  const ab = lerp(c[0], c[1], t), bc = lerp(c[1], c[2], t), cd = lerp(c[2], c[3], t);
  const abc = lerp(ab, bc, t), bcd = lerp(bc, cd, t);
  const m = lerp(abc, bcd, t);
  return [[c[0], ab, abc, m], [m, bcd, cd, c[3]]];
}

const SAMPLES = 48;
/** Cumulative arc length at SAMPLES+1 even t steps. */
function lengthTable(c: Cubic): Float64Array {
  const tab = new Float64Array(SAMPLES + 1);
  let prev = c[0];
  for (let i = 1; i <= SAMPLES; i++) {
    const p = cubicAt(c[0], c[1], c[2], c[3], i / SAMPLES);
    tab[i] = tab[i - 1] + len(sub(p, prev));
    prev = p;
  }
  return tab;
}
/** t at arc length s (linear in the table). */
function tAt(tab: Float64Array, s: number): number {
  const L = tab[SAMPLES];
  if (s <= 0) return 0;
  if (s >= L) return 1;
  let lo = 0, hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tab[mid] < s) lo = mid;
    else hi = mid;
  }
  const f = (s - tab[lo]) / Math.max(1e-12, tab[hi] - tab[lo]);
  return (lo + f) / SAMPLES;
}

/** Cubic derivative at t. */
function deriv(c: Cubic, t: number): Pt {
  const mt = 1 - t;
  const a = 3 * mt * mt, b = 6 * mt * t, d = 3 * t * t;
  return {
    x: a * (c[1].x - c[0].x) + b * (c[2].x - c[1].x) + d * (c[3].x - c[2].x),
    y: a * (c[1].y - c[0].y) + b * (c[2].y - c[1].y) + d * (c[3].y - c[2].y),
  };
}

/** Unit tangent leaving the cubic's start / arriving at its end (forward). */
function startDir(c: Cubic): Pt {
  for (const q of [c[1], c[2], c[3]]) if (len(sub(q, c[0])) > 1e-9) return unit(sub(q, c[0]));
  return { x: 0, y: 0 };
}
function endDir(c: Cubic): Pt {
  for (const q of [c[2], c[1], c[0]]) if (len(sub(c[3], q)) > 1e-9) return unit(sub(c[3], q));
  return { x: 0, y: 0 };
}

/**
 * Round the corners of one subpath; the same object when there is none to
 * round. `r` is one radius for every corner (Round Corners…), or a radius
 * per anchor index (live corners, v0.247.0; 0 = leave sharp).
 */
export function roundSubpathCorners(sp: Subpath, r: number | ((i: number) => number)): Subpath {
  const A = sp.anchors;
  const n = A.length;
  const rAt = typeof r === 'number' ? () => r : r;
  if ((typeof r === 'number' && !(r > 0)) || n < 2) return sp;
  const segCount = sp.closed ? n : n - 1;
  const segs = Array.from({ length: segCount }, (_, s) => {
    const a = A[s], b = A[(s + 1) % n];
    const c = segmentControls(a, b) as Cubic;
    const straight = !segmentIsCurved(a, b);
    // A straight side needs only its length; the table is for curves.
    const tab = straight ? null : lengthTable(c);
    return { c, straight, tab, L: tab ? tab[SAMPLES] : len(sub(c[3], c[0])), start: startDir(c), end: endDir(c) };
  });
  // Cut-back per anchor (0 = not rounded).
  const cut = new Float64Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    if (!sp.closed && (i === 0 || i === n - 1)) continue;
    const ri = rAt(i);
    if (!(ri > 0)) continue;
    const inSeg = segs[(i - 1 + segCount) % segCount];
    const outSeg = segs[i % segCount];
    const arrive = inSeg.end;
    const leave = outSeg.start;
    // Interior angle between the side going back and the side going on. A
    // corner is a turn of more than CORNER_DEG (simplify's test, from the
    // directions already at hand); a cusp (α < 1°) has no arc that fits.
    const cosA = Math.max(-1, Math.min(1, -(arrive.x * leave.x + arrive.y * leave.y)));
    const alpha = Math.acos(cosA);
    // The command rounds only real corners; a live radius (set on that very
    // point) rounds any turn of at least 1°.
    const minTurn = typeof r === 'number' ? CORNER_DEG : 1;
    if (alpha > Math.PI - (minTurn * Math.PI) / 180 || alpha < Math.PI / 180) continue;
    const d = Math.min(ri / Math.tan(alpha / 2), inSeg.L / 2, outSeg.L / 2);
    if (d > 1e-6) {
      cut[i] = d;
      any = true;
    }
  }
  if (!any) return sp;
  // Trim each side by the cut-backs at its two ends.
  // Each trimmed side keeps the original curve's direction at its two cut
  // points: where two fillets meet mid-side the side shrinks to nothing and
  // has no direction of its own.
  type Side = { c: Cubic; straight: boolean; d0: Pt; d1: Pt };
  const trimmed: Side[] = segs.map((g, s) => {
    const d0 = cut[s];
    const d1 = cut[(s + 1) % n];
    if (g.straight) {
      const dir = unit(sub(g.c[3], g.c[0]));
      if (!d0 && !d1) return { c: g.c, straight: true, d0: dir, d1: dir };
      // A straight side's cubic has collapsed handles, so it does not move
      // linearly in t: trim it as the line it is.
      const a = lerp(g.c[0], g.c[3], d0 / g.L);
      const b = lerp(g.c[0], g.c[3], 1 - d1 / g.L);
      return { c: [a, a, b, b] as Cubic, straight: true, d0: dir, d1: dir };
    }
    const t0 = d0 ? tAt(g.tab!, d0) : 0;
    const t1 = d1 ? tAt(g.tab!, g.L - d1) : 1;
    let c = g.c;
    if (t0 > 0) c = split(c, t0)[1];
    if (t1 < 1) c = split(c, t0 < 1 ? (t1 - t0) / (1 - t0) : 1)[0];
    const dirAt = (t: number, fallback: Pt) => {
      const v = unit(deriv(g.c, t));
      return len(v) > 0 ? v : fallback;
    };
    return { c, straight: false, d0: dirAt(t0, startDir(c)), d1: dirAt(t1, endDir(c)) };
  });
  const out: PathAnchor[] = [];
  const handleOut = (a: PathAnchor, g: Side) => {
    if (!g.straight) {
      a.outX = g.c[1].x - g.c[0].x;
      a.outY = g.c[1].y - g.c[0].y;
    }
  };
  const handleIn = (a: PathAnchor, g: Side) => {
    if (!g.straight) {
      a.inX = g.c[2].x - g.c[3].x;
      a.inY = g.c[2].y - g.c[3].y;
    }
  };
  for (let i = 0; i < n; i++) {
    const inG = sp.closed || i > 0 ? trimmed[(i - 1 + segCount) % segCount] : null;
    const outG = sp.closed || i < n - 1 ? trimmed[i % segCount] : null;
    if (!cut[i] || !inG || !outG) {
      const a: PathAnchor = { x: A[i].x, y: A[i].y, kind: A[i].kind };
      if (inG) handleIn(a, inG);
      else if (A[i].inX !== undefined) {
        a.inX = A[i].inX;
        a.inY = A[i].inY;
      }
      if (outG) handleOut(a, outG);
      else if (A[i].outX !== undefined) {
        a.outX = A[i].outX;
        a.outY = A[i].outY;
      }
      out.push(a);
      continue;
    }
    // The fillet: from the end of the trimmed incoming side to the start of the
    // trimmed outgoing side, tangent to both.
    const p1 = inG.c[3];
    const p2 = outG.c[0];
    const u1 = inG.d1;
    const u2 = outG.d0;
    const phi = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
    // Radius actually used (the cut may have been clamped), then the handle.
    const rr = cut[i] / Math.tan(phi / 2) || 0;
    const h = (4 / 3) * Math.tan(phi / 4) * rr;
    const q1: PathAnchor = { x: p1.x, y: p1.y, kind: 'corner', outX: u1.x * h, outY: u1.y * h };
    handleIn(q1, inG);
    const q2: PathAnchor = { x: p2.x, y: p2.y, kind: 'corner', inX: -u2.x * h, inY: -u2.y * h };
    handleOut(q2, outG);
    if (q1.inX !== undefined) q1.kind = 'smooth';
    if (q2.outX !== undefined) q2.kind = 'smooth';
    out.push(q1, q2);
  }
  // Where two fillets met in the middle of a side (clamped cuts), the side has
  // shrunk to nothing: merge its two ends into one smooth anchor.
  const merged: PathAnchor[] = [];
  for (const a of out) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.x - a.x) < 1e-6 && Math.abs(prev.y - a.y) < 1e-6) {
      prev.outX = a.outX;
      prev.outY = a.outY;
      if (prev.outX === undefined) {
        delete prev.outX;
        delete prev.outY;
      }
      prev.kind = prev.inX !== undefined && prev.outX !== undefined ? 'smooth' : 'corner';
      continue;
    }
    merged.push(a);
  }
  if (sp.closed && merged.length > 1) {
    const first = merged[0];
    const last = merged[merged.length - 1];
    if (Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) {
      merged.pop();
      if (last.inX !== undefined) {
        first.inX = last.inX;
        first.inY = last.inY;
      }
      first.kind = first.inX !== undefined && first.outX !== undefined ? 'smooth' : 'corner';
    }
  }
  return { closed: sp.closed, anchors: merged };
}

/** Round every corner of a shape; style untouched. The same object if none. */
export function roundSpecCorners(spec: PathSpec, r: number): PathSpec {
  spec = bakeCorners(spec); // live corners become real points first (v0.247.0)
  let changed = false;
  const subpaths = spec.subpaths.map((sp) => {
    const s = roundSubpathCorners(sp, r);
    if (s !== sp) changed = true;
    return s;
  });
  if (!changed) return spec;
  // New geometry leaves the symbol instance (see simplifySpec); the id stays.
  const { symbol: _link, ...rest } = spec;
  void _link;
  return { ...rest, subpaths };
}
