import { describe, expect, test } from 'bun:test';
import {
  BUILTIN_PRESETS,
  GRADIENT_SHAPES,
  gradientLut,
  LUT_SIZE,
  legacyStops,
  resolveStops,
  reverseStops,
  sampleStops,
  sanitizeStops,
  shapeT,
  type ColorStop,
  type ResolvedStop,
} from './gradient';

/**
 * The Gradient tool's model (round 25, v0.188.0). A gradient is a SHAPE (how a
 * pixel's position becomes t∈0..1) plus a list of colour STOPS (how t becomes a
 * colour). Stops can follow the foreground or background colour, which is how
 * Photoshop's two stock presets stay "live" — Foreground to Transparent and
 * Foreground to Background are the built-ins here, expressed as stops.
 *
 * Before this the tool had exactly those two presets as a mode flag and a
 * linear-only shader. The tests below pin that the two presets resolve to the
 * same ramps the old shader painted, so nobody's gradient changes under them.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const FG = '#ff0000';
const BG = '#0000ff';
const fgToTransparent = BUILTIN_PRESETS.find((p) => p.id === 'fg-transparent')!.stops;
const fgToBg = BUILTIN_PRESETS.find((p) => p.id === 'fg-bg')!.stops;

const close = (a: number[], b: number[], eps = 1e-6) =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps);

describe('built-in presets', () => {
  test('Foreground to Transparent: the foreground colour throughout, alpha 1 → 0', () => {
    const s = resolveStops(fgToTransparent, FG, BG);
    expect(s).toEqual([
      { pos: 0, color: [1, 0, 0], opacity: 1 },
      { pos: 1, color: [1, 0, 0], opacity: 0 },
    ]);
  });

  test('Foreground to Background: the two header swatches, both opaque', () => {
    const s = resolveStops(fgToBg, FG, BG);
    expect(s).toEqual([
      { pos: 0, color: [1, 0, 0], opacity: 1 },
      { pos: 1, color: [0, 0, 1], opacity: 1 },
    ]);
  });

  test('the presets follow the colours — change the foreground, the stops change', () => {
    expect(resolveStops(fgToBg, '#00ff00', BG)[0].color).toEqual([0, 1, 0]);
  });

  test('match the recordings made before v0.188.0 (color, color2) exactly', () => {
    expect(legacyStops([1, 0, 0], null)).toEqual(resolveStops(fgToTransparent, FG, BG));
    expect(legacyStops([1, 0, 0], [0, 0, 1])).toEqual(resolveStops(fgToBg, FG, BG));
  });
});

describe('resolveStops', () => {
  test('sorts by position and clamps position and opacity into 0..1', () => {
    const stops: ColorStop[] = [
      { pos: 1.4, source: 'fixed', color: [0, 1, 0], opacity: 2 },
      { pos: -0.2, source: 'fixed', color: [0, 0, 1], opacity: -1 },
    ];
    expect(resolveStops(stops, FG, BG)).toEqual([
      { pos: 0, color: [0, 0, 1], opacity: 0 },
      { pos: 1, color: [0, 1, 0], opacity: 1 },
    ]);
  });

  test('a fixed stop keeps its own colour whatever the swatches are', () => {
    const s = resolveStops([{ pos: 0, source: 'fixed', color: [0.2, 0.4, 0.6], opacity: 1 }], FG, BG);
    expect(s[0].color).toEqual([0.2, 0.4, 0.6]);
  });
});

describe('sampleStops', () => {
  const ramp: ResolvedStop[] = [
    { pos: 0, color: [1, 0, 0], opacity: 1 },
    { pos: 0.5, color: [0, 1, 0], opacity: 0.5 },
    { pos: 1, color: [0, 0, 1], opacity: 0 },
  ];

  test('hits each stop exactly', () => {
    expect(sampleStops(ramp, 0)).toEqual([1, 0, 0, 1]);
    expect(sampleStops(ramp, 0.5)).toEqual([0, 1, 0, 0.5]);
    expect(sampleStops(ramp, 1)).toEqual([0, 0, 1, 0]);
  });

  test('interpolates colour and opacity linearly between neighbours', () => {
    expect(close(sampleStops(ramp, 0.25), [0.5, 0.5, 0, 0.75])).toBe(true);
  });

  test('holds the end colours outside the first and last stop', () => {
    const inner: ResolvedStop[] = [
      { pos: 0.2, color: [1, 1, 1], opacity: 1 },
      { pos: 0.8, color: [0, 0, 0], opacity: 1 },
    ];
    expect(sampleStops(inner, 0.1)).toEqual([1, 1, 1, 1]);
    expect(sampleStops(inner, 0.9)).toEqual([0, 0, 0, 1]);
  });
});

describe('reverseStops', () => {
  test('mirrors every position — t becomes 1 − t — and returns them sorted', () => {
    const r = reverseStops(fgToBg);
    expect(r.map((s) => s.pos)).toEqual([0, 1]);
    expect(r[0].source).toBe('bg'); // the stop that was at 1
    expect(r[1].source).toBe('fg');
  });

  test('reversing a linear gradient equals swapping its endpoints (the old Reverse)', () => {
    // The old tool reversed by swapping a and b. Reversing the STOPS instead
    // works for every shape (a radial's centre must not move), and for linear
    // it lands on the same pixels.
    const a = { x: 10, y: 20 };
    const b = { x: 90, y: 60 };
    const stops = resolveStops(fgToBg, FG, BG);
    const reversed = resolveStops(reverseStops(fgToBg), FG, BG);
    for (const p of [{ x: 0, y: 0 }, { x: 30, y: 35 }, { x: 50, y: 40 }, { x: 120, y: 80 }]) {
      const viaSwap = sampleStops(stops, shapeT('linear', p, b, a));
      const viaStops = sampleStops(reversed, shapeT('linear', p, a, b));
      expect(close(viaSwap, viaStops)).toBe(true);
    }
  });
});

describe('shapeT', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };

  test('linear: projection onto the drag, clamped', () => {
    expect(shapeT('linear', { x: 25, y: 40 }, a, b)).toBeCloseTo(0.25);
    expect(shapeT('linear', { x: -10, y: 0 }, a, b)).toBe(0);
    expect(shapeT('linear', { x: 150, y: 0 }, a, b)).toBe(1);
  });

  test('radial: distance from the start over the drag length, any direction', () => {
    expect(shapeT('radial', { x: 0, y: 50 }, a, b)).toBeCloseTo(0.5);
    expect(shapeT('radial', { x: -30, y: -40 }, a, b)).toBeCloseTo(0.5);
    expect(shapeT('radial', { x: 300, y: 0 }, a, b)).toBe(1);
  });

  test('reflected: linear mirrored about the start point', () => {
    expect(shapeT('reflected', { x: -25, y: 0 }, a, b)).toBeCloseTo(0.25);
    expect(shapeT('reflected', { x: 25, y: 0 }, a, b)).toBeCloseTo(0.25);
  });

  test('diamond: L1 distance in the drag frame, a corner pointing at the end', () => {
    expect(shapeT('diamond', { x: 100, y: 0 }, a, b)).toBeCloseTo(1);
    expect(shapeT('diamond', { x: 50, y: 50 }, a, b)).toBeCloseTo(1);
    expect(shapeT('diamond', { x: 25, y: 25 }, a, b)).toBeCloseTo(0.5);
  });

  test('angle: 0 along the drag, sweeping counter-clockwise on screen', () => {
    // Screen space is y-down, so "up" from the start is counter-clockwise from +x.
    expect(shapeT('angle', { x: 50, y: 0 }, a, b)).toBeCloseTo(0);
    expect(shapeT('angle', { x: 0, y: -50 }, a, b)).toBeCloseTo(0.25);
    expect(shapeT('angle', { x: -50, y: 0 }, a, b)).toBeCloseTo(0.5);
    expect(shapeT('angle', { x: 0, y: 50 }, a, b)).toBeCloseTo(0.75);
  });

  test('angle at the start point itself is 0, not undefined', () => {
    expect(shapeT('angle', a, a, b)).toBe(0);
  });

  test('a zero-length drag never produces NaN', () => {
    for (const s of GRADIENT_SHAPES) {
      expect(Number.isFinite(shapeT(s, { x: 5, y: 5 }, a, a))).toBe(true);
    }
  });
});

describe('gradientLut', () => {
  test('LUT_SIZE RGBA texels, first and last are the end stops', () => {
    const lut = gradientLut(resolveStops(fgToTransparent, FG, BG));
    expect(lut.length).toBe(LUT_SIZE * 4);
    expect(Array.from(lut.slice(0, 4))).toEqual([1, 0, 0, 1]);
    expect(Array.from(lut.slice(-4))).toEqual([1, 0, 0, 0]);
  });

  test('a two-stop ramp is linear in the texel index (so filtering it is exact)', () => {
    const lut = gradientLut(resolveStops(fgToBg, FG, BG));
    const i = 300;
    const t = i / (LUT_SIZE - 1);
    expect(close(Array.from(lut.slice(i * 4, i * 4 + 4)), [1 - t, 0, t, 1], 1e-6)).toBe(true);
  });

  test('sorts its input, so reversed (descending) stops paint the same as sorted ones', () => {
    const asc = resolveStops(fgToBg, FG, BG);
    const desc = [...asc].reverse();
    expect(Array.from(gradientLut(desc))).toEqual(Array.from(gradientLut(asc)));
  });

  test('the optional transfer is applied to colour, not to opacity', () => {
    const lut = gradientLut(resolveStops(fgToTransparent, '#808080', BG), (c) => [c[0] / 2, c[1] / 2, c[2] / 2]);
    expect(lut[0]).toBeCloseTo(128 / 255 / 2);
    expect(lut[3]).toBe(1);
  });
});

describe('sanitizeStops', () => {
  test('keeps well-formed stops', () => {
    expect(sanitizeStops(fgToBg)).toEqual(fgToBg);
  });

  test('rejects junk and anything with fewer than two stops', () => {
    expect(sanitizeStops(null)).toBeNull();
    expect(sanitizeStops([{ pos: 0, source: 'fg', color: [0, 0, 0], opacity: 1 }])).toBeNull();
    expect(sanitizeStops([{ pos: 'x' }, { pos: 1 }])).toBeNull();
    expect(sanitizeStops([
      { pos: 0, source: 'nope', color: [0, 0, 0], opacity: 1 },
      { pos: 1, source: 'fg', color: [0, 0, 0], opacity: 1 },
    ])).toBeNull();
  });
});

/**
 * Midpoints (Photoshop's diamonds between stops). `mid` on a stop is where,
 * between it and the NEXT stop (by position), the colour is exactly halfway —
 * as a fraction of that segment. Absent = 0.5 = plain linear, so every stop
 * saved before midpoints existed paints as it did.
 */
describe('midpoints', () => {
  const seg = (mid?: number): ResolvedStop[] => [
    { pos: 0, color: [0, 0, 0], opacity: 1, ...(mid === undefined ? {} : { mid }) },
    { pos: 1, color: [1, 1, 1], opacity: 1 },
  ];

  test('the colour is halfway exactly at the midpoint', () => {
    expect(sampleStops(seg(0.25), 0.25)[0]).toBeCloseTo(0.5);
    expect(sampleStops(seg(0.8), 0.8)[0]).toBeCloseTo(0.5);
  });

  test('absent or 0.5 is the plain linear ramp', () => {
    for (const t of [0.1, 0.3, 0.7]) {
      expect(sampleStops(seg(), t)[0]).toBeCloseTo(t);
      expect(sampleStops(seg(0.5), t)[0]).toBeCloseTo(t);
    }
  });

  test('ends stay pinned and the ramp stays monotonic', () => {
    const s = seg(0.2);
    expect(sampleStops(s, 0)[0]).toBe(0);
    expect(sampleStops(s, 1)[0]).toBe(1);
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = sampleStops(s, i / 20)[0];
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  test('applies to opacity too, and only to its own segment', () => {
    const three: ResolvedStop[] = [
      { pos: 0, color: [0, 0, 0], opacity: 0, mid: 0.2 },
      { pos: 0.5, color: [1, 1, 1], opacity: 1 },
      { pos: 1, color: [0, 0, 0], opacity: 1 },
    ];
    expect(sampleStops(three, 0.1)[3]).toBeCloseTo(0.5); // 0.2 of the first half
    expect(sampleStops(three, 0.75)[0]).toBeCloseTo(0.5); // second half untouched
  });

  test('an extreme midpoint is clamped, never 0 or 1 (which would be a step)', () => {
    const v = sampleStops(seg(0), 0.5)[0];
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThan(0.5);
    expect(v).toBeLessThan(1);
  });

  test('resolveStops carries the midpoint through', () => {
    const r = resolveStops([
      { pos: 1, source: 'fixed', color: [1, 1, 1], opacity: 1 },
      { pos: 0, source: 'fixed', color: [0, 0, 0], opacity: 1, mid: 0.3 },
    ], FG, BG);
    expect(r[0].mid).toBe(0.3);
    expect(r[1].mid).toBeUndefined();
  });

  test('reverse mirrors each midpoint and moves it to the stop that now starts the segment', () => {
    // 0 —(mid 0.2)— 0.6 —(mid 0.9)— 1  reversed is  0 —(0.1)— 0.4 —(0.8)— 1
    const stops: ColorStop[] = [
      { pos: 0, source: 'fixed', color: [1, 0, 0], opacity: 1, mid: 0.2 },
      { pos: 0.6, source: 'fixed', color: [0, 1, 0], opacity: 1, mid: 0.9 },
      { pos: 1, source: 'fixed', color: [0, 0, 1], opacity: 1 },
    ];
    const r = resolveStops(reverseStops(stops), FG, BG);
    expect(r.map((s) => +s.pos.toFixed(6))).toEqual([0, 0.4, 1]);
    expect(r[0].mid).toBeCloseTo(0.1);
    expect(r[1].mid).toBeCloseTo(0.8);
    expect(r[2].mid).toBeUndefined();
    // And it really is the mirror image, midpoints included.
    const fwd = resolveStops(stops, FG, BG);
    for (const t of [0.05, 0.12, 0.33, 0.55, 0.61, 0.9]) {
      expect(close(sampleStops(r, t), sampleStops(fwd, 1 - t), 1e-9)).toBe(true);
    }
  });

  test('sanitizeStops keeps a numeric midpoint and drops a junk one', () => {
    const ok = sanitizeStops([
      { pos: 0, source: 'fg', color: [0, 0, 0], opacity: 1, mid: 0.3 },
      { pos: 1, source: 'bg', color: [0, 0, 0], opacity: 1, mid: 'x' },
    ]);
    expect(ok?.[0].mid).toBe(0.3);
    expect(ok?.[1].mid).toBeUndefined();
  });
});
