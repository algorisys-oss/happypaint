import { hsvToRgb01, rgb01ToHsv, type Hsv, type Rgb } from '../color/color';

/**
 * Selective Colour+ — recolour by *sampled colour range* rather than by one of
 * the seven fixed primaries the classic Selective Colour tool offers.
 *
 * Sample a colour off the canvas, set how far the selection reaches and how
 * softly it fades, then shift that range's hue/saturation/value. Stack several
 * samples on one adjustment and each recolours its own range — a colour-grading
 * qualifier, not a paint-bucket. It generalises `replace-color` (one target, one
 * RGB-distance radius, a fixed "new hue+sat, keep value" rule) along all three
 * axes: many targets, a perceptually-weighted metric, and free H/S/V deltas.
 *
 * ## The metric
 * Distance runs in an HSV *cylinder*, weighted so it matches what a painter
 * means by "that colour":
 *   - **hue** dominates, but only as far as both colours actually have chroma —
 *     the hue of a grey is meaningless noise, so the term scales by
 *     `min(s, s_target)`. Without this, near-greys select each other at random.
 *   - **saturation** matters moderately (a wash and a full-strength red are
 *     different colours to an artist).
 *   - **value** matters least — a shadow and a highlight of one pigment should
 *     still be one selection.
 * The weighted distance is normalised to 0..1, so `reach`/`falloff` read the
 * same regardless of which axis the difference lies on.
 *
 * `SELECTIVE_COLOR_GLSL` is a line-by-line port of the functions below, so the
 * shader and this CPU reference stay one source of truth (the pattern
 * `color/pigment.ts` uses for `PIGMENT_GLSL`). The unit tests pin both.
 */

/** Fixed-size uniform arrays in the shader ⇒ a hard cap on stacked samples. */
export const MAX_COLOR_SAMPLES = 8;

/** One sampled colour range and the H/S/V shift applied to it. */
export interface ColorSample {
  /** The sampled colour: straight RGB 0..1. */
  target: [number, number, number];
  /** Selection radius in the normalised distance metric, 0..1. */
  reach: number;
  /** Width of the soft edge beyond `reach`, 0..1 (0 = a hard cut). */
  falloff: number;
  /** Hue shift in degrees, -180..180. */
  dh: number;
  /** Saturation delta, -1..1 — multiplicative like the Hue/Saturation panel. */
  ds: number;
  /** Value delta, -1..1 — multiplicative, as above. */
  dv: number;
  /** Absent ⇒ enabled. */
  enabled?: boolean;
}

// Axis weights (see the metric note above) and the normaliser that maps the
// worst case — opposite hues at full chroma, opposite saturation and value — to
// a distance of 1.
const W_HUE = 1.0;
const W_SAT = 0.7;
const W_VAL = 0.45;
const D_NORM = Math.hypot(W_HUE, W_SAT, W_VAL);

/** Shortest hue separation, normalised 0..1 (1 = opposite hues). */
function hueDistance01(h: number, ht: number): number {
  const d = Math.abs(h - ht) % 360;
  return Math.min(d, 360 - d) / 180;
}

/**
 * How strongly `px` belongs to the range sampled at `target`: 1 inside `reach`,
 * smoothly down to 0 across `falloff`, 0 beyond. A zero `falloff` is a hard cut.
 */
export function colorSampleWeight(px: Hsv, target: Hsv, reach: number, falloff: number): number {
  const chroma = Math.min(px.s, target.s); // hue is meaningless without chroma
  const dh = W_HUE * chroma * hueDistance01(px.h, target.h);
  const ds = W_SAT * (px.s - target.s);
  const dv = W_VAL * (px.v - target.v);
  const dist = Math.hypot(dh, ds, dv) / D_NORM;
  const edge = reach + falloff;
  if (dist <= reach) return 1;
  if (dist >= edge) return 0;
  const t = (dist - reach) / (edge - reach);
  return 1 - t * t * (3 - 2 * t); // 1 - smoothstep
}

/**
 * Apply every enabled sample (up to `MAX_COLOR_SAMPLES`) to one straight-RGB
 * pixel. Deltas are accumulated *weighted and then applied once*, so stacked
 * samples blend instead of compounding in list order; where selections overlap
 * the weights are normalised, so a colour claimed twice shifts once.
 */
export function selectiveColorRgb(rgb: Rgb, samples: ColorSample[]): Rgb {
  const px = rgb01ToHsv(rgb[0], rgb[1], rgb[2]);
  let wSum = 0;
  let dh = 0;
  let ds = 0;
  let dv = 0;
  const n = Math.min(samples.length, MAX_COLOR_SAMPLES);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    if (s.enabled === false) continue;
    const t = rgb01ToHsv(s.target[0], s.target[1], s.target[2]);
    const w = colorSampleWeight(px, t, s.reach, s.falloff);
    if (w <= 0) continue;
    wSum += w;
    dh += w * s.dh;
    ds += w * s.ds;
    dv += w * s.dv;
  }
  if (wSum <= 0) return [rgb[0], rgb[1], rgb[2]]; // nothing selected — untouched
  const scale = wSum > 1 ? 1 / wSum : 1;
  const h = (((px.h + dh * scale) % 360) + 360) % 360;
  const s = Math.min(1, Math.max(0, px.s * (1 + ds * scale)));
  const v = Math.min(1, Math.max(0, px.v * (1 + dv * scale)));
  return hsvToRgb01(h, s, v);
}

/**
 * GLSL port of the two functions above, for injection into a fragment shader.
 * Targets arrive pre-converted to HSV with **hue in turns (0..1)** — the shader
 * never converts a target itself. Provides `rgb2hsv`/`hsv2rgb` too, so the host
 * shader needs no colour helpers of its own.
 *
 * Uniforms the host must declare and fill:
 *   `u_scTarget[N]` vec3 (h turns, s, v) · `u_scDelta[N]` vec3 (dh turns, ds, dv)
 *   `u_scRange[N]` vec2 (reach, falloff) · `u_scCount` int
 */
export const SELECTIVE_COLOR_GLSL = `
const int SC_MAX = ${MAX_COLOR_SAMPLES};
const float SC_W_HUE = ${W_HUE.toFixed(4)};
const float SC_W_SAT = ${W_SAT.toFixed(4)};
const float SC_W_VAL = ${W_VAL.toFixed(4)};
const float SC_NORM = ${D_NORM.toFixed(6)};
uniform vec3 u_scTarget[SC_MAX];
uniform vec3 u_scDelta[SC_MAX];
uniform vec2 u_scRange[SC_MAX];
uniform int u_scCount;

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

/** Shortest hue separation in turns, normalised 0..1. */
float scHueDist(float h, float ht) {
  float d = abs(h - ht);
  return min(d, 1.0 - d) * 2.0;
}

float scWeight(vec3 px, vec3 target, float reach, float falloff) {
  float chroma = min(px.y, target.y);
  float dh = SC_W_HUE * chroma * scHueDist(px.x, target.x);
  float ds = SC_W_SAT * (px.y - target.y);
  float dv = SC_W_VAL * (px.z - target.z);
  float dist = length(vec3(dh, ds, dv)) / SC_NORM;
  float edge = reach + falloff;
  if (dist <= reach) return 1.0;
  if (dist >= edge) return 0.0;
  return 1.0 - smoothstep(reach, edge, dist);
}

/** Accumulated selection weight at this pixel (the range-preview overlay). */
float scCoverage(vec3 rgb) {
  vec3 px = rgb2hsv(clamp(rgb, 0.0, 1.0));
  float wSum = 0.0;
  for (int i = 0; i < SC_MAX; i++) {
    if (i >= u_scCount) break;
    wSum += scWeight(px, u_scTarget[i], u_scRange[i].x, u_scRange[i].y);
  }
  return clamp(wSum, 0.0, 1.0);
}

vec3 scApply(vec3 rgb) {
  vec3 px = rgb2hsv(clamp(rgb, 0.0, 1.0));
  float wSum = 0.0;
  vec3 delta = vec3(0.0);
  for (int i = 0; i < SC_MAX; i++) {
    if (i >= u_scCount) break;
    float w = scWeight(px, u_scTarget[i], u_scRange[i].x, u_scRange[i].y);
    if (w <= 0.0) continue;
    wSum += w;
    delta += w * u_scDelta[i];
  }
  if (wSum <= 0.0) return rgb;
  float scale = wSum > 1.0 ? 1.0 / wSum : 1.0;
  delta *= scale;
  return hsv2rgb(vec3(
    fract(px.x + delta.x),
    clamp(px.y * (1.0 + delta.y), 0.0, 1.0),
    clamp(px.z * (1.0 + delta.z), 0.0, 1.0)
  ));
}
`;
