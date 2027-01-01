import { createStore } from 'solid-js/store';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { BRUSH_PRESETS, DEFAULT_ERASER_PRESET, getPreset } from '../engine/brush/brush-presets';
import { GRAIN_FILL_DEFAULT } from '../engine/brush/brush-grain';
import type { CurveInterp, CurvePoint, SensorBinding } from '../engine/brush/dynamics';
import type { BlendMode } from '../engine/layer';
import { hexToRgb01, rgbBytesToHex } from '../engine/color/color';
import { tipRoundnessOf } from '../engine/brush/tip-form';
import { settingsState } from './settings-store';

const DEFAULT_SIZE_CURVE: CurvePoint[] = [
  { x: 0, y: 0.15 },
  { x: 1, y: 1 },
];
/** Editor starting curves for flow (pressure ramps it) and hardness (flat = the
 *  base hardness; drag down at low pressure to soften light touches). */
const DEFAULT_FLOW_CURVE: CurvePoint[] = [
  { x: 0, y: 0.3 },
  { x: 1, y: 1 },
];
const DEFAULT_HARDNESS_CURVE: CurvePoint[] = [
  { x: 0, y: 1 },
  { x: 1, y: 1 },
];

/**
 * Default interpolation for a parameter's editor curve: if the base brush ships
 * a pressure binding, keep its own interpolation (preserve the original look);
 * otherwise default to `smooth`, so freshly-shaped curves are smooth by default.
 */
function baseCurveMode(bindings: SensorBinding[] | undefined): CurveInterp {
  const binding = bindings?.find((b) => b.sensor === 'pressure');
  return binding ? (binding.interp ?? 'linear') : 'smooth';
}

/**
 * Brush store — the active preset plus the user's live overrides (size,
 * opacity, color). The engine receives a plain BrushSettings snapshot at
 * stroke start via effectiveBrush().
 */

interface BrushUiState {
  presetId: string;
  size: number;
  opacity: number;
  spacing: number;
  hardness: number;
  flow: number;
  sizePressure: number;
  flowPressure: number;
  smoothing: number;
  /** Opt-in pulled-string stabilizer (clean inking): on/off + strength 0..1. */
  stabilizer: boolean;
  stabilizerStrength: number;
  /** Non-buildup mode; a user toggle that persists across preset changes. */
  wash: boolean;
  /** Tilt → stamp-shape strength (0..1); adopts the preset default on switch. */
  tiltStrength: number;
  /** Pressure response exponent (~0.33..3); adopts the preset default. */
  pressureCurve: number;
  /** Brush tip id; adopts the preset default on switch, user-overridable. */
  tipId: string;
  /** Static tip roundness 0.05..1 (1 = round) and angle 0..360°; see tip-form. */
  tipRoundness: number;
  tipAngleDeg: number;
  /** For a colour (RGBA) tip: paint the tip's baked colours (true) or tint them
   *  to the picked colour (false). Ignored for plain alpha tips. */
  useTipColor: boolean;
  /** Colour-tip recolour: hue rotation (−0.5..0.5 of the wheel) + saturation and
   *  value multipliers (1 = unchanged). Changes the tip's baked paint colours. */
  tipHue: number;
  tipSat: number;
  tipVal: number;
  /** Grain pattern id ('none' = off), tile size (doc px), and strength 0..1. */
  grainId: string;
  grainScale: number;
  grainStrength: number;
  /** Grain movement 0..1: 0 = canvas-fixed tooth, 1 = grain rolls with the brush. */
  grainMove: number;
  /** Random grain placement per stroke (round 21); false = fixed to the canvas. */
  grainRandom: boolean;
  /** Share of a dab that reaches the tooth's valleys (grain.fill, v0.253.9). */
  grainFill: number;
  /** How strongly the DOCUMENT paper bites this brush, 0..1 (1 = full tooth). */
  paperResponse: number;
  /** Dual-brush mask tip id ('none' = off) + carve strength 0..1. */
  maskTipId: string;
  maskStrength: number;
  /** Per-dab colour dynamics (authoritative; seeded from the brush's
   *  `dynamics.color` on adopt). Random HSV jitter 0..1 + pressure→darken 0..1. */
  hueJitter: number;
  satJitter: number;
  valJitter: number;
  pressureDarken: number;
  /** Directional hue sweep along the stroke, signed −1..1 (fraction of the
   *  wheel). 0 = off. Drives a single stroke's colour gradient (e.g. Marigold's
   *  yellow→red petals). */
  hueShift: number;
  /** What drives {@link hueShift}: stroke `fade` (default) or pen `pressure`. */
  hueShiftSource: 'fade' | 'pressure';
  /** Optional "tip" colour (hex) for a two-colour load: the stroke blends from
   *  the current colour (base) toward this along the stroke. null = off. */
  tipColor: string | null;
  /** Random per-dab position scatter, fraction of brush size (0 = off). */
  scatter: number;
  /** Random per-dab rotation jitter 0..1 (→ ±jitter·π). */
  angleJitter: number;
  /** Random per-dab size jitter 0..1 (shrinks dabs randomly toward 1−jitter). */
  sizeJitter: number;
  /** Random per-gap spacing jitter 0..1 (irregular dab cadence). */
  spacingJitter: number;
  /** Wet mixing (Mixer-Brush). wetness 0 = dry; load = reservoir; mix = canvas ratio. */
  wetness: number;
  wetLoad: number;
  wetMix: number;
  /**
   * Blend mode (v0.156.0) — the same brush, blending instead of depositing:
   * it runs through the wet mixer with its OWN tip shaping each dab (so the
   * mark keeps its texture), pulls its colour from the canvas, and levels the
   * impasto it crosses rather than piling more on. Rebelle's blend brush, and
   * the missing half of oil painting: Wet ("Oil") is dilution, Load
   * ("Pigment") is how much of your colour still goes down.
   */
  blend: boolean;
  /**
   * True when turning Blend ON is what made this brush wet (it was dry). Turning
   * Blend off then puts it back to dry — without this, toggling the blender on
   * and off silently converted a dry brush into a wet one, which reads as the
   * brush breaking (its tip colour and texture quietly stop applying).
   */
  blendWetted: boolean;
  /** Wet-engine fluid brush (live watercolor): water per dab (0 = not a fluid
   *  brush) and pigment load (0 = pure water). Seeded from the preset. */
  fluidWater: number;
  fluidPigment: number;
  /** Re-wet lift strength (Water brush: dissolves dried layer paint). */
  fluidRewet: number;
  /** Blow strength (directed air stream — pushes wet paint, deposits nothing). */
  fluidBlow: number;
  /** LIVE OILS: the wet session is viscous and non-drying. */
  fluidOil: boolean;
  /** Water halo (v0.199.2): water is laid this many times wider than the
   *  pigment, so the stroke wets its own surroundings and feathers into them
   *  (1 = no halo). */
  fluidHalo: number;
  /** Opacity linearization 0..1 (spacing-independent buildup); default 0.9. */
  opaqueLinearize: number;
  /** Stroke-end taper lengths in doc px (0 = off); the inker feel. */
  taperEntry: number;
  taperExit: number;
  /** Side-of-lead shading from the preset (v0.255.6); null = none. No
   *  control yet — it travels with the brush like its tip. */
  tiltShade: { from: number; size: number; flow: number } | null;
  /** Airbrush rate (dabs/sec) — sprays while held; 0 = off. */
  airbrushRate: number;
  /** How the stroke composites into the layer (default 'normal'). */
  blendMode: BlendMode;
  /** User-edited pressure→size response curve; null = use base/scalar. */
  sizeCurve: CurvePoint[] | null;
  /** Pressure→flow / pressure→hardness response curves; null = base/none. */
  flowCurve: CurvePoint[] | null;
  hardnessCurve: CurvePoint[] | null;
  /** Per-curve interpolation: 'smooth' (monotone cubic) or 'linear' segments. */
  sizeCurveMode: CurveInterp;
  flowCurveMode: CurveInterp;
  hardnessCurveMode: CurveInterp;
  /** Speed→squash amount (0 = round, 1 = strong elliptical squash when fast). */
  squash: number;
  /** Speed→spin amount (0 = none, 1 = up to a full turn added when fast). */
  spin: number;
  /** Velocity sensitivity 0..1: fast strokes thin the line (speedSize) and
   *  lighten the paint (speedFlow). Works with a mouse (no pressure needed). */
  speedSize: number;
  speedFlow: number;
  /**
   * Full base settings when a custom/library brush is active (carries the
   * fields not exposed as overrides: spacing, hardness, flow, *Pressure,
   * smoothing, base dynamics). null = a built-in preset is the base.
   */
  customBase: BrushSettings | null;
}

/** Wet settings from a brush, honouring the legacy scalar `wetMix` (old saved brushes). */
function wetFrom(
  b: BrushSettings,
): { wetness: number; load: number; mix: number; blend?: number } {
  if (b.wet) return b.wet;
  const legacy = (b as { wetMix?: number }).wetMix;
  if (legacy && legacy > 0) return { wetness: 0.75, load: 1, mix: 1 - legacy };
  return { wetness: 0, load: 1, mix: 0.5 };
}

/** Seed the live colour-dynamics sliders from a brush's `dynamics.color` so the
 *  panel reflects (and can edit/disable) the preset/saved brush's own values. */
function colorFrom(b: BrushSettings): {
  hueJitter: number;
  satJitter: number;
  valJitter: number;
  pressureDarken: number;
  hueShift: number;
  hueShiftSource: 'fade' | 'pressure';
  tipColor: string | null;
} {
  const c = b.dynamics?.color;
  return {
    hueJitter: c?.hue ?? 0,
    satJitter: c?.sat ?? 0,
    valJitter: c?.val ?? 0,
    pressureDarken: c?.pressureDarken ?? 0,
    hueShift: c?.hueShift ?? 0,
    hueShiftSource: c?.hueShiftSource ?? 'fade',
    tipColor: c?.toColor
      ? rgbBytesToHex(c.toColor[0] * 255, c.toColor[1] * 255, c.toColor[2] * 255)
      : null,
  };
}

/** A brush's tip angle wrapped into 0..360°; junk from disk reads as 0. */
function tipAngleDegOf(b: { tipAngleDeg?: number }): number {
  const d = b.tipAngleDeg;
  return typeof d === 'number' && Number.isFinite(d) ? ((d % 360) + 360) % 360 : 0;
}

const first = BRUSH_PRESETS[0];
const firstWet = wetFrom(first);
const firstFluid = first.fluid ?? { water: 0, pigment: 0 };

const [state, setState] = createStore<BrushUiState>({
  presetId: first.id,
  size: first.size,
  opacity: first.opacity,
  spacing: first.spacing,
  hardness: first.hardness,
  flow: first.flow,
  sizePressure: first.sizePressure,
  flowPressure: first.flowPressure,
  smoothing: first.smoothing,
  stabilizer: first.stabilizer?.enabled ?? false,
  stabilizerStrength: first.stabilizer?.strength ?? 0.5,
  wash: false,
  tiltStrength: first.tiltStrength,
  pressureCurve: first.pressureCurve,
  tipId: first.tipId,
  tipRoundness: tipRoundnessOf(first),
  tipAngleDeg: tipAngleDegOf(first),
  useTipColor: first.useTipColor ?? false,
  tipHue: first.tipRecolor?.hue ?? 0,
  tipSat: first.tipRecolor?.sat ?? 1,
  tipVal: first.tipRecolor?.val ?? 1,
  grainId: first.grain?.id ?? 'none',
  grainScale: first.grain?.scale ?? 160,
  grainStrength: first.grain?.strength ?? 0.5,
  grainMove: first.grain?.move ?? 0,
  grainRandom: first.grain?.random ?? false,
  grainFill: first.grain?.fill ?? GRAIN_FILL_DEFAULT,
  paperResponse: first.paperResponse ?? 1,
  maskTipId: first.maskTip?.id ?? 'none',
  maskStrength: first.maskTip?.strength ?? 0.7,
  ...colorFrom(first),
  scatter: first.dynamics?.scatter ?? 0,
  angleJitter: first.dynamics?.rotation?.jitter ?? 0,
  sizeJitter: 0,
  flowCurve: null,
  hardnessCurve: null,
  squash: 0,
  spin: 0,
  speedSize: first.speedSize ?? 0,
  speedFlow: first.speedFlow ?? 0,
  spacingJitter: first.spacingJitter ?? 0,
  wetness: firstWet.wetness,
  wetLoad: firstWet.load,
  wetMix: firstWet.mix,
  blend: (firstWet.blend ?? 0) > 0,
  blendWetted: false,
  fluidWater: firstFluid.water,
  fluidPigment: firstFluid.pigment,
  fluidRewet: firstFluid.rewet ?? 0,
  fluidBlow: firstFluid.blow ?? 0,
  fluidOil: firstFluid.oil ?? false,
  fluidHalo: firstFluid.halo ?? 1,
  opaqueLinearize: first.opaqueLinearize ?? 0.9,
  taperEntry: first.taper?.entry ?? 0,
  taperExit: first.taper?.exit ?? 0,
  tiltShade: first.tiltShade ? { ...first.tiltShade } : null,
  airbrushRate: first.airbrush?.rate ?? 0,
  blendMode: first.blendMode ?? 'normal',
  sizeCurve: null,
  sizeCurveMode: baseCurveMode(first.dynamics?.size),
  flowCurveMode: baseCurveMode(first.dynamics?.flow),
  hardnessCurveMode: baseCurveMode(first.dynamics?.hardness),
  customBase: null,
});

export const brushState = state;

export function setPreset(presetId: string): void {
  const preset = getPreset(presetId);
  const presetWet = wetFrom(preset);
  // Selecting a preset adopts its defaults (color and wash stay the user's).
  setState({
    presetId: preset.id,
    customBase: null,
    sizeCurve: null,
    sizeCurveMode: baseCurveMode(preset.dynamics?.size),
    flowCurveMode: baseCurveMode(preset.dynamics?.flow),
    hardnessCurveMode: baseCurveMode(preset.dynamics?.hardness),
    size: preset.size,
    opacity: preset.opacity,
    spacing: preset.spacing,
    hardness: preset.hardness,
    flow: preset.flow,
    sizePressure: preset.sizePressure,
    flowPressure: preset.flowPressure,
    smoothing: preset.smoothing,
    stabilizer: preset.stabilizer?.enabled ?? false,
    stabilizerStrength: preset.stabilizer?.strength ?? 0.5,
    tiltStrength: preset.tiltStrength,
    pressureCurve: preset.pressureCurve,
    tipId: preset.tipId,
    tipRoundness: tipRoundnessOf(preset),
    tipAngleDeg: tipAngleDegOf(preset),
    useTipColor: preset.useTipColor ?? false,
    tipHue: preset.tipRecolor?.hue ?? 0,
    tipSat: preset.tipRecolor?.sat ?? 1,
    tipVal: preset.tipRecolor?.val ?? 1,
    grainId: preset.grain?.id ?? 'none',
    grainScale: preset.grain?.scale ?? 160,
    grainStrength: preset.grain?.strength ?? 0.5,
    grainMove: preset.grain?.move ?? 0,
    grainRandom: preset.grain?.random ?? false,
    grainFill: preset.grain?.fill ?? GRAIN_FILL_DEFAULT,
    paperResponse: preset.paperResponse ?? 1,
    maskTipId: preset.maskTip?.id ?? 'none',
    maskStrength: preset.maskTip?.strength ?? 0.7,
    wetness: presetWet.wetness,
    wetLoad: presetWet.load,
    wetMix: presetWet.mix,
    blend: (presetWet.blend ?? 0) > 0,
    blendWetted: false,
    fluidWater: preset.fluid?.water ?? 0,
    fluidPigment: preset.fluid?.pigment ?? 0,
    fluidRewet: preset.fluid?.rewet ?? 0,
    fluidBlow: preset.fluid?.blow ?? 0,
    fluidOil: preset.fluid?.oil ?? false,
    fluidHalo: preset.fluid?.halo ?? 1,
    ...colorFrom(preset),
    scatter: preset.dynamics?.scatter ?? 0,
    angleJitter: preset.dynamics?.rotation?.jitter ?? 0,
    sizeJitter: 0,
    flowCurve: null,
    hardnessCurve: null,
    squash: 0,
    spin: 0,
    speedSize: preset.speedSize ?? 0,
    speedFlow: preset.speedFlow ?? 0,
    spacingJitter: preset.spacingJitter ?? 0,
    opaqueLinearize: preset.opaqueLinearize ?? 0.9,
    taperEntry: preset.taper?.entry ?? 0,
    taperExit: preset.taper?.exit ?? 0,
    tiltShade: preset.tiltShade ? { ...preset.tiltShade } : null,
    airbrushRate: preset.airbrush?.rate ?? 0,
    blendMode: preset.blendMode ?? 'normal',
  });
}

/** Apply a full brush (a saved/custom library brush) as the working brush. */
/** A brush file's `tiltShade`, kept only when sane (it comes from imported
 *  .happybrush files too): from 0..0.95, size 0.25..6, flow 0..1. */
export function coerceTiltShade(v: unknown): { from: number; size: number; flow: number } | null {
  if (!v || typeof v !== 'object') return null;
  const { from, size, flow } = v as Record<string, unknown>;
  if (typeof from !== 'number' || typeof size !== 'number' || typeof flow !== 'number') return null;
  if (![from, size, flow].every(Number.isFinite)) return null;
  return {
    from: Math.min(0.95, Math.max(0, from)),
    size: Math.min(6, Math.max(0.25, size)),
    flow: Math.min(1, Math.max(0, flow)),
  };
}

export function applyBrush(b: BrushSettings & { id?: string }): void {
  const bWet = wetFrom(b);
  setState({
    presetId: b.id ?? '',
    customBase: { ...b },
    sizeCurve: null,
    sizeCurveMode: baseCurveMode(b.dynamics?.size),
    flowCurveMode: baseCurveMode(b.dynamics?.flow),
    hardnessCurveMode: baseCurveMode(b.dynamics?.hardness),
    size: b.size,
    opacity: b.opacity,
    spacing: b.spacing,
    hardness: b.hardness,
    flow: b.flow,
    sizePressure: b.sizePressure,
    flowPressure: b.flowPressure,
    smoothing: b.smoothing,
    stabilizer: b.stabilizer?.enabled ?? false,
    stabilizerStrength: b.stabilizer?.strength ?? 0.5,
    wash: b.wash,
    tiltStrength: b.tiltStrength,
    pressureCurve: b.pressureCurve,
    tipId: b.tipId,
    tipRoundness: tipRoundnessOf(b),
    tipAngleDeg: tipAngleDegOf(b),
    useTipColor: b.useTipColor ?? false,
    tipHue: b.tipRecolor?.hue ?? 0,
    tipSat: b.tipRecolor?.sat ?? 1,
    tipVal: b.tipRecolor?.val ?? 1,
    grainId: b.grain?.id ?? 'none',
    grainScale: b.grain?.scale ?? 160,
    grainStrength: b.grain?.strength ?? 0.5,
    grainMove: b.grain?.move ?? 0,
    grainRandom: b.grain?.random ?? false,
    grainFill: b.grain?.fill ?? GRAIN_FILL_DEFAULT,
    paperResponse: b.paperResponse ?? 1,
    maskTipId: b.maskTip?.id ?? 'none',
    maskStrength: b.maskTip?.strength ?? 0.7,
    ...colorFrom(b),
    scatter: b.dynamics?.scatter ?? 0,
    angleJitter: b.dynamics?.rotation?.jitter ?? 0,
    sizeJitter: 0,
    flowCurve: null,
    hardnessCurve: null,
    squash: 0,
    spin: 0,
    speedSize: b.speedSize ?? 0,
    speedFlow: b.speedFlow ?? 0,
    spacingJitter: b.spacingJitter ?? 0,
    wetness: bWet.wetness,
    wetLoad: bWet.load,
    wetMix: bWet.mix,
    blend: (bWet.blend ?? 0) > 0,
    blendWetted: false,
    fluidWater: b.fluid?.water ?? 0,
    fluidPigment: b.fluid?.pigment ?? 0,
    fluidRewet: b.fluid?.rewet ?? 0,
    fluidBlow: b.fluid?.blow ?? 0,
    fluidOil: b.fluid?.oil ?? false,
    fluidHalo: b.fluid?.halo ?? 1,
    opaqueLinearize: b.opaqueLinearize ?? 0.9,
    taperEntry: b.taper?.entry ?? 0,
    taperExit: b.taper?.exit ?? 0,
    tiltShade: coerceTiltShade(b.tiltShade),
    airbrushRate: b.airbrush?.rate ?? 0,
    blendMode: b.blendMode ?? 'normal',
  });
}

// ── Per-tool brush memory (size + opacity v0.150.0; whole brush v0.151.0) ──
// Brush / eraser / smudge share one working brush, but they must NOT share its
// settings. v0.150.0 split the *size* and *opacity*: sizing the eraser up to
// wipe a region used to leave the brush that big too, and a full-strength
// eraser dragged the brush to 100% as well. The same complaint came back one
// level up — picking a decent eraser (a flat round instead of the grainy Pencil
// you were drawing with) also swapped the *brush* tool's preset, so you retuned
// on every switch. So the memory now holds the **entire working brush** per
// tool: preset, tip, grain, dynamics, curves, the lot.
//
// Plain module state (nothing renders it directly); persisted with the document
// workspace and in last-used, so it survives a reload and carries into a new
// drawing.
const SIZED_TOOLS = ['brush', 'eraser', 'smudge', 'mixer'] as const;
type SizedTool = (typeof SIZED_TOOLS)[number];
const isSizedTool = (t: string): t is SizedTool =>
  (SIZED_TOOLS as readonly string[]).includes(t);
let sizeByTool: Partial<Record<SizedTool, number>> = {};
let opacityByTool: Partial<Record<SizedTool, number>> = {};
let brushByTool: Partial<Record<SizedTool, BrushUiState>> = {};

/**
 * Deep-copy a brush snapshot to **plain** data.
 *
 * `{ ...state }` on a solid store spreads the top level, but nested values
 * (`customBase`, the curve arrays) come back as store **proxies**. IndexedDB's
 * structured clone cannot clone a Proxy, so persisting one throws
 * `DataCloneError` and autosave dies — and only for an *edited* brush, since a
 * pristine preset leaves those fields null (that's what made it slip through
 * v0.151.0). Snapshots are plain JSON data, so a round-trip is both correct and
 * cheap at one-per-tool-switch. Cloning also breaks store aliasing, so a parked
 * snapshot can't be mutated later through the live store.
 */
function plainSnapshot<T>(snap: T): T {
  try {
    return JSON.parse(JSON.stringify(snap)) as T;
  } catch {
    return { ...snap }; // never let a snapshot failure break a tool switch
  }
}

/** Copy only keys the live state actually has, so a stored snapshot (JSON from
 *  disk) can never inject unknown keys into the store. */
function sanitizeSnapshot(raw: unknown): BrushUiState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const key of Object.keys(state)) {
    if (key in src) {
      out[key] = src[key];
      n++;
    }
  }
  // A snapshot missing nearly everything is corrupt, not partial — drop it
  // rather than half-applying it over the live brush.
  return n >= 8 ? (out as unknown as BrushUiState) : null;
}

/** Adopt a parked snapshot. Size/opacity go through their setters so the
 *  clamps (max brush size, 0<opacity≤1) still apply to stored values. */
function applySnapshot(snap: BrushUiState): void {
  const { size, opacity, ...rest } = snap;
  setState(rest as Partial<BrushUiState>);
  if (typeof size === 'number' && Number.isFinite(size)) setSize(size);
  if (typeof opacity === 'number' && Number.isFinite(opacity)) setOpacity(opacity);
}

/**
 * Called by setTool. Parks the outgoing tool's whole brush and adopts the
 * incoming one's.
 *
 * With nothing remembered the rule differs by tool, deliberately:
 *  - brush/smudge keep the current brush, so the first switch never jumps;
 *  - **eraser** adopts {@link DEFAULT_ERASER_PRESET} instead, because
 *    inheriting the brush is exactly the behaviour being fixed — a grainy
 *    part-flow pencil is a poor eraser (see the preset's comment). Any
 *    remembered size/opacity from v0.150.0 docs is layered back on top.
 */
export function syncBrushMemoryOnToolChange(from: string, to: string): void {
  if (from === to) return;
  if (isSizedTool(from)) {
    sizeByTool[from] = state.size;
    opacityByTool[from] = state.opacity;
    brushByTool[from] = plainSnapshot({ ...state });
  }
  if (!isSizedTool(to)) return;
  const snap = brushByTool[to];
  if (snap) {
    applySnapshot(snap);
    return;
  }
  if (to === 'eraser') setPreset(DEFAULT_ERASER_PRESET);
  const size = sizeByTool[to];
  const opacity = opacityByTool[to];
  if (size !== undefined) setSize(size);
  if (opacity !== undefined) setOpacity(opacity);
}

/** Snapshots for the workspace save — each folds in the live value of
 *  `current`, which hasn't been parked yet (that only happens on a switch). */
export function toolSizes(current: string): Record<string, number> {
  return isSizedTool(current) ? { ...sizeByTool, [current]: state.size } : { ...sizeByTool };
}
export function toolOpacities(current: string): Record<string, number> {
  return isSizedTool(current)
    ? { ...opacityByTool, [current]: state.opacity }
    : { ...opacityByTool };
}
export function toolBrushes(current: string): Record<string, unknown> {
  // The live tool hasn't been parked yet, so it still needs flattening here.
  return isSizedTool(current)
    ? { ...brushByTool, [current]: plainSnapshot({ ...state }) }
    : { ...brushByTool };
}

/** Adopt a saved workspace's memory. Always call on document open (even with
 *  nothing saved) so values from the previously open document don't leak in. */
export function restoreToolMemory(
  sizes: Record<string, number> | undefined,
  opacities: Record<string, number> | undefined,
  brushes?: Record<string, unknown> | undefined,
): void {
  sizeByTool = {};
  opacityByTool = {};
  brushByTool = {};
  for (const t of SIZED_TOOLS) {
    const size = sizes?.[t];
    if (typeof size === 'number' && Number.isFinite(size) && size >= 1) sizeByTool[t] = size;
    const opacity = opacities?.[t];
    if (typeof opacity === 'number' && Number.isFinite(opacity) && opacity > 0 && opacity <= 1) {
      opacityByTool[t] = opacity;
    }
    // Absent on pre-v0.151 docs — those fall back to the size/opacity maps
    // above, and the eraser adopts its default preset on the next switch.
    const snap = sanitizeSnapshot(brushes?.[t]);
    if (snap) brushByTool[t] = snap;
  }
}

export function setSize(size: number): void {
  // Ceiling is user-configurable in Settings (default 1000, up to 10000 — like
  // Krita). Guard against NaN from an empty/half-typed numeric field.
  if (!Number.isFinite(size)) return;
  setState('size', Math.min(settingsState.maxBrushSize, Math.max(1, size)));
}

export function setOpacity(opacity: number): void {
  if (!Number.isFinite(opacity)) return; // empty/half-typed numeric field
  setState('opacity', Math.min(1, Math.max(0.01, opacity)));
}

export function setBrushBlendMode(mode: BlendMode): void {
  setState('blendMode', mode);
}

export function setSpacing(v: number): void {
  setState('spacing', Math.min(2, Math.max(0.02, v)));
}

export function setHardness(v: number): void {
  setState('hardness', Math.min(1, Math.max(0, v)));
}

export function setFlow(v: number): void {
  setState('flow', Math.min(1, Math.max(0.01, v)));
}

export function setSizePressure(v: number): void {
  setState('sizePressure', Math.min(1, Math.max(0, v)));
}

export function setFlowPressure(v: number): void {
  setState('flowPressure', Math.min(1, Math.max(0, v)));
}

export function setSmoothing(v: number): void {
  setState('smoothing', Math.min(1, Math.max(0, v)));
}

export function setStabilizer(on: boolean): void {
  setState('stabilizer', on);
}

export function setStabilizerStrength(v: number): void {
  if (!Number.isFinite(v)) return;
  setState('stabilizerStrength', Math.min(1, Math.max(0, v)));
}

/**
 * The topbar Stabilizer slider: one 0..1 control that is both the switch and
 * the strength. Above 0 turns it on at that strength; 0 turns it off but keeps
 * the last strength, so the on/off button brings back the same amount.
 */
export function setStabilizerAmount(v: number): void {
  if (!Number.isFinite(v)) return;
  if (v <= 0) {
    setState('stabilizer', false);
    return;
  }
  setState({ stabilizer: true, stabilizerStrength: Math.min(1, v) });
}

export function setWash(wash: boolean): void {
  setState('wash', wash);
}

export function toggleWash(): void {
  setState('wash', (w) => !w);
}

export function setTiltStrength(v: number): void {
  setState('tiltStrength', Math.min(1, Math.max(0, v)));
}

export function setPressureCurve(exponent: number): void {
  setState('pressureCurve', Math.min(3, Math.max(1 / 3, exponent)));
}

export function setTip(tipId: string): void {
  setState('tipId', tipId);
}

export function setTipRoundness(v: number): void {
  setState('tipRoundness', tipRoundnessOf({ tipRoundness: v }));
}

/** Tip angle in degrees, wrapped into 0..360. */
export function setTipAngleDeg(deg: number): void {
  if (!Number.isFinite(deg)) return;
  setState('tipAngleDeg', tipAngleDegOf({ tipAngleDeg: deg }));
}

export function setUseTipColor(on: boolean): void {
  setState('useTipColor', on);
}

export function setTipHue(v: number): void {
  setState('tipHue', Math.min(0.5, Math.max(-0.5, v)));
}
export function setTipSat(v: number): void {
  setState('tipSat', Math.min(2, Math.max(0, v)));
}
export function setTipVal(v: number): void {
  setState('tipVal', Math.min(2, Math.max(0, v)));
}

export function setGrain(grainId: string): void {
  setState('grainId', grainId);
}

export function setGrainStrength(v: number): void {
  setState('grainStrength', Math.min(1, Math.max(0, v)));
}

export function setGrainMove(v: number): void {
  setState('grainMove', Math.min(1, Math.max(0, v)));
}

export function setGrainRandom(v: boolean): void {
  setState('grainRandom', v);
}

/** Grain fill 0..1 (v0.253.9): how fast passes fill the tooth. */
export function setGrainFill(v: number): void {
  setState('grainFill', Math.min(1, Math.max(0, v)));
}

export function setGrainScale(v: number): void {
  setState('grainScale', Math.min(600, Math.max(16, Math.round(v))));
}

export function setPaperResponse(v: number): void {
  setState('paperResponse', Math.min(1, Math.max(0, v)));
}

export function setMaskTip(maskTipId: string): void {
  setState('maskTipId', maskTipId);
}

export function setMaskStrength(v: number): void {
  setState('maskStrength', Math.min(1, Math.max(0, v)));
}

const clampUnit = (v: number) => Math.min(1, Math.max(0, v));
export function setHueJitter(v: number): void {
  setState('hueJitter', clampUnit(v));
}
export function setSatJitter(v: number): void {
  setState('satJitter', clampUnit(v));
}
export function setValJitter(v: number): void {
  setState('valJitter', clampUnit(v));
}
export function setPressureDarken(v: number): void {
  setState('pressureDarken', clampUnit(v));
}
export function setHueShift(v: number): void {
  setState('hueShift', Math.min(1, Math.max(-1, v)));
}
export function setTipColor(hex: string | null): void {
  setState('tipColor', hex);
}

export function setScatter(v: number): void {
  setState('scatter', Math.min(2, Math.max(0, v)));
}

export function setAngleJitter(v: number): void {
  setState('angleJitter', Math.min(1, Math.max(0, v)));
}

export function setSizeJitter(v: number): void {
  setState('sizeJitter', Math.min(1, Math.max(0, v)));
}

export function setSpacingJitter(v: number): void {
  setState('spacingJitter', Math.min(1, Math.max(0, v)));
}

export function setWetness(v: number): void {
  setState('wetness', Math.min(1, Math.max(0, v)));
}

export function setWetLoad(v: number): void {
  setState('wetLoad', Math.min(1, Math.max(0, v)));
}

export function setWetMix(v: number): void {
  setState('wetMix', Math.min(1, Math.max(0, v)));
}

/**
 * Turn the current brush into a blender (and back). Switching it on gives a dry
 * brush usable blending defaults rather than leaving it inert: full Oil (a
 * blender's whole job is dragging the paint that's there) and a light 20%
 * Pigment — the thin glaze an oil painter blends with. Switching it off leaves
 * the sliders alone: a brush that was wet before stays wet.
 */
export function setBlend(on: boolean): void {
  if (on) {
    if (state.wetness > 0) setState('blend', true);
    else setState({ blend: true, wetness: 1, wetLoad: 0.2, blendWetted: true });
  } else if (state.blendWetted) {
    // It was a dry brush before we wetted it for blending — give it back dry.
    setState({ blend: false, wetness: 0, blendWetted: false });
  } else {
    setState('blend', false);
  }
}

export function setFluidWater(v: number): void {
  setState('fluidWater', Math.min(2, Math.max(0, v)));
}

/** Water halo 1..3 (v0.199.2): how far the water reaches past the pigment. */
export function setFluidHalo(v: number): void {
  setState('fluidHalo', Math.min(3, Math.max(1, v)));
}

export function setFluidPigment(v: number): void {
  setState('fluidPigment', Math.min(1, Math.max(0, v)));
}

export function setOpaqueLinearize(v: number): void {
  setState('opaqueLinearize', Math.min(1, Math.max(0, v)));
}

export function setTaperEntry(v: number): void {
  setState('taperEntry', Math.min(300, Math.max(0, Math.round(v))));
}

export function setTaperExit(v: number): void {
  setState('taperExit', Math.min(300, Math.max(0, Math.round(v))));
}

export function setAirbrushRate(v: number): void {
  setState('airbrushRate', Math.min(60, Math.max(0, Math.round(v))));
}

/** Revert all live tweaks back to the active source's defaults (preset or saved
 *  brush) — the brush editor's "Reset" button. */
export function resetBrush(): void {
  const base = state.customBase;
  if (base) applyBrush({ ...base, id: state.presetId });
  else setPreset(state.presetId);
}

export function setSizeCurve(points: CurvePoint[]): void {
  setState('sizeCurve', points);
}
export function setSizeCurveMode(m: CurveInterp): void {
  setState('sizeCurveMode', m);
}
export function setFlowCurveMode(m: CurveInterp): void {
  setState('flowCurveMode', m);
}
export function setHardnessCurveMode(m: CurveInterp): void {
  setState('hardnessCurveMode', m);
}

/** The pressure→size curve to show in the editor (override, base, or default). */
export function sizeCurveDisplay(): CurvePoint[] {
  if (state.sizeCurve) return state.sizeCurve;
  const base = state.customBase ?? getPreset(state.presetId);
  const binding = base.dynamics?.size?.find((b) => b.sensor === 'pressure');
  return binding ? binding.curve : DEFAULT_SIZE_CURVE;
}

export function setFlowCurve(points: CurvePoint[]): void {
  setState('flowCurve', points);
}
export function flowCurveDisplay(): CurvePoint[] {
  if (state.flowCurve) return state.flowCurve;
  const base = state.customBase ?? getPreset(state.presetId);
  const binding = base.dynamics?.flow?.find((b) => b.sensor === 'pressure');
  return binding ? binding.curve : DEFAULT_FLOW_CURVE;
}

export function setHardnessCurve(points: CurvePoint[]): void {
  setState('hardnessCurve', points);
}
export function hardnessCurveDisplay(): CurvePoint[] {
  if (state.hardnessCurve) return state.hardnessCurve;
  const base = state.customBase ?? getPreset(state.presetId);
  const binding = base.dynamics?.hardness?.find((b) => b.sensor === 'pressure');
  return binding ? binding.curve : DEFAULT_HARDNESS_CURVE;
}

export function setSquash(v: number): void {
  setState('squash', Math.min(1, Math.max(0, v)));
}
export function setSpin(v: number): void {
  setState('spin', Math.min(1, Math.max(0, v)));
}
export function setSpeedSize(v: number): void {
  setState('speedSize', Math.min(1, Math.max(0, v)));
}
export function setSpeedFlow(v: number): void {
  setState('speedFlow', Math.min(1, Math.max(0, v)));
}

/**
 * True when the active brush is a BODY-paint brush — one that builds impasto
 * relief. Those are the brushes whose Pigment/Oil are paint properties rather
 * than mixer settings, so the panel labels and shows the sliders accordingly
 * even when the brush is bone dry (v0.157.0). Reactive: reads store fields.
 */
export function isBodyPaint(): boolean {
  const base = state.customBase ?? getPreset(state.presetId);
  return (base.impasto?.depth ?? 0) > 0;
}

/** Snapshot of preset + overrides for the engine (plain data, not reactive). */
export function effectiveBrush(): BrushSettings {
  const base = state.customBase ?? getPreset(state.presetId);
  // Layer the user's overrides onto the base dynamics.

  // Size bindings: the pressure-curve override (or base), plus optional random
  // size jitter (multiplied in, shrinking dabs toward 1−jitter).
  let sizeBindings = state.sizeCurve
    ? [{ sensor: 'pressure' as const, curve: state.sizeCurve, interp: state.sizeCurveMode }]
    : base.dynamics?.size;
  if (state.sizeJitter > 0) {
    sizeBindings = [
      ...(sizeBindings ?? []),
      { sensor: 'random' as const, curve: [{ x: 0, y: 0 }, { x: 1, y: 1 }], min: 1 - state.sizeJitter, max: 1 },
    ];
  }

  // Rotation: keep the base's source (tilt/angle/none); jitter is authoritative.
  const baseRot = base.dynamics?.rotation;
  const rotation =
    baseRot || state.angleJitter > 0
      ? {
          source: baseRot?.source ?? ('none' as const),
          jitter: state.angleJitter,
          // Preserve the tip's fixed rake offset (e.g. Marigold's π/2), else the
          // store's rebuild drops it and bristles streak across the stroke.
          ...(baseRot?.offset ? { offset: baseRot.offset } : {}),
        }
      : undefined;

  // Colour dynamics are authoritative from the sliders (seeded from the brush's
  // own `dynamics.color` on adopt), so zeroing them genuinely disables colour
  // dynamics rather than falling back to the base.
  const color =
    state.hueJitter > 0 ||
    state.satJitter > 0 ||
    state.valJitter > 0 ||
    state.pressureDarken > 0 ||
    state.hueShift !== 0 ||
    state.tipColor
      ? {
          hue: state.hueJitter,
          sat: state.satJitter,
          val: state.valJitter,
          pressureDarken: state.pressureDarken,
          hueShift: state.hueShift,
          hueShiftSource: state.hueShiftSource,
          toColor: state.tipColor ? hexToRgb01(state.tipColor) : undefined,
        }
      : undefined;

  // Pressure→flow / pressure→hardness: the curve override, else the base binding.
  const flow = state.flowCurve
    ? [{ sensor: 'pressure' as const, curve: state.flowCurve, interp: state.flowCurveMode }]
    : base.dynamics?.flow;
  const hardness = state.hardnessCurve
    ? [{ sensor: 'pressure' as const, curve: state.hardnessCurve, interp: state.hardnessCurveMode }]
    : base.dynamics?.hardness;
  // Speed→squash (fast = thinner) and speed→spin (fast = more rotation). Synthesize
  // from the slider when set, else keep the base brush's binding.
  const ratio =
    state.squash > 0
      ? [{ sensor: 'speed' as const, curve: [{ x: 0, y: 1 }, { x: 1, y: 1 - state.squash }] }]
      : base.dynamics?.ratio;
  const spin =
    state.spin > 0
      ? [{ sensor: 'speed' as const, curve: [{ x: 0, y: 0 }, { x: 1, y: state.spin }] }]
      : base.dynamics?.spin;

  const dynamics = {
    ...base.dynamics,
    size: sizeBindings,
    flow,
    hardness,
    ratio,
    spin,
    rotation,
    scatter: state.scatter > 0 ? state.scatter : undefined,
    color,
  };

  const snapshot: BrushSettings = {
    ...base,
    spacingJitter: state.spacingJitter,
    size: state.size,
    opacity: state.opacity,
    spacing: state.spacing,
    hardness: state.hardness,
    flow: state.flow,
    sizePressure: state.sizePressure,
    flowPressure: state.flowPressure,
    speedSize: state.speedSize > 0 ? state.speedSize : undefined,
    speedFlow: state.speedFlow > 0 ? state.speedFlow : undefined,
    tiltShade: state.tiltShade ? { ...state.tiltShade } : undefined,
    // Global Photoshop-style pressure overrides — force pressure to drive
    // size/opacity for any brush, regardless of its own dynamics.
    forceSizePressure: settingsState.forceSizePressure,
    forceFlowPressure: settingsState.forceOpacityPressure,
    smoothing: state.smoothing,
    stabilizer: state.stabilizer
      ? { enabled: true, strength: state.stabilizerStrength }
      : undefined,
    wash: state.wash,
    tiltStrength: state.tiltStrength,
    pressureCurve: state.pressureCurve,
    tipId: state.tipId,
    tipRoundness: state.tipRoundness < 1 ? state.tipRoundness : undefined,
    tipAngleDeg: state.tipAngleDeg !== 0 ? state.tipAngleDeg : undefined,
    useTipColor: state.useTipColor,
    tipRecolor:
      state.tipHue !== 0 || state.tipSat !== 1 || state.tipVal !== 1
        ? { hue: state.tipHue, sat: state.tipSat, val: state.tipVal }
        : undefined,
    // Emitted whenever EITHER slider is off its neutral value. Oil (wetness)
    // still gates the wet-mixer path — `wetness: 0` routes the stroke through
    // the normal dry stamp — but Pigment is a property of the paint itself
    // (opacity + impasto body), so a dry brush has to carry it too (v0.157.0).
    wet:
      state.wetness > 0 || state.wetLoad < 1
        ? {
            wetness: state.wetness,
            load: state.wetLoad,
            // Blending pulls its colour from the canvas: Pigment (Load) is the
            // only share of your own colour that goes down, so the canvas share
            // is the rest. Off, the Mix slider stays the artist's to set.
            mix: state.blend ? 1 - state.wetLoad : state.wetMix,
            pigment: base.wet?.pigment,
            // The preset's wet dab spacing (watercolours, v0.256.3).
            dabSpacing: base.wet?.dabSpacing,
            // A blender keeps the brush's texture and knocks impasto back — by
            // as much as there is OIL in it. Thin the blender down and it drags
            // the paint while leaving the ridges standing; a fully oiled brush
            // levels them, which is how a real oil blender behaves.
            ...(state.blend
              ? { tip: true, blend: state.wetness }
              : { tip: base.wet?.tip, blend: base.wet?.blend }),
          }
        : undefined,
    fluid:
      // A brush is "fluid" when it carries water OR is a pure air stream
      // (Blow: water 0, blow > 0) — the water-only gate silently turned Blow
      // into a normal paint stroke.
      state.fluidWater > 0 || state.fluidBlow > 0
        ? {
            water: state.fluidWater,
            pigment: state.fluidPigment,
            rewet: state.fluidRewet > 0 ? state.fluidRewet : undefined,
            blow: state.fluidBlow > 0 ? state.fluidBlow : undefined,
            oil: state.fluidOil || undefined,
            halo: state.fluidHalo > 1 ? state.fluidHalo : undefined,
          }
        : undefined,
    opaqueLinearize: state.opaqueLinearize,
    taper:
      state.taperEntry > 0 || state.taperExit > 0
        ? // `fit`: a stroke drawn now shrinks its taper to fit when it is short
          // (v0.276.4). Vector paths saved before keep a brush copy without it.
          { entry: state.taperEntry, exit: state.taperExit, fit: true }
        : undefined,
    blendMode: state.blendMode,
    dynamics,
    grain:
      state.grainId === 'none'
        ? undefined
        : {
            id: state.grainId,
            scale: state.grainScale,
            strength: state.grainStrength,
            move: state.grainMove,
            ...(state.grainRandom ? { random: true } : {}),
            // Absent = GRAIN_FILL_DEFAULT: a brush left at it saves as before.
            ...(state.grainFill !== GRAIN_FILL_DEFAULT ? { fill: state.grainFill } : {}),
          },
    paperResponse: state.paperResponse,
    maskTip:
      state.maskTipId === 'none'
        ? undefined
        : { id: state.maskTipId, strength: state.maskStrength },
    airbrush: state.airbrushRate > 0 ? { rate: state.airbrushRate } : undefined,
  };
  // Deep-plain clone before returning: `base` (customBase for saved/imported
  // brushes) and the curve overrides (sizeCurve/flowCurve/…) are solid-store
  // PROXIES, and a proxy anywhere in the snapshot makes IndexedDB's structured
  // clone throw DataCloneError when the workspace autosaves it (field report,
  // v0.138.4: "[object Array] could not be cloned"). The JSON round-trip
  // guarantees plain data (and drops undefined-valued keys, matching the
  // optional-field semantics consumers already assume).
  return JSON.parse(JSON.stringify(snapshot)) as BrushSettings;
}
