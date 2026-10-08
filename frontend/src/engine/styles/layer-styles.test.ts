import { describe, expect, test } from 'bun:test';
import {
  activeEffects,
  CONTOUR_IDS,
  contourValue,
  type BevelEffect,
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

describe('Bevel & Emboss (phase 2)', () => {
  test('is first in the dialog, like Photoshop', () => {
    expect(EFFECT_KINDS[0]).toBe('bevel');
  });

  test('its reach covers size plus soften, so the field is built far enough', () => {
    const s: LayerStyles = { fillOpacity: 1, effects: [{ ...defaultEffect('bevel'), size: 12, soften: 3 } as BevelEffect] };
    expect(effectReach(s)).toBe(16);
  });

  test('contour profiles start at 0, end at 1 (bar the hump shapes) and stay in range', () => {
    for (const id of CONTOUR_IDS) {
      for (let i = 0; i <= 20; i++) {
        const v = contourValue(id, i / 20);
        expect(v).toBeGreaterThanOrEqual(-1e-9);
        expect(v).toBeLessThanOrEqual(1 + 1e-9);
      }
      expect(contourValue(id, 0)).toBeCloseTo(id === 'cone-inverted' ? 1 : 0, 6);
    }
    expect(contourValue('linear', 0.25)).toBeCloseTo(0.25, 6);
    expect(contourValue('half-round', 1)).toBeCloseTo(1, 6);
    expect(contourValue('cone', 0.5)).toBeCloseTo(1, 6); // peak in the middle
  });

  test('sanitize keeps a bevel and its contour/texture, clamping the numbers', () => {
    const s = sanitizeStyles({
      fillOpacity: 1,
      effects: [{
        kind: 'bevel', style: 'emboss', depth: 99, direction: 'down', size: 9000, soften: -2,
        angle: 450, altitude: 120, highlightColor: '#ffeeaa', highlightOpacity: 3, shadowColor: 'nope',
        contour: { on: true, shape: 'ring' },
        texture: { on: true, pattern: 'brick', scale: 50, depth: 9, invert: true },
      }],
    })!;
    const b = s.effects[0] as BevelEffect;
    expect(b.style).toBe('emboss');
    expect(b.depth).toBe(10);
    expect(b.direction).toBe('down');
    expect(b.size).toBe(250);
    expect(b.soften).toBe(0);
    expect(b.angle).toBe(90);
    expect(b.altitude).toBe(90);
    expect(b.highlightColor).toBe('#ffeeaa');
    expect(b.highlightOpacity).toBe(1);
    expect(b.shadowColor).toBe(defaultEffect('bevel').shadowColor);
    expect(b.contour).toEqual({ on: true, shape: 'ring' });
    expect(b.texture).toEqual({ on: true, pattern: 'brick', scale: 10, depth: 1, invert: true });
  });

  test('a bevel from a file without contour/texture gets them off, with defaults', () => {
    const s = sanitizeStyles({ fillOpacity: 1, effects: [{ kind: 'bevel' }] })!;
    const b = s.effects[0] as BevelEffect;
    expect(b.contour.on).toBe(false);
    expect(b.texture.on).toBe(false);
    expect(b.style).toBe('inner');
  });
});
