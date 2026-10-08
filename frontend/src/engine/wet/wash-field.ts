/**
 * wash-field — the geometry of a wash fill (v0.198.0): given the region a tap
 * picked, how far every pixel is from the tap (along paths that stay inside
 * the region) and from the region's edge. The engine then lays the wash down
 * band by band along that distance, so it spreads out from where you tapped.
 *
 * After the Watercolor Playground's bucket fill (`src/fill/region.ts`, MIT,
 * see THIRD_PARTY_NOTICES.md): Dial's algorithm (Dijkstra with one bucket per
 * integer distance) over an integer chamfer metric with knight's moves, which
 * rounds the octagon a plain 3-4 chamfer gives. Unlike the original, the
 * wobble that keeps the front organic is a deterministic hash of the document
 * position, so a recorded fill replays identically.
 */

/** Chamfer weights ×AX: orthogonal 1, diagonal √2, knight √5 (5, 7, 11). */
const AX = 5;
const DI = 7;
const KN = 11;

export interface WashField {
  /** Half-open doc-px rect the region occupies. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Region pixels (connected to the tap). */
  count: number;
  /** Farthest wobbled distance from the tap (px). */
  maxDist: number;
  /**
   * RGBA per bbox pixel, row-major from (x0, y0): r = distance from the tap in
   * px (−1 outside the region), g = distance to the region's edge (px, capped),
   * b = weight 0..1 (selection coverage; 1 without a selection), a = 0.
   */
  data: Float32Array;
}

/**
 * Integer chamfer distances from `sources` within `mask` (−1 = unreached).
 * Stops expanding past `cap` px.
 */
export function chamfer(mask: Uint8Array, w: number, h: number, sources: ArrayLike<number>, cap: number): Int32Array {
  const dist = new Int32Array(w * h).fill(-1);
  const buckets: (Int32Array | undefined)[] = [];
  const counts: number[] = [];
  const push = (d: number, i: number) => {
    let b = buckets[d];
    if (!b) {
      b = buckets[d] = new Int32Array(64);
      counts[d] = 0;
    }
    if (counts[d] === b.length) {
      const n = new Int32Array(b.length * 2);
      n.set(b);
      b = buckets[d] = n;
    }
    b[counts[d]++] = i;
  };
  const relax = (j: number, nd: number) => {
    if (!mask[j]) return;
    const cur = dist[j];
    if (cur !== -1 && cur <= nd) return;
    dist[j] = nd;
    push(nd, j);
  };
  for (let k = 0; k < sources.length; k++) {
    dist[sources[k]] = 0;
    push(0, sources[k]);
  }
  const limit = cap * AX;
  for (let d = 0; d < buckets.length && d <= limit; d++) {
    const b = buckets[d];
    if (!b) continue;
    for (let k = 0, n = counts[d]; k < n; k++) {
      const i = b[k];
      if (dist[i] !== d) continue; // a shorter path got here first
      const x = i % w;
      const y = (i - x) / w;
      const l = x > 0, r = x < w - 1, u = y > 0, dn = y < h - 1;
      const l2 = x > 1, r2 = x < w - 2, u2 = y > 1, dn2 = y < h - 2;
      if (l) relax(i - 1, d + AX);
      if (r) relax(i + 1, d + AX);
      if (u) relax(i - w, d + AX);
      if (dn) relax(i + w, d + AX);
      // Diagonal and knight's moves only through pixels of the region: the
      // original hopped a 1-px line of line art, so the wash front jumped it.
      const L = l && mask[i - 1], R = r && mask[i + 1], U = u && mask[i - w], D = dn && mask[i + w];
      if (L && U) relax(i - w - 1, d + DI);
      if (R && U) relax(i - w + 1, d + DI);
      if (L && D) relax(i + w - 1, d + DI);
      if (R && D) relax(i + w + 1, d + DI);
      // knight's moves (2, 1) round off the octagon a plain 5-7 chamfer gives
      if (u2 && U && mask[i - w - 1] && l) relax(i - 2 * w - 1, d + KN);
      if (u2 && U && mask[i - w + 1] && r) relax(i - 2 * w + 1, d + KN);
      if (dn2 && D && mask[i + w - 1] && l) relax(i + 2 * w - 1, d + KN);
      if (dn2 && D && mask[i + w + 1] && r) relax(i + 2 * w + 1, d + KN);
      if (l2 && L && mask[i - w - 1] && u) relax(i - w - 2, d + KN);
      if (l2 && L && mask[i + w - 1] && dn) relax(i + w - 2, d + KN);
      if (r2 && R && mask[i - w + 1] && u) relax(i - w + 2, d + KN);
      if (r2 && R && mask[i + w + 1] && dn) relax(i + w + 2, d + KN);
    }
    buckets[d] = undefined; // free as we go
  }
  return dist;
}

/** Hash of an integer lattice point → [0, 1). */
function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth doc-anchored value noise in 0..1, features ~`cell` px (2 octaves). */
function wobbleAt(x: number, y: number, cell: number): number {
  let v = 0;
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < 2; o++, cell /= 2, amp /= 2) {
    const fx = x / cell;
    const fy = y / cell;
    const gx = Math.floor(fx);
    const gy = Math.floor(fy);
    const tx = fx - gx;
    const ty = fy - gy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const s = o * 101;
    const a = hash2(gx + s, gy);
    const b = hash2(gx + 1 + s, gy);
    const c = hash2(gx + s, gy + 1);
    const d = hash2(gx + 1 + s, gy + 1);
    v += amp * (a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * sy);
    total += amp;
  }
  return v / total;
}

/**
 * Build a wash field. `mask` is the picked region (non-zero = in) over the
 * whole document; `weight` (optional, 0..255) scales the wash per pixel — a
 * soft selection. Returns null when the tap isn't in the region.
 */
export function washField(
  mask: Uint8Array,
  w: number,
  h: number,
  sx: number,
  sy: number,
  opts: { edgeCap?: number; wobble?: number; weight?: Uint8Array | null } = {},
): WashField | null {
  const edgeCap = opts.edgeCap ?? 48;
  const wobble = opts.wobble ?? 8;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
  const seed = sy * w + sx;
  if (!mask[seed]) return null;
  const fromSeed = chamfer(mask, w, h, [seed], Number.MAX_SAFE_INTEGER / AX);

  // Region bbox + its edge pixels (in the region, a 4-neighbour outside it).
  const edges: number[] = [];
  let count = 0;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  const reached = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (fromSeed[i] < 0) continue;
      reached[i] = 1;
      count++;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      if (y >= y1) y1 = y + 1;
    }
  }
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (!reached[i]) continue;
      // the document border is not an edge: a wash runs off the page cleanly
      if ((x > 0 && !reached[i - 1]) || (x < w - 1 && !reached[i + 1]) ||
          (y > 0 && !reached[i - w]) || (y < h - 1 && !reached[i + w])) edges.push(i);
    }
  }
  const fromEdge = chamfer(reached, w, h, edges, edgeCap);

  const bw = x1 - x0;
  const bh = y1 - y0;
  const data = new Float32Array(bw * bh * 4);
  let maxDist = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const o = ((y - y0) * bw + (x - x0)) * 4;
      const d = fromSeed[i];
      if (d < 0) {
        data[o] = -1;
        continue;
      }
      // a little low-frequency wobble so the front is organic, not geometric
      const r = Math.max(0, d / AX + (wobbleAt(x, y, 48) - 0.5) * 2 * wobble);
      if (r > maxDist) maxDist = r;
      data[o] = r;
      const e = fromEdge[i];
      data[o + 1] = e < 0 ? edgeCap : e / AX;
      data[o + 2] = opts.weight ? opts.weight[i] / 255 : 1;
    }
  }
  return { x0, y0, x1, y1, count, maxDist, data };
}
