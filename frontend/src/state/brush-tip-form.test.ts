import { describe, expect, test } from 'bun:test';
import {
  applyBrush,
  brushState,
  effectiveBrush,
  setPreset,
  setTipAngleDeg,
  setTipRoundness,
} from './brush-store';
import { BRUSH_PRESETS } from '../engine/brush/brush-presets';

/**
 * Tip Roundness / Angle round-trip through the brush store: the sliders reach
 * the engine via effectiveBrush, a round/unrotated tip stays out of saved data,
 * and picking a preset resets them while a saved brush brings its own back.
 */
describe('tip roundness / angle in the brush store', () => {
  test('sliders reach effectiveBrush, clamped and wrapped', () => {
    setPreset(BRUSH_PRESETS[0].id);
    setTipRoundness(0.3);
    setTipAngleDeg(-30);
    const b = effectiveBrush();
    expect(b.tipRoundness).toBeCloseTo(0.3);
    expect(b.tipAngleDeg).toBe(330);
    setTipRoundness(0);
    expect(brushState.tipRoundness).toBe(0.05);
    setTipAngleDeg(NaN);
    expect(brushState.tipAngleDeg).toBe(330);
  });

  test('a round, unrotated tip is left out of the brush data', () => {
    setPreset(BRUSH_PRESETS[0].id);
    const b = effectiveBrush();
    expect('tipRoundness' in b).toBe(false);
    expect('tipAngleDeg' in b).toBe(false);
  });

  test('a preset resets them; a saved brush restores its own', () => {
    setTipRoundness(0.2);
    setPreset(BRUSH_PRESETS[0].id);
    expect(brushState.tipRoundness).toBe(1);
    expect(brushState.tipAngleDeg).toBe(0);
    applyBrush({ ...BRUSH_PRESETS[0], id: 'saved', tipRoundness: 0.4, tipAngleDeg: 45 });
    expect(brushState.tipRoundness).toBeCloseTo(0.4);
    expect(brushState.tipAngleDeg).toBe(45);
    expect(effectiveBrush().tipRoundness).toBeCloseTo(0.4);
  });
});
