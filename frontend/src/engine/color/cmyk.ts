/**
 * cmyk — RGB → CMYK ink separation and a coated-press "proof" simulation.
 *
 * happypaint composites in RGB (that stays true — see decision #3); CMYK enters
 * only at the *edges*: the CMYK TIFF export separates the flattened RGB image
 * into ink coverages, and the soft-proof view previews how those inks will
 * look printed. Both edges share the constants in this file, and the GLSL
 * snippet is generated from the same numbers so the on-screen proof and the
 * exported separation can never drift apart.
 *
 * Separation (rgbToCmyk): the classical naive complement (C=1-R, …) plus
 *  - **GCR** (grey-component replacement): the grey shared by all three inks is
 *    re-expressed as black ink. Black ramps in above a small start threshold
 *    and carries most of the grey (a *medium* GCR: a small CMY residue stays
 *    under neutrals, which keeps gradients smooth across the black-start
 *    boundary), so neutral shadows print as stable K instead of a drifty CMY
 *    mix.
 *  - **Total ink limit** (TAC 300%): coated web presses smear past ~300% total
 *    coverage; CMY are scaled down (K is kept — it carries the detail).
 *
 * Proof (cmykToProofRgb): prints the separation with *realistic* inks instead
 * of ideal ones — measured-ish solid colours for process C/M/Y/K on a warm
 * coated stock, midtone dot gain, and Beer–Lambert-style multiplicative mixing
 * in linear light. Real cyan reflects some blue-green it should absorb, so
 * saturated RGB blues/greens/oranges visibly dull — exactly the shift artists
 * need to see before sending files to print. This is an approximation of a
 * generic coated condition (SWOP/FOGRA-ish), not a colorimetric ICC transform;
 * docs/roadmap-big-features.md tracks profile-driven proofing as a follow-up.
 */

export type Cmyk = [number, number, number, number];

/** GCR: grey below this needs no black ink (highlight dots stay smooth). */
const GCR_START = 0.1;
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

/** Solid-ink *linear* reflectances, precomputed once. */
const LIN = {
  c: INK_C.map(srgb2lin),
  m: INK_M.map(srgb2lin),
  y: INK_Y.map(srgb2lin),
  k: INK_K.map(srgb2lin),
  paper: PAPER.map(srgb2lin),
};

/** Effective coverage after midtone dot gain (parabolic TVI, peak at 50%). */
const dotGain = (a: number): number => a + 4 * DOT_GAIN * a * (1 - a);

/**
 * Separate a gamma-sRGB colour (0..1 channels) into CMYK ink coverages (0..1,
 * 0 = no ink). GCR + 300% total ink limit as described above.
 */
export function rgbToCmyk(r: number, g: number, b: number): Cmyk {
  const c0 = 1 - clamp01(r);
  const m0 = 1 - clamp01(g);
  const y0 = 1 - clamp01(b);
  const grey = Math.min(c0, m0, y0);
  const k = grey <= GCR_START ? 0 : (grey - GCR_START) / (1 - GCR_START);
  if (k >= 0.999) return [0, 0, 0, 1]; // pure black: K only
  // Under-colour removal: take the black-carried grey back out of CMY.
  let c = clamp01((c0 - k) / (1 - k));
  let m = clamp01((m0 - k) / (1 - k));
  let y = clamp01((y0 - k) / (1 - k));
  const total = c + m + y + k;
  if (total > TOTAL_INK_LIMIT) {
    const scale = (TOTAL_INK_LIMIT - k) / (c + m + y);
    c *= scale;
    m *= scale;
    y *= scale;
  }
  return [c, m, y, k];
}

/**
 * Simulate printing a separation on the modelled coated press: dot gain, then
 * multiply the paper by each ink's transmittance in linear light. Returns
 * gamma sRGB 0..1 — what the soft-proof view shows.
 */
export function cmykToProofRgb(cmyk: Cmyk): [number, number, number] {
  const cov = cmyk.map(dotGain);
  const out: number[] = [];
  for (let ch = 0; ch < 3; ch++) {
    let v = LIN.paper[ch];
    v *= 1 + cov[0] * (LIN.c[ch] - 1);
    v *= 1 + cov[1] * (LIN.m[ch] - 1);
    v *= 1 + cov[2] * (LIN.y[ch] - 1);
    v *= 1 + cov[3] * (LIN.k[ch] - 1);
    out.push(lin2srgb(clamp01(v)));
  }
  return out as [number, number, number];
}

/** Convenience: the full round trip a printed pixel takes (for the proof). */
export function proofRgb(r: number, g: number, b: number): [number, number, number] {
  return cmykToProofRgb(rgbToCmyk(r, g, b));
}

/**
 * Separate a flattened RGBA buffer (straight alpha, e.g. `getImageData` of the
 * export canvas already composited onto white) into packed CMYK bytes for the
 * TIFF export (0 = no ink, 255 = solid — TIFF "Separated" convention).
 */
export function rgbaToCmykBytes(rgba: Uint8ClampedArray): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [c, m, y, k] = rgbToCmyk(rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255);
    out[i * 4] = Math.round(c * 255);
    out[i * 4 + 1] = Math.round(m * 255);
    out[i * 4 + 2] = Math.round(y * 255);
    out[i * 4 + 3] = Math.round(k * 255);
  }
  return out;
}

const f = (v: number): string => v.toFixed(6);
const vec3 = (v: readonly number[]): string => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

/**
 * GLSL mirror of proofRgb() for the compositor's present pass, generated from
 * the same constants. Requires `SRGB_GLSL` (srgb2lin / lin2srgb). Takes and
 * returns straight (un-premultiplied) gamma sRGB.
 */
export const CMYK_PROOF_GLSL = `
vec3 proofCmyk(vec3 s) {
  vec3 comp = 1.0 - clamp(s, 0.0, 1.0);
  float grey = min(comp.r, min(comp.g, comp.b));
  float k = grey <= ${f(GCR_START)} ? 0.0 : (grey - ${f(GCR_START)}) / (1.0 - ${f(GCR_START)});
  vec3 cmy = k >= 0.999 ? vec3(0.0) : clamp((comp - k) / (1.0 - k), 0.0, 1.0);
  float total = cmy.r + cmy.g + cmy.b + k;
  if (total > ${f(TOTAL_INK_LIMIT)}) cmy *= (${f(TOTAL_INK_LIMIT)} - k) / (cmy.r + cmy.g + cmy.b);
  vec4 cov = vec4(cmy, k);
  cov += 4.0 * ${f(DOT_GAIN)} * cov * (1.0 - cov);
  vec3 v = ${vec3(LIN.paper)};
  v *= 1.0 + cov.x * (${vec3(LIN.c)} - 1.0);
  v *= 1.0 + cov.y * (${vec3(LIN.m)} - 1.0);
  v *= 1.0 + cov.z * (${vec3(LIN.y)} - 1.0);
  v *= 1.0 + cov.w * (${vec3(LIN.k)} - 1.0);
  return lin2srgb(clamp(v, 0.0, 1.0));
}
vec3 proofPresent(vec3 premultRgb, float a) {
  // Print has no transparency: composite over the paper stock (premultiplied
  // source-over in gamma space, same convention as the normal present).
  vec3 onPaper = premultRgb + ${vec3(PAPER)} * (1.0 - a);
  return proofCmyk(onPaper);
}`;

/** Paper colour for the proof backdrop (gamma sRGB 0..1). */
export const PROOF_PAPER: readonly number[] = PAPER;
