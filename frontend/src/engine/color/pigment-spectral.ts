/**
 * Pigment model 2 (v0.257.0) — spectral Kubelka-Munk mixing after spectral.js
 * (Ronald van Wijnen, MIT; see THIRD_PARTY_NOTICES.md). Model 1, the 9-band
 * three-Gaussian basis in `pigment.ts`, stays bit-for-bit for drawings made
 * before; this module is what new drawings mix with.
 *
 * 1. Linear sRGB → a 16-band reflectance curve, built from seven measured-
 *    looking base paints (white, cyan, magenta, yellow, red, green, blue): the
 *    colour's white part, then its two-channel (secondary) part, then its one-
 *    channel (primary) part. Seven curves instead of model 1's three is what
 *    gives darks and tints their real weight: black + yellow is an olive, navy
 *    + white a mid blue, red + yellow an orange.
 * 2. Per band, reflectance → K/S = (1 − R)² / 2R, averaged by CONCENTRATION,
 *    then back: R = 1 + K/S − √((K/S)² + 2·K/S). The concentration is the mix
 *    weight × the colour's luminance Y, spectral.js's tinting balance: a dark
 *    paint's huge K/S would otherwise swamp everything it touches. (spectral.js
 *    squares the weight too; we keep it linear, so the engines' mix rates still
 *    mean "this fraction of the paint", and the gradients come out more even.)
 * 3. Spectrum → XYZ (CIE 1931 × D65) → linear sRGB.
 * 4. Exact endpoints: the 16-band curve does not reproduce every colour
 *    exactly, so each colour's own round-trip error is added back in proportion
 *    to its concentration. An unmixed colour (t = 0, t = 1, or a + a) comes back
 *    as itself.
 *
 * CPU and GLSL share the constants and the order of operations; pigment.test.ts
 * pins them against each other.
 */

import type { Rgb } from './color';
import { BASE_SPECTRA, CMF, SPECTRAL_BANDS, XYZ_TO_RGB } from './pigment-spectral-data';

const N = SPECTRAL_BANDS;
/** Reflectance floor. Black's K/S is ~1/2R and its concentration ~R, so the
 *  product stays finite at any floor; 1e-4 is safe in float32. The ceiling is
 *  1: white's base curve runs to 1.001, and K/S → R only inverts up to 1. */
const R_MIN = 1e-4;
const Y_MIN = 1e-6;

const s2l = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const l2s = (c: number) => {
  const x = c < 0 ? 0 : c > 1 ? 1 : c;
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
};

/** Linear sRGB → reflectance per band. */
export function reflectance(l: readonly number[]): number[] {
  const w = Math.min(l[0], l[1], l[2]);
  const r0 = l[0] - w, g0 = l[1] - w, b0 = l[2] - w;
  const c = Math.min(g0, b0), m = Math.min(r0, b0), y = Math.min(r0, g0);
  const r = Math.max(0, Math.min(r0 - b0, r0 - g0));
  const g = Math.max(0, Math.min(g0 - b0, g0 - r0));
  const b = Math.max(0, Math.min(b0 - g0, b0 - r0));
  const R: number[] = new Array(N);
  for (let i = 0; i < N; i++) {
    const v = w * BASE_SPECTRA.W[i] + c * BASE_SPECTRA.C[i] + m * BASE_SPECTRA.M[i] + y * BASE_SPECTRA.Y[i]
      + r * BASE_SPECTRA.R[i] + g * BASE_SPECTRA.G[i] + b * BASE_SPECTRA.B[i];
    R[i] = v < R_MIN ? R_MIN : v > 1 ? 1 : v;
  }
  return R;
}

function toLinear(R: readonly number[]): [number, number, number] {
  let X = 0, Y = 0, Z = 0;
  for (let i = 0; i < N; i++) {
    X += CMF[0][i] * R[i];
    Y += CMF[1][i] * R[i];
    Z += CMF[2][i] * R[i];
  }
  const M = XYZ_TO_RGB;
  return [M[0][0] * X + M[0][1] * Y + M[0][2] * Z, M[1][0] * X + M[1][1] * Y + M[1][2] * Z, M[2][0] * X + M[2][1] * Y + M[2][2] * Z];
}

function luminance(R: readonly number[]): number {
  let Y = 0;
  for (let i = 0; i < N; i++) Y += CMF[1][i] * R[i];
  return Y < Y_MIN ? Y_MIN : Y;
}

/** Subtractive mix of two sRGB colours, model 2. `t` is b's share (GLSL `mix`). */
/**
 * `white` (model 3, v0.271.3): extra hiding power for whitish paint — each
 * paint's weight is × (1 + white · w²), w = min of its linear channels. 0 is
 * model 2 exactly.
 */
export function spectralMix(a: Rgb, b: Rgb, t: number, white = 0): Rgb {
  const tt = t < 0 ? 0 : t > 1 ? 1 : t;
  const la = [s2l(a[0]), s2l(a[1]), s2l(a[2])];
  const lb = [s2l(b[0]), s2l(b[1]), s2l(b[2])];
  const Ra = reflectance(la), Rb = reflectance(lb);
  const wa = Math.min(la[0], la[1], la[2]), wb = Math.min(lb[0], lb[1], lb[2]);
  const ca = (1 - tt) * luminance(Ra) * (1 + white * wa * wa), cb = tt * luminance(Rb) * (1 + white * wb * wb);
  const ct = ca + cb;
  const Rm: number[] = new Array(N);
  for (let i = 0; i < N; i++) {
    const ka = ((1 - Ra[i]) * (1 - Ra[i])) / (2 * Ra[i]);
    const kb = ((1 - Rb[i]) * (1 - Rb[i])) / (2 * Rb[i]);
    const k = (ka * ca + kb * cb) / ct;
    Rm[i] = 1 + k - Math.sqrt(k * k + 2 * k);
  }
  const o = toLinear(Rm), ea = toLinear(Ra), eb = toLinear(Rb);
  const out: Rgb = [0, 0, 0];
  for (let c = 0; c < 3; c++) out[c] = l2s(o[c] + (ca * (la[c] - ea[c]) + cb * (lb[c] - eb[c])) / ct);
  return out;
}

const g = (v: number) => {
  const s = v.toPrecision(9);
  return /[.e]/.test(s) ? s : s + '.0';
};
const arr = (name: string, v: readonly number[]) => `const float ${name}[${v.length}] = float[${v.length}](${v.map(g).join(', ')});`;

/** GLSL twin of `spectralMix`; needs no other snippet. */
export const SPECTRAL_GLSL = `
${(['W', 'C', 'M', 'Y', 'R', 'G', 'B'] as const).map((k) => arr(`SPB_${k}`, BASE_SPECTRA[k])).join('\n')}
${arr('SPC_X', CMF[0])}
${arr('SPC_Y', CMF[1])}
${arr('SPC_Z', CMF[2])}
const mat3 SPX_XYZ2RGB = mat3(${[0, 1, 2].map((c) => [0, 1, 2].map((r) => g(XYZ_TO_RGB[r][c])).join(', ')).join(', ')});
vec3 spx_s2l(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 spx_l2s(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// Base-paint weights of a linear colour: white, cyan, magenta, yellow, red, green, blue.
void spx_weights(vec3 l, out float w, out vec3 cmy, out vec3 rgb) {
  w = min(l.r, min(l.g, l.b));
  vec3 d = l - w;
  cmy = vec3(min(d.g, d.b), min(d.r, d.b), min(d.r, d.g));
  rgb = vec3(max(0.0, min(d.r - d.b, d.r - d.g)), max(0.0, min(d.g - d.b, d.g - d.r)), max(0.0, min(d.b - d.g, d.b - d.r)));
}
float spx_R(int i, float w, vec3 cmy, vec3 rgb) {
  float v = w * SPB_W[i] + cmy.x * SPB_C[i] + cmy.y * SPB_M[i] + cmy.z * SPB_Y[i]
    + rgb.x * SPB_R[i] + rgb.y * SPB_G[i] + rgb.z * SPB_B[i];
  return clamp(v, ${g(R_MIN)}, 1.0);
}
vec3 spectralMix(vec3 a, vec3 b, float t, float white) {
  t = clamp(t, 0.0, 1.0);
  vec3 la = spx_s2l(a), lb = spx_s2l(b);
  float wa, wb; vec3 cmyA, rgbA, cmyB, rgbB;
  spx_weights(la, wa, cmyA, rgbA);
  spx_weights(lb, wb, cmyB, rgbB);
  float Ra[${N}];
  float Rb[${N}];
  vec3 xa = vec3(0.0), xb = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    Ra[i] = spx_R(i, wa, cmyA, rgbA);
    Rb[i] = spx_R(i, wb, cmyB, rgbB);
    vec3 cmf = vec3(SPC_X[i], SPC_Y[i], SPC_Z[i]);
    xa += cmf * Ra[i];
    xb += cmf * Rb[i];
  }
  float ca = (1.0 - t) * max(xa.y, ${g(Y_MIN)}) * (1.0 + white * wa * wa);
  float cb = t * max(xb.y, ${g(Y_MIN)}) * (1.0 + white * wb * wb);
  float ct = ca + cb;
  vec3 xm = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    float ka = (1.0 - Ra[i]) * (1.0 - Ra[i]) / (2.0 * Ra[i]);
    float kb = (1.0 - Rb[i]) * (1.0 - Rb[i]) / (2.0 * Rb[i]);
    float k = (ka * ca + kb * cb) / ct;
    xm += vec3(SPC_X[i], SPC_Y[i], SPC_Z[i]) * (1.0 + k - sqrt(k * k + 2.0 * k));
  }
  vec3 o = SPX_XYZ2RGB * xm;
  vec3 err = (ca * (la - SPX_XYZ2RGB * xa) + cb * (lb - SPX_XYZ2RGB * xb)) / ct;
  return spx_l2s(o + err);
}
`;
