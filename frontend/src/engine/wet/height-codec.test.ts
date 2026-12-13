import { describe, expect, it } from 'bun:test';
import { fromHalf, toHalf } from '../../storage/tile-float';
import { HEIGHT_STORE_MAX, packHeight, unpackHeight } from './height-codec';

/** What the GPU holds after a stored value is uploaded: the RGBA16F field. */
const onGpu = (v: number) => fromHalf(toHalf(v));

describe('height codec', () => {
  it('maps the stored range onto 16 bits and clamps outside it', () => {
    expect(packHeight(0)).toBe(0);
    expect(packHeight(HEIGHT_STORE_MAX)).toBe(65535);
    expect(packHeight(-1)).toBe(0);
    expect(packHeight(HEIGHT_STORE_MAX * 2)).toBe(65535);
    expect(unpackHeight(65535)).toBe(HEIGHT_STORE_MAX);
  });

  it('keeps the faintest relief through open and save (v0.241.34)', () => {
    // 1 → 16/65535 → half 2^-12 (a hair lower) → truncation gave 0.
    expect(packHeight(onGpu(unpackHeight(1)))).toBe(1);
  });

  it('a saved relief value survives reopen-and-save exactly, for every GPU height', () => {
    // Saves read heights off the half-float texture. Every half in the stored
    // range must pack to a value that, uploaded again, packs the same way.
    let bad = 0, first = -1;
    for (let bits = 0; bits <= toHalf(HEIGHT_STORE_MAX); bits++) {
      const n = packHeight(fromHalf(bits));
      if (packHeight(onGpu(unpackHeight(n))) !== n) {
        bad++;
        if (first < 0) first = bits;
      }
    }
    expect({ bad, first }).toEqual({ bad: 0, first: -1 });
  });
});
