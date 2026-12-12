import { describe, expect, test } from 'bun:test';
import { tileHash, tileHashSliced, wordHash } from './tile-grid';

describe('wordHash (PSD layer fingerprints)', () => {
  test('same bytes, same hash; one changed byte, a different one', () => {
    const a = new Uint8Array(4096).map((_, i) => (i * 37) & 0xff);
    const b = a.slice();
    expect(wordHash(a)).toBe(wordHash(b));
    for (const at of [0, 1, 2, 3, 2047, 4095]) {
      const c = a.slice();
      c[at] ^= 1;
      expect(wordHash(c)).not.toBe(wordHash(a));
    }
  });

  test('swapping two words changes it (order matters)', () => {
    const a = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const b = new Uint8Array([5, 6, 7, 8, 1, 2, 3, 4]);
    expect(wordHash(a)).not.toBe(wordHash(b));
  });
});

describe('tileHash in slices', () => {
  const bytes = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >> 9)) & 255;
  const floats = new Float32Array(100 * 37 * 4);
  for (let i = 0; i < floats.length; i++) floats[i] = Math.sin(i) * 0.5 + 0.5;

  test('tileHash returns what it always has (stored in files and storage)', () => {
    // Values from the v0.241.30 implementation.
    expect(tileHash(bytes)).toBe('68517dc5-beb2bce4');
    expect(tileHash(floats)).toBe('b4e0deb4-a711ee5d');
    expect(tileHash(new Uint8Array(0))).toBe('811c9dc5-cbf29ce4');
  });

  test('the sliced hash equals tileHash, pausing between slices', async () => {
    for (const [px, slice] of [[bytes, 65536], [bytes, 1000], [floats, 4096], [floats, 7], [floats, 1 << 20]] as const) {
      let pauses = 0;
      const h = await tileHashSliced(px, async () => { pauses++; }, slice);
      expect(h).toBe(tileHash(px));
      expect(pauses).toBe(Math.ceil(px.byteLength / slice) - 1);
    }
    expect(await tileHashSliced(new Uint8Array(0), async () => {})).toBe(tileHash(new Uint8Array(0)));
  });
});
