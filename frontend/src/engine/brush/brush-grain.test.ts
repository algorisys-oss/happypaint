import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { GRAIN_FILL_DEFAULT, getGrain, grainTile } from './brush-grain';
import { getPreset, getPresetAsBefore } from './brush-presets';
import { freezeStroke } from '../stroke/path-brush';
import type { PathSpec } from '../stroke/bezier-path';

const hash = (id: string) => {
  const g = getGrain(id);
  if (!g) throw new Error(`no grain ${id}`);
  const t = g.generate();
  return `${t.size}:${createHash('sha256').update(t.data).digest('hex').slice(0, 16)}`;
};

describe('Pencil Tooth grain (artist feedback round 48, v0.253.9)', () => {
  test('existing grain tiles are byte-for-byte what they were (v0.253.8)', () => {
    expect(hash('paper')).toBe('256:5b46786729ac67ed');
    expect(hash('grain')).toBe('256:2e4f17d20372283c');
    expect(hash('rough')).toBe('256:a929bf2df266cd6c');
    expect(hash('canvas')).toBe('256:334c569ac6714a64');
    expect(hash('speckle')).toBe('256:5ff348a0b16ad203');
  });

  test('a 1024² tile with the paper pores: same size per tile px at 4x the scale', () => {
    const tooth = grainTile(getGrain('pencil-tooth')!);
    const paper = grainTile(getGrain('paper')!);
    expect(tooth.size).toBe(1024);
    expect(tooth.data.length).toBe(1024 * 1024);
    // Same value range and spread as `paper` (single-octave value noise).
    const stats = (d: Uint8Array) => {
      let s = 0;
      for (const v of d) s += v;
      const mean = s / d.length;
      let q = 0;
      for (const v of d) q += (v - mean) ** 2;
      return { mean, sd: Math.sqrt(q / d.length) };
    };
    const a = stats(tooth.data), b = stats(paper.data);
    expect(Math.abs(a.mean - b.mean)).toBeLessThan(6);
    expect(Math.abs(a.sd - b.sd)).toBeLessThan(6);
    // Pore size: the mean step between neighbouring texels, scaled by tile
    // px per doc px (1024/240 vs 256/60), matches.
    const step = (t: { size: number; data: Uint8Array }) => {
      let s = 0;
      for (let y = 0; y < t.size; y++) for (let x = 0; x < t.size - 1; x++) s += Math.abs(t.data[y * t.size + x + 1] - t.data[y * t.size + x]);
      return s / (t.size * (t.size - 1));
    };
    expect(Math.abs(step(tooth) - step(paper))).toBeLessThan(1.5);
  });

  test('the Pencil preset uses it, at 240 px a tile, with a fill', () => {
    const g = getPreset('pencil').grain!;
    expect(g.id).toBe('pencil-tooth');
    expect(g.scale).toBe(240);
    expect(g.fill).toBeGreaterThan(GRAIN_FILL_DEFAULT);
  });

  test('no other preset gained a fill: absent = the old 0.12 floor', () => {
    expect(GRAIN_FILL_DEFAULT).toBe(0.12);
    for (const id of ['charcoal', 'ink', 'soft-airbrush', 'hard-round']) expect(getPreset(id).grain?.fill).toBeUndefined();
  });

  test('a Brush path saved before v0.241.26 (no brush copy) freezes to the old Pencil', () => {
    const before = getPresetAsBefore('pencil');
    expect(before.grain).toEqual({ id: 'paper', scale: 60, strength: 0.4 });
    expect(getPreset('pencil').grain!.id).toBe('pencil-tooth'); // not mutated
    const spec = { subpaths: [], stroke: { kind: 'brush', brushId: 'pencil', size: 10, color: [0, 0, 0], opacity: 1 } } as unknown as PathSpec;
    const frozen = freezeStroke(spec, getPresetAsBefore)!;
    expect(frozen.stroke!.brush!.grain).toEqual({ id: 'paper', scale: 60, strength: 0.4 });
    // Everything else is the preset as it is.
    expect(frozen.stroke!.brush!.spacing).toBe(getPreset('pencil').spacing);
  });

  test('presets that did not change resolve as they are', () => {
    expect(getPresetAsBefore('ink')).toBe(getPreset('ink'));
  });
});
