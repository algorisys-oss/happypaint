// Partial frames materialize only the tiles they read (tile-materializer.ts,
// Compositor.render): the tile keys of a region and a scissor box's region.
import { describe, expect, test } from 'bun:test';
import { packTile } from './history/tile-grid';
import { tileKeysIn } from './tile-materializer';
import { docRegionOf } from './compositor';

const W = 3840, H = 2160; // 15 × 9 tiles of 256

describe('tileKeysIn', () => {
  test('null is every tile, edge tiles included', () => {
    const keys = tileKeysIn(null, W, H);
    expect(keys.length).toBe(15 * 9);
    expect(keys).toContain(packTile(14, 8));
  });

  test('a region inside one tile is that tile', () => {
    expect(tileKeysIn({ x: 300, y: 600, width: 10, height: 10 }, W, H)).toEqual([packTile(1, 2)]);
  });

  test('a region on a tile boundary does not take the next tile', () => {
    expect(tileKeysIn({ x: 0, y: 0, width: 256, height: 256 }, W, H)).toEqual([packTile(0, 0)]);
    expect(tileKeysIn({ x: 0, y: 0, width: 257, height: 256 }, W, H)).toEqual([packTile(0, 0), packTile(1, 0)]);
  });

  test('clamped to the layer; empty regions take nothing', () => {
    expect(tileKeysIn({ x: -500, y: -500, width: 600, height: 600 }, W, H)).toEqual([packTile(0, 0)]);
    expect(tileKeysIn({ x: 3800, y: 2100, width: 900, height: 900 }, W, H)).toEqual([packTile(14, 8)]);
    expect(tileKeysIn({ x: 10, y: 10, width: 0, height: 5 }, W, H)).toEqual([]);
  });
});

describe('docRegionOf', () => {
  const doc = { width: W, height: H };
  test('at stage scale 1: the box grown by 3 px, clamped to the document', () => {
    expect(docRegionOf({ x: 100, y: 200, width: 50, height: 60 }, 1, doc)).toEqual({ x: 97, y: 197, width: 56, height: 66 });
    expect(docRegionOf({ x: 0, y: 0, width: 10, height: 10 }, 1, doc)).toEqual({ x: 0, y: 0, width: 13, height: 13 });
  });

  test('a level-of-detail stage (¼) maps back to document pixels with a wider margin', () => {
    // stage box 10..20 → doc 40..80, margin 2 + 4
    expect(docRegionOf({ x: 10, y: 10, width: 10, height: 10 }, 0.25, doc)).toEqual({ x: 34, y: 34, width: 52, height: 52 });
  });

  test('a supersampled stage (3×) covers the stage box in document pixels', () => {
    const r = docRegionOf({ x: 30, y: 30, width: 31, height: 31 }, 3, doc);
    expect(r.x).toBeLessThanOrEqual(10);
    expect(r.x + r.width).toBeGreaterThanOrEqual(Math.ceil(61 / 3));
  });
});
