import { describe, expect, test } from 'bun:test';
import { builtinPressProfile, cmykToProofRgb, separateRgb } from './cmyk';
import { DELTA_E_SCALE, normalizeProof, PROOF_GRID, separateThroughLut, srgbToLab } from './press-profile';

/**
 * The built-in press model, tested where it broke: an artist proofing a soft
 * watercolour found the print preview desaturating colours a coated press
 * prints exactly (a lavender at chroma 25 lost 63% of it). The separation now
 * inverts the print model, so the invariant is "in-gamut colours round-trip to
 * themselves; only unprintable ones move" — everything below is that, plus the
 * ink-limit and skeleton-black rules a press actually requires.
 *
 * Run with `bun test` (from `frontend/`).
 */

const press = builtinPressProfile();

/** What the artist sees in Print preview at the defaults: the absolute print
 *  normalised onto the display's black/white. */
const proofed = (r: number, g: number, b: number): [number, number, number] =>
  normalizeProof(cmykToProofRgb(separateRgb(r / 255, g / 255, b / 255)), press.white, press.black);

const deltaE = (rgb: number[], other: number[]): number => {
  const a = srgbToLab(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  const b = srgbToLab(other[0], other[1], other[2]);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
};

const chroma = (rgb: number[], scale = 255): number => {
  const lab = srgbToLab(rgb[0] / scale, rgb[1] / scale, rgb[2] / scale);
  return Math.hypot(lab[1], lab[2]);
};

describe('in-gamut colours survive the proof', () => {
  // The colours from the artist's painting that must NOT move.
  const inGamut: [string, number, number, number][] = [
    ['sky lavender', 140, 140, 185],
    ['dusk blue', 95, 110, 165],
    ['cloud pink', 235, 195, 175],
    ['skin/orange', 225, 150, 110],
    ['pale wash', 200, 210, 205],
    ['mid grey', 128, 128, 128],
  ];
  for (const [name, r, g, b] of inGamut) {
    test(name, () => {
      const out = proofed(r, g, b);
      expect(deltaE([r, g, b], out)).toBeLessThan(2);
      // Chroma specifically: the old model cut these by ~60%.
      expect(chroma(out, 1)).toBeGreaterThan(chroma([r, g, b]) * 0.9);
    });
  }
});

describe('press limits', () => {
  test('white prints as bare paper and proofs as display white', () => {
    expect(separateRgb(1, 1, 1)).toEqual([0, 0, 0, 0]);
    expect(proofed(255, 255, 255).map((v) => Math.round(v * 255))).toEqual([255, 255, 255]);
  });

  test('black hits the ink limit exactly and proofs as display black', () => {
    const k = separateRgb(0, 0, 0);
    expect(k[0] + k[1] + k[2] + k[3]).toBeCloseTo(3, 5);
    expect(proofed(0, 0, 0).map((v) => Math.round(v * 255))).toEqual([0, 0, 0]);
  });

  test('no separation exceeds 300% total ink', () => {
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          const c = separateRgb(r / 255, g / 255, b / 255);
          expect(c[0] + c[1] + c[2] + c[3]).toBeLessThanOrEqual(3.0001);
          for (const v of c) expect(v).toBeGreaterThanOrEqual(0);
        }
  });

  test('skeleton black: light and midtone colours carry no black ink', () => {
    // The old model put 19–28% K under exactly these — the grey veil.
    expect(separateRgb(140 / 255, 140 / 255, 185 / 255)[3]).toBe(0);
    expect(separateRgb(60 / 255, 170 / 255, 70 / 255)[3]).toBe(0);
    // Just past the skeleton-black threshold: a trace of K, not the old 28%.
    expect(separateRgb(95 / 255, 110 / 255, 165 / 255)[3]).toBeLessThan(0.02);
  });

  test('neutrals stay neutral through the proof', () => {
    for (const v of [64, 128, 192]) {
      const out = proofed(v, v, v);
      expect(chroma(out, 1)).toBeLessThan(2);
    }
  });
});

describe('out-of-gamut colours are the ones that move', () => {
  test('saturated sRGB primaries lose chroma', () => {
    const green = proofed(0, 255, 0);
    expect(chroma(green, 1)).toBeLessThan(chroma([0, 255, 0]) * 0.8);
    expect(deltaE([0, 255, 0], green)).toBeGreaterThan(10);
  });

  test('a desaturated colour is flagged in-gamut, a neon one out', () => {
    const dE = (r: number, g: number, b: number): number => {
      const grid = PROOF_GRID;
      const idx =
        (Math.round((b / 255) * (grid - 1)) * grid + Math.round((g / 255) * (grid - 1))) * grid +
        Math.round((r / 255) * (grid - 1));
      return press.proofLut[idx * 4 + 3] / DELTA_E_SCALE;
    };
    expect(dE(140, 140, 185)).toBeLessThan(2);
    expect(dE(0, 255, 0)).toBeGreaterThan(10);
  });
});

describe('the LUT the shader and the TIFF export share', () => {
  test('proof LUT is RGBA at the advertised grid', () => {
    expect(press.proofLut.length).toBe(PROOF_GRID ** 3 * 4);
    expect(press.sepLut.length).toBe(PROOF_GRID ** 3 * 4);
  });

  test('LUT separation matches the solver it was baked from', () => {
    const rgba = new Uint8ClampedArray([140, 140, 185, 255, 225, 150, 110, 255]);
    const bytes = separateThroughLut(press, rgba);
    for (let i = 0; i < 2; i++) {
      const exact = separateRgb(rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255);
      for (let ch = 0; ch < 4; ch++) {
        expect(Math.abs(bytes[i * 4 + ch] - exact[ch] * 255)).toBeLessThan(6);
      }
    }
  });
});
