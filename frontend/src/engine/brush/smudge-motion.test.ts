import { describe, expect, test } from 'bun:test';
import { PROCREATE_PRESETS } from './presets-procreate.generated';
import { randomSizeFactor, scatterOffset, smudgeMotionOf } from './smudge-motion';

const sprig = PROCREATE_PRESETS.find((p) => p.name === 'Foliage Sprig')!;

describe('smudgeMotionOf', () => {
  test('Foliage Sprig brings its scatter, random size and fixed tip to the Mixer', () => {
    const m = smudgeMotionOf(sprig, 7);
    expect(m.scatter).toBeCloseTo(1.279, 3);
    expect(m.sizeRandom).toHaveLength(1);
    expect(m.follow).toBe(false); // rotation source "none": the leaves keep their orientation
    expect(m.jitter).toBeCloseTo(0.063, 3);
    expect(m.seed).toBe(7);
  });
  test('a stroke-angle brush keeps raking along the travel', () => {
    const m = smudgeMotionOf({ dynamics: { rotation: { source: 'angle', offset: Math.PI / 2 } }, tipAngleDeg: 30 }, 1);
    expect(m.follow).toBe(true);
    expect(m.angle).toBeCloseTo(-Math.PI / 6 + Math.PI / 2, 6); // Angle is counter-clockwise on screen
  });
  test('a plain brush: no scatter, constant size, its static angle', () => {
    const m = smudgeMotionOf({ tipAngleDeg: 45 }, 1);
    expect(m).toMatchObject({ scatter: 0, sizeRandom: [], follow: false, jitter: 0 });
    expect(m.angle).toBeCloseTo(-Math.PI / 4, 6);
  });
  test('pressure size bindings stay with the scalar pressure path', () => {
    const m = smudgeMotionOf({ dynamics: { size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] } }, 1);
    expect(m.sizeRandom).toHaveLength(0);
  });
});

describe('randomSizeFactor', () => {
  const b = sprig.dynamics!.size!;
  test('maps the draw onto the binding range', () => {
    expect(randomSizeFactor(b, [0])).toBeCloseTo(b[0].min!, 6);
    expect(randomSizeFactor(b, [1])).toBeCloseTo(1, 6);
  });
  test('no bindings → constant size', () => {
    expect(randomSizeFactor([], [0.3])).toBe(1);
  });
});

describe('scatterOffset', () => {
  test('σ = 0.41·amt·size, clamped at 2·amt·size', () => {
    expect(scatterOffset(1, 100, 1)).toBeCloseTo(41, 6);
    expect(scatterOffset(1, 100, 10)).toBe(200);
    expect(scatterOffset(1, 100, -10)).toBe(-200);
    expect(scatterOffset(0, 100, 3)).toBe(0);
  });
});
