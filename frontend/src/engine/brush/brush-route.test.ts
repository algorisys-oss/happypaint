import { describe, expect, test } from 'bun:test';
import { getPreset } from './brush-presets';
import { routeBrush } from './brush-route';

/** Shared by the pointer handler and the scripting API (v0.211.1). */
describe('routeBrush', () => {
  test('a dry brush stays dry', () => {
    expect(routeBrush(getPreset('manga-g-pen'), { fluid: true })).toEqual({ kind: 'dry' });
  });

  test('a fluid brush takes the wet simulation; opacity scales pigment, not water', () => {
    const b = { ...getPreset('watercolor-live'), opacity: 0.5 };
    const r = routeBrush(b, { fluid: true });
    expect(r.kind).toBe('fluid');
    if (r.kind !== 'fluid') return;
    expect(r.fluid.water).toBe(b.fluid!.water);
    expect(r.fluid.pigment).toBeCloseTo(b.fluid!.pigment * 0.5);
    expect(r.tip.tipId).toBe(b.tipId);
  });

  test('a fluid brush falls through when the wet path is not allowed', () => {
    const r = routeBrush(getPreset('watercolor-live'), { fluid: false });
    expect(r.kind).not.toBe('fluid');
  });

  test('a wet brush smudges with its own wet settings at brush opacity', () => {
    const b = { ...getPreset('watercolor'), opacity: 0.7 };
    const r = routeBrush(b, { fluid: true });
    expect(r.kind).toBe('wet');
    if (r.kind !== 'wet') return;
    expect(r.strength).toBe(0.7);
    expect(r.wet.wetness).toBe(b.wet!.wetness);
    expect(r.wet.mix).toBe(b.wet!.mix);
    // Mixer-only fields stay off for a wet preset.
    expect(r.wet.patch).toBeUndefined();
    expect(r.wet.motion).toBeUndefined();
  });

  test('the Mixer tool overrides any brush with its own Wet/Load/Mix', () => {
    const r = routeBrush(getPreset('manga-g-pen'), {
      fluid: false,
      mixer: { mix: 0.3, load: 0.4, wetness: 0.8, keep: true, seed: 7 },
    });
    expect(r.kind).toBe('wet');
    if (r.kind !== 'wet') return;
    expect(r.wet).toMatchObject({ mix: 0.3, load: 0.4, wetness: 0.8, keep: true, patch: true, pigment: true });
    expect(r.wet.motion?.seed).toBe(7);
  });
});
