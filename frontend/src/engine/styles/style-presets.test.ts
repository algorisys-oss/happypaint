import { describe, expect, test } from 'bun:test';
import { sanitizeStyles } from './layer-styles';
import { BUILTIN_STYLES, parseStylePresets, styleSwatchCss } from './style-presets';

/**
 * Saved layer styles (Photoshop's Styles panel): a per-artist kit kept in
 * localStorage, plus built-ins that ship with the app.
 */
describe('style presets', () => {
  test('every built-in is a valid style that survives sanitizing unchanged', () => {
    expect(BUILTIN_STYLES.length).toBeGreaterThanOrEqual(5);
    for (const p of BUILTIN_STYLES) {
      expect(sanitizeStyles(p.styles)).toEqual(p.styles);
      expect(p.styles.effects.length).toBeGreaterThan(0);
    }
    expect(new Set(BUILTIN_STYLES.map((p) => p.id)).size).toBe(BUILTIN_STYLES.length);
  });

  test('stored presets parse defensively: junk entries and duplicate ids are dropped', () => {
    expect(parseStylePresets(null)).toEqual([]);
    expect(parseStylePresets('not json')).toEqual([]);
    const ok = { id: 'a', name: 'Mine', styles: { fillOpacity: 1, effects: [{ kind: 'stroke', size: 4 }] } };
    const out = parseStylePresets(JSON.stringify([ok, { id: 'a', name: 'dup', styles: ok.styles }, { id: 'b' }, 42]));
    expect(out.map((p) => p.id)).toEqual(['a']);
    expect(out[0].styles.effects[0].kind).toBe('stroke');
  });

  test('the swatch shows the look: overlay colour as the fill, strokes and shadows as box-shadows', () => {
    const css = styleSwatchCss({
      fillOpacity: 1,
      effects: [
        { kind: 'stroke', enabled: true, blendMode: 'normal', opacity: 1, color: '#ffffff', size: 4, position: 'outside' },
        { kind: 'color-overlay', enabled: true, blendMode: 'normal', opacity: 1, color: '#ff0000' },
        { kind: 'drop-shadow', enabled: true, blendMode: 'multiply', opacity: 0.5, color: '#000000', angle: 90, distance: 8, spread: 0, size: 6 },
      ],
    });
    expect(css.background).toContain('255, 0, 0');
    expect(css['box-shadow']).toContain('rgba(255, 255, 255, 1)');
    expect(css['box-shadow']).toContain('rgba(0, 0, 0, 0.5)');
    // A switched-off effect doesn't show.
    const off = styleSwatchCss({ fillOpacity: 1, effects: [{ kind: 'color-overlay', enabled: false, blendMode: 'normal', opacity: 1, color: '#ff0000' }] });
    expect(off.background).not.toContain('255, 0, 0');
  });
});
