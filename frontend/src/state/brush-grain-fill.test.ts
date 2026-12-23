import { describe, expect, test } from 'bun:test';
import { applyBrush, brushState, effectiveBrush, setGrainFill, setPreset } from './brush-store';
import { getPreset, getPresetAsBefore } from '../engine/brush/brush-presets';
import { GRAIN_FILL_DEFAULT } from '../engine/brush/brush-grain';

/**
 * Grain Fill (v0.253.9) round-trips through the brush store: the Pencil
 * preset brings its fill, a brush saved without one keeps the old floor and
 * saves without one (absent = the version marker), and the slider reaches
 * the engine.
 */
describe('grain fill in the brush store', () => {
  test('picking Pencil brings its grain and fill to the engine', () => {
    setPreset('pencil');
    expect(brushState.grainId).toBe('pencil-tooth');
    expect(brushState.grainFill).toBe(getPreset('pencil').grain!.fill!);
    expect(effectiveBrush().grain).toMatchObject({ id: 'pencil-tooth', scale: 240, fill: getPreset('pencil').grain!.fill });
  });

  test('a brush saved before (no fill) keeps the old floor and saves without a fill', () => {
    applyBrush({ ...getPresetAsBefore('pencil'), id: 'my-old-pencil' });
    expect(brushState.grainFill).toBe(GRAIN_FILL_DEFAULT);
    const g = effectiveBrush().grain!;
    expect(g.id).toBe('paper');
    expect('fill' in g).toBe(false);
  });

  test('the Fill slider reaches the engine, clamped to 0..1', () => {
    setPreset('pencil');
    setGrainFill(0.6);
    expect(effectiveBrush().grain!.fill).toBe(0.6);
    setGrainFill(2);
    expect(brushState.grainFill).toBe(1);
    setGrainFill(GRAIN_FILL_DEFAULT);
    expect('fill' in effectiveBrush().grain!).toBe(false);
  });
});
