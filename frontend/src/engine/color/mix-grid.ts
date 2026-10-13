/**
 * Intermediate-colour grid (Clip Studio Paint's "Intermediate Color" palette):
 * four corner colours, bilinearly blended across a rows × cols grid.
 *
 * Two mixing spaces:
 * - `oklab` (Perceptual, default) — Björn Ottosson's OKLab. Even steps in
 *   lightness and hue, and midpoints that don't sag dark or go muddy the way
 *   gamma-encoded RGB does (red→green passes through olive, not brown).
 * - `rgb` — straight interpolation of the sRGB-encoded channels, which is what
 *   Clip Studio does; kept for artists who expect its look.
 */

import { hexToRgb01, linearToSrgb, rgbBytesToHex, srgbToLinear } from './color';

export type MixSpace = 'oklab' | 'rgb';

/** Corners in reading order: top-left, top-right, bottom-left, bottom-right. */
export type MixCorners = [string, string, string, string];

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

const lerp3 = (p: Vec3, q: Vec3, t: number): Vec3 => [
  p[0] + (q[0] - p[0]) * t,
  p[1] + (q[1] - p[1]) * t,
  p[2] + (q[2] - p[2]) * t,
];

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)));

/**
 * The grid as rows of hex colours. Corner cells are the corner colours
 * exactly. With one row it is a ramp between the two TOP corners (the bottom
 * ones are unused), which is how a two-colour blend is made.
 */
export function mixGrid(corners: MixCorners, rows: number, cols: number, space: MixSpace = 'oklab'): string[][] {
  const nr = clampInt(rows, MIX_ROWS_MIN, MIX_ROWS_MAX);
  const nc = clampInt(cols, MIX_COLS_MIN, MIX_COLS_MAX);
  const enc = (hex: string): Vec3 => (space === 'oklab' ? hexToOklab(hex) : (hexToRgb01(hex) as Vec3));
  const dec = (v: Vec3): string => (space === 'oklab' ? oklabToHex(v) : rgbBytesToHex(v[0] * 255, v[1] * 255, v[2] * 255));
  const [tl, tr, bl, br] = corners.map(enc);
  const out: string[][] = [];
  for (let r = 0; r < nr; r++) {
    const v = nr === 1 ? 0 : r / (nr - 1);
    const left = lerp3(tl, bl, v);
    const right = lerp3(tr, br, v);
    const row: string[] = [];
    for (let c = 0; c < nc; c++) {
      const u = c / (nc - 1);
      const edge = (r === 0 || r === nr - 1) && (c === 0 || c === nc - 1);
      // Corners verbatim: a round trip through OKLab can move a byte.
      row.push(edge ? cornerAt(corners, r === 0 ? 0 : 1, c === 0 ? 0 : 1) : dec(lerp3(left, right, u)));
    }
    out.push(row);
  }
  return out;
}

/** A corner as canonical "#rrggbb" (malformed input reads as black, like hexToRgb01). */
function cornerAt(corners: MixCorners, row: 0 | 1, col: 0 | 1): string {
  const [r, g, b] = hexToRgb01(corners[row * 2 + col]);
  return rgbBytesToHex(r * 255, g * 255, b * 255);
}
