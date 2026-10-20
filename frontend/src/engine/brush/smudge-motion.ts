/**
 * The brush's own motion, carried into the Mixer's smear (artist feedback
 * round 30). Pure.
 *
 * The Mixer shaped each dab with the brush's tip but nothing else: every dab
 * sat on the stroke line, at full size, with the tip turned along the travel.
 * A brush built from scatter, random size and a fixed tip orientation (the
 * Foliage and Flower sets) collapsed into one smooth rotated smear, so
 * blending greens with Foliage Sprig lost the leaves. Photoshop's Mixer Brush
 * keeps the brush's shape dynamics, and so does this: the same scatter
 * spread, random size and rotation rules as the dry stamp path
 * (`BrushEngine`), seeded so a recording replays the same dabs.
 */

import type { BrushSettings } from './brush-presets';
import { evalCurve, type SensorBinding } from './dynamics';
import { tipAngleRadOf } from './tip-form';

export interface SmudgeMotion {
  /** Position scatter, as a fraction of brush size (0 = on the stroke line). */
  scatter: number;
  /** The brush's random-sensor size bindings (empty = constant size). */
  sizeRandom: SensorBinding[];
  /** Turn the tip with the stroke (rotation source `angle`); else hold `angle`. */
  follow: boolean;
  /** Fixed tip rotation, radians (static Angle + the rotation offset). */
  angle: number;
  /** Random rotation per dab, 0..1 → ±jitter·π. */
  jitter: number;
  /** RNG seed for scatter / size / jitter (recorded with the stroke). */
  seed: number;
}

/** The motion a brush brings to the Mixer. */
export function smudgeMotionOf(
  b: Pick<BrushSettings, 'dynamics' | 'tipAngleDeg'>,
  seed: number,
): SmudgeMotion {
  const rot = b.dynamics?.rotation;
  return {
    scatter: Math.max(0, b.dynamics?.scatter ?? 0),
    sizeRandom: (b.dynamics?.size ?? []).filter((s) => s.sensor === 'random'),
    // No rotation dynamic means pen-tilt azimuth on the dry path. The smear has
    // no tilt, so that reads as the static angle (what a mouse gets dry, too).
    follow: rot?.source === 'angle',
    angle: tipAngleRadOf(b) + (rot?.offset ?? 0),
    jitter: Math.max(0, rot?.jitter ?? 0),
    seed,
  };
}

/** Size multiplier for one dab from the random bindings, given 0..1 draws. */
export function randomSizeFactor(bindings: SensorBinding[], draws: number[]): number {
  let f = 1;
  bindings.forEach((s, i) => {
    const c = evalCurve(s.curve, draws[i] ?? 0, s.interp);
    f *= (s.min ?? 0) + ((s.max ?? 1) - (s.min ?? 0)) * c;
  });
  return Math.max(0.05, f);
}

/** Gaussian scatter offset on one axis, matching the dry path: σ = 0.41·amt·size, tail clamped to 2·amt·size. */
export function scatterOffset(scatter: number, size: number, g: number): number {
  const lim = scatter * size * 2;
  return Math.max(-lim, Math.min(lim, g * scatter * size * 0.41));
}
