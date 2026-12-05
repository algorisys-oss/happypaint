import { createFramebuffer, createProgram, createTexture, isFloatColor } from '../renderer/gl-utils';
import type { CurvePoint, CurveInterp } from '../brush/dynamics';
import { evalCurve } from '../brush/dynamics';
import { rgb01ToHsv, rgbToLinear, SRGB_GLSL } from '../color/color';
import { MAX_COLOR_SAMPLES, SELECTIVE_COLOR_GLSL, type ColorSample } from './selective-color';
import type { Size } from '../../utils/coords';
import { parseLut, type Lut3D, type LutFormat } from './lut3d';
import { ENGINE_DEFAULT_DPI } from '../document';
import { reverseStops, type GradientShape, type ResolvedStop } from '../../utils/gradient';
import { patternPixels, type PatternId } from '../../utils/patterns';
import { GRADIENT_RAMP_GLSL, shapeUniform, uploadGradientLut } from '../renderer/gradient-ramp';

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
  // Photoshop's remaining colour adjustments (docs/psd-parity-spec.md phase 3).
  | 'exposure'
  | 'vibrance'
  | 'photo-filter'
  | 'channel-mixer'
  | 'cmyk-selective-color'
  | 'color-lookup'
  | 'gaussian-blur'
  | 'motion-blur'
  | 'sharpen'
  | 'noise'
  | 'bloom'
  | 'chromatic-aberration'
  | 'halftone'
  | 'tone'
  | 'glitch'
  | 'radial-blur'
  | 'twirl'
  | 'pinch'
  | 'ripple'
  | 'polar-coordinates'
  | 'mosaic'
  | 'crystallize'
  | 'emboss'
  | 'oil-paint'
  | 'wind'
  | 'tilt-shift'
  | 'iris-blur'
  | 'field-blur'
  | 'spin-blur'
  | 'light-rays'
  | 'lens-flare'
  | 'line-art'
  | 'clouds'
  | 'fog'
  | 'smoke'
  | 'nebula'
  | 'starfield'
  | 'lightning'
  // Fill layers (Photoshop's New Fill Layer): a layer that IS a picture, not a
  // filter. Never a destructive adjustment or a smart filter (see isFillKind).
  | 'gradient-fill'
  | 'solid-fill'
  | 'pattern-fill';

/**
 * Is this a kind this build can render? A file saved by a newer version may
 * carry one it can't; every known kind has defaults (the switch is
 * exhaustive), so an unknown one is exactly a kind with none.
 */
export function isKnownAdjustmentKind(kind: string | undefined): kind is AdjustmentKind {
  if (!kind) return false;
  try {
    return defaultParams(kind as AdjustmentKind) !== undefined;
  } catch {
    return false;
  }
}

/** Fill-layer kinds: generated content that composites like paint (they do
 *  not read or tint the layers below, they cover them). */
export function isFillKind(kind: AdjustmentKind | undefined): boolean {
  return kind === 'gradient-fill' || kind === 'solid-fill' || kind === 'pattern-fill';
}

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
    case 'lens-flare':
    case 'gradient-fill':
    case 'solid-fill':
    case 'pattern-fill':
      return false; // generated, never filtered: the source is not read
    case 'tone':
      // Flat and gradient tones are pure pattern — only "tonalize" reads the
      // art's luminance, so only it needs the backdrop blit.
      return (params.toneDensity ?? 'flat') === 'luminance';
    default:
      return true;
  }
}

/** A Field Blur pin: where (doc fractions) and how much blur (doc px). */
export interface BlurPin {
  x: number;
  y: number;
  blur: number;
}

/** Field Blur takes at most this many pins (a uniform array in the shader). */
export const MAX_BLUR_PINS = 8;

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
  /**
   * Hue/Saturation's Brightness math (v0.241.12). true: Photoshop's
   * Lightness — toward white above 0, toward black below. Absent: the math
   * every layer saved before used (the HSV value scaled, clipped at 1), kept
   * so an update never changes how an existing drawing looks. New layers and
   * PSD imports get 'mix'; the panel offers to move an old layer over.
   */
  hsMixLight?: boolean;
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
  // exposure (Photoshop): stops, offset (-0.5..0.5), gamma correction (0.01..9.99)
  exposure?: number;
  expOffset?: number;
  expGamma?: number;
  // vibrance (Photoshop): both -1..1
  vibrance?: number;
  vibSaturation?: number;
  // photo-filter: filter colour (straight RGB 0..1), density 0..1
  filterColor?: [number, number, number];
  filterDensity?: number;
  /** photo-filter · color-balance: keep the original luminosity. */
  preserveLum?: boolean;
  // channel-mixer: output channel from R/G/B (−2..2) + constant (−2..2);
  // monochrome uses the grey row for all three channels.
  mixRR?: number; mixRG?: number; mixRB?: number; mixRC?: number;
  mixGR?: number; mixGG?: number; mixGB?: number; mixGC?: number;
  mixBR?: number; mixBG?: number; mixBB?: number; mixBC?: number;
  mixMono?: boolean;
  mixKR?: number; mixKG?: number; mixKB?: number; mixKC?: number;
  // color-balance (-1..1 each): these three are the midtones…
  cyanRed?: number;
  magentaGreen?: number;
  yellowBlue?: number;
  // …and the shadows and highlights, Photoshop's other two tone ranges.
  cbShadowCR?: number; cbShadowMG?: number; cbShadowYB?: number;
  cbHighCR?: number; cbHighMG?: number; cbHighYB?: number;
  // color-lookup (Photoshop's Color Lookup): the 3D LUT file as loaded —
  // kept as its text so it is written back unchanged — and, from a PSD, the
  // fields Photoshop stored beside it.
  lut?: { format: LutFormat; name: string; text: string };
  lutPsd?: { dither?: boolean; dataOrder?: 'rgb' | 'bgr'; tableOrder?: 'rgb' | 'bgr' };
  // cmyk-selective-color (Photoshop's Selective Color): C, M, Y, K (-1..1)
  // for each of SC_RANGES in order, flattened (36 numbers).
  scCmyk?: number[];
  scMethod?: 'relative' | 'absolute';
  // black-white (Photoshop): how light each hue turns, as a fraction (0.4 =
  // 40%, -2..3); then an optional tint at the grey's luminosity.
  bwReds?: number; bwYellows?: number; bwGreens?: number;
  bwCyans?: number; bwBlues?: number; bwMagentas?: number;
  bwTint?: boolean;
  bwTintColor?: [number, number, number];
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
  angle?: number; // motion-blur · twirl · ripple · emboss light · wind, degrees
  distance?: number; // motion-blur, doc px (0..50) · emboss height · wind length
  amount?: number; // sharpen / noise / line-art strength · black-white mix, 0..1 · pinch -1..1
  levels?: number; // posterize: tones per channel (2..255)
  // levels adjustment (all 0..1 except gamma 0.1..~3)
  inBlack?: number;
  inWhite?: number;
  gamma?: number;
  outBlack?: number;
  outWhite?: number;
  cellSize?: number; // halftone dot cell · mosaic tile · crystallize cell, doc px
  // ── Distort / Blur-with-a-centre (artist feedback round 18) ──
  // Centres are document FRACTIONS (0..1, y down), so a saved adjustment layer
  // keeps its focal point when the canvas is resized.
  centerX?: number;
  centerY?: number;
  /** radial-blur: rotate around the centre, or streak toward it. */
  radialMode?: 'spin' | 'zoom';
  /** twirl · pinch: reach of the effect, as a fraction of half the shorter side. */
  extent?: number;
  /** ripple: wave height and length, doc px. `angle` turns the wave. */
  amplitude?: number;
  wavelength?: number;
  /** polar-coordinates: Photoshop's two directions. */
  polarMode?: 'to-polar' | 'to-rect';
  // ── Blur Gallery (round 18, batch 2). `radius` is the full blur, doc px. ──
  /** tilt-shift: half-width of the sharp band and the transition beyond it,
   *  as fractions of the shorter side. `angle` turns the band. */
  focusSize?: number;
  falloffSize?: number;
  /** iris-blur: `extent` is the ellipse's x radius (fraction of half the
   *  shorter side), `aspect` its y/x ratio, `focus` the sharp core as a
   *  fraction of the ellipse (0..0.95). */
  aspect?: number;
  focus?: number;
  /** field-blur: blur pins, positions as doc fractions, `blur` in doc px. */
  pins?: BlurPin[];
  /** Light Bokeh (tilt / iris / field): 0 = a plain Gaussian; up to 1, bright
   *  spots in the blur bloom into lens discs. `bokehRange` is the luminance
   *  they start at. */
  bokeh?: number;
  bokehRange?: number;
  /** spin-blur: the arc swept inside the ellipse, degrees. The ellipse reuses
   *  iris-blur's `extent` / `aspect` / `angle`, with `focus` as where the
   *  spin starts to feather out toward the rim. */
  spin?: number;
  // ── Render (light-rays · lens-flare). `centerX/Y` is the light source. ──
  /** Light / flare colour, straight RGB 0..1. */
  tint?: [number, number, number];
  /** lens-flare: add the long horizontal (anamorphic) streak. */
  flareStreak?: boolean;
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
  genSeed?: number;    // reproducible seed (also Glitch's tear pattern; unset = 23 there)
  // glitch (v0.241.1): tear direction, band count, RGB split 0..1 (unset = 0.4 × amount)
  glitchDir?: 'horizontal' | 'vertical';
  glitchBands?: number;
  glitchSplit?: number;
  // lightning (branching bolt, drawn on a 2D canvas):
  lgtStartX?: number;  // 0..1 doc fraction (bolt starts at top)
  lgtEndX?: number;    // 0..1 doc fraction (bolt ends at bottom)
  lgtJag?: number;     // 0..1 jaggedness
  lgtBranch?: number;  // 0..1 branchiness
  lgtGlow?: number;    // 0..1 glow radius
  lgtWidth?: number;   // core width, doc px
  // gradient-fill (v0.188.0): the Gradient tool's model, frozen into the layer.
  gradShape?: GradientShape;
  /** Stops with their colours resolved (a fill layer doesn't follow the
   *  swatches, as in Photoshop). Midpoints carried as on the tool. */
  fillStops?: ResolvedStop[];
  /** Start / end of the ramp, doc fractions (stretch with the canvas, like
   *  every other positional param). */
  gradAX?: number;
  gradAY?: number;
  gradBX?: number;
  gradBY?: number;
  gradReverse?: boolean;
  // solid-fill (v0.191.0): one colour, sRGB 0..1.
  fillColor?: [number, number, number];
  // pattern-fill (v0.191.0). A built-in pattern (recoloured with A/B) or an
  // imported image (a PNG data URL, at most 512 px a side, stored right here
  // so the document carries it everywhere params go).
  patternId?: PatternId;
  patternImage?: string;
  patternColorA?: [number, number, number];
  patternColorB?: [number, number, number];
  /** 1 = 100% (one tile = PATTERN_TILE px, or the image's own size). */
  patternScale?: number;
  /** Degrees, counter-clockwise on screen. */
  patternAngle?: number;
  /** Tiling origin, doc fractions (the on-canvas handle). */
  patternOffX?: number;
  patternOffY?: number;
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

/** Photoshop's Selective Color ranges, in its (and the file's) order. */
export const SC_RANGES = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas', 'whites', 'neutrals', 'blacks'] as const;
export type ScRange = (typeof SC_RANGES)[number];

/** Photoshop's Black & White "Default" weights (percent / 100). */
export const BW_DEFAULT_WEIGHTS = {
  bwReds: 0.4, bwYellows: 0.6, bwGreens: 0.4, bwCyans: 0.6, bwBlues: 0.2, bwMagentas: 0.8,
};

export function defaultParams(kind: AdjustmentKind): AdjustmentParams {
  switch (kind) {
    case 'brightness-contrast':
      return { brightness: 0, contrast: 0 };
    case 'hue-saturation':
      return { hue: 0, saturation: 0, brightness: 0, hsMixLight: true };
    case 'black-white':
      // Photoshop's Default preset; the tint is its default sepia.
      return { amount: 1, ...BW_DEFAULT_WEIGHTS, bwTint: false, bwTintColor: [225 / 255, 211 / 255, 179 / 255] };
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
      return {
        cyanRed: 0, magentaGreen: 0, yellowBlue: 0,
        cbShadowCR: 0, cbShadowMG: 0, cbShadowYB: 0,
        cbHighCR: 0, cbHighMG: 0, cbHighYB: 0,
        preserveLum: true,
      };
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
    case 'exposure':
      return { exposure: 0, expOffset: 0, expGamma: 1 };
    case 'vibrance':
      return { vibrance: 0, vibSaturation: 0 };
    case 'photo-filter':
      // Photoshop's default: Warming Filter (85), 25% density, luminosity kept.
      return { filterColor: [236 / 255, 138 / 255, 0], filterDensity: 0.25, preserveLum: true };
    case 'cmyk-selective-color':
      return { scCmyk: new Array(SC_RANGES.length * 4).fill(0), scMethod: 'relative' };
    case 'color-lookup':
      return {};
    case 'channel-mixer':
      return {
        mixRR: 1, mixRG: 0, mixRB: 0, mixRC: 0,
        mixGR: 0, mixGG: 1, mixGB: 0, mixGC: 0,
        mixBR: 0, mixBG: 0, mixBB: 1, mixBC: 0,
        mixMono: false, mixKR: 0.4, mixKG: 0.4, mixKB: 0.2, mixKC: 0,
      };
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
    // Round 18's filters open SHOWING their effect: picking Twirl from a menu
    // and seeing nothing happen reads as broken.
    case 'radial-blur':
      return { radialMode: 'zoom', amount: 0.3, centerX: 0.5, centerY: 0.5 };
    case 'twirl':
      return { angle: 90, extent: 0.8, centerX: 0.5, centerY: 0.5 };
    case 'pinch':
      return { amount: 0.5, extent: 0.8, centerX: 0.5, centerY: 0.5 };
    case 'ripple':
      return { amplitude: 8, wavelength: 60, angle: 0 };
    case 'polar-coordinates':
      return { polarMode: 'to-polar', centerX: 0.5, centerY: 0.5 };
    case 'mosaic':
      return { cellSize: 16 };
    case 'crystallize':
      return { cellSize: 20 };
    case 'emboss':
      return { angle: 135, distance: 3, amount: 0.5, mono: true };
    case 'oil-paint':
      return { radius: 8, amount: 0.5 };
    case 'wind':
      return { angle: 0, distance: 40, amount: 0.6 };
    case 'tilt-shift':
      return { centerX: 0.5, centerY: 0.5, angle: 0, focusSize: 0.1, falloffSize: 0.2, radius: 20 };
    case 'iris-blur':
      return { centerX: 0.5, centerY: 0.5, extent: 0.6, aspect: 0.7, angle: 0, focus: 0.5, radius: 20 };
    case 'spin-blur':
      return { centerX: 0.5, centerY: 0.5, extent: 0.4, aspect: 1, angle: 0, focus: 0.8, spin: 30 };
    case 'field-blur':
      // Photoshop's environment use: a sharp foreground, a soft distance.
      return { pins: [{ x: 0.5, y: 0.75, blur: 0 }, { x: 0.5, y: 0.2, blur: 20 }] };
    case 'light-rays':
      return { centerX: 0.5, centerY: 0.3, threshold: 0.6, amount: 0.6, extent: 0.5, tint: [1, 0.96, 0.88] };
    case 'lens-flare':
      return { centerX: 0.3, centerY: 0.3, amount: 0.8, extent: 0.5, tint: [1, 0.9, 0.75], flareStreak: true };
    case 'solid-fill':
      // The UI seeds it from the foreground colour; this is the fallback.
      return { fillColor: [0, 0, 0] };
    case 'pattern-fill':
      // The UI seeds colours from the foreground / background swatches.
      return {
        patternId: 'checker', patternColorA: [0, 0, 0], patternColorB: [1, 1, 1],
        // Tiling starts at the canvas centre: its handle is then in plain
        // sight (at the corner it sat under the rulers, hard to grab).
        patternScale: 1, patternAngle: 0, patternOffX: 0.5, patternOffY: 0.5,
      };
    case 'gradient-fill':
      // Top to bottom, black to white. The UI seeds a new fill layer from the
      // Gradient tool's current stops and shape instead; this is the fallback.
      return {
        gradShape: 'linear',
        fillStops: [
          { pos: 0, color: [0, 0, 0], opacity: 1 },
          { pos: 1, color: [1, 1, 1], opacity: 1 },
        ],
        gradAX: 0.5, gradAY: 0, gradBX: 0.5, gradBY: 1, gradReverse: false,
      };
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

/** Field Blur's strongest pin — the blur its deepest level is built at. */
export function fieldBlurMax(p: AdjustmentParams): number {
  return Math.max(0, ...(p.pins ?? []).slice(0, MAX_BLUR_PINS).map((q) => q.blur));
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
      return [p.cyanRed, p.magentaGreen, p.yellowBlue, p.cbShadowCR, p.cbShadowMG, p.cbShadowYB, p.cbHighCR, p.cbHighMG, p.cbHighYB]
        .every((v) => (v ?? 0) === 0);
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
    case 'exposure':
      return (p.exposure ?? 0) === 0 && (p.expOffset ?? 0) === 0 && (p.expGamma ?? 1) === 1;
    case 'vibrance':
      return (p.vibrance ?? 0) === 0 && (p.vibSaturation ?? 0) === 0;
    case 'photo-filter':
      return (p.filterDensity ?? 0) <= 0;
    case 'cmyk-selective-color':
      return (p.scCmyk ?? []).every((v) => v === 0);
    case 'color-lookup':
      return !p.lut || !parsedLut(p.lut);
    case 'channel-mixer':
      return !p.mixMono &&
        (p.mixRR ?? 1) === 1 && (p.mixRG ?? 0) === 0 && (p.mixRB ?? 0) === 0 && (p.mixRC ?? 0) === 0 &&
        (p.mixGR ?? 0) === 0 && (p.mixGG ?? 1) === 1 && (p.mixGB ?? 0) === 0 && (p.mixGC ?? 0) === 0 &&
        (p.mixBR ?? 0) === 0 && (p.mixBG ?? 0) === 0 && (p.mixBB ?? 1) === 1 && (p.mixBC ?? 0) === 0;
    case 'gaussian-blur':
      return (p.radius ?? 0) <= 0;
    case 'motion-blur':
      return (p.distance ?? 0) <= 0;
    case 'sharpen':
    case 'noise':
    case 'bloom':
    case 'chromatic-aberration':
      return (p.amount ?? 0) <= 0;
    case 'glitch':
      // A colour split alone still changes the picture.
      return (p.amount ?? 0) <= 0 && (p.glitchSplit ?? 0) <= 0;
    case 'halftone':
      return false; // always screens
    case 'radial-blur':
    case 'pinch':
      return (p.amount ?? 0) === 0;
    case 'twirl':
      return (p.angle ?? 0) === 0;
    case 'ripple':
      return (p.amplitude ?? 0) <= 0;
    case 'polar-coordinates':
      return false; // always remaps
    case 'mosaic':
    case 'crystallize':
      return (p.cellSize ?? 0) <= 1;
    case 'emboss':
      // Grey relief replaces the image even when flat; the colour version
      // only adds relief, so at zero strength it adds nothing.
      return !(p.mono ?? true) && (p.amount ?? 0) <= 0;
    case 'oil-paint':
      return (p.radius ?? 0) <= 0;
    case 'wind':
      return (p.distance ?? 0) <= 0 || (p.amount ?? 0) <= 0;
    case 'tilt-shift':
    case 'iris-blur':
      return (p.radius ?? 0) <= 0;
    case 'field-blur':
      return fieldBlurMax(p) <= 0;
    case 'spin-blur':
      return (p.spin ?? 0) <= 0;
    case 'light-rays':
      return (p.amount ?? 0) <= 0;
    case 'lens-flare':
    case 'gradient-fill':
    case 'solid-fill':
    case 'pattern-fill':
      return false; // a generator: "identity" would copy the source into its new layer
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
/** What `apply` may need beyond the source: the screentone's DPI and zoom, and
 *  on a region stage where the stage sits in the document (v0.240.3). */
export interface AdjustCtx {
  dpi?: number;
  viewScale?: number;
  /** Region stage: the doc px of stage px (0,0), and stage px per doc px. */
  view?: { x: number; y: number; scale: number };
  /** The document's size, when the stage is not the document. */
  docSize?: { width: number; height: number };
}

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
// Region stage (v0.241.6): the output covers u_stage px whose px (0,0) is
// doc px u_view.xy, u_view.z stage px a doc px; (0,0,1) and the document's
// own size elsewhere, so genPx() is v_uv × size there, as before.
uniform vec3 u_view;
uniform vec2 u_stage;
vec2 genPx() { return u_view.xy + v_uv * u_stage / u_view.z; }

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
  float mask = (u_maskMode > 0.5 ? texture(u_mask, genPx() / u_res).r : 1.0);
  if (u_mode > 0.5) {
    // ── Starfield: sparse bright points from thresholded per-cell hashes ──
    vec2 g = genPx() / max(u_scale, 1.0);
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
  vec2 p = genPx() / max(u_scale, 1.0);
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
uniform float u_mixLight;   // 1: Photoshop lightness (v0.241.12); 0: legacy HSV value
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
  vec3 o;
  if (u_mixLight > 0.5) {
    // Lightness, Photoshop's (v0.241.12): toward white above 0, toward black
    // below. The legacy math (below) clipped at 1, so a pure colour or white
    // could not get any lighter (tester report 2026-12-05); PSD files
    // already map this slider to Photoshop's Lightness.
    o = hsv2rgb(hsv);
    o = u_value >= 0.0 ? mix(o, vec3(1.0), u_value) : o * (1.0 + u_value);
  } else {
    // Legacy (layers saved before v0.241.12 keep their look).
    hsv.z = clamp(hsv.z * (1.0 + u_value), 0.0, 1.0);
    o = hsv2rgb(hsv);
  }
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

// Color Balance (Photoshop): a shift per tone range — each (cyan–red,
// magenta–green, yellow–blue) — masked by the pixel's HSL lightness with
// overlapping ramps (GIMP's published masks, modelled on Photoshop's).
// Preserve Luminosity puts back the original luminosity in Photoshop's own
// sense — the Luminosity blend mode's — so only the colour moves.
const COLOR_BALANCE_SRC = `${HEAD}
uniform vec3 u_sh;  // shadows   (cr, mg, yb), -1..1
uniform vec3 u_mid; // midtones
uniform vec3 u_hi;  // highlights
uniform float u_keepLum;
float hslL(vec3 c) { return (max(c.r, max(c.g, c.b)) + min(c.r, min(c.g, c.b))) * 0.5; }
float lumf(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 setLum(vec3 c, float l) {
  c += l - lumf(c);
  float L = lumf(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = L + (c - L) * L / max(L - n, 1e-6);
  if (x > 1.0) c = L + (c - L) * (1.0 - L) / max(x - L, 1e-6);
  return c;
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float L = hslL(rgb);
  const float A = 0.25, B = 0.333, SCALE = 0.7;
  float ws = clamp((L - B) / -A + 0.5, 0.0, 1.0) * SCALE;
  float wm = clamp((L - B) / A + 0.5, 0.0, 1.0) * clamp((L + B - 1.0) / -A + 0.5, 0.0, 1.0) * SCALE;
  float wh = clamp((L + B - 1.0) / A + 0.5, 0.0, 1.0) * SCALE;
  vec3 o = clamp(rgb + u_sh * ws + u_mid * wm + u_hi * wh, 0.0, 1.0);
  if (u_keepLum > 0.5) o = clamp(setLum(o, lumf(rgb)), 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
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

/**
 * Document positions on a region stage (v0.240.3). There the source is the
 * visible part of the document at screen resolution: stage px (0,0) is doc
 * px \`u_view.xy\`, and \`u_view.z\` stage px make one doc px. On the
 * whole-document stage it is (0, 0, 1) and these are the identity. Kinds whose
 * pattern is anchored to the document (noise grain, mosaic tiles, dot screens,
 * crystal facets) compute it in doc px so it does not move or rescale with
 * the view. \`VIEW_UV\` needs \`u_size\` (the stage's size) declared first.
 */
const VIEW = `
uniform vec3 u_view;
uniform vec2 u_docSize; // the document, doc px
`;
const VIEW_UV = `
vec2 docPx(vec2 uv) { return u_view.xy + uv * u_size / u_view.z; }
vec2 uvOf(vec2 p) { return (p - u_view.xy) * u_view.z / u_size; }
`;

const NOISE_SRC = `${HEAD}${VIEW}
uniform float u_amount; // 0..1
uniform float u_mono;   // 0 or 1
uniform float u_seed;
// Integer hash (PCG, Jarzynski & Olano 2020) on the pixel's integer position.
// The old fract(sin(dot(p, k)) * 43758.5) hash fed sin() arguments in the
// millions on a big canvas, where GPU sin() loses precision and the "noise"
// shows as a diagonal lattice (artist feedback round 21). This one has no
// period at any canvas size, and each channel is its own draw.
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd(uvec2 p, uint k) {
  return float(pcg(p.x ^ pcg(p.y ^ pcg(k)))) * (1.0 / 4294967296.0);
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  uvec2 px = uvec2(floor(u_view.xy + gl_FragCoord.xy / u_view.z));
  uint seed = uint(u_seed) * 3u;
  vec3 n;
  if (u_mono > 0.5) {
    n = vec3(rnd(px, seed) - 0.5);
  } else {
    n = vec3(rnd(px, seed), rnd(px, seed + 1u), rnd(px, seed + 2u)) - 0.5;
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

// Black & White (Photoshop): grey = min + (mid - min)·w(secondary hue) +
// (max - mid)·w(primary hue), where the primary is the largest channel's hue
// (red / green / blue) and the secondary the pair of the two largest
// (yellow / cyan / magenta). Pure red → its Reds weight, white → 1. The tint
// colours the grey at its own luminosity (Color blend), then Amount mixes.
const BLACK_WHITE_SRC = `${HEAD}
uniform float u_amount; // 0..1 mix toward the result
uniform vec3 u_wPrim;   // reds, greens, blues
uniform vec3 u_wSec;    // yellows, cyans, magentas
uniform float u_tint;
uniform vec3 u_tintColor;
float lumf(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 setLum(vec3 c, float l) {
  c += l - lumf(c);
  float L = lumf(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = L + (c - L) * L / max(L - n, 1e-6);
  if (x > 1.0) c = L + (c - L) * (1.0 - L) / max(x - L, 1e-6);
  return c;
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float r = rgb.r, g = rgb.g, b = rgb.b;
  float mn = min(r, min(g, b)), mx = max(r, max(g, b));
  float md = r + g + b - mn - mx;
  float wp, ws;
  if (r >= g && r >= b) { wp = u_wPrim.x; ws = g >= b ? u_wSec.x : u_wSec.z; }
  else if (g >= b)      { wp = u_wPrim.y; ws = r >= b ? u_wSec.x : u_wSec.y; }
  else                  { wp = u_wPrim.z; ws = r >= g ? u_wSec.z : u_wSec.y; }
  float grey = clamp(mn + (md - mn) * ws + (mx - md) * wp, 0.0, 1.0);
  vec3 o = u_tint > 0.5 ? clamp(setLum(u_tintColor, grey), 0.0, 1.0) : vec3(grey);
  o = mix(rgb, o, u_amount);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// Exposure (Photoshop): works in linear light — gain in stops, an offset,
// then a gamma correction — on the colour, never on alpha.
const EXPOSURE_SRC = `${HEAD}
uniform float u_gain;   // 2^exposure
uniform float u_offset; // added in linear light
uniform float u_invGamma; // 1 / gamma correction
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  vec3 lin = srgb2lin(rgb);
  lin = pow(max(lin * u_gain + u_offset, 0.0), vec3(u_invGamma));
  vec3 o = lin2srgb(clamp(lin, 0.0, 1.0));
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// Vibrance: saturation that boosts muted colours more than vivid ones (and
// mutes vivid ones less), then a plain saturation step.
const VIBRANCE_SRC = `${HEAD}
uniform float u_vib; // -1..1
uniform float u_sat; // -1..1
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float mx = max(rgb.r, max(rgb.g, rgb.b));
  float mn = min(rgb.r, min(rgb.g, rgb.b));
  float sat = mx - mn;
  float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
  // How far to push this colour: full for grey-ish, little for already vivid.
  float k = u_vib * (1.0 - sat);
  rgb = mix(vec3(lum), rgb, 1.0 + k);
  lum = dot(clamp(rgb, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
  rgb = mix(vec3(lum), rgb, 1.0 + u_sat);
  outColor = mix(s, vec4(fromWork(clamp(rgb, 0.0, 1.0)) * a, a), keepAt());
}`;

// Photo Filter: the colour seen through a coloured filter (multiply) at the
// given density; Preserve Luminosity puts the original brightness back.
const PHOTO_FILTER_SRC = `${HEAD}
uniform vec3 u_filter;
uniform float u_density; // 0..1
uniform float u_keepLum;
float lumf(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 setLum(vec3 c, float l) {
  c += l - lumf(c);
  float L = lumf(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = L + (c - L) * L / max(L - n, 1e-6);
  if (x > 1.0) c = L + (c - L) * (1.0 - L) / max(x - L, 1e-6);
  return c;
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  vec3 o = mix(rgb, rgb * u_filter, u_density);
  if (u_keepLum > 0.5) o = setLum(o, lumf(rgb));
  outColor = mix(s, vec4(fromWork(clamp(o, 0.0, 1.0)) * a, a), keepAt());
}`;

// Channel Mixer: each output channel is a weighted sum of R, G and B plus a
// constant (Photoshop's percentages / 100). Monochrome: one grey row.
const CHANNEL_MIXER_SRC = `${HEAD}
uniform mat3 u_mix;     // columns: contribution of R, G, B to (out r, g, b)
uniform vec3 u_const;
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 rgb = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  vec3 o = clamp(u_mix * rgb + u_const, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// Selective Color (Photoshop): nine ranges — reds/greens/blues weighted by
// max - mid, yellows/cyans/magentas by mid - min, whites, neutrals and blacks
// by their own ramps — each adding C/M/Y/K. Per channel the shift is
// (-1 - adj)·k - adj, scaled by the room left in that channel (Relative) or
// not (Absolute), clipped to the channel, times the range's weight. The
// formulation is ffmpeg's selectivecolor filter, built to match Photoshop.
const SELECTIVE_CMYK_SRC = `${HEAD}
uniform vec4 u_sc[9]; // (c, m, y, k) per range, SC_RANGES order
uniform float u_abs;
float compAdj(float v, float adj, float k) {
  float res = (-1.0 - adj) * k - adj;
  if (u_abs < 0.5) res *= 1.0 - v;
  return clamp(res, -v, 1.0 - v);
}
vec3 rangeAdj(vec3 c, vec4 a, float w) {
  if (w <= 0.0) return vec3(0.0);
  return w * vec3(compAdj(c.r, a.x, a.w), compAdj(c.g, a.y, a.w), compAdj(c.b, a.z, a.w));
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 c = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  float mn = min(c.r, min(c.g, c.b)), mx = max(c.r, max(c.g, c.b));
  float md = c.r + c.g + c.b - mn - mx;
  vec3 d = vec3(0.0);
  if (c.r == mx) d += rangeAdj(c, u_sc[0], mx - md);                                 // reds
  if (c.b == mn) d += rangeAdj(c, u_sc[1], md - mn);                                 // yellows
  if (c.g == mx) d += rangeAdj(c, u_sc[2], mx - md);                                 // greens
  if (c.r == mn) d += rangeAdj(c, u_sc[3], md - mn);                                 // cyans
  if (c.b == mx) d += rangeAdj(c, u_sc[4], mx - md);                                 // blues
  if (c.g == mn) d += rangeAdj(c, u_sc[5], md - mn);                                 // magentas
  if (mn > 0.5) d += rangeAdj(c, u_sc[6], mn * 2.0 - 1.0);                           // whites
  if (mx > 0.0 && mn < 1.0) d += rangeAdj(c, u_sc[7], 1.0 - (abs(mx - 0.5) + abs(mn - 0.5))); // neutrals
  if (mx < 0.5) d += rangeAdj(c, u_sc[8], 1.0 - mx * 2.0);                           // blacks
  vec3 o = clamp(c + d, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(o) * a, a), keepAt());
}`;

// Color Lookup: the colour looked up in a 3D table (trilinear, by the
// texture unit), the input first rescaled by the table's domain.
const COLOR_LOOKUP_SRC = `${HEAD}
uniform highp sampler3D u_cube;
uniform float u_size;
uniform vec3 u_dmin;
uniform vec3 u_dscale; // 1 / (domainMax - domainMin)
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 c = clamp(toWork(a > 0.0 ? s.rgb / a : s.rgb), 0.0, 1.0);
  vec3 t = clamp((c - u_dmin) * u_dscale, 0.0, 1.0);
  vec3 o = texture(u_cube, (t * (u_size - 1.0) + 0.5) / u_size).rgb;
  outColor = mix(s, vec4(fromWork(clamp(o, 0.0, 1.0)) * a, a), keepAt());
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
uniform vec2 u_size;
${VIEW}${VIEW_UV}
uniform float u_amount; // 0..1
void main() {
  // Doc px from the document's centre (v0.241.7: positions, not uv, so a
  // region stage shifts the same doc distance): up to ~4 % of the
  // half-extent at the corners.
  vec2 p = docPx(v_uv);
  vec2 shift = (p - u_docSize * 0.5) * u_amount * 0.04;
  vec4 sr = texture(u_src, uvOf(p + shift));
  vec4 sg = texture(u_src, v_uv);
  vec4 sb = texture(u_src, uvOf(p - shift));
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
uniform vec2 u_size;   // the stage, px
uniform float u_scale; // cell size, doc px${VIEW}${VIEW_UV}
uniform float u_angle; // grid rotation, radians
uniform float u_color; // 0 = black ink, 1 = keep cell colour
vec3 straight(vec2 uv) {
  vec4 s = texture(u_src, uv);
  return clamp(toWork(s.a > 0.0 ? s.rgb / s.a : s.rgb), 0.0, 1.0);
}
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec2 px = docPx(v_uv);
  float c = cos(u_angle), sn = sin(u_angle);
  vec2 rp = vec2(c * px.x - sn * px.y, sn * px.x + c * px.y);
  vec2 ccr = (floor(rp / u_scale) + 0.5) * u_scale;
  vec2 cellPx = vec2(c * ccr.x + sn * ccr.y, -sn * ccr.x + c * ccr.y);
  vec3 cellRgb = straight(uvOf(cellPx));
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
uniform vec2 u_size;     // the stage, px${VIEW}${VIEW_UV}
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
  vec2 px = docPx(v_uv);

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
    float t = dot(px, dir) / max(dot(abs(dir), u_docSize), 1.0);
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
// v0.241.1 (field report 2026-12-04: only horizontal, too subtle at 100 %):
// Amount now sets both how many bands tear (10 % → 70 %) and how far (up to
// a quarter of the width); Direction, Bands, Colour split and a seed are
// their own controls. Unset split = 0.4 × amount and unset seed = 23, which
// is the old colour split and pattern seed, so saved layers keep both.
const GLITCH_SRC = `${HEAD}
uniform float u_amount; // 0..1: share of bands torn and how far
uniform float u_seed;
uniform float u_dir;    // 0 = horizontal tears (bands are rows), 1 = vertical
uniform float u_bands;  // bands across the image
uniform float u_split;  // 0..1: RGB split, up to 3 % of the width
float rand(float x) { return fract(sin(x * 12.9898 + u_seed) * 43758.5453); }
void main() {
  // Work in "tear space": .y runs across the bands, .x along a tear.
  vec2 st = u_dir > 0.5 ? v_uv.yx : v_uv;
  float band = floor(st.y * max(u_bands, 1.0));
  float torn = u_amount > 0.0 ? 0.1 + 0.6 * u_amount : 0.0;
  float shift = (rand(band) < torn ? (rand(band + 1.0) - 0.5) * 2.0 : 0.0) * u_amount * 0.25;
  vec2 ts = vec2(fract(st.x + shift), st.y);
  vec2 uv = u_dir > 0.5 ? ts.yx : ts;
  float caAmt = u_split * 0.03 * rand(band + 5.0);
  vec2 ca = u_dir > 0.5 ? vec2(0.0, caAmt) : vec2(caAmt, 0.0);
  vec4 sr = texture(u_src, uv + ca);
  vec4 sg = texture(u_src, uv);
  vec4 sb = texture(u_src, uv - ca);
  vec3 cr = toWork(sr.a > 0.0 ? sr.rgb / sr.a : sr.rgb);
  vec3 cg = toWork(sg.a > 0.0 ? sg.rgb / sg.a : sg.rgb);
  vec3 cb = toWork(sb.a > 0.0 ? sb.rgb / sb.a : sb.rgb);
  vec3 o = vec3(cr.r, cg.g, cb.b);
  float a = sg.a;
  outColor = mix(texture(u_src, v_uv), vec4(fromWork(o) * a, a), keepAt());
}`;

// ── Blur / Distort / Pixelate / Stylize (artist feedback round 18) ──
// All single-pass through runColor. Positions are worked in doc px (`v_uv` is
// y-down, matching the document), and the distortions only move WHERE they
// read, so they resample premultiplied RGBA as-is and need no toWork/fromWork.

// Radial blur — Photoshop's Spin / Zoom. Averages taps along an arc around the
// centre (spin) or along the ray toward it (zoom). A per-pixel jitter on the
// tap positions turns the stepping a fixed tap count leaves on long streaks
// into fine grain. The jitter is a pure function of the pixel, so replays match.
const RADIAL_BLUR_SRC = `${HEAD}
uniform vec2 u_size;
uniform vec2 u_center; // doc px
uniform float u_amount; // 0..1
uniform float u_mode;   // 0 spin · 1 zoom
const int TAPS = 96;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 d = v_uv * u_size - u_center;
  float j = ign(gl_FragCoord.xy);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + j) / float(TAPS);
    vec2 p;
    if (u_mode > 0.5) {
      p = u_center + d * (1.0 - t * u_amount * 0.5); // up to half-way to the centre
    } else {
      float a = (t - 0.5) * u_amount * 1.0471976; // an arc of up to ±30°
      float c = cos(a), sn = sin(a);
      p = u_center + vec2(c * d.x - sn * d.y, sn * d.x + c * d.y);
    }
    sum += texture(u_src, p / u_size);
  }
  outColor = mix(s, sum / float(TAPS), keepAt());
}`;

// Twirl — rotate each pixel's read position around the centre by an angle that
// is full at the centre and eases (quadratically) to none at the rim, so the
// circle's edge never shows a seam.
const TWIRL_SRC = `${HEAD}
uniform vec2 u_size;
uniform vec2 u_center; // doc px
uniform float u_radius; // doc px
uniform float u_angle;  // radians, at the centre
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 d = v_uv * u_size - u_center;
  float r = length(d);
  vec4 o = s;
  if (r < u_radius) {
    float f = 1.0 - r / u_radius;
    float a = u_angle * f * f;
    float c = cos(a), sn = sin(a);
    o = texture(u_src, (u_center + vec2(c * d.x - sn * d.y, sn * d.x + c * d.y)) / u_size);
  }
  outColor = mix(s, o, keepAt());
}`;

// Pinch / bulge — GIMP's whirl-pinch profile: inside the circle the read
// position is scaled by sin(π/2 · r/R)^-amount. Positive amounts read from
// farther out (the image is drawn in toward the centre), negative ones from
// nearer in (it swells, like Spherize). sin' is 0 at π/2, so the scale meets 1
// at the rim with zero slope — no crease ring where the effect ends.
const PINCH_SRC = `${HEAD}
uniform vec2 u_size;
uniform vec2 u_center; // doc px
uniform float u_radius; // doc px
uniform float u_amount; // -1..1
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 d = v_uv * u_size - u_center;
  float r = length(d);
  vec4 o = s;
  if (r < u_radius && r > 0.0) {
    float k = pow(sin(1.5707963 * r / u_radius), -u_amount);
    o = texture(u_src, (u_center + d * k) / u_size);
  }
  outColor = mix(s, o, keepAt());
}`;

// Ripple — displace across the wave's direction of travel by a sine of the
// distance along it, plus a smaller along-wave term at a different period so
// the crests wobble like water rather than tracing a sine plot.
const RIPPLE_SRC = `${HEAD}
uniform vec2 u_size;
uniform float u_amp;   // doc px
uniform float u_len;   // doc px
uniform float u_angle; // radians: the direction the wave travels
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 px = v_uv * u_size;
  vec2 dir = vec2(cos(u_angle), -sin(u_angle));
  vec2 nrm = vec2(-dir.y, dir.x);
  float k = 6.2831853 / max(u_len, 1.0);
  vec2 off = nrm * (u_amp * sin(dot(px, dir) * k))
           + dir * (u_amp * 0.35 * sin(dot(px, nrm) * k * 1.37));
  outColor = mix(s, texture(u_src, (px + off) / u_size), keepAt());
}`;

// Polar coordinates — Photoshop's two directions, over the ellipse that fits
// the canvas. Rectangular → polar: the source's top edge gathers into the
// centre, its bottom edge wraps the rim, and its left and right edges meet at
// 12 o'clock. Polar → rectangular is the exact inverse. Reads that land off
// the source clamp to its edge rather than punching transparent holes.
const POLAR_SRC = `${HEAD}
uniform vec2 u_size;
uniform vec2 u_center; // doc px
uniform float u_mode;  // 0 rect → polar · 1 polar → rect
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 hs = u_size * 0.5;
  vec2 uv;
  if (u_mode < 0.5) {
    vec2 q = (v_uv * u_size - u_center) / hs;
    float a = atan(q.x, -q.y); // 0 at 12 o'clock, clockwise
    uv = vec2(fract(a / 6.2831853 + 1.0), length(q));
  } else {
    float a = v_uv.x * 6.2831853;
    uv = (u_center + vec2(sin(a), -cos(a)) * v_uv.y * hs) / u_size;
  }
  outColor = mix(s, texture(u_src, clamp(uv, 0.0, 1.0)), keepAt());
}`;

// Mosaic — square tiles, each the average of its area. The average is taken
// over an 8×8 lattice of bilinear taps: exact for tiles up to 16 px and, above
// that, 64 spread samples of a tile read as its mean.
const MOSAIC_SRC = `${HEAD}
uniform vec2 u_size;
uniform float u_cell; // doc px${VIEW}${VIEW_UV}
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 origin = floor(docPx(v_uv) / u_cell) * u_cell;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 8; y++) {
    for (int x = 0; x < 8; x++) {
      vec2 p = origin + (vec2(float(x), float(y)) + 0.5) * (u_cell / 8.0);
      sum += texture(u_src, uvOf(min(p, u_docSize - 0.5)));
    }
  }
  outColor = mix(s, sum / 64.0, keepAt());
}`;

// Crystallize — Voronoi facets around one jittered seed per grid cell (3×3
// neighbour search finds the nearest). Each facet takes the colour at its seed,
// from a small 5-tap cross so a seed on a stray speck does not tint the facet.
const CRYSTALLIZE_SRC = `${HEAD}
uniform vec2 u_size;
uniform float u_cell; // doc px
uniform float u_seed;${VIEW}${VIEW_UV}
vec2 hash2(vec2 p) {
  p += u_seed * 17.0;
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
vec4 at(vec2 px) { return texture(u_src, uvOf(px)); }
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 g = docPx(v_uv) / u_cell;
  vec2 cell = floor(g);
  float best = 1e9;
  vec2 site = g;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      vec2 p = c + hash2(c);
      float d = dot(p - g, p - g);
      if (d < best) { best = d; site = p; }
    }
  }
  vec2 sp = site * u_cell;
  float r = u_cell * 0.2;
  vec4 o = at(sp) * 0.4
    + (at(sp + vec2(r, 0.0)) + at(sp - vec2(r, 0.0)) + at(sp + vec2(0.0, r)) + at(sp - vec2(0.0, r))) * 0.15;
  outColor = mix(s, o, keepAt());
}`;

// Emboss — treat luminance as height and light it from `angle`: brightness is
// the height difference across the pixel along the light direction. Height is
// read over WHITE, so strokes on a transparent layer still raise an edge.
// Grey mode is Photoshop's (mid-grey plus relief); colour mode adds the relief
// to the art instead, which is the version a painter uses for a texture pass.
const EMBOSS_SRC = `${HEAD}
uniform vec2 u_size;
${VIEW}${VIEW_UV}
uniform vec2 u_dir;     // toward the light × height, doc px
uniform float u_amount; // relief gain
uniform float u_mono;   // 1 grey relief · 0 relief over the colour
float heightAt(vec2 px) {
  vec4 t = texture(u_src, uvOf(px));
  vec3 c = toWork(t.rgb + (1.0 - t.a)); // premultiplied over white
  return dot(c, vec3(0.299, 0.587, 0.114));
}
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 px = docPx(v_uv);
  float rel = (heightAt(px - u_dir) - heightAt(px + u_dir)) * u_amount * 3.0;
  vec3 c = toWork(s.a > 0.0 ? s.rgb / s.a : s.rgb);
  vec3 o = clamp(u_mono > 0.5 ? vec3(0.5 + rel) : c + rel, 0.0, 1.0);
  outColor = mix(s, vec4(fromWork(o) * s.a, s.a), keepAt());
}`;

// Oil paint — a weighted Kuwahara filter. Each of the four quadrant windows
// around the pixel contributes its mean, weighted by how flat it is
// (variance^-q, over RGBA), so a window straddling an edge loses and the edge survives
// while flat areas smear into strokes. Soft weights instead of classic
// Kuwahara's hard pick avoid its blocky facets. Taps are strided so the cost
// stays at most 7×7 per quadrant whatever the radius.
const OIL_PAINT_SRC = `${HEAD}
uniform vec2 u_size;
${VIEW}${VIEW_UV}
uniform float u_radius; // doc px
uniform float u_sharp;  // weighting exponent q
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 px = docPx(v_uv);
  float st = max(1.0, u_radius / 6.0);
  int n = int(min(ceil(u_radius / st), 6.0));
  // Once the taps are strided, a fixed lattice prints as a faint grid; a
  // per-pixel offset within one stride turns it into grain.
  float jit = st > 1.0 ? ign(gl_FragCoord.xy) * (st - 1.0) : 0.0;
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 sg = vec2((k == 1 || k == 3) ? 1.0 : -1.0, k >= 2 ? 1.0 : -1.0);
    vec4 m = vec4(0.0), m2 = vec4(0.0);
    float cnt = 0.0;
    for (int j = 0; j <= 6; j++) {
      if (j > n) break;
      for (int i = 0; i <= 6; i++) {
        if (i > n) break;
        vec4 t = texture(u_src, uvOf(px + sg * (vec2(float(i), float(j)) * st + jit)));
        m += t; m2 += t * t; cnt += 1.0;
      }
    }
    m /= cnt;
    // Variance over all four premultiplied channels, alpha included: on a
    // transparent layer a dark line and the empty paper beside it have the
    // same luminance, and only alpha tells the window it straddles an edge.
    vec4 v = max(m2 / cnt - m * m, 0.0);
    float w = pow(v.r + v.g + v.b + v.a + 1e-4, -u_sharp);
    acc += m * w;
    wsum += w;
  }
  outColor = mix(s, acc / wsum, keepAt());
}`;

// Wind — streaks blown downwind from bright edges. Look UPWIND and keep the
// brightest tap, faded by how far back it sits, so light trails off into what
// is beside it. Each lane of pixels across the wind gets its own length, so the
// streaks stagger instead of ending in a straight wall.
const WIND_SRC = `${HEAD}
uniform vec2 u_size;
${VIEW}${VIEW_UV}
uniform vec2 u_dir;    // unit, the way the wind blows
uniform float u_len;   // doc px
uniform float u_amount;
const int TAPS = 48;
float laneHash(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 px = docPx(v_uv);
  float lane = floor(dot(px, vec2(-u_dir.y, u_dir.x)));
  float len = u_len * (0.35 + 0.65 * laneHash(lane));
  const vec3 W = vec3(0.299, 0.587, 0.114);
  vec4 best = s;
  float bestL = dot(s.rgb, W);
  for (int i = 1; i <= TAPS; i++) {
    float t = float(i) / float(TAPS);
    vec4 c = texture(u_src, uvOf(px - u_dir * (t * len))) * (1.0 - t);
    float l = dot(c.rgb, W);
    if (l > bestL) { best = c; bestL = l; }
  }
  outColor = mix(s, mix(s, best, u_amount), keepAt());
}`;

// ── Blur Gallery (round 18, batch 2) ──
// Tilt-Shift, Iris and Field blur are one shader: a per-pixel blur AMOUNT from
// the geometry (a band, an ellipse, or pins), realised by blending the source
// with three pre-blurred levels at R/4, R/2 and R. The levels are separable
// Gaussians stored at HALF resolution — a blurred image has nothing a half-res
// texture loses, and it quarters their memory. Blending between Gaussian
// levels is not exactly a Gaussian of the in-between radius, but it is smooth
// and monotonic, which is what a depth-of-field falloff needs.
const GALLERY_SRC = `${HEAD}
${VIEW}
uniform sampler2D u_l1; // blur R/4
uniform sampler2D u_l2; // blur R/2
uniform sampler2D u_l3; // blur R
uniform vec2 u_size;
uniform vec2 u_center; // doc px
uniform vec2 u_u;      // band direction / ellipse x axis
uniform vec2 u_n;      // band normal / ellipse y axis
uniform float u_mode;  // 0 tilt-shift · 1 iris · 2 field
uniform float u_focus; // tilt: sharp half-width, doc px
uniform float u_falloff; // tilt: transition width, doc px
uniform float u_rx;
uniform float u_ry;
uniform float u_inner; // iris: sharp core as a fraction of the ellipse
uniform vec3 u_pins[8]; // field: x, y (doc px), blur (doc px)
uniform int u_pinCount;
uniform float u_max;   // field: the strongest pin's blur (= R)
float amountAt(vec2 px) {
  vec2 d = px - u_center;
  if (u_mode < 0.5) {
    return smoothstep(u_focus, u_focus + max(u_falloff, 0.5), abs(dot(d, u_n)));
  }
  if (u_mode < 1.5) {
    float e = length(vec2(dot(d, u_u) / u_rx, dot(d, u_n) / u_ry));
    return smoothstep(u_inner, 1.0, e);
  }
  // Inverse-distance-squared blend of the pins' blurs (Photoshop's Field Blur).
  float num = 0.0, den = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= u_pinCount) break;
    vec2 q = u_pins[i].xy - px;
    float w = 1.0 / (dot(q, q) + 1.0);
    num += w * u_pins[i].z;
    den += w;
  }
  return den > 0.0 ? num / den / max(u_max, 1e-4) : 0.0;
}
void main() {
  vec4 s = texture(u_src, v_uv);
  // Where the focus falls is a document position (v0.241.7: docPx on a
  // region stage; u_size is the stage's there).
  float r = clamp(amountAt(u_view.xy + v_uv * u_size / u_view.z), 0.0, 1.0);
  vec4 l1 = texture(u_l1, v_uv);
  vec4 l2 = texture(u_l2, v_uv);
  vec4 l3 = texture(u_l3, v_uv);
  vec4 o = r < 0.25 ? mix(s, l1, r * 4.0)
         : r < 0.5 ? mix(l1, l2, (r - 0.25) * 4.0)
         : mix(l2, l3, (r - 0.5) * 2.0);
  outColor = mix(s, o, keepAt());
}`;

// Light Bokeh — the gallery's lens look. A disc gather (golden-angle spiral,
// jittered per pixel) instead of a Gaussian, with each tap weighted up by how
// far its luminance clears `u_range`, so a bright spot inside the blur takes
// over its disc the way an out-of-focus highlight does through a real lens.
// It reads a lightly pre-blurred source: 64 taps across a 100 px disc would
// otherwise skip most pixels and sparkle.
const BOKEH_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_size;    // doc px
uniform float u_radius; // disc radius, doc px
uniform float u_bokeh;  // 0..1 highlight weight
uniform float u_range;  // luminance where highlights start
in vec2 v_uv;
out vec4 outColor;
const int TAPS = 64;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 px = v_uv * u_size;
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  vec4 sum = vec4(0.0);
  float wsum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float r = sqrt((float(i) + 0.5) / float(TAPS)) * u_radius;
    float a = float(i) * 2.3999632 + rot; // the golden angle
    vec4 c = texture(u_src, (px + vec2(cos(a), sin(a)) * r) / u_size);
    float lum = dot(c.a > 0.0 ? c.rgb / c.a : c.rgb, vec3(0.299, 0.587, 0.114));
    float w = 1.0 + u_bokeh * 12.0 * smoothstep(u_range, 1.0, lum);
    sum += c * w;
    wsum += w;
  }
  outColor = sum / wsum;
}`;

// Spin blur — Photoshop's gallery Spin Blur. Rotation happens in the
// ellipse's own normalised space, then maps back, so a wheel drawn in
// perspective (an ellipse) spins along its own rim instead of smearing
// across it. Full strength inside `u_inner`, feathering to none at the rim.
const SPIN_SRC = `${HEAD}
uniform vec2 u_size;
uniform vec2 u_center; // doc px
uniform vec2 u_u;      // ellipse x axis
uniform vec2 u_n;      // ellipse y axis
uniform float u_rx;
uniform float u_ry;
uniform float u_inner;
uniform float u_spin;  // radians
const int TAPS = 64;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 s = texture(u_src, v_uv);
  vec2 d = v_uv * u_size - u_center;
  vec2 q = vec2(dot(d, u_u) / u_rx, dot(d, u_n) / u_ry);
  float w = 1.0 - smoothstep(u_inner, 1.0, length(q));
  if (w <= 0.0) {
    outColor = s;
    return;
  }
  float arc = u_spin * w;
  float j = ign(gl_FragCoord.xy);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < TAPS; i++) {
    float a = ((float(i) + j) / float(TAPS) - 0.5) * arc;
    float c = cos(a), sn = sin(a);
    vec2 r = vec2(c * q.x - sn * q.y, sn * q.x + c * q.y);
    sum += texture(u_src, (u_center + u_u * (r.x * u_rx) + u_n * (r.y * u_ry)) / u_size);
  }
  outColor = mix(s, sum / float(TAPS), keepAt());
}`;

// Light rays — god rays from a light source. Runs on Bloom's bright-pass (so
// only light casts rays) and walks each pixel's ray back TOWARD the source,
// averaging with a linear decay, so bright shapes near the light smear outward
// into shafts. Half resolution (rays are soft) with a per-pixel tap jitter;
// Bloom's combine then screens the result over the art.
const RAYS_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src; // bright-pass light map (straight colour)
uniform vec2 u_size;
uniform vec2 u_center; // light source, doc px
uniform float u_len;   // fraction of the way to the source each ray reaches
uniform vec3 u_tint;
in vec2 v_uv;
out vec4 outColor;
const int TAPS = 96;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 px = v_uv * u_size;
  vec2 toC = u_center - px;
  float j = ign(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + j) / float(TAPS);
    float w = 1.0 - t;
    sum += texture(u_src, (px + toC * (t * u_len)) / u_size).rgb * w;
    wsum += w;
  }
  // Averaging along the ray dilutes a small light; the gain restores it.
  outColor = vec4(sum / wsum * u_tint * 3.0, 1.0);
}`;

// Lens flare — generated, no source read: a hot core and halo, two sets of
// star spikes, a spectral ring (R, G and B peak at slightly different radii),
// an optional anamorphic streak, and six ghosts along the line from the light
// through the frame's centre, as a real lens reflects them. Premultiplied, with
// alpha = the brightest channel, for a Screen-blended layer.
const FLARE_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_mask;
uniform float u_maskMode;
uniform vec2 u_size;
uniform vec2 u_center; // light, doc px
uniform float u_scale; // flare size, doc px
uniform float u_amount;
uniform vec3 u_tint;
uniform float u_streak;
in vec2 v_uv;
out vec4 outColor;
// Region stage (v0.241.6): the output covers u_stage px whose px (0,0) is
// doc px u_view.xy, u_view.z stage px a doc px; (0,0,1) and the document's
// own size elsewhere, so genPx() is v_uv × size there, as before.
uniform vec3 u_view;
uniform vec2 u_stage;
vec2 genPx() { return u_view.xy + v_uv * u_stage / u_view.z; }
const float POS[6] = float[6](0.35, 0.7, 1.1, 1.35, 1.7, 2.1);
const float RAD[6] = float[6](0.05, 0.11, 0.03, 0.17, 0.07, 0.13);
const vec3 GHOST[6] = vec3[6](
  vec3(1.0, 0.6, 0.3), vec3(0.4, 0.8, 1.0), vec3(1.0, 1.0, 0.8),
  vec3(0.5, 1.0, 0.6), vec3(1.0, 0.5, 0.8), vec3(0.6, 0.7, 1.0));
// A soft disc with a brighter rim, like an aperture reflection.
float ghost(vec2 p, vec2 c, float r) {
  float d = length(p - c) / r;
  return smoothstep(1.0, 0.8, d) * (0.55 + 0.45 * smoothstep(0.3, 1.0, d));
}
void main() {
  vec2 px = genPx();
  vec2 d = px - u_center;
  float r = length(d) / u_scale;
  float a = atan(d.y, d.x);
  float core = exp(-r * r * 60.0) + 0.35 * exp(-r * 6.0);
  float star = (pow(abs(cos(a * 3.0)), 60.0) + 0.6 * pow(abs(cos(a * 3.0 + 0.5236)), 90.0)) * exp(-r * 4.0) * 0.5;
  vec3 col = u_tint * (core + star);
  vec3 ring = (r - vec3(0.62, 0.6, 0.58)) / 0.018;
  col += exp(-ring * ring) * 0.18;
  col += u_streak * u_tint * vec3(0.7, 0.85, 1.0)
       * exp(-abs(d.y) / (u_scale * 0.006)) * exp(-abs(d.x) / (u_scale * 1.2)) * 0.8;
  vec2 axis = u_size * 0.5 - u_center;
  for (int i = 0; i < 6; i++) col += GHOST[i] * ghost(px, u_center + axis * POS[i], u_scale * RAD[i]) * 0.12;
  col = clamp(col * u_amount, 0.0, 1.0);
  float cov = max(col.r, max(col.g, col.b));
  float m = u_maskMode > 0.5 ? texture(u_mask, px / u_size).r : 1.0;
  outColor = vec4(col, cov) * m;
}`;

// ── Gradient fill layer: the Gradient tool's ramp as a live layer ──
// Shape maths and the lookup read are shared with the tool (gradient-ramp.ts).
// Premultiplied, times the mask so a merge-down bake (which passes the layer
// mask here) matches the live composite (which applies it afterwards).
const GRADIENT_FILL_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_mask;
uniform float u_maskMode;
uniform vec2 u_size;
uniform vec2 u_a;
uniform vec2 u_b;
uniform int u_shape;
uniform highp sampler2D u_lut;
in vec2 v_uv;
out vec4 outColor;
${GRADIENT_RAMP_GLSL}
// Region stage (v0.241.6): the output covers u_stage px whose px (0,0) is
// doc px u_view.xy, u_view.z stage px a doc px; (0,0,1) and the document's
// own size elsewhere, so genPx() is v_uv × size there, as before.
uniform vec3 u_view;
uniform vec2 u_stage;
vec2 genPx() { return u_view.xy + v_uv * u_stage / u_view.z; }
void main() {
  vec2 px = genPx();
  vec4 c = sampleRamp(u_lut, gradientT(px, u_a, u_b, u_shape));
  float m = u_maskMode > 0.5 ? texture(u_mask, px / u_size).r : 1.0;
  outColor = vec4(c.rgb * c.a, c.a) * m;
}`;

// ── Solid Color fill layer: one colour, times the mask (same contract as the
// gradient fill: the mask is multiplied in, so merge-down matches the live view).
const SOLID_FILL_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_mask;
uniform float u_maskMode;
uniform vec3 u_color; // already linear for scene-linear docs
in vec2 v_uv;
out vec4 outColor;
void main() {
  float m = u_maskMode > 0.5 ? texture(u_mask, v_uv).r : 1.0;
  outColor = vec4(u_color, 1.0) * m;
}`;

// ── Pattern fill layer: a tile repeated across the canvas, scaled, rotated and
// offset. The tile texture holds sRGB bytes (a built-in baked by
// utils/patterns.ts, or an imported image), so scene-linear docs linearise here.
const PATTERN_FILL_SRC = `#version 300 es
precision highp float;
${SRGB_GLSL}
uniform sampler2D u_mask;
uniform float u_maskMode;
uniform sampler2D u_pat;   // REPEAT-wrapped, mipmapped
uniform vec2 u_size;       // doc px
uniform vec2 u_origin;     // tiling origin, doc px
uniform vec2 u_tile;       // one tile on the canvas, doc px (size × scale)
uniform vec2 u_rot;        // (cos, sin) of the angle
uniform float u_linear;
in vec2 v_uv;
out vec4 outColor;
// Region stage (v0.241.6): the output covers u_stage px whose px (0,0) is
// doc px u_view.xy, u_view.z stage px a doc px; (0,0,1) and the document's
// own size elsewhere, so genPx() is v_uv × size there, as before.
uniform vec3 u_view;
uniform vec2 u_stage;
vec2 genPx() { return u_view.xy + v_uv * u_stage / u_view.z; }
void main() {
  vec2 d = genPx() - u_origin;
  // Standard rotation in y-down doc space = counter-clockwise on screen.
  vec2 r = vec2(u_rot.x * d.x - u_rot.y * d.y, u_rot.y * d.x + u_rot.x * d.y);
  vec4 t = texture(u_pat, r / u_tile);
  vec3 c = u_linear > 0.5 ? srgb2lin(t.rgb) : t.rgb;
  float m = u_maskMode > 0.5 ? texture(u_mask, genPx() / u_size).r : 1.0;
  outColor = vec4(c * t.a, t.a) * m;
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

// Bloom combine — screen the blurred light map over the painted pixels, and
// let it spill into the layer's transparent pixels as glow (round 43). Before,
// the glow was kept only where the layer was opaque, so Bloom on a layer of
// highlights over transparency — how artists usually paint light — changed
// nothing: screening white over white is white, and the halo was discarded.
// Where the layer is transparent the glow becomes a premultiplied light pixel
// (alpha = its brightest channel); at full opacity the result is the screen
// exactly as before.
const BLOOM_COMBINE_SRC = `${HEAD}
uniform sampler2D u_bloom;
uniform float u_intensity;
void main() {
  vec4 s = texture(u_src, v_uv);
  float a = s.a;
  vec3 base = toWork(a > 0.0 ? s.rgb / a : s.rgb);
  vec3 glow = toWork(clamp(texture(u_bloom, v_uv).rgb, 0.0, 1.0)) * u_intensity;
  vec3 o = 1.0 - (1.0 - base) * (1.0 - glow); // screen
  vec3 g = clamp(fromWork(clamp(glow, 0.0, 1.0)), 0.0, 1.0);
  vec4 spill = vec4(g, max(g.r, max(g.g, g.b))) * (1.0 - a);
  outColor = mix(s, vec4(fromWork(o) * a, a) + spill, keepAt());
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
  /** Color Lookup's 3D table, re-uploaded only when the table changes. */
  private cubeTexture: WebGLTexture | null = null;
  private cubeFor: Lut3D | null = null;
  private uploadCube(lut: Lut3D): number {
    const gl = this.gl;
    if (this.cubeTexture && this.cubeFor === lut) return lut.size;
    if (!this.cubeTexture) {
      this.cubeTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, this.cubeTexture);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_3D, this.cubeTexture);
    const n = lut.size;
    const rgba = new Float32Array(n * n * n * 4);
    for (let i = 0; i < n * n * n; i++) {
      rgba[i * 4] = lut.data[i * 3];
      rgba[i * 4 + 1] = lut.data[i * 3 + 1];
      rgba[i * 4 + 2] = lut.data[i * 3 + 2];
      rgba[i * 4 + 3] = 1;
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    // 16-bit float: linear filtering is core in WebGL2 (32-bit is not).
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, rgba);
    this.cubeFor = lut;
    return n;
  }
  /** Gradient fill's ramp (RGBA32F), re-uploaded per draw. */
  private fillLutTexture: WebGLTexture | null = null;

  // XDoG line-art needs three extra doc-sized buffers: a luminance copy and the
  // two Gaussian-blurred results (σ and k·σ). Allocated lazily, resized with doc.
  private lumTex: WebGLTexture | null = null;
  private lumFbo: WebGLFramebuffer | null = null;
  private g1Tex: WebGLTexture | null = null;
  private g1Fbo: WebGLFramebuffer | null = null;
  private g2Tex: WebGLTexture | null = null;
  private g2Fbo: WebGLFramebuffer | null = null;
  private xdogSize: Size | null = null;

  // Blur Gallery / Light Rays: five HALF-resolution buffers — [0] is the
  // separable blur's intermediate, [1..3] the blur levels (or [1] the rays),
  // [4] Light Bokeh's pre-blurred source.
  private galTex: WebGLTexture[] = [];
  private galFbo: WebGLFramebuffer[] = [];
  private galSize: Size | null = null;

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
      exposure: createProgram(gl, VERTEX_SRC, EXPOSURE_SRC),
      vibrance: createProgram(gl, VERTEX_SRC, VIBRANCE_SRC),
      'photo-filter': createProgram(gl, VERTEX_SRC, PHOTO_FILTER_SRC),
      'channel-mixer': createProgram(gl, VERTEX_SRC, CHANNEL_MIXER_SRC),
      'cmyk-selective-color': createProgram(gl, VERTEX_SRC, SELECTIVE_CMYK_SRC),
      'color-lookup': createProgram(gl, VERTEX_SRC, COLOR_LOOKUP_SRC),
      invert: createProgram(gl, VERTEX_SRC, INVERT_SRC),
      threshold: createProgram(gl, VERTEX_SRC, THRESHOLD_SRC),
      posterize: createProgram(gl, VERTEX_SRC, POSTERIZE_SRC),
      levels: createProgram(gl, VERTEX_SRC, LEVELS_SRC),
      'chromatic-aberration': createProgram(gl, VERTEX_SRC, CHROMATIC_SRC),
      halftone: createProgram(gl, VERTEX_SRC, HALFTONE_SRC),
      tone: createProgram(gl, VERTEX_SRC, TONE_SRC),
      glitch: createProgram(gl, VERTEX_SRC, GLITCH_SRC),
      'radial-blur': createProgram(gl, VERTEX_SRC, RADIAL_BLUR_SRC),
      'twirl': createProgram(gl, VERTEX_SRC, TWIRL_SRC),
      'pinch': createProgram(gl, VERTEX_SRC, PINCH_SRC),
      'ripple': createProgram(gl, VERTEX_SRC, RIPPLE_SRC),
      'polar-coordinates': createProgram(gl, VERTEX_SRC, POLAR_SRC),
      'mosaic': createProgram(gl, VERTEX_SRC, MOSAIC_SRC),
      'crystallize': createProgram(gl, VERTEX_SRC, CRYSTALLIZE_SRC),
      'emboss': createProgram(gl, VERTEX_SRC, EMBOSS_SRC),
      'oil-paint': createProgram(gl, VERTEX_SRC, OIL_PAINT_SRC),
      'wind': createProgram(gl, VERTEX_SRC, WIND_SRC),
      'gallery': createProgram(gl, VERTEX_SRC, GALLERY_SRC),
      'bokeh': createProgram(gl, VERTEX_SRC, BOKEH_SRC),
      'spin-blur': createProgram(gl, VERTEX_SRC, SPIN_SRC),
      'rays': createProgram(gl, VERTEX_SRC, RAYS_SRC),
      'lens-flare': createProgram(gl, VERTEX_SRC, FLARE_SRC),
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
      'gradient-fill': createProgram(gl, VERTEX_SRC, GRADIENT_FILL_SRC),
      'solid-fill': createProgram(gl, VERTEX_SRC, SOLID_FILL_SRC),
      'pattern-fill': createProgram(gl, VERTEX_SRC, PATTERN_FILL_SRC),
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
    ctx?: AdjustCtx,
  ): void {
    const gl = this.gl;
    // A kind from a newer version's file: output nothing. Transparent reads as
    // "no change" to every consumer (layer composite, clipped mix, merge-down).
    if (!isKnownAdjustmentKind(kind)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
      gl.viewport(0, 0, doc.width, doc.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    // Region stage (v0.241.2): radii are in doc px; the stage has `k` px per
    // doc px, so the blurs reach k× as many stage px — the same kernel, read
    // from a sharper source.
    const k = ctx?.view?.scale ?? 1;

    switch (kind) {
      case 'gaussian-blur':
        this.ensureScratch(doc);
        this.runBlur(src, this.scratchAFbo!, doc, [1 / doc.width, 0], (params.radius ?? 0) * k);
        this.runBlur(this.scratchA!, this.scratchBFbo!, doc, [0, 1 / doc.height], (params.radius ?? 0) * k);
        this.runMix(src, this.scratchB!, dstFbo, doc, mask);
        break;
      case 'motion-blur': {
        this.ensureScratch(doc);
        const ang = ((params.angle ?? 0) * Math.PI) / 180;
        const dir: [number, number] = [Math.cos(ang) / doc.width, Math.sin(ang) / doc.height];
        this.runBlur(src, this.scratchAFbo!, doc, dir, (params.distance ?? 0) * k);
        this.runMix(src, this.scratchA!, dstFbo, doc, mask);
        break;
      }
      case 'sharpen':
        this.ensureScratch(doc);
        this.runBlur(src, this.scratchAFbo!, doc, [1 / doc.width, 0], 2 * k);
        this.runBlur(this.scratchA!, this.scratchBFbo!, doc, [0, 1 / doc.height], 2 * k);
        this.runSharpen(src, this.scratchB!, dstFbo, doc, params.amount ?? 0, mask);
        break;
      case 'bloom':
        this.runBloom(src, dstFbo, doc, params, mask, k);
        break;
      case 'curves':
        this.runCurves(src, dstFbo, doc, params, params.curveMode ?? 'smooth', mask);
        break;
      case 'line-art':
        if (params.lineMode === 'xdog') this.runXDoG(src, dstFbo, doc, params, k);
        else this.runLineArt(src, dstFbo, doc, params, k);
        break;
      case 'clouds':
      case 'fog':
      case 'smoke':
      case 'nebula':
        this.runClouds(dstFbo, doc, params, mask, 0, ctx);
        break;
      case 'starfield':
        this.runClouds(dstFbo, doc, params, mask, 1, ctx);
        break;
      case 'tilt-shift':
      case 'iris-blur':
      case 'field-blur':
        this.runGallery(kind, params, src, dstFbo, doc, mask, ctx);
        break;
      case 'spin-blur':
        this.runSpin(params, src, dstFbo, doc, mask);
        break;
      case 'light-rays':
        this.runLightRays(src, dstFbo, doc, params, mask);
        break;
      case 'lens-flare':
        this.runLensFlare(dstFbo, doc, params, mask, ctx);
        break;
      case 'gradient-fill':
        this.runGradientFill(dstFbo, doc, params, mask, ctx);
        break;
      case 'solid-fill':
        this.runSolidFill(dstFbo, doc, params, mask);
        break;
      case 'pattern-fill':
        this.runPatternFill(dstFbo, doc, params, mask, ctx);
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
    ctx?: AdjustCtx,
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
      gl.uniform1f(u('u_mixLight'), params.hsMixLight ? 1 : 0);
    } else if (kind === 'color-balance') {
      gl.uniform3f(u('u_sh'), params.cbShadowCR ?? 0, params.cbShadowMG ?? 0, params.cbShadowYB ?? 0);
      gl.uniform3f(u('u_mid'), params.cyanRed ?? 0, params.magentaGreen ?? 0, params.yellowBlue ?? 0);
      gl.uniform3f(u('u_hi'), params.cbHighCR ?? 0, params.cbHighMG ?? 0, params.cbHighYB ?? 0);
      gl.uniform1f(u('u_keepLum'), params.preserveLum === false ? 0 : 1);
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
    } else if (kind === 'exposure') {
      gl.uniform1f(u('u_gain'), Math.pow(2, params.exposure ?? 0));
      gl.uniform1f(u('u_offset'), params.expOffset ?? 0);
      gl.uniform1f(u('u_invGamma'), 1 / Math.max(0.01, params.expGamma ?? 1));
    } else if (kind === 'vibrance') {
      gl.uniform1f(u('u_vib'), params.vibrance ?? 0);
      gl.uniform1f(u('u_sat'), params.vibSaturation ?? 0);
    } else if (kind === 'photo-filter') {
      const c = params.filterColor ?? [236 / 255, 138 / 255, 0];
      gl.uniform3f(u('u_filter'), c[0], c[1], c[2]);
      gl.uniform1f(u('u_density'), params.filterDensity ?? 0.25);
      gl.uniform1f(u('u_keepLum'), params.preserveLum === false ? 0 : 1);
    } else if (kind === 'color-lookup') {
      const lut = params.lut ? parsedLut(params.lut) : null;
      const n = lut ? this.uploadCube(lut) : this.uploadCube(IDENTITY_LUT);
      const l = lut ?? IDENTITY_LUT;
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_3D, this.cubeTexture);
      gl.uniform1i(u('u_cube'), 5);
      gl.uniform1f(u('u_size'), n);
      gl.uniform3f(u('u_dmin'), l.domainMin[0], l.domainMin[1], l.domainMin[2]);
      gl.uniform3f(u('u_dscale'), ...([0, 1, 2].map((i) => 1 / (l.domainMax[i] - l.domainMin[i])) as [number, number, number]));
      gl.activeTexture(gl.TEXTURE0);
    } else if (kind === 'cmyk-selective-color') {
      const v = new Float32Array(SC_RANGES.length * 4);
      (params.scCmyk ?? []).forEach((x, i) => i < v.length && (v[i] = x));
      gl.uniform4fv(u('u_sc'), v);
      gl.uniform1f(u('u_abs'), params.scMethod === 'absolute' ? 1 : 0);
    } else if (kind === 'channel-mixer') {
      const m = channelMixerMatrix(params);
      gl.uniformMatrix3fv(u('u_mix'), false, m.matrix);
      gl.uniform3f(u('u_const'), m.constant[0], m.constant[1], m.constant[2]);
    } else if (kind === 'black-white') {
      const d = BW_DEFAULT_WEIGHTS;
      gl.uniform1f(u('u_amount'), params.amount ?? 1);
      gl.uniform3f(u('u_wPrim'), params.bwReds ?? d.bwReds, params.bwGreens ?? d.bwGreens, params.bwBlues ?? d.bwBlues);
      gl.uniform3f(u('u_wSec'), params.bwYellows ?? d.bwYellows, params.bwCyans ?? d.bwCyans, params.bwMagentas ?? d.bwMagentas);
      const t = params.bwTintColor ?? [225 / 255, 211 / 255, 179 / 255];
      gl.uniform1f(u('u_tint'), params.bwTint ? 1 : 0);
      gl.uniform3f(u('u_tintColor'), t[0], t[1], t[2]);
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
      gl.uniform2f(u('u_size'), doc.width, doc.height);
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
      const amount = params.amount ?? 0;
      gl.uniform1f(u('u_amount'), amount);
      gl.uniform1f(u('u_seed'), params.genSeed ?? 23);
      gl.uniform1f(u('u_dir'), params.glitchDir === 'vertical' ? 1 : 0);
      gl.uniform1f(u('u_bands'), Math.max(2, Math.min(200, params.glitchBands ?? 24)));
      gl.uniform1f(u('u_split'), Math.max(0, Math.min(1, params.glitchSplit ?? amount * 0.4)));
    } else {
      this.distortUniforms(kind, params, doc, u);
    }
    // Where the stage sits in the document (kinds that use positions; v0.240.3).
    const view = ctx?.view;
    gl.uniform3f(u('u_view'), view?.x ?? 0, view?.y ?? 0, view?.scale ?? 1);
    gl.uniform2f(u('u_docSize'), ctx?.docSize?.width ?? doc.width, ctx?.docSize?.height ?? doc.height);
    // Scene-linear docs: run the colour op in perceptual sRGB so it matches 8-bit.
    gl.uniform1f(u('u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  /** Uniforms for round 18's Blur / Distort / Pixelate / Stylize kinds. */
  private distortUniforms(
    kind: AdjustmentKind,
    params: AdjustmentParams,
    doc: Size,
    u: (name: string) => WebGLUniformLocation | null,
  ): void {
    const gl = this.gl;
    const rad = (deg: number) => (deg * Math.PI) / 180;
    // Twirl and pinch reach: a fraction of half the shorter side, so 100% is
    // the largest circle that fits the canvas.
    const reach = () => Math.max(1, (params.extent ?? 0.8) * 0.5 * Math.min(doc.width, doc.height));
    gl.uniform2f(u('u_size'), doc.width, doc.height);
    gl.uniform2f(u('u_center'), (params.centerX ?? 0.5) * doc.width, (params.centerY ?? 0.5) * doc.height);
    switch (kind) {
      case 'radial-blur':
        gl.uniform1f(u('u_amount'), Math.max(0, Math.min(1, params.amount ?? 0)));
        gl.uniform1f(u('u_mode'), params.radialMode === 'spin' ? 0 : 1);
        break;
      case 'twirl':
        gl.uniform1f(u('u_radius'), reach());
        gl.uniform1f(u('u_angle'), rad(params.angle ?? 0));
        break;
      case 'pinch':
        gl.uniform1f(u('u_radius'), reach());
        gl.uniform1f(u('u_amount'), Math.max(-1, Math.min(1, params.amount ?? 0)));
        break;
      case 'ripple':
        gl.uniform1f(u('u_amp'), Math.max(0, params.amplitude ?? 0));
        gl.uniform1f(u('u_len'), Math.max(2, params.wavelength ?? 60));
        gl.uniform1f(u('u_angle'), rad(params.angle ?? 0));
        break;
      case 'polar-coordinates':
        gl.uniform1f(u('u_mode'), params.polarMode === 'to-rect' ? 1 : 0);
        break;
      case 'mosaic':
      case 'crystallize':
        gl.uniform1f(u('u_cell'), Math.max(2, params.cellSize ?? 16));
        gl.uniform1f(u('u_seed'), 1.0);
        break;
      case 'emboss': {
        // Screen convention for the light angle (counter-clockwise, 0 = from
        // the right); the document is y-down, hence the minus on y.
        const a = rad(params.angle ?? 135);
        const h = Math.max(0.5, params.distance ?? 3);
        gl.uniform2f(u('u_dir'), Math.cos(a) * h, -Math.sin(a) * h);
        gl.uniform1f(u('u_amount'), Math.max(0, params.amount ?? 0.5));
        gl.uniform1f(u('u_mono'), (params.mono ?? true) ? 1 : 0);
        break;
      }
      case 'oil-paint':
        gl.uniform1f(u('u_radius'), Math.max(1, params.radius ?? 8));
        gl.uniform1f(u('u_sharp'), 1 + Math.max(0, Math.min(1, params.amount ?? 0.5)) * 5);
        break;
      case 'wind': {
        const a = rad(params.angle ?? 0);
        gl.uniform2f(u('u_dir'), Math.cos(a), -Math.sin(a));
        gl.uniform1f(u('u_len'), Math.max(0, params.distance ?? 40));
        gl.uniform1f(u('u_amount'), Math.max(0, Math.min(1, params.amount ?? 0.6)));
        break;
      }
    }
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

  /**
   * Where a generated kind draws (v0.241.6): sets `u_view` / `u_stage` for
   * `genPx()` and returns the document's size, which every position, centre
   * and scale is measured in. On a region stage `out` (the render size) is
   * the stage; elsewhere it is the document and this is the identity.
   */
  private genView(program: WebGLProgram, out: Size, ctx: AdjustCtx | undefined): Size {
    const gl = this.gl;
    const v = ctx?.view;
    gl.uniform3f(gl.getUniformLocation(program, 'u_view'), v?.x ?? 0, v?.y ?? 0, v?.scale ?? 1);
    gl.uniform2f(gl.getUniformLocation(program, 'u_stage'), out.width, out.height);
    return v && ctx?.docSize ? ctx.docSize : out;
  }

  /** Procedural clouds (fBm) — synthesize into `dstFbo`, selection-masked. No
   *  source read. Premultiplied output; the caller composites onto the layer. */
  private runClouds(dstFbo: WebGLFramebuffer, doc: Size, params: AdjustmentParams, mask: WebGLTexture | null, mode: 0 | 1, ctx?: AdjustCtx): void {
    const gl = this.gl;
    const program = this.programs.clouds;
    gl.useProgram(program);
    this.bindMask(program, mask, this.whiteTex());
    const u = (name: string) => gl.getUniformLocation(program, name);
    const D = this.genView(program, doc, ctx);
    gl.uniform1f(u('u_mode'), mode);
    gl.uniform2f(u('u_res'), D.width, D.height);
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
    /** Stage px per doc px on a region stage (v0.241.7): the offset is in doc px. */
    k = 1,
  ): void {
    const gl = this.gl;
    const program = this.programs['line-art'];
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    const u = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform2f(u('u_texel'), 1 / doc.width, 1 / doc.height);
    gl.uniform1f(u('u_thickness'), (params.radius ?? 1) * k);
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
    /** Stage px per doc px on a region stage (v0.241.7): σ is in doc px. */
    scale = 1,
  ): void {
    const gl = this.gl;
    this.ensureScratch(doc);
    this.ensureXDoGBuffers(doc);

    // 1. luminance pre-pass.
    gl.useProgram(this.programs.lum);
    this.bindTex(this.programs.lum, 'u_src', src, 0);
    this.drawTo(this.lumFbo!, doc);

    // 2. two separable Gaussian blurs of the luminance (σ and k·σ).
    const sigma = Math.max(0.8, params.radius ?? 2) * scale;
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
    k = 1,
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
    const radius = (params.radius ?? 15) * k;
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

  /** `dir` is in uv units, so the spread is in doc px whatever size `out`
   *  (the target's size, default the document) is. */
  private runBlur(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    dir: [number, number],
    radius: number,
    out: Size = doc,
  ): void {
    const gl = this.gl;
    const program = this.programs.blur;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    gl.uniform2f(gl.getUniformLocation(program, 'u_dir'), dir[0], dir[1]);
    gl.uniform1f(gl.getUniformLocation(program, 'u_radius'), radius);
    this.drawTo(dstFbo, out);
  }

  /** Tilt-Shift / Iris / Field blur: build three blur levels, then blend by the
   *  per-pixel amount the geometry gives (GALLERY_SRC). */
  private runGallery(
    kind: AdjustmentKind,
    params: AdjustmentParams,
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    mask: WebGLTexture | null,
    ctx?: AdjustCtx,
  ): void {
    const gl = this.gl;
    const R = kind === 'field-blur' ? fieldBlurMax(params) : Math.max(0, params.radius ?? 0);
    const hs = this.ensureGallery(doc);
    // Region stage (v0.241.7): the blur levels are radii in doc px, read
    // k× as far in stage px; the focus geometry is in the document's px.
    const view = ctx?.view;
    const k = view?.scale ?? 1;
    const D = view && ctx?.docSize ? ctx.docSize : doc;
    const radii = [R / 4, R / 2, R].map((r) => r * k);
    const bokeh = Math.max(0, Math.min(1, params.bokeh ?? 0));
    for (let i = 0; i < 3; i++) {
      if (bokeh > 0) {
        // A light pre-blur (into [4]), then the highlight-weighted disc.
        this.runBlur(src, this.galFbo[0], doc, [1 / doc.width, 0], radii[i] / 8, hs);
        this.runBlur(this.galTex[0], this.galFbo[4], doc, [0, 1 / doc.height], radii[i] / 8, hs);
        this.runBokeh(this.galTex[4], this.galFbo[i + 1], doc, hs, radii[i], bokeh, params.bokehRange ?? 0.75);
      } else {
        this.runBlur(src, this.galFbo[0], doc, [1 / doc.width, 0], radii[i], hs);
        this.runBlur(this.galTex[0], this.galFbo[i + 1], doc, [0, 1 / doc.height], radii[i], hs);
      }
    }
    const program = this.programs.gallery;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    this.bindMask(program, mask, src);
    this.bindTex(program, 'u_l1', this.galTex[1], 2);
    this.bindTex(program, 'u_l2', this.galTex[2], 3);
    this.bindTex(program, 'u_l3', this.galTex[3], 4);
    const u = (name: string) => gl.getUniformLocation(program, name);
    const a = ((params.angle ?? 0) * Math.PI) / 180;
    const minSide = Math.min(D.width, D.height);
    gl.uniform2f(u('u_size'), doc.width, doc.height);
    gl.uniform3f(u('u_view'), view?.x ?? 0, view?.y ?? 0, k);
    gl.uniform2f(u('u_center'), (params.centerX ?? 0.5) * D.width, (params.centerY ?? 0.5) * D.height);
    gl.uniform2f(u('u_u'), Math.cos(a), -Math.sin(a));
    gl.uniform2f(u('u_n'), Math.sin(a), Math.cos(a));
    gl.uniform1f(u('u_mode'), kind === 'tilt-shift' ? 0 : kind === 'iris-blur' ? 1 : 2);
    gl.uniform1f(u('u_focus'), Math.max(0, params.focusSize ?? 0.1) * minSide);
    gl.uniform1f(u('u_falloff'), Math.max(0, params.falloffSize ?? 0.2) * minSide);
    const rx = Math.max(1, (params.extent ?? 0.6) * minSide * 0.5);
    gl.uniform1f(u('u_rx'), rx);
    gl.uniform1f(u('u_ry'), Math.max(1, rx * (params.aspect ?? 0.7)));
    gl.uniform1f(u('u_inner'), Math.max(0, Math.min(0.95, params.focus ?? 0.5)));
    const pins = (params.pins ?? []).slice(0, MAX_BLUR_PINS);
    const flat = new Float32Array(MAX_BLUR_PINS * 3);
    pins.forEach((q, i) => {
      flat[i * 3] = q.x * D.width;
      flat[i * 3 + 1] = q.y * D.height;
      flat[i * 3 + 2] = Math.max(0, q.blur);
    });
    gl.uniform3fv(u('u_pins'), flat);
    gl.uniform1i(u('u_pinCount'), pins.length);
    gl.uniform1f(u('u_max'), R);
    this.drawTo(dstFbo, doc);
  }

  /** One Light Bokeh level: the highlight-weighted disc gather (BOKEH_SRC). */
  private runBokeh(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    out: Size,
    radius: number,
    bokeh: number,
    range: number,
  ): void {
    const gl = this.gl;
    const program = this.programs.bokeh;
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    const u = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform2f(u('u_size'), doc.width, doc.height);
    // Same radius as the Gaussian level it replaces: BLUR_SRC's σ is radius/2,
    // and a uniform disc of radius R has σ = R/2 per axis too.
    gl.uniform1f(u('u_radius'), Math.max(1, radius));
    gl.uniform1f(u('u_bokeh'), bokeh);
    gl.uniform1f(u('u_range'), Math.max(0, Math.min(0.99, range)));
    this.drawTo(dstFbo, out);
  }

  /** Spin blur inside an ellipse (SPIN_SRC). */
  private runSpin(
    params: AdjustmentParams,
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    const program = this.programs['spin-blur'];
    gl.useProgram(program);
    this.bindTex(program, 'u_src', src, 0);
    this.bindMask(program, mask, src);
    const u = (name: string) => gl.getUniformLocation(program, name);
    const a = ((params.angle ?? 0) * Math.PI) / 180;
    const rx = Math.max(1, (params.extent ?? 0.4) * Math.min(doc.width, doc.height) * 0.5);
    gl.uniform2f(u('u_size'), doc.width, doc.height);
    gl.uniform2f(u('u_center'), (params.centerX ?? 0.5) * doc.width, (params.centerY ?? 0.5) * doc.height);
    gl.uniform2f(u('u_u'), Math.cos(a), -Math.sin(a));
    gl.uniform2f(u('u_n'), Math.sin(a), Math.cos(a));
    gl.uniform1f(u('u_rx'), rx);
    gl.uniform1f(u('u_ry'), Math.max(1, rx * (params.aspect ?? 1)));
    gl.uniform1f(u('u_inner'), Math.max(0, Math.min(0.95, params.focus ?? 0.8)));
    gl.uniform1f(u('u_spin'), ((params.spin ?? 0) * Math.PI) / 180);
    gl.uniform1f(u('u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  /** Light rays: Bloom's bright-pass → rays toward the source (half res) →
   *  Bloom's screen combine over the source. */
  private runLightRays(
    src: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    params: AdjustmentParams,
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    this.ensureScratch(doc);
    const hs = this.ensureGallery(doc);
    const bright = this.programs['bloom-bright'];
    gl.useProgram(bright);
    this.bindTex(bright, 'u_src', src, 0);
    gl.uniform1f(gl.getUniformLocation(bright, 'u_threshold'), params.threshold ?? 0.6);
    this.drawTo(this.scratchAFbo!, doc);

    const rays = this.programs.rays;
    gl.useProgram(rays);
    this.bindTex(rays, 'u_src', this.scratchA!, 0);
    const u = (name: string) => gl.getUniformLocation(rays, name);
    gl.uniform2f(u('u_size'), doc.width, doc.height);
    gl.uniform2f(u('u_center'), (params.centerX ?? 0.5) * doc.width, (params.centerY ?? 0.3) * doc.height);
    gl.uniform1f(u('u_len'), Math.max(0, Math.min(1, params.extent ?? 0.5)));
    const t = params.tint ?? [1, 1, 1];
    gl.uniform3f(u('u_tint'), t[0], t[1], t[2]);
    this.drawTo(this.galFbo[1], hs);

    const combine = this.programs['bloom-combine'];
    gl.useProgram(combine);
    this.bindTex(combine, 'u_src', src, 0);
    this.bindMask(combine, mask, src);
    this.bindTex(combine, 'u_bloom', this.galTex[1], 2);
    gl.uniform1f(gl.getUniformLocation(combine, 'u_intensity'), Math.max(0, params.amount ?? 0.6));
    gl.uniform1f(gl.getUniformLocation(combine, 'u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  /** Lens flare — synthesized, selection-masked, no source read. */
  private runLensFlare(dstFbo: WebGLFramebuffer, doc: Size, params: AdjustmentParams, mask: WebGLTexture | null, ctx?: AdjustCtx): void {
    const gl = this.gl;
    const program = this.programs['lens-flare'];
    gl.useProgram(program);
    this.bindMask(program, mask, this.whiteTex());
    const u = (name: string) => gl.getUniformLocation(program, name);
    const D = this.genView(program, doc, ctx);
    gl.uniform2f(u('u_size'), D.width, D.height);
    gl.uniform2f(u('u_center'), (params.centerX ?? 0.3) * D.width, (params.centerY ?? 0.3) * D.height);
    gl.uniform1f(u('u_scale'), Math.max(8, (params.extent ?? 0.5) * Math.min(D.width, D.height)));
    gl.uniform1f(u('u_amount'), Math.max(0, params.amount ?? 0.8));
    const t = params.tint ?? [1, 0.9, 0.75];
    gl.uniform3f(u('u_tint'), t[0], t[1], t[2]);
    gl.uniform1f(u('u_streak'), params.flareStreak ? 1 : 0);
    this.drawTo(dstFbo, doc);
  }

  // ── Pattern textures ──
  // Keyed by what they show: a built-in's id + colours, or the image data URL
  // itself. A few small textures; a handful of imported 512² images at most.
  private patternTex = new Map<string, { tex: WebGLTexture; w: number; h: number }>();
  private patternPending = new Map<string, Promise<void>>();
  /** Images that would not decode: not retried every frame, not waited for. */
  private patternFailed = new Set<string>();
  private static readonly PATTERN_CACHE = 16;
  /** Called when an imported pattern finishes decoding (the engine redraws). */
  onAsyncReady: (() => void) | null = null;

  private patternKey(p: AdjustmentParams): string {
    if (p.patternImage) return p.patternImage;
    const a = p.patternColorA ?? [0, 0, 0];
    const b = p.patternColorB ?? [1, 1, 1];
    return `builtin:${p.patternId ?? 'checker'}:${a.join(',')}:${b.join(',')}`;
  }

  private uploadPattern(key: string, w: number, h: number, src: TexImageSource | Uint8ClampedArray): void {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (src instanceof Uint8ClampedArray) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(src.buffer, src.byteOffset, src.byteLength));
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.patternTex.set(key, { tex, w, h });
    // Small LRU: drop the oldest beyond the cap (Map keeps insertion order).
    while (this.patternTex.size > AdjustmentRenderer.PATTERN_CACHE) {
      const [oldKey, old] = this.patternTex.entries().next().value as [string, { tex: WebGLTexture }];
      gl.deleteTexture(old.tex);
      this.patternTex.delete(oldKey);
    }
  }

  /** The pattern texture for these params, or null while an imported image is
   *  still decoding (it starts the decode). */
  private patternTexture(p: AdjustmentParams): { tex: WebGLTexture; w: number; h: number } | null {
    const key = this.patternKey(p);
    const hit = this.patternTex.get(key);
    if (hit) {
      this.patternTex.delete(key); // refresh its LRU position
      this.patternTex.set(key, hit);
      return hit;
    }
    if (!p.patternImage) {
      const t = patternPixels(p.patternId ?? 'checker', p.patternColorA ?? [0, 0, 0], p.patternColorB ?? [1, 1, 1]);
      this.uploadPattern(key, t.width, t.height, t.data);
      return this.patternTex.get(key)!;
    }
    if (this.patternFailed.has(key)) return null;
    if (!this.patternPending.has(key)) {
      const url = p.patternImage;
      const job = fetch(url)
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b))
        .then((bmp) => {
          this.uploadPattern(key, bmp.width, bmp.height, bmp);
          bmp.close();
          this.onAsyncReady?.();
        })
        .catch(() => {
          // Undecodable image: the layer stays empty rather than crashing.
          this.patternFailed.add(key);
        })
        .finally(() => this.patternPending.delete(key));
      this.patternPending.set(key, job);
    }
    return null;
  }

  /** Is this pattern layer's texture ready? (Bakes must not run before.) */
  isPatternReady(p: AdjustmentParams): boolean {
    const key = this.patternKey(p);
    return !p.patternImage || this.patternTex.has(key) || this.patternFailed.has(key);
  }

  /** Start decoding (if needed) and resolve once every pending pattern is in. */
  async patternsReady(params: AdjustmentParams[] = []): Promise<void> {
    for (const p of params) if (p.patternImage) this.patternTexture(p);
    await Promise.all([...this.patternPending.values()]);
  }

  /** Pattern fill — a tile repeated, scaled, rotated and offset. */
  private runPatternFill(dstFbo: WebGLFramebuffer, doc: Size, params: AdjustmentParams, mask: WebGLTexture | null, ctx?: AdjustCtx): void {
    const gl = this.gl;
    const pat = this.patternTexture(params);
    if (!pat) {
      // Still decoding: nothing yet (onAsyncReady will redraw).
      gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
      gl.viewport(0, 0, doc.width, doc.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    const program = this.programs['pattern-fill'];
    gl.useProgram(program);
    this.bindMask(program, mask, this.whiteTex());
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, pat.tex);
    const u = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1i(u('u_pat'), 5);
    const scale = Math.max(0.05, params.patternScale ?? 1);
    const D = this.genView(program, doc, ctx);
    gl.uniform2f(u('u_size'), D.width, D.height);
    gl.uniform2f(u('u_origin'), (params.patternOffX ?? 0) * D.width, (params.patternOffY ?? 0) * D.height);
    gl.uniform2f(u('u_tile'), pat.w * scale, pat.h * scale);
    const a = ((params.patternAngle ?? 0) * Math.PI) / 180;
    gl.uniform2f(u('u_rot'), Math.cos(a), Math.sin(a));
    gl.uniform1f(u('u_linear'), isFloatColor(gl) ? 1 : 0);
    this.drawTo(dstFbo, doc);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Solid Color fill — one colour, no source read. */
  private runSolidFill(dstFbo: WebGLFramebuffer, doc: Size, params: AdjustmentParams, mask: WebGLTexture | null): void {
    const gl = this.gl;
    const program = this.programs['solid-fill'];
    gl.useProgram(program);
    this.bindMask(program, mask, this.whiteTex());
    const c = params.fillColor ?? [0, 0, 0];
    const lc = isFloatColor(gl) ? rgbToLinear(c) : c;
    gl.uniform3f(gl.getUniformLocation(program, 'u_color'), lc[0], lc[1], lc[2]);
    this.drawTo(dstFbo, doc);
  }

  /** Gradient fill — the stops baked into a lookup texture, no source read. */
  private runGradientFill(dstFbo: WebGLFramebuffer, doc: Size, params: AdjustmentParams, mask: WebGLTexture | null, ctx?: AdjustCtx): void {
    const gl = this.gl;
    const program = this.programs['gradient-fill'];
    gl.useProgram(program);
    this.bindMask(program, mask, this.whiteTex());
    const raw = params.fillStops && params.fillStops.length > 0 ? params.fillStops : defaultParams('gradient-fill').fillStops!;
    const stops = params.gradReverse ? reverseStops(raw) : raw;
    gl.activeTexture(gl.TEXTURE5);
    this.fillLutTexture = uploadGradientLut(gl, this.fillLutTexture, stops, isFloatColor(gl));
    gl.uniform1i(gl.getUniformLocation(program, 'u_lut'), 5);
    const u = (name: string) => gl.getUniformLocation(program, name);
    const D = this.genView(program, doc, ctx);
    gl.uniform2f(u('u_size'), D.width, D.height);
    gl.uniform2f(u('u_a'), (params.gradAX ?? 0.5) * D.width, (params.gradAY ?? 0) * D.height);
    gl.uniform2f(u('u_b'), (params.gradBX ?? 0.5) * D.width, (params.gradBY ?? 1) * D.height);
    gl.uniform1i(u('u_shape'), shapeUniform(params.gradShape));
    this.drawTo(dstFbo, doc);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Allocate (or resize) the five half-resolution gallery buffers. */
  private ensureGallery(doc: Size): Size {
    const hs = { width: Math.max(1, Math.ceil(doc.width / 2)), height: Math.max(1, Math.ceil(doc.height / 2)) };
    if (this.galSize?.width === hs.width && this.galSize.height === hs.height) return hs;
    this.disposeGallery();
    const gl = this.gl;
    for (let i = 0; i < 5; i++) {
      const t = createTexture(gl, hs.width, hs.height);
      this.galTex.push(t);
      this.galFbo.push(createFramebuffer(gl, t));
    }
    this.galSize = hs;
    return hs;
  }

  private disposeGallery(): void {
    const gl = this.gl;
    for (const f of this.galFbo) gl.deleteFramebuffer(f);
    for (const t of this.galTex) gl.deleteTexture(t);
    this.galTex = [];
    this.galFbo = [];
    this.galSize = null;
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
    if (this.fillLutTexture) gl.deleteTexture(this.fillLutTexture);
    if (this.cubeTexture) gl.deleteTexture(this.cubeTexture);
    for (const p of this.patternTex.values()) gl.deleteTexture(p.tex);
    this.patternTex.clear();
    this.disposeScratch();
    this.disposeXDoGBuffers();
    this.disposeGallery();
  }
}

/**
 * The Channel Mixer as a column-major mat3 (column = source channel) plus the
 * per-channel constant. Monochrome uses the grey row for all three outputs.
 */
export function channelMixerMatrix(p: AdjustmentParams): { matrix: Float32Array; constant: [number, number, number] } {
  const rows: [number, number, number, number][] = p.mixMono
    ? Array.from({ length: 3 }, () => [p.mixKR ?? 0.4, p.mixKG ?? 0.4, p.mixKB ?? 0.2, p.mixKC ?? 0] as [number, number, number, number])
    : [
        [p.mixRR ?? 1, p.mixRG ?? 0, p.mixRB ?? 0, p.mixRC ?? 0],
        [p.mixGR ?? 0, p.mixGG ?? 1, p.mixGB ?? 0, p.mixGC ?? 0],
        [p.mixBR ?? 0, p.mixBG ?? 0, p.mixBB ?? 1, p.mixBC ?? 0],
      ];
  // Column-major: element (row r, col c) at c * 3 + r.
  const matrix = new Float32Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) matrix[c * 3 + r] = rows[r][c];
  return { matrix, constant: [rows[0][3], rows[1][3], rows[2][3]] };
}

/** A 2³ identity table: what Color Lookup draws with no (or an unreadable) LUT. */
const IDENTITY_LUT: Lut3D = {
  size: 2,
  data: Float32Array.from({ length: 24 }, (_, i) => {
    const v = Math.floor(i / 3);
    const c = i % 3;
    return (v >> c) & 1;
  }),
  domainMin: [0, 0, 0],
  domainMax: [1, 1, 1],
};

/** Parsed tables — parsing a 33³ table is ~36k lines, so it happens once per
 *  table, not per frame. First by the params object (no work at all), then
 *  by the text (a copied params object, e.g. after undo). */
const lutByObject = new WeakMap<object, Lut3D | null>();
const lutByText = new Map<string, { format: LutFormat; lut: Lut3D | null }>();
export function parsedLut(lut: { format: LutFormat; text: string }): Lut3D | null {
  if (lutByObject.has(lut)) return lutByObject.get(lut)!;
  const hit = lutByText.get(lut.text);
  const parsed = hit && hit.format === lut.format ? hit.lut : parseLut(lut.format, lut.text);
  if (!hit) {
    if (lutByText.size >= 8) lutByText.delete(lutByText.keys().next().value!);
    lutByText.set(lut.text, { format: lut.format, lut: parsed });
  }
  lutByObject.set(lut, parsed);
  return parsed;
}
