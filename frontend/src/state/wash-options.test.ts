import { describe, expect, test } from 'bun:test';
import { setWash, washFillOptions } from './tool-store';

describe('washFillOptions', () => {
  test('maps the 0..1 sliders to engine units', () => {
    setWash({ water: 0.6, pigment: 0.7, grade: 0, soft: 0.5, speed: 0.5, waterOnly: false });
    const o = washFillOptions();
    expect(o.pigment).toBeCloseTo(0.7, 9);
    expect(o.soft).toBeCloseTo(12, 9); // half of 24 px
    expect(o.speed).toBeCloseTo(10, 9); // 2 × 25^0.5
  });

  test('Water only lays no pigment, whatever the Pigment slider says', () => {
    setWash({ pigment: 0.9, waterOnly: true });
    expect(washFillOptions().pigment).toBe(0);
    setWash({ waterOnly: false });
    expect(washFillOptions().pigment).toBeCloseTo(0.9, 9);
  });

  test('clamps out-of-range values', () => {
    setWash({ water: 3, speed: -1 });
    const o = washFillOptions();
    expect(o.water).toBe(1);
    expect(o.speed).toBeCloseTo(2, 9);
  });
});
