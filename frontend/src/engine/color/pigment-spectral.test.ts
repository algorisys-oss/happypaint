import { describe, expect, test } from 'bun:test';
import type { Rgb } from './color';
import { pigmentMix, pigmentMixModel, PIGMENT_GLSL } from './pigment';
import { spectralMix } from './pigment-spectral';
import { CURRENT_PIGMENT_MODEL, pigmentModelOf, storedPigmentModel, WHITE_HIDING } from './pigment-model';

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
const near = (a: Rgb, b: Rgb, eps: number) => a.every((v, i) => Math.abs(v - b[i]) <= eps);
/** A fixed pseudo-random sequence, so a failure reproduces. */
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('spectral pigment mixing (model 2)', () => {
  test('an unmixed colour comes back as itself', () => {
    const r = rng(7);
    for (let k = 0; k < 3000; k++) {
      const a: Rgb = [r(), r(), r()];
      const b: Rgb = [r(), r(), r()];
      expect(near(spectralMix(a, a, r()), a, 1e-9)).toBe(true);
      expect(near(spectralMix(a, b, 0), a, 1e-9)).toBe(true);
      expect(near(spectralMix(a, b, 1), b, 1e-9)).toBe(true);
    }
    for (const c of [[0, 0, 0], [1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as Rgb[]) expect(near(spectralMix(c, c, 0.4), c, 1e-9)).toBe(true);
  });

  // Kubelka-Munk is steep at the start: 2% of a strong yellow takes most of a
  // blue's blue band (blue 0.97 → 0.60 here; model 1 went further, to 0.68 →
  // 0.57 in one step). So the pin is "in gamut, and no jumpier than model 1".
  test('stays in gamut and steps no more than model 1 does', () => {
    const r = rng(11);
    let worst1 = 0, worst2 = 0;
    for (let k = 0; k < 300; k++) {
      const a: Rgb = [r(), r(), r()];
      const b: Rgb = [r(), r(), r()];
      let p1 = pigmentMix(a, b, 0), p2 = spectralMix(a, b, 0);
      for (let i = 1; i <= 50; i++) {
        const o1 = pigmentMix(a, b, i / 50), o2 = spectralMix(a, b, i / 50);
        for (const v of o2) expect(v >= 0 && v <= 1).toBe(true);
        for (let c = 0; c < 3; c++) {
          worst1 = Math.max(worst1, Math.abs(o1[c] - p1[c]));
          worst2 = Math.max(worst2, Math.abs(o2[c] - p2[c]));
        }
        p1 = o1;
        p2 = o2;
      }
    }
    expect(worst2).toBeLessThanOrEqual(worst1);
  });

  // The reasons for the model (docs/graphics/03-color-and-pigment.md): what
  // model 1 got wrong, as hue/value targets rather than exact bytes.
  test('blue + yellow is a green, black + yellow an olive, navy + white a mid blue', () => {
    const by = spectralMix(hex('#1f3fbf'), hex('#ffd400'), 0.5);
    expect(by[1]).toBeGreaterThan(by[0]);
    expect(by[1]).toBeGreaterThan(by[2]);
    const ky = spectralMix(hex('#101010'), hex('#ffd400'), 0.5);
    expect(Math.max(...ky)).toBeGreaterThan(0.45); // model 1: near black (0.13)
    expect(ky[2]).toBeLessThan(ky[0] * 0.5); // still yellow-olive, not grey
    const nw = spectralMix(hex('#14205a'), hex('#ffffff'), 0.5);
    expect(nw[2]).toBeGreaterThan(nw[0] + 0.2);
    expect(Math.max(...nw)).toBeLessThan(0.9); // model 1: #b6d6f6, nearly white
    const ry = spectralMix(hex('#e02020'), hex('#ffd400'), 0.5);
    expect(ry[1]).toBeGreaterThan(0.3); // orange, not model 1's red
  });

  test('model 1 is unchanged and stays the default for unknown values', () => {
    const a = hex('#1f3fbf'), b = hex('#ffd400');
    expect(pigmentMixModel(a, b, 0.5, undefined)).toEqual(pigmentMix(a, b, 0.5));
    expect(pigmentMixModel(a, b, 0.5, 1)).toEqual(pigmentMix(a, b, 0.5));
    expect(pigmentMixModel(a, b, 0.5, 2)).toEqual(spectralMix(a, b, 0.5));
    expect(pigmentModelOf(undefined)).toBe(1);
    expect(pigmentModelOf(4)).toBe(1);
    expect(pigmentModelOf('2')).toBe(1);
    expect(pigmentModelOf(2)).toBe(2);
    expect(pigmentModelOf(3)).toBe(3);
    expect(CURRENT_PIGMENT_MODEL).toBe(3);
  });

  test('the shaders switch on u_pigModel and read 0 (model 1) when nobody sets it', () => {
    expect(PIGMENT_GLSL).toContain('uniform float u_pigModel;');
    expect(PIGMENT_GLSL).toContain('return u_pigModel > 2.5 ? spectralMix(a, b, t, 4.0) : u_pigModel > 1.5 ? spectralMix(a, b, t, 0.0) : pigmentMix1(a, b, t);');
    expect(WHITE_HIDING).toBe(4); // the GLSL literal above must match
    expect(PIGMENT_GLSL).toContain('vec3 pigmentMix1(vec3 a, vec3 b, float t)');
  });
});

describe('spectral with white hiding power (model 3, v0.271.3)', () => {
  const grey = hex('#808080'), white = hex('#ffffff');
  test('model 2 still mixes exactly as it did (white over grey at 0.5 = #bbbbbb)', () => {
    expect(near(pigmentMixModel(grey, white, 0.5, 2), hex('#bbbbbb'), 1.5 / 255)).toBe(true);
    expect(spectralMix(grey, white, 0.5, 0)).toEqual(spectralMix(grey, white, 0.5));
  });
  test('white covers grey about as well as model 1 does', () => {
    for (const t of [0.3, 0.5]) {
      const m1 = pigmentMixModel(grey, white, t, 1)[0], m2 = pigmentMixModel(grey, white, t, 2)[0], m3 = pigmentMixModel(grey, white, t, 3)[0];
      expect(m3).toBeGreaterThan(m2 + 0.05);
      expect(Math.abs(m3 - m1)).toBeLessThan(0.04);
    }
  });
  test('coloured mixes match model 2 within 1/255: olive, green, orange', () => {
    for (const [a, b] of [['#000000', '#ffd400'], ['#1f3fbf', '#ffd400'], ['#e02020', '#ffd400']]) {
      expect(near(pigmentMixModel(hex(a), hex(b), 0.4, 3), pigmentMixModel(hex(a), hex(b), 0.4, 2), 1 / 255)).toBe(true);
    }
  });
  test('navy + white stays blue (a pale tint, as titanium white gives), lighter than model 2', () => {
    const nw = pigmentMixModel(hex('#14205a'), white, 0.5, 3), n2 = pigmentMixModel(hex('#14205a'), white, 0.5, 2);
    expect(nw[2]).toBeGreaterThan(nw[0] + 0.15);
    expect(nw[0] + nw[1] + nw[2]).toBeGreaterThan(n2[0] + n2[1] + n2[2]);
  });
  test('stays in gamut and keeps the endpoints', () => {
    const r = rng(7);
    for (let i = 0; i < 500; i++) {
      const a: Rgb = [r(), r(), r()], b: Rgb = [r(), r(), r()];
      const m = pigmentMixModel(a, b, r(), 3);
      expect(m.every((v) => v >= 0 && v <= 1 && Number.isFinite(v))).toBe(true);
      expect(near(pigmentMixModel(a, b, 0, 3), a, 2 / 255)).toBe(true);
      expect(near(pigmentMixModel(a, b, 1, 3), b, 2 / 255)).toBe(true);
    }
  });
  test('saving keeps 2 and 3 and leaves model 1 absent', () => {
    expect(storedPigmentModel(3)).toBe(3);
    expect(storedPigmentModel(2)).toBe(2);
    expect(storedPigmentModel(1)).toBeUndefined();
    expect(storedPigmentModel('3')).toBeUndefined();
  });
});
