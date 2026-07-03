/**
 * pigment — subtractive (Kubelka-Munk) colour mixing, so paints blend like real
 * pigment: yellow + blue = green, not the muddy grey RGB averaging gives.
 *
 * Why RGB lerp fails: sRGB primaries don't overlap, so yellow (red+green) and
 * blue share no wavelength band — averaging just darkens toward grey, and a
 * `multiply` blend drives it to black. Real pigment is *subtractive*: each paint
 * absorbs part of the spectrum, and the wavelengths both paints reflect survive.
 * For yellow+blue that surviving band is the green region.
 *
 * Model (asset-free, GLSL-portable):
 *   1. linear sRGB → a 7-band reflectance spectrum via a fixed, smooth,
 *      *overlapping* basis B (one curve per primary). Because the curves
 *      overlap, mixed paints keep their shared band.
 *   2. mix spectra with single-constant Kubelka-Munk: per band convert
 *      reflectance R → K/S = (1-R)²/2R (absorption-over-scatter), blend K/S by
 *      the mix weights, convert back R = 1 + K/S − √(K/S² + 2·K/S).
 *   3. spectrum → linear sRGB via T = pseudo-inverse of B, so unmixed colours
 *      round-trip exactly (T·B = I).
 *
 * The same basis constants are emitted as GLSL (`PIGMENT_GLSL`) so the wet-paint
 * shader mixes identically to this CPU path — one source of truth.
 */

import type { Rgb } from './color';

export const SPECTRAL_BINS = 9;

// Gaussian basis: one reflectance curve per primary (red/green/blue), centred in
// band space and wide enough to overlap its neighbours (the overlap is what lets
// mixed paints keep a shared band). Tuned by parameter search (maximise
// round-trip accuracy + "yellow+blue lands a medium green" while keeping
// "red+blue" off green). The wide blue curve reaches into the green band so
// yellow (red+green) and blue share that band → green survives; red sits far
// enough that red+blue absorb to a dark violet instead.
const CENTERS = [8.2, 3.4, 2.0]; // R, G, B centre band
const SIGMA = [1.0, 0.9, 1.7]; // per-primary width

/** B[band][primary] — 7×3 reflectance basis, rows normalized so white (1,1,1)
 *  maps to flat reflectance 1.0. That keeps every in-gamut colour's spectrum in
 *  [0,1] (the KM transform's valid range), so unmixed colours round-trip. */
function buildBasis(): number[][] {
  const B: number[][] = [];
  for (let i = 0; i < SPECTRAL_BINS; i++) {
    const row: number[] = [];
    for (let c = 0; c < 3; c++) {
      const d = i - CENTERS[c];
      row.push(Math.exp(-(d * d) / (2 * SIGMA[c] * SIGMA[c])));
    }
    const sum = row[0] + row[1] + row[2];
    B.push(row.map((v) => v / sum));
  }
  return B;
}

/** Invert a 3×3 (row-major). */
function inv3(m: number[][]): number[][] {
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const A = e * i - f * h;
  const Bc = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * Bc + c * C;
  const id = 1 / det;
  return [
    [A * id, -(b * i - c * h) * id, (b * f - c * e) * id],
    [Bc * id, (a * i - c * g) * id, -(a * f - c * d) * id],
    [C * id, -(a * h - b * g) * id, (a * e - b * d) * id],
  ];
}

/** T = (BᵀB)⁻¹Bᵀ — 3×7 left pseudo-inverse (spectrum → linear RGB). */
function buildT(B: number[][]): number[][] {
  // BtB (3×3)
  const BtB: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < SPECTRAL_BINS; k++) BtB[r][c] += B[k][r] * B[k][c];
  const inv = inv3(BtB);
  // T = inv · Bᵀ  →  3×7
  const T: number[][] = [];
  for (let r = 0; r < 3; r++) {
    const row: number[] = [];
    for (let k = 0; k < SPECTRAL_BINS; k++) {
      let s = 0;
      for (let j = 0; j < 3; j++) s += inv[r][j] * B[k][j];
      row.push(s);
    }
    T.push(row);
  }
  return T;
}

const B = buildBasis();
const T = buildT(B);

const EPS = 1e-3;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(c: number): number {
  const x = clamp01(c);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/** K/S from reflectance (single-constant Kubelka-Munk). */
const clampR = (r: number) => (r < EPS ? EPS : r > 1 - EPS ? 1 - EPS : r);

/**
 * Two-constant Kubelka-Munk mixing. Each colour gets a per-band absorption
 * `K = S·(1-R)²/2R` and a single scattering scalar `S` keyed to its whiteness
 * (`(min-band reflectance)²` — high for white, ~0 for saturated colours). The
 * mix blends K and S by weight, then `R = 1 + K/S − √(K/S² + 2K/S)`.
 *
 * Why: single-constant KM (S≡1) can't lighten when you add white — white's K/S
 * is ~0 but the other pigment's absorbing bands still win, so tints stay dark
 * and over-saturated. Giving white a high S (and saturated paints ~0 S) lets
 * white's scattering lift the mix's reflectance → real tints. S cancels when the
 * two colours are equal, so this leaves the (validated) saturated mixes — and
 * the exact round-trip — untouched.
 */
function spectrum(lin: number[]): number[] {
  const s: number[] = [];
  for (let k = 0; k < SPECTRAL_BINS; k++) s.push(B[k][0] * lin[0] + B[k][1] * lin[1] + B[k][2] * lin[2]);
  return s;
}
// Floor so all saturated colours share the SAME tiny scattering — then S cancels
// in the mix and they fall back to (validated) single-constant behaviour. Only
// near-white colours rise above the floor and actually scatter (→ tint).
const SCATTER_MIN = 1e-3;
function scattering(spec: number[]): number {
  let min = 1;
  for (let k = 0; k < SPECTRAL_BINS; k++) min = Math.min(min, clampR(spec[k]));
  return Math.max(SCATTER_MIN, min * min); // whiteness² → only near-white scatters
}

/**
 * Subtractive mix of two sRGB colours. `t` is the weight of `b` (so t=0 → a,
 * t=1 → b), matching GLSL `mix(a, b, t)` but pigment-correct.
 */
export function pigmentMix(a: Rgb, b: Rgb, t: number): Rgb {
  const wa = 1 - t;
  const sa = spectrum([srgbToLinear(a[0]), srgbToLinear(a[1]), srgbToLinear(a[2])]);
  const sb = spectrum([srgbToLinear(b[0]), srgbToLinear(b[1]), srgbToLinear(b[2])]);
  const Sa = scattering(sa);
  const Sb = scattering(sb);
  const out: number[] = [0, 0, 0];
  const mixed: number[] = [];
  for (let k = 0; k < SPECTRAL_BINS; k++) {
    const ra = clampR(sa[k]);
    const rb = clampR(sb[k]);
    const Ka = (Sa * (1 - ra) * (1 - ra)) / (2 * ra);
    const Kb = (Sb * (1 - rb) * (1 - rb)) / (2 * rb);
    const K = wa * Ka + t * Kb;
    const S = wa * Sa + t * Sb; // ≥ SCATTER_MIN, so no further floor needed
    const v = K / S;
    mixed.push(1 + v - Math.sqrt(v * v + 2 * v));
  }
  for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let k = 0; k < SPECTRAL_BINS; k++) s += T[c][k] * mixed[k];
    out[c] = s;
  }
  const o: Rgb = [linearToSrgb(out[0]), linearToSrgb(out[1]), linearToSrgb(out[2])];
  return chromaRestore(a, b, t, o);
}

/**
 * Chroma restoration: KM mixing of near-complementary pigments collapses
 * chroma toward grey with our 9-band basis (red + blue → 6%-saturation
 * mauve), where real pigments — and Rebelle/Mixbox — keep a coloured, if
 * muted, mixture. Restore part of the lost saturation toward the endpoints'
 * interpolated saturation, keeping value (the max channel) fixed. Only ever
 * boosts (never desaturates), and is a no-op for same-colour mixes, so
 * pigmentMix(x, x, t) === x still holds. Mirrored bit-for-bit in
 * `PIGMENT_GLSL` below.
 */
const CHROMA_RESTORE = 0.55;

function sat3(c: Rgb): number {
  const mx = Math.max(c[0], c[1], c[2]);
  const mn = Math.min(c[0], c[1], c[2]);
  return mx > 1e-4 ? (mx - mn) / mx : 0;
}

function chromaRestore(a: Rgb, b: Rgb, t: number, o: Rgb): Rgb {
  const target = (1 - t) * sat3(a) + t * sat3(b);
  const so = sat3(o);
  if (so <= 5e-4 || target <= so) return o;
  const f = (so + (target - so) * CHROMA_RESTORE) / so;
  const mx = Math.max(o[0], o[1], o[2]);
  return [
    Math.min(1, Math.max(0, mx - (mx - o[0]) * f)),
    Math.min(1, Math.max(0, mx - (mx - o[1]) * f)),
    Math.min(1, Math.max(0, mx - (mx - o[2]) * f)),
  ];
}

/** Emit a GLSL float[] literal (e.g. `float[7](1.0, ...)`). */
function glslArr(name: string, flat: number[]): string {
  const body = flat.map((v) => v.toPrecision(8)).join(', ');
  return `const float ${name}[${flat.length}] = float[${flat.length}](${body});`;
}

/**
 * GLSL port of `pigmentMix` sharing the exact basis constants. Inject into a
 * fragment shader, then call `pigmentMix(vec3 a, vec3 b, float t)`.
 */
const CHROMA_RESTORE_GLSL = CHROMA_RESTORE.toFixed(2);

export const PIGMENT_GLSL = `
${glslArr('PIG_B', B.flat())}  // 9×3 basis, band-major (band*3 + primary)
${glslArr('PIG_T', T.flat())}  // 3×9 inverse, row-major (primary*9 + band)
vec3 pig_s2l(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 pig_l2s(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float pig_sat(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  return mx > 0.0001 ? (mx - mn) / mx : 0.0;
}
vec3 pigmentMix(vec3 a, vec3 b, float t) {
  vec3 al = pig_s2l(a), bl = pig_s2l(b);
  // Per-band reflectance spectra, plus a whiteness-keyed scattering scalar each.
  float sa[${SPECTRAL_BINS}];
  float sb[${SPECTRAL_BINS}];
  float minA = 1.0, minB = 1.0;
  for (int k = 0; k < ${SPECTRAL_BINS}; k++) {
    vec3 bk = vec3(PIG_B[k*3], PIG_B[k*3+1], PIG_B[k*3+2]);
    sa[k] = clamp(dot(bk, al), ${EPS}, ${1 - EPS});
    sb[k] = clamp(dot(bk, bl), ${EPS}, ${1 - EPS});
    minA = min(minA, sa[k]);
    minB = min(minB, sb[k]);
  }
  // Floor so saturated colours share one tiny S (→ cancels to single-constant);
  // only near-white rises above it and scatters → real tints.
  float Sa = max(${SCATTER_MIN}, minA * minA);
  float Sb = max(${SCATTER_MIN}, minB * minB);
  float mixed[${SPECTRAL_BINS}];
  for (int k = 0; k < ${SPECTRAL_BINS}; k++) {
    float Ka = Sa * (1.0 - sa[k]) * (1.0 - sa[k]) / (2.0 * sa[k]);
    float Kb = Sb * (1.0 - sb[k]) * (1.0 - sb[k]) / (2.0 * sb[k]);
    float K = (1.0 - t) * Ka + t * Kb;
    float S = (1.0 - t) * Sa + t * Sb;
    float v = K / S;
    mixed[k] = 1.0 + v - sqrt(v * v + 2.0 * v);
  }
  vec3 o = vec3(0.0);
  for (int k = 0; k < ${SPECTRAL_BINS}; k++)
    o += vec3(PIG_T[k], PIG_T[${SPECTRAL_BINS} + k], PIG_T[${2 * SPECTRAL_BINS} + k]) * mixed[k];
  o = pig_l2s(o);
  // Chroma restoration — mirrors the CPU twin (see chromaRestore): restore
  // part of the saturation KM collapses on near-complementary mixes; no-op
  // for same-colour mixes, never desaturates.
  float satA = pig_sat(a);
  float satB = pig_sat(b);
  float satO = pig_sat(o);
  float target = (1.0 - t) * satA + t * satB;
  if (satO > 0.0005 && target > satO) {
    float f = (satO + (target - satO) * ${CHROMA_RESTORE_GLSL}) / satO;
    float mx = max(o.r, max(o.g, o.b));
    o = clamp(mx - (mx - o) * f, 0.0, 1.0);
  }
  return o;
}
`;
