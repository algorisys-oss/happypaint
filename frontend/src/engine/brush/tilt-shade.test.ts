import { describe, expect, test } from 'bun:test';
import { tiltShadeFactors } from './brush-engine';

describe('tiltShadeFactors (side-of-lead shading)', () => {
  const shade = { from: 0.5, size: 3, flow: 0.4 };
  test('absent, or below the lean where it starts: no change', () => {
    expect(tiltShadeFactors(undefined, 0.9)).toEqual({ size: 1, flow: 1 });
    expect(tiltShadeFactors(shade, 0)).toEqual({ size: 1, flow: 1 });
    // A normal Apple Pencil hold (tilt ≈ 0.35–0.45) is untouched.
    expect(tiltShadeFactors(shade, 0.45)).toEqual({ size: 1, flow: 1 });
  });
  test('fully flat reaches the set size and flow; halfway is the smoothstep midpoint', () => {
    expect(tiltShadeFactors(shade, 1)).toEqual({ size: 3, flow: 0.4 });
    const mid = tiltShadeFactors(shade, 0.75);
    expect(mid.size).toBeCloseTo(2, 6);
    expect(mid.flow).toBeCloseTo(0.7, 6);
  });
  test('grows steadily with the lean', () => {
    let last = 0;
    for (let t = 0.5; t <= 1.0001; t += 0.05) {
      const f = tiltShadeFactors(shade, Math.min(1, t)).size;
      expect(f).toBeGreaterThanOrEqual(last);
      last = f;
    }
  });
});

describe('tilt shade reaches the engine (v0.255.6)', () => {
  test('the pencils, graphite, charcoal and chalks carry it; the brush store passes it through', async () => {
    const { getPreset } = await import('./brush-presets');
    for (const id of ['pencil', 'pencil-6b', 'charcoal', 'graphite', 'chalk', 'soft-pastel', 'pastel-c']) expect(getPreset(id).tiltShade).toEqual({ from: 0.5, size: 3, flow: 0.45 });
    expect(getPreset('ink').tiltShade).toBeUndefined();
    const bs = await import('../../state/brush-store');
    bs.setPreset('pencil');
    expect(bs.effectiveBrush().tiltShade).toEqual({ from: 0.5, size: 3, flow: 0.45 });
    bs.setPreset('ink');
    expect(bs.effectiveBrush().tiltShade).toBeUndefined();
  });
  test('a brush file’s value is checked', async () => {
    const { coerceTiltShade } = await import('../../state/brush-store');
    expect(coerceTiltShade(undefined)).toBeNull();
    expect(coerceTiltShade({ from: 'x', size: 3, flow: 1 })).toBeNull();
    expect(coerceTiltShade({ from: NaN, size: 3, flow: 1 })).toBeNull();
    expect(coerceTiltShade({ from: -1, size: 99, flow: 2 })).toEqual({ from: 0, size: 6, flow: 1 });
  });
});
