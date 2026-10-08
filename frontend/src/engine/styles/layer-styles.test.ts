import { describe, expect, test } from 'bun:test';
import {
  activeEffects,
  defaultEffect,
  effectReach,
  EFFECT_KINDS,
  hasActiveStyles,
  sanitizeStyles,
  shadowOffset,
  type GradientOverlayEffect,
  type LayerStyles,
  type StrokeEffect,
} from './layer-styles';

/**
 * Layer styles (round 12 + round 26): a recipe on the layer, never pixels. The
 * model's job is to be safe to read from disk and cheap to ask "does this layer
 * need the styled path at all?", because the compositor asks per frame.
 */
describe('layer styles model', () => {
  test('every kind has a default that is enabled and fully specified', () => {
    for (const k of EFFECT_KINDS) {
      const e = defaultEffect(k);
      expect(e.kind).toBe(k);
      expect(e.enabled).toBe(true);
      expect(e.opacity).toBeGreaterThan(0);
    }
  });

  test('no styles, all effects off, or nothing but fill 100% → the plain path', () => {
    expect(hasActiveStyles(undefined)).toBe(false);
    expect(hasActiveStyles({ fillOpacity: 1, effects: [] })).toBe(false);
    expect(hasActiveStyles({ fillOpacity: 1, effects: [{ ...defaultEffect('stroke'), enabled: false }] })).toBe(false);
    expect(hasActiveStyles({ fillOpacity: 1, effects: [defaultEffect('stroke')] })).toBe(true);
    // Fill opacity alone is a style: it fades the pixels and keeps effects.
    expect(hasActiveStyles({ fillOpacity: 0.5, effects: [] })).toBe(true);
  });

  test('activeEffects skips disabled and zero-opacity entries', () => {
    const s: LayerStyles = {
      fillOpacity: 1,
      effects: [
        defaultEffect('stroke'),
        { ...defaultEffect('drop-shadow'), enabled: false },
        { ...defaultEffect('outer-glow'), opacity: 0 },
      ],
    };
    expect(activeEffects(s).map((e) => e.kind)).toEqual(['stroke']);
  });

  test('reach is how far outside or inside the edge any effect looks', () => {
    const s: LayerStyles = {
      fillOpacity: 1,
      effects: [
        { ...defaultEffect('stroke'), size: 6 },
        { ...defaultEffect('drop-shadow'), distance: 10, size: 20 },
      ],
    };
    expect(effectReach(s)).toBe(30);
    expect(effectReach({ fillOpacity: 1, effects: [defaultEffect('color-overlay')] })).toBe(0);
  });

  test('Photoshop angle: 120° light casts the shadow down and to the right', () => {
    const [dx, dy] = shadowOffset(120, 10);
    expect(dx).toBeCloseTo(5, 5);
    expect(dy).toBeCloseTo(8.660254, 5); // y grows downward in doc space
    const [ux, uy] = shadowOffset(90, 4); // light from straight above
    expect(ux).toBeCloseTo(0, 5);
    expect(uy).toBeCloseTo(4, 5);
  });

  test('sanitize drops junk, unknown kinds and duplicates, and clamps numbers', () => {
    expect(sanitizeStyles(null)).toBeUndefined();
    expect(sanitizeStyles({ effects: 'nope' })).toBeUndefined();
    const s = sanitizeStyles({
      fillOpacity: 7,
      effects: [
        { kind: 'stroke', enabled: true, opacity: 2, color: 'zzz', size: -4, position: 'sideways' },
        { kind: 'stroke', enabled: true, opacity: 1, color: '#ff0000', size: 3, position: 'inside' },
        { kind: 'satin-of-the-future', enabled: true },
        { kind: 'outer-glow', opacity: 0.5, color: '#00ff00', size: 12, spread: 0.2 },
      ],
    })!;
    expect(s.fillOpacity).toBe(1);
    expect(s.effects.map((e) => e.kind)).toEqual(['stroke', 'outer-glow']);
    const stroke = s.effects[0] as StrokeEffect;
    expect(stroke.opacity).toBe(1);
    expect(stroke.size).toBe(1);
    expect(stroke.color).toBe(defaultEffect('stroke').color);
    expect(stroke.position).toBe('outside');
    expect(s.effects[1].enabled).toBe(true); // absent enabled = on
  });

  test('a gradient overlay with fewer than two stops falls back to the default ramp', () => {
    const s = sanitizeStyles({ fillOpacity: 1, effects: [{ kind: 'gradient-overlay', stops: [] }] })!;
    const g = s.effects[0] as GradientOverlayEffect;
    expect(g.stops.length).toBeGreaterThanOrEqual(2);
  });
});
