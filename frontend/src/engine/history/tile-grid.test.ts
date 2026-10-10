import { describe, expect, test } from 'bun:test';
import { wordHash } from './tile-grid';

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
