import { describe, expect, test } from 'bun:test';
import { srgbIccProfile, srgbToLinear } from './srgb-icc';

const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
const sig = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

describe('sRGB ICC profile', () => {
  const p = srgbIccProfile();
  test('the header: size, version 2.1, an RGB display profile with XYZ PCS', () => {
    expect(u32(p, 0)).toBe(p.length);
    expect(u32(p, 8)).toBe(0x02100000);
    expect(sig(p, 12)).toBe('mntr');
    expect(sig(p, 16)).toBe('RGB ');
    expect(sig(p, 20)).toBe('XYZ ');
    expect(sig(p, 36)).toBe('acsp');
  });
  test('every tag a matrix/TRC profile needs, inside the file and 4-byte aligned', () => {
    const n = u32(p, 128);
    const tags = new Map<string, [number, number]>();
    for (let i = 0; i < n; i++) tags.set(sig(p, 132 + i * 12), [u32(p, 136 + i * 12), u32(p, 140 + i * 12)]);
    for (const t of ['desc', 'cprt', 'wtpt', 'rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC']) {
      const [off, size] = tags.get(t)!;
      expect(off % 4).toBe(0);
      expect(off + size).toBeLessThanOrEqual(p.length);
    }
    expect(sig(p, tags.get('rTRC')![0])).toBe('curv');
    expect(sig(p, tags.get('rXYZ')![0])).toBe('XYZ ');
  });
  test('the sRGB curve: linear toe, 2.4 power above', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(1)).toBeCloseTo(1, 10);
    expect(srgbToLinear(0.04)).toBeCloseTo(0.04 / 12.92, 10);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
  });
});
