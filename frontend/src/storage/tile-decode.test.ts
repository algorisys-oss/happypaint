import { describe, expect, test } from 'bun:test';
import { decodeTilesSettled } from './tile-decode';

const tile = (key: number) => ({ key, png: new Blob([`t${key}`]) });

describe('decodeTilesSettled: one bad tile costs one tile, not the layer', () => {
  test('every tile decodes', async () => {
    const out = await decodeTilesSettled([tile(1), tile(2)], async (b) => (await b.text()) as unknown as ImageBitmap);
    expect(out.decoded.map((d) => [d.key, d.bitmap as unknown as string])).toEqual([[1, 't1'], [2, 't2']]);
    expect(out.failed).toEqual([]);
  });

  test('a tile that throws is reported and the rest still land', async () => {
    const out = await decodeTilesSettled([tile(1), tile(2), tile(3)], async (b) => {
      const t = await b.text();
      if (t === 't2') throw new Error('createImageBitmap failed');
      return t as unknown as ImageBitmap;
    });
    expect(out.decoded.map((d) => d.key)).toEqual([1, 3]);
    expect(out.failed).toEqual([2]);
  });
});
