import { describe, expect, test } from 'bun:test';
import { blendCoverageErase, blendCoverageFill, hardCoverage } from './fill-blend';
import { rgbToLinear, type Rgb } from './color';

/**
 * Fill mode's compositing math, pinned where it broke: an artist set the brush
 * Opacity to 48%, drew a silhouette with Fill mode on, and got a fully opaque
 * shape — overlapping fills never built up because the fill overwrote the
 * destination instead of compositing over it (v0.164.4).
 *
 * The invariants below are that: alpha = coverage × opacity, premultiplied
 * source-over, and opacity 1 at full coverage still reproduces the old hard
 * fill exactly (so nothing that used to look right changed).
 *
 * Run with `bun test` (from `frontend/`).
 */

const RED: Rgb = [1, 0, 0];
const rect = { x: 0, y: 0, width: 1, height: 1 };

/** One-pixel buffer + coverage mask, so each case is just "in → out". */
const onePixel = (
  dst: number[],
  coverage: number,
  opacity: number,
  { alphaLock = false, color = RED }: { alphaLock?: boolean; color?: Rgb } = {},
): number[] => {
  const pixels = new Uint8Array(dst);
  blendCoverageFill(pixels, rect, new Uint8Array([coverage]), 1, color, opacity, alphaLock);
  return Array.from(pixels);
};

describe('blendCoverageFill — opacity', () => {
  test('full coverage at opacity 1 is the old hard opaque fill', () => {
    expect(onePixel([0, 0, 0, 0], 255, 1)).toEqual([255, 0, 0, 255]);
  });

  test('half opacity over transparent leaves a half-alpha, premultiplied pixel', () => {
    const [r, g, b, a] = onePixel([0, 0, 0, 0], 255, 0.5);
    expect(a).toBe(128);
    expect(r).toBe(128); // premultiplied: red × alpha
    expect(g).toBe(0);
    expect(b).toBe(0);
  });

  test('opacity scales linearly with the slider', () => {
    expect(onePixel([0, 0, 0, 0], 255, 0.2)[3]).toBe(51);
    expect(onePixel([0, 0, 0, 0], 255, 0.48)[3]).toBe(122);
    expect(onePixel([0, 0, 0, 0], 255, 0.8)[3]).toBe(204);
  });

  test('overlapping fills build up instead of staying flat', () => {
    const once = onePixel([0, 0, 0, 0], 255, 0.5);
    const twice = onePixel(once, 255, 0.5);
    expect(once[3]).toBe(128);
    expect(twice[3]).toBeGreaterThan(once[3]); // the reported bug: this was flat
    expect(twice[3]).toBe(192); // 0.5 over 0.5 = 0.75
  });

  test('opacity 0 leaves the destination untouched', () => {
    expect(onePixel([10, 20, 30, 40], 255, 0)).toEqual([10, 20, 30, 40]);
  });

  test('a fill composites over existing paint rather than replacing it', () => {
    // Opaque blue underneath, half-opacity red on top → premultiplied purple.
    const out = onePixel([0, 0, 255, 255], 255, 0.5);
    expect(out[3]).toBe(255); // still opaque
    expect(out[0]).toBe(128); // red at 0.5
    expect(out[2]).toBe(128); // blue knocked back by (1 − 0.5)
  });
});

describe('blendCoverageFill — coverage', () => {
  test('zero coverage is skipped entirely', () => {
    expect(onePixel([10, 20, 30, 40], 0, 1)).toEqual([10, 20, 30, 40]);
  });

  test('partial coverage anti-aliases the edge', () => {
    expect(onePixel([0, 0, 0, 0], 128, 1)[3]).toBe(128);
    expect(onePixel([0, 0, 0, 0], 64, 1)[3]).toBe(64);
  });

  test('coverage and opacity multiply', () => {
    // A half-covered edge pixel at half opacity = a quarter of the fill.
    expect(onePixel([0, 0, 0, 0], 128, 0.5)[3]).toBe(64);
  });
});

describe('blendCoverageFill — alpha lock', () => {
  test('recolours existing pixels without changing their alpha', () => {
    const out = onePixel([0, 0, 255, 255], 255, 1, { alphaLock: true });
    expect(out).toEqual([255, 0, 0, 255]);
  });

  test('leaves transparent pixels transparent', () => {
    expect(onePixel([0, 0, 0, 0], 255, 1, { alphaLock: true })).toEqual([0, 0, 0, 0]);
  });

  test('half opacity lerps halfway toward the fill colour', () => {
    // Opaque blue → half-way to red.
    const out = onePixel([0, 0, 255, 255], 255, 0.5, { alphaLock: true });
    expect(out[0]).toBe(128);
    expect(out[2]).toBe(128);
    expect(out[3]).toBe(255); // silhouette preserved
  });

  test('respects the destination alpha when partially transparent', () => {
    // A 50%-alpha pixel recoloured to red stays 50% alpha, premultiplied.
    const out = onePixel([0, 0, 128, 128], 255, 1, { alphaLock: true });
    expect(out).toEqual([128, 0, 0, 128]);
  });
});

describe('blendCoverageFill — float (scene-linear) buffers', () => {
  const floatPixel = (dst: number[], coverage: number, opacity: number): number[] => {
    const pixels = new Float32Array(dst);
    blendCoverageFill(pixels, rect, new Uint8Array([coverage]), 1, [1, 0.5, 0], opacity, false);
    return Array.from(pixels);
  };

  test('converts the fill colour to linear light', () => {
    const [r, g, b, a] = floatPixel([0, 0, 0, 0], 255, 1);
    const lin = rgbToLinear([1, 0.5, 0]);
    expect(a).toBeCloseTo(1, 5);
    expect(r).toBeCloseTo(lin[0], 5);
    expect(g).toBeCloseTo(lin[1], 5);
    expect(b).toBeCloseTo(lin[2], 5);
  });

  test('composites at the requested opacity', () => {
    const [r, , , a] = floatPixel([0, 0, 0, 0], 255, 0.5);
    expect(a).toBeCloseTo(0.5, 5);
    expect(r).toBeCloseTo(rgbToLinear([1, 0.5, 0])[0] * 0.5, 5);
  });
});

describe('blendCoverageFill — region addressing', () => {
  test('reads coverage in document space and writes in region space', () => {
    // 4×4 document, filling the bottom-right 2×2 region only.
    const doc = 4;
    const coverage = new Uint8Array(doc * doc);
    coverage[2 * doc + 3] = 255; // one pixel, at doc (3,2)
    const region = { x: 2, y: 2, width: 2, height: 2 };
    const pixels = new Uint8Array(region.width * region.height * 4);
    blendCoverageFill(pixels, region, coverage, doc, RED, 1, false);
    // doc (3,2) → region (1,0) → index 1
    expect(Array.from(pixels.slice(4, 8))).toEqual([255, 0, 0, 255]);
    expect(Array.from(pixels.slice(0, 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(pixels.slice(8, 16))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

/**
 * Lasso Erase (v0.258.0): the enclosed area is erased at coverage × opacity —
 * premultiplied destination-out, so every channel scales by (1 − alpha) and a
 * pixel keeps its colour as it fades.
 */
describe('blendCoverageErase (Lasso Erase)', () => {
  const erase1 = (dst: number[], coverage: number, opacity: number): number[] => {
    const pixels = new Uint8Array(dst);
    blendCoverageErase(pixels, rect, new Uint8Array([coverage]), 1, opacity);
    return Array.from(pixels);
  };
  test('full coverage at full opacity clears the pixel', () => {
    expect(erase1([200, 100, 50, 255], 255, 1)).toEqual([0, 0, 0, 0]);
  });
  test('half opacity halves every premultiplied channel', () => {
    expect(erase1([200, 100, 50, 255], 255, 0.5)).toEqual([100, 50, 25, 128]);
  });
  test('an anti-aliased edge pixel is erased by its coverage', () => {
    expect(erase1([200, 100, 50, 255], 64, 1)).toEqual([150, 75, 37, 191]);
  });
  test('no coverage leaves the pixel alone', () => {
    expect(erase1([200, 100, 50, 255], 0, 1)).toEqual([200, 100, 50, 255]);
  });
  test('float buffers erase in the same proportion', () => {
    const px = new Float32Array([0.8, 0.4, 0.2, 1]);
    blendCoverageErase(px, rect, new Uint8Array([255]), 1, 0.25);
    expect(Array.from(px).map((v) => Math.round(v * 1000) / 1000)).toEqual([0.6, 0.3, 0.15, 0.75]);
  });
});

describe('hardCoverage (Lasso Fill / Erase with Anti-alias off)', () => {
  test('coverage of half or more becomes full, below half becomes none', () => {
    const m = new Uint8Array([0, 1, 127, 128, 200, 255]);
    hardCoverage(m);
    expect(Array.from(m)).toEqual([0, 0, 0, 255, 255, 255]);
  });
});
