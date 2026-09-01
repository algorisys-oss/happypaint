/**
 * gradient — which two colours the Gradient tool ramps between, and which way
 * round (v0.173.3). Pure: the engine takes colours, the UI holds the choice.
 *
 * Photoshop keeps this in the gradient's colour STOPS — a stop can be "User
 * Color", "Foreground Color" or "Background Color", and its two stock presets
 * (Foreground to Background, Foreground to Transparent) are built from the
 * dynamic ones. We offer exactly those two presets rather than a stop editor:
 * the first stop is always the foreground, and the mode picks the second.
 */

import { hexToRgb01, type Rgb } from '../engine/color/color';

/** Which preset the tool paints. */
export type GradientMode = 'to-transparent' | 'to-background';

export interface GradientPoint {
  x: number;
  y: number;
}

/**
 * The two stops. `color2 === null` means "fade this colour out" — the shader
 * ramps alpha instead of hue, which is the behaviour the tool has always had.
 */
export function gradientColors(
  mode: GradientMode,
  foregroundHex: string,
  backgroundHex: string,
): { color: Rgb; color2: Rgb | null } {
  return {
    color: hexToRgb01(foregroundHex),
    color2: mode === 'to-background' ? hexToRgb01(backgroundHex) : null,
  };
}

/**
 * The endpoints to hand the shader. Reverse swaps them, which inverts the
 * ramp `t = dot(p − a, b − a) / |b − a|²` to `1 − t` over the same span — so
 * reversing needs no uniform and no second code path.
 */
export function gradientEndpoints(
  a: GradientPoint,
  b: GradientPoint,
  reverse: boolean,
): [GradientPoint, GradientPoint] {
  return reverse ? [b, a] : [a, b];
}
