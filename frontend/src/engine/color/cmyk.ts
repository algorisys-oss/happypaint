/**
 * cmyk — the built-in coated-press model: RGB → CMYK ink separation and the
 * print simulation the soft-proof and the CMYK TIFF export both run through.
 *
 * happypaint composites in RGB (that stays true — see decision #3); CMYK enters
 * only at the *edges*: the CMYK TIFF export separates the flattened RGB image
 * into ink coverages, and the soft-proof view previews how those inks will
 * look printed. Both edges share this model, baked into the same LUT pair a
 * loaded ICC profile produces (`press-profile.ts`), so the on-screen proof and
 * the exported separation can never drift apart.
 *
 * **Print model** (`printLinear`): coverages are printed on a warm coated
 * stock with measured-ish solid ink colours, midtone dot gain, and
 * Beer–Lambert-style multiplicative mixing in linear light. Real cyan reflects
 * some blue-green it should absorb, so heavily saturated greens/blues cannot
 * be reached at all — that clipping is the shift artists need to see.
 *
 * **Separation** (`separateRgb`) is the *numerical inverse* of that print
 * model (v0.155.0): given a target colour it solves for the CMY coverages that
 * actually print it, under a skeleton-black K rule and a 300% total ink limit.
 *
 * The old separation was the classical naive complement (C = 1−R …), which
 * assumes *ideal* inks; printing that with a *real* ink model compounded two
 * inconsistent assumptions and dulled everything — including colours that are
 * comfortably inside the press gamut. An artist's report (a soft watercolour
 * with pastel skies) measured −63% chroma on a lavender at C=25, which any
 * coated press prints exactly. Inverting the model instead means in-gamut
 * colours round-trip to themselves and only genuinely unprintable ones move.
 *
 * This is still an approximation of a generic coated condition (SWOP/FOGRA-ish),
 * not a colorimetric ICC transform — load a press `.icc` for that.
 */

import { bakeProofLuts, type PressProfile, separateThroughLut } from './press-profile';

export type Cmyk = [number, number, number, number];

/**
 * Skeleton black: the grey component below this carries NO black ink. Was 0.1
 * (v0.137.0 and earlier), which put 19–28% K under every midtone — pastel skies
 * printed with a grey veil over them. Coated-press B2A tables keep black out of
 * light tones and let CMY carry the colour; 0.35 matches that behaviour.
 */
const GCR_START = 0.35;
/** Cap on generated black — full-K neutrals crush shadow detail. */
const K_MAX = 0.9;
/** Total area coverage limit, as a fraction (3.0 = 300%). */
const TOTAL_INK_LIMIT = 3.0;
/** Midtone tone-value increase (dot gain) on coated stock, ~13% at 50%. */
const DOT_GAIN = 0.13;

/** Solid (100%) process-ink colours and the paper, gamma sRGB 0..1. */
const INK_C = [0.0, 0.62, 0.878] as const; // ≈ #009EE0
const INK_M = [0.878, 0.0, 0.478] as const; // ≈ #E0007A
const INK_Y = [1.0, 0.91, 0.0] as const; // ≈ #FFE800
const INK_K = [0.173, 0.173, 0.18] as const; // single-ink black ≈ #2C2C2E
const PAPER = [0.968, 0.965, 0.945] as const; // warm bright coated ≈ #F7F6F1

const srgb2lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lin2srgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Solid-ink and paper *linear* reflectances, precomputed once. */
const INK_LIN = [INK_C, INK_M, INK_Y, INK_K].map((ink) => ink.map(srgb2lin));
const PAPER_LIN = PAPER.map(srgb2lin);

/** Effective coverage after midtone dot gain (parabolic TVI, peak at 50%). */
const dotGain = (a: number): number => a + 4 * DOT_GAIN * a * (1 - a);
/** d(dotGain)/da — the Newton solve needs the slope. */
const dotGainSlope = (a: number): number => 1 + 4 * DOT_GAIN * (1 - 2 * a);

/** One ink's linear transmittance on one channel at coverage `a`. */
const inkFactor = (ink: number, a: number): number => Math.max(1e-4, 1 + dotGain(a) * (ink - 1));

/** Print a separation on the modelled press → linear reflectance (0..1 × 3). */
function printLinear(cmyk: Cmyk): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    let v = PAPER_LIN[ch];
    for (let i = 0; i < 4; i++) v *= inkFactor(INK_LIN[i][ch], cmyk[i]);
    out[ch] = v;
  }
  return out;
}

/** Black ink for a colour: skeleton black off the grey component. */
function blackFor(r: number, g: number, b: number): number {
  const grey = Math.min(1 - clamp01(r), Math.min(1 - clamp01(g), 1 - clamp01(b)));
  return grey <= GCR_START ? 0 : (K_MAX * (grey - GCR_START)) / (1 - GCR_START);
}

/**
 * Separate a gamma-sRGB colour (0..1 channels) into CMYK ink coverages
 * (0..1, 0 = no ink) that *print* that colour on the modelled press.
 *
 * K comes from the skeleton-black rule; the CMY that must sit under it is then
 * solved by Newton iteration on the print model. The residual is the *ratio*
 * printed/target − 1 per channel: the model is a product of per-ink
 * transmittances, so a ratio is the well-scaled error (log space without the
 * logs) and stays sane down in the shadows. 3 unknowns × 3 channels solves in a
 * handful of steps. The target is media-relative — sRGB white maps to paper
 * white — so the proof's paper-white simulation is a separate display choice.
 *
 * Out-of-gamut targets simply drive coverages to their limits and clamp; the
 * residual difference is what the proof shows and the gamut warning flags.
 *
 * `seed` warm-starts from a previous solution (LUT baking walks neighbouring
 * colours, so the answer is usually one step away).
 */
export function separateRgb(r: number, g: number, b: number, seed?: Cmyk): Cmyk {
  const k = blackFor(r, g, b);
  // Media-relative target in linear light, floored so the ratio stays finite.
  const t0 = Math.max(1e-4, srgb2lin(clamp01(r)) * PAPER_LIN[0]);
  const t1 = Math.max(1e-4, srgb2lin(clamp01(g)) * PAPER_LIN[1]);
  const t2 = Math.max(1e-4, srgb2lin(clamp01(b)) * PAPER_LIN[2]);
  // Seed: the caller's last solution, else the naive complement minus the black
  // the K ink already carries.
  const inv = 1 - k || 1;
  let c = seed ? seed[0] : clamp01((1 - clamp01(r) - k) / inv);
  let m = seed ? seed[1] : clamp01((1 - clamp01(g) - k) / inv);
  let y = seed ? seed[2] : clamp01((1 - clamp01(b) - k) / inv);
  for (let iter = 0; iter < 24; iter++) {
    const gc = dotGain(c), gm = dotGain(m), gy = dotGain(y), gk = dotGain(k);
    const sc = dotGainSlope(c), sm = dotGainSlope(m), sy = dotGainSlope(y);
    let worst = 0;
    for (let ch = 0; ch < 3; ch++) {
      const ic = INK_LIN[0][ch] - 1, im = INK_LIN[1][ch] - 1, iy = INK_LIN[2][ch] - 1;
      const fc = Math.max(1e-4, 1 + gc * ic);
      const fm = Math.max(1e-4, 1 + gm * im);
      const fy = Math.max(1e-4, 1 + gy * iy);
      const fk = Math.max(1e-4, 1 + gk * (INK_LIN[3][ch] - 1));
      const ratio = (PAPER_LIN[ch] * fc * fm * fy * fk) / (ch === 0 ? t0 : ch === 1 ? t1 : t2);
      // ∂(ratio)/∂coverage = ratio · ∂ln(f)/∂coverage.
      J[ch * 3] = (ratio * ic * sc) / fc;
      J[ch * 3 + 1] = (ratio * im * sm) / fm;
      J[ch * 3 + 2] = (ratio * iy * sy) / fy;
      R[ch] = ratio - 1;
      worst = Math.max(worst, Math.abs(R[ch]));
    }
    if (worst < 1e-4) break;
    if (!solve3()) break; // singular (an ink fully absorbs this channel) — stop
    const nc = clamp01(c - S[0]), nm = clamp01(m - S[1]), ny = clamp01(y - S[2]);
    const moved = Math.max(Math.abs(nc - c), Math.abs(nm - m), Math.abs(ny - y));
    c = nc;
    m = nm;
    y = ny;
    if (moved < 1e-5) break; // clamped against the gamut boundary
  }
  const total = c + m + y + k;
  if (total > TOTAL_INK_LIMIT) {
    const scale = (TOTAL_INK_LIMIT - k) / (c + m + y);
    c *= scale;
    m *= scale;
    y *= scale;
  }
  return [c, m, y, k];
}

/** Newton scratch: 3×3 Jacobian (row-major), residual, solution. Reused across
 *  iterations and calls — the separation is a hot loop during a LUT bake. */
const J = new Float64Array(9);
const R = new Float64Array(3);
const S = new Float64Array(3);

/** Solve J·S = R by Cramer's rule; false when singular (S left untouched). */
function solve3(): boolean {
  const a = J[0], b = J[1], c = J[2], d = J[3], e = J[4], f = J[5], g = J[6], h = J[7], i = J[8];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-12) return false;
  const [r0, r1, r2] = R;
  S[0] = (r0 * (e * i - f * h) - b * (r1 * i - f * r2) + c * (r1 * h - e * r2)) / det;
  S[1] = (a * (r1 * i - f * r2) - r0 * (d * i - f * g) + c * (d * r2 - r1 * g)) / det;
  S[2] = (a * (e * r2 - r1 * h) - b * (d * r2 - r1 * g) + r0 * (d * h - e * g)) / det;
  return true;
}

/**
 * Simulate printing a separation on the modelled coated press. Returns gamma
 * sRGB 0..1 including the paper's own colour (absolute) — the soft-proof
 * normalises that away unless "simulate paper white" is on.
 */
export function cmykToProofRgb(cmyk: Cmyk): [number, number, number] {
  return printLinear(cmyk).map((v) => lin2srgb(clamp01(v))) as [number, number, number];
}

/** Convenience: the full round trip a printed pixel takes (for the proof). */
export function proofRgb(r: number, g: number, b: number): [number, number, number] {
  return cmykToProofRgb(separateRgb(r, g, b));
}

/**
 * The built-in press as a `PressProfile` — the same baked LUT pair a loaded
 * `.icc` produces, so the compositor and the TIFF export have exactly one code
 * path. Built lazily (the bake is ~35k Newton solves, tens of ms) and cached.
 */
let builtin: PressProfile | null = null;
export function builtinPressProfile(): PressProfile {
  if (!builtin) {
    // Warm start: the bake walks the grid with r varying fastest, so the
    // previous solution is a step away and Newton converges in 1–2 iterations.
    let prev: Cmyk | undefined;
    const baked = bakeProofLuts(
      (r, g, b) => (prev = separateRgb(r, g, b, prev)),
      (cmyk) => cmykToProofRgb(cmyk as Cmyk),
    );
    builtin = { name: 'Generic coated (built-in)', bytes: null, ...baked };
  }
  return builtin;
}

/**
 * Separate a flattened RGBA buffer (straight alpha, e.g. `getImageData` of the
 * export canvas already composited onto white) into packed CMYK bytes for the
 * TIFF export (0 = no ink, 255 = solid — TIFF "Separated" convention). Runs
 * through the baked LUT: per-pixel Newton solving a full-size image would be
 * far too slow, and the LUT is what the on-screen proof shows anyway.
 */
export function rgbaToCmykBytes(rgba: Uint8ClampedArray): Uint8Array {
  return separateThroughLut(builtinPressProfile(), rgba);
}
