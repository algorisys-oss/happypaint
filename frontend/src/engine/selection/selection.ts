/**
 * selection — CPU-side selection mask math. The mask is a document-sized
 * Uint8Array of COVERAGE, 0..255 (v0.195.0 — before that it was binary, 1 =
 * selected): 255 is fully selected, 0 not at all, anything between is partly
 * selected, the way a Photoshop or Krita selection is a greyscale mask. The
 * shape tools still rasterize hard polygons (even-odd scanline fill, 0/255);
 * soft coverage comes from layer alpha, layer masks and saved selections.
 *
 * Every operation here reduces to the old binary one on a 0/255 mask, so a
 * hard selection behaves exactly as it did.
 */

export interface SelPoint {
  x: number;
  y: number;
}

/** Boolean combination mode for a new selection against the committed one. */
export type SelMode = 'replace' | 'add' | 'subtract' | 'intersect';

/**
 * The mode a selection gesture actually commits with: the sticky toolbar mode,
 * unless Shift/Alt are held — those keep their Photoshop meaning and win, so
 * the modifier muscle memory still works whatever the toolbar is set to.
 * (The toolbar modes exist because a pen-only tablet has no modifiers at all.)
 */
export function resolveSelMode(sticky: SelMode, shift: boolean, alt: boolean): SelMode {
  if (shift && alt) return 'intersect';
  if (alt) return 'subtract';
  if (shift) return 'add';
  return sticky;
}

/**
 * Combine a new selection `src` (coverage) with the committed `base` by mode —
 * the one place every selection source (shapes, wand, layer alpha, masks,
 * paths, saved selections) does it:
 *   replace   → src
 *   add       → max(base, src)
 *   subtract  → base × (1 − src)
 *   intersect → min(base, src)
 * On 0/255 masks these are exactly the binary union / difference /
 * intersection. Subtract or intersect with no base is empty. Returns a fresh
 * mask; neither input is changed.
 */
export function combineCoverage(base: Uint8Array | null, src: Uint8Array, mode: SelMode): Uint8Array {
  const n = src.length;
  if (mode === 'replace' || (mode === 'add' && !base)) return src.slice();
  const out = new Uint8Array(n);
  if (!base) return out; // subtract / intersect against nothing
  if (mode === 'add') {
    for (let i = 0; i < n; i++) out[i] = base[i] > src[i] ? base[i] : src[i];
  } else if (mode === 'intersect') {
    for (let i = 0; i < n; i++) out[i] = base[i] < src[i] ? base[i] : src[i];
  } else {
    for (let i = 0; i < n; i++) {
      const b = src[i];
      out[i] = b === 0 ? base[i] : b === 255 ? 0 : Math.round((base[i] * (255 - b)) / 255);
    }
  }
  return out;
}

/**
 * One channel of an RGBA pixel buffer as coverage 0..255 — layer alpha
 * (channel 3) or a layer mask's grey (channel 0). Byte buffers copy straight
 * across; float buffers (0..1) scale and round.
 */
export function coverageFromChannel(px: Uint8Array | Float32Array, channel: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  if (px instanceof Float32Array) {
    for (let i = 0; i < n; i++) {
      const v = px[i * 4 + channel];
      out[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
    }
  } else {
    for (let i = 0; i < n; i++) out[i] = px[i * 4 + channel];
  }
  return out;
}

/** Invert a coverage mask (255 − v). Self-inverse. */
export function invertCoverage(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = 255 - mask[i];
  return out;
}

/** True when every pixel is fully selected (a Select All, in effect). */
export function isFullCoverage(mask: Uint8Array): boolean {
  for (let i = 0; i < mask.length; i++) if (mask[i] !== 255) return false;
  return true;
}

/** Rasterize a closed polygon into `mask`, writing `value` (255 = add, 0 =
 *  subtract; the selection tools write 255). */
export function rasterizePolygon(
  mask: Uint8Array,
  width: number,
  height: number,
  points: SelPoint[],
  value: number,
): void {
  if (points.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  const xs: number[] = [];

  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j];
      const b = points[i];
      if (a.y <= cy === b.y <= cy) continue; // edge doesn't cross this scanline
      xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xStart = Math.max(0, Math.round(xs[k]));
      const xEnd = Math.min(width - 1, Math.round(xs[k + 1]) - 1);
      if (xEnd < xStart) continue;
      mask.fill(value, y * width + xStart, y * width + xEnd + 1);
    }
  }
}

/** Sub-scanlines sampled per pixel row by `rasterizePolygonCoverage`. Four is
 *  the usual quality/cost knee: vertical edges are exact either way (the x
 *  overlap is analytic), and 4 steps put a shallow diagonal's error under one
 *  16th of a pixel — visually clean without a 16× scanline bill on a big doc. */
const COVERAGE_SUBSAMPLES = 4;

/**
 * Anti-aliased sibling of `rasterizePolygon`: rasterize a closed polygon into a
 * 0..255 *coverage* map instead of a binary mask. Coverage is analytic in x (the
 * exact overlap of each span with each pixel) and 4× supersampled in y, so
 * sloped edges come out smooth rather than stair-stepped.
 *
 * Coverage is merged with **max**, not added — calling this once per symmetry
 * copy unions the copies, and an overlap can't darken a soft edge twice.
 *
 * Used by Fill mode (`paint-engine.fillShape`), which needs a real alpha per
 * pixel so the fill can composite at the brush opacity; the selection tools keep
 * the binary version, whose feathering happens later on the GPU mask.
 */
export function rasterizePolygonCoverage(
  cov: Uint8Array,
  width: number,
  height: number,
  points: SelPoint[],
): void {
  if (points.length < 3) return;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(width - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  if (x1 < x0 || y1 < y0) return; // entirely off-canvas

  const row = new Float32Array(x1 - x0 + 1);
  const share = 1 / COVERAGE_SUBSAMPLES;
  const xs: number[] = [];

  for (let y = y0; y <= y1; y++) {
    row.fill(0);
    for (let s = 0; s < COVERAGE_SUBSAMPLES; s++) {
      const cy = y + (s + 0.5) * share;
      xs.length = 0;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[j];
        const b = points[i];
        if (a.y <= cy === b.y <= cy) continue; // edge doesn't cross this sub-scanline
        xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      // Even-odd pairing gives disjoint spans, so a span may be accumulated
      // without worrying about double-counting within this sub-scanline.
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const sx = Math.max(x0, xs[k]);
        const ex = Math.min(x1 + 1, xs[k + 1]);
        if (ex <= sx) continue;
        const pxEnd = Math.ceil(ex) - 1;
        for (let px = Math.floor(sx); px <= pxEnd; px++) {
          const overlap = Math.min(px + 1, ex) - Math.max(px, sx);
          if (overlap > 0) row[px - x0] += overlap * share;
        }
      }
    }
    const base = y * width;
    for (let x = x0; x <= x1; x++) {
      const v = row[x - x0];
      if (v <= 0) continue;
      const a = v >= 1 ? 255 : Math.round(v * 255);
      if (a > cov[base + x]) cov[base + x] = a;
    }
  }
}

/**
 * Even-odd fill across *multiple* closed contours into `mask` (writes 1 inside).
 * Crossings from every contour share one scanline tally, so nested subpaths
 * (an island inside a path) cancel to a hole — exactly what a vector fill needs.
 */
export function rasterizeContoursEvenOdd(
  mask: Uint8Array,
  width: number,
  height: number,
  contours: SelPoint[][],
): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of contours) {
    for (const p of c) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minY)) return;
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (const pts of contours) {
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[j];
        const b = pts[i];
        if (a.y <= cy === b.y <= cy) continue;
        xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xStart = Math.max(0, Math.round(xs[k]));
      const xEnd = Math.min(width - 1, Math.round(xs[k + 1]) - 1);
      if (xEnd < xStart) continue;
      mask.fill(1, y * width + xStart, y * width + xEnd + 1);
    }
  }
}

/**
 * Anti-aliased sibling of `rasterizeContoursEvenOdd`: even-odd fill across
 * *multiple* closed contours into a 0..255 coverage map. This is what a vector
 * path fill needs, and neither neighbour above provides it:
 *
 *  - `rasterizeContoursEvenOdd` shares one scanline tally across every contour,
 *    so a nested subpath cancels to a hole — but it writes a hard 0/1 mask, so
 *    a closed Pen fill gets stair-stepped edges beside the brush's smooth ones.
 *  - `rasterizePolygonCoverage` is antialiased but per-polygon, and merges with
 *    max, so calling it once per contour *unions* them and a hole fills solid.
 *
 * So crossings from every contour go into one tally (the even-odd half) and
 * spans accumulate their exact x overlap over 4 sub-scanlines (the coverage
 * half). Like `rasterizePolygonCoverage` the result merges into `cov` with
 * **max**, so a second call unions rather than double-darkening a soft edge.
 */
export function rasterizeContoursCoverage(
  cov: Uint8Array,
  width: number,
  height: number,
  contours: SelPoint[][],
): void {
  // A contour needs three points to bound any area. (Skipping them is only
  // tidiness: a two-point contour contributes a pair of crossings at the same x,
  // which pairs into a zero-width span and adds nothing either way.)
  const closed = contours.filter((c) => c.length >= 3);
  if (closed.length === 0) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of closed) {
    for (const p of c) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(width - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  if (x1 < x0 || y1 < y0) return; // entirely off-canvas

  const row = new Float32Array(x1 - x0 + 1);
  const share = 1 / COVERAGE_SUBSAMPLES;
  const xs: number[] = [];

  for (let y = y0; y <= y1; y++) {
    row.fill(0);
    for (let s = 0; s < COVERAGE_SUBSAMPLES; s++) {
      const cy = y + (s + 0.5) * share;
      xs.length = 0;
      // One tally for every contour — this is what makes a nested subpath a
      // hole rather than a second filled island.
      for (const pts of closed) {
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const a = pts[j];
          const b = pts[i];
          if (a.y <= cy === b.y <= cy) continue; // edge doesn't cross this sub-scanline
          xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      // Even-odd pairing gives disjoint spans, so a span may be accumulated
      // without worrying about double-counting within this sub-scanline.
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const sx = Math.max(x0, xs[k]);
        const ex = Math.min(x1 + 1, xs[k + 1]);
        if (ex <= sx) continue;
        const pxEnd = Math.ceil(ex) - 1;
        for (let px = Math.floor(sx); px <= pxEnd; px++) {
          const overlap = Math.min(px + 1, ex) - Math.max(px, sx);
          if (overlap > 0) row[px - x0] += overlap * share;
        }
      }
    }
    const base = y * width;
    for (let x = x0; x <= x1; x++) {
      const v = row[x - x0];
      if (v <= 0) continue;
      const a = v >= 1 ? 255 : Math.round(v * 255);
      if (a > cov[base + x]) cov[base + x] = a;
    }
  }
}

export function rectPolygon(a: SelPoint, b: SelPoint): SelPoint[] {
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ];
}

export function ellipsePolygon(a: SelPoint, b: SelPoint, segments = 64): SelPoint[] {
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const rx = Math.abs(b.x - a.x) / 2;
  const ry = Math.abs(b.y - a.y) / 2;
  const out: SelPoint[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    out.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
  }
  return out;
}

/**
 * Feather a coverage mask into a softer 0..255 mask via a separable box blur
 * of the given pixel radius. Returns a fresh Uint8Array (the input is unchanged
 * — feather is a live radius applied on top of the stored selection).
 */
export function featherMask(
  coverage: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const r = Math.max(1, Math.round(radius));
  const win = 2 * r + 1;
  const clamp = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);

  const src = new Float32Array(width * height);
  for (let i = 0; i < coverage.length; i++) src[i] = coverage[i] / 255;

  const tmp = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[row + clamp(k, width - 1)];
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / win;
      sum += src[row + clamp(x + r + 1, width - 1)] - src[row + clamp(x - r, width - 1)];
    }
  }

  const out = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[clamp(k, height - 1) * width + x];
    for (let y = 0; y < height; y++) {
      out[y * width + x] = Math.round(Math.min(1, sum / win) * 255);
      sum += tmp[clamp(y + r + 1, height - 1) * width + x] - tmp[clamp(y - r, height - 1) * width + x];
    }
  }
  return out;
}

/**
 * One pass of a running window max (or min) along a line of `n` samples at
 * `stride` from `offset`: out = extreme of src over [i − r, i + r] clipped to
 * the line. A monotonic deque keeps it O(n) whatever the radius.
 */
function slideExtreme(src: Uint8Array, out: Uint8Array, offset: number, stride: number, n: number, r: number, max: boolean, dq: Int32Array): void {
  let head = 0;
  let tail = 0;
  const better = (a: number, b: number) => (max ? a >= b : a <= b);
  // Feed indices 0..min(r, n−1) before the first output.
  let next = 0;
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + r);
    while (next <= hi) {
      const v = src[offset + next * stride];
      while (tail > head && better(v, src[offset + dq[tail - 1] * stride])) tail--;
      dq[tail++] = next++;
    }
    while (dq[head] < i - r) head++;
    out[offset + i * stride] = src[offset + dq[head] * stride];
  }
}

/** Separable square max / min filter of radius `r` (window clipped to the canvas). */
function squareExtreme(mask: Uint8Array, width: number, height: number, r: number, max: boolean): Uint8Array {
  const tmp = new Uint8Array(width * height);
  const out = new Uint8Array(width * height);
  const dq = new Int32Array(Math.max(width, height));
  for (let y = 0; y < height; y++) slideExtreme(mask, tmp, y * width, 1, width, r, max, dq);
  for (let x = 0; x < width; x++) slideExtreme(tmp, out, x, width, height, r, max, dq);
  return out;
}

/**
 * **Grow** (Photoshop's Expand) a coverage mask by `radius` px: each pixel
 * takes the highest coverage within the square window around it — a greyscale
 * dilation, so a soft edge moves outward keeping its softness. On a 0/255 mask
 * it is the binary "any pixel in the window is set". O(width·height) at any
 * radius.
 */
export function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  return squareExtreme(mask, width, height, Math.max(1, Math.round(radius)), true);
}

/** **Shrink** (Contract) by `radius` px: the lowest coverage in the window — a
 *  greyscale erosion. Outside the canvas counts as selected (the window is
 *  clipped), so the canvas edge isn't eaten away. */
export function erodeMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  return squareExtreme(mask, width, height, Math.max(1, Math.round(radius)), false);
}

/** **Smooth** a selection: box-blur its coverage and re-threshold at 50%,
 *  rounding jagged corners and filling small nicks. The result is hard (0/255)
 *  — Smooth is an edge clean-up, so a soft selection comes out hard-edged. */
export function smoothMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const soft = featherMask(mask, width, height, radius); // 0..255 coverage
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = soft[i] >= 128 ? 255 : 0;
  return out;
}

/** True if any byte in the mask is set (Uint32 stride for speed). */
export function maskHasContent(mask: Uint8Array): boolean {
  const words = new Uint32Array(mask.buffer, mask.byteOffset, mask.byteLength >> 2);
  for (let i = 0; i < words.length; i++) if (words[i] !== 0) return true;
  for (let i = words.length << 2; i < mask.length; i++) if (mask[i] !== 0) return true;
  return false;
}
