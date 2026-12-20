/**
 * glyph-trace — turn an anti-aliased coverage image (text drawn by the real
 * renderer) into closed cubic Bézier outlines. The fallback for Create
 * Outlines when the font file cannot be read (docs/graphics/07).
 *
 * 1. Marching squares at coverage 0.5: each 2×2 cell of pixel centres whose
 *    corners straddle the threshold gives a segment between interpolated
 *    edge crossings; segments are linked into closed loops through the grid
 *    edges they share (every crossing edge belongs to exactly two cells, the
 *    image being padded with empty pixels). Saddles are decided by the cell
 *    centre's average.
 * 2. Corners: a loop point where the direction turns by more than
 *    `cornerDeg` over a short window (glyph stems, serifs).
 * 3. Each run between corners (or a whole smooth loop, split in two) is fitted
 *    with cubics by least squares (Schneider's method), splitting where the
 *    error exceeds `tolerance` px. Joins inside a run share a tangent, so the
 *    anchors there are smooth.
 *
 * Our own code (no Potrace). Output is in image px; the caller maps it.
 */

export interface Pt {
  x: number;
  y: number;
}

/** One cubic piece: from p0 with handles c1, c2 to p3. */
export type Cubic = [Pt, Pt, Pt, Pt];

export interface TracedLoop {
  /** Closed: the last piece ends where the first begins. */
  pieces: Cubic[];
  /** Whether the start of each piece is a corner. */
  corner: boolean[];
}

/** Closed polylines at `threshold` (0..1) of `alpha` (row-major, w × h, 0..255). */
export function marchingSquares(alpha: ArrayLike<number>, w: number, h: number, threshold = 0.5): Pt[][] {
  const t = threshold * 255;
  // Padded: pixel (x, y) of the image is cell corner (x + 1, y + 1).
  const W = w + 2;
  const H = h + 2;
  const v = (x: number, y: number) => (x <= 0 || y <= 0 || x > w || y > h ? 0 : alpha[(y - 1) * w + (x - 1)]);
  // Crossing points keyed by grid edge: horizontal edge (x,y)-(x+1,y) id 2·(y·W+x), vertical (x,y)-(x,y+1) id 2·(y·W+x)+1.
  const point = new Map<number, Pt>();
  const ends = new Map<number, number[]>(); // edge → the edges it is joined to
  const cross = (x0: number, y0: number, x1: number, y1: number): Pt => {
    const a = v(x0, y0);
    const b = v(x1, y1);
    const f = a === b ? 0.5 : (t - a) / (b - a);
    // Pixel centre of padded corner (x, y) is at image coords (x − 0.5, y − 0.5).
    return { x: x0 + (x1 - x0) * f - 0.5, y: y0 + (y1 - y0) * f - 0.5 };
  };
  const hEdge = (x: number, y: number) => 2 * (y * W + x);
  const vEdge = (x: number, y: number) => 2 * (y * W + x) + 1;
  const link = (e1: number, e2: number) => {
    (ends.get(e1) ?? ends.set(e1, []).get(e1)!).push(e2);
    (ends.get(e2) ?? ends.set(e2, []).get(e2)!).push(e1);
  };
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const a = v(x, y) >= t; // top-left
      const b = v(x + 1, y) >= t; // top-right
      const c = v(x + 1, y + 1) >= t; // bottom-right
      const d = v(x, y + 1) >= t; // bottom-left
      if (a === b && b === c && c === d) continue;
      const T = hEdge(x, y);
      const R = vEdge(x + 1, y);
      const B = hEdge(x, y + 1);
      const L = vEdge(x, y);
      if (a !== b && !point.has(T)) point.set(T, cross(x, y, x + 1, y));
      if (b !== c && !point.has(R)) point.set(R, cross(x + 1, y, x + 1, y + 1));
      if (d !== c && !point.has(B)) point.set(B, cross(x, y + 1, x + 1, y + 1));
      if (a !== d && !point.has(L)) point.set(L, cross(x, y, x, y + 1));
      const edges = [a !== b ? T : -1, b !== c ? R : -1, d !== c ? B : -1, a !== d ? L : -1].filter((e) => e >= 0);
      if (edges.length === 2) link(edges[0], edges[1]);
      else {
        // Saddle: two opposite corners in. The centre decides which pair joins.
        const centreIn = (v(x, y) + v(x + 1, y) + v(x + 1, y + 1) + v(x, y + 1)) / 4 >= t;
        const acIn = a && c;
        if (acIn === centreIn) {
          // The inside corners join through the centre: cut off b and d.
          link(T, R);
          link(B, L);
        } else {
          link(T, L);
          link(R, B);
        }
      }
    }
  }
  const loops: Pt[][] = [];
  const seen = new Set<number>();
  for (const start of ends.keys()) {
    if (seen.has(start)) continue;
    const loop: Pt[] = [];
    let prev = -1;
    let cur = start;
    while (!seen.has(cur)) {
      seen.add(cur);
      loop.push(point.get(cur)!);
      const n = ends.get(cur)!;
      const next = n[0] !== prev ? n[0] : n[1];
      prev = cur;
      cur = next;
      if (cur === undefined) break;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Pt, s: number): Pt => ({ x: a.x * s, y: a.y * s });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const len = (a: Pt) => Math.hypot(a.x, a.y);
const unit = (a: Pt): Pt => {
  const l = len(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 1, y: 0 };
};

/** Indices of the corners of a closed loop. */
export function findCorners(loop: Pt[], cornerDeg = 50, window = 3): number[] {
  const n = loop.length;
  if (n < 8) return [];
  const turn: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = unit(sub(loop[i], loop[(i - window + n) % n]));
    const b = unit(sub(loop[(i + window) % n], loop[i]));
    turn[i] = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * (180 / Math.PI);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (turn[i] < cornerDeg) continue;
    // A corner is the sharpest point of its neighbourhood.
    let peak = true;
    for (let k = 1; k <= window; k++) {
      if (turn[(i + k) % n] > turn[i] || turn[(i - k + n) % n] >= turn[i]) {
        peak = false;
        break;
      }
    }
    if (peak) out.push(i);
  }
  return out;
}

function bez(c: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const cc = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * c[0].x + b * c[1].x + cc * c[2].x + d * c[3].x, y: a * c[0].y + b * c[1].y + cc * c[2].y + d * c[3].y };
}

/** Chord-length parameters of `pts` (0..1). */
function chordParams(pts: Pt[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

/** Least-squares cubic through `pts` with fixed end tangents (Schneider). */
function fitOne(pts: Pt[], u: number[], t1: Pt, t2: Pt): Cubic {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i];
    const s = 1 - t;
    const b1 = 3 * s * s * t;
    const b2 = 3 * s * t * t;
    const a1 = mul(t1, b1);
    const a2 = mul(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const base = add(mul(p0, s * s * s + 3 * s * s * t), mul(p3, 3 * s * t * t + t * t * t));
    const tmp = sub(pts[i], base);
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  const seg = len(sub(p3, p0));
  let al = 0;
  let ar = 0;
  if (Math.abs(det) > 1e-12) {
    al = (x0 * c11 - x1 * c01) / det;
    ar = (c00 * x1 - c01 * x0) / det;
  }
  // Degenerate or backwards handles: the standard heuristic, a third of the chord.
  if (!(al > 1e-6 * seg) || !(ar > 1e-6 * seg)) al = ar = seg / 3;
  return [p0, add(p0, mul(t1, al)), add(p3, mul(t2, ar)), p3];
}

/** Newton step improving each parameter toward the nearest curve point. */
function reparam(c: Cubic, pts: Pt[], u: number[]): number[] {
  const d1: Pt[] = [mul(sub(c[1], c[0]), 3), mul(sub(c[2], c[1]), 3), mul(sub(c[3], c[2]), 3)];
  const d2: Pt[] = [mul(sub(d1[1], d1[0]), 2), mul(sub(d1[2], d1[1]), 2)];
  const q1 = (t: number) => {
    const s = 1 - t;
    return add(add(mul(d1[0], s * s), mul(d1[1], 2 * s * t)), mul(d1[2], t * t));
  };
  const q2 = (t: number) => add(mul(d2[0], 1 - t), mul(d2[1], t));
  return u.map((t, i) => {
    const d = sub(bez(c, t), pts[i]);
    const a = q1(t);
    const den = dot(a, a) + dot(d, q2(t));
    if (Math.abs(den) < 1e-12) return t;
    return Math.max(0, Math.min(1, t - dot(d, a) / den));
  });
}

/** Fit `pts` (a run, ends included) with cubics within `tol`, recursively. */
function fitRun(pts: Pt[], t1: Pt, t2: Pt, tol: number, out: Cubic[], depth = 0): void {
  if (pts.length === 2) {
    const d = len(sub(pts[1], pts[0])) / 3;
    out.push([pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]]);
    return;
  }
  let u = chordParams(pts);
  let c = fitOne(pts, u, t1, t2);
  let worst = 0;
  let split = Math.floor(pts.length / 2);
  for (let iter = 0; iter < 4; iter++) {
    worst = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const e = len(sub(bez(c, u[i]), pts[i]));
      if (e > worst) {
        worst = e;
        split = i;
      }
    }
    if (worst <= tol) break;
    u = reparam(c, pts, u);
    c = fitOne(pts, u, t1, t2);
  }
  if (worst <= tol || depth > 24 || pts.length < 4) {
    out.push(c);
    return;
  }
  split = Math.max(1, Math.min(pts.length - 2, split));
  // The shared tangent at the split keeps the join smooth.
  const tm = unit(sub(pts[split - 1], pts[split + 1]));
  fitRun(pts.slice(0, split + 1), t1, tm, tol, out, depth + 1);
  fitRun(pts.slice(split), mul(tm, -1), t2, tol, out, depth + 1);
}

/** Tangent leaving `loop[i]` forward (one-sided at a corner, centred otherwise). */
function tangentAt(loop: Pt[], i: number, corner: boolean, forward: boolean, k = 3): Pt {
  const n = loop.length;
  if (corner) {
    return forward ? unit(sub(loop[(i + k) % n], loop[i])) : unit(sub(loop[(i - k + n) % n], loop[i]));
  }
  const t = unit(sub(loop[(i + k) % n], loop[(i - k + n) % n]));
  return forward ? t : mul(t, -1);
}

/** Fit one closed loop with cubics, splitting at its corners. */
export function fitLoop(loop: Pt[], tolerance = 0.25, cornerDeg = 50): TracedLoop {
  const n = loop.length;
  let corners = findCorners(loop, cornerDeg);
  const isCorner = new Set(corners);
  // A smooth loop (an "o"): split it in two at opposite points.
  if (!corners.length) corners = [0, Math.floor(n / 2)];
  const pieces: Cubic[] = [];
  const cornerFlags: boolean[] = [];
  for (let k = 0; k < corners.length; k++) {
    const a = corners[k];
    const b = corners[(k + 1) % corners.length];
    const run: Pt[] = [];
    for (let i = a; ; i = (i + 1) % n) {
      run.push(loop[i]);
      if (i === b && run.length > 1) break;
      if (run.length > n + 1) break;
    }
    const t1 = tangentAt(loop, a, isCorner.has(a), true);
    const t2 = tangentAt(loop, b, isCorner.has(b), false);
    const before = pieces.length;
    fitRun(run, t1, t2, tolerance, pieces);
    for (let j = before; j < pieces.length; j++) cornerFlags.push(j === before && isCorner.has(a));
  }
  return { pieces, corner: cornerFlags };
}

/**
 * Fit one OPEN polyline with cubics (v0.252.13, centre-line trace): split at
 * its corners like `fitLoop`, with one-sided tangents at the two ends.
 * `corner` flags the start of each piece; the path ends at the last piece's
 * end point.
 */
export function fitOpen(pts: Pt[], tolerance = 0.25, cornerDeg = 50, window = 3): TracedLoop {
  const n = pts.length;
  if (n < 2) return { pieces: [], corner: [] };
  if (n === 2) {
    const a = pts[0];
    const b = pts[1];
    const d = sub(b, a);
    return { pieces: [[a, { x: a.x + d.x / 3, y: a.y + d.y / 3 }, { x: a.x + (2 * d.x) / 3, y: a.y + (2 * d.y) / 3 }, b]], corner: [true] };
  }
  // Corners: the sharpest turns, away from the ends.
  const turn: number[] = new Array(n).fill(0);
  for (let i = window; i < n - window; i++) {
    const a = unit(sub(pts[i], pts[i - window]));
    const b = unit(sub(pts[i + window], pts[i]));
    turn[i] = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * (180 / Math.PI);
  }
  const cuts = [0];
  for (let i = window; i < n - window; i++) {
    if (turn[i] < cornerDeg) continue;
    let peak = true;
    for (let k = 1; k <= window; k++) if (turn[i + k] > turn[i] || turn[i - k] >= turn[i]) peak = false;
    if (peak) cuts.push(i);
  }
  cuts.push(n - 1);
  const k = Math.min(window, n - 1);
  const ahead = (i: number) => unit(sub(pts[Math.min(n - 1, i + k)], pts[i]));
  const behind = (i: number) => unit(sub(pts[Math.max(0, i - k)], pts[i]));
  const pieces: Cubic[] = [];
  const corner: boolean[] = [];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const a = cuts[c];
    const b = cuts[c + 1];
    const run = pts.slice(a, b + 1);
    if (run.length < 2) continue;
    const before = pieces.length;
    fitRun(run, ahead(a), behind(b), tolerance, pieces);
    for (let j = before; j < pieces.length; j++) corner.push(j === before);
  }
  return { pieces, corner };
}

/** Trace an image: every outline, fitted. */
export function traceAlpha(alpha: ArrayLike<number>, w: number, h: number, tolerance = 0.25): TracedLoop[] {
  return marchingSquares(alpha, w, h).map((l) => fitLoop(l, tolerance));
}
