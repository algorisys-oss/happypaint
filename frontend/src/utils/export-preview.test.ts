import { describe, expect, test } from 'bun:test';
import { fitPreview, flattenOnWhite, keepsTransparency } from './export-preview';
import { builtinPressProfile } from '../engine/color/cmyk';
import { proofThroughLut, separateThroughLut } from '../engine/color/press-profile';

/**
 * The Export dialog showed no picture of the drawing (tester report, v0.211.11).
 * Its preview must show what the file holds: transparency only where the
 * format keeps it, white behind flattened formats, press colours for TIFF.
 */

describe('fitPreview', () => {
  test('landscape fits the width, keeps the aspect', () => {
    expect(fitPreview(4000, 2000, 360, 240)).toEqual({ width: 360, height: 180 });
  });
  test('portrait fits the height', () => {
    expect(fitPreview(1000, 3000, 360, 240)).toEqual({ width: 80, height: 240 });
  });
  test('never upscales a small drawing', () => {
    expect(fitPreview(64, 32, 360, 240)).toEqual({ width: 64, height: 32 });
  });
  test('a sliver keeps at least one pixel', () => {
    expect(fitPreview(10000, 1, 360, 240)).toEqual({ width: 360, height: 1 });
  });
  test('degenerate input does not throw', () => {
    expect(fitPreview(0, 0, 360, 240)).toEqual({ width: 1, height: 1 });
  });
});

describe('keepsTransparency', () => {
  test('PNG and PSD keep alpha; JPEG, PPM and TIFF do not', () => {
    expect(keepsTransparency('png')).toBe(true);
    expect(keepsTransparency('psd')).toBe(true);
    expect(keepsTransparency('jpeg')).toBe(false);
    expect(keepsTransparency('ppm')).toBe(false);
    expect(keepsTransparency('tiff')).toBe(false);
  });
});

describe('flattenOnWhite', () => {
  test('transparent → white, opaque unchanged, half → midway', () => {
    const px = new Uint8ClampedArray([
      10, 20, 30, 0, // fully transparent
      10, 20, 30, 255, // opaque
      0, 0, 0, 128, // half black
    ]);
    flattenOnWhite(px);
    expect([...px.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    expect([...px.slice(4, 8)]).toEqual([10, 20, 30, 255]);
    expect(px[8]).toBe(127);
    expect(px[11]).toBe(255);
  });
});

describe('proofThroughLut', () => {
  const press = builtinPressProfile();

  test('paper white stays white; alpha untouched', () => {
    const px = new Uint8ClampedArray([255, 255, 255, 200]);
    proofThroughLut(press, px);
    for (let c = 0; c < 3; c++) expect(px[c]).toBeGreaterThanOrEqual(253);
    expect(px[3]).toBe(200);
  });

  test('an unprintable RGB blue moves; a neutral grey barely does', () => {
    const blue = new Uint8ClampedArray([0, 0, 255, 255]);
    proofThroughLut(press, blue);
    const moved = Math.abs(blue[0] - 0) + Math.abs(blue[1] - 0) + Math.abs(blue[2] - 255);
    expect(moved).toBeGreaterThan(30);

    const grey = new Uint8ClampedArray([128, 128, 128, 255]);
    proofThroughLut(press, grey);
    for (let c = 0; c < 3; c++) expect(Math.abs(grey[c] - 128)).toBeLessThanOrEqual(8);
  });

  test('separation still reads the same table after the sampler refactor', () => {
    const white = separateThroughLut(press, new Uint8ClampedArray([255, 255, 255, 255]));
    expect([...white]).toEqual([0, 0, 0, 0]);
    const black = separateThroughLut(press, new Uint8ClampedArray([0, 0, 0, 255]));
    expect(black[3]).toBeGreaterThan(200); // K carries the black
  });
});
