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
    decodeFloatTile: async (blob) => {
      calls.push('float');
      const text = await blob.text();
      if (text === 'bad') throw new Error('corrupt');
      const [w, h] = text.split('x').map(Number);
      return { width: w, height: h, format: 'f32' as const, pixels: new Float32Array(w * h * 4).fill(0.25) };
    },
  } as NodeDecoders & { calls: string[] };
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

describe('decodeStoredNode: a decode failure damages the layer, never drops it (F03)', () => {
  const damageLog = () => {
    const log: string[] = [];
    return { log, onDamage: (d: { id: string; part: string }) => log.push(`${d.id}:${d.part}`) };
  };

  test('tiles that fail to compose keep the layer, blank, and report it', async () => {
    const d = fakeDecoders();
    d.tilesToBitmap = async () => {
      throw new Error('2D context unavailable');
    };
    const { log, onDamage } = damageLog();
    const out = await decodeStoredNode(base({ name: 'Ink', tiles: [tile(0)] }), 64, 64, d, onDamage);
    expect(out?.name).toBe('Ink');
    expect(out?.bitmap).toBeUndefined();
    expect(log).toEqual(['L1:pixels']);
  });

  test('some tiles failing is reported once, and the layer keeps the rest', async () => {
    const d = fakeDecoders();
    d.tilesToBitmap = async (tiles, _w, _h, onTileFailed) => {
      onTileFailed?.(tiles[0].key);
      onTileFailed?.(tiles[1].key);
      return bitmapOf('partial');
    };
    const { log, onDamage } = damageLog();
    const out = await decodeStoredNode(base({ tiles: [tile(0), tile(1), tile(2)] }), 64, 64, d, onDamage);
    expect((out?.bitmap as unknown as { tag: string }).tag).toBe('partial');
    expect(log).toEqual(['L1:pixels']);
  });

  test('a legacy whole-layer PNG that fails keeps an empty layer', async () => {
    const d = fakeDecoders();
    d.blobToBitmap = async () => {
      throw new Error('bad png');
    };
    const { log, onDamage } = damageLog();
    const out = await decodeStoredNode(base({ png: new Blob(['x']) }), 64, 64, d, onDamage);
    expect(out?.id).toBe('L1');
    expect(out?.bitmap).toBeUndefined();
    expect(log).toEqual(['L1:pixels']);
  });

  test('a relief decode that throws drops only the relief', async () => {
    const d = fakeDecoders();
    d.decodeHeightField = async () => {
      throw new Error('bad height png');
    };
    const { log, onDamage } = damageLog();
    const out = await decodeStoredNode(base({ tiles: [tile(0)], heightPng: new Blob(['h']) }), 64, 64, d, onDamage);
    expect((out?.bitmap as unknown as { tag: string }).tag).toBe('tiles:0');
    expect(out?.heightField).toBeUndefined();
    expect(log).toEqual(['L1:relief']);
  });

  test('a mask that fails is reported, and the pixels still load', async () => {
    const d = fakeDecoders();
    const inner = d.tilesToBitmap;
    d.tilesToBitmap = async (tiles, w, h, cb) => {
      if (tiles[0].key === 9) throw new Error('mask decode');
      return inner(tiles, w, h, cb);
    };
    const { log, onDamage } = damageLog();
    const out = await decodeStoredNode(base({ tiles: [tile(0)], maskTiles: [tile(9)] }), 64, 64, d, onDamage);
    expect((out?.bitmap as unknown as { tag: string }).tag).toBe('tiles:0');
    expect(out?.maskBitmap).toBeUndefined();
    expect(log).toEqual(['L1:mask']);
  });

  test('damage inside a group is reported with the child id', async () => {
    const d = fakeDecoders();
    d.tilesToBitmap = async () => {
      throw new Error('x');
    };
    const { log, onDamage } = damageLog();
    const out = await decodeStoredNode(base({ id: 'G', children: [base({ id: 'A', tiles: [tile(0)] })] }), 64, 64, d, onDamage);
    expect(out?.children?.map((c) => c.id)).toEqual(['A']);
    expect(log).toEqual(['A:pixels']);
  });
});

describe('decodeStoredNode: float tiles (review F07)', () => {
  const ftile = (key: number, body: string) => ({ key, hash: `f${key}`, png: new Blob([body]), fmt: 'f32' as const });

  test('8-bit tiles go to the bitmap, float tiles come back as exact samples', async () => {
    const d = fakeDecoders();
    const out = await decodeStoredNode(base({ tiles: [tile(1), ftile(2, '256x256'), tile(3)] }), 1024, 1024, d);
    expect((out?.bitmap as unknown as { tag: string }).tag).toBe('tiles:1,3');
    expect(out?.floatTiles?.map((t) => t.key)).toEqual([2]);
    expect(out?.floatTiles?.[0].pixels[0]).toBe(0.25);
    // Every tile primes the save cache, keeping its format.
    expect(out?.tilePrime?.map((t) => [t.key, t.fmt])).toEqual([[1, undefined], [2, 'f32'], [3, undefined]]);
  });

  test('an all-float layer composes no bitmap', async () => {
    const d = fakeDecoders();
    const out = await decodeStoredNode(base({ tiles: [ftile(0, '4x4')] }), 4, 4, d);
    expect(out?.bitmap).toBeUndefined();
    expect(out?.floatTiles).toHaveLength(1);
  });

  test('a float tile that will not decode costs that tile, and is reported', async () => {
    const d = fakeDecoders();
    const damage: string[] = [];
    const out = await decodeStoredNode(base({ tiles: [ftile(0, 'bad'), ftile(1, '4x4')] }), 8, 4, d, (x) => damage.push(x.part));
    expect(out?.floatTiles?.map((t) => t.key)).toEqual([1]);
    expect(damage).toEqual(['pixels']);
  });

  test('float off-canvas pixels come back as samples; a size mismatch is damage', async () => {
    const d = fakeDecoders();
    const rect = { x: -4, y: 0, width: 4, height: 2 };
    const ok = await decodeStoredNode(base({ tiles: [], overflow: { rect, png: new Blob(['4x2']), fmt: 'f16' } }), 8, 8, d);
    expect(ok?.overflow?.pixels?.length).toBe(32);
    expect(ok?.overflow?.fmt).toBe('f16');
    const damage: string[] = [];
    const bad = await decodeStoredNode(base({ tiles: [], overflow: { rect, png: new Blob(['3x2']), fmt: 'f16' } }), 8, 8, d, (x) => damage.push(x.part));
    expect(bad?.overflow).toBeUndefined();
    expect(damage).toEqual(['off-canvas']);
  });
});

describe('decodeStoredNode: per-tile opening (v0.215.11)', () => {
  const tiled = () => {
    const d = fakeDecoders();
    d.tilesToTileBitmaps = async (tiles, _w, _h, onTileFailed) => {
      d.calls.push(`pertile:${tiles.length}`);
      return tiles.filter((t) => {
        if (String(t.key) === '1') { onTileFailed?.(t.key); return false; }
        return true;
      }).map((t) => ({ key: t.key, bitmap: bitmapOf(`tile:${t.key}`) }));
    };
    return d;
  };

  test('colour and mask arrive as per-tile bitmaps, never a full-canvas one', async () => {
    const d = tiled();
    const out = await decodeStoredNode(base({ tiles: [tile(0), tile(2)], maskTiles: [tile(0), tile(2)] }), 512, 512, d);
    expect(out?.bitmap).toBeUndefined();
    expect(out?.maskBitmap).toBeUndefined();
    expect(out?.bitmapTiles?.map((t) => t.key)).toEqual([0, 2]);
    expect(out?.maskBitmapTiles?.map((t) => t.key)).toEqual([0, 2]);
    expect(d.calls.some((c) => c.startsWith('tiles:'))).toBe(false);
  });

  test('a tile that fails is reported once and the layer keeps the rest', async () => {
    const d = tiled();
    const log: string[] = [];
    const out = await decodeStoredNode(base({ tiles: [tile(0), tile(1), tile(2)] }), 1024, 512, d, (x) => log.push(`${x.id}:${x.part}`));
    expect(out?.bitmapTiles?.map((t) => t.key)).toEqual([0, 2]);
    expect(log).toEqual(['L1:pixels']);
  });

  test('switched off, the composed path is used', async () => {
    const { tileUpload } = await import('./tile-pixels');
    const d = tiled();
    tileUpload.enabled = false;
    try {
      const out = await decodeStoredNode(base({ tiles: [tile(0)] }), 64, 64, d);
      expect(out?.bitmap).toBeDefined();
      expect(out?.bitmapTiles).toBeUndefined();
    } finally {
      tileUpload.enabled = true;
    }
  });
});

/** R7: off-canvas tiles decode one by one; a bad one costs only its area. */
describe('decodeStoredNode: off-canvas tiles (R7)', () => {
  const rect = { x: -512, y: 0, width: 400, height: 300 };
  const ot = (x: number, y: number, body: string) => ({ x, y, png: new Blob([body]) });
  const sized = (): NodeDecoders => {
    const d = fakeDecoders();
    // 256² bitmaps unless the tile says otherwise.
    d.blobToBitmap = async (blob) => {
      const text = await blob.text();
      if (text === 'bad') throw new Error('corrupt');
      const side = text === 'small' ? 64 : 256;
      return { tag: text, width: side, height: side } as unknown as ImageBitmap;
    };
    return d;
  };

  test('every tile comes back with its index, and the stored tiles prime the save cache', async () => {
    const stored = [ot(-2, 0, 'a'), ot(-1, 1, 'b')];
    const out = await decodeStoredNode(base({ tiles: [], overflow: { rect, tiles: stored } }), 8, 8, sized());
    expect(out?.overflow?.tiles?.map((t) => [t.x, t.y, (t.bitmap as unknown as { tag: string }).tag]).sort()).toEqual([[-1, 1, 'b'], [-2, 0, 'a']]);
    expect(out?.overflow?.stored).toBe(stored);
    expect(out?.overflow?.bitmap).toBeUndefined();
  });

  test('a tile that will not decode, or is the wrong size, is reported; the others come back, without priming', async () => {
    const damage: string[] = [];
    const out = await decodeStoredNode(base({ tiles: [], overflow: { rect, tiles: [ot(-2, 0, 'bad'), ot(-2, 1, 'small'), ot(-1, 0, 'ok')] } }), 8, 8, sized(), (x) => damage.push(x.part));
    expect(out?.overflow?.tiles?.map((t) => [t.x, t.y])).toEqual([[-1, 0]]);
    expect(out?.overflow?.stored).toBeUndefined();
    expect(damage).toEqual(['off-canvas']);
  });

  test('float tiles come back as samples and keep their format', async () => {
    const out = await decodeStoredNode(base({ tiles: [], overflow: { rect, tiles: [ot(-1, 0, '256x256')], fmt: 'f32' } }), 8, 8, fakeDecoders());
    expect(out?.overflow?.tiles?.[0].pixels?.length).toBe(256 * 256 * 4);
    expect(out?.overflow?.fmt).toBe('f32');
  });

  test('the single-image form (files up to v0.241.28) still opens', async () => {
    const out = await decodeStoredNode(base({ tiles: [], overflow: { rect, png: new Blob(['whole']) } }), 8, 8, fakeDecoders());
    expect((out?.overflow?.bitmap as unknown as { tag: string }).tag).toBe('blob:whole');
    expect(out?.overflow?.tiles).toBeUndefined();
  });
});
