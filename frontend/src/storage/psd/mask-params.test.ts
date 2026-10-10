import { describe, expect, test } from 'bun:test';
import { writePsd } from 'ag-psd';
import { readPsdFile } from './read';
import { layersOf } from './model';
import {
  blendRangeWeight, readBlendIf, readMaskParams, sameBlendIf, writeBlendIf, writeMaskParams, FULL_RANGE, type BlendIf,
} from './mask-params';

/** PSD parity phase 3e: mask density / feather and Blend If, at the byte level. */

const solid = (w: number, h: number, rgba: number[]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};

/** A spec-ordered mask record: rect, default, flags, [params], padding/real. */
const record = (flags: number, params: number[] = [], tail: number[] = [0, 0]) =>
  new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 8, 255, flags, ...params, ...tail]);

describe('mask parameters', () => {
  test('density and feather read in spec order, before the real-mask data', () => {
    const feather = new Uint8Array(8);
    new DataView(feather.buffer).setFloat64(0, 12.5);
    const real = [0x00, 255, ...new Array(16).fill(0)]; // real flags, real bg, rect
    const m = record(0x10, [0b11, 128, ...feather], real);
    expect(readMaskParams(m)).toEqual({ density: 128 / 255, feather: 12.5 });
  });

  test('no flag bit 4: no parameters', () => {
    expect(readMaskParams(record(0x02))).toEqual({});
  });

  test('write replaces only the parameters; rect, flags and the rest stay', () => {
    const real = [0x00, 255, ...new Array(16).fill(7)];
    const m = record(0x02, [], real);
    const w = writeMaskParams(m, { density: 0.5, feather: 3 });
    expect(w[17]).toBe(0x12);
    expect(readMaskParams(w)).toEqual({ density: 128 / 255, feather: 3 });
    expect([...w.slice(w.length - real.length)]).toEqual(real);
    // Back to defaults: identical to where it started.
    expect(writeMaskParams(w, {})).toEqual(m);
  });

  test("ag-psd's files: its parameters come back (it writes them in spec order)", () => {
    const buf = writePsd({
      width: 8, height: 8,
      children: [{
        name: 'L', left: 0, top: 0, right: 8, bottom: 8, imageData: solid(8, 8, [255, 0, 0, 255]),
        mask: { left: 0, top: 0, right: 8, bottom: 8, defaultColor: 255, imageData: solid(8, 8, [0, 0, 0, 255]), userMaskDensity: 0.4, userMaskFeather: 6 },
      }],
    } as never, { generateThumbnail: false });
    const rec = layersOf(readPsdFile(new Uint8Array(buf)))[0];
    const p = readMaskParams(rec.mask);
    expect(p.density).toBeCloseTo(0.4, 2);
    expect(p.feather).toBe(6);
  });
});

describe('Blend If', () => {
  test('all full ranges read as none; a moved slider reads back', () => {
    expect(readBlendIf(writeBlendIf(null, 3))).toBeNull();
    const b: BlendIf = [{ src: [0, 0, 200, 240], dst: FULL_RANGE }, { src: FULL_RANGE, dst: [30, 30, 255, 255] }];
    const bytes = writeBlendIf(b, 3);
    expect(bytes.byteLength).toBe(32);
    const back = readBlendIf(bytes)!;
    expect(back[0].src).toEqual([0, 0, 200, 240]);
    expect(back[1].dst).toEqual([30, 30, 255, 255]);
    expect(sameBlendIf(back, b)).toBe(true);
    expect(sameBlendIf(null, writeBlendIf(null, 3) && readBlendIf(writeBlendIf(null, 3)))).toBe(true);
  });

  test("the slider weight: hard cuts unsplit, ramps when split (Photoshop's Alt-drag)", () => {
    expect([0, 199, 200, 201].map((v) => blendRangeWeight([0, 0, 200, 200], v))).toEqual([1, 1, 1, 0]);
    expect(blendRangeWeight([0, 0, 200, 240], 220)).toBe(0.5);
    expect(blendRangeWeight([40, 80, 255, 255], 60)).toBe(0.5);
    expect(blendRangeWeight([40, 80, 255, 255], 39)).toBe(0);
  });

  test('ag-psd blending ranges land in our bytes', () => {
    const buf = writePsd({
      width: 8, height: 8,
      children: [{
        name: 'L', left: 0, top: 0, right: 8, bottom: 8, imageData: solid(8, 8, [255, 0, 0, 255]),
        blendingRanges: {
          compositeGrayBlendSource: [0, 0, 128, 192],
          compositeGraphBlendDestinationRange: [0, 0, 255, 255],
          ranges: [0, 1, 2].map(() => ({ sourceRange: [0, 0, 255, 255], destRange: [0, 0, 255, 255] })),
        },
      }],
    } as never, { generateThumbnail: false });
    const rec = layersOf(readPsdFile(new Uint8Array(buf)))[0];
    expect(readBlendIf(rec.blendRanges)![0].src).toEqual([0, 0, 128, 192]);
  });
});
