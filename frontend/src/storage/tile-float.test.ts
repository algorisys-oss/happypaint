import { describe, expect, test } from 'bun:test';
import { decodeFloatTile, encodeFloatTile, floatTileSize, fromHalf, toHalf, floatFormatFor, floatToPremul8 } from './tile-float';

const asHalves = (vals: number[]) => vals.map((v) => fromHalf(toHalf(v)));

describe('half floats', () => {
  test('every half value survives half → single → half', () => {
    for (let h = 0; h < 0x10000; h++) {
      const v = fromHalf(h);
      if (Number.isNaN(v)) expect(Number.isNaN(fromHalf(toHalf(v)))).toBe(true);
      else expect(toHalf(v)).toBe(h);
    }
  });

  test('rounds to the nearest half, ties to even', () => {
    expect(fromHalf(toHalf(1 + 1 / 2048))).toBe(1); // exact tie → even (1.0)
    expect(fromHalf(toHalf(1 + 3 / 2048))).toBe(1 + 2 / 1024); // tie → even mantissa
    expect(fromHalf(toHalf(65520))).toBe(Infinity);
    expect(fromHalf(toHalf(1e-8))).toBe(0);
  });
});

const sample = (n: number, f: (i: number) => number) => {
  const px = new Float32Array(n * 4);
  for (let i = 0; i < px.length; i++) px[i] = f(i);
  return px;
};

describe('float tile encoding (review F07)', () => {
  test('f32: every sample comes back bit-exact, beyond white included', async () => {
    const px = sample(256 * 256, (i) => Math.sin(i * 0.37) * 3 + (i % 7) * 1e-6);
    px[0] = 0.5;
    px[1] = 0.5001000165939331;
    px[2] = 4;
    px[3] = -0.25;
    const blob = await encodeFloatTile(px, 256, 256, 'f32');
    const out = await decodeFloatTile(blob);
    expect(out).toMatchObject({ width: 256, height: 256, format: 'f32' });
    expect(Buffer.from(out.pixels.buffer).equals(Buffer.from(px.buffer))).toBe(true);
    expect(out.pixels[0]).not.toBe(out.pixels[1]); // 8-bit storage made these the same byte
  });

  test('f16: values a half-float texture holds come back exactly', async () => {
    const px = new Float32Array(asHalves(Array.from({ length: 40 * 30 * 4 }, (_, i) => (i % 97) / 37 - 0.3)));
    const out = await decodeFloatTile(await encodeFloatTile(px, 40, 30, 'f16'));
    expect(out).toMatchObject({ width: 40, height: 30, format: 'f16' });
    expect(Array.from(out.pixels)).toEqual(Array.from(px));
  });

  test('the header tells the size without a decode', async () => {
    const blob = await encodeFloatTile(new Float32Array(17 * 5 * 4), 17, 5, 'f16');
    expect(await floatTileSize(blob)).toEqual({ width: 17, height: 5, format: 'f16' });
    expect(await floatTileSize(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]))).toBeNull();
  });

  test('smooth paint compresses (a blank tile is tiny)', async () => {
    const blob = await encodeFloatTile(new Float32Array(256 * 256 * 4), 256, 256, 'f32');
    expect(blob.size).toBeLessThan(4096);
  });

  test('a wrong sample count is refused', async () => {
    await expect(encodeFloatTile(new Float32Array(10), 2, 2, 'f32')).rejects.toThrow();
  });

  test('a truncated or bogus tile is refused, not misread', async () => {
    const blob = await encodeFloatTile(sample(64 * 64, (i) => i / 9999), 64, 64, 'f32');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await expect(decodeFloatTile(new Blob([bytes.subarray(0, bytes.length - 40)]))).rejects.toThrow();
    const lying = bytes.slice();
    new DataView(lying.buffer).setUint32(8, 63, true); // header says 63 wide
    await expect(decodeFloatTile(new Blob([lying]))).rejects.toThrow();
    await expect(decodeFloatTile(new Blob([new Uint8Array(8)]))).rejects.toThrow('not a float tile');
  });

  test('depth → stored format', () => {
    expect(floatFormatFor('16-bit-float')).toBe('f16');
    expect(floatFormatFor('32-bit-float')).toBe('f32');
    expect(floatFormatFor('8-bit')).toBeNull();
  });

  test('a float tile opened on an 8-bit device becomes premultiplied sRGB bytes', () => {
    const px = new Float32Array([1, 0.5, 0, 1, 2, 2, 2, 0.5, 0, 0, 0, 0]);
    const out = floatToPremul8(px, (v) => v); // identity transfer: easy to check
    expect(Array.from(out)).toEqual([255, 128, 0, 255, 128, 128, 128, 128, 0, 0, 0, 0]);
  });
});
