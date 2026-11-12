import { describe, expect, test } from 'bun:test';
import { packTile } from '../engine/history/tile-grid';
import { composeHeightTiles } from './height-tiles';

describe('composeHeightTiles (review F14)', () => {
  // A fake decoder: the blob's text is the value every pixel of the tile gets.
  const decode = async (png: Blob, w: number, h: number) => {
    const t = await png.text();
    if (t === 'bad') return null;
    return new Float32Array(w * h).fill(Number(t));
  };

  test('each tile lands at its place; missing tiles stay flat', async () => {
    const W = 300, H = 260; // edge tiles are 44×256, 256×4 and 44×4
    const field = await composeHeightTiles(
      [{ key: packTile(1, 0), png: new Blob(['2']) }, { key: packTile(0, 1), png: new Blob(['3']) }],
      W, H, decode,
    );
    expect(field[0]).toBe(0); // tile (0,0) not stored
    expect(field[10 * W + 256]).toBe(2);
    expect(field[10 * W + 299]).toBe(2);
    expect(field[257 * W + 5]).toBe(3);
    expect(field[257 * W + 260]).toBe(0); // tile (1,1) not stored
  });

  test('a tile that will not decode is reported and stays flat', async () => {
    const failed: number[] = [];
    const field = await composeHeightTiles(
      [{ key: packTile(0, 0), png: new Blob(['bad']) }, { key: packTile(1, 0), png: new Blob(['1']) }],
      512, 256, decode, (k) => failed.push(k),
    );
    expect(failed).toEqual([packTile(0, 0)]);
    expect(field[0]).toBe(0);
    expect(field[300]).toBe(1);
  });
});
