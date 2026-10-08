import type {
  BlendMode as PsdBlendMode,
  EffectContour,
  LayerEffectBevel,
  LayerEffectsInfo,
  LayerEffectShadow,
  UnitsValue,
} from 'ag-psd';
import {
  CONTOUR_IDS,
  CONTOUR_LABELS,
  contourValue,
  defaultEffect,
  EFFECT_BLEND_MODES,
  EFFECT_KINDS,
  MAX_INSTANCES,
  sanitizeStyles,
  type BevelEffect,
  type ContourId,
  type EffectBlend,
  type GlowEffect,
  type GradientOverlayEffect,
  type LayerEffect,
  type LayerStyles,
  type SatinEffect,
  type ShadowEffect,
  type StrokeEffect,
} from '../engine/styles/layer-styles';
import { hexToRgb01, rgbBytesToHex } from '../engine/color/color';
import { colorFromPsd, rgbOut, stopsFromPsd, stopsToPsd } from './psd-map';

/**
 * Layer styles ↔ Photoshop layer effects (ag-psd's `LayerEffectsInfo`), so an
 * artist moving a file between Photoshop and happypaint keeps live, editable
 * effects both ways. Pure: no canvas, no GL.
 *
 * What doesn't cross: Pattern Overlay and the bevel's Texture (Photoshop's
 * patterns are its own resources, ours are built-ins), extra instances of an
 * effect beyond our MAX_INSTANCES (Photoshop allows ten), noise gradients,
 * glow Source/Jitter/Range, Chisel bevel techniques (read as Smooth), and
 * Stroke Emboss (read as Inner Bevel: it needs a stroke to emboss).
 */

type Size = { width: number; height: number };
type Light = { angle: number; altitude: number };

// ── Blend modes ──

const TO_PSD: Record<EffectBlend, PsdBlendMode> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  'soft-light': 'soft light',
  'hard-light': 'hard light',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'color-burn': 'color burn',
  'linear-burn': 'linear burn',
  add: 'linear dodge',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

/** Photoshop's mode → ours; one we don't have (Vivid Light, Hue…) → Normal. */
function blendIn(m: string | undefined): EffectBlend {
  const hit = (Object.entries(TO_PSD) as [EffectBlend, string][]).find(([, p]) => p === m);
  return hit && EFFECT_BLEND_MODES.includes(hit[0]) ? hit[0] : 'normal';
}

// ── Small converters ──

const px = (v: number): UnitsValue => ({ units: 'Pixels', value: v });
const pxIn = (v: UnitsValue | undefined, d: number): number => (v && Number.isFinite(v.value) ? v.value : d);
const colorOut = (hex: string) => rgbOut(hexToRgb01(hex));
function colorIn(c: Parameters<typeof colorFromPsd>[0], d: string): string {
  const rgb = colorFromPsd(c);
  return rgb ? rgbBytesToHex(rgb[0] * 255, rgb[1] * 255, rgb[2] * 255) : d;
}
/** Spread / Choke: Photoshop stores the percentage as a bare number. */
const chokeIn = (v: UnitsValue | undefined, d: number) => (v && Number.isFinite(v.value) ? v.value / 100 : d);

const contourOut = (id: ContourId): EffectContour => ({
  name: CONTOUR_LABELS[id],
  curve: Array.from({ length: 11 }, (_, i) => ({ x: i * 25.5, y: contourValue(id, i / 10) * 255 })),
});

/** Photoshop's contour → our nearest preset: by name when it is one of ours,
 *  otherwise the preset whose curve is closest to the one stored. */
function contourIn(c: EffectContour | undefined, d: ContourId): ContourId {
  if (!c) return d;
  const name = (c.name ?? '').toLowerCase().replace(/\s+/g, ' ');
  // Longest label first, or "Cone - Inverted" would match "Cone".
  const byName = [...CONTOUR_IDS]
    .sort((a, b) => CONTOUR_LABELS[b].length - CONTOUR_LABELS[a].length)
    .find((id) => name.startsWith(CONTOUR_LABELS[id].toLowerCase().replace('–', '-')));
  if (byName) return byName;
  const pts = (c.curve ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 2) return d;
  let best = d;
  let bestErr = Infinity;
  for (const id of CONTOUR_IDS) {
    const err = pts.reduce((sum, p) => sum + (contourValue(id, p.x / 255) - p.y / 255) ** 2, 0);
    if (err < bestErr) {
      bestErr = err;
      best = id;
    }
  }
  return best;
}

// ── Ours → Photoshop ──

function shadowOut(e: ShadowEffect): LayerEffectShadow {
  return {
    enabled: e.enabled,
    present: true,
    showInDialog: true,
    blendMode: TO_PSD[e.blendMode],
    color: colorOut(e.color),
    opacity: e.opacity,
    angle: e.angle,
    useGlobalLight: !!e.useGlobalLight,
    distance: px(e.distance),
    choke: px(e.spread * 100),
    size: px(e.size),
  };
}

function glowOut(e: GlowEffect) {
  return {
    enabled: e.enabled,
    present: true,
    showInDialog: true,
    blendMode: TO_PSD[e.blendMode],
    color: colorOut(e.color),
    opacity: e.opacity,
    choke: px(e.spread * 100),
    size: px(e.size),
  };
}

function bevelOut(e: BevelEffect): LayerEffectBevel {
  return {
    enabled: e.enabled,
    present: true,
    showInDialog: true,
    style: ({ inner: 'inner bevel', outer: 'outer bevel', emboss: 'emboss', pillow: 'pillow emboss' } as const)[e.style],
    technique: 'smooth',
    strength: e.depth,
    direction: e.direction,
    size: px(e.size),
    soften: px(e.soften),
    angle: e.angle,
    altitude: e.altitude,
    useGlobalLight: !!e.useGlobalLight,
    highlightBlendMode: TO_PSD[e.highlightMode],
    highlightColor: colorOut(e.highlightColor),
    highlightOpacity: e.highlightOpacity * e.opacity,
    shadowBlendMode: TO_PSD[e.shadowMode],
    shadowColor: colorOut(e.shadowColor),
    shadowOpacity: e.shadowOpacity * e.opacity,
    useShape: e.contour.on,
    contour: contourOut(e.contour.on ? e.contour.shape : 'linear'),
  };
}

/** Our styles → Photoshop's effects block, or undefined when there's nothing
 *  to write (Fill Opacity travels on the layer itself, not in this block). */
export function stylesToPsd(styles: LayerStyles | undefined): LayerEffectsInfo | undefined {
  if (!styles?.effects.length) return undefined;
  const fx: LayerEffectsInfo = {};
  for (const e of styles.effects) {
    switch (e.kind) {
      case 'drop-shadow':
        (fx.dropShadow ??= []).push(shadowOut(e));
        break;
      case 'inner-shadow':
        (fx.innerShadow ??= []).push(shadowOut(e));
        break;
      case 'outer-glow':
        fx.outerGlow = glowOut(e);
        break;
      case 'inner-glow':
        fx.innerGlow = glowOut(e);
        break;
      case 'bevel':
        fx.bevel = bevelOut(e);
        break;
      case 'stroke':
        (fx.stroke ??= []).push({
          enabled: e.enabled, present: true, showInDialog: true,
          size: px(e.size), position: e.position, fillType: 'color',
          blendMode: TO_PSD[e.blendMode], opacity: e.opacity, color: colorOut(e.color),
        });
        break;
      case 'satin':
        fx.satin = {
          enabled: e.enabled, present: true, showInDialog: true,
          blendMode: TO_PSD[e.blendMode], color: colorOut(e.color), opacity: e.opacity,
          angle: e.angle, distance: px(e.distance), size: px(e.size), invert: e.invert,
          contour: contourOut(e.contour),
        };
        break;
      case 'color-overlay':
        (fx.solidFill ??= []).push({
          enabled: e.enabled, present: true, showInDialog: true,
          blendMode: TO_PSD[e.blendMode], color: colorOut(e.color), opacity: e.opacity,
        });
        break;
      case 'gradient-overlay': {
        const { colorStops, opacityStops } = stopsToPsd(e.stops);
        (fx.gradientOverlay ??= []).push({
          enabled: e.enabled, present: true, showInDialog: true,
          blendMode: TO_PSD[e.blendMode], opacity: e.opacity, reverse: e.reverse,
          type: e.shape, angle: e.angle, scale: e.scale,
          // Ours spans the canvas, so Photoshop's "Align with Layer" is off.
          align: false,
          gradient: { name: 'Custom', type: 'solid', colorStops, opacityStops },
        });
        break;
      }
      case 'pattern-overlay':
        // Our patterns are built-ins Photoshop doesn't have: not written.
        break;
    }
  }
  return Object.keys(fx).length ? fx : undefined;
}

// ── Photoshop → ours ──

/** Every instance Photoshop has of an effect, as many as we keep (its "+"). */
function all<T>(v: T | T[] | undefined): T[] {
  if (!v) return [];
  return (Array.isArray(v) ? v : [v]).slice(0, MAX_INSTANCES);
}

/**
 * Photoshop's effects (+ the layer's Fill Opacity) → our styles, or undefined
 * when there are none. `light` is the document's Global Light, used by effects
 * that have "Use Global Light" on. The result goes through `sanitizeStyles`,
 * so out-of-range values are clamped the same way as from our own files.
 */
export function psdToStyles(
  fx: LayerEffectsInfo | undefined,
  fillOpacity: number | undefined,
  _doc: Size,
  light: Light = { angle: 120, altitude: 30 },
): LayerStyles | undefined {
  const effects: LayerEffect[] = [];
  const off = !!fx?.disabled; // Photoshop's eye on the whole "Effects" row
  const on = (e: { enabled?: boolean } | undefined) => !off && e?.enabled !== false;
  const angleOf = (e: { angle?: number; useGlobalLight?: boolean }, d: number) =>
    e.useGlobalLight ? light.angle : (e.angle ?? d);

  const shadow = (kind: 'drop-shadow' | 'inner-shadow', s: LayerEffectShadow | undefined) => {
    if (!s) return;
    const d = defaultEffect(kind) as ShadowEffect;
    effects.push({
      ...d,
      enabled: on(s),
      blendMode: blendIn(s.blendMode),
      color: colorIn(s.color, d.color),
      opacity: s.opacity ?? d.opacity,
      angle: angleOf(s, d.angle),
      distance: pxIn(s.distance, d.distance),
      spread: chokeIn(s.choke, d.spread),
      size: pxIn(s.size, d.size),
      useGlobalLight: !!s.useGlobalLight,
    });
  };
  for (const s of all(fx?.dropShadow)) shadow('drop-shadow', s);
  for (const s of all(fx?.innerShadow)) shadow('inner-shadow', s);

  const glow = (kind: 'outer-glow' | 'inner-glow', g: LayerEffectsInfo['outerGlow'] | LayerEffectsInfo['innerGlow']) => {
    if (!g) return;
    const d = defaultEffect(kind) as GlowEffect;
    effects.push({
      ...d,
      enabled: on(g),
      blendMode: blendIn(g.blendMode),
      color: colorIn(g.color, d.color),
      opacity: g.opacity ?? d.opacity,
      spread: chokeIn(g.choke, d.spread),
      size: pxIn(g.size, d.size),
    });
  };
  glow('outer-glow', fx?.outerGlow);
  glow('inner-glow', fx?.innerGlow);

  const b = fx?.bevel;
  if (b) {
    const d = defaultEffect('bevel') as BevelEffect;
    const style = ({ 'inner bevel': 'inner', 'outer bevel': 'outer', emboss: 'emboss', 'pillow emboss': 'pillow' } as const)[
      b.style as 'inner bevel'
    ] ?? 'inner';
    effects.push({
      ...d,
      enabled: on(b),
      style,
      depth: b.strength ?? d.depth,
      direction: b.direction === 'down' ? 'down' : 'up',
      size: pxIn(b.size, d.size),
      soften: pxIn(b.soften, d.soften),
      angle: angleOf(b, d.angle),
      altitude: b.useGlobalLight ? light.altitude : (b.altitude ?? d.altitude),
      useGlobalLight: !!b.useGlobalLight,
      highlightMode: blendIn(b.highlightBlendMode),
      highlightColor: colorIn(b.highlightColor, d.highlightColor),
      highlightOpacity: b.highlightOpacity ?? d.highlightOpacity,
      shadowMode: blendIn(b.shadowBlendMode),
      shadowColor: colorIn(b.shadowColor, d.shadowColor),
      shadowOpacity: b.shadowOpacity ?? d.shadowOpacity,
      // Photoshop's indented "Contour" checkbox is useShape.
      contour: { on: !!b.useShape, shape: contourIn(b.contour, 'linear') },
    });
  }

  for (const st of all(fx?.stroke)) {
    const d = defaultEffect('stroke') as StrokeEffect;
    effects.push({
      ...d,
      enabled: on(st),
      blendMode: blendIn(st.blendMode),
      // A gradient or pattern stroke comes in as its colour (or black).
      color: colorIn(st.color, d.color),
      opacity: st.opacity ?? d.opacity,
      size: pxIn(st.size, d.size),
      position: st.position ?? d.position,
    });
  }

  const sa = fx?.satin;
  if (sa) {
    const d = defaultEffect('satin') as SatinEffect;
    effects.push({
      ...d,
      enabled: on(sa),
      blendMode: blendIn(sa.blendMode),
      color: colorIn(sa.color, d.color),
      opacity: sa.opacity ?? d.opacity,
      angle: sa.angle ?? d.angle,
      distance: pxIn(sa.distance, d.distance),
      size: pxIn(sa.size, d.size),
      invert: sa.invert ?? d.invert,
      contour: contourIn(sa.contour, d.contour),
    });
  }

  for (const sf of all(fx?.solidFill)) {
    const d = defaultEffect('color-overlay');
    effects.push({ ...d, kind: 'color-overlay', enabled: on(sf), blendMode: blendIn(sf.blendMode), color: colorIn(sf.color, d.color), opacity: sf.opacity ?? d.opacity });
  }

  for (const go of all(fx?.gradientOverlay)) {
    const d = defaultEffect('gradient-overlay') as GradientOverlayEffect;
    const g = go.gradient;
    const stops = g && g.type === 'solid' ? stopsFromPsd(g.colorStops, g.opacityStops) : null;
    effects.push({
      ...d,
      enabled: on(go),
      blendMode: blendIn(go.blendMode),
      opacity: go.opacity ?? d.opacity,
      reverse: !!go.reverse,
      shape: go.type ?? d.shape,
      angle: go.angle ?? d.angle,
      scale: go.scale ?? d.scale,
      stops: stops ?? d.stops,
    });
  }

  const fill = typeof fillOpacity === 'number' && Number.isFinite(fillOpacity) ? fillOpacity : 1;
  if (!effects.length && fill >= 1) return undefined;
  // The dialog's order (copies of one kind keep theirs: the sort is stable).
  effects.sort((a, b) => EFFECT_KINDS.indexOf(a.kind) - EFFECT_KINDS.indexOf(b.kind));
  return sanitizeStyles({ fillOpacity: fill, effects });
}
