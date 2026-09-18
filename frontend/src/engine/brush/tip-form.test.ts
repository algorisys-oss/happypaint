import { describe, expect, test } from 'bun:test';
import {
  MIN_TIP_ROUNDNESS,
  applyTipRoundness,
  ellipseChordFactor,
  tipAngleRadOf,
  tipRoundnessOf,
} from './tip-form';

/**
 * The tip's static Roundness / Angle (artist round 16: "flatten Round and
 * Square into an elliptical/flat nib"). What matters to the artist: the slider
 * flattens the dab WITHOUT making it wider than the brush Size, a round brush
 * is untouched, and a flat nib's hairline never beads.
 *
 * Run with `bun test` (from `frontend/`).
 */

/** Semi-axes the stamp shader draws for (radius, aspect): major r/√a, minor r·√a. */
const axes = (radius: number, aspect: number) => ({
  major: radius / Math.sqrt(aspect),
  minor: radius * Math.sqrt(aspect),
});

describe('tipRoundnessOf / tipAngleRadOf', () => {
  test('absent fields mean a round, unrotated tip', () => {
    expect(tipRoundnessOf({})).toBe(1);
    expect(tipAngleRadOf({})).toBe(0);
  });

  test('roundness clamps to [MIN, 1] and survives junk from disk', () => {
    expect(tipRoundnessOf({ tipRoundness: 0 })).toBe(MIN_TIP_ROUNDNESS);
    expect(tipRoundnessOf({ tipRoundness: 3 })).toBe(1);
    expect(tipRoundnessOf({ tipRoundness: NaN })).toBe(1);
    expect(tipRoundnessOf({ tipRoundness: 0.4 })).toBeCloseTo(0.4);
  });

  test('angle is counter-clockwise degrees in, y-down radians out; junk is 0', () => {
    // Photoshop convention: 90° stands the nib upright, i.e. −π/2 in y-down space.
    expect(tipAngleRadOf({ tipAngleDeg: 90 })).toBeCloseTo(-Math.PI / 2);
    expect(tipAngleRadOf({ tipAngleDeg: Infinity })).toBe(0);
  });
});

describe('applyTipRoundness', () => {
  test('roundness 1 is an exact no-op (existing brushes paint identically)', () => {
    expect(applyTipRoundness(10, 0.7, 1)).toEqual({ radius: 10, aspect: 0.7 });
  });

  test('flattening keeps the long side at the brush size', () => {
    // A 20px-diameter round at 25% → 20px long, 5px thin; not the 40px-wide
    // dab the area-preserving shader would give on its own.
    const f = applyTipRoundness(10, 1, 0.25);
    const { major, minor } = axes(f.radius, f.aspect);
    expect(major).toBeCloseTo(10);
    expect(minor).toBeCloseTo(2.5);
  });

  test('pen tilt still elongates a flattened nib on top', () => {
    const tilt = 0.5;
    const f = applyTipRoundness(10, tilt, 0.5);
    const { major, minor } = axes(f.radius, f.aspect);
    expect(major).toBeCloseTo(10 / Math.sqrt(tilt));
    expect(minor).toBeCloseTo(10 * 0.5 * Math.sqrt(tilt));
  });
});

describe('ellipseChordFactor', () => {
  test('along the long axis the full length, across it the thin side', () => {
    expect(ellipseChordFactor(0.2, 0)).toBeCloseTo(1);
    expect(ellipseChordFactor(0.2, Math.PI / 2)).toBeCloseTo(0.2);
    expect(ellipseChordFactor(0.2, Math.PI)).toBeCloseTo(1);
  });

  test('a round tip is 1 in every direction', () => {
    for (const phi of [0, 0.3, 1, 2, 4]) expect(ellipseChordFactor(1, phi)).toBeCloseTo(1);
  });

  test('matches the ellipse radius at 45°', () => {
    // r(φ) = ab/√((b·cosφ)² + (a·sinφ)²) with a = 1, b = 0.5.
    const expected = 0.5 / Math.sqrt(0.25 * 0.5 + 0.5);
    expect(ellipseChordFactor(0.5, Math.PI / 4)).toBeCloseTo(expected);
  });
});
