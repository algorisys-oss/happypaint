/**
 * Intermediate-colour grid (Clip Studio Paint's "Intermediate Color" palette),
 * from 2 to 6 colours (artist round 29; Clip Studio's is fixed at four). The
 * colours sit on the grid's top and bottom edges: each edge is a multi-stop
 * ramp, and the rows blend from the top edge to the bottom one. With two
 * colours on each edge that is exactly the four-corner bilinear grid. Every
 * colour picked lands on a cell exactly: a middle stop is snapped to the
 * nearest column, so the spacing is even to within half a cell.
 *
 * Three mixing spaces:
 * - `oklab` (Perceptual, default) — Björn Ottosson's OKLab. Even steps in
 *   lightness and hue, and midpoints that don't sag dark or go muddy the way
 *   gamma-encoded RGB does (red→green passes through olive, not brown).
 * - `rgb` — straight interpolation of the sRGB-encoded channels, which is what
 *   Clip Studio does; kept for artists who expect its look.
 * - `pigment` (v0.257.0) — mixed like paint (spectral Kubelka-Munk,
 *   color/pigment-spectral.ts): blue and yellow make green, black and yellow an
 *   olive. Each cell is a pigment mix of its neighbours on the edges, then of
 *   the two edges, so the stops stay exact.
 */

import { hexToRgb01, linearToSrgb, rgbBytesToHex, srgbToLinear } from './color';
import { spectralMix } from './pigment-spectral';

export type MixSpace = 'oklab' | 'rgb' | 'pigment';

/** The six colour wells, by place: top / bottom × left / middle / right. */
export type MixSlot = 'tl' | 'tm' | 'tr' | 'bl' | 'bm' | 'br';
export type MixWells = Record<MixSlot, string>;

export const MIX_COUNT_MIN = 2;
export const MIX_COUNT_MAX = 6;

/**
 * Which wells each colour count uses, left to right on each edge. Every well
 * keeps its colour whether or not the count uses it, so changing the count
 * never moves a colour to the other edge, and the four corners of 4 stay put.
 */
export const MIX_LAYOUT: Record<number, { top: MixSlot[]; bottom: MixSlot[] }> = {
  2: { top: ['tl', 'tr'], bottom: [] },
  3: { top: ['tl', 'tr'], bottom: ['bm'] },
  4: { top: ['tl', 'tr'], bottom: ['bl', 'br'] },
  5: { top: ['tl', 'tm', 'tr'], bottom: ['bl', 'br'] },
  6: { top: ['tl', 'tm', 'tr'], bottom: ['bl', 'bm', 'br'] },
};

/** The colours on each edge for `count` colours (clamped to 2..6; NaN → 4). */
export function mixEdges(wells: MixWells, count: number): { top: string[]; bottom: string[] } {
  const n = Number.isFinite(count) ? clampInt(count, MIX_COUNT_MIN, MIX_COUNT_MAX) : 4;
  const l = MIX_LAYOUT[n];
  return { top: l.top.map((k) => wells[k]), bottom: l.bottom.map((k) => wells[k]) };
}

export const MIX_ROWS_MIN = 1;
export const MIX_ROWS_MAX = 15;
export const MIX_COLS_MIN = 2;
export const MIX_COLS_MAX = 15;

type Vec3 = [number, number, number];

export function hexToOklab(hex: string): Vec3 {
  const [r, g, b] = hexToRgb01(hex).map(srgbToLinear) as Vec3;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → "#rrggbb", clamping anything just outside the sRGB gamut. */
export function oklabToHex([L, a, b]: Vec3): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin: Vec3 = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const byte = (c: number) => linearToSrgb(Math.min(1, Math.max(0, c))) * 255;
  return rgbBytesToHex(byte(lin[0]), byte(lin[1]), byte(lin[2]));
}

const linear3 = (p: Vec3, q: Vec3, t: number): Vec3 => [
  p[0] + (q[0] - p[0]) * t,
  p[1] + (q[1] - p[1]) * t,
  p[2] + (q[2] - p[2]) * t,
];

/** sRGB 0..1 mixed as paint (model 2). */
const pigment3 = (p: Vec3, q: Vec3, t: number): Vec3 => spectralMix(p, q, t) as Vec3;

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)));

/**
 * The grid as rows of hex colours, from the colours on its top and bottom
 * edges (`mixEdges`). Stop cells are the stop colours exactly. With no bottom
 * colours, or one row, it is the top edge alone: a ramp. There are always at
 * least as many columns as stops on an edge, so none is lost.
 */
export function mixGrid(
  top: readonly string[],
  bottom: readonly string[],
  rows: number,
  cols: number,
  space: MixSpace = 'oklab',
): string[][] {
  const topStops = top.length ? top : ['#000000'];
  const nr = bottom.length ? clampInt(rows, MIX_ROWS_MIN, MIX_ROWS_MAX) : 1;
  const nc = clampInt(cols, Math.max(MIX_COLS_MIN, topStops.length, bottom.length), MIX_COLS_MAX);
  const enc = (hex: string): Vec3 => (space === 'oklab' ? hexToOklab(hex) : (hexToRgb01(hex) as Vec3));
  const dec = (v: Vec3): string => (space === 'oklab' ? oklabToHex(v) : rgbBytesToHex(v[0] * 255, v[1] * 255, v[2] * 255));
  const lerp3 = space === 'pigment' ? pigment3 : linear3;
  const upper = edge(topStops, nc, enc, lerp3);
  const lower = bottom.length ? edge(bottom, nc, enc, lerp3) : upper;
  const out: string[][] = [];
  for (let r = 0; r < nr; r++) {
    const v = nr === 1 ? 0 : r / (nr - 1);
    const row: string[] = [];
    for (let c = 0; c < nc; c++) {
      // Stops verbatim: a round trip through OKLab can move a byte.
      const exact = r === 0 ? upper.exact[c] : r === nr - 1 ? lower.exact[c] : null;
      row.push(exact ?? dec(lerp3(upper.mix[c], lower.mix[c], v)));
    }
    out.push(row);
  }
  return out;
}

/**
 * One edge across `nc` columns: stop i sits at column round(i·(nc−1)/(m−1))
 * and the columns between two stops ramp from one to the other. A single stop
 * fills the edge.
 */
function edge(
  stops: readonly string[],
  nc: number,
  enc: (hex: string) => Vec3,
  lerp3: (a: Vec3, b: Vec3, t: number) => Vec3,
): { mix: Vec3[]; exact: (string | null)[] } {
  const v = stops.map(enc);
  const exact: (string | null)[] = new Array(nc).fill(null);
  if (stops.length === 1) return { mix: new Array(nc).fill(v[0]), exact: exact.fill(canonical(stops[0])) };
  const at = stops.map((_, i) => Math.round((i * (nc - 1)) / (stops.length - 1)));
  const mix: Vec3[] = [];
  for (let c = 0, j = 0; c < nc; c++) {
    while (j < at.length - 2 && c > at[j + 1]) j++;
    mix.push(lerp3(v[j], v[j + 1], (c - at[j]) / (at[j + 1] - at[j])));
  }
  stops.forEach((hex, i) => (exact[at[i]] = canonical(hex)));
  return { mix, exact };
}

/** A colour as canonical "#rrggbb" (malformed input reads as black, like hexToRgb01). */
function canonical(hex: string): string {
  const [r, g, b] = hexToRgb01(hex);
  return rgbBytesToHex(r * 255, g * 255, b * 255);
}
