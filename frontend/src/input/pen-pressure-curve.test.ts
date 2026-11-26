import { describe, expect, test } from 'bun:test';
import {
  applyPenCurve,
  calibratePenCurve,
  coercePenCurve,
  DEFAULT_PEN_CURVE,
  MIN_CALIBRATION_SAMPLES,
  PEN_FULL_MIN,
  PEN_GAMMA_MAX,
  PEN_GAMMA_MIN,
} from './pen-pressure-curve';
import { createPressureProvider } from './pressure';

describe('applyPenCurve', () => {
  test('the default curve is the one every pen had before the setting', () => {
    for (const raw of [0, 0.01, 0.08, 0.3, 0.5, 0.77, 1]) {
      const before = Math.pow(Math.min(1, Math.max(0.02, raw)), 0.7);
      expect(applyPenCurve(raw, DEFAULT_PEN_CURVE)).toBeCloseTo(before, 10);
    }
  });

  test('"full pressure at" reaches 1 at that raw value and stays there', () => {
    const c = { gamma: 1, full: 0.6 };
    expect(applyPenCurve(0.6, c)).toBeCloseTo(1, 10);
    expect(applyPenCurve(0.9, c)).toBe(1);
    expect(applyPenCurve(0.3, c)).toBeCloseTo(0.5, 10);
  });

  test('a softer exponent lifts the light end', () => {
    const soft = applyPenCurve(0.2, { gamma: 0.5, full: 1 });
    const firm = applyPenCurve(0.2, { gamma: 2, full: 1 });
    expect(soft).toBeGreaterThan(0.2);
    expect(firm).toBeLessThan(0.2);
  });

  test('stays in 0..1 for junk input', () => {
    for (const raw of [-1, NaN, 5]) {
      const v = applyPenCurve(raw, DEFAULT_PEN_CURVE);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('coercePenCurve', () => {
  test('missing or broken values fall back to the default', () => {
    expect(coercePenCurve(undefined)).toEqual(DEFAULT_PEN_CURVE);
    expect(coercePenCurve('x')).toEqual(DEFAULT_PEN_CURVE);
    expect(coercePenCurve({ gamma: 'a', full: null })).toEqual(DEFAULT_PEN_CURVE);
  });

  test('clamps to the allowed range', () => {
    expect(coercePenCurve({ gamma: 99, full: 0.01 })).toEqual({ gamma: PEN_GAMMA_MAX, full: PEN_FULL_MIN });
    expect(coercePenCurve({ gamma: 0.001, full: 3 })).toEqual({ gamma: PEN_GAMMA_MIN, full: 1 });
  });
});

describe('calibratePenCurve', () => {
  const spread = (lo: number, hi: number, n = 200) =>
    Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));

  test('needs enough samples', () => {
    expect(calibratePenCurve(spread(0.1, 0.4, MIN_CALIBRATION_SAMPLES - 1))).toBeNull();
    expect(calibratePenCurve(spread(0.1, 0.4, MIN_CALIBRATION_SAMPLES))).not.toBeNull();
  });

  test('a light pen (raw 0.05–0.40) reaches full pressure near its own top', () => {
    const c = calibratePenCurve(spread(0.05, 0.4))!;
    expect(c.full).toBeGreaterThan(0.35);
    expect(c.full).toBeLessThan(0.41);
    // Its typical pressure lands mid-range, not in the bottom third.
    expect(applyPenCurve(0.225, c)).toBeCloseTo(0.5, 1);
    expect(applyPenCurve(0.4, c)).toBe(1);
  });

  test('a pen that already uses the whole range keeps full at 1', () => {
    const c = calibratePenCurve(spread(0.02, 1))!;
    expect(c.full).toBeGreaterThan(0.94);
    expect(applyPenCurve(0.5, c)).toBeCloseTo(0.5, 1);
  });

  test('ignores zero samples (hover, lift) and stays in range for odd input', () => {
    const c = calibratePenCurve([...spread(0.3, 0.32), ...new Array(500).fill(0)])!;
    expect(c.full).toBeGreaterThanOrEqual(PEN_FULL_MIN);
    expect(c.gamma).toBeGreaterThanOrEqual(PEN_GAMMA_MIN);
    expect(c.gamma).toBeLessThanOrEqual(PEN_GAMMA_MAX);
  });
});

describe('createPressureProvider with a pen curve', () => {
  test('hardware pen pressure goes through the given curve', () => {
    const p = createPressureProvider('pen', { gamma: 1, full: 0.5 });
    expect(p(0, 0, 0, 0.25)).toBeCloseTo(0.5, 10);
    expect(p(1, 0, 8, 0.5)).toBeCloseTo(1, 10);
  });

  test('without a curve it behaves as before', () => {
    const p = createPressureProvider('pen');
    expect(p(0, 0, 0, 0.3)).toBeCloseTo(Math.pow(0.3, 0.7), 10);
  });

  test('mouse ignores the pen curve', () => {
    const a = createPressureProvider('mouse', { gamma: 3, full: 0.2 });
    const b = createPressureProvider('mouse');
    expect(a(0, 0, 0, 0.5)).toBe(b(0, 0, 0, 0.5));
  });
});
