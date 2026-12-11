import { describe, expect, test } from 'bun:test';
import { linearToSrgb, linearToSrgbByte } from './color';

describe('linearToSrgbByte', () => {
  // What the thumbnail wrote before: Uint8ClampedArray rounding of the exact curve.
  const ref = new Uint8ClampedArray(1);
  const exact = (x: number) => {
    ref[0] = linearToSrgb(x) * 255;
    return ref[0];
  };

  test('gives the same byte as the exact curve', () => {
    let bad = 0;
    for (let i = 0; i <= 200_000; i++) {
      const x = i / 200_000;
      if (linearToSrgbByte(x) !== exact(x)) bad++;
    }
    // Dark values, where the curve is steepest.
    for (let i = 0; i <= 100_000; i++) {
      const x = (i / 100_000) ** 4;
      if (linearToSrgbByte(x) !== exact(x)) bad++;
    }
    expect(bad).toBe(0);
  });

  test('clamps out-of-range and NaN like the byte array would', () => {
    expect(linearToSrgbByte(-0.5)).toBe(0);
    expect(linearToSrgbByte(0)).toBe(0);
    expect(linearToSrgbByte(Number.NaN)).toBe(0);
    expect(linearToSrgbByte(1)).toBe(255);
    expect(linearToSrgbByte(3.7)).toBe(255);
  });
});
