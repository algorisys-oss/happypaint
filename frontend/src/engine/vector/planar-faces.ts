/**
 * planar-faces — the areas that lines close in, as a planar map (v0.269.0,
 * for Live Paint; docs/graphics/07 §Live Paint).
 *
 * Polygon booleans over thousands of swept line pieces are slow and, with
 * many near-coincident edges, fail outright, so the areas come from the
 * lines' centrelines instead:
 *
 * 1. Every polyline becomes segments; each pair that meets (found through a
 *    grid of buckets) is split where they cross, a T-junction included.
 * 2. Gap closing: an open end within `gap` of another line (or of another
 *    end) gets a bridge to the nearest point on it.
 * 3. Points closer than 1/1000 px are one vertex; edges are deduplicated;
 *    vertices with one edge are pruned until none is left (the overshoots
 *    and loose ends, which enclose nothing).
 * 4. Each vertex's edges are sorted by angle; walking each half-edge, then
 *    at its end turning to the next edge clockwise, traces every face once.
 *    In y-down page space a bounded face comes out with positive area and
 *    each connected piece's outside with negative area.
 * 5. A piece that sits inside a face of another piece is a hole in that
 *    face (the smallest face holding one of its points).
 *
 * Pure.
 */
import type { Pt } from '../stroke/bezier-path';

export type Ring = [number, number][];

export interface PlanarFace {
  /** The outline, then any holes (polygon-clipping's polygon form). */
  rings: Ring[];
  /** Area of the outline less its holes (px²). */
  area: number;
}

const QUANT = 1000;
const keyOf = (x: number, y: number) => `${Math.round(x * QUANT)},${Math.round(y * QUANT)}`;

interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Split points along it, as t in [0, 1]. */
  ts: number[];
}

function ringArea(r: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x * r[i].y - r[i].x * r[j].y) / 2;
  return a;
}

function inRing(r: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i];
    const b = r[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y || 1e-12) + a.x) inside = !inside;
  }
  return inside;
}

/** Nearest point on segment s to (x, y): its t and distance. */
function project(s: Seg, x: number, y: number): { t: number; d: number } {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
  return { t, d: Math.hypot(s.ax + t * dx - x, s.ay + t * dy - y) };
}

/**
 * The bounded faces the lines close in (see the module comment). `gap` > 0
 * bridges open ends that come within `gap` of a line. Faces under `minArea`
 * are dropped.
 */
export function planarFaces(lines: readonly { pts: Pt[]; closed: boolean }[], gap = 0, minArea = 2): PlanarFace[] {
  // 1. Segments, with each polyline's open ends noted.
  const segs: Seg[] = [];
  const ends: { x: number; y: number; seg: number }[] = [];
  for (const l of lines) {
    const p = l.pts;
    const n = p.length;
    if (n < 2) continue;
    const first = segs.length;
    const count = l.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = p[i];
      const b = p[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
      segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, ts: [0, 1] });
    }
    if (!l.closed && segs.length > first) {
      ends.push({ x: p[0].x, y: p[0].y, seg: first });
      ends.push({ x: p[n - 1].x, y: p[n - 1].y, seg: segs.length - 1 });
    }
  }
  if (!segs.length) return [];
  // A bucket grid over the segments' boxes.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) {
    x0 = Math.min(x0, s.ax, s.bx);
    y0 = Math.min(y0, s.ay, s.by);
    x1 = Math.max(x1, s.ax, s.bx);
    y1 = Math.max(y1, s.ay, s.by);
  }
  const cell = Math.max(8, Math.sqrt(((x1 - x0 + 1) * (y1 - y0 + 1)) / Math.max(1, segs.length)) * 2);
  const cols = Math.max(1, Math.ceil((x1 - x0 + 1) / cell));
  const rows = Math.max(1, Math.ceil((y1 - y0 + 1) / cell));
  const grid = new Map<number, number[]>();
  const cellsOf = (ax: number, ay: number, bx: number, by: number, pad: number, fn: (k: number) => void) => {
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad - x0) / cell));
    const c1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + pad - x0) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(ay, by) - pad - y0) / cell));
    const r1 = Math.min(rows - 1, Math.floor((Math.max(ay, by) + pad - y0) / cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * cols + c);
  };
  segs.forEach((s, i) =>
    cellsOf(s.ax, s.ay, s.bx, s.by, 0, (k) => {
      const b = grid.get(k);
      if (b) b.push(i);
      else grid.set(k, [i]);
    }),
  );
  // Crossings (and touches: an end on another segment).
  const EPS = 1e-9;
  const tested = new Set<number>();
  for (const bucket of grid.values()) {
    for (let u = 0; u < bucket.length; u++)
      for (let w = u + 1; w < bucket.length; w++) {
        const i = Math.min(bucket[u], bucket[w]);
        const j = Math.max(bucket[u], bucket[w]);
        const pair = i * segs.length + j;
        if (tested.has(pair)) continue;
        tested.add(pair);
        const s = segs[i];
        const q = segs[j];
        const rx = s.bx - s.ax, ry = s.by - s.ay;
        const sx = q.bx - q.ax, sy = q.by - q.ay;
        const den = rx * sy - ry * sx;
        const qpx = q.ax - s.ax, qpy = q.ay - s.ay;
        if (Math.abs(den) < 1e-12) {
          // Parallel: collinear overlaps split at each other's ends.
          if (Math.abs(qpx * ry - qpy * rx) > 1e-6 * Math.hypot(rx, ry)) continue;
          for (const [a, b, other] of [[s, q, 'q'], [q, s, 's']] as const) {
            void other;
            for (const [px, py] of [[b.ax, b.ay], [b.bx, b.by]]) {
              const pr = project(a, px, py);
              if (pr.d < 1e-6 && pr.t > EPS && pr.t < 1 - EPS) a.ts.push(pr.t);
            }
          }
          continue;
        }
        const t = (qpx * sy - qpy * sx) / den;
        const v = (qpx * ry - qpy * rx) / den;
        if (t < -EPS || t > 1 + EPS || v < -EPS || v > 1 + EPS) continue;
        s.ts.push(Math.max(0, Math.min(1, t)));
        q.ts.push(Math.max(0, Math.min(1, v)));
      }
  }
  // 2. Gap closing: bridges from open ends.
  const bridges: [number, number, number, number][] = [];
  if (gap > 0) {
    for (const e of ends) {
      let best: { seg: number; t: number; d: number } | null = null;
      const seen = new Set<number>();
      cellsOf(e.x, e.y, e.x, e.y, gap, (k) => {
        for (const si of grid.get(k) ?? []) {
          if (seen.has(si) || si === e.seg) continue;
          seen.add(si);
          const pr = project(segs[si], e.x, e.y);
          // Already touching: nothing to bridge.
          if (pr.d < 1e-6) {
            best = null;
            return;
          }
          if (pr.d <= gap && (!best || pr.d < best.d)) best = { seg: si, t: pr.t, d: pr.d };
        }
      });
      const b = best as { seg: number; t: number; d: number } | null;
      if (b) {
        const s = segs[b.seg];
        s.ts.push(b.t);
        bridges.push([e.x, e.y, s.ax + b.t * (s.bx - s.ax), s.ay + b.t * (s.by - s.ay)]);
      }
    }
  }
  // 3. Vertices and edges.
  const vx: number[] = [];
  const vy: number[] = [];
  const vid = new Map<string, number>();
  const vertex = (x: number, y: number) => {
    const k = keyOf(x, y);
    let i = vid.get(k);
    if (i === undefined) {
      i = vx.length;
      vx.push(x);
      vy.push(y);
      vid.set(k, i);
    }
    return i;
  };
  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];
  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (edgeSet.has(k)) return;
    edgeSet.add(k);
    edges.push([a, b]);
  };
  for (const s of segs) {
    const ts = [...new Set(s.ts.map((t) => Math.round(t * 1e9) / 1e9))].sort((a, b) => a - b);
    let prev = vertex(s.ax + ts[0] * (s.bx - s.ax), s.ay + ts[0] * (s.by - s.ay));
    for (let k = 1; k < ts.length; k++) {
      const cur = vertex(s.ax + ts[k] * (s.bx - s.ax), s.ay + ts[k] * (s.by - s.ay));
      addEdge(prev, cur);
      prev = cur;
    }
  }
  for (const [ax, ay, bx, by] of bridges) addEdge(vertex(ax, ay), vertex(bx, by));
  // Prune loose ends.
  const adj: Set<number>[] = vx.map(() => new Set());
  for (const [a, b] of edges) {
    adj[a].add(b);
    adj[b].add(a);
  }
  const stack: number[] = [];
  adj.forEach((s, i) => {
    if (s.size === 1) stack.push(i);
  });
  while (stack.length) {
    const v = stack.pop()!;
    if (adj[v].size !== 1) continue;
    const [u] = adj[v];
    adj[v].clear();
    adj[u].delete(v);
    if (adj[u].size === 1) stack.push(u);
  }
  // 4. Faces: half-edges round each vertex, sorted by angle.
  const out: number[][] = vx.map(() => []);
  adj.forEach((s, v) => {
    out[v] = [...s].sort((a, b) => Math.atan2(vy[a] - vy[v], vx[a] - vx[v]) - Math.atan2(vy[b] - vy[v], vx[b] - vx[v]));
  });
  const used = new Set<string>();
  const cycles: { pts: Pt[]; area: number; comp: number }[] = [];
  // Connected pieces (for holes).
  const comp = new Int32Array(vx.length).fill(-1);
  let nComp = 0;
  for (let v = 0; v < vx.length; v++) {
    if (comp[v] >= 0 || !out[v].length) continue;
    const q = [v];
    comp[v] = nComp;
    while (q.length) {
      const a = q.pop()!;
      for (const b of out[a])
        if (comp[b] < 0) {
          comp[b] = nComp;
          q.push(b);
        }
    }
    nComp++;
  }
  for (let v = 0; v < vx.length; v++)
    for (const w of out[v]) {
      if (used.has(`${v}>${w}`)) continue;
      const pts: Pt[] = [];
      let a = v;
      let b = w;
      let guard = 0;
      while (!used.has(`${a}>${b}`) && guard++ < 1e6) {
        used.add(`${a}>${b}`);
        pts.push({ x: vx[a], y: vy[a] });
        // At b, coming from a: the next edge clockwise from b→a.
        const around = out[b];
        const k = around.indexOf(a);
        const next = around[(k - 1 + around.length) % around.length];
        a = b;
        b = next;
      }
      if (pts.length >= 3) cycles.push({ pts, area: ringArea(pts), comp: comp[v] });
    }
  // 5. Bounded faces, and the pieces inside them as holes.
  const faces = cycles.filter((c) => c.area > 0);
  const outsides = cycles.filter((c) => c.area < 0);
  const holes: Ring[][] = faces.map(() => []);
  const holeArea = faces.map(() => 0);
  for (const o of outsides) {
    const p = o.pts[0];
    let best = -1;
    faces.forEach((f, i) => {
      if (f.comp === o.comp) return;
      if (inRing(f.pts, p.x, p.y) && (best < 0 || f.area < faces[best].area)) best = i;
    });
    if (best >= 0) {
      holes[best].push(o.pts.map((q) => [q.x, q.y]));
      holeArea[best] += -o.area;
    }
  }
  const result: PlanarFace[] = [];
  faces.forEach((f, i) => {
    const a = f.area - holeArea[i];
    if (a < minArea) return;
    result.push({ rings: [f.pts.map((q) => [q.x, q.y] as [number, number]), ...holes[i]], area: a });
  });
  return result;
}
