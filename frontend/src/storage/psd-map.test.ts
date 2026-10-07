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
  test('the first batch is exactly these kinds', () => {
    expect([...PSD_ADJUSTMENT_KINDS].sort()).toEqual(
      ['brightness-contrast', 'curves', 'gradient-map', 'hue-saturation', 'invert', 'levels', 'posterize', 'threshold'].sort(),
    );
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
    expect(adjustmentFromPsd({ type: 'vibrance', vibrance: 10 })).toBeNull();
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
  test("colour models we can't convert faithfully return null", () => {
    expect(colorFromPsd({ c: 0, m: 0, y: 0, k: 0 })).toBeNull();
    expect(colorFromPsd({ l: 50, a: 0, b: 0 })).toBeNull();
  });
});
