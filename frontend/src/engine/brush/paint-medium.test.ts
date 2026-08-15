import { describe, expect, test } from 'bun:test';
import { pigmentBody, pigmentOpacity } from './paint-medium';

/**
 * The Pigment curves, tested where the artist looks: the default must be a
 * no-op (nothing shipped may change), the ramp must be even (their test sheet
 * ran Pigment 40 → 100 and read the steps off), and Pigment 0 must not turn the
 * brush off.
 *
 * Run with `bun test` (from `frontend/`).
 */

describe('pigmentOpacity', () => {
  test('full pigment is a no-op — every existing brush paints as before', () => {
    expect(pigmentOpacity(1)).toBe(1);
  });

  test('zero pigment is near-clear medium, not a dead brush', () => {
    expect(pigmentOpacity(0)).toBeCloseTo(0.05, 6);
  });

  test('the ramp is even — equal slider steps are equal opacity steps', () => {
    const steps = [0.4, 0.6, 0.8, 1].map(pigmentOpacity);
    for (let i = 2; i < steps.length; i++) {
      expect(steps[i] - steps[i - 1]).toBeCloseTo(steps[1] - steps[0], 6);
    }
  });

  test('half pigment is roughly a half-strength glaze', () => {
    expect(pigmentOpacity(0.5)).toBeCloseTo(0.525, 6);
  });

  test('out-of-range input is clamped, never inverted', () => {
    expect(pigmentOpacity(-1)).toBeCloseTo(0.05, 6);
    expect(pigmentOpacity(2)).toBe(1);
  });
});

describe('pigmentBody', () => {
  test('full pigment keeps the brush preset depth exactly', () => {
    expect(pigmentBody(0.7, 1)).toBeCloseTo(0.7, 6);
  });

  test('thinned paint builds proportionally less relief', () => {
    expect(pigmentBody(0.8, 0.25)).toBeCloseTo(0.2, 6);
  });

  test('no pigment leaves no ridge at all', () => {
    expect(pigmentBody(1, 0)).toBe(0);
  });

  test('a flat brush stays flat however much pigment it carries', () => {
    expect(pigmentBody(0, 1)).toBe(0);
  });

  test('negative depth cannot dig a hole in the height field', () => {
    expect(pigmentBody(-0.5, 1)).toBe(0);
  });
});
