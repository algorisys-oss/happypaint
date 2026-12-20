/**
 * image-trace — a raster layer's pixels → filled vector shapes (vector parity
 * Phase 7, Illustrator's Image Trace + Expand, Inkscape's Trace Bitmap).
 *
 * 1. Working size: images bigger than `maxPixels` are box-averaged down by a
 *    whole factor first (the shapes are scaled back up), so a 4k canvas costs
 *    what a 2k one does.
 * 2. Colours: median cut (`color/median-cut.ts`) on a sample picks the
 *    palette; every pixel takes its nearest palette colour through a 15-bit
 *    lookup table. Transparent pixels (alpha < 128) are never traced; with
 *    `ignoreWhite`, near-white palette colours are not either.
 *    Black and white: a pixel is ink when its lightness over white is below
 *    `threshold`; the lightness itself is the field, so the outline sits
 *    between pixels where the anti-aliasing says it does.
 * 3. Stacked shapes (Inkscape's "stack scans"): colours are ordered by area,
 *    largest at the bottom, and shape k covers every pixel of colour k *or
 *    any colour above it*. Each shape is drawn over a larger one, so fitted
 *    edges never leave a hairline gap between two colours.
 * 4. Outlines: marching squares at the mask's edge (`contours`, typed arrays;
 *    linking as in `text/glyph-trace.ts`); loops smaller than `noise` px²
 *    are dropped (a speck goes, a pinhole fills).
 * 5. Curves: two [1 2 1] passes round each loop (`smoothLoop`) take out
 *    the pixel staircase, then `fitLoop` from glyph-trace (corners over `corner`°, then
 *    least-squares cubics within `tolerance` px).
 *
 * One shape per colour, a compound path filled even-odd. Pure: no DOM, so it
 * runs in a worker (`image-trace-worker.ts`).
 *
 * Centre line (v0.252.13, `centerline-trace.ts`): the black-and-white ink
 * becomes open strokes along the middle of each line instead of filled
 * outlines.
 */

import type { PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { fitLoop } from '../text/glyph-trace';
import { tracedToSubpaths } from '../text/outline-paths';
import { extractPaletteColors } from '../color/median-cut';
import { hexToRgb01 } from '../color/color';
import { traceCenterlines } from './centerline-trace';

export type TraceMode = 'colour' | 'bw' | 'centerline';

export interface TraceOptions {
  mode: TraceMode;
  /** Colour mode: how many colours (2..16). */
  colours: number;
  /** Black and white: lightness 0..255 below which a pixel is ink. */
  threshold: number;
  /** Colour mode: leave near-white areas empty (paper). */
  ignoreWhite: boolean;
  /** Drop outlines enclosing less than this many document px². */
  noise: number;
  /** Curve fit tolerance, document px. Higher = fewer points, smoother. */
  tolerance: number;
  /** Turns sharper than this (degrees) stay corners. */
  corner: number;
}

export const TRACE_DEFAULTS: TraceOptions = {
  mode: 'colour',
  colours: 6,
  threshold: 128,
  ignoreWhite: true,
  noise: 8,
  tolerance: 1,
  corner: 60,
};

export interface TraceResult {
  /** Bottom first. */
  specs: PathSpec[];
  anchors: number;
}

/** Working-size cap for the real trace (2048²). */
export const TRACE_MAX_PIXELS = 2048 * 2048;

/** Lightest channel value a colour may have and still be "white". */
const WHITE_MIN = 230;

/**
 * Box-average straight-alpha RGBA down by a whole factor so that w·h ≤
 * `maxPixels`. Colour is averaged weighted by alpha (no dark fringes).
 * `factor` = source px per working px (1 = untouched, same array).
 */
export function downsampleRGBA(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  maxPixels: number,
): { data: Uint8Array | Uint8ClampedArray; w: number; h: number; factor: number } {
  const f = w * h <= maxPixels ? 1 : Math.ceil(Math.sqrt((w * h) / maxPixels));
  if (f === 1) return { data: rgba, w, h, factor: 1 };
  const dw = Math.ceil(w / f);
  const dh = Math.ceil(h / f);
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = y * f;
    const y1 = Math.min(h, y0 + f);
    for (let x = 0; x < dw; x++) {
      const x0 = x * f;
      const x1 = Math.min(w, x0 + f);
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = y0; sy < y1; sy++) {
        let i = (sy * w + x0) * 4;
        for (let sx = x0; sx < x1; sx++, i += 4) {
          const al = rgba[i + 3];
          r += rgba[i] * al;
          g += rgba[i + 1] * al;
          b += rgba[i + 2] * al;
          a += al;
        }
      }
      const o = (y * dw + x) * 4;
      const n = (x1 - x0) * (y1 - y0);
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(a / n);
    }
  }
  return { data: out, w: dw, h: dh, factor: f };
}

/**
 * Closed outlines of `field` ≥ `t` (row-major w × h, 0..255), in image
 * coordinates (pixel i covers [i, i+1]). Crossings are interpolated, so an
 * anti-aliased field gives sub-pixel edges; a two-valued one gives edges
 * through pixel-edge midpoints. Saddles: the cell's average decides.
 */
export function contours(field: ArrayLike<number>, w: number, h: number, t: number): Pt[][] {
  // Padded by one empty pixel all round: image pixel (x, y) is (x + 1, y + 1).
  const W = w + 2;
  const H = h + 2;
  const v = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) {
    const row = (y + 1) * W + 1;
    for (let x = 0; x < w; x++) v[row + x] = field[y * w + x];
  }
  const point = new Map<number, Pt>();
  const link = new Map<number, number>(); // edge → first neighbour
  const link2 = new Map<number, number>(); // edge → second neighbour
  const join = (e1: number, e2: number) => {
    if (link.has(e1)) link2.set(e1, e2);
    else link.set(e1, e2);
    if (link.has(e2)) link2.set(e2, e1);
    else link.set(e2, e1);
  };
  // Crossing on the edge between padded corners i (at x0, y0) and j.
  const cross = (i: number, j: number, x0: number, y0: number, horizontal: boolean): Pt => {
    const a = v[i];
    const b = v[j];
    const f = a === b ? 0.5 : (t - a) / (b - a);
    return horizontal ? { x: x0 + f - 0.5, y: y0 - 0.5 } : { x: x0 - 0.5, y: y0 + f - 0.5 };
  };
  for (let y = 0; y < H - 1; y++) {
    let i = y * W;
    // Carry the right column of the previous cell as this one's left column.
    let a = v[i] >= t;
    let d = v[i + W] >= t;
    for (let x = 0; x < W - 1; x++, i++) {
      const b = v[i + 1] >= t;
      const c = v[i + 1 + W] >= t;
      if (a === b && b === c && c === d) {
        a = b;
        d = c;
        continue;
      }
      // Edge ids: horizontal (x,y)-(x+1,y) = 2·(y·W+x), vertical (x,y)-(x,y+1) = +1.
      const T = 2 * i;
      const R = 2 * (i + 1) + 1;
      const B = 2 * (i + W);
      const L = 2 * i + 1;
      if (a !== b && !point.has(T)) point.set(T, cross(i, i + 1, x, y, true));
      if (b !== c && !point.has(R)) point.set(R, cross(i + 1, i + 1 + W, x + 1, y, false));
      if (d !== c && !point.has(B)) point.set(B, cross(i + W, i + W + 1, x, y + 1, true));
      if (a !== d && !point.has(L)) point.set(L, cross(i, i + W, x, y, false));
      const n = (a !== b ? 1 : 0) + (b !== c ? 1 : 0) + (d !== c ? 1 : 0) + (a !== d ? 1 : 0);
      if (n === 2) {
        const e: number[] = [];
        if (a !== b) e.push(T);
        if (b !== c) e.push(R);
        if (d !== c) e.push(B);
        if (a !== d) e.push(L);
        join(e[0], e[1]);
      } else {
        // Saddle: two opposite corners inside.
        const centreIn = (v[i] + v[i + 1] + v[i + 1 + W] + v[i + W]) / 4 >= t;
        if ((a && c) === centreIn) {
          join(T, R);
          join(B, L);
        } else {
          join(T, L);
          join(R, B);
        }
      }
      a = b;
      d = c;
    }
  }
  const loops: Pt[][] = [];
  const seen = new Set<number>();
  for (const start of link.keys()) {
    if (seen.has(start)) continue;
    const loop: Pt[] = [];
    let prev = -1;
    let cur: number | undefined = start;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      loop.push(point.get(cur)!);
      const n1: number | undefined = link.get(cur);
      const next: number | undefined = n1 !== prev ? n1 : link2.get(cur);
      prev = cur;
      cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** Signed shoelace area of a closed polyline. */
export function loopArea(loop: readonly Pt[]): number {
  let s = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) s += loop[j].x * loop[i].y - loop[i].x * loop[j].y;
  return s / 2;
}

/**
 * Two passes of a [1 2 1] average round a closed loop: takes the pixel
 * staircase out of a hard edge (a disc traced from aliased pixels otherwise
 * reads as dozens of tiny corners) while a real corner, turning over far
 * more than the two-point reach, stays a corner. Loops under 8 points are
 * left alone.
 */
export function smoothLoop(loop: readonly Pt[], passes = 2): Pt[] {
  const n = loop.length;
  let cur = loop.slice();
  if (n < 8) return cur;
  for (let k = 0; k < passes; k++) {
    const next: Pt[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n];
      const b = cur[i];
      const c = cur[(i + 1) % n];
      next[i] = { x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4 };
    }
    cur = next;
  }
  return cur;
}

/** The palette and each pixel's colour index (255 = not traced). */
export function quantize(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  colours: number,
): { palette: [number, number, number][]; labels: Uint8Array } {
  const n = w * h;
  // Median cut on at most ~40 000 pixels, taken on a regular stride.
  const step = Math.max(1, Math.floor(n / 40000));
  const sample = new Uint8Array(Math.ceil(n / step) * 4);
  let k = 0;
  for (let p = 0; p < n; p += step, k += 4) sample.set(rgba.subarray(p * 4, p * 4 + 4), k);
  const hex = extractPaletteColors(sample.subarray(0, k), Math.max(2, Math.min(16, Math.round(colours))));
  const palette = hex.map((c) => {
    const [r, g, b] = hexToRgb01(c);
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)] as [number, number, number];
  });
  const labels = new Uint8Array(n).fill(255);
  if (!palette.length) return { palette, labels };
  // Nearest palette colour per 15-bit colour, filled as met.
  const lut = new Int16Array(32768).fill(-1);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (rgba[i + 3] < 128) continue;
    const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
    let best = lut[key];
    if (best < 0) {
      const r = ((rgba[i] >> 3) << 3) + 4;
      const g = ((rgba[i + 1] >> 3) << 3) + 4;
      const b = ((rgba[i + 2] >> 3) << 3) + 4;
      let bd = Infinity;
      for (let c = 0; c < palette.length; c++) {
        const q = palette[c];
        // Weighted RGB distance ("redmean" lite): green counts most.
        const d = 2 * (r - q[0]) ** 2 + 4 * (g - q[1]) ** 2 + 3 * (b - q[2]) ** 2;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      lut[key] = best;
    }
    labels[p] = best;
  }
  return { palette, labels };
}

function outline(field: Uint8Array, w: number, h: number, t: number, opts: TraceOptions, factor: number): Subpath[] {
  const minArea = Math.max(0, opts.noise) / (factor * factor);
  const tol = Math.max(0.05, opts.tolerance / factor);
  const loops = contours(field, w, h, t).filter((l) => Math.abs(loopArea(l)) >= Math.max(minArea, 0.5));
  const fitted = loops.map((l) => fitLoop(smoothLoop(l), tol, opts.corner));
  return tracedToSubpaths(fitted, (x, y) => ({ x: x * factor, y: y * factor }));
}

function filled(subpaths: Subpath[], rgb: readonly number[]): PathSpec {
  return {
    subpaths,
    fill: { color: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255], opacity: 1 },
    fillRule: 'evenodd',
  };
}

/**
 * Trace straight-alpha sRGB pixels (w × h) into filled shapes in document px
 * (the image's top-left at 0, 0; one image px = one document px).
 * `maxPixels` caps the working size (the preview passes a small one).
 */
export function traceImage(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  options: Partial<TraceOptions> = {},
  maxPixels = TRACE_MAX_PIXELS,
): TraceResult {
  const opts = { ...TRACE_DEFAULTS, ...options };
  if (w <= 0 || h <= 0) return { specs: [], anchors: 0 };
  const src = downsampleRGBA(rgba, w, h, maxPixels);
  const { w: sw, h: sh, factor } = src;
  const n = sw * sh;
  const specs: PathSpec[] = [];
  if (opts.mode === 'bw' || opts.mode === 'centerline') {
    // Darkness over white: 255 − lightness of the pixel composited on white.
    const field = new Uint8Array(n);
    const d = src.data;
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      field[p] = Math.round(((255 - lum) * d[i + 3]) / 255);
    }
    const t = 255 - Math.max(1, Math.min(254, opts.threshold)) + 0.5;
    if (opts.mode === 'centerline') {
      specs.push(...traceCenterlines(field, sw, sh, t, src.data, opts, factor));
    } else {
      const sub = outline(field, sw, sh, t, opts, factor);
      if (sub.length) specs.push(filled(sub, [0, 0, 0]));
    }
  } else {
    const { palette, labels } = quantize(src.data, sw, sh, opts.colours);
    const count = new Float64Array(palette.length);
    for (let p = 0; p < n; p++) if (labels[p] !== 255) count[labels[p]]++;
    const keep = palette
      .map((rgb, c) => ({ rgb, c }))
      .filter(({ rgb, c }) => count[c] > 0 && !(opts.ignoreWhite && Math.min(rgb[0], rgb[1], rgb[2]) >= WHITE_MIN))
      .sort((p, q) => count[q.c] - count[p.c] || p.c - q.c);
    // rank[c] = position from the bottom; 255 = not traced.
    const rank = new Uint8Array(256).fill(255);
    keep.forEach(({ c }, r) => (rank[c] = r));
    const field = new Uint8Array(n);
    for (let r = 0; r < keep.length; r++) {
      for (let p = 0; p < n; p++) {
        const k = rank[labels[p]];
        field[p] = k !== 255 && k >= r ? 255 : 0;
      }
      const sub = outline(field, sw, sh, 128, opts, factor);
      if (sub.length) specs.push(filled(sub, keep[r].rgb));
    }
  }
  let anchors = 0;
  for (const s of specs) for (const sp of s.subpaths) anchors += sp.anchors.length;
  return { specs, anchors };
}
