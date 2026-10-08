/**
 * Style presets — Photoshop's Styles panel: whole layer styles saved under a
 * name and applied in one click. The built-ins ship with the app; the
 * artist's own live in localStorage (state/style-presets-store.ts), a personal
 * kit like gradient presets and palettes, not part of any one drawing. Pure.
 */

import { hexToRgb01 } from '../color/color';
import {
  activeEffects,
  defaultEffect,
  sanitizeStyles,
  shadowOffset,
  type BevelEffect,
  type GlowEffect,
  type GradientOverlayEffect,
  type LayerEffect,
  type LayerStyles,
  type ShadowEffect,
  type StrokeEffect,
} from './layer-styles';

export interface StylePreset {
  id: string;
  name: string;
  styles: LayerStyles;
}

const fx = <T extends LayerEffect>(kind: T['kind'], patch: Partial<T>): T => ({ ...(defaultEffect(kind) as T), ...patch });

/** Starters that cover the common asks; every one passes `sanitizeStyles`. */
export const BUILTIN_STYLES: readonly StylePreset[] = [
  {
    id: 'builtin-sticker',
    name: 'Sticker',
    styles: {
      fillOpacity: 1,
      effects: [
        fx<StrokeEffect>('stroke', { color: '#ffffff', size: 6 }),
        fx<StrokeEffect>('stroke', { color: '#1a1a1a', size: 10 }),
        fx<ShadowEffect>('drop-shadow', { opacity: 0.35, distance: 6, size: 10 }),
      ],
    },
  },
  {
    id: 'builtin-ink-outline',
    name: 'Ink Outline',
    styles: { fillOpacity: 1, effects: [fx<StrokeEffect>('stroke', { color: '#111111', size: 3 })] },
  },
  {
    id: 'builtin-soft-shadow',
    name: 'Soft Shadow',
    styles: { fillOpacity: 1, effects: [fx<ShadowEffect>('drop-shadow', { opacity: 0.45, distance: 10, size: 22 })] },
  },
  {
    id: 'builtin-neon',
    name: 'Neon',
    styles: {
      fillOpacity: 1,
      effects: [
        fx<GlowEffect>('inner-glow', { color: '#ffffff', opacity: 0.8, size: 4 }),
        // Normal, not Photoshop's Screen: a Screen glow vanishes on a white
        // canvas, where most drawings start.
        fx<GlowEffect>('outer-glow', { color: '#29e6ff', opacity: 0.9, size: 24, spread: 0.1, blendMode: 'normal' }),
      ],
    },
  },
  {
    id: 'builtin-embossed',
    name: 'Embossed',
    styles: {
      fillOpacity: 1,
      effects: [
        fx<BevelEffect>('bevel', { size: 8, depth: 1.5, soften: 1 }),
        fx<ShadowEffect>('drop-shadow', { opacity: 0.4, distance: 3, size: 5 }),
      ],
    },
  },
  {
    id: 'builtin-gold',
    name: 'Gold',
    styles: {
      fillOpacity: 1,
      effects: [
        fx<BevelEffect>('bevel', { size: 10, depth: 2, highlightColor: '#fff6d0', shadowColor: '#5a3a00' }),
        fx<GradientOverlayEffect>('gradient-overlay', {
          stops: [
            { pos: 0, color: [0.55, 0.38, 0.08], opacity: 1 },
            { pos: 0.5, color: [1, 0.85, 0.4], opacity: 1 },
            { pos: 1, color: [0.62, 0.45, 0.12], opacity: 1 },
          ],
        }),
      ],
    },
  },
];

/** The artist's saved presets as stored. Junk and repeated ids are dropped;
 *  each style goes through `sanitizeStyles` like any file-borne style. */
export function parseStylePresets(raw: string | null): StylePreset[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: StylePreset[] = [];
  const ids = new Set<string>();
  for (const d of data) {
    if (!d || typeof d !== 'object') continue;
    const r = d as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.name !== 'string' || ids.has(r.id)) continue;
    const styles = sanitizeStyles(r.styles);
    if (!styles) continue;
    ids.add(r.id);
    out.push({ id: r.id, name: r.name, styles });
  }
  return out;
}

// ── Swatch ──
//
// A CSS stand-in for the preset's look on a rounded tile: the fill and
// overlays as the background, strokes / shadows / glows as box-shadows, a
// bevel as an inset light and dark rim. Not the renderer's output (that would
// need a GL pass per tile), but close enough to pick by.

const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb01(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${+a.toFixed(2)})`;
};
/** Swatches are ~48 px for art measured in doc px: shrink the distances. */
const S = 0.5;

export function styleSwatchCss(styles: LayerStyles): Record<string, string> {
  const on = activeEffects(styles);
  const shadows: string[] = [];
  let background = `rgba(150, 150, 150, ${styles.fillOpacity})`;
  for (const e of [...on].reverse()) {
    if (e.kind === 'color-overlay') background = rgba(e.color, e.opacity);
    if (e.kind === 'gradient-overlay') {
      const stops = [...e.stops].sort((a, b) => a.pos - b.pos);
      const css = stops
        .map((s) => `rgba(${Math.round(s.color[0] * 255)}, ${Math.round(s.color[1] * 255)}, ${Math.round(s.color[2] * 255)}, ${s.opacity}) ${(s.pos * 100).toFixed(0)}%`)
        .join(', ');
      // Photoshop's angle runs counter-clockwise from "to the right"; CSS's
      // clockwise from "to the top".
      background = `linear-gradient(${90 - (e.reverse ? e.angle + 180 : e.angle)}deg, ${css})`;
    }
  }
  // Box-shadows list top first, as the effects do.
  let ring = 0;
  for (const e of on) {
    switch (e.kind) {
      case 'stroke': {
        const w = Math.max(1, e.size * S);
        if (e.position === 'inside') shadows.push(`inset 0 0 0 ${w}px ${rgba(e.color, e.opacity)}`);
        else {
          ring += w;
          shadows.push(`0 0 0 ${ring}px ${rgba(e.color, e.opacity)}`);
        }
        break;
      }
      case 'inner-shadow': {
        const [dx, dy] = shadowOffset(e.angle, e.distance * S);
        shadows.push(`inset ${dx.toFixed(1)}px ${dy.toFixed(1)}px ${e.size * S}px ${rgba(e.color, e.opacity)}`);
        break;
      }
      case 'inner-glow':
        shadows.push(`inset 0 0 ${e.size * S}px ${rgba(e.color, e.opacity)}`);
        break;
      case 'bevel': {
        const [dx, dy] = shadowOffset(e.angle, 2);
        shadows.push(`inset ${-dx}px ${-dy}px 2px ${rgba(e.highlightColor, e.highlightOpacity)}`);
        shadows.push(`inset ${dx}px ${dy}px 2px ${rgba(e.shadowColor, e.shadowOpacity)}`);
        break;
      }
      case 'outer-glow':
        shadows.push(`0 0 ${e.size * S}px ${e.spread * e.size * S}px ${rgba(e.color, e.opacity)}`);
        break;
      case 'drop-shadow': {
        const [dx, dy] = shadowOffset(e.angle, e.distance * S);
        shadows.push(`${dx.toFixed(1)}px ${dy.toFixed(1)}px ${e.size * S}px ${rgba(e.color, e.opacity)}`);
        break;
      }
    }
  }
  return { background, 'box-shadow': shadows.join(', ') || 'none' };
}
