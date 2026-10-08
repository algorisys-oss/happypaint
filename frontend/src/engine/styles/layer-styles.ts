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

export type EffectKind =
  | 'drop-shadow'
  | 'inner-shadow'
  | 'outer-glow'
  | 'inner-glow'
  | 'stroke'
  | 'color-overlay'
  | 'gradient-overlay';

/** Photoshop's dialog order, top to bottom (also the order the UI lists). */
export const EFFECT_KINDS: readonly EffectKind[] = [
  'stroke',
  'inner-shadow',
  'inner-glow',
  'color-overlay',
  'gradient-overlay',
  'outer-glow',
  'drop-shadow',
];

export const EFFECT_LABELS: Record<EffectKind, string> = {
  stroke: 'Stroke',
  'inner-shadow': 'Inner Shadow',
  'inner-glow': 'Inner Glow',
  'color-overlay': 'Color Overlay',
  'gradient-overlay': 'Gradient Overlay',
  'outer-glow': 'Outer Glow',
  'drop-shadow': 'Drop Shadow',
};

interface EffectBase {
  /** Off keeps the settings (Photoshop's checkbox). */
  enabled: boolean;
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

export type LayerEffect = ShadowEffect | GlowEffect | StrokeEffect | ColorOverlayEffect | GradientOverlayEffect;

export interface LayerStyles {
  /** 0..1: Photoshop's Fill Opacity — fades the layer's own pixels and leaves
   *  its effects at full strength (a stroke-only outline at 0). */
  fillOpacity: number;
  effects: LayerEffect[];
}

/** Photoshop's defaults, near enough: black multiply-ish shadow, pale glow. */
export function defaultEffect(kind: EffectKind): LayerEffect {
  switch (kind) {
    case 'drop-shadow':
      return { kind, enabled: true, opacity: 0.75, color: '#000000', angle: 120, distance: 8, spread: 0, size: 8 };
    case 'inner-shadow':
      return { kind, enabled: true, opacity: 0.75, color: '#000000', angle: 120, distance: 5, spread: 0, size: 5 };
    case 'outer-glow':
      return { kind, enabled: true, opacity: 0.75, color: '#ffffbe', spread: 0, size: 12 };
    case 'inner-glow':
      return { kind, enabled: true, opacity: 0.75, color: '#ffffbe', spread: 0, size: 8 };
    case 'stroke':
      return { kind, enabled: true, opacity: 1, color: '#000000', size: 3, position: 'outside' };
    case 'color-overlay':
      return { kind, enabled: true, opacity: 1, color: '#ff0000' };
    case 'gradient-overlay':
      return {
        kind,
        enabled: true,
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
  'drop-shadow': ShadowEffect;
  'inner-shadow': ShadowEffect;
  'outer-glow': GlowEffect;
  'inner-glow': GlowEffect;
  stroke: StrokeEffect;
  'color-overlay': ColorOverlayEffect;
  'gradient-overlay': GradientOverlayEffect;
}

/** The effect of a kind, if configured. */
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
    if (e.kind === 'drop-shadow' || e.kind === 'inner-shadow') r = Math.max(r, e.distance + e.size);
    else if (e.kind === 'outer-glow' || e.kind === 'inner-glow' || e.kind === 'stroke') r = Math.max(r, e.size);
  }
  return Math.ceil(r);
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
    opacity: num(r.opacity, d.opacity, 0, 1),
    color: hex(r.color, d.color),
  };
  switch (d.kind) {
    case 'drop-shadow':
    case 'inner-shadow':
      return {
        ...base,
        kind: d.kind,
        angle: isNum(r.angle) ? (((r.angle % 360) + 360) % 360) : d.angle,
        distance: num(r.distance, d.distance, 0, MAX_EFFECT_PX),
        spread: num(r.spread, d.spread, 0, 1),
        size: num(r.size, d.size, 0, MAX_EFFECT_PX),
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
  const seen = new Set<EffectKind>();
  const effects: LayerEffect[] = [];
  for (const e of r.effects) {
    const s = sanitizeEffect(e);
    if (!s || seen.has(s.kind)) continue;
    seen.add(s.kind);
    effects.push(s);
  }
  return { fillOpacity: num(r.fillOpacity, 1, 0, 1), effects };
}

/** Deep copy (styles reaching the engine from the UI may be store proxies). */
export function cloneStyles(s: LayerStyles | undefined): LayerStyles | undefined {
  return s ? (JSON.parse(JSON.stringify(s)) as LayerStyles) : undefined;
}
