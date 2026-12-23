/**
 * Close gaps — flood fill that does not leak through small openings in line art
 * (Clip Studio's and Krita's "Close gap"; v0.253.12).
 *
 * Input is a colour-match mask over the whole canvas: 1 where a pixel matches
 * the seed colour (it may be filled), 0 where it does not (a line, a barrier).
 * A plain flood runs over the 1s and escapes through any opening in a line.
 * Here an opening up to `gap` px wide counts as closed:
 *
 * 1. Thicken the lines by r = ⌈gap/2⌉ px. Two line ends `gap` px apart then
 *    touch, so the opening is shut. The thickening alternates 4- and
 *    8-neighbour steps, an octagon within ~8% of a true circle, so a diagonal
 *    opening closes at about the same size as a straight one.
 * 2. Flood from the seed over what is left (the area at least r+1 px from any
 *    line). This is the region we fill; it cannot pass a closed opening.
 * 3. Grow the region back out to the real lines, r+1 steps, only over matching
 *    pixels. Every other area left in step 2 (the outside, the next cell) grows
 *    at the same time, and a pixel belongs to whichever arrives first. In an
 *    opening the two meet in the middle, so the fill stops there instead of
 *    bulging out of the shape; along a plain line nothing competes and the
 *    fill reaches the line.
 *
 * What it cannot do, by design: a part of the shape narrower than the gap
 * (a thin spike, a hair) looks the same as an opening, so the fill reaches
 * only about r px into it. A smaller gap fills further.
 *
 * Pure function over typed arrays, so it is unit-tested without a GPU.
 */

/** Largest gap the UI offers, px. */
export const MAX_CLOSE_GAP = 32;

const OPEN = 0; // matching pixel, further than r from any line
const LINE = 1; // non-matching pixel
const NEAR = 2; // matching pixel within r of a line
const EDGE = 3; // OPEN, and next to a NEAR pixel: where growing back starts

// Neighbour offsets: the first 4 are the 4-neighbours, all 8 the 8-neighbours.
const DX = [-1, 1, 0, 0, -1, 1, -1, 1];
const DY = [0, 0, -1, 1, -1, -1, 1, 1];

/**
 * The region a gap-closing flood from (sx, sy) fills, as a 0/1 mask, or null
 * when the seed is in an area narrower than the gap (nothing survives step 2
 * near it) — the caller then falls back to a plain flood.
 *
 * Cost: two light passes over the canvas, a scanline flood of the region, and
 * work proportional to the line length × r for the rest (about 40 ms for a
 * 4K canvas in a desktop browser; see docs/learnings.md 2026-12-23).
 */
export function closeGapsRegion(
  match: Uint8Array,
  w: number,
  h: number,
  sx: number,
  sy: number,
  gap: number,
): Uint8Array | null {
  const n = w * h;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h || match.length !== n) return null;
  sx = Math.floor(sx);
  sy = Math.floor(sy);
  const seed = sy * w + sx;
  if (!match[seed]) return null;
  const r = Math.ceil(Math.max(0, gap) / 2);

  // 1. Thicken the lines by r px. Only line pixels touching a matching one can
  // spread, so only those start the first round.
  const st = new Uint8Array(n);
  let ring: number[] = [];
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const m = row + x;
      if (match[m]) continue;
      st[m] = LINE;
      if ((x > 0 && match[m - 1]) || (x < w - 1 && match[m + 1]) || (y > 0 && match[m - w]) || (y < h - 1 && match[m + w])) {
        ring.push(m);
      }
    }
  }
  const band: number[] = [];
  for (let k = 0; k < r && ring.length > 0; k++) {
    const next: number[] = [];
    const K = k % 2 === 1 ? 8 : 4;
    for (let i = 0; i < ring.length; i++) {
      const m = ring[i];
      const x = m % w;
      const y = (m - x) / w;
      for (let j = 0; j < K; j++) {
        const nx = x + DX[j];
        const ny = y + DY[j];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (st[q] !== OPEN) continue;
        st[q] = NEAR;
        next.push(q);
        band.push(q);
      }
    }
    ring = next;
  }
  // The open pixels next to the band: where growing back starts.
  const edges: number[] = [];
  for (let i = 0; i < band.length; i++) {
    const m = band[i];
    const x = m % w;
    const y = (m - x) / w;
    for (let j = 0; j < 8; j++) {
      const nx = x + DX[j];
      const ny = y + DY[j];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (st[q] !== OPEN) continue;
      st[q] = EDGE;
      edges.push(q);
    }
  }
  const open = (m: number) => st[m] === OPEN || st[m] === EDGE;

  // The seed may sit in the thickened band (the user tapped close to a line):
  // walk over matching pixels to the nearest open one, at most r+1 steps away.
  let start = seed;
  if (!open(seed)) {
    start = -1;
    const seen = new Set<number>([seed]);
    let front = [seed];
    for (let k = 0; k <= r + 1 && start < 0 && front.length > 0; k++) {
      const next: number[] = [];
      for (let i = 0; i < front.length && start < 0; i++) {
        const m = front[i];
        const x = m % w;
        const y = (m - x) / w;
        for (let j = 0; j < 4; j++) {
          const nx = x + DX[j];
          const ny = y + DY[j];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (seen.has(q) || st[q] === LINE) continue;
          seen.add(q);
          if (open(q)) { start = q; break; }
          next.push(q);
        }
      }
      front = next;
    }
    if (start < 0) return null;
  }

  // 2. Flood the open area from the seed (4-connected, a scanline at a time).
  // A pixel is free when it is open (OPEN or EDGE) and not filled yet; the
  // tests are written out inline, as this loop visits most of the canvas.
  const lab = new Uint8Array(n); // 1 = ours, 2 = another area's (growing back)
  let minX = w, minY = h, maxX = -1, maxY = -1;
  let stack = new Int32Array(1024);
  let sp = 0;
  stack[sp++] = start;
  while (sp > 0) {
    const m0 = stack[--sp];
    if (lab[m0] || (st[m0] !== OPEN && st[m0] !== EDGE)) continue;
    const x0 = m0 % w;
    const y = (m0 - x0) / w;
    const row = y * w;
    let l = x0;
    while (l > 0) {
      const q = row + l - 1;
      if (lab[q] || (st[q] !== OPEN && st[q] !== EDGE)) break;
      l--;
    }
    let rt = x0;
    while (rt < w - 1) {
      const q = row + rt + 1;
      if (lab[q] || (st[q] !== OPEN && st[q] !== EDGE)) break;
      rt++;
    }
    lab.fill(1, row + l, row + rt + 1);
    if (l < minX) minX = l;
    if (rt > maxX) maxX = rt;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    for (let side = 0; side < 2; side++) {
      const ny = side === 0 ? y - 1 : y + 1;
      if (ny < 0 || ny >= h) continue;
      const nrow = ny * w;
      let inRun = false;
      for (let x = l; x <= rt; x++) {
        const q = nrow + x;
        const ok = !lab[q] && (st[q] === OPEN || st[q] === EDGE);
        if (ok && !inRun) {
          if (sp === stack.length) {
            const bigger = new Int32Array(stack.length * 2);
            bigger.set(stack);
            stack = bigger;
          }
          stack[sp++] = q;
        }
        inRun = ok;
      }
    }
  }

  // 3. Grow back to the lines, competing with every other open area. Only
  // pixels within reach matter: the region's box plus 2(r+1) px each side.
  const pad = 2 * (r + 1);
  const bx0 = Math.max(0, minX - pad);
  const bx1 = Math.min(w - 1, maxX + pad);
  const by0 = Math.max(0, minY - pad);
  const by1 = Math.min(h - 1, maxY + pad);
  let ours: number[] = [];
  let theirs: number[] = [];
  for (let i = 0; i < edges.length; i++) {
    const m = edges[i];
    if (lab[m] === 1) { ours.push(m); continue; }
    const x = m % w;
    const y = (m - x) / w;
    if (x >= bx0 && x <= bx1 && y >= by0 && y <= by1) theirs.push(m);
  }
  const claimed: number[] = []; // NEAR pixels another area took, cleared at the end
  const grow = (from: number[], id: number, K: number): number[] => {
    const next: number[] = [];
    for (let i = 0; i < from.length; i++) {
      const m = from[i];
      const x = m % w;
      const y = (m - x) / w;
      for (let j = 0; j < K; j++) {
        const nx = x + DX[j];
        const ny = y + DY[j];
        if (nx < bx0 || ny < by0 || nx > bx1 || ny > by1) continue;
        const q = ny * w + nx;
        if (lab[q] || st[q] !== NEAR) continue;
        // A diagonal step may not squeeze between two line pixels: that is
        // how a one-pixel diagonal line is drawn, and the step would cross it.
        if (j >= 4 && st[m + DX[j]] === LINE && st[m + DY[j] * w] === LINE) continue;
        lab[q] = id;
        next.push(q);
        if (id === 2) claimed.push(q);
      }
    }
    return next;
  };
  for (let k = 0; k <= r && (ours.length > 0 || theirs.length > 0); k++) {
    const K = k % 2 === 1 ? 8 : 4;
    // The other areas step first, so a pixel both reach in the same round is
    // theirs: the fill stops a pixel short in an opening rather than leak.
    theirs = grow(theirs, 2, K);
    ours = grow(ours, 1, K);
  }
  for (let i = 0; i < claimed.length; i++) lab[claimed[i]] = 0;
  return lab;
}
