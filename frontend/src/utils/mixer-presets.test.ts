import { describe, expect, test } from 'bun:test';
import { MIXER_PRESETS, MIXER_PRESET_GROUPS, mixerPresetId } from './mixer-presets';

/**
 * Mixer presets (artist feedback round 20): Photoshop's Dry / Moist / Wet /
 * Very Wet menu, each setting the tool's Wet / Load / Mix at once. The menu
 * shows "Custom" once a slider leaves every preset, so matching must be exact
 * at the sliders' 1% resolution — and survive the /100 float round trip.
 *
 * Run with `bun run test` (from `frontend/`).
 */
describe('mixer presets', () => {
  test('Photoshop’s twelve, in its four families', () => {
    expect(MIXER_PRESETS).toHaveLength(12);
    expect(MIXER_PRESET_GROUPS.map((g) => g.label)).toEqual(['Dry', 'Moist', 'Wet', 'Very Wet']);
    expect(MIXER_PRESET_GROUPS.every((g) => g.presets.length === 3)).toBe(true);
  });

  test('every preset matches itself back', () => {
    for (const p of MIXER_PRESETS) expect(mixerPresetId(p.wet, p.load, p.mix)).toBe(p.id);
  });

  test('slider values (n / 100) still match', () => {
    const wet = MIXER_PRESETS.find((p) => p.id === 'very-wet-heavy-mix')!;
    expect(mixerPresetId(Math.round(wet.wet * 100) / 100, wet.load, (wet.mix * 100) / 100)).toBe(wet.id);
  });

  test('anything else is custom', () => {
    expect(mixerPresetId(0.37, 0.5, 0.5)).toBe('custom');
  });

  test('dry presets never pull canvas colour (Wet and Mix at 0)', () => {
    for (const p of MIXER_PRESETS.filter((q) => q.id.startsWith('dry'))) {
      expect(p.wet).toBe(0);
      expect(p.mix).toBe(0);
    }
  });

  test('ids are unique and every value is a valid slider position', () => {
    expect(new Set(MIXER_PRESETS.map((p) => p.id)).size).toBe(MIXER_PRESETS.length);
    for (const p of MIXER_PRESETS) {
      for (const v of [p.wet, p.mix]) expect(v >= 0 && v <= 1).toBe(true);
      expect(p.load >= 0.01 && p.load <= 1).toBe(true);
    }
  });
});
