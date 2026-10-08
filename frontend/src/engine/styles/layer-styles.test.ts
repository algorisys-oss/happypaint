import { describe, expect, test } from 'bun:test';
import {
  activeEffects,
  CONTOUR_IDS,
  EFFECT_BLEND_MODES,
  effectsOf,
  globalLightOf,
  withGlobalLight,
  MAX_INSTANCES,
  MULTI_KINDS,
  contourValue,
  type BevelEffect,
  type PatternOverlayEffect,
  type SatinEffect,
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

  test('sanitize drops junk and unknown kinds, and clamps numbers', () => {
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
    // Two strokes are two strokes now (v0.196.6, Photoshop's "+").
    expect(s.effects.map((e) => e.kind)).toEqual(['stroke', 'stroke', 'outer-glow']);
    const stroke = s.effects[0] as StrokeEffect;
    expect(stroke.opacity).toBe(1);
    expect(stroke.size).toBe(1);
    expect(stroke.color).toBe(defaultEffect('stroke').color);
    expect(stroke.position).toBe('outside');
    expect(s.effects[2].enabled).toBe(true); // absent enabled = on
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

describe('Satin and Pattern Overlay (phase 2)', () => {
  test("Photoshop's order: Satin above the overlays, Pattern Overlay the lowest of them", () => {
    const i = (k: string) => EFFECT_KINDS.indexOf(k as never);
    expect(i('satin')).toBeLessThan(i('color-overlay'));
    expect(i('gradient-overlay')).toBeLessThan(i('pattern-overlay'));
    expect(i('pattern-overlay')).toBeLessThan(i('outer-glow'));
  });

  test("satin's reach is its offset plus its blur; a pattern overlay needs no field", () => {
    const sat = { ...defaultEffect('satin'), distance: 11, size: 14 } as SatinEffect;
    expect(effectReach({ fillOpacity: 1, effects: [sat] })).toBe(25);
    expect(effectReach({ fillOpacity: 1, effects: [defaultEffect('pattern-overlay')] })).toBe(0);
  });

  test('sanitize clamps satin and keeps a known pattern, falling back on junk', () => {
    const s = sanitizeStyles({
      fillOpacity: 1,
      effects: [
        { kind: 'satin', angle: -30, distance: 999, size: -1, contour: 'ring', invert: true },
        { kind: 'pattern-overlay', pattern: 'not-a-pattern', scale: 50, colorB: '#123456' },
      ],
    })!;
    const sat = s.effects.find((e) => e.kind === 'satin') as SatinEffect;
    expect(sat.angle).toBe(330);
    expect(sat.distance).toBe(250);
    expect(sat.size).toBe(0);
    expect(sat.contour).toBe('ring');
    expect(sat.invert).toBe(true);
    const pat = s.effects.find((e) => e.kind === 'pattern-overlay') as PatternOverlayEffect;
    expect(pat.pattern).toBe(defaultEffect('pattern-overlay').pattern);
    expect(pat.scale).toBe(10);
    expect(pat.colorB).toBe('#123456');
  });
});

describe('per-effect blend modes', () => {
  test("new effects take Photoshop's defaults", () => {
    expect(defaultEffect('drop-shadow').blendMode).toBe('multiply');
    expect(defaultEffect('inner-shadow').blendMode).toBe('multiply');
    expect(defaultEffect('satin').blendMode).toBe('multiply');
    expect(defaultEffect('outer-glow').blendMode).toBe('screen');
    expect(defaultEffect('inner-glow').blendMode).toBe('screen');
    expect(defaultEffect('stroke').blendMode).toBe('normal');
    expect(defaultEffect('color-overlay').blendMode).toBe('normal');
    const b = defaultEffect('bevel') as BevelEffect;
    expect(b.highlightMode).toBe('screen');
    expect(b.shadowMode).toBe('multiply');
  });

  test('effects saved before modes existed read as Normal, so old drawings look the same', () => {
    const s = sanitizeStyles({
      fillOpacity: 1,
      effects: [{ kind: 'drop-shadow' }, { kind: 'outer-glow' }, { kind: 'bevel' }],
    })!;
    expect(s.effects.map((e) => e.blendMode)).toEqual(['normal', 'normal', 'normal']);
    const b = s.effects.find((e) => e.kind === 'bevel') as BevelEffect;
    expect([b.highlightMode, b.shadowMode]).toEqual(['normal', 'normal']);
  });

  test('a known mode survives (Hue and friends too, v0.196.8), an unknown one becomes Normal', () => {
    const s = sanitizeStyles({
      fillOpacity: 1,
      effects: [
        { kind: 'stroke', blendMode: 'overlay' },
        { kind: 'color-overlay', blendMode: 'hue' },
        { kind: 'outer-glow', blendMode: 'vivid-light' },
        { kind: 'satin', blendMode: 'sparkly' },
      ],
    })!;
    expect(s.effects.map((e) => [e.kind, e.blendMode])).toEqual([
      ['stroke', 'overlay'],
      ['color-overlay', 'hue'],
      ['outer-glow', 'normal'],
      ['satin', 'normal'],
    ]);
    expect(EFFECT_BLEND_MODES).toContain('multiply');
  });
});

describe('several of one effect (Photoshop\'s "+")', () => {
  test('stroke, both shadows and the colour/gradient overlays can repeat; the rest stay single', () => {
    expect([...MULTI_KINDS].sort()).toEqual(['color-overlay', 'drop-shadow', 'gradient-overlay', 'inner-shadow', 'stroke']);
    const s = sanitizeStyles({
      fillOpacity: 1,
      effects: [
        { kind: 'stroke', size: 2 }, { kind: 'stroke', size: 8 },
        { kind: 'satin' }, { kind: 'satin' },
        { kind: 'drop-shadow' }, { kind: 'drop-shadow' }, { kind: 'drop-shadow' }, { kind: 'drop-shadow' }, { kind: 'drop-shadow' },
      ],
    })!;
    expect(effectsOf(s, 'stroke').map((e) => e.size)).toEqual([2, 8]);
    expect(effectsOf(s, 'satin').length).toBe(1);
    expect(effectsOf(s, 'drop-shadow').length).toBe(MAX_INSTANCES);
  });

  test('reach covers every instance, not only the first', () => {
    const s: LayerStyles = { fillOpacity: 1, effects: [{ ...defaultEffect('stroke'), size: 3 } as StrokeEffect, { ...defaultEffect('stroke'), size: 40 } as StrokeEffect] };
    expect(effectReach(s)).toBe(40);
  });
});

describe('Global Light', () => {
  test('new shadows and bevels use it, as in Photoshop; styles saved earlier keep their own angle', () => {
    expect((defaultEffect('drop-shadow') as ShadowEffect).useGlobalLight).toBe(true);
    expect((defaultEffect('bevel') as BevelEffect).useGlobalLight).toBe(true);
    const s = sanitizeStyles({ fillOpacity: 1, effects: [{ kind: 'drop-shadow', angle: 30 }, { kind: 'bevel' }] })!;
    expect((s.effects[0] as ShadowEffect).useGlobalLight).toBe(false);
    expect((s.effects[1] as BevelEffect).useGlobalLight).toBe(false);
  });

  test("the document's light is the one its linked effects share, 120°/30° when none", () => {
    expect(globalLightOf([])).toEqual({ angle: 120, altitude: 30 });
    const linked: LayerStyles = { fillOpacity: 1, effects: [{ ...(defaultEffect('bevel') as BevelEffect), angle: 60, altitude: 45 }] };
    const own: LayerStyles = { fillOpacity: 1, effects: [{ ...(defaultEffect('drop-shadow') as ShadowEffect), angle: 10, useGlobalLight: false }] };
    expect(globalLightOf([own, linked])).toEqual({ angle: 60, altitude: 45 });
  });

  test('applying a light turns every linked effect and leaves the rest', () => {
    const s: LayerStyles = {
      fillOpacity: 1,
      effects: [
        { ...(defaultEffect('drop-shadow') as ShadowEffect), angle: 120 },
        { ...(defaultEffect('inner-shadow') as ShadowEffect), angle: 10, useGlobalLight: false },
        { ...(defaultEffect('bevel') as BevelEffect), angle: 120, altitude: 30 },
      ],
    };
    const out = withGlobalLight(s, { angle: 45, altitude: 60 })!;
    expect((out.effects[0] as ShadowEffect).angle).toBe(45);
    expect((out.effects[1] as ShadowEffect).angle).toBe(10);
    expect([(out.effects[2] as BevelEffect).angle, (out.effects[2] as BevelEffect).altitude]).toEqual([45, 60]);
    expect(withGlobalLight({ fillOpacity: 1, effects: [defaultEffect('stroke')] }, { angle: 1, altitude: 1 })).toBeNull();
  });
});
