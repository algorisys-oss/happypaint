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
 *   1. linear sRGB → a 9-band reflectance spectrum via a fixed, smooth,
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
import { SPECTRAL_GLSL, spectralMix } from './pigment-spectral';
import { pigmentWhiteStrength } from './pigment-model';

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

/** B[band][primary] — 9×3 reflectance basis, rows normalized so white (1,1,1)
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

/** T = (BᵀB)⁻¹Bᵀ — 3×SPECTRAL_BINS left pseudo-inverse (spectrum → linear RGB). */
function buildT(B: number[][]): number[][] {
  // BtB (3×3)
  const BtB: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < SPECTRAL_BINS; k++) BtB[r][c] += B[k][r] * B[k][c];
  const inv = inv3(BtB);
  // T = inv · Bᵀ  →  3×SPECTRAL_BINS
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
 * Chroma + hue restoration: KM mixing of near-complementary pigments
 * collapses chroma toward grey with our 9-band basis (red + blue →
 * 6%-saturation mauve), where real pigments — and Rebelle/Mixbox — keep a
 * coloured, if muted, mixture. Restore part of the lost saturation toward
 * the endpoints' interpolated saturation, keeping value (the max channel)
 * fixed.
 *
 * The HUE side (v0.133.2, user report — olive ring where red bled into
 * blue): in K/S space a band DIES fast (linear absorption add) but REVIVES
 * slowly (exponential dilution), so mixes between two pigments can pass
 * through a hue neither could ever make — red into blue detoured through
 * emerald green, because blue's band died while red's was still reviving
 * and only the shared green band was left. Physically a subtractive mix's
 * hue must stay on the SHORTER ARC between the endpoint hues, so when KM's
 * output hue falls off that arc we project it back to the endpoints'
 * (weight × saturation)-weighted mean hue. Legit off-axis results survive:
 * yellow + blue sit exactly 180° apart (no shorter side), which we treat as
 * on-arc and keep KM's green. Fires only when the endpoints are more
 * saturated than the mix (the murk regime, same trigger as the chroma
 * boost); a no-op for same-colour mixes, so pigmentMix(x, x, t) === x still
 * holds. Mirrored bit-for-bit in `PIGMENT_GLSL` below.
 */
const CHROMA_RESTORE = 0.55;
/** Saturation at which KM's own hue is fully trusted (below it, fade to the
 *  endpoints' arc hue). Roughly "has visible colour". */
const HUE_TRUST_SAT = 0.22;
/** Half-width of the soft band around the arc boundary, in sine-of-angle. */
const ARC_SOFT = 0.12;

/** Hermite smoothstep, matching GLSL's. */
function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function sat3(c: Rgb): number {
  const mx = Math.max(c[0], c[1], c[2]);
  const mn = Math.min(c[0], c[1], c[2]);
  return mx > 1e-4 ? (mx - mn) / mx : 0;
}

/** Hue as a unit vector on the RGB hexagon plane ([0,0] when achromatic). */
function hueVec(c: Rgb): [number, number] {
  const x = c[0] - 0.5 * (c[1] + c[2]);
  const y = 0.8660254 * (c[1] - c[2]);
  const m = Math.hypot(x, y);
  return m > 1e-5 ? [x / m, y / m] : [0, 0];
}

/** hue angle (rad, from a unit vector) + sat + value → RGB. */
function hsvVecToRgb(hx: number, hy: number, s: number, v: number): Rgb {
  let h = (Math.atan2(hy, hx) * 3) / Math.PI; // sextant units, [-3, 3]
  if (h < 0) h += 6;
  const f = (n: number) => {
    const k = (n + h) % 6;
    return v - v * s * Math.max(0, Math.min(Math.min(k, 4 - k), 1));
  };
  return [f(5), f(3), f(1)];
}

function chromaRestore(a: Rgb, b: Rgb, t: number, o: Rgb): Rgb {
  const target = (1 - t) * sat3(a) + t * sat3(b);
  const so = sat3(o);
  if (target <= so) return o; // KM confident (incl. same-colour) → trust it
  const ua = hueVec(a);
  const ub = hueVec(b);
  const uo = hueVec(o);
  // Weighted mean endpoint hue (weight = mix weight × endpoint saturation).
  const mx0 = (1 - t) * sat3(a) * ua[0] + t * sat3(b) * ub[0];
  const my0 = (1 - t) * sat3(a) * ua[1] + t * sat3(b) * ub[1];
  const mm = Math.hypot(mx0, my0);
  // How far inside the shorter arc a→b does o's hue sit? Positive = inside,
  // negative = outside, and the magnitude is the sine of the angle to the
  // nearer arc end — so it crosses zero smoothly instead of flipping a flag.
  // (A 180° tie has no shorter side; `cab ≈ 0` is handled as always-inside.)
  const cab = ua[0] * ub[1] - ua[1] * ub[0];
  const sideA = (ua[0] * uo[1] - ua[1] * uo[0]) * Math.sign(cab);
  const sideB = (uo[0] * ub[1] - uo[1] * ub[0]) * Math.sign(cab);
  const arcSide = Math.min(sideA, sideB);
  const satNew = Math.min(1, so + (target - so) * CHROMA_RESTORE);
  const vo = Math.max(o[0], Math.max(o[1], o[2]));
  if (mm < 1e-4) return o; // no defined endpoint hue (grey × grey / exact tie)

  // How far to trust KM's OWN hue, 0..1 (v0.165.1). This used to be two hard
  // predicates — `so > 5e-4` and a boolean `onArc` — and the colour was rebuilt
  // one way on each side of them. Both were cliffs: crossing either mid-ramp
  // changed the output hue in a single step, which an artist sees as a band
  // edge in a gradient or a smudge. They are now one continuous weight.
  //
  // Two things erode that trust, and both fade in smoothly:
  //   · low chroma — the hue of a near-grey is numerical noise, and `hueVec`
  //     normalises whatever tiny vector it finds;
  //   · sitting off the shorter arc between the endpoints — a subtractive mix
  //     cannot land on a hue neither parent could make, so an excursion is the
  //     model straying (the red-into-blue-via-emerald report, v0.133.2).
  // Where trust is low we lean on the endpoints' (weight × saturation)-weighted
  // mean hue instead, which is always well defined here (mm ≥ 1e-4).
  const chromaTrust = smoothstep(0, HUE_TRUST_SAT, so);
  // One-sided on purpose: anything at or inside the arc is fully trusted, and
  // trust fades only as the hue travels OUTSIDE it. A band centred on zero
  // would half-distrust the boundary itself — and the endpoints of a mix sit
  // exactly there, which cost them their bit-for-bit round-trip.
  const arcTrust = Math.abs(cab) < 1e-4 ? 1 : smoothstep(-ARC_SOFT, 0, arcSide);
  const trust = chromaTrust * arcTrust;

  const mux = mx0 / mm;
  const muy = my0 / mm;
  let hx = uo[0] * trust + mux * (1 - trust);
  let hy = uo[1] * trust + muy * (1 - trust);
  const hm = Math.hypot(hx, hy);
  if (hm < 1e-5) {
    // KM's hue is diametrically opposed to the arc hue and they cancelled —
    // the arc is the one with physical meaning, so take it.
    hx = mux;
    hy = muy;
  } else {
    hx /= hm;
    hy /= hm;
  }
  // Two ways to land on `satNew`, blended by the same trust weight:
  //
  //   · scaling each channel away from the max. This is EXACT — at satNew == so
  //     the factor is 1 and the colour comes back bit-for-bit, which is what
  //     keeps `pigmentMix(x, x, t) === x` and the endpoints exact. It also
  //     preserves KM's hue precisely, including the part of it that the
  //     hexagonal rebuild below would round off.
  //   · rebuilding from the blended hue, for when KM's hue is the thing we do
  //     not trust.
  //
  // The scale factor is unbounded as so → 0, but that is precisely where trust
  // → 0 (smoothstep is O(so²) there while the factor grows as 1/so), so the
  // unstable term is weighted out faster than it blows up.
  const f = so > 1e-6 ? satNew / so : 1;
  const scaled: Rgb = [
    Math.min(1, Math.max(0, vo - (vo - o[0]) * f)),
    Math.min(1, Math.max(0, vo - (vo - o[1]) * f)),
    Math.min(1, Math.max(0, vo - (vo - o[2]) * f)),
  ];
  if (trust >= 1) return scaled;
  const rebuilt = hsvVecToRgb(hx, hy, satNew, vo);
  return [
    scaled[0] * trust + rebuilt[0] * (1 - trust),
    scaled[1] * trust + rebuilt[1] * (1 - trust),
    scaled[2] * trust + rebuilt[2] * (1 - trust),
  ];
}

/** Emit a GLSL float[] literal (e.g. `float[9](1.0, ...)`). */
function glslArr(name: string, flat: number[]): string {
  const body = flat.map((v) => v.toPrecision(8)).join(', ');
  return `const float ${name}[${flat.length}] = float[${flat.length}](${body});`;
}

/**
 * GLSL port of `pigmentMix` sharing the exact basis constants. Inject into a
 * fragment shader, then call `pigmentMix(vec3 a, vec3 b, float t)`.
 */
const CHROMA_RESTORE_GLSL = CHROMA_RESTORE.toFixed(2);
const HUE_TRUST_GLSL = HUE_TRUST_SAT.toFixed(4);
const ARC_SOFT_GLSL = (-ARC_SOFT).toFixed(4);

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
vec2 pig_hueVec(vec3 c) {
  vec2 v = vec2(c.r - 0.5 * (c.g + c.b), 0.8660254 * (c.g - c.b));
  float m = length(v);
  return m > 0.00001 ? v / m : vec2(0.0);
}
vec3 pig_hsvVecToRgb(vec2 u, float s, float v) {
  float h = atan(u.y, u.x) * 3.0 / 3.14159265; // sextants, [-3, 3]
  if (h < 0.0) h += 6.0;
  vec3 k = mod(vec3(5.0, 3.0, 1.0) + h, 6.0);
  return v - v * s * clamp(min(k, 4.0 - k), 0.0, 1.0);
}
vec3 pigmentMix1(vec3 a, vec3 b, float t) {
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
  // Chroma + hue restoration — mirrors the CPU twin (see chromaRestore):
  // restore part of the saturation KM collapses on near-complementary
  // mixes, and pull off-arc hues (K/S band-death/revival asymmetry can
  // detour red×blue through green) back toward the endpoints' shorter hue
  // arc. A 180° tie (yellow×blue) keeps KM's hue; no-op for same-colour.
  // Both corrections fade in CONTINUOUSLY (v0.165.1) — as hard predicates
  // they put a step in the middle of a gradient. Keep in lockstep with the
  // CPU path; pigment.test.ts pins the behaviour they share.
  float satA = pig_sat(a);
  float satB = pig_sat(b);
  float satO = pig_sat(o);
  float target = (1.0 - t) * satA + t * satB;
  if (target > satO) {
    vec2 ua = pig_hueVec(a);
    vec2 ub = pig_hueVec(b);
    vec2 uo = pig_hueVec(o);
    vec2 m = (1.0 - t) * satA * ua + t * satB * ub;
    float mm = length(m);
    float cab = ua.x * ub.y - ua.y * ub.x;
    float satNew = min(1.0, satO + (target - satO) * ${CHROMA_RESTORE_GLSL});
    float vo = max(o.r, max(o.g, o.b));
    if (mm >= 0.0001) {
      // Signed distance inside the shorter arc, and how much chroma the mix
      // actually has — the two reasons to doubt KM's own hue.
      float sgn = sign(cab);
      float arcSide = min((ua.x * uo.y - ua.y * uo.x) * sgn, (uo.x * ub.y - uo.y * ub.x) * sgn);
      float arcTrust = abs(cab) < 0.0001 ? 1.0 : smoothstep(${ARC_SOFT_GLSL}, 0.0, arcSide);
      float trust = smoothstep(0.0, ${HUE_TRUST_GLSL}, satO) * arcTrust;

      vec2 mu = m / mm;
      vec2 h = uo * trust + mu * (1.0 - trust);
      float hm = length(h);
      h = hm < 0.00001 ? mu : h / hm;

      // Exact, hue-preserving scaling blended with the arc-hue rebuild. The
      // scale factor is unbounded as satO → 0, but trust → 0 faster there.
      float f = satO > 0.000001 ? satNew / satO : 1.0;
      vec3 scaled = clamp(vo - (vo - o) * f, 0.0, 1.0);
      o = mix(pig_hsvVecToRgb(h, satNew, vo), scaled, trust);
    }
  }
  return o;
}
${SPECTRAL_GLSL}
// Which pigment model this draw mixes with (v0.257.0): 2 = spectral (model 2),
// anything else = model 1. An unset uniform reads 0, so a shader nobody told
// about the drawing's model mixes the way every drawing did before.
uniform float u_pigModel;
vec3 pigmentMix(vec3 a, vec3 b, float t) {
  return u_pigModel > 2.5 ? spectralMix(a, b, t, 4.0) : u_pigModel > 1.5 ? spectralMix(a, b, t, 0.0) : pigmentMix1(a, b, t);
}
`;

const pigModelLoc = new WeakMap<WebGLProgram, WebGLUniformLocation | null>();
/**
 * Tell a program that includes PIGMENT_GLSL which model to mix with. Call it
 * after `useProgram`; a program without the uniform (optimised out) is a no-op.
 */
export function usePigmentModel(gl: WebGL2RenderingContext, program: WebGLProgram, model: number): void {
  let loc = pigModelLoc.get(program);
  if (loc === undefined) {
    loc = gl.getUniformLocation(program, 'u_pigModel');
    pigModelLoc.set(program, loc);
  }
  if (loc) gl.uniform1f(loc, model === 2 || model === 3 ? model : 1);
}

/** CPU mix with the drawing's model (1 = the original basis, 2 = spectral). */
export function pigmentMixModel(a: Rgb, b: Rgb, t: number, model: number | undefined): Rgb {
  return model === 2 || model === 3 ? spectralMix(a, b, t, pigmentWhiteStrength(model)) : pigmentMix(a, b, t);
}
