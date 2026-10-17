import { describe, expect, test } from 'bun:test';
import {
  adjustmentFromPsd,
  adjustmentToPsd,
  colorFromPsd,
  fillFromPsd,
  fillToPsd,
  PSD_ADJUSTMENT_KINDS,
} from './psd-map';
import { defaultParams, type AdjustmentKind, type AdjustmentParams } from '../engine/adjustments/adjustment-renderer';

/**
 * PSD fidelity (v0.193.0): adjustment and fill layers keep their settings
 * through Photoshop instead of being flattened (import) or written empty
 * (export). These are the pure mappings, each tested as a round trip — ours →
 * Photoshop's descriptor → ours — which is what this repo can prove. Whether
 * Photoshop RENDERS a mapped adjustment exactly as we do is not provable here
 * (no Photoshop); the rescaled ones say so beside their mapping.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const DOC = { width: 1000, height: 800 };
const roundTrip = (kind: AdjustmentKind, p: AdjustmentParams) => {
  const psd = adjustmentToPsd(kind, p);
  expect(psd).not.toBeNull();
  return adjustmentFromPsd(psd!);
};
const close = (a: number | undefined, b: number | undefined, eps = 1 / 255 + 1e-9) => {
  expect(Math.abs((a ?? 0) - (b ?? 0))).toBeLessThanOrEqual(eps);
};

describe('adjustment layers', () => {
  test('the mapped kinds are exactly these', () => {
    expect([...PSD_ADJUSTMENT_KINDS].sort()).toEqual(
      [
        'brightness-contrast', 'curves', 'gradient-map', 'hue-saturation', 'invert', 'levels', 'posterize', 'threshold',
        'exposure', 'vibrance', 'photo-filter', 'channel-mixer', 'black-white', 'color-balance', 'cmyk-selective-color',
        'color-lookup',
      ].sort(),
    );
  });

  test('exposure: stops, offset and gamma are the same numbers', () => {
    const p = { exposure: 1.5, expOffset: -0.1, expGamma: 0.8 };
    expect(adjustmentToPsd('exposure', p)).toEqual({ type: 'exposure', exposure: 1.5, offset: -0.1, gamma: 0.8 });
    expect(roundTrip('exposure', p)?.params).toEqual(p);
  });

  test('vibrance: -1..1 ↔ -100..100', () => {
    expect(adjustmentToPsd('vibrance', { vibrance: 0.35, vibSaturation: -0.2 })).toEqual({ type: 'vibrance', vibrance: 35, saturation: -20 });
    expect(roundTrip('vibrance', { vibrance: 0.35, vibSaturation: -0.2 })?.params).toEqual({ vibrance: 0.35, vibSaturation: -0.2 });
  });

  test('photo filter: colour, density and Preserve Luminosity', () => {
    const back = roundTrip('photo-filter', { filterColor: [1, 0.5, 0], filterDensity: 0.4, preserveLum: false })!;
    expect(back.kind).toBe('photo-filter');
    close(back.params.filterColor![1], 0.5);
    expect([back.params.filterDensity, back.params.preserveLum]).toEqual([0.4, false]);
  });

  test('photo filter: a Lab filter colour on the descriptor scale converts (block decoding: psd/adjust-blocks.test.ts)', () => {
    const back = adjustmentFromPsd({ type: 'photo filter', color: { l: 100, a: 0, b: 0 } as never, density: 0.25, preserveLuminosity: true })!;
    back.params.filterColor!.forEach((v) => close(v, 1, 0.01)); // L 100 is white
  });

  test('channel mixer: every row and the constant, in percent; monochrome uses the grey row', () => {
    const p = { ...defaultParams('channel-mixer'), mixRG: 0.25, mixBC: -0.1, mixKB: 0.5 };
    const psd = adjustmentToPsd('channel-mixer', p) as { red: { green: number }; blue: { constant: number }; gray: { blue: number } };
    expect([psd.red.green, psd.blue.constant, psd.gray.blue]).toEqual([25, -10, 50]);
    const back = roundTrip('channel-mixer', p)!.params;
    expect([back.mixRG, back.mixBC, back.mixKB, back.mixRR, back.mixMono]).toEqual([0.25, -0.1, 0.5, 1, false]);
  });

  test('black & white: six weights in percent, the tint and its colour', () => {
    const p = { ...defaultParams('black-white'), bwReds: -0.5, bwMagentas: 2.5, bwTint: true, bwTintColor: [1, 0.8, 0.6] as [number, number, number] };
    expect(adjustmentToPsd('black-white', p)).toMatchObject({
      type: 'black & white', reds: -50, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 250, useTint: true,
    });
    const back = roundTrip('black-white', p)!.params;
    expect([back.bwReds, back.bwYellows, back.bwMagentas, back.bwTint]).toEqual([-0.5, 0.6, 2.5, true]);
    close(back.bwTintColor![1], 0.8);
  });

  test("black & white: Photoshop's Default preset is our default", () => {
    const fromPs = adjustmentFromPsd({ type: 'black & white', reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 })!;
    const d = defaultParams('black-white');
    for (const k of ['bwReds', 'bwYellows', 'bwGreens', 'bwCyans', 'bwBlues', 'bwMagentas'] as const) expect(fromPs.params[k]).toBe(d[k]);
  });

  test('color balance: all three tone ranges and Preserve Luminosity', () => {
    const p = { ...defaultParams('color-balance'), cbShadowCR: -0.3, yellowBlue: 0.45, cbHighMG: 1, preserveLum: false };
    expect(adjustmentToPsd('color-balance', p)).toEqual({
      type: 'color balance',
      shadows: { cyanRed: -30, magentaGreen: 0, yellowBlue: 0 },
      midtones: { cyanRed: 0, magentaGreen: 0, yellowBlue: 45 },
      highlights: { cyanRed: 0, magentaGreen: 100, yellowBlue: 0 },
      preserveLuminosity: false,
    });
    expect(roundTrip('color-balance', p)!.params).toEqual(p);
  });

  test("selective color: nine ranges of C/M/Y/K in percent, and the method", () => {
    const scCmyk = new Array(36).fill(0);
    scCmyk[0] = -0.25; // reds: cyan
    scCmyk[7] = 0.6; // yellows: black
    scCmyk[35] = -1; // blacks: black
    const psd = adjustmentToPsd('cmyk-selective-color', { scCmyk, scMethod: 'absolute' }) as Record<string, unknown>;
    expect(psd).toMatchObject({
      type: 'selective color', mode: 'absolute',
      reds: { c: -25, m: 0, y: 0, k: 0 }, yellows: { c: 0, m: 0, y: 0, k: 60 }, blacks: { c: 0, m: 0, y: 0, k: -100 },
    });
    expect(roundTrip('cmyk-selective-color', { scCmyk, scMethod: 'absolute' })!.params).toEqual({ scCmyk, scMethod: 'absolute' });
    expect(roundTrip('cmyk-selective-color', defaultParams('cmyk-selective-color'))!.params.scMethod).toBe('relative');
  });

  test('color lookup: the .cube travels as the file it was, with Photoshop’s fields kept', () => {
    const text = 'TITLE "swap"\nLUT_3D_SIZE 2\n' + [0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => `${b} ${g} ${r}`))).join('\n') + '\n';
    const p = { lut: { format: 'cube' as const, name: 'Swap.cube', text }, lutPsd: { dither: false, dataOrder: 'rgb' as const } };
    const psd = adjustmentToPsd('color-lookup', p) as { lut3DFileData: Uint8Array; lutFormat: string; dither: boolean };
    expect([psd.lutFormat, psd.dither]).toEqual(['cube', false]);
    expect(new TextDecoder().decode(psd.lut3DFileData)).toBe(text);
    expect(roundTrip('color-lookup', p)!.params).toEqual(p);
  });

  test('color lookup: an unreadable table or a .look stays on the old path', () => {
    const bytes = new TextEncoder().encode('LUT_3D_SIZE 2\n0 0 0\n');
    expect(adjustmentFromPsd({ type: 'color lookup', lookupType: '3dlut', lutFormat: 'cube', lut3DFileData: bytes })).toBeNull();
    expect(adjustmentFromPsd({ type: 'color lookup', lookupType: '3dlut', lutFormat: 'look', lut3DFileData: bytes })).toBeNull();
  });

  test('the new kinds survive real PSD bytes (ag-psd write → read)', async () => {
    const { writePsd, readPsd } = await import('ag-psd');
    const kinds: AdjustmentKind[] = [
      'exposure', 'vibrance', 'photo-filter', 'channel-mixer', 'black-white', 'color-balance', 'cmyk-selective-color',
      'color-lookup',
    ];
    const params: Record<string, AdjustmentParams> = {
      exposure: { exposure: -0.75, expOffset: 0.05, expGamma: 1.2 },
      vibrance: { vibrance: 0.5, vibSaturation: 0.1 },
      'photo-filter': { filterColor: [0, 0.4, 1], filterDensity: 0.6, preserveLum: true },
      'channel-mixer': { ...defaultParams('channel-mixer'), mixMono: true, mixKR: 0.3, mixKG: 0.6, mixKB: 0.1 },
      'black-white': { ...defaultParams('black-white'), bwGreens: 1.2, bwTint: true, bwTintColor: [0.2, 0.4, 0.9] },
      'color-balance': { ...defaultParams('color-balance'), cbShadowYB: -0.2, magentaGreen: 0.15, cbHighCR: 0.6 },
      'cmyk-selective-color': { scCmyk: Array.from({ length: 36 }, (_, i) => ((i * 7) % 21 - 10) / 10), scMethod: 'absolute' },
      'color-lookup': { lut: { format: 'cube', name: 'Id.cube', text: 'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n' } },
    };
    const buf = writePsd({
      width: 8,
      height: 8,
      children: kinds.map((k) => ({ name: k, adjustment: adjustmentToPsd(k, params[k])! })),
    } as never);
    const psd = readPsd(buf, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    psd.children!.forEach((layer, i) => {
      const back = adjustmentFromPsd(layer.adjustment!)!;
      expect(back.kind).toBe(kinds[i]);
      for (const [k, v] of Object.entries(params[kinds[i]])) {
        if (k === 'lut') expect(back.params.lut).toEqual(v as AdjustmentParams['lut']);
        else if (Array.isArray(v)) (v as number[]).forEach((x, j) => close((back.params as Record<string, number[]>)[k][j], x));
        else if (typeof v === 'number') close((back.params as Record<string, number>)[k], v, 1e-3);
        else expect((back.params as Record<string, unknown>)[k]).toBe(v);
      }
    });
  });

  test('invert', () => {
    expect(adjustmentToPsd('invert', {})).toEqual({ type: 'invert' });
    expect(roundTrip('invert', {})).toEqual({ kind: 'invert', params: {} });
  });

  test('posterize: levels are the same number', () => {
    expect(adjustmentToPsd('posterize', { levels: 6 })).toEqual({ type: 'posterize', levels: 6 });
    expect(roundTrip('posterize', { levels: 6 })?.params.levels).toBe(6);
  });

  test('threshold: 0..1 ↔ level 1..255', () => {
    expect(adjustmentToPsd('threshold', { threshold: 0.5 })).toEqual({ type: 'threshold', level: 128 });
    close(roundTrip('threshold', { threshold: 0.5 })?.params.threshold, 0.5);
    expect(adjustmentToPsd('threshold', { threshold: 0 })).toEqual({ type: 'threshold', level: 1 });
  });

  test('hue/saturation: hue in degrees, saturation and lightness ×100', () => {
    const psd = adjustmentToPsd('hue-saturation', { hue: 40, saturation: 0.3, brightness: -0.2 });
    expect(psd).toMatchObject({ type: 'hue/saturation', master: { hue: 40, saturation: 30, lightness: -20 } });
    const back = roundTrip('hue-saturation', { hue: 40, saturation: 0.3, brightness: -0.2 })!;
    expect(back.params.hue).toBe(40);
    close(back.params.saturation, 0.3, 1e-9);
    close(back.params.brightness, -0.2, 1e-9);
  });

  test('levels: 0..1 ↔ 0..255, gamma as is', () => {
    const p = { inBlack: 0.1, inWhite: 0.9, gamma: 1.3, outBlack: 0.05, outWhite: 0.95 };
    const psd = adjustmentToPsd('levels', p);
    expect(psd).toMatchObject({ type: 'levels', rgb: { shadowInput: 26, highlightInput: 230, midtoneInput: 1.3, shadowOutput: 13, highlightOutput: 242 } });
    const back = roundTrip('levels', p)!.params;
    for (const k of ['inBlack', 'inWhite', 'outBlack', 'outWhite'] as const) close(back[k], p[k]);
    expect(back.gamma).toBe(1.3);
  });

  test('curves: master and per-channel points, ×255', () => {
    const p: AdjustmentParams = {
      curve: [{ x: 0, y: 0 }, { x: 0.4, y: 0.6 }, { x: 1, y: 1 }],
      curveR: [{ x: 0, y: 0.1 }, { x: 1, y: 0.9 }],
    };
    const psd = adjustmentToPsd('curves', p) as { rgb: { input: number; output: number }[]; red: unknown; green?: unknown };
    expect(psd.rgb).toEqual([{ input: 0, output: 0 }, { input: 102, output: 153 }, { input: 255, output: 255 }]);
    expect(psd.green).toBeUndefined();
    const back = roundTrip('curves', p)!.params;
    back.curve!.forEach((q, i) => { close(q.x, p.curve![i].x); close(q.y, p.curve![i].y); });
    back.curveR!.forEach((q, i) => { close(q.x, p.curveR![i].x); close(q.y, p.curveR![i].y); });
    expect(back.curveG).toBeUndefined();
  });

  test("brightness/contrast: rescaled to Photoshop's ranges, and back exactly", () => {
    const psd = adjustmentToPsd('brightness-contrast', { brightness: 0.5, contrast: -0.4 });
    expect(psd).toMatchObject({ type: 'brightness/contrast', brightness: 75, contrast: -20, useLegacy: false });
    const back = roundTrip('brightness-contrast', { brightness: 0.5, contrast: -0.4 })!.params;
    close(back.brightness, 0.5, 1e-9);
    close(back.contrast, -0.4, 1e-9);
    expect(adjustmentToPsd('brightness-contrast', { contrast: 0.6 })).toMatchObject({ contrast: 60 });
  });

  test('gradient map: stops as colour stops (0..255), opaque', () => {
    const p: AdjustmentParams = { gradientStops: [{ pos: 0, color: [0, 0, 0.2] }, { pos: 0.6, color: [1, 0.5, 0] }, { pos: 1, color: [1, 1, 1] }] };
    const psd = adjustmentToPsd('gradient-map', p) as { colorStops: { location: number; color: { r: number } }[]; opacityStops: unknown[] };
    expect(psd.colorStops.map((s) => s.location)).toEqual([0, 0.6, 1]);
    expect(psd.colorStops[1].color).toEqual({ r: 255, g: 128, b: 0 });
    const back = roundTrip('gradient-map', p)!.params.gradientStops!;
    back.forEach((s, i) => {
      expect(s.pos).toBe(p.gradientStops![i].pos);
      s.color.forEach((c, k) => close(c, p.gradientStops![i].color[k]));
    });
  });

  test('kinds without a mapping return null (they keep the old behaviour)', () => {
    expect(adjustmentToPsd('gaussian-blur', defaultParams('gaussian-blur'))).toBeNull();
    expect(adjustmentFromPsd({ type: 'color lookup' })).toBeNull(); // no table
    expect(adjustmentFromPsd({ type: 'color lookup', lookupType: 'abstractProfile', profile: new Uint8Array(8) })).toBeNull();
  });
});

describe('fill layers', () => {
  test('solid colour ↔ a Photoshop colour fill', () => {
    const v = fillToPsd('solid-fill', { fillColor: [1, 0.5, 0] }, DOC);
    expect(v).toEqual({ type: 'color', color: { r: 255, g: 128, b: 0 } });
    const back = fillFromPsd(v!, DOC)!;
    expect(back.kind).toBe('solid-fill');
    back.params.fillColor!.forEach((c, i) => close(c, [1, 0.5, 0][i]));
  });

  test('gradient: shape, stops (colour + opacity + midpoint) and Reverse', () => {
    const p: AdjustmentParams = {
      gradShape: 'diamond', gradReverse: true,
      fillStops: [{ pos: 0, color: [1, 0, 0], opacity: 1, mid: 0.3 }, { pos: 1, color: [0, 0, 1], opacity: 0.25 }],
      gradAX: 0.5, gradAY: 0.5, gradBX: 0.5, gradBY: 0.1,
    };
    const v = fillToPsd('gradient-fill', p, DOC) as { type: string; style: string; reverse: boolean; colorStops: unknown[]; opacityStops: { opacity: number }[] };
    expect(v.type).toBe('solid');
    expect(v.style).toBe('diamond');
    expect(v.reverse).toBe(true);
    expect(v.opacityStops.map((s) => s.opacity)).toEqual([1, 0.25]);
    const back = fillFromPsd(v as never, DOC)!.params;
    expect(back.gradShape).toBe('diamond');
    expect(back.gradReverse).toBe(true);
    expect(back.fillStops!.map((s) => s.opacity)).toEqual([1, 0.25]);
    close(back.fillStops![0].mid, 0.3, 0.01);
  });

  for (const shape of ['linear', 'radial', 'reflected'] as const) {
    test(`gradient geometry round-trips (${shape}): angle + scale + offset ↔ our two ends`, () => {
      const p: AdjustmentParams = {
        gradShape: shape, fillStops: [{ pos: 0, color: [0, 0, 0], opacity: 1 }, { pos: 1, color: [1, 1, 1], opacity: 1 }],
        gradAX: 0.2, gradAY: 0.3, gradBX: 0.7, gradBY: 0.6,
      };
      const back = fillFromPsd(fillToPsd('gradient-fill', p, DOC)!, DOC)!.params;
      for (const k of ['gradAX', 'gradAY', 'gradBX', 'gradBY'] as const) close(back[k], p[k], 1e-3);
    });
  }

  test('a pattern fill has no mapping yet (it is exported as pixels)', () => {
    expect(fillToPsd('pattern-fill', defaultParams('pattern-fill'), DOC)).toBeNull();
  });

  test('noise gradients and pattern fills from Photoshop are not mapped', () => {
    expect(fillFromPsd({ type: 'pattern', name: 'p', id: 'x' } as never, DOC)).toBeNull();
    expect(fillFromPsd({ type: 'noise', name: 'n' } as never, DOC)).toBeNull();
  });
});

describe('colorFromPsd', () => {
  test('RGB 0..255, float RGB, grayscale and HSB', () => {
    expect(colorFromPsd({ r: 255, g: 0, b: 51 })).toEqual([1, 0, 0.2]);
    expect(colorFromPsd({ fr: 0.5, fg: 0.25, fb: 1 })).toEqual([0.5, 0.25, 1]);
    // Photoshop's descriptors: grey ink and HSB saturation/brightness are
    // percents (0..100); ag-psd keeps HSB hue as a 0..1 turn.
    expect(colorFromPsd({ k: 25 })).toEqual([0.75, 0.75, 0.75]);
    const hsb = colorFromPsd({ h: 1 / 3, s: 100, b: 100 })!;
    hsb.forEach((c, i) => close(c, [0, 1, 0][i], 1e-6));
  });
  test("CMYK can't convert without the document's profile: null", () => {
    expect(colorFromPsd({ c: 0, m: 0, y: 0, k: 0 })).toBeNull();
  });

  test('Lab (D50) converts: L 50 neutral is mid grey', () => {
    const g = colorFromPsd({ l: 50, a: 0, b: 0 })!;
    g.forEach((v) => expect(Math.abs(v - 0.466)).toBeLessThan(0.01));
  });
});
