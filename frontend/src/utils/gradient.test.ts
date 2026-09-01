import { describe, expect, test } from 'bun:test';
import { gradientColors, gradientEndpoints } from './gradient';

/**
 * Gradient stops (v0.173.3). The tool has always painted the current colour
 * fading to transparent — Photoshop's "Foreground to Transparent" preset. This
 * adds its sibling, "Foreground to Background", and a Reverse toggle.
 *
 * Reverse is implemented by SWAPPING the drag's endpoints rather than by
 * inverting anything in the shader: the shader's ramp is
 * `t = dot(p − a, b − a) / |b − a|²`, so swapping a and b yields exactly
 * `1 − t` between the same two points. That equivalence is the reason there is
 * no reverse uniform, and it is what these tests pin down.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const FG = '#ff0000';
const BG = '#0000ff';

describe('gradientColors', () => {
  test('to-transparent keeps one colour — the second stop is the same hue at alpha 0', () => {
    expect(gradientColors('to-transparent', FG, BG)).toEqual({ color: [1, 0, 0], color2: null });
  });

  test('to-background carries the parked background as the second stop', () => {
    expect(gradientColors('to-background', FG, BG)).toEqual({ color: [1, 0, 0], color2: [0, 0, 1] });
  });

  test('the first stop is always the foreground — the colour you paint with', () => {
    for (const mode of ['to-transparent', 'to-background'] as const) {
      expect(gradientColors(mode, '#00ff00', BG).color).toEqual([0, 1, 0]);
    }
  });
});

describe('gradientEndpoints', () => {
  const a = { x: 10, y: 20 };
  const b = { x: 90, y: 60 };

  test('unreversed, the drag is used as-is', () => {
    expect(gradientEndpoints(a, b, false)).toEqual([a, b]);
  });

  test('reversed, the endpoints swap — which inverts the shader ramp', () => {
    expect(gradientEndpoints(a, b, true)).toEqual([b, a]);
  });

  test('reversing twice is the identity', () => {
    const [ra, rb] = gradientEndpoints(a, b, true);
    expect(gradientEndpoints(ra, rb, true)).toEqual([a, b]);
  });

  test('a zero-length drag survives the swap (the shader clamps it)', () => {
    expect(gradientEndpoints(a, a, true)).toEqual([a, a]);
  });
});
