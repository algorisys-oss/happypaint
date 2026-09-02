import { createFramebuffer, createProgram, createTexture, isFloatColor } from '../renderer/gl-utils';
import type { CurvePoint, CurveInterp } from '../brush/dynamics';
import { evalCurve } from '../brush/dynamics';
import { rgb01ToHsv, SRGB_GLSL } from '../color/color';
import { MAX_COLOR_SAMPLES, SELECTIVE_COLOR_GLSL, type ColorSample } from './selective-color';
import type { Size } from '../../utils/coords';
import { ENGINE_DEFAULT_DPI } from '../document';

/**
 * AdjustmentRenderer — GPU shader passes for layer adjustments. Each runs over a
 * *source* texture (a snapshot of the layer before the session) and writes the
 * result into a destination framebuffer, so repeated slider drags never
 * compound. Selection-masked: where a mask is supplied only the selected region
 * changes (the rest passes through unaltered).
 *
 * Premultiplied alpha throughout: colour ops un-premultiply, adjust the straight
 * RGB, then re-premultiply; blurs work directly on premultiplied RGBA.
 */

export type AdjustmentKind =
  | 'brightness-contrast'
  | 'hue-saturation'
  | 'black-white'
  | 'invert'
  | 'threshold'
  | 'posterize'
  | 'levels'
  | 'curves'
  | 'color-balance'
  | 'gradient-map'
  | 'color-to-alpha'
  | 'replace-color'
  | 'selective-color'
  | 'gaussian-blur'
  | 'motion-blur'
  | 'sharpen'
  | 'noise'
  | 'bloom'
  | 'chromatic-aberration'
  | 'halftone'
  | 'tone'
  | 'glitch'
  | 'line-art'
  | 'clouds'
  | 'fog'
  | 'smoke'
  | 'nebula'
  | 'starfield'
  | 'lightning';

/** Screentone dot shape. `sand` is the stochastic one (no grid, so no moiré). */
export type ToneShape = 'dot' | 'line' | 'cross' | 'sand';
/** Where a tone's density comes from: a flat level, a ramp, or the art underneath. */
export type ToneDensity = 'flat' | 'gradient' | 'luminance';

/** Shape name → the `u_shape` branch index in TONE_SRC. */
const TONE_SHAPE_INDEX: Record<ToneShape, number> = { dot: 0, line: 1, cross: 2, sand: 3 };

/**
 * Does this adjustment actually READ the composite beneath it?
 *
 * `Compositor.applyAdjustmentLayer` blits the whole document into a scratch
 * texture before running the filter — once per adjustment layer, per frame. A
 * manga page carries 5–15 tone layers, so that is 5–15 full-document blits a
 * frame for filters that, at a flat density, never look at the backdrop at all.
 * The procedural generators (clouds, fog, smoke, nebula, starfield, lightning)
 * are in the same position and have been paying it since they shipped.
 */
export function readsBackdrop(kind: AdjustmentKind, params: AdjustmentParams): boolean {
  switch (kind) {
    case 'clouds':
    case 'fog':
    case 'smoke':
    case 'nebula':
    case 'starfield':
    case 'lightning':
      return false; // generated from noise; the params comment already says "no source read"
    case 'tone':
      // Flat and gradient tones are pure pattern — only "tonalize" reads the
      // art's luminance, so only it needs the backdrop blit.
      return (params.toneDensity ?? 'flat') === 'luminance';
    default:
      return true;
  }
}

/** A gradient-map colour stop: `pos` 0..1 along the tonal axis, straight RGB 0..1. */
export interface GradientStop {
  pos: number;
  color: [number, number, number];
}

export interface AdjustmentParams {
  // brightness-contrast / hue-saturation
  brightness?: number; // -1..1
  contrast?: number; // -1..1
  hue?: number; // -180..180 (degrees)
  saturation?: number; // -1..1
  // curves — `curve` is the composite (RGB/value) curve applied to every
  // channel; the optional per-channel curves apply after it (Photoshop-style:
  // out_c = curveC(curve(value))). Absent channel curves are identity.
  curve?: CurvePoint[];
  curveR?: CurvePoint[];
  curveG?: CurvePoint[];
  curveB?: CurvePoint[];
  /** Interpolation between curve points: smooth (monotone-cubic, the default —
   *  a real curve like the brush editor) or linear (straight polyline). */
  curveMode?: CurveInterp;
  // color-balance (-1..1 each)
  cyanRed?: number;
  magentaGreen?: number;
  yellowBlue?: number;
  // gradient-map: multi-stop gradient (≥2 stops, any positions) sampled by
  // luminance. `shadow`/`highlight` are the legacy 2-stop form, kept so files
  // saved before multi-stop still read (lifted into `gradientStops` on use).
  gradientStops?: GradientStop[];
  shadow?: [number, number, number];
  highlight?: [number, number, number];
  // screentone (docs/manga-spec.md P2). Tone is a RECIPE, never stored pixels:
  // it rasterises to dots at OUTPUT resolution, so no resample ever beats
  // against the dot grid. LPI (lines per inch) is the artist-facing control
  // because that is what a tone sheet is sold as; the cell is `dpi / lpi`.
  /** Tone frequency in lines per inch (e.g. 60 LPI, the manga staple). */
  lpi?: number;
  /** Dot shape. */
  toneShape?: ToneShape;
  /** Where the tone's density comes from. */
  toneDensity?: ToneDensity;
  /** Flat-density level 0..1 (used when `toneDensity` is 'flat'). */
  toneLevel?: number;
  /** Gradient density: the level at the far end of the ramp (start is `toneLevel`). */
  toneLevelEnd?: number;
  /** Gradient density: ramp direction in degrees (0 = top→bottom). */
  toneGradientAngle?: number;
  /** 1-bit output: no anti-aliasing on the dot edge, for bilevel export. */
  hardDots?: boolean;
  // color-to-alpha · replace-color
  target?: [number, number, number]; // colour to knock out / replace (straight RGB 0..1)
  threshold?: number; // 0..1 tolerance — higher removes/affects more near the target
  replace?: [number, number, number]; // replace-color: the new colour (straight RGB 0..1)
  // selective-color — stacked sampled colour ranges (docs/kala-inspired-features-spec.md §1).
  // Each entry recolours the range around its sampled target; see engine/adjustments/selective-color.ts.
  colorSamples?: ColorSample[];
  showRange?: boolean; // selective-color: render the selection coverage instead of the result
  // blur / sharpen / noise
  radius?: number; // gaussian-blur, doc px (0..50)
  angle?: number; // motion-blur, degrees
  distance?: number; // motion-blur, doc px (0..50)
  amount?: number; // sharpen / noise / line-art strength · black-white mix, 0..1
  levels?: number; // posterize: tones per channel (2..255)
  // levels adjustment (all 0..1 except gamma 0.1..~3)
  inBlack?: number;
  inWhite?: number;
  gamma?: number;
  outBlack?: number;
  outWhite?: number;
  cellSize?: number; // halftone: dot cell size, doc px
  mono?: boolean; // noise · line-art (white lines instead of black) · halftone (black ink)
  // line-art also reuses: threshold (edge cutoff 0..1), radius (line thickness, texels)
  lineMode?: 'sobel' | 'xdog'; // line-art method (edges vs inky Difference-of-Gaussians)
  // ── Procedural generators (docs/procedural-fx-spec.md) ── generate content
  // onto a new layer; no source read. `clouds` = fractal value noise (fBm).
  genScale?: number;   // base feature size, doc px (bigger = larger blobs)
  genDetail?: number;  // fBm octaves 1..8
  genDensity?: number; // coverage remap 0..1 (wispy → solid)
  genSoftness?: number;// edge falloff 0..1
  genWarp?: number;    // domain-warp strength 0..1 (swirl)
  genColorA?: [number, number, number]; // ramp low (straight rgb 0..1)
  genColorB?: [number, number, number]; // ramp high
  genSeed?: number;    // reproducible seed
  // lightning (branching bolt, drawn on a 2D canvas):
  lgtStartX?: number;  // 0..1 doc fraction (bolt starts at top)
  lgtEndX?: number;    // 0..1 doc fraction (bolt ends at bottom)
  lgtJag?: number;     // 0..1 jaggedness
  lgtBranch?: number;  // 0..1 branchiness
  lgtGlow?: number;    // 0..1 glow radius
  lgtWidth?: number;   // core width, doc px
}

/** Resolve a gradient-map's stops, lifting the legacy shadow/highlight pair. */
export function gradientStopsOf(params: AdjustmentParams): GradientStop[] {
  if (params.gradientStops && params.gradientStops.length >= 2) return params.gradientStops;
  return [
    { pos: 0, color: params.shadow ?? [0, 0, 0] },
    { pos: 1, color: params.highlight ?? [1, 1, 1] },
  ];
}

/** Sample the gradient (sorted stops) at t∈0..1 — linear between stops, clamped at the ends. */
function sampleGradient(sorted: GradientStop[], t: number): [number, number, number] {
  if (sorted.length === 0) return [t, t, t];
  if (t <= sorted[0].pos) return sorted[0].color;
  const last = sorted[sorted.length - 1];
  if (t >= last.pos) return last.color;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.pos && t <= b.pos) {
      const f = b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos);
      return [
        a.color[0] + (b.color[0] - a.color[0]) * f,
        a.color[1] + (b.color[1] - a.color[1]) * f,
        a.color[2] + (b.color[2] - a.color[2]) * f,
      ];
    }
  }
  return last.color;
}

const LINEAR_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

export function defaultParams(kind: AdjustmentKind): AdjustmentParams {
  switch (kind) {
    case 'brightness-contrast':
      return { brightness: 0, contrast: 0 };
    case 'hue-saturation':
      return { hue: 0, saturation: 0, brightness: 0 };
    case 'black-white':
      return { amount: 1 };
    case 'invert':
      return {};
    case 'threshold':
      return { threshold: 0.5 };
    case 'posterize':
      return { levels: 4 };
    case 'levels':
      return { inBlack: 0, inWhite: 1, gamma: 1, outBlack: 0, outWhite: 1 };
    case 'curves':
      return { curve: LINEAR_CURVE.map((p) => ({ ...p })), curveMode: 'smooth' };
    case 'color-balance':
      return { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 };
    case 'gradient-map':
      return {
        gradientStops: [
          { pos: 0, color: [0, 0, 0] },
          { pos: 1, color: [1, 1, 1] },
        ],
      };
    case 'color-to-alpha':
      return { target: [1, 1, 1], threshold: 0 };
    case 'replace-color':
      return { target: [1, 1, 1], replace: [0.2, 0.45, 1], threshold: 0.3 };
    case 'selective-color':
      // One identity sample so the panel opens with a row to eyedropper into.
      return { colorSamples: [{ target: [1, 0, 0], reach: 0.25, falloff: 0.15, dh: 0, ds: 0, dv: 0 }], showRange: false };
    case 'gaussian-blur':
      return { radius: 0 };
    case 'motion-blur':
      return { angle: 0, distance: 0 };
    case 'sharpen':
      return { amount: 0 };
    case 'noise':
      return { amount: 0, mono: true };
    case 'bloom':
      return { threshold: 0.6, amount: 0.5, radius: 15 };
    case 'chromatic-aberration':
      return { amount: 0.3 };
    case 'halftone':
      return { cellSize: 6, angle: 15, mono: true };
    case 'tone':
      // 60 LPI / 15 degrees is the manga staple; 50% is a mid grey.
      return { lpi: 60, angle: 15, toneShape: 'dot', toneDensity: 'flat', toneLevel: 0.5, hardDots: false };
    case 'glitch':
      return { amount: 0.5 };
    case 'line-art':
      // Default to XDoG (inkier, single clean contours); Sobel re-seeds its own
      // defaults when picked in the panel.
      return { threshold: 0.5, amount: 0.5, radius: 3, mono: false, lineMode: 'xdog' };
    case 'clouds':
      return {
        genScale: 220, genDetail: 5, genDensity: 0.5, genSoftness: 0.5, genWarp: 0.25,
        genColorA: [0.55, 0.6, 0.72], genColorB: [1, 1, 1], genSeed: 1,
      };
    case 'fog':
      return {
        genScale: 380, genDetail: 3, genDensity: 0.6, genSoftness: 0.85, genWarp: 0.1,
        genColorA: [0.7, 0.72, 0.75], genColorB: [0.92, 0.93, 0.95], genSeed: 1,
      };
    case 'smoke':
      return {
        genScale: 200, genDetail: 6, genDensity: 0.42, genSoftness: 0.45, genWarp: 0.7,
        genColorA: [0.12, 0.12, 0.14], genColorB: [0.5, 0.5, 0.54], genSeed: 1,
      };
    case 'nebula':
      return {
        genScale: 260, genDetail: 7, genDensity: 0.55, genSoftness: 0.6, genWarp: 0.6,
        genColorA: [0.7, 0.1, 0.55], genColorB: [0.15, 0.75, 0.85], genSeed: 1,
      };
    case 'starfield':
      return {
        genScale: 14, genDetail: 1, genDensity: 0.5, genSoftness: 0.4, genWarp: 0,
        genColorA: [0, 0, 0], genColorB: [1, 1, 1], genSeed: 1,
      };
    case 'lightning':
      return {
        lgtStartX: 0.5, lgtEndX: 0.5, lgtJag: 0.5, lgtBranch: 0.5, lgtGlow: 0.5, lgtWidth: 3,
        genColorB: [0.7, 0.85, 1], genSeed: 1,
      };
  }
}

function curveIsLinear(c?: CurvePoint[]): boolean {
  if (!c || c.length < 2) return true;
  return c.every((p) => Math.abs(p.y - p.x) < 1e-3);
}

/** True when the params leave the image unchanged (skip the GPU work). */
export function isIdentity(kind: AdjustmentKind, p: AdjustmentParams): boolean {
  switch (kind) {
    case 'brightness-contrast':
      return (p.brightness ?? 0) === 0 && (p.contrast ?? 0) === 0;
    case 'hue-saturation':
      return (p.hue ?? 0) === 0 && (p.saturation ?? 0) === 0 && (p.brightness ?? 0) === 0;
    case 'black-white':
      return (p.amount ?? 0) <= 0;
    case 'invert':
    case 'threshold':
    case 'posterize':
    case 'clouds':
    case 'fog':
    case 'smoke':
    case 'nebula':
    case 'starfield':
    case 'lightning':
      return false; // always remaps / always generates
    case 'levels':
      return (p.inBlack ?? 0) === 0 && (p.inWhite ?? 1) === 1 && (p.gamma ?? 1) === 1 &&
        (p.outBlack ?? 0) === 0 && (p.outWhite ?? 1) === 1;
    case 'curves':
      return curveIsLinear(p.curve) && curveIsLinear(p.curveR) &&
        curveIsLinear(p.curveG) && curveIsLinear(p.curveB);
    case 'color-balance':
      return (p.cyanRed ?? 0) === 0 && (p.magentaGreen ?? 0) === 0 && (p.yellowBlue ?? 0) === 0;
    case 'gradient-map':
      return false; // always remaps
    case 'color-to-alpha':
      return false; // always knocks out the target tint
    case 'replace-color':
      return false; // always remaps the matched colour
    case 'selective-color':
      // Nothing selected or every delta at zero ⇒ a no-op — unless the range
      // preview is up, which has to render even while the deltas are still zero.
      return !p.showRange &&
        !(p.colorSamples ?? []).some((c) => c.enabled !== false && (c.dh !== 0 || c.ds !== 0 || c.dv !== 0));
    case 'gaussian-blur':
      return (p.radius ?? 0) <= 0;
    case 'motion-blur':
      return (p.distance ?? 0) <= 0;
    case 'sharpen':
    case 'noise':
    case 'bloom':
    case 'chromatic-aberration':
    case 'glitch':
      return (p.amount ?? 0) <= 0;
    case 'halftone':
      return false; // always screens
    case 'tone': {
      // A tone lays down nothing only when every level it can reach is zero.
      const d = p.toneDensity ?? 'flat';
      if (d === 'luminance') return false; // reads the art, so it always can mark
      const start = p.toneLevel ?? 0.5;
      return d === 'flat' ? start <= 0 : start <= 0 && (p.toneLevelEnd ?? 0) <= 0;
    }
    case 'line-art':
      return false; // always extracts edges
  }
}

const VERTEX_SRC = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 uv = vec2(float((gl_VertexID & 1) << 1), float(gl_VertexID & 2));
  v_uv = uv;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

// Shared GLSL snippets injected into colour shaders.
// `u_linear` = 1 for scene-linear (float) docs: colour ops run in perceptual
// sRGB so curves/hue/levels behave exactly as in an 8-bit doc. `toWork` decodes
// the linear storage value to sRGB on the way in; `fromWork` re-encodes the
// adjusted value back to linear for storage. No-ops (identity) for 8-bit docs.
const HEAD = `#version 300 es
precision highp float;
${SRGB_GLSL}
uniform sampler2D u_src;
uniform sampler2D u_mask;
uniform float u_maskMode;
uniform float u_linear;
in vec2 v_uv;
out vec4 outColor;
float keepAt() { return u_maskMode > 0.5 ? texture(u_mask, v_uv).r : 1.0; }
vec3 toWork(vec3 c) { return u_linear > 0.5 ? lin2srgb(c) : c; }
vec3 fromWork(vec3 c) { return u_linear > 0.5 ? srgb2lin(c) : c; }`;

// ── Procedural clouds: fractal value noise (fBm), no source read ──
// Hash/value noise with domain warp; the noise value indexes a 2-stop colour
// ramp and drives coverage (alpha). Seeded (u_seed) for reproducible re-roll.
const CLOUDS_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_mask;
uniform float u_maskMode;
uniform vec2 u_res;      // doc size (px)
uniform float u_scale;   // base feature size (px)
uniform float u_octaves; // fBm octaves
uniform float u_density; // coverage remap centre
uniform float u_softness;// edge falloff
uniform float u_warp;    // domain-warp strength
uniform vec3 u_colA;
uniform vec3 u_colB;
uniform float u_seed;
uniform float u_mode; // 0 = cloud field, 1 = starfield
in vec2 v_uv;
out vec4 outColor;

float hash(vec2 p) {
  p += u_seed * 37.0;
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f); // smoothstep
  float a = hash(i), b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float sum = 0.0, amp = 0.5, tot = 0.0;
  int oct = int(clamp(u_octaves, 1.0, 8.0));
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    sum += amp * vnoise(p);
    tot += amp;
    p *= 2.0; amp *= 0.5;
  }
  return sum / max(tot, 1e-4);
}

void main() {
  float mask = (u_maskMode > 0.5 ? texture(u_mask, v_uv).r : 1.0);
  if (u_mode > 0.5) {
    // ── Starfield: sparse bright points from thresholded per-cell hashes ──
    vec2 g = v_uv * u_res / max(u_scale, 1.0);
    vec2 cell = floor(g), f = fract(g);
    float present = hash(cell);
    float cov = 0.0;
    if (present > 1.0 - u_density * 0.6) {
      vec2 jit = vec2(hash(cell + 3.1), hash(cell + 7.7));      // star position in the cell
      float bright = 0.35 + 0.65 * hash(cell + 5.5);            // per-star brightness
      float d = length(f - jit);
      float rad = mix(0.06, 0.42, u_softness);                  // glow size
      cov = smoothstep(rad, 0.0, d) * bright;
    }
    cov *= mask;
    outColor = vec4(u_colB * cov, cov);
    return;
  }
  vec2 p = v_uv * u_res / max(u_scale, 1.0);
  // Domain warp: offset the sample by a second, lower-freq noise field → swirl.
  if (u_warp > 0.001) {
    vec2 w = vec2(fbm(p + 11.3), fbm(p + 47.7)) - 0.5;
    p += w * u_warp * 4.0;
  }
  float n = fbm(p);
  // Remap noise → coverage around the density centre with a soft edge.
  float edge = mix(0.02, 0.5, u_softness);
  float cov = smoothstep(1.0 - u_density - edge, 1.0 - u_density + edge, n);
  cov *= mask;
  vec3 col = mix(u_colA, u_colB, n);
  outColor = vec4(col * cov, cov); // premultiplied
}`;

const BRIGHTNESS_CONTRAST_SRC = `${HEAD}
uniform float u_brightness;
uniform float u_contrast;
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  rgb += u_brightness;
  float c = u_contrast <= 0.0 ? (1.0 + u_contrast) : 1.0 / max(1.0 - u_contrast, 1e-3);
  rgb = clamp((rgb - 0.5) * c + 0.5, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(rgb) * a, a), keepAt());
}`;

const HUE_SAT_SRC = `${HEAD}
uniform float u_hue;        // fraction of a turn
uniform float u_saturation; // -1..1
uniform float u_value;      // -1..1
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
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  vec3 hsv = rgb2hsv(clamp(rgb, 0.0, 1.0));
  hsv.x = fract(hsv.x + u_hue);
  hsv.y = clamp(hsv.y * (1.0 + u_saturation), 0.0, 1.0);
  hsv.z = clamp(hsv.z * (1.0 + u_value), 0.0, 1.0);
  vec3 o = hsv2rgb(hsv);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const CURVES_SRC = `${HEAD}
uniform sampler2D u_lut; // 256x1 RGBA: per-channel mapped value in .r/.g/.b
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  rgb.r = texture(u_lut, vec2(rgb.r, 0.5)).r;
  rgb.g = texture(u_lut, vec2(rgb.g, 0.5)).g;
  rgb.b = texture(u_lut, vec2(rgb.b, 0.5)).b;
  outColor = mix(s, vec4(fromWork(rgb) * a, a), keepAt());
}`;

const COLOR_BALANCE_SRC = `${HEAD}
uniform float u_cr; // cyan(-)..red(+)
uniform float u_mg; // magenta(-)..green(+)
uniform float u_yb; // yellow(-)..blue(+)
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  float lum = dot(clamp(rgb, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  float w = 1.0 - abs(2.0 * lum - 1.0); // midtone weight (bell)
  rgb.r += u_cr * 0.5 * w;
  rgb.g += u_mg * 0.5 * w;
  rgb.b += u_yb * 0.5 * w;
  rgb = clamp(rgb, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(rgb) * a, a), keepAt());
}`;

const GRADIENT_MAP_SRC = `${HEAD}
uniform sampler2D u_grad; // 256x1 RGB gradient, indexed by luminance
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
  vec3 o = texture(u_grad, vec2(lum, 0.5)).rgb;
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// Color to Alpha — GIMP/Krita-style. For each pixel compute the smallest opacity
// that, composited over the target colour, reproduces the pixel; pixels equal to
// the target drop to alpha 0 and the target tint is removed from the rest (so the
// formerly-hidden colour is recovered cleanly). Threshold widens the knock-out.
const COLOR_TO_ALPHA_SRC = `${HEAD}
uniform vec3 u_target;
uniform float u_threshold;
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  vec3 d;
  d.r = rgb.r > u_target.r ? (rgb.r - u_target.r) / max(1.0 - u_target.r, 1e-4)
                           : (u_target.r - rgb.r) / max(u_target.r, 1e-4);
  d.g = rgb.g > u_target.g ? (rgb.g - u_target.g) / max(1.0 - u_target.g, 1e-4)
                           : (u_target.g - rgb.g) / max(u_target.g, 1e-4);
  d.b = rgb.b > u_target.b ? (rgb.b - u_target.b) / max(1.0 - u_target.b, 1e-4)
                           : (u_target.b - rgb.b) / max(u_target.b, 1e-4);
  float alpha = clamp(max(d.r, max(d.g, d.b)), 0.0, 1.0);
  alpha = clamp((alpha - u_threshold) / max(1.0 - u_threshold, 1e-4), 0.0, 1.0);
  vec3 outRgb = alpha > 1e-4 ? clamp(u_target + (rgb - u_target) / alpha, 0.0, 1.0) : rgb;
  float outA = a * alpha;
  outColor = mix(s, vec4(fromWork(outRgb) * outA, outA), keepAt());
}`;

// Replace Color (Photoshop "Replace Color" / Procreate "Recolor"): pixels near
// the target colour take the replacement's hue + saturation while keeping their
// own value, so shading/volume is preserved. `threshold` widens the affected range.
const REPLACE_COLOR_SRC = `${HEAD}
uniform vec3 u_target;
uniform vec3 u_replace;
uniform float u_threshold; // 0..1 colour-distance range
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
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float dist = distance(rgb, clamp(u_target, 0.0, 1.0)) / 1.732; // 0..1
  float w = 1.0 - smoothstep(u_threshold, u_threshold + 0.12, dist);
  vec3 ph = rgb2hsv(rgb);
  vec3 rh = rgb2hsv(clamp(u_replace, 0.0, 1.0));
  vec3 recolored = hsv2rgb(vec3(rh.x, rh.y, ph.z)); // new hue+sat, keep value
  vec3 o = mix(rgb, recolored, w);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// ── Selective Colour+ ── stacked sampled colour ranges. The metric, the weight
// accumulation and the H/S/V application all live in `selective-color.ts` (CPU
// reference + this GLSL, one source of truth); this shader is just the plumbing.
const SELECTIVE_COLOR_SRC = `${HEAD}
${SELECTIVE_COLOR_GLSL}
uniform float u_showRange; // 1 = draw the selection coverage instead of the result
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  vec3 o = scApply(rgb);
  if (u_showRange > 0.5) {
    // Range preview (quick-mask style): flatten to grey, then flood the
    // selection red — so reach/softness are tuned by eye. Tinting the *shifted*
    // colour instead would read as whatever red+shift mixes to (a +120° hue
    // shift lands on green, and green under a red tint just looks yellow).
    float cov = scCoverage(rgb);
    vec3 grey = vec3(dot(rgb, vec3(0.299, 0.587, 0.114)) * 0.55);
    o = mix(grey * 0.5, mix(grey, vec3(1.0, 0.15, 0.15), 0.75), cov);
  }
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const NOISE_SRC = `${HEAD}
uniform float u_amount; // 0..1
uniform float u_mono;   // 0 or 1
uniform float u_seed;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7)) + u_seed) * 43758.5453);
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  vec3 n;
  if (u_mono > 0.5) {
    float m = hash(gl_FragCoord.xy) - 0.5;
    n = vec3(m);
  } else {
    n = vec3(hash(gl_FragCoord.xy), hash(gl_FragCoord.xy + 7.0), hash(gl_FragCoord.xy + 13.0)) - 0.5;
  }
  rgb = clamp(rgb + n * u_amount, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(rgb) * a, a), keepAt());
}`;

const INVERT_SRC = `${HEAD}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  vec3 o = clamp(1.0 - rgb, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const BLACK_WHITE_SRC = `${HEAD}
uniform float u_amount; // 0..1 mix toward grey
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  float lum = dot(clamp(rgb, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  vec3 o = mix(rgb, vec3(lum), u_amount);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const THRESHOLD_SRC = `${HEAD}
uniform float u_threshold; // 0..1 luminance cutoff
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
  vec3 o = vec3(lum >= u_threshold ? 1.0 : 0.0);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const LEVELS_SRC = `${HEAD}
uniform float u_inBlack;
uniform float u_inWhite;
uniform float u_gamma;
uniform float u_outBlack;
uniform float u_outWhite;
vec3 levels(vec3 c) {
  vec3 n = clamp((c - u_inBlack) / max(u_inWhite - u_inBlack, 1e-4), 0.0, 1.0);
  n = pow(n, vec3(1.0 / max(u_gamma, 1e-3)));
  return u_outBlack + n * (u_outWhite - u_outBlack);
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  vec3 o = clamp(levels(rgb), 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const POSTERIZE_SRC = `${HEAD}
uniform float u_levels; // 2..255 tones per channel
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float n = max(u_levels, 2.0) - 1.0;
  vec3 o = floor(rgb * n + 0.5) / n;
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

const BLUR_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_dir;
uniform float u_radius;
in vec2 v_uv;
out vec4 outColor;
const int HALF = 32;
void main() {
  float spread = max(u_radius, 1.0) / float(HALF);
  float sigma = float(HALF) * 0.5;
  vec4 sum = vec4(0.0);
  float wsum = 0.0;
  for (int i = -HALF; i <= HALF; i++) {
    float w = exp(-0.5 * float(i * i) / (sigma * sigma));
    sum += texture(u_src, v_uv + u_dir * (float(i) * spread)) * w;
    wsum += w;
  }
  outColor = sum / max(wsum, 1e-4);
}`;

const MIX_SRC = `${HEAD}
uniform sampler2D u_other; // blurred / processed
void main() {
  vec4 o = texture(u_src, v_uv);
  vec4 b = texture(u_other, v_uv);
  outColor = mix(o, b, keepAt());
}`;

const SHARPEN_SRC = `${HEAD}
uniform sampler2D u_blur;
uniform float u_amount;
void main() {
  vec4 s = texture(u_src, v_uv);
  vec4 b = texture(u_blur, v_uv);
  vec4 sharp = clamp(s + (s - b) * (u_amount * 3.0), 0.0, 1.0);
  outColor = mix(s, sharp, keepAt());
}`;

// Chromatic aberration — radial RGB split (fringing toward the edges, like a
// cheap lens). Sample R outward, B inward of the centre; G stays put. Single
// pass through runColor; un-premultiplies each channel-sample so the fringe is
// clean over transparency.
const CHROMATIC_SRC = `${HEAD}
uniform float u_amount; // 0..1
void main() {
  vec2 shift = (v_uv - 0.5) * u_amount * 0.04; // up to ~4% of half-extent at corners
  vec4 sr = texture(u_src, v_uv + shift);
  vec4 sg = texture(u_src, v_uv);
  vec4 sb = texture(u_src, v_uv - shift);
  vec3 cr = toWork(sr.a > 0.0 ? sr.rgb / sr.a : sr.rgb);
  vec3 cg = toWork(sg.a > 0.0 ? sg.rgb / sg.a : sg.rgb);
  vec3 cb = toWork(sb.a > 0.0 ? sb.rgb / sb.a : sb.rgb);
  vec3 o = vec3(cr.r, cg.g, cb.b);
  float a = sg.a;
  outColor = mix(sg, vec4(fromWork(o) * a, a), keepAt());
}`;

// Halftone — newspaper-style dot screen. Each pixel belongs to a rotated grid
// cell; the cell's luminance sets a dot radius (darker = bigger), and the pixel
// is ink if it falls inside the dot, else white. `mono` = black ink vs the cell
// colour. Single pass through runColor.
const HALFTONE_SRC = `${HEAD}
uniform vec2 u_size;   // doc px
uniform float u_scale; // cell size, doc px
uniform float u_angle; // grid rotation, radians
uniform float u_color; // 0 = black ink, 1 = keep cell colour
vec3 straight(vec2 uv) {
  vec4 s = texture(u_src, uv);
  return clamp(toWork(s.a > 0.0 ? s.rgb / s.a : s.rgb), 0.0, 1.0);
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec2 px = v_uv * u_size;
  float c = cos(u_angle), sn = sin(u_angle);
  vec2 rp = vec2(c * px.x - sn * px.y, sn * px.x + c * px.y);
  vec2 ccr = (floor(rp / u_scale) + 0.5) * u_scale;
  vec2 cellPx = vec2(c * ccr.x + sn * ccr.y, -sn * ccr.x + c * ccr.y);
  vec3 cellRgb = straight(cellPx / u_size);
  float L = dot(cellRgb, vec3(0.299, 0.587, 0.114));
  float radius = (1.0 - L) * (u_scale * 0.72);
  float dist = length(rp - ccr);
  float ink = 1.0 - smoothstep(radius - 1.0, radius + 1.0, dist);
  vec3 dotColor = u_color > 0.5 ? cellRgb : vec3(0.0);
  vec3 o = mix(vec3(1.0), dotColor, ink);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

/**
 * Screentone (docs/manga-spec.md P2) — a sibling of HALFTONE_SRC, reusing its
 * rotate-into-tone-space and cell-centre maths, and differing in the two ways
 * that made it a separate kind rather than an extra mode:
 *
 *  1. `halftone` writes WHITE in the gaps (`mix(vec3(1.0), dotColor, ink)`) —
 *     it is a *conversion* of what is beneath. A tone is an *overlay*: the gaps
 *     must be transparent so the art below shows through, so this emits
 *     premultiplied `vec4(ink * cov, cov)`.
 *  2. AA comes from `fwidth`, not halftone's fixed ±1 doc px. That constant is
 *     wrong at both ends of the range this has to cover: at 600 dpi a 1 px
 *     feather is invisible, and at 72 dpi it is mush.
 *
 * `u_flatten` is the moiré measure. A dot grid finer than the screen can
 * resolve aliases into plaid, so — as Clip Studio does — the *preview* lerps
 * coverage toward a flat grey as the viewport zooms out. It is a lie about the
 * pixels, told only on screen: EXPORT MUST NEVER FLATTEN, which a test pins.
 */
const TONE_SRC = `${HEAD}
uniform vec2 u_size;     // doc px
uniform float u_cell;    // cell size in doc px (= dpi / lpi)
uniform float u_angle;   // screen rotation, radians
uniform float u_shape;   // 0 dot, 1 line, 2 cross, 3 sand
uniform float u_density;   // 0 flat, 1 gradient, 2 luminance
uniform float u_levelEnd;  // gradient: level at the far end
uniform float u_gradAngle; // gradient: ramp direction, radians
uniform float u_level;   // flat density 0..1
uniform float u_hard;    // 1 = no AA (1-bit output)
uniform float u_viewScale; // screen px per doc px; 0 = never flatten (export)
uniform vec3 u_ink;      // ink colour, straight RGB

float rand(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 px = v_uv * u_size;

  // Density: a flat level, a linear ramp, or the luminance of the art underneath
  // ("tonalize"). 0 flat / 1 gradient / 2 luminance.
  float level = u_level;
  if (u_density > 1.5) {
    vec3 rgb = s.a > 0.0 ? s.rgb / s.a : s.rgb;
    level = 1.0 - clamp(dot(clamp(toWork(rgb), 0.0, 1.0), vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
    level *= s.a; // empty canvas carries no tone
  } else if (u_density > 0.5) {
    // Project onto the ramp direction and normalise over the document's extent
    // along it, so the ramp always spans the page whatever the angle.
    float gc = cos(u_gradAngle), gs = sin(u_gradAngle);
    vec2 dir = vec2(gs, gc); // 0 rad = top→bottom
    float t = dot(px, dir) / max(dot(abs(dir), u_size), 1.0);
    level = mix(u_level, u_levelEnd, clamp(t, 0.0, 1.0));
  }

  float cell = max(u_cell, 1.0);
  float c = cos(u_angle), sn = sin(u_angle);
  vec2 rp = vec2(c * px.x - sn * px.y, sn * px.x + c * px.y);
  vec2 cc = (floor(rp / cell) + 0.5) * cell;
  vec2 d = rp - cc;

  // Signed distance to the shape's edge, in doc px: negative inside.
  float dist;
  if (u_shape < 0.5) {
    dist = length(d) - level * cell * 0.72;          // dot
  } else if (u_shape < 1.5) {
    dist = abs(d.y) - level * cell * 0.5;            // line
  } else if (u_shape < 2.5) {
    dist = min(abs(d.x), abs(d.y)) - level * cell * 0.35; // cross
  } else {
    // sand — stochastic, so it has no grid to beat against the pixel raster
    // and therefore no moiré at any zoom. Threshold a hash per sub-cell.
    float g = max(cell * 0.25, 1.0);
    dist = rand(floor(rp / g)) - level;
  }

  float cov;
  if (u_hard > 0.5) {
    cov = dist <= 0.0 ? 1.0 : 0.0;                   // 1-bit: no feather
  } else {
    // fwidth gives the edge one *screen* pixel of softness whatever the zoom
    // or document resolution, which is the whole point of not hard-coding it.
    float w = max(fwidth(dist), 1e-5);
    cov = 1.0 - smoothstep(-w, w, dist);
  }
  // Zero density must lay down nothing at all ("sand" hashes near 0 otherwise).
  cov *= step(0.0005, level);

  // Preview-only moiré relief. Once a cell covers less than a few SCREEN pixels
  // the dot grid cannot be resolved and aliases into plaid, so fade it toward
  // its own average — which is exactly the grey the dots represent. Decided per
  // tone layer, because each carries its own LPI. u_viewScale == 0 means "this
  // is real output, not a preview": export never flattens.
  if (u_viewScale > 0.0) {
    float cellScreen = cell * u_viewScale;
    cov = mix(cov, level, 1.0 - smoothstep(1.5, 3.5, cellScreen));
  }

  vec3 ink = clamp(toWork(u_ink), 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(ink) * cov, cov), keepAt());
}`;

// Glitch — horizontal band tears + RGB channel split, like a corrupt signal.
// Deterministic (fixed seed) so replays match.
const GLITCH_SRC = `${HEAD}
uniform float u_amount; // 0..1
uniform float u_seed;
float rand(float x) { return fract(sin(x * 12.9898 + u_seed) * 43758.5453); }
void main() {
  float band = floor(v_uv.y * 24.0);
  float r = rand(band);
  float shift = (r > 0.7 ? (rand(band + 1.0) - 0.5) : 0.0) * u_amount * 0.12;
  vec2 uv = vec2(fract(v_uv.x + shift), v_uv.y);
  float ca = u_amount * 0.012 * rand(band + 5.0);
  vec4 sr = texture(u_src, uv + vec2(ca, 0.0));
  vec4 sg = texture(u_src, uv);
  vec4 sb = texture(u_src, uv - vec2(ca, 0.0));
  vec3 cr = toWork(sr.a > 0.0 ? sr.rgb / sr.a : sr.rgb);
  vec3 cg = toWork(sg.a > 0.0 ? sg.rgb / sg.a : sg.rgb);
  vec3 cb = toWork(sb.a > 0.0 ? sb.rgb / sb.a : sb.rgb);
  vec3 o = vec3(cr.r, cg.g, cb.b);
  float a = sg.a;
  outColor = mix(texture(u_src, v_uv), vec4(fromWork(o) * a, a), keepAt());
}`;

// Bloom bright-pass — keep only pixels brighter than the threshold, as a
// straight-colour light map (alpha = 1) that the separable blur then spreads.
const BLOOM_BRIGHT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform float u_threshold; // 0..1 luminance cutoff
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 s = texture(u_src, v_uv);
  vec3 rgb = s.a > 0.0 ? s.rgb / s.a : s.rgb;
  float lum = dot(clamp(rgb, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  float k = smoothstep(u_threshold, min(u_threshold + 0.25, 1.0), lum) * step(0.0001, s.a);
  outColor = vec4(clamp(rgb, 0.0, 1.0) * k, 1.0);
}`;

// Bloom combine — screen the blurred light map over the source (only where the
// layer is opaque, so the glow doesn't bleed into empty canvas).
const BLOOM_COMBINE_SRC = `${HEAD}
uniform sampler2D u_bloom;
uniform float u_intensity;
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 base = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  vec3 glow = toWork(clamp(texture(u_bloom, v_uv).rgb, 0.0, 1.0)) * u_intensity;
  vec3 o = 1.0 - (1.0 - base) * (1.0 - glow); // screen
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// One-click photo → line art: a Sobel edge detector on luminance. Outputs
// black (or white) lines on a TRANSPARENT background so it drops onto a new
// layer over the original photo. Not mask-aware — it writes a full fresh layer.
const LINE_ART_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_texel;       // 1/width, 1/height
uniform float u_thickness;  // sample offset in texels (>= 1)
uniform float u_threshold;  // edge cutoff, 0..1
uniform float u_strength;   // edge gain
uniform float u_invert;     // 0 = black lines, 1 = white lines
in vec2 v_uv;
out vec4 outColor;
float lum(vec2 uv) {
  vec4 s = texture(u_src, uv);
  vec3 rgb = s.a > 0.0 ? s.rgb / s.a : s.rgb; // unpremultiply
  float L = dot(clamp(rgb, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  // Treat fully transparent texels as brightest so the content's outer edge
  // against transparency doesn't trace a frame around the whole layer.
  return mix(1.0, L, step(0.0001, s.a));
}
void main() {
  vec2 o = u_texel * max(u_thickness, 1.0);
  float tl = lum(v_uv + vec2(-o.x,  o.y));
  float  t = lum(v_uv + vec2(0.0,   o.y));
  float tr = lum(v_uv + vec2( o.x,  o.y));
  float  l = lum(v_uv + vec2(-o.x,  0.0));
  float  r = lum(v_uv + vec2( o.x,  0.0));
  float bl = lum(v_uv + vec2(-o.x, -o.y));
  float  b = lum(v_uv + vec2(0.0,  -o.y));
  float br = lum(v_uv + vec2( o.x, -o.y));
  float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
  float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
  float mag = length(vec2(gx, gy)) * u_strength;
  float a = clamp(smoothstep(u_threshold, u_threshold + 0.15, mag), 0.0, 1.0);
  vec3 line = vec3(u_invert); // 0 = black, 1 = white
  outColor = vec4(line * a, a); // premultiplied
}`;

// Luminance pre-pass for XDoG: unpremultiply, take Rec.601 luma, treat
// transparent texels as white (1.0). Output L in all channels so the separable
// blur shader can smooth it like any image.
const LUM_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 s = texture(u_src, v_uv);
  vec3 rgb = s.a > 0.0 ? s.rgb / s.a : s.rgb;
  float L = dot(clamp(rgb, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  L = mix(1.0, L, step(0.0001, s.a));
  outColor = vec4(vec3(L), 1.0);
}`;

// XDoG combine (Winnemöller): from two Gaussian-blurred luminance buffers
// (σ and k·σ), D = G1 − τ·G2 is near-zero on flat areas and dips negative at
// edges. A soft tanh threshold turns that into inky, anti-aliased lines on a
// transparent background (so it lands on a new layer over the photo).
const XDOG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_g1;   // blur σ
uniform sampler2D u_g2;   // blur k·σ
uniform float u_tau;      // DoG balance (~0.98)
uniform float u_eps;      // threshold
uniform float u_phi;      // soft-threshold steepness
uniform float u_invert;   // 0 = black lines, 1 = white lines
in vec2 v_uv;
out vec4 outColor;
void main() {
  float g1 = texture(u_g1, v_uv).r;
  float g2 = texture(u_g2, v_uv).r;
  float D = g1 - u_tau * g2;
  float e = D >= u_eps ? 1.0 : 1.0 + tanh(u_phi * (D - u_eps));
  float ink = 1.0 - clamp(e, 0.0, 1.0); // 1 = full line, 0 = blank
  vec3 line = vec3(u_invert);
  outColor = vec4(line * ink, ink); // premultiplied
}`;

export class AdjustmentRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Record<string, WebGLProgram>;
  private readonly vao: WebGLVertexArrayObject;

  private scratchA: WebGLTexture | null = null;
  private scratchAFbo: WebGLFramebuffer | null = null;
  private scratchB: WebGLTexture | null = null;
  private scratchBFbo: WebGLFramebuffer | null = null;
  private scratchSize: Size | null = null;
  private lutTexture: WebGLTexture | null = null;
  private gradTexture: WebGLTexture | null = null;

  // XDoG line-art needs three extra doc-sized buffers: a luminance copy and the
  // two Gaussian-blurred results (σ and k·σ). Allocated lazily, resized with doc.
  private lumTex: WebGLTexture | null = null;
  private lumFbo: WebGLFramebuffer | null = null;
  private g1Tex: WebGLTexture | null = null;
  private g1Fbo: WebGLFramebuffer | null = null;
  private g2Tex: WebGLTexture | null = null;
  private g2Fbo: WebGLFramebuffer | null = null;
  private xdogSize: Size | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.programs = {
      'brightness-contrast': createProgram(gl, VERTEX_SRC, BRIGHTNESS_CONTRAST_SRC),
      'hue-saturation': createProgram(gl, VERTEX_SRC, HUE_SAT_SRC),
      curves: createProgram(gl, VERTEX_SRC, CURVES_SRC),
      'color-balance': createProgram(gl, VERTEX_SRC, COLOR_BALANCE_SRC),
      'gradient-map': createProgram(gl, VERTEX_SRC, GRADIENT_MAP_SRC),
      'color-to-alpha': createProgram(gl, VERTEX_SRC, COLOR_TO_ALPHA_SRC),
      'replace-color': createProgram(gl, VERTEX_SRC, REPLACE_COLOR_SRC),
      'selective-color': createProgram(gl, VERTEX_SRC, SELECTIVE_COLOR_SRC),
      'black-white': createProgram(gl, VERTEX_SRC, BLACK_WHITE_SRC),
      invert: createProgram(gl, VERTEX_SRC, INVERT_SRC),
      threshold: createProgram(gl, VERTEX_SRC, THRESHOLD_SRC),
      posterize: createProgram(gl, VERTEX_SRC, POSTERIZE_SRC),
      levels: createProgram(gl, VERTEX_SRC, LEVELS_SRC),
      'chromatic-aberration': createProgram(gl, VERTEX_SRC, CHROMATIC_SRC),
      halftone: createProgram(gl, VERTEX_SRC, HALFTONE_SRC),
      tone: createProgram(gl, VERTEX_SRC, TONE_SRC),
      glitch: createProgram(gl, VERTEX_SRC, GLITCH_SRC),
      'bloom-bright': createProgram(gl, VERTEX_SRC, BLOOM_BRIGHT_SRC),
      'bloom-combine': createProgram(gl, VERTEX_SRC, BLOOM_COMBINE_SRC),
      noise: createProgram(gl, VERTEX_SRC, NOISE_SRC),
      blur: createProgram(gl, VERTEX_SRC, BLUR_SRC),
      mix: createProgram(gl, VERTEX_SRC, MIX_SRC),
      sharpen: createProgram(gl, VERTEX_SRC, SHARPEN_SRC),
      'line-art': createProgram(gl, VERTEX_SRC, LINE_ART_SRC),
      lum: createProgram(gl, VERTEX_SRC, LUM_SRC),
      xdog: createProgram(gl, VERTEX_SRC, XDOG_SRC),
      clouds: createProgram(gl, VERTEX_SRC, CLOUDS_SRC),
    };
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');
    this.vao = vao;
  }

  apply(
    kind: AdjustmentKind,
    params: AdjustmentParams,
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    mask: WebGLTexture | null,
    /**
     * Extra context only DPI-relative kinds need. `dpi` sizes a screentone cell
     * (`dpi / lpi`). `viewScale` is screen px per doc px, which lets a tone
     * decide whether its dots are still resolvable; **0 means "real output"**
     * and disables the preview's moiré flattening, because that deliberately
     * misreports the dots as flat grey. Export must always leave it 0.
     */
    ctx?: { dpi?: number; viewScale?: number },
  ): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);

    switch (kind) {
      case 'gaussian-blur':
        this.ensureScratch(doc);
        this.runBlur(src, this.scratchAFbo!, doc, [1 / doc.width, 0], params.radius ?? 0);
        this.runBlur(this.scratchA!, this.scratchBFbo!, doc, [0, 1 / doc.height], params.radius ?? 0);
        this.runMix(src, this.scratchB!, dstFbo, doc, mask);
        break;
      case 'motion-blur': {
        this.ensureScratch(doc);
        const ang = ((params.angle ?? 0) * Math.PI) / 180;
        const dir: [number, number] = [Math.cos(ang) / doc.width, Math.sin(ang) / doc.height];
        this.runBlur(src, this.scratchAFbo!, doc, dir, params.distance ?? 0);
        this.runMix(src, this.scratchA!, dstFbo, doc, mask);
        break;
      }
      case 'sharpen':
        this.ensureScratch(doc);
        this.runBlur(src, this.scratchAFbo!, doc, [1 / doc.width, 0], 2);
        this.runBlur(this.scratchA!, this.scratchBFbo!, doc, [0, 1 / doc.height], 2);
        this.runSharpen(src, this.scratchB!, dstFbo, doc, params.amount ?? 0, mask);
        break;
      case 'bloom':
        this.runBloom(src, dstFbo, doc, params, mask);
        break;
      case 'curves':
        this.runCurves(src, dstFbo, doc, params, params.curveMode ?? 'smooth', mask);
        break;
      case 'line-art':
        if (params.lineMode === 'xdog') this.runXDoG(src, dstFbo, doc, params);
        else this.runLineArt(src, dstFbo, doc, params);
        break;
      case 'clouds':
      case 'fog':
      case 'smoke':
      case 'nebula':
        this.runClouds(dstFbo, doc, params, mask, 0);
        break;
      case 'starfield':
        this.runClouds(dstFbo, doc, params, mask, 1);
        break;
      default:
        this.runColor(kind, params, src, dstFbo, doc, mask, ctx);
    }

    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private runColor(
    kind: AdjustmentKind,
    params: AdjustmentParams,
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    mask: WebGLTexture | null,
    ctx?: { dpi?: number; viewScale?: number },
  ): void {
    const gl = this.gl;
    const program = this.programs[kind];
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    this.bindMask(program, mask, src);
    const u = (name: string) => gl.getUniformLocation(program, name);
    if (kind === 'brightness-contrast') {
      gl.uniform1f(u('u_brightness'), params.brightness ?? 0);
      gl.uniform1f(u('u_contrast'), params.contrast ?? 0);
    } else if (kind === 'hue-saturation') {
      gl.uniform1f(u('u_hue'), (params.hue ?? 0) / 360);
      gl.uniform1f(u('u_saturation'), params.saturation ?? 0);
      gl.uniform1f(u('u_value'), params.brightness ?? 0);
    } else if (kind === 'color-balance') {
      gl.uniform1f(u('u_cr'), params.cyanRed ?? 0);
      gl.uniform1f(u('u_mg'), params.magentaGreen ?? 0);
      gl.uniform1f(u('u_yb'), params.yellowBlue ?? 0);
    } else if (kind === 'gradient-map') {
      this.uploadGradient(gradientStopsOf(params));
      this.bindTex(program, 'u_grad', this.gradTexture!, 3);
    } else if (kind === 'color-to-alpha') {
      const t = params.target ?? [1, 1, 1];
      gl.uniform3f(u('u_target'), t[0], t[1], t[2]);
      gl.uniform1f(u('u_threshold'), params.threshold ?? 0);
    } else if (kind === 'replace-color') {
      const t = params.target ?? [1, 1, 1];
      const rep = params.replace ?? [0.2, 0.45, 1];
      gl.uniform3f(u('u_target'), t[0], t[1], t[2]);
      gl.uniform3f(u('u_replace'), rep[0], rep[1], rep[2]);
      gl.uniform1f(u('u_threshold'), params.threshold ?? 0.3);
    } else if (kind === 'selective-color') {
      // Disabled rows are dropped here, so the shader needs no enabled flag.
      const samples = (params.colorSamples ?? [])
        .filter((c) => c.enabled !== false)
        .slice(0, MAX_COLOR_SAMPLES);
      const targets = new Float32Array(MAX_COLOR_SAMPLES * 3);
      const deltas = new Float32Array(MAX_COLOR_SAMPLES * 3);
      const ranges = new Float32Array(MAX_COLOR_SAMPLES * 2);
      samples.forEach((c, i) => {
        // Targets go up as HSV with hue in *turns* — the shader never converts.
        const hsv = rgb01ToHsv(c.target[0], c.target[1], c.target[2]);
        targets[i * 3] = hsv.h / 360;
        targets[i * 3 + 1] = hsv.s;
        targets[i * 3 + 2] = hsv.v;
        deltas[i * 3] = c.dh / 360;
        deltas[i * 3 + 1] = c.ds;
        deltas[i * 3 + 2] = c.dv;
        ranges[i * 2] = c.reach;
        ranges[i * 2 + 1] = c.falloff;
      });
      gl.uniform3fv(u('u_scTarget'), targets);
      gl.uniform3fv(u('u_scDelta'), deltas);
      gl.uniform2fv(u('u_scRange'), ranges);
      gl.uniform1i(u('u_scCount'), samples.length);
      gl.uniform1f(u('u_showRange'), params.showRange ? 1 : 0);
    } else if (kind === 'noise') {
      gl.uniform1f(u('u_amount'), params.amount ?? 0);
      gl.uniform1f(u('u_mono'), params.mono ? 1 : 0);
      gl.uniform1f(u('u_seed'), 17.0);
    } else if (kind === 'black-white') {
      gl.uniform1f(u('u_amount'), params.amount ?? 1);
    } else if (kind === 'threshold') {
      gl.uniform1f(u('u_threshold'), params.threshold ?? 0.5);
    } else if (kind === 'posterize') {
      gl.uniform1f(u('u_levels'), params.levels ?? 4);
    } else if (kind === 'levels') {
      gl.uniform1f(u('u_inBlack'), params.inBlack ?? 0);
      gl.uniform1f(u('u_inWhite'), params.inWhite ?? 1);
      gl.uniform1f(u('u_gamma'), params.gamma ?? 1);
      gl.uniform1f(u('u_outBlack'), params.outBlack ?? 0);
      gl.uniform1f(u('u_outWhite'), params.outWhite ?? 1);
    } else if (kind === 'chromatic-aberration') {
      gl.uniform1f(u('u_amount'), params.amount ?? 0);
    } else if (kind === 'halftone') {
      gl.uniform2f(u('u_size'), doc.width, doc.height);
      gl.uniform1f(u('u_scale'), Math.max(2, params.cellSize ?? 6));
      gl.uniform1f(u('u_angle'), ((params.angle ?? 15) * Math.PI) / 180);
      gl.uniform1f(u('u_color'), params.mono ? 0 : 1);
    } else if (kind === 'tone') {
      const dpi = ctx?.dpi && ctx.dpi > 0 ? ctx.dpi : ENGINE_DEFAULT_DPI;
      const lpi = Math.max(5, params.lpi ?? 60);
      gl.uniform2f(u('u_size'), doc.width, doc.height);
      // The whole reason LPI is the control: a tone sheet is sold by frequency,
      // and the cell that realises it depends on the document's resolution.
      gl.uniform1f(u('u_cell'), Math.max(1, dpi / lpi));
      gl.uniform1f(u('u_angle'), ((params.angle ?? 15) * Math.PI) / 180);
      gl.uniform1f(u('u_shape'), TONE_SHAPE_INDEX[params.toneShape ?? 'dot']);
      const density = params.toneDensity ?? 'flat';
      gl.uniform1f(u('u_density'), density === 'luminance' ? 2 : density === 'gradient' ? 1 : 0);
      gl.uniform1f(u('u_level'), Math.max(0, Math.min(1, params.toneLevel ?? 0.5)));
      gl.uniform1f(u('u_levelEnd'), Math.max(0, Math.min(1, params.toneLevelEnd ?? 0)));
      gl.uniform1f(u('u_gradAngle'), ((params.toneGradientAngle ?? 0) * Math.PI) / 180);
      gl.uniform1f(u('u_hard'), params.hardDots ? 1 : 0);
      gl.uniform1f(u('u_viewScale'), Math.max(0, ctx?.viewScale ?? 0));
      const ink = params.target ?? [0, 0, 0];
      gl.uniform3f(u('u_ink'), ink[0], ink[1], ink[2]);
    } else if (kind === 'glitch') {
      gl.uniform1f(u('u_amount'), params.amount ?? 0);
      gl.uniform1f(u('u_seed'), 23.0);
    }
    // Scene-linear docs: run the colour op in perceptual sRGB so it matches 8-bit.
    gl.uniform1f(u('u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  /** 1×1 white, lazily created — a bound fallback for samplers we don't use
   *  (the clouds generator has no source texture). */
  private white1?: WebGLTexture;
  private whiteTex(): WebGLTexture {
    if (!this.white1) {
      const gl = this.gl;
      const t = createTexture(gl, 1, 1);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.white1 = t;
    }
    return this.white1;
  }

  /** Procedural clouds (fBm) — synthesize into `dstFbo`, selection-masked. No
   *  source read. Premultiplied output; the caller composites onto the layer. */
  private runClouds(dstFbo: WebGLFramebuffer, doc: Size, params: AdjustmentParams, mask: WebGLTexture | null, mode: 0 | 1): void {
    const gl = this.gl;
    const program = this.programs.clouds;
    gl.useProgram(program);
    this.bindMask(program, mask, this.whiteTex());
    const u = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1f(u('u_mode'), mode);
    gl.uniform2f(u('u_res'), doc.width, doc.height);
    gl.uniform1f(u('u_scale'), Math.max(1, params.genScale ?? 220));
    gl.uniform1f(u('u_octaves'), params.genDetail ?? 5);
    gl.uniform1f(u('u_density'), params.genDensity ?? 0.5);
    gl.uniform1f(u('u_softness'), params.genSoftness ?? 0.5);
    gl.uniform1f(u('u_warp'), params.genWarp ?? 0.25);
    const a = params.genColorA ?? [1, 1, 1];
    const b = params.genColorB ?? [1, 1, 1];
    gl.uniform3f(u('u_colA'), a[0], a[1], a[2]);
    gl.uniform3f(u('u_colB'), b[0], b[1], b[2]);
    gl.uniform1f(u('u_seed'), params.genSeed ?? 1);
    this.drawTo(dstFbo, doc);
  }

  private runLineArt(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    params: AdjustmentParams,
  ): void {
    const gl = this.gl;
    const program = this.programs['line-art'];
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    const u = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform2f(u('u_texel'), 1 / doc.width, 1 / doc.height);
    gl.uniform1f(u('u_thickness'), params.radius ?? 1);
    gl.uniform1f(u('u_threshold'), params.threshold ?? 0.12);
    gl.uniform1f(u('u_strength'), 1 + (params.amount ?? 0.5) * 4);
    gl.uniform1f(u('u_invert'), params.mono ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  /** Inky line art via XDoG: luminance → two Gaussian blurs (σ, k·σ) → soft
   *  Difference-of-Gaussians threshold. Output: lines on a transparent layer. */
  private runXDoG(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    params: AdjustmentParams,
  ): void {
    const gl = this.gl;
    this.ensureScratch(doc);
    this.ensureXDoGBuffers(doc);

    // 1. luminance pre-pass.
    gl.useProgram(this.programs.lum);
    this.bindTex(this.programs.lum, 'u_src', src, 0);
    this.drawTo(this.lumFbo!, doc);

    // 2. two separable Gaussian blurs of the luminance (σ and k·σ).
    const sigma = Math.max(0.8, params.radius ?? 2);
    const k = 1.6;
    this.runBlur(this.lumTex!, this.scratchAFbo!, doc, [1 / doc.width, 0], sigma);
    this.runBlur(this.scratchA!, this.g1Fbo!, doc, [0, 1 / doc.height], sigma);
    this.runBlur(this.lumTex!, this.scratchAFbo!, doc, [1 / doc.width, 0], sigma * k);
    this.runBlur(this.scratchA!, this.g2Fbo!, doc, [0, 1 / doc.height], sigma * k);

    // 3. XDoG combine. threshold→eps (centred), strength→phi (line crispness).
    const program = this.programs.xdog;
    gl.useProgram(program);
    this.bindTex(program, 'u_g1', this.g1Tex!, 0);
    this.bindTex(program, 'u_g2', this.g2Tex!, 1);
    const u = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1f(u('u_tau'), 0.985);
    gl.uniform1f(u('u_eps'), ((params.threshold ?? 0.5) - 0.5) * 0.2);
    gl.uniform1f(u('u_phi'), 5 + (params.amount ?? 0.5) * 60);
    gl.uniform1f(u('u_invert'), params.mono ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  private ensureXDoGBuffers(doc: Size): void {
    if (this.xdogSize?.width === doc.width && this.xdogSize.height === doc.height) return;
    this.disposeXDoGBuffers();
    const gl = this.gl;
    this.lumTex = createTexture(gl, doc.width, doc.height);
    this.lumFbo = createFramebuffer(gl, this.lumTex);
    this.g1Tex = createTexture(gl, doc.width, doc.height);
    this.g1Fbo = createFramebuffer(gl, this.g1Tex);
    this.g2Tex = createTexture(gl, doc.width, doc.height);
    this.g2Fbo = createFramebuffer(gl, this.g2Tex);
    this.xdogSize = { width: doc.width, height: doc.height };
  }

  private disposeXDoGBuffers(): void {
    const gl = this.gl;
    if (this.lumFbo) gl.deleteFramebuffer(this.lumFbo);
    if (this.lumTex) gl.deleteTexture(this.lumTex);
    if (this.g1Fbo) gl.deleteFramebuffer(this.g1Fbo);
    if (this.g1Tex) gl.deleteTexture(this.g1Tex);
    if (this.g2Fbo) gl.deleteFramebuffer(this.g2Fbo);
    if (this.g2Tex) gl.deleteTexture(this.g2Tex);
    this.lumTex = this.g1Tex = this.g2Tex = null;
    this.lumFbo = this.g1Fbo = this.g2Fbo = null;
    this.xdogSize = null;
  }

  private runCurves(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    params: AdjustmentParams,
    mode: CurveInterp,
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    this.uploadLut(params, mode);
    const program = this.programs.curves;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    this.bindMask(program, mask, src);
    this.bindTex(program, 'u_lut', this.lutTexture!, 3);
    gl.uniform1f(gl.getUniformLocation(program, 'u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  private runSharpen(
    src: WebGLTexture,
    blur: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    amount: number,
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    const program = this.programs.sharpen;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    this.bindMask(program, mask, src);
    this.bindTex(program, 'u_blur', blur, 2);
    gl.uniform1f(gl.getUniformLocation(program, 'u_amount'), amount);
    this.drawTo(dstFbo, doc);
  }

  /** Bloom: bright-pass → separable blur → screen the glow back over the source. */
  private runBloom(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    params: AdjustmentParams,
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    this.ensureScratch(doc);
    // 1. Bright-pass into scratchA.
    const bright = this.programs['bloom-bright'];
    gl.useProgram(bright);
    this.bindTex(bright, 'u_src', src, 0);
    gl.uniform1f(gl.getUniformLocation(bright, 'u_threshold'), params.threshold ?? 0.6);
    this.drawTo(this.scratchAFbo!, doc);
    // 2. Separable Gaussian blur (scratchA → scratchB → scratchA).
    const radius = params.radius ?? 15;
    this.runBlur(this.scratchA!, this.scratchBFbo!, doc, [1 / doc.width, 0], radius);
    this.runBlur(this.scratchB!, this.scratchAFbo!, doc, [0, 1 / doc.height], radius);
    // 3. Screen the blurred glow back over the source.
    const combine = this.programs['bloom-combine'];
    gl.useProgram(combine);
    this.bindTex(combine, 'u_src', src, 0);
    this.bindMask(combine, mask, src);
    this.bindTex(combine, 'u_bloom', this.scratchA!, 2);
    gl.uniform1f(gl.getUniformLocation(combine, 'u_intensity'), params.amount ?? 0.5);
    gl.uniform1f(gl.getUniformLocation(combine, 'u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  private runMix(
    src: WebGLTexture,
    other: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    const program = this.programs.mix;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    this.bindMask(program, mask, src);
    this.bindTex(program, 'u_other', other, 2);
    this.drawTo(dstFbo, doc);
  }

  private runBlur(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    dir: [number, number],
    radius: number,
  ): void {
    const gl = this.gl;
    const program = this.programs.blur;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    gl.uniform2f(gl.getUniformLocation(program, 'u_dir'), dir[0], dir[1]);
    gl.uniform1f(gl.getUniformLocation(program, 'u_radius'), radius);
    this.drawTo(dstFbo, doc);
  }

  private uploadLut(params: AdjustmentParams, mode: CurveInterp = 'smooth'): void {
    const gl = this.gl;
    if (!this.lutTexture) {
      this.lutTexture = createTexture(gl, 256, 1);
    }
    // RGBA LUT: each channel maps value → curveChannel(curveMaster(value)), so
    // the composite (RGB) curve applies to all channels and the per-channel
    // curve refines that channel. An absent channel curve is identity, so the
    // LUT collapses to the master curve in all three — the legacy behaviour.
    const master = params.curve ?? LINEAR_CURVE;
    const chans = [params.curveR, params.curveG, params.curveB];
    const bytes = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const m = evalCurve(master, i / 255, mode);
      for (let c = 0; c < 3; c++) {
        const ch = chans[c];
        const v = ch && ch.length >= 2 ? evalCurve(ch, m, mode) : m;
        bytes[i * 4 + c] = Math.round(Math.min(1, Math.max(0, v)) * 255);
      }
      bytes[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.lutTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Build/upload the 256×1 RGB gradient LUT from the stops (sampled by luminance). */
  private uploadGradient(stops: GradientStop[]): void {
    const gl = this.gl;
    if (!this.gradTexture) this.gradTexture = createTexture(gl, 256, 1);
    const sorted = [...stops].sort((a, b) => a.pos - b.pos);
    const bytes = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const c = sampleGradient(sorted, i / 255);
      bytes[i * 4] = Math.round(c[0] * 255);
      bytes[i * 4 + 1] = Math.round(c[1] * 255);
      bytes[i * 4 + 2] = Math.round(c[2] * 255);
      bytes[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.gradTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private bindTex(program: WebGLProgram, name: string, tex: WebGLTexture, unit: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  }

  private bindMask(program: WebGLProgram, mask: WebGLTexture | null, fallback: WebGLTexture): void {
    const gl = this.gl;
    gl.uniform1f(gl.getUniformLocation(program, 'u_maskMode'), mask ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mask ?? fallback);
    gl.uniform1i(gl.getUniformLocation(program, 'u_mask'), 1);
  }

  private drawTo(fbo: WebGLFramebuffer, doc: Size): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private ensureScratch(doc: Size): void {
    if (this.scratchSize?.width === doc.width && this.scratchSize.height === doc.height) return;
    const gl = this.gl;
    this.disposeScratch();
    this.scratchA = createTexture(gl, doc.width, doc.height);
    this.scratchAFbo = createFramebuffer(gl, this.scratchA);
    this.scratchB = createTexture(gl, doc.width, doc.height);
    this.scratchBFbo = createFramebuffer(gl, this.scratchB);
    this.scratchSize = { width: doc.width, height: doc.height };
  }

  private disposeScratch(): void {
    const gl = this.gl;
    if (this.scratchAFbo) gl.deleteFramebuffer(this.scratchAFbo);
    if (this.scratchA) gl.deleteTexture(this.scratchA);
    if (this.scratchBFbo) gl.deleteFramebuffer(this.scratchBFbo);
    if (this.scratchB) gl.deleteTexture(this.scratchB);
    this.scratchA = this.scratchB = null;
    this.scratchAFbo = this.scratchBFbo = null;
    this.scratchSize = null;
  }

  dispose(): void {
    const gl = this.gl;
    for (const p of Object.values(this.programs)) gl.deleteProgram(p);
    gl.deleteVertexArray(this.vao);
    if (this.lutTexture) gl.deleteTexture(this.lutTexture);
    if (this.gradTexture) gl.deleteTexture(this.gradTexture);
    this.disposeScratch();
    this.disposeXDoGBuffers();
  }
}
