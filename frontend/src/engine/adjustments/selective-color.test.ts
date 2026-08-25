import { describe, expect, test } from 'bun:test';
import {
  MAX_COLOR_SAMPLES,
  colorSampleWeight,
  selectiveColorRgb,
  type ColorSample,
} from './selective-color';
import { rgb01ToHsv, type Rgb } from '../color/color';

/**
 * Selective Colour+ — the CPU reference for the sampled-range recolour shader.
 * `SELECTIVE_COLOR_GLSL` is a line-by-line port of these functions, so pinning
 * the maths here pins the shader too (same pattern as `color/pigment.ts`).
 *
 * The invariants that matter to an artist: a sample recolours what looks like
 * the sampled colour and leaves everything else alone; greys don't get selected
 * by hue noise; and stacked samples blend instead of fighting.
 *
 * Run with `bun test` (from `frontend/`).
 */

const RED: Rgb = [1, 0, 0];
const GREEN: Rgb = [0, 1, 0];
const BLUE: Rgb = [0, 0, 1];
const MID_GREY: Rgb = [0.5, 0.5, 0.5];

const hsvOf = (c: Rgb) => rgb01ToHsv(c[0], c[1], c[2]);

/** A sample that selects `target` within `reach` and shifts hue by `dh`. */
const sample = (target: Rgb, over: Partial<ColorSample> = {}): ColorSample => ({
  target,
  reach: 0.25,
  falloff: 0.15,
  dh: 0,
  ds: 0,
  dv: 0,
  ...over,
});

describe('colorSampleWeight', () => {
  test('an exact match is fully selected', () => {
    expect(colorSampleWeight(hsvOf(RED), hsvOf(RED), 0.25, 0.15)).toBe(1);
  });

  test('an opposite hue is not selected at all', () => {
    const cyan = hsvOf([0, 1, 1]);
    expect(colorSampleWeight(cyan, hsvOf(RED), 0.25, 0.15)).toBe(0);
  });

  test('weight falls off monotonically as the hue drifts away', () => {
    // reach 0 ⇒ no plateau, so every step away from the sample loses weight.
    const t = hsvOf(RED);
    const at = (h: number) => colorSampleWeight({ h, s: 1, v: 1 }, t, 0, 0.5);
    const [w0, w20, w60, w120] = [at(0), at(20), at(60), at(120)];
    expect(w0).toBe(1);
    expect(w0).toBeGreaterThan(w20);
    expect(w20).toBeGreaterThan(w60);
    expect(w60).toBeGreaterThan(w120);
    expect(w120).toBe(0);
  });

  test('hue is ignored between two greys — only value separates them', () => {
    // Two greys with wildly different nominal hues are the *same* colour.
    const greyA = { h: 0, s: 0, v: 0.5 };
    const greyB = { h: 210, s: 0, v: 0.5 };
    expect(colorSampleWeight(greyA, greyB, 0, 0)).toBe(1);
    // A darker grey is still separable.
    expect(colorSampleWeight({ h: 0, s: 0, v: 0.1 }, greyB, 0.05, 0.05)).toBe(0);
  });

  test('a saturated colour is not selected by a grey sample', () => {
    expect(colorSampleWeight(hsvOf(RED), hsvOf(MID_GREY), 0.25, 0.15)).toBe(0);
  });

  test('reach widens the selection, falloff softens its edge', () => {
    const px = { h: 40, s: 1, v: 1 };
    const t = hsvOf(RED);
    expect(colorSampleWeight(px, t, 0.05, 0)).toBe(0);
    expect(colorSampleWeight(px, t, 0.9, 0.1)).toBe(1);
    const soft = colorSampleWeight(px, t, 0.1, 0.6);
    expect(soft).toBeGreaterThan(0);
    expect(soft).toBeLessThan(1);
  });
});

describe('selectiveColorRgb', () => {
  test('no samples leaves the pixel untouched', () => {
    expect(selectiveColorRgb(RED, [])).toEqual(RED);
  });

  test('a zero-delta sample leaves the pixel untouched even at full weight', () => {
    expect(selectiveColorRgb(RED, [sample(RED)])).toEqual(RED);
  });

  test('a disabled sample does nothing', () => {
    const out = selectiveColorRgb(RED, [sample(RED, { dh: 120, enabled: false })]);
    expect(out).toEqual(RED);
  });

  test('rotating the sampled hue by 120° turns red into green', () => {
    const [r, g, b] = selectiveColorRgb(RED, [sample(RED, { dh: 120 })]);
    expect(g).toBeCloseTo(1, 5);
    expect(r).toBeCloseTo(0, 5);
    expect(b).toBeCloseTo(0, 5);
  });

  test('an unselected colour is left alone by the same sample', () => {
    expect(selectiveColorRgb(BLUE, [sample(RED, { dh: 120 })])).toEqual(BLUE);
  });

  test('saturation and value deltas are multiplicative, like Hue/Saturation', () => {
    const [r, g, b] = selectiveColorRgb(RED, [sample(RED, { ds: -1 })]);
    expect(r).toBeCloseTo(1, 5); // fully desaturated red at value 1 = white
    expect(g).toBeCloseTo(1, 5);
    expect(b).toBeCloseTo(1, 5);
    const dark = selectiveColorRgb(RED, [sample(RED, { dv: -0.5 })]);
    expect(dark[0]).toBeCloseTo(0.5, 5);
  });

  test('two samples each recolour their own region independently', () => {
    const samples = [sample(RED, { dh: 120 }), sample(BLUE, { dv: -0.5 })];
    const fromRed = selectiveColorRgb(RED, samples);
    expect(fromRed[1]).toBeCloseTo(1, 5); // red → green
    const fromBlue = selectiveColorRgb(BLUE, samples);
    expect(fromBlue[2]).toBeCloseTo(0.5, 5); // blue → half value, hue intact
    expect(selectiveColorRgb(GREEN, samples)[1]).toBeCloseTo(1, 5); // green untouched
  });

  test('overlapping samples are normalised, never doubled', () => {
    // Two identical full-weight samples must shift exactly as far as one does.
    const once = selectiveColorRgb(RED, [sample(RED, { dh: 120 })]);
    const twice = selectiveColorRgb(RED, [sample(RED, { dh: 120 }), sample(RED, { dh: 120 })]);
    twice.forEach((c, i) => expect(c).toBeCloseTo(once[i], 5));
  });

  test('samples past the cap are ignored, matching the shader', () => {
    const many = Array.from({ length: MAX_COLOR_SAMPLES + 2 }, (_, i) =>
      sample(RED, { dh: i === MAX_COLOR_SAMPLES + 1 ? 120 : 0 }),
    );
    expect(selectiveColorRgb(RED, many)).toEqual(RED);
  });
});
