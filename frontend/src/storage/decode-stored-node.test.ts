import { describe, expect, test } from 'bun:test';
import { decodeStoredNode, type NodeDecoders } from './decode-stored-node';
import type { StoredNode } from './document-db';

// Stand-in bitmaps: the decoder only passes them through to the engine, so a
// tagged object is enough to tell which blob produced which field.
const bitmapOf = (tag: string) => ({ tag }) as unknown as ImageBitmap;

function fakeDecoders(): NodeDecoders & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    tilesToBitmap: async (tiles) => {
      calls.push(`tiles:${tiles.length}`);
      return bitmapOf(`tiles:${tiles.map((t) => t.key).join(',')}`);
    },
    blobToBitmap: async (blob) => {
      calls.push('blob');
      return bitmapOf(`blob:${await blob.text()}`);
    },
    decodeHeightField: async () => new Uint16Array(4),
  };
}

const base = (extra: Partial<StoredNode>): StoredNode =>
  ({ id: 'L1', name: 'Layer', visible: true, opacity: 1, blendMode: 'normal', ...extra }) as StoredNode;

const tile = (key: number, hash = `h${key}`) => ({ key, hash, png: new Blob([`t${key}`]) });

describe('decodeStoredNode: masks on recipe layers', () => {
  for (const kind of ['gaussian-blur', 'solid-fill', 'gradient-fill', 'pattern-fill'] as const) {
    test(`a masked ${kind} layer keeps its tiled mask and mask save-cache`, async () => {
      const d = fakeDecoders();
      const out = await decodeStoredNode(
        base({ adjustmentKind: kind, maskTiles: [tile(3), tile(7)], maskEnabled: false }),
        512,
        512,
        d,
      );
      expect(out?.adjustmentKind).toBe(kind);
      expect((out?.maskBitmap as unknown as { tag: string }).tag).toBe('tiles:3,7');
      expect(out?.maskTilePrime?.map((t) => t.key)).toEqual([3, 7]);
      expect(out?.maskEnabled).toBe(false); // a switched-off mask must come back off
      expect(out?.bitmap).toBeUndefined(); // recipe layers carry no pixels
    });
  }

  test('a legacy full-canvas mask PNG on an adjustment layer is decoded', async () => {
    const d = fakeDecoders();
    const out = await decodeStoredNode(base({ adjustmentKind: 'gaussian-blur', maskPng: new Blob(['m']) }), 64, 64, d);
    expect((out?.maskBitmap as unknown as { tag: string }).tag).toBe('blob:m');
  });

  test('an unmasked adjustment layer decodes nothing', async () => {
    const d = fakeDecoders();
    const out = await decodeStoredNode(base({ adjustmentKind: 'gaussian-blur' }), 64, 64, d);
    expect(out?.maskBitmap).toBeUndefined();
    expect(d.calls).toEqual([]);
  });

  test('a masked adjustment layer inside a group keeps its mask', async () => {
    const d = fakeDecoders();
    const child = base({ id: 'A', adjustmentKind: 'gaussian-blur', maskTiles: [tile(1)] });
    const out = await decodeStoredNode(base({ id: 'G', children: [child] }), 64, 64, d);
    expect((out?.children?.[0].maskBitmap as unknown as { tag: string }).tag).toBe('tiles:1');
  });
});

describe('decodeStoredNode: paint layers (unchanged behaviour)', () => {
  test('a tiled paint layer decodes pixels and mask, priming both caches', async () => {
    const d = fakeDecoders();
    const out = await decodeStoredNode(base({ tiles: [tile(0)], maskTiles: [tile(2)] }), 64, 64, d);
    expect((out?.bitmap as unknown as { tag: string }).tag).toBe('tiles:0');
    expect((out?.maskBitmap as unknown as { tag: string }).tag).toBe('tiles:2');
    expect(out?.tilePrime?.map((t) => t.key)).toEqual([0]);
    expect(out?.maskTilePrime?.map((t) => t.key)).toEqual([2]);
  });

  test('a paint layer with no pixel payload at all is skipped', async () => {
    expect(await decodeStoredNode(base({}), 64, 64, fakeDecoders())).toBeNull();
  });
});
