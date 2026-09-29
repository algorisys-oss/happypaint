import { describe, expect, test } from 'bun:test';
import { pngSize, storedTileExtent } from './stored-extent';

/**
 * The crop-on-reopen rescue (2026-09-29): a drawing stored with a smaller size
 * than its tiles must be measured by its tiles.
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** A minimal PNG header (signature + IHDR) of the given size — enough for pngSize. */
function fakePng(w: number, h: number): Blob {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return new Blob([b], { type: 'image/png' });
}
const key = (tx: number, ty: number) => (tx << 16) | ty;

describe('stored tile extent', () => {
  test('reads a PNG size without decoding', async () => {
    expect(await pngSize(fakePng(144, 256))).toEqual({ width: 144, height: 256 });
    expect(await pngSize(new Blob([new Uint8Array(30)]))).toBeNull();
  });

  test('the furthest tiles set the extent, using their real edge size', async () => {
    // A 3240×4860 layer: 12 full columns + a 168 px one, 18 full rows + a 252 px one.
    const tiles = [
      { key: key(0, 0), png: fakePng(256, 256) },
      { key: key(12, 3), png: fakePng(168, 256) },
      { key: key(4, 18), png: fakePng(256, 252) },
    ];
    expect(await storedTileExtent([{ tiles }])).toEqual({ width: 12 * 256 + 168, height: 18 * 256 + 252 });
  });

  test('walks groups and masks', async () => {
    const nodes = [
      { tiles: [{ key: key(1, 1), png: fakePng(256, 256) }] },
      { children: [{ maskTiles: [{ key: key(9, 2), png: fakePng(100, 256) }] }] },
    ];
    expect(await storedTileExtent(nodes)).toEqual({ width: 9 * 256 + 100, height: 2 * 256 + 256 });
  });

  test('no tiles → 0×0 (nothing to rescue)', async () => {
    expect(await storedTileExtent([{}, { children: [] }])).toEqual({ width: 0, height: 0 });
  });
});
