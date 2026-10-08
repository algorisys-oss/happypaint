/**
 * Layer styles — Photoshop's Blending Options / layer effects, as a recipe on
 * the layer (docs/layer-styles-spec.md). Artist rounds 12 and 26.
 *
 * A style is never pixels. The compositor derives every effect from the
 * layer's own alpha at composite time (engine/styles/style-renderer.ts), so
 * painting, erasing or transforming the layer moves its stroke and shadow with
 * it, and an effect can be edited, hidden or deleted forever. Bake turns them
 * into pixels on demand (and merge-down bakes, like smart filters).
 *
 * Phase 1 has one entry per kind, like Photoshop's dialog without the "+"
 * duplicates. Distances are document pixels, so a style scales with the art
 * when the canvas is resized. Colours are sRGB hex; the renderer linearises
 * them for scene-linear (float) documents.
 */

import type { ResolvedStop } from '../../utils/gradient';
import { PATTERNS, type PatternId } from '../../utils/patterns';

export type EffectKind =
  | 'bevel'
  | 'drop-shadow'
  | 'inner-shadow'
  | 'outer-glow'
  | 'inner-glow'
  | 'stroke'
  | 'satin'
  | 'color-overlay'
  | 'gradient-overlay'
  | 'pattern-overlay';

/** Photoshop's dialog order, top to bottom (also the order the UI lists). */
export const EFFECT_KINDS: readonly EffectKind[] = [
  'bevel',
  'stroke',
  'inner-shadow',
  'inner-glow',
  'satin',
  'color-overlay',
  'gradient-overlay',
  'pattern-overlay',
  'outer-glow',
  'drop-shadow',
];

export const EFFECT_LABELS: Record<EffectKind, string> = {
  bevel: 'Bevel & Emboss',
  stroke: 'Stroke',
  'inner-shadow': 'Inner Shadow',
  'inner-glow': 'Inner Glow',
  satin: 'Satin',
  'color-overlay': 'Color Overlay',
  'gradient-overlay': 'Gradient Overlay',
  'pattern-overlay': 'Pattern Overlay',
  'outer-glow': 'Outer Glow',
  'drop-shadow': 'Drop Shadow',
};

/**
 * How an effect's colour combines with what is under it (the backdrop, and
 * for inner effects the layer itself). The maths is shared with the
 * compositor's layer modes (engine/renderer/blend-glsl.ts); Hue, Saturation,
 * Color and Luminosity since v0.196.8.
 */
export type EffectBlend =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light'
  | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'linear-burn' | 'add'
  | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';
export const EFFECT_BLEND_MODES: readonly EffectBlend[] = [
  'normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'darken', 'lighten',
  'color-dodge', 'color-burn', 'linear-burn', 'add', 'difference', 'exclusion',
  'hue', 'saturation', 'color', 'luminosity',
];
export const EFFECT_BLEND_LABELS: Record<EffectBlend, string> = {
  normal: 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  'soft-light': 'Soft Light',
  'hard-light': 'Hard Light',
  darken: 'Darken',
  lighten: 'Lighten',
  'color-dodge': 'Color Dodge',
  'color-burn': 'Color Burn',
  'linear-burn': 'Linear Burn',
  add: 'Linear Dodge (Add)',
  difference: 'Difference',
  exclusion: 'Exclusion',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
};

interface EffectBase {
  /** Off keeps the settings (Photoshop's checkbox). */
  enabled: boolean;
  /** Absent in styles saved before v0.196.2, which read as Normal. */
  blendMode: EffectBlend;
  /** 0..1. */
  opacity: number;
  /** sRGB hex, `#rrggbb`. */
  color: string;
}

/** Drop / inner shadow: the silhouette offset away from the light, softened. */
export interface ShadowEffect extends EffectBase {
  kind: 'drop-shadow' | 'inner-shadow';
  /** Light angle, degrees counter-clockwise from "light from the right"
   *  (Photoshop: 120° = light from the upper left, shadow down-right). */
  angle: number;
  /** Offset, doc px. */
  distance: number;
  /** 0..1: how much of `size` stays solid before the fade (Photoshop's
   *  Spread for a drop shadow, Choke for an inner one). */
  spread: number;
  /** Blur extent, doc px. */
  size: number;
  /** Photoshop's "Use Global Light": the angle follows the document's light
   *  (and moving it moves every linked effect). Absent before v0.196.6. */
  useGlobalLight?: boolean;
}

/** Outer / inner glow: a soft band hugging the edge. */
export interface GlowEffect extends EffectBase {
  kind: 'outer-glow' | 'inner-glow';
  spread: number;
  size: number;
}

export type StrokePosition = 'outside' | 'inside' | 'center';

export interface StrokeEffect extends EffectBase {
  kind: 'stroke';
  /** Width, doc px. */
  size: number;
  position: StrokePosition;
}

export interface ColorOverlayEffect extends EffectBase {
  kind: 'color-overlay';
}

export type OverlayShape = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';

export interface GradientOverlayEffect extends EffectBase {
  kind: 'gradient-overlay';
  /** Colours resolved (a style doesn't follow the swatches, as in Photoshop). */
  stops: ResolvedStop[];
  shape: OverlayShape;
  /** Degrees counter-clockwise; 90° runs bottom → top (Photoshop's default). */
  angle: number;
  /** 0.1..1.5: length of the ramp as a fraction of the canvas. */
  scale: number;
  reverse: boolean;
}

export type BevelStyle = 'inner' | 'outer' | 'emboss' | 'pillow';

/**
 * Contour presets — the height profile across the bevel, t = 0 at the outer
 * end of the slope to 1 at the top (Photoshop's contour picker, by shape).
 */
export type ContourId = 'linear' | 'half-round' | 'gaussian' | 'cone' | 'cone-inverted' | 'ring' | 'rolling-slope';
export const CONTOUR_IDS: readonly ContourId[] = [
  'linear', 'half-round', 'gaussian', 'cone', 'cone-inverted', 'ring', 'rolling-slope',
];
export const CONTOUR_LABELS: Record<ContourId, string> = {
  linear: 'Linear',
  'half-round': 'Half Round',
  gaussian: 'Gaussian',
  cone: 'Cone',
  'cone-inverted': 'Cone – Inverted',
  ring: 'Ring',
  'rolling-slope': 'Rolling Slope',
};

/** The contour as a function, 0..1 → 0..1. The shader's twin is
 *  `contour()` in style-renderer.ts (same order: the index is its uniform). */
export function contourValue(id: ContourId, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  switch (id) {
    case 'linear':
      return x;
    case 'half-round':
      return Math.sqrt(1 - (1 - x) * (1 - x));
    case 'gaussian':
      return x * x * (3 - 2 * x);
    case 'cone':
      return 1 - Math.abs(2 * x - 1);
    case 'cone-inverted':
      return Math.abs(2 * x - 1);
    case 'ring':
      return 0.5 - 0.5 * Math.cos(4 * Math.PI * x);
    case 'rolling-slope':
      return Math.min(1, Math.max(0, x + 0.12 * Math.sin(2 * Math.PI * x)));
  }
}

/**
 * Bevel & Emboss: the layer's edge turned into a lit slope. A height is read
 * off the distance field (shaped by `style` and the contour), its slope makes
 * a surface normal, and a light from `angle`/`altitude` screens a highlight
 * on the lit side and multiplies a shadow on the other. `color`/`opacity`
 * from the base are the master (opacity scales both).
 */
export interface BevelEffect extends EffectBase {
  kind: 'bevel';
  style: BevelStyle;
  /** 0.01..10 (1 = 100%): how steep the slope reads. */
  depth: number;
  direction: 'up' | 'down';
  /** Width of the slope, doc px. */
  size: number;
  /** Rounds the slope's shading, doc px. */
  soften: number;
  /** Light, degrees counter-clockwise from the right (120° = upper left). */
  angle: number;
  /** Light height above the canvas, degrees (90° = straight down). */
  altitude: number;
  /** As on a shadow: angle and altitude follow the document's light. */
  useGlobalLight?: boolean;
  highlightColor: string;
  highlightOpacity: number;
  highlightMode: EffectBlend;
  shadowColor: string;
  shadowOpacity: number;
  shadowMode: EffectBlend;
  /** Contour sub-effect (Photoshop's indented "Contour"). */
  contour: { on: boolean; shape: ContourId };
  /** Texture sub-effect: a pattern pressed into the surface. */
  texture: { on: boolean; pattern: PatternId; scale: number; depth: number; invert: boolean };
}

/**
 * Satin: the silky interior sheen — the layer's softened shape offset both
 * ways along `angle` and differenced, shaped by a contour. `color` is the
 * sheen colour (Photoshop's default is black at 50%).
 */
export interface SatinEffect extends EffectBase {
  kind: 'satin';
  angle: number;
  /** Offset each way, doc px. */
  distance: number;
  /** Softness of the shape being offset, doc px. */
  size: number;
  contour: ContourId;
  invert: boolean;
}

/** Pattern Overlay: one of the fill patterns over the shape, A where the
 *  pattern covers (`color`) and B elsewhere, tiles doc-anchored. */
export interface PatternOverlayEffect extends EffectBase {
  kind: 'pattern-overlay';
  pattern: PatternId;
  colorB: string;
  /** 1 = one tile per PATTERN_TILE px. */
  scale: number;
}

export type LayerEffect = SatinEffect | PatternOverlayEffect | BevelEffect | ShadowEffect | GlowEffect | StrokeEffect | ColorOverlayEffect | GradientOverlayEffect;

export interface LayerStyles {
  /** 0..1: Photoshop's Fill Opacity — fades the layer's own pixels and leaves
   *  its effects at full strength (a stroke-only outline at 0). */
  fillOpacity: number;
  effects: LayerEffect[];
}

/** Photoshop's default blend per effect: shadows and satin darken, glows lighten. */
const DEFAULT_MODE: Record<EffectKind, EffectBlend> = {
  bevel: 'normal',
  'drop-shadow': 'multiply',
  'inner-shadow': 'multiply',
  satin: 'multiply',
  'outer-glow': 'screen',
  'inner-glow': 'screen',
  stroke: 'normal',
  'color-overlay': 'normal',
  'gradient-overlay': 'normal',
  'pattern-overlay': 'normal',
};

/** Photoshop's defaults, near enough: black multiply-ish shadow, pale glow. */
export function defaultEffect(kind: EffectKind): LayerEffect {
  switch (kind) {
    case 'bevel':
      return {
        kind, enabled: true, blendMode: 'normal', opacity: 1, color: '#ffffff',
        style: 'inner', depth: 1, direction: 'up', size: 6, soften: 0, angle: 120, altitude: 30, useGlobalLight: true,
        highlightColor: '#ffffff', highlightOpacity: 0.75, highlightMode: 'screen',
        shadowColor: '#000000', shadowOpacity: 0.75, shadowMode: 'multiply',
        contour: { on: false, shape: 'linear' },
        texture: { on: false, pattern: 'brick', scale: 1, depth: 0.5, invert: false },
      };
    case 'drop-shadow':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 0.75, color: '#000000', angle: 120, distance: 8, spread: 0, size: 8, useGlobalLight: true };
    case 'inner-shadow':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 0.75, color: '#000000', angle: 120, distance: 5, spread: 0, size: 5, useGlobalLight: true };
    case 'outer-glow':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 0.75, color: '#ffffbe', spread: 0, size: 12 };
    case 'inner-glow':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 0.75, color: '#ffffbe', spread: 0, size: 8 };
    case 'stroke':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 1, color: '#000000', size: 3, position: 'outside' };
    case 'color-overlay':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 1, color: '#ff0000' };
    case 'satin':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 0.5, color: '#000000', angle: 19, distance: 11, size: 14, contour: 'gaussian', invert: true };
    case 'pattern-overlay':
      return { kind, enabled: true, blendMode: DEFAULT_MODE[kind], opacity: 1, color: '#000000', pattern: 'dots', colorB: '#ffffff', scale: 1 };
    case 'gradient-overlay':
      return {
        kind,
        enabled: true,
        blendMode: 'normal',
        opacity: 1,
        color: '#000000',
        stops: [
          { pos: 0, color: [0, 0, 0], opacity: 1 },
          { pos: 1, color: [1, 1, 1], opacity: 1 },
        ],
        shape: 'linear',
        angle: 90,
        scale: 1,
        reverse: false,
      };
  }
}

/** The effects that draw: enabled and visible, in stored order. */
export function activeEffects(s: LayerStyles | undefined): LayerEffect[] {
  return (s?.effects ?? []).filter((e) => e.enabled && e.opacity > 0);
}

/** Does this layer need the styled composite path at all? */
export function hasActiveStyles(s: LayerStyles | undefined): boolean {
  if (!s) return false;
  return s.fillOpacity < 1 || activeEffects(s).length > 0;
}

/** Any effect at all, on or off (drives the fx badge). */
export function hasStyles(s: LayerStyles | undefined): boolean {
  return !!s && (s.effects.length > 0 || s.fillOpacity < 1);
}

/** The settings type of each kind (shadows share one, glows another). */
export interface EffectByKind {
  bevel: BevelEffect;
  'drop-shadow': ShadowEffect;
  'inner-shadow': ShadowEffect;
  'outer-glow': GlowEffect;
  'inner-glow': GlowEffect;
  stroke: StrokeEffect;
  'color-overlay': ColorOverlayEffect;
  'gradient-overlay': GradientOverlayEffect;
  satin: SatinEffect;
  'pattern-overlay': PatternOverlayEffect;
}

/**
 * The kinds Photoshop lets you add more than once (its "+" button). The rest
 * are one per layer. Instances are kept in list order; the first is drawn on
 * top, as in Photoshop's dialog.
 */
export const MULTI_KINDS: ReadonlySet<EffectKind> = new Set<EffectKind>([
  'stroke', 'drop-shadow', 'inner-shadow', 'color-overlay', 'gradient-overlay',
]);
/** Instances per multi kind — the renderer's per-kind uniform arrays. */
export const MAX_INSTANCES = 4;

/** Every configured instance of a kind, in list order. */
export function effectsOf<K extends EffectKind>(s: LayerStyles | undefined, kind: K): EffectByKind[K][] {
  return (s?.effects ?? []).filter((e) => e.kind === kind) as EffectByKind[K][];
}

/** The (first) effect of a kind, if configured. */
export function effectOf<K extends EffectKind>(s: LayerStyles | undefined, kind: K): EffectByKind[K] | undefined {
  return s?.effects.find((e) => e.kind === kind) as EffectByKind[K] | undefined;
}

/**
 * How far from the layer's edge any active effect reaches, in doc px — how
 * much distance field the renderer has to build (it's the cost driver). 0 when
 * only overlays/fill are on: those need no field at all.
 */
export function effectReach(s: LayerStyles | undefined): number {
  let r = 0;
  for (const e of activeEffects(s)) {
    if (e.kind === 'drop-shadow' || e.kind === 'inner-shadow' || e.kind === 'satin') r = Math.max(r, e.distance + e.size);
    // +1: the shading samples the height one step past the soften radius.
    else if (e.kind === 'bevel') r = Math.max(r, e.size + e.soften + 1);
    else if (e.kind === 'outer-glow' || e.kind === 'inner-glow' || e.kind === 'stroke') r = Math.max(r, e.size);
  }
  return Math.ceil(r);
}

export interface GlobalLight {
  angle: number;
  altitude: number;
}

/** Photoshop's default Global Light. */
export const DEFAULT_GLOBAL_LIGHT: GlobalLight = { angle: 120, altitude: 30 };

const linked = (e: LayerEffect): e is ShadowEffect | BevelEffect =>
  (e.kind === 'drop-shadow' || e.kind === 'inner-shadow' || e.kind === 'bevel') && e.useGlobalLight === true;

/**
 * The document's Global Light: the light its linked effects share. There is no
 * separate setting to store; every linked effect carries the same angle (kept
 * so by `withGlobalLight`), and a bevel adds the altitude.
 */
export function globalLightOf(all: readonly (LayerStyles | undefined)[]): GlobalLight {
  let angle: number | undefined;
  let altitude: number | undefined;
  for (const s of all) {
    for (const e of s?.effects ?? []) {
      if (!linked(e)) continue;
      angle ??= e.angle;
      if (e.kind === 'bevel') altitude ??= e.altitude;
    }
  }
  return { angle: angle ?? DEFAULT_GLOBAL_LIGHT.angle, altitude: altitude ?? DEFAULT_GLOBAL_LIGHT.altitude };
}

/** These styles with every linked effect turned to `light`, or null when
 *  nothing in them is linked (so callers can skip the layer). */
export function withGlobalLight(s: LayerStyles | undefined, light: GlobalLight): LayerStyles | null {
  if (!s || !s.effects.some(linked)) return null;
  return {
    ...s,
    effects: s.effects.map((e) =>
      !linked(e) ? e : e.kind === 'bevel' ? { ...e, angle: light.angle, altitude: light.altitude } : { ...e, angle: light.angle },
    ),
  };
}

/** A shadow's offset in doc px (y down) for Photoshop's light angle. */
export function shadowOffset(angleDeg: number, distance: number): [number, number] {
  const a = (angleDeg * Math.PI) / 180;
  return [-Math.cos(a) * distance, Math.sin(a) * distance];
}

// ── Sanitizing (storage, replay, PSD-free) ──

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number, lo: number, hi: number) => (isNum(v) ? clamp(v, lo, hi) : d);
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T =>
  typeof v === 'string' && (opts as readonly string[]).includes(v) ? (v as T) : d;

/** Generous caps: big enough for a poster outline, small enough that a
 *  corrupt file can't ask the GPU for a 10⁶-px distance field. */
export const MAX_EFFECT_PX = 250;

function sanitizeStop(raw: unknown): ResolvedStop | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const c = r.color;
  if (!Array.isArray(c) || c.length !== 3 || !c.every(isNum)) return null;
  return {
    pos: num(r.pos, 0, 0, 1),
    color: [clamp(c[0], 0, 1), clamp(c[1], 0, 1), clamp(c[2], 0, 1)],
    opacity: num(r.opacity, 1, 0, 1),
    ...(isNum(r.mid) ? { mid: clamp(r.mid, 0.05, 0.95) } : {}),
  };
}

function sanitizeEffect(raw: unknown): LayerEffect | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind;
  if (typeof kind !== 'string' || !(EFFECT_KINDS as readonly string[]).includes(kind)) return null;
  const d = defaultEffect(kind as EffectKind);
  const base = {
    enabled: r.enabled !== false,
    // Not the kind's default: a style saved before modes existed was drawn
    // Normal, and must still look the way it was saved.
    blendMode: oneOf(r.blendMode, EFFECT_BLEND_MODES, 'normal'),
    opacity: num(r.opacity, d.opacity, 0, 1),
    color: hex(r.color, d.color),
  };
  switch (d.kind) {
    case 'bevel': {
      const c = (r.contour && typeof r.contour === 'object' ? r.contour : {}) as Record<string, unknown>;
      const t = (r.texture && typeof r.texture === 'object' ? r.texture : {}) as Record<string, unknown>;
      return {
        ...base,
        kind: 'bevel',
        style: oneOf(r.style, ['inner', 'outer', 'emboss', 'pillow'] as const, d.style),
        depth: num(r.depth, d.depth, 0.01, 10),
        direction: oneOf(r.direction, ['up', 'down'] as const, d.direction),
        size: num(r.size, d.size, 1, MAX_EFFECT_PX),
        soften: num(r.soften, d.soften, 0, 16),
        angle: isNum(r.angle) ? (((r.angle % 360) + 360) % 360) : d.angle,
        altitude: num(r.altitude, d.altitude, 0, 90),
        useGlobalLight: r.useGlobalLight === true,
        highlightColor: hex(r.highlightColor, d.highlightColor),
        highlightOpacity: num(r.highlightOpacity, d.highlightOpacity, 0, 1),
        highlightMode: oneOf(r.highlightMode, EFFECT_BLEND_MODES, 'normal'),
        shadowMode: oneOf(r.shadowMode, EFFECT_BLEND_MODES, 'normal'),
        shadowColor: hex(r.shadowColor, d.shadowColor),
        shadowOpacity: num(r.shadowOpacity, d.shadowOpacity, 0, 1),
        contour: { on: c.on === true, shape: oneOf(c.shape, CONTOUR_IDS, d.contour.shape) },
        texture: {
          on: t.on === true,
          pattern: oneOf(t.pattern, PATTERNS.map((p) => p.id), d.texture.pattern),
          scale: num(t.scale, d.texture.scale, 0.25, 10),
          depth: num(t.depth, d.texture.depth, 0, 1),
          invert: t.invert === true,
        },
      };
    }
    case 'drop-shadow':
    case 'inner-shadow':
      return {
        ...base,
        kind: d.kind,
        angle: isNum(r.angle) ? (((r.angle % 360) + 360) % 360) : d.angle,
        distance: num(r.distance, d.distance, 0, MAX_EFFECT_PX),
        spread: num(r.spread, d.spread, 0, 1),
        size: num(r.size, d.size, 0, MAX_EFFECT_PX),
        // Absent = saved before Global Light existed: keep its own angle.
        useGlobalLight: r.useGlobalLight === true,
      };
    case 'outer-glow':
    case 'inner-glow':
      return { ...base, kind: d.kind, spread: num(r.spread, d.spread, 0, 1), size: num(r.size, d.size, 0, MAX_EFFECT_PX) };
    case 'stroke':
      return {
        ...base,
        kind: 'stroke',
        size: num(r.size, d.size, 1, MAX_EFFECT_PX),
        position: oneOf(r.position, ['outside', 'inside', 'center'] as const, d.position),
      };
    case 'color-overlay':
      return { ...base, kind: 'color-overlay' };
    case 'satin':
      return {
        ...base,
        kind: 'satin',
        angle: isNum(r.angle) ? (((r.angle % 360) + 360) % 360) : d.angle,
        distance: num(r.distance, d.distance, 0, MAX_EFFECT_PX),
        size: num(r.size, d.size, 0, MAX_EFFECT_PX),
        contour: oneOf(r.contour, CONTOUR_IDS, d.contour),
        invert: typeof r.invert === 'boolean' ? r.invert : d.invert,
      };
    case 'pattern-overlay':
      return {
        ...base,
        kind: 'pattern-overlay',
        pattern: oneOf(r.pattern, PATTERNS.map((p) => p.id), d.pattern),
        colorB: hex(r.colorB, d.colorB),
        scale: num(r.scale, d.scale, 0.25, 10),
      };
    case 'gradient-overlay': {
      const stops = Array.isArray(r.stops) ? r.stops.map(sanitizeStop).filter((s): s is ResolvedStop => !!s) : [];
      return {
        ...base,
        kind: 'gradient-overlay',
        stops: stops.length >= 2 ? stops : d.stops,
        shape: oneOf(r.shape, ['linear', 'radial', 'angle', 'reflected', 'diamond'] as const, d.shape),
        angle: isNum(r.angle) ? (((r.angle % 360) + 360) % 360) : d.angle,
        scale: num(r.scale, d.scale, 0.1, 1.5),
        reverse: r.reverse === true,
      };
    }
  }
}

/** Validate styles read back from storage/replay. Undefined when unusable. */
export function sanitizeStyles(raw: unknown): LayerStyles | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.effects)) return undefined;
  const count = new Map<EffectKind, number>();
  const effects: LayerEffect[] = [];
  for (const e of r.effects) {
    const s = sanitizeEffect(e);
    if (!s) continue;
    const n = count.get(s.kind) ?? 0;
    if (n >= (MULTI_KINDS.has(s.kind) ? MAX_INSTANCES : 1)) continue;
    count.set(s.kind, n + 1);
    effects.push(s);
  }
  return { fillOpacity: num(r.fillOpacity, 1, 0, 1), effects };
}

/** Deep copy (styles reaching the engine from the UI may be store proxies). */
export function cloneStyles(s: LayerStyles | undefined): LayerStyles | undefined {
  return s ? (JSON.parse(JSON.stringify(s)) as LayerStyles) : undefined;
}
