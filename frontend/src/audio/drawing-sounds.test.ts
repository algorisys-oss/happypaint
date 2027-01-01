import { describe, expect, it } from 'bun:test';
import { crackleSamples, FAMILY_VOICES, FULL_SPEED, masterGain, RASP_VOICES, SCRATCH_VOICES, voiceLevel } from './drawing-sounds';
import { existsSync, statSync } from 'node:fs';
import {
  DEFAULT_DRAWING_SOUNDS,
  sanitizeDrawingSounds,
  setDrawingSoundsOn,
  soundFamilyOf,
  strokeSound,
} from '../state/drawing-sounds-store';

describe('drawing sound levels', () => {
  it('a faster stroke and a harder press are louder', () => {
    const v = FAMILY_VOICES.pencil;
    expect(voiceLevel(v, FULL_SPEED, 0.5).gain).toBeGreaterThan(voiceLevel(v, FULL_SPEED / 4, 0.5).gain);
    expect(voiceLevel(v, FULL_SPEED, 1).gain).toBeGreaterThan(voiceLevel(v, FULL_SPEED, 0.2).gain);
  });

  it('a still pen is silent, except the airbrush, which hisses while held', () => {
    expect(voiceLevel(FAMILY_VOICES.pencil, 0, 1).gain).toBe(0);
    expect(voiceLevel(FAMILY_VOICES.airbrush, 0, 1).gain).toBeGreaterThan(0);
  });

  it('a drying dip-ink nib scratches harder', () => {
    const v = FAMILY_VOICES.ink;
    expect(voiceLevel(v, 1, 0.5, 1).gain).toBeGreaterThan(voiceLevel(v, 1, 0.5, 0).gain);
    expect(voiceLevel(v, 1, 0.5, 1).grain).toBeGreaterThan(voiceLevel(v, 1, 0.5, 0).grain);
  });

  it('volume is perceptual, silent at 0', () => {
    expect(masterGain(0)).toBe(0);
    expect(masterGain(0.5)).toBeLessThan(masterGain(1) / 2);
    expect(masterGain(Number.NaN)).toBe(0);
  });

  it('the paper crackle averages 1 (grain never changes the mean loudness)', () => {
    let x = 9;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const d = crackleSamples(48000, 48000, rnd);
    const mean = d.reduce((s, v) => s + v, 0) / d.length;
    expect(mean).toBeCloseTo(1, 6);
    expect(Math.max(...d)).toBeGreaterThan(1.5); // sparse catches stand out
  });

  it('scratch voices are sane: filters in range, pencil bright and wide', () => {
    for (const sv of Object.values(SCRATCH_VOICES)) {
      expect(sv!.grainLo).toBeLessThan(sv!.grainHi);
      expect(sv!.grainHi).toBeLessThan(20000);
      expect(sv!.toothPx).toBeGreaterThan(0);
    }
    expect(SCRATCH_VOICES.pencil!.bedFreq).toBeGreaterThan(6000);
    expect(SCRATCH_VOICES.pencil!.width ?? 0).toBeGreaterThan(0.3);
  });
});

describe('the recorded pencil (rasp)', () => {
  it('the recording ships beside the code, small enough to fetch on first use', () => {
    const f = new URL('./pencil-rasp.mp3', import.meta.url);
    expect(existsSync(f)).toBe(true);
    const kb = statSync(f).size / 1024;
    expect(kb).toBeGreaterThan(50);
    expect(kb).toBeLessThan(600);
  });

  it('the pencil plays from it, with sane slices', () => {
    const v = RASP_VOICES.pencil!;
    expect(v).toBeDefined();
    expect(v.grainLoMs).toBeGreaterThan(10);
    expect(v.grainLoMs).toBeLessThan(v.grainHiMs);
    expect(v.overlap).toBeGreaterThanOrEqual(1);
    expect(v.rateLo).toBeLessThan(v.rateHi); // a faster pencil is brighter
    expect(v.speedCurve).toBeLessThan(1); // slow strokes stay audible
  });
});

describe('drawing sounds setting', () => {
  it('is off by default and coerces bad storage', () => {
    expect(DEFAULT_DRAWING_SOUNDS.on).toBe(false);
    expect(sanitizeDrawingSounds({ on: 1, volume: 7 })).toEqual({ on: false, volume: 1 });
    expect(sanitizeDrawingSounds('x')).toEqual(DEFAULT_DRAWING_SOUNDS);
  });

  it('only brushes whose real tool makes a sound have one', () => {
    expect(soundFamilyOf('pencil')).toBe('pencil');
    expect(soundFamilyOf('graphite')).toBe('pencil');
    expect(soundFamilyOf('charcoal')).toBe('charcoal');
    expect(soundFamilyOf('soft-pastel')).toBe('charcoal');
    expect(soundFamilyOf('crowquill')).toBe('ink');
    expect(soundFamilyOf('manga-g-pen')).toBe('ink');
    expect(soundFamilyOf('marker')).toBe('marker');
    expect(soundFamilyOf('soft-airbrush')).toBe('airbrush');
    for (const silent of ['hard-round', 'sumi-e', 'brush-pen', 'watercolor', 'oil-paint', 'screentone', 'flatting', 'glow']) {
      expect(soundFamilyOf(silent)).toBeNull();
    }
  });

  it('a stroke makes a sound only while the setting is on', () => {
    setDrawingSoundsOn(false);
    expect(strokeSound('pencil')).toBeNull();
    setDrawingSoundsOn(true);
    expect(strokeSound('pencil')).toBe('pencil');
    expect(strokeSound('hard-round')).toBeNull();
    setDrawingSoundsOn(false);
  });
});
