import { describe, expect, test } from 'bun:test';
import { addPressureSample, newPressureProfile, pathPressures, pressureAt } from './pressure-profile';

describe('pressure profile', () => {
  test('interpolates by fraction of arc length', () => {
    const pr = newPressureProfile();
    addPressureSample(pr, 0, 0, 0.2);
    addPressureSample(pr, 10, 0, 0.4);
    addPressureSample(pr, 30, 0, 0.8);
    expect(pressureAt(pr, 0)).toBeCloseTo(0.2);
    expect(pressureAt(pr, 1)).toBeCloseTo(0.8);
    expect(pressureAt(pr, 1 / 3)).toBeCloseTo(0.4); // 10 of 30
    expect(pressureAt(pr, 2 / 3)).toBeCloseTo(0.6); // halfway from 10 to 30
  });

  test('a light stroke re-drawn as a shape stays light', () => {
    const pr = newPressureProfile();
    for (let i = 0; i <= 20; i++) addPressureSample(pr, i * 5, Math.sin(i) * 3, 0.25);
    const line = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }];
    for (const p of pathPressures(line, pr)) expect(p).toBeCloseTo(0.25);
  });

  test('a taper at the end stays at the end, whatever the new length', () => {
    const pr = newPressureProfile();
    addPressureSample(pr, 0, 0, 0.9);
    addPressureSample(pr, 80, 0, 0.9);
    addPressureSample(pr, 100, 0, 0.1);
    const out = pathPressures([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 500, y: 0 }], pr);
    expect(out[0]).toBeCloseTo(0.9);
    expect(out[1]).toBeCloseTo(0.9);
    expect(out[2]).toBeCloseTo(0.1);
  });

  test('no samples falls back to full pressure; junk is ignored', () => {
    const pr = newPressureProfile();
    expect(pathPressures([{ x: 0, y: 0 }, { x: 1, y: 0 }], pr)).toEqual([1, 1]);
    expect(pathPressures([{ x: 0, y: 0 }], null)).toEqual([1]);
    addPressureSample(pr, 0, 0, NaN);
    expect(pressureAt(pr, 0.5)).toBeNull();
    addPressureSample(pr, 0, 0, 0.3); // a single sample (a press with no move)
    expect(pressureAt(pr, 0.7)).toBeCloseTo(0.3);
  });
});
