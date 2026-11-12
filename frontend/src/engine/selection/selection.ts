/**
 * selection — CPU-side selection mask math. The mask is a document-sized
 * Uint8Array of COVERAGE, 0..255 (v0.195.0 — before that it was binary, 1 =
 * selected): 255 is fully selected, 0 not at all, anything between is partly
 * selected, the way a Photoshop or Krita selection is a greyscale mask. The
 * rectangle marquee rasterizes a hard polygon (even-odd scanline fill, 0/255);
 * the ellipse and lassos anti-alias their edge by default (v0.209.0); soft
 * coverage also comes from feather, layer alpha, layer masks and saved
 * selections.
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
 * pixel so the fill can composite at the brush opacity, and by the ellipse /
 * lasso selections at commit when Anti-alias is on (v0.209.0; their live
 * preview stays on the cheaper binary version).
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

/**
 * An ellipse as a polygon. With no `segments`, the count follows the size so
 * each flat strays at most ~0.1 px from the true curve (a chord of angle 2π/n
 * on radius r bows by r·(1 − cos π/n) ≈ r·π²/2n²). A fixed 64-gon showed 1 px+
 * flats on large ellipses (round 35).
 */
export function ellipsePolygon(a: SelPoint, b: SelPoint, segments?: number): SelPoint[] {
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const rx = Math.abs(b.x - a.x) / 2;
  const ry = Math.abs(b.y - a.y) / 2;
  if (segments === undefined) {
    const r = Math.max(rx, ry);
    segments = Math.min(2048, Math.max(64, Math.ceil(Math.PI * Math.sqrt(r / 0.2))));
  }
  const out: SelPoint[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    out.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
  }
  return out;
}

/**
 * Box radii for three successive box blurs whose combined variance matches a
 * Gaussian of standard deviation `sigma` (a box of radius r has variance
 * r(r+1)/3; variances add). Mixes two neighbouring integer radii so the match
 * holds at small sigmas too — the classic "boxes for Gauss" construction.
 */
export function gaussBoxRadii(sigma: number): [number, number, number] {
  const target = sigma * sigma;
  const lo = Math.max(0, Math.floor(Math.sqrt(target + 0.25) - 0.5));
  const vLo = (lo * (lo + 1)) / 3;
  const vHi = ((lo + 1) * (lo + 2)) / 3;
  // m passes at `lo`, the rest at `lo + 1`: m·vLo + (3 − m)·vHi ≈ target.
  const m = Math.min(3, Math.max(0, Math.round((3 * vHi - target) / (vHi - vLo))));
  return [0, 1, 2].map((i) => (i < m ? lo : lo + 1)) as [number, number, number];
}

/** Running-sum box blur of radius `r` along every row of a w×h float image
 *  (edge samples extended). */
function boxRows(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  if (r <= 0) return dst.set(src);
  const win = 2 * r + 1;
  const last = w - 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[o + (k < 0 ? 0 : k > last ? last : k)];
    for (let i = 0; i < w; i++) {
      dst[o + i] = sum / win;
      const add = i + r + 1;
      const sub = i - r;
      sum += src[o + (add > last ? last : add)] - src[o + (sub < 0 ? 0 : sub)];
    }
  }
}

/** The same down every column, swept row by row so memory is read in order. */
function boxCols(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, sum: Float64Array): void {
  if (r <= 0) return dst.set(src);
  const win = 2 * r + 1;
  const last = h - 1;
  sum.fill(0, 0, w);
  for (let k = -r; k <= r; k++) {
    const o = (k < 0 ? 0 : k > last ? last : k) * w;
    for (let x = 0; x < w; x++) sum[x] += src[o + x];
  }
  for (let y = 0; y < h; y++) {
    const o = y * w;
    const add = y + r + 1;
    const sub = y - r;
    const oa = (add > last ? last : add) * w;
    const os = (sub < 0 ? 0 : sub) * w;
    for (let x = 0; x < w; x++) {
      dst[o + x] = sum[x] / win;
      sum[x] += src[oa + x] - src[os + x];
    }
  }
}

/**
 * Feather a coverage mask into a softer 0..255 mask. `radius` is a Gaussian's
 * **sigma** in doc px — Photoshop's definition of its feather radius, so a
 * "Feather 50" here looks like one there (artist feedback round 35; before
 * v0.209.0 this was one box blur of that radius, about half as soft, and a
 * hard ramp rather than a smooth falloff). Three box passes per axis
 * approximate the Gaussian at O(area) whatever the radius, and only the
 * selection's bounding box grown by the blur's reach is processed — outside
 * it every window is all-zero. Returns a fresh Uint8Array (the input is
 * unchanged — feather is a live radius applied on top of the stored selection).
 */
export function featherMask(
  coverage: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const out = new Uint8Array(width * height);
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    const o = y * width;
    for (let x = 0; x < width; x++) {
      if (!coverage[o + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return out; // nothing selected, nothing to soften

  const radii = gaussBoxRadii(Math.max(0.5, radius));
  const reach = radii[0] + radii[1] + radii[2];
  const x0 = Math.max(0, minX - reach);
  const y0 = Math.max(0, minY - reach);
  const w = Math.min(width - 1, maxX + reach) - x0 + 1;
  const h = Math.min(height - 1, maxY + reach) - y0 + 1;

  let a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const src = (y + y0) * width + x0;
    for (let x = 0; x < w; x++) a[y * w + x] = coverage[src + x] / 255;
  }
  let b = new Float32Array(w * h);
  for (const r of radii) {
    boxRows(a, b, w, h, r);
    [a, b] = [b, a];
  }
  const sum = new Float64Array(w);
  for (const r of radii) {
    boxCols(a, b, w, h, r, sum);
    [a, b] = [b, a];
  }
  for (let y = 0; y < h; y++) {
    const dst = (y + y0) * width + x0;
    for (let x = 0; x < w; x++) {
      const v = a[y * w + x];
      out[dst + x] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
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
  // featherMask takes a Gaussian sigma since v0.209.0; Smooth by r keeps the
  // strength of the box blur it always used (variance r(r+1)/3), so a given
  // Smooth amount rounds corners exactly as much as before.
  const r = Math.max(1, Math.round(radius));
  const soft = featherMask(mask, width, height, Math.sqrt((r * (r + 1)) / 3)); // 0..255 coverage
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
