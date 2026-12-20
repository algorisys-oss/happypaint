/**
 * centerline-trace — ink lines → open stroked paths along their middles
 * (v0.252.13; Illustrator's Image Trace "Centerline" / Inkscape's
 * centreline tracing). Where the outline trace gives each inked line two
 * edges and a fill, this gives it one editable stroke, the way it was drawn.
 *
 * 1. Ink: a pixel is ink when its darkness is above the threshold (the same
 *    field as the black-and-white trace).
 * 2. Width: an exact Euclidean distance transform (Felzenszwalb–Huttenlocher)
 *    gives each ink pixel its distance to the paper; a pixel on the middle
 *    of a k px line is ceil(k / 2) from it, so the width is 2·d − ½ (±½ px).
 * 3. Thinning: Zhang–Suen pares the ink to a centred 1 px skeleton; a
 *    second pass removes the "staircase" pixels it leaves on diagonals
 *    (8-simple points that are not line ends), so every line pixel has
 *    exactly two neighbours.
 * 4. Graph: line ends (one neighbour) and junctions (three or more; a
 *    cluster of junction pixels is one junction at its centre) are nodes;
 *    the pixel runs between them are edges; runs with no node are loops.
 * 5. Spurs: a short edge from a junction to a line end, no longer than the
 *    line is wide there, is a thinning artefact (a blob at a corner) and is
 *    dropped; a junction left with two edges joins them into one line.
 * 6. Curves: two [1 2 1] passes (ends fixed) take out the pixel steps, then
 *    `fitOpen` / `fitLoop` fit cubics. Each line gets its median width as
 *    the stroke size, a width profile (the Width tool's data) where the
 *    ink tapers, round caps and joins, and the mean colour of its ink.
 *
 * Pure: no DOM, so it runs in the trace worker.
 */

import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { fitLoop, fitOpen, type TracedLoop } from '../text/glyph-trace';
import { tracedToSubpaths } from '../text/outline-paths';

// ── 2. Distance transform ──

const INF = 1e20;

/** 1-D squared distance transform of `f` (length n) into `d` (Felzenszwalb). */
function dt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** Euclidean distance from each ink pixel to the nearest paper pixel (0 on paper).
 *  Outside the image counts as paper. */
export function distanceToPaper(mask: Uint8Array, w: number, h: number): Float32Array {
  const W = w + 2;
  const H = h + 2;
  const g = new Float64Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inside = x > 0 && y > 0 && x <= w && y <= h && mask[(y - 1) * w + (x - 1)];
      g[y * W + x] = inside ? INF : 0;
    }
  }
  const m = Math.max(W, H);
  const f = new Float64Array(m);
  const d = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = g[y * W + x];
    dt1(f, H, d, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    dt1(f, W, d, v, z);
    for (let x = 0; x < W; x++) g[y * W + x] = d[x];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(g[(y + 1) * W + (x + 1)]);
  return out;
}

// ── 3. Thinning ──

// Neighbours clockwise from north: N NE E SE S SW W NW.
const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

function ring(s: Uint8Array, w: number, h: number, x: number, y: number, out: number[]): void {
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k];
    const ny = y + DY[k];
    out[k] = nx >= 0 && ny >= 0 && nx < w && ny < h ? s[ny * w + nx] : 0;
  }
}

/**
 * Removing an 8-simple point keeps the skeleton's shape: its ink
 * neighbours form one 8-connected piece, and its paper neighbours that touch
 * it side-on form one 4-connected piece.
 */
function isSimple(r: readonly number[]): boolean {
  // Components among the 8 ring cells: ink joined 8-wise (any two cells that
  // touch, corners included), paper joined 4-wise (cells sharing a side).
  const parts = (want: number, touch: (i: number, j: number) => boolean, counts: (k: number) => boolean): number => {
    const seen = new Array<boolean>(8).fill(false);
    let n = 0;
    for (let k = 0; k < 8; k++) {
      if (seen[k] || r[k] !== want) continue;
      let hit = false;
      const todo = [k];
      seen[k] = true;
      while (todo.length) {
        const i = todo.pop()!;
        if (counts(i)) hit = true;
        for (let j = 0; j < 8; j++) {
          if (!seen[j] && r[j] === want && touch(i, j)) {
            seen[j] = true;
            todo.push(j);
          }
        }
      }
      if (hit) n++;
    }
    return n;
  };
  const cheb = (i: number, j: number) => Math.max(Math.abs(DX[i] - DX[j]), Math.abs(DY[i] - DY[j])) === 1;
  const side = (i: number, j: number) => Math.abs(DX[i] - DX[j]) + Math.abs(DY[i] - DY[j]) === 1;
  if (parts(1, cheb, () => true) !== 1) return false;
  return parts(0, side, (k) => k % 2 === 0) === 1;
}

/** Zhang–Suen thinning, then the staircase clean-up; returns a new mask. */
export function thin(mask: Uint8Array, w: number, h: number): Uint8Array {
  const s = Uint8Array.from(mask);
  const r = new Array<number>(8);
  const del: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!s[i]) continue;
          ring(s, w, h, x, y, r);
          let b = 0;
          for (let k = 0; k < 8; k++) b += r[k];
          if (b < 2 || b > 6) continue;
          let a = 0;
          for (let k = 0; k < 8; k++) if (!r[k] && r[(k + 1) % 8]) a++;
          if (a !== 1) continue;
          // P2=N P4=E P6=S P8=W
          if (pass === 0) {
            if (r[0] && r[2] && r[4]) continue;
            if (r[2] && r[4] && r[6]) continue;
          } else {
            if (r[0] && r[2] && r[6]) continue;
            if (r[0] && r[4] && r[6]) continue;
          }
          del.push(i);
        }
      }
      for (const i of del) s[i] = 0;
      if (del.length) changed = true;
    }
  }
  // Staircase clean-up: drop simple points that are not line ends.
  changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!s[i]) continue;
        ring(s, w, h, x, y, r);
        let b = 0;
        for (let k = 0; k < 8; k++) b += r[k];
        if (b < 2) continue;
        if (isSimple(r)) {
          s[i] = 0;
          changed = true;
        }
      }
    }
  }
  return s;
}

// ── 4–5. Graph ──

export interface CenterLine {
  /** Pixel centres, in order. */
  pts: Pt[];
  closed: boolean;
  /** Skeleton pixel indices along the line (for width and colour). */
  pix: number[];
}

/** cos 150°: two branches closer than 30° to a straight line are one line. */
const STRAIGHT = 0.866;

const center = (i: number, w: number): Pt => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 });

/** The skeleton's lines: node to node, plus closed loops; spurs pruned. */
export function skeletonLines(s: Uint8Array, w: number, h: number, dist: Float32Array): CenterLine[] {
  const n = w * h;
  const deg = new Uint8Array(n);
  const nb = (i: number, out: number[]) => {
    out.length = 0;
    const x = i % w;
    const y = (i - x) / w;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX[k];
      const ny = y + DY[k];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && s[ny * w + nx]) out.push(ny * w + nx);
    }
    return out;
  };
  const tmp: number[] = [];
  for (let i = 0; i < n; i++) if (s[i]) deg[i] = nb(i, tmp).length;
  // Nodes: line ends, and clusters of junction pixels (one node each).
  const node = new Int32Array(n).fill(-1);
  const nodePts: Pt[] = [];
  const nodeWidth: number[] = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!s[i] || node[i] >= 0 || deg[i] === 2) continue;
    const id = nodePts.length;
    let sx = 0;
    let sy = 0;
    let cnt = 0;
    let wmax = 0;
    node[i] = id;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      const c = center(p, w);
      sx += c.x;
      sy += c.y;
      cnt++;
      wmax = Math.max(wmax, dist[p]);
      if (deg[p] < 3) continue; // a line end is a node on its own
      for (const q of nb(p, [])) {
        if (node[q] < 0 && deg[q] >= 3) {
          node[q] = id;
          stack.push(q);
        }
      }
    }
    nodePts.push({ x: sx / cnt, y: sy / cnt });
    nodeWidth.push(2 * wmax - 1);
  }
  // Edges: walk from every node pixel along runs of two-neighbour pixels.
  const used = new Uint8Array(n);
  type Edge = { a: number; b: number; pix: number[] };
  const edges: Edge[] = [];
  const seenPair = new Set<string>();
  const buf: number[] = [];
  for (let i = 0; i < n; i++) {
    if (node[i] < 0) continue;
    for (const q0 of nb(i, buf).slice()) {
      if (node[q0] === node[i]) continue;
      if (node[q0] >= 0) {
        // Two nodes side by side: one short edge.
        const key = i < q0 ? `${i}:${q0}` : `${q0}:${i}`;
        if (seenPair.has(key)) continue;
        seenPair.add(key);
        edges.push({ a: node[i], b: node[q0], pix: [i, q0] });
        continue;
      }
      if (used[q0]) continue;
      const pix = [i];
      let prev = i;
      let cur = q0;
      let end = -1;
      for (let guard = 0; guard < n; guard++) {
        pix.push(cur);
        if (node[cur] >= 0) {
          end = node[cur];
          break;
        }
        used[cur] = 1;
        const next = nb(cur, []).find((q) => q !== prev && !(node[q] >= 0 && node[q] === node[i] && pix.length < 3) && (node[q] >= 0 || !used[q]));
        if (next === undefined) break;
        prev = cur;
        cur = next;
      }
      if (end >= 0) edges.push({ a: node[i], b: end, pix });
    }
  }
  // Loops: two-neighbour pixels no walk reached.
  const loops: CenterLine[] = [];
  for (let i = 0; i < n; i++) {
    if (!s[i] || node[i] >= 0 || used[i]) continue;
    const pix: number[] = [];
    let prev = -1;
    let cur = i;
    for (let guard = 0; guard < n; guard++) {
      used[cur] = 1;
      pix.push(cur);
      const next = nb(cur, []).find((q) => q !== prev && !used[q]);
      if (next === undefined) break;
      prev = cur;
      cur = next;
    }
    if (pix.length >= 4) loops.push({ pts: pix.map((p) => center(p, w)), closed: true, pix });
  }
  // Spurs: an end-to-junction edge no longer than the line is wide there.
  const count = new Int32Array(nodePts.length);
  for (const e of edges) {
    count[e.a]++;
    count[e.b]++;
  }
  const isEnd = (id: number) => count[id] === 1;
  let live = edges.filter((e) => e.a !== e.b || e.pix.length > 4);
  for (let pass = 0; pass < 3; pass++) {
    const keep: Edge[] = [];
    let dropped = false;
    for (const e of live) {
      const junction = isEnd(e.a) ? e.b : isEnd(e.b) ? e.a : -1;
      const spur = junction >= 0 && !(isEnd(e.a) && isEnd(e.b)) && count[junction] >= 3 && e.pix.length <= Math.max(3, nodeWidth[junction] * 1.2);
      if (spur) {
        count[e.a]--;
        count[e.b]--;
        dropped = true;
      } else keep.push(e);
    }
    live = keep;
    if (!dropped) break;
  }
  // Join through nodes left with exactly two edges.
  const lines: { nodes: number[]; pix: number[] }[] = live.map((e) => ({ nodes: [e.a, e.b], pix: e.pix }));
  for (let merged = true; merged; ) {
    merged = false;
    const at = new Map<number, number[]>();
    lines.forEach((l, k) => {
      for (const id of [l.nodes[0], l.nodes[l.nodes.length - 1]]) at.set(id, [...(at.get(id) ?? []), k]);
    });
    for (const [id, ends] of at) {
      let ks = ends;
      if (ks.length >= 2 && count[id] >= 3) {
        // A junction: join the two branches that run straight through it
        // (a crossing or the bar of a T was drawn as one line), if any.
        const dir = (k: number): Pt => {
          const l = lines[k];
          const pix = l.nodes[0] === id ? l.pix : [...l.pix].reverse();
          const m = Math.min(pix.length - 1, 10);
          const a = center(pix[0], w);
          const b = center(pix[m], w);
          const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
        };
        let best: [number, number] | null = null;
        let bestDot = -STRAIGHT;
        for (let i = 0; i < ks.length; i++) {
          for (let j = i + 1; j < ks.length; j++) {
            if (ks[i] === ks[j]) continue;
            const a = dir(ks[i]);
            const b = dir(ks[j]);
            const dt = a.x * b.x + a.y * b.y;
            if (dt < bestDot) {
              bestDot = dt;
              best = [ks[i], ks[j]];
            }
          }
        }
        if (!best) continue;
        ks = best;
      } else if (ks.length !== 2 || ks[0] === ks[1]) continue;
      const [p, q] = [lines[ks[0]], lines[ks[1]]];
      const pEnd = p.nodes[p.nodes.length - 1] === id;
      const qStart = q.nodes[0] === id;
      const P = pEnd ? p : { nodes: [...p.nodes].reverse(), pix: [...p.pix].reverse() };
      const Q = qStart ? q : { nodes: [...q.nodes].reverse(), pix: [...q.pix].reverse() };
      const joined = { nodes: [...P.nodes, ...Q.nodes.slice(1)], pix: [...P.pix, ...Q.pix.slice(1)] };
      const hi = Math.max(ks[0], ks[1]);
      const lo = Math.min(ks[0], ks[1]);
      lines.splice(hi, 1);
      lines[lo] = joined;
      merged = true;
      break;
    }
  }
  const out: CenterLine[] = lines.map((l) => {
    const pts = l.pix.map((p) => center(p, w));
    // End at the junction's centre, so lines meet at one point.
    const a = l.nodes[0];
    const b = l.nodes[l.nodes.length - 1];
    if (count[a] >= 3) pts[0] = nodePts[a];
    if (count[b] >= 3) pts[pts.length - 1] = nodePts[b];
    const closed = a === b && l.pix.length > 4;
    return { pts, closed, pix: l.pix };
  });
  return [...out, ...loops];
}

// ── 6. Curves ──

function smoothOpen(pts: Pt[], passes = 2): Pt[] {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    if (cur.length < 3) return cur;
    const next = cur.map((p) => ({ ...p }));
    for (let i = 1; i < cur.length - 1; i++) {
      next[i] = { x: (cur[i - 1].x + 2 * cur[i].x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * cur[i].y + cur[i + 1].y) / 4 };
    }
    cur = next;
  }
  return cur;
}

function smoothClosed(pts: Pt[], passes = 2): Pt[] {
  let cur = pts;
  const n = pts.length;
  for (let k = 0; k < passes; k++) {
    cur = cur.map((p, i) => {
      const a = cur[(i - 1 + n) % n];
      const b = cur[(i + 1) % n];
      return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
    });
  }
  return cur;
}

/** An open fitted run → one open subpath through `map`. */
function openSubpath(t: TracedLoop, map: (x: number, y: number) => Pt): Subpath | null {
  const n = t.pieces.length;
  if (!n) return null;
  const anchors: PathAnchor[] = [];
  for (let i = 0; i <= n; i++) {
    const p = i < n ? t.pieces[i][0] : t.pieces[n - 1][3];
    const P = map(p.x, p.y);
    const a: PathAnchor = { x: P.x, y: P.y, kind: i === 0 || i === n || t.corner[i] ? 'corner' : 'smooth' };
    if (i < n) {
      const o = map(t.pieces[i][1].x, t.pieces[i][1].y);
      a.outX = o.x - P.x;
      a.outY = o.y - P.y;
    }
    if (i > 0) {
      const c = map(t.pieces[i - 1][2].x, t.pieces[i - 1][2].y);
      a.inX = c.x - P.x;
      a.inY = c.y - P.y;
    }
    anchors.push(a);
  }
  return { anchors, closed: false };
}

const median = (v: number[]): number => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export interface CenterlineOptions {
  /** Drop lines whose length × width is under this many document px². */
  noise: number;
  /** Curve fit tolerance, document px. */
  tolerance: number;
  /** Turns sharper than this (degrees) stay corners. */
  corner: number;
}

/**
 * Trace the ink of `field` (darkness 0..255, w × h working px) above `t` into
 * open stroked paths in document px (`factor` document px per working px).
 * `rgba` (the same working pixels) gives each line its ink colour.
 */
export function traceCenterlines(
  field: Uint8Array,
  w: number,
  h: number,
  t: number,
  rgba: Uint8Array | Uint8ClampedArray,
  opts: CenterlineOptions,
  factor: number,
): PathSpec[] {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = field[i] > t ? 1 : 0;
  const dist = distanceToPaper(mask, w, h);
  const skel = thin(mask, w, h);
  const lines = skeletonLines(skel, w, h, dist);
  const tol = Math.max(0.05, opts.tolerance / factor);
  const map = (x: number, y: number): Pt => ({ x: x * factor, y: y * factor });
  const specs: PathSpec[] = [];
  for (const l of lines) {
    // A middle pixel of a k px line is ceil(k / 2) from the paper: 2·d − 1 is
    // exact for odd k and 1 px short for even k; 2·d − ½ is within ½ px of both.
    const widths = l.pix.map((p) => Math.max(1, 2 * dist[p] - 0.5));
    const size = median(widths);
    let len = 0;
    for (let i = 1; i < l.pts.length; i++) len += Math.hypot(l.pts[i].x - l.pts[i - 1].x, l.pts[i].y - l.pts[i - 1].y);
    if (len * size * factor * factor < Math.max(1, opts.noise)) continue;
    let sub: Subpath | null;
    if (l.closed) {
      const pts = l.pts[0].x === l.pts[l.pts.length - 1].x && l.pts[0].y === l.pts[l.pts.length - 1].y ? l.pts.slice(0, -1) : l.pts;
      if (pts.length < 4) continue;
      sub = tracedToSubpaths([fitLoop(smoothClosed(pts), tol, opts.corner)], map)[0] ?? null;
    } else {
      sub = openSubpath(fitOpen(smoothOpen(l.pts), tol, opts.corner), map);
    }
    if (!sub) continue;
    // Ink colour: the mean of the line's pixels.
    let r = 0;
    let g = 0;
    let b = 0;
    for (const p of l.pix) {
      r += rgba[p * 4];
      g += rgba[p * 4 + 1];
      b += rgba[p * 4 + 2];
    }
    const k = Math.max(1, l.pix.length);
    // A width profile where the ink tapers: 9 samples along the line, as a
    // multiplier of the median; none when it is even within 15 %.
    let profile: { t: number; w: number }[] | undefined;
    if (!l.closed && widths.length >= 9 && size > 1.5) {
      const S = 9;
      const samples: { t: number; w: number }[] = [];
      for (let s = 0; s < S; s++) {
        const c = Math.round((s / (S - 1)) * (widths.length - 1));
        const win = widths.slice(Math.max(0, c - 2), Math.min(widths.length, c + 3));
        samples.push({ t: s / (S - 1), w: Math.max(0.2, Math.min(3, median(win) / size)) });
      }
      if (samples.some((q) => Math.abs(q.w - 1) > 0.15)) profile = samples;
    }
    specs.push({
      subpaths: [sub],
      stroke: {
        kind: 'plain',
        brushId: 'plain',
        size: Math.max(0.5, size * factor),
        cap: 'round',
        join: 'round',
        color: [r / k / 255, g / k / 255, b / k / 255],
        opacity: 1,
        ...(profile ? { widths: profile } : {}),
      },
    });
  }
  return specs;
}
