import { describe, expect, test } from 'bun:test';
import type { StoredDocData, StoredDocMeta } from './document-db';
import { storedBlobBytes } from './stored-size';

const b = (n: number) => new Blob([new Uint8Array(n)]);

describe('stored size counts every blob (review F25)', () => {
  test('the review case: thumbnail + tile + mask tile', () => {
    const meta = { thumbnail: b(2) } as StoredDocMeta;
    const data = { layers: [{ id: 'L', name: 'L', visible: true, opacity: 1, blendMode: 'normal', tiles: [{ key: 0, png: b(1000) }], maskTiles: [{ key: 0, png: b(500) }] }] } as unknown as StoredDocData;
    expect(storedBlobBytes(meta, data)).toBe(1502);
  });

  test('relief, overflow, PSD records, reference, PSD shell, legacy PNGs, groups', () => {
    const meta = { thumbnail: null, psd: { shell: b(7), layersIn: 'main' } } as unknown as StoredDocMeta;
    const data = {
      reference: { png: b(11) },
      layers: [
        { id: 'G', children: [
          { id: 'A', png: b(3), maskPng: b(5), heightPng: b(13) },
          { id: 'B', heightTiles: [{ key: 0, png: b(17) }], overflow: { rect: {}, png: b(19) }, psd: { raw: b(23) }, tiles: [{ key: 1, png: b(29), fmt: 'f16' }] },
        ] },
      ],
    } as unknown as StoredDocData;
    expect(storedBlobBytes(meta, data)).toBe(7 + 11 + 3 + 5 + 13 + 17 + 19 + 23 + 29);
  });

  test('off-canvas tiles count (R7)', () => {
    const data = { layers: [{ id: 'L', overflow: { rect: {}, tiles: [{ x: -1, y: 0, png: b(31) }, { x: -2, y: 0, png: b(37) }] } }] } as unknown as StoredDocData;
    expect(storedBlobBytes({ thumbnail: null } as StoredDocMeta, data)).toBe(31 + 37);
  });

  test('a blob shared by deduplicated tiles counts once', () => {
    const shared = b(100);
    const data = { layers: [{ id: 'L', tiles: [{ key: 0, png: shared }, { key: 1, png: shared }] }] } as unknown as StoredDocData;
    expect(storedBlobBytes({ thumbnail: null } as StoredDocMeta, data)).toBe(100);
  });
});
