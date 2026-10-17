import { describe, expect, test } from 'bun:test';
import type { Layer as AgLayer } from 'ag-psd';
import { srgbToLab } from '../../engine/color/press-profile';
import { adjustmentFromPsd, colorFromPsd } from '../psd-map';
import { fromBinaryColor } from './adjust-blocks';
import { readBlockInto } from './blocks';

const s2l = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** sRGB 0..1 → D50 XYZ (Bradford), as Photoshop's colour engine holds it. */
function xyzD50(r: number, g: number, b: number): [number, number, number] {
  const [R, G, B] = [r, g, b].map(s2l);
  return [
    0.4360747 * R + 0.3850649 * G + 0.1430804 * B,
    0.2225045 * R + 0.7168786 * G + 0.0606169 * B,
    0.0139322 * R + 0.0971045 * G + 0.7141733 * B,
  ];
}

function bytes(...parts: [kind: 'u16' | 'i16' | 'u32' | 'u8', v: number][]): Uint8Array {
  const size = { u8: 1, u16: 2, i16: 2, u32: 4 };
  const out = new Uint8Array(parts.reduce((n, [k]) => n + size[k], 0));
  const dv = new DataView(out.buffer);
  let o = 0;
  for (const [k, v] of parts) {
    if (k === 'u8') dv.setUint8(o, v);
    else if (k === 'u16') dv.setUint16(o, v);
    else if (k === 'i16') dv.setInt16(o, v);
    else dv.setUint32(o, v);
    o += size[k];
  }
  return out;
}

const tail = (density: number, lum: boolean) =>
  [['u32', density], ['u8', lum ? 1 : 0], ['u8', 0], ['u8', 0], ['u8', 0]] as [kind: 'u32' | 'u8', v: number][];

const v3 = (xyz: number[], density = 25, lum = true) =>
  bytes(['u16', 3], ...xyz.map((v) => ['u32', Math.round(v * 32768)] as ['u32', number]), ...tail(density, lum));

function photoFilter(data: Uint8Array) {
  const target: AgLayer = {};
  readBlockInto({ sig: '8BIM', key: 'phfl', data, long: false, pad: 0 }, target, { width: 10, height: 10 });
  return target.adjustment ? adjustmentFromPsd(target.adjustment) : null;
}

const near = (got: readonly number[] | undefined, want: number[], tol = 1.5 / 255) => {
  expect(got).toBeDefined();
  got!.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(tol));
};

describe('phfl: Photo Filter blocks', () => {
  test('version 3 is D50 XYZ, 1.0 = 32768: the D50 white point reads as white', () => {
    const back = photoFilter(v3([0.9642, 1, 0.8249]))!;
    expect(back.kind).toBe('photo-filter');
    near(back.params.filterColor, [1, 1, 1]);
  });

  test('version 3: Warming Filter (85) comes back as #EC8A00, not white', () => {
    const want = [236 / 255, 138 / 255, 0];
    const back = photoFilter(v3(xyzD50(want[0], want[1], want[2]), 25, true))!;
    near(back.params.filterColor, want);
    expect(back.params.filterDensity).toBeCloseTo(0.25, 5);
    expect(back.params.preserveLum).toBe(true);
  });

  test('version 3: a block written by Photoshop CS2 reads as a warm yellow', () => {
    // 24191, 25002, 3827 · density 63 · Preserve Luminosity on.
    const data = Uint8Array.from([0, 3, 0, 0, 0x5e, 0x7f, 0, 0, 0x61, 0xaa, 0, 0, 0x0e, 0xf3, 0, 0, 0, 0x3f, 1, 0]);
    const back = photoFilter(data)!;
    const [r, g, b] = back.params.filterColor!;
    expect(r).toBeCloseTo(1, 2);
    expect(g).toBeGreaterThan(0.8);
    expect(b).toBeLessThan(0.35);
    expect(back.params.filterDensity).toBeCloseTo(0.63, 5);
    expect(back.params.preserveLum).toBe(true);
  });

  test('version 3 with out-of-range XYZ is left unmapped rather than guessed', () => {
    expect(photoFilter(bytes(['u16', 3], ['u32', 24191 * 100], ['u32', 25002], ['u32', 3827], ...tail(25, true)))).toBeNull();
  });

  test('version 2, RGB colour space', () => {
    const data = bytes(['u16', 2], ['u16', 0], ['u16', 0xecec], ['u16', 0x8a8a], ['u16', 0], ['u16', 0], ...tail(40, false));
    const back = photoFilter(data)!;
    near(back.params.filterColor, [236 / 255, 138 / 255, 0]);
    expect(back.params.filterDensity).toBeCloseTo(0.4, 5);
    expect(back.params.preserveLum).toBe(false);
  });

  test('version 2, Lab colour space: binary scale (L × 100, a/b × 100), not near-black', () => {
    const want = [236 / 255, 138 / 255, 0];
    const [L, a, b] = srgbToLab(want[0], want[1], want[2]);
    const data = bytes(['u16', 2], ['u16', 7], ['i16', Math.round(L * 100)], ['i16', Math.round(a * 100)], ['i16', Math.round(b * 100)], ['u16', 0], ...tail(25, true));
    near(photoFilter(data)!.params.filterColor, want, 3 / 255);
  });
});

describe('fromBinaryColor: ag-psd binary colours → descriptor scale', () => {
  test('Lab: L 0..1 → 0..100, a/b ±1 → ±128 / ±127', () => {
    expect(fromBinaryColor({ l: 0.5, a: -0.5, b: 0.5 } as never)).toEqual({ l: 50, a: -64, b: 63.5 } as never);
  });

  test('grey: 0..255 → percent', () => {
    expect(fromBinaryColor({ k: 255 } as never)).toEqual({ k: 100 } as never);
    expect(colorFromPsd(fromBinaryColor({ k: 0 } as never))).toEqual([1, 1, 1]);
  });

  test('RGB and HSB are already on the descriptor scale', () => {
    const rgb = { r: 10, g: 20, b: 30 };
    expect(fromBinaryColor(rgb)).toEqual(rgb);
  });
});
