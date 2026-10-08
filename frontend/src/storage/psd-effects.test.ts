import { describe, expect, test } from 'bun:test';
import { defaultEffect, type BevelEffect, type LayerStyles, type ShadowEffect } from '../engine/styles/layer-styles';
import { psdToStyles, stylesToPsd } from './psd-effects';

/**
 * Photoshop round trip for layer styles: an artist moving a file between
 * Photoshop and happypaint should keep their stroke, shadows and bevel as
 * live effects in both directions (ag-psd's LayerEffectsInfo).
 */
const all = (): LayerStyles => ({
  fillOpacity: 0.6,
  effects: [
    // Own angles (not Global Light), so the file's light doesn't override them.
    { ...(defaultEffect('bevel') as BevelEffect), style: 'emboss', size: 9, depth: 2.5, angle: 45, altitude: 40, useGlobalLight: false, contour: { on: true, shape: 'ring' } },
    { ...defaultEffect('stroke'), size: 4, color: '#112233', position: 'inside' },
    { ...defaultEffect('inner-shadow'), distance: 6 },
    defaultEffect('inner-glow'),
    defaultEffect('satin'),
    { ...defaultEffect('color-overlay'), color: '#00ff00', opacity: 0.5, blendMode: 'overlay' },
    defaultEffect('gradient-overlay'),
    { ...(defaultEffect('outer-glow')), spread: 0.25, size: 20 },
    { ...(defaultEffect('drop-shadow') as ShadowEffect), angle: 135, distance: 12, spread: 0.1, size: 7, color: '#ff0000', useGlobalLight: false },
  ],
});

describe('layer styles ↔ Photoshop effects', () => {
  test('every effect we have survives a round trip', () => {
    const src = all();
    // Fill Opacity travels on the PSD layer itself, beside the effects block.
    const back = psdToStyles(stylesToPsd(src), src.fillOpacity, { width: 1000, height: 800 });
    expect(back).toBeDefined();
    expect(back!.fillOpacity).toBeCloseTo(0.6, 6);
    const kinds = back!.effects.map((e) => e.kind).sort();
    expect(kinds).toEqual(src.effects.map((e) => e.kind).sort());
    for (const e of src.effects) {
      const b = back!.effects.find((x) => x.kind === e.kind)!;
      expect(b.enabled).toBe(true);
      expect(b.opacity).toBeCloseTo(e.opacity, 2);
      expect(b.blendMode).toBe(e.blendMode);
      if (e.kind !== 'gradient-overlay' && e.kind !== 'bevel') expect(b.color).toBe(e.color);
    }
    const ds = back!.effects.find((e) => e.kind === 'drop-shadow') as ShadowEffect;
    expect([ds.angle, ds.distance, ds.size]).toEqual([135, 12, 7]);
    expect(ds.spread).toBeCloseTo(0.1, 6);
    const bv = back!.effects.find((e) => e.kind === 'bevel') as BevelEffect;
    expect([bv.style, bv.size, bv.angle, bv.altitude]).toEqual(['emboss', 9, 45, 40]);
    expect(bv.depth).toBeCloseTo(2.5, 6);
    expect(bv.contour).toEqual({ on: true, shape: 'ring' });
    expect([bv.highlightMode, bv.shadowMode]).toEqual(['screen', 'multiply']);
  });

  test('an unused effect is not written, and nothing at all means no effects block', () => {
    expect(stylesToPsd({ fillOpacity: 1, effects: [] })).toBeUndefined();
    const fx = stylesToPsd({ fillOpacity: 1, effects: [defaultEffect('stroke')] })!;
    expect(fx.stroke?.length).toBe(1);
    expect(fx.dropShadow).toBeUndefined();
  });

  test('"Use Global Light" takes the document angle on import', () => {
    const s = psdToStyles(
      { dropShadow: [{ enabled: true, useGlobalLight: true, angle: 10, distance: { units: 'Pixels', value: 5 }, size: { units: 'Pixels', value: 5 } }] },
      undefined,
      { width: 100, height: 100 },
      { angle: 77, altitude: 33 },
    )!;
    expect((s.effects[0] as ShadowEffect).angle).toBe(77);
  });

  test("Photoshop's names for things map onto ours", () => {
    const s = psdToStyles(
      {
        dropShadow: [{ enabled: true, blendMode: 'linear dodge' }],
        outerGlow: { enabled: false, blendMode: 'vivid light' },
        bevel: { enabled: true, style: 'stroke emboss', useShape: true, contour: { name: 'Cone - Inverted', curve: [] } },
      },
      undefined,
      { width: 100, height: 100 },
    )!;
    expect(s.effects.find((e) => e.kind === 'drop-shadow')!.blendMode).toBe('add');
    const og = s.effects.find((e) => e.kind === 'outer-glow')!;
    expect(og.enabled).toBe(false);
    expect(og.blendMode).toBe('normal'); // no Vivid Light here
    const bv = s.effects.find((e) => e.kind === 'bevel') as BevelEffect;
    expect(bv.style).toBe('inner'); // Stroke Emboss needs a stroke to emboss: nearest is Inner
    expect(bv.contour.shape).toBe('cone-inverted');
  });

  test('a contour Photoshop names differently is matched by its curve', () => {
    const curve = Array.from({ length: 11 }, (_, i) => ({ x: i * 25.5, y: Math.sqrt(1 - (1 - i / 10) ** 2) * 255 }));
    const s = psdToStyles({ satin: { enabled: true, contour: { name: 'My custom dome', curve } } }, undefined, { width: 10, height: 10 })!;
    expect((s.effects[0] as { contour: string }).contour).toBe('half-round');
  });

  test('layer fill opacity alone still comes in as a style', () => {
    const s = psdToStyles(undefined, 0.3, { width: 10, height: 10 });
    expect(s).toEqual({ fillOpacity: 0.3, effects: [] });
    expect(psdToStyles(undefined, 1, { width: 10, height: 10 })).toBeUndefined();
  });
});

describe('through real PSD bytes (ag-psd write → read)', () => {
  test('a styled layer and a styled group come back with their effects', async () => {
    const { writePsd, readPsd } = await import('ag-psd');
    const src = all();
    const groupStyles: LayerStyles = { fillOpacity: 1, effects: [{ ...defaultEffect('stroke'), size: 7 }] };
    const buf = writePsd({
      width: 64,
      height: 64,
      children: [
        { name: 'Styled', left: 0, top: 0, right: 0, bottom: 0, effects: stylesToPsd(src), fillOpacity: src.fillOpacity },
        { name: 'Group', opened: true, effects: stylesToPsd(groupStyles), children: [{ name: 'In', left: 0, top: 0, right: 0, bottom: 0 }] },
      ],
    });
    const psd = readPsd(buf, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    const layer = psd.children![0];
    const back = psdToStyles(layer.effects, layer.fillOpacity, { width: 64, height: 64 })!;
    expect(back.fillOpacity).toBeCloseTo(0.6, 2);
    expect(back.effects.map((e) => e.kind).sort()).toEqual(src.effects.map((e) => e.kind).sort());
    const ds = back.effects.find((e) => e.kind === 'drop-shadow') as ShadowEffect;
    expect([ds.angle, ds.distance, ds.size, ds.color]).toEqual([135, 12, 7, '#ff0000']);
    expect(ds.spread).toBeCloseTo(0.1, 6);
    const bv = back.effects.find((e) => e.kind === 'bevel') as BevelEffect;
    expect([bv.style, bv.size, bv.contour.on, bv.contour.shape]).toEqual(['emboss', 9, true, 'ring']);
    const group = psd.children![1];
    const gs = psdToStyles(group.effects, group.fillOpacity, { width: 64, height: 64 })!;
    expect((gs.effects[0] as { size: number }).size).toBe(7);
  });
});

describe('several of one effect cross too', () => {
  test('two strokes and two drop shadows come back in order through real PSD bytes', async () => {
    const { writePsd, readPsd } = await import('ag-psd');
    const src: LayerStyles = {
      fillOpacity: 1,
      effects: [
        { ...defaultEffect('stroke'), size: 3, color: '#ffffff' },
        { ...defaultEffect('stroke'), size: 9, color: '#000000' },
        { ...(defaultEffect('drop-shadow') as ShadowEffect), distance: 4 },
        { ...(defaultEffect('drop-shadow') as ShadowEffect), distance: 30, color: '#ff0000' },
      ],
    };
    const buf = writePsd({ width: 32, height: 32, children: [{ name: 'L', left: 0, top: 0, right: 0, bottom: 0, effects: stylesToPsd(src) }] });
    const layer = readPsd(buf, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true }).children![0];
    const back = psdToStyles(layer.effects, layer.fillOpacity, { width: 32, height: 32 })!;
    expect(back.effects.filter((e) => e.kind === 'stroke').map((e) => [(e as { size: number }).size, e.color])).toEqual([[3, '#ffffff'], [9, '#000000']]);
    expect(back.effects.filter((e) => e.kind === 'drop-shadow').map((e) => (e as ShadowEffect).distance)).toEqual([4, 30]);
  });
});

describe('Global Light in Photoshop files', () => {
  test('a linked effect stays linked through a round trip', () => {
    const src: LayerStyles = { fillOpacity: 1, effects: [{ ...(defaultEffect('drop-shadow') as ShadowEffect), angle: 60, useGlobalLight: true }] };
    const back = psdToStyles(stylesToPsd(src), 1, { width: 10, height: 10 }, { angle: 60, altitude: 30 })!;
    const ds = back.effects[0] as ShadowEffect;
    expect([ds.useGlobalLight, ds.angle]).toEqual([true, 60]);
  });
});
