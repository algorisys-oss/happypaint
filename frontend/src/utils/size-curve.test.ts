import { describe, expect, test } from 'bun:test';
import { sizeFromSlider, sliderFromSize } from './size-curve';

describe('size curve', () => {
  test('ends map to 1 and max', () => {
    expect(sizeFromSlider(0, 1000)).toBe(1);
    expect(sizeFromSlider(1, 1000)).toBe(1000);
  });

  test('small sizes get most of the travel', () => {
    expect(sizeFromSlider(0.5, 1000)).toBeCloseTo(250.75, 1);
    expect(sliderFromSize(10, 1000)).toBeLessThan(0.1);
    expect(sliderFromSize(10, 1000)).toBeGreaterThan(0.09);
  });

  test('round-trips', () => {
    for (const size of [1, 3, 20, 140, 999]) {
      expect(sizeFromSlider(sliderFromSize(size, 1000), 1000)).toBeCloseTo(size, 6);
    }
  });

  test('clamps out-of-range input', () => {
    expect(sizeFromSlider(-1, 500)).toBe(1);
    expect(sizeFromSlider(2, 500)).toBe(500);
    expect(sliderFromSize(5000, 500)).toBe(1);
  });
});
