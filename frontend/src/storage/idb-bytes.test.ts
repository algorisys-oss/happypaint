import { afterEach, describe, expect, test } from 'bun:test';
import {
  idbBytesMode,
  isBlobStoreError,
  packBlobs,
  resetIdbBytesMode,
  unpackBlobs,
  withBlobFallback,
} from './idb-bytes';

afterEach(() => resetIdbBytesMode());

const text = async (b: unknown) => await (b as Blob).text();

describe('packBlobs / unpackBlobs', () => {
  test('every Blob at any depth becomes bytes and comes back', async () => {
    const rec = {
      id: 'd1',
      thumbnail: new Blob(['thumb'], { type: 'image/png' }),
      layers: [{ id: 'l1', tiles: [{ key: 3, png: new Blob(['t3']) }], name: 'Layer' }],
      n: 4,
      none: null,
    };
    const packed = await packBlobs(rec);
    expect(packed.thumbnail instanceof Blob).toBe(false);
    expect((packed.thumbnail as unknown as { type: string }).type).toBe('image/png');
    expect(packed.layers[0].tiles[0].png instanceof Blob).toBe(false);
    expect(packed.n).toBe(4);
    expect(packed.none).toBeNull();
    // The input is untouched.
    expect(rec.thumbnail instanceof Blob).toBe(true);
    const back = unpackBlobs(packed);
    expect(back.thumbnail instanceof Blob).toBe(true);
    expect(back.thumbnail.type).toBe('image/png');
    expect(await text(back.thumbnail)).toBe('thumb');
    expect(await text(back.layers[0].tiles[0].png)).toBe('t3');
    expect(back.layers[0].name).toBe('Layer');
  });

  test('a record with no packed Blobs is returned as the same object', () => {
    const rec = { id: 'x', layers: [{ a: 1 }], png: new Blob(['p']) };
    expect(unpackBlobs(rec)).toBe(rec);
  });

  test('typed arrays and ArrayBuffers are kept as they are', async () => {
    const f = new Float32Array([1, 2]);
    const packed = await packBlobs({ f, buf: f.buffer });
    expect(packed.f).toBe(f);
    expect(packed.buf).toBe(f.buffer);
  });

  test('packing what is already packed changes nothing', async () => {
    const once = await packBlobs({ b: new Blob(['z']) });
    const twice = await packBlobs(once);
    expect(await text(unpackBlobs(twice).b)).toBe('z');
  });
});

describe('isBlobStoreError', () => {
  test('WebKit’s blob errors, and only those', () => {
    const mk = (name: string, message: string) => Object.assign(new Error(message), { name });
    expect(isBlobStoreError(mk('UnknownError', 'Error preparing Blob/File data to be stored in object store'))).toBe(true);
    expect(isBlobStoreError(mk('DataCloneError', 'BlobURLs are not yet supported'))).toBe(true);
    expect(isBlobStoreError(mk('QuotaExceededError', 'The quota has been exceeded.'))).toBe(false);
    expect(isBlobStoreError(mk('UnknownError', 'Database deleted by request of the user'))).toBe(false);
    expect(isBlobStoreError(null)).toBe(false);
  });
});

describe('withBlobFallback', () => {
  const refuse = () => Object.assign(new Error('Error preparing Blob/File data to be stored in object store'), { name: 'UnknownError' });

  test('a refused Blob switches to bytes and the write is retried once', async () => {
    const seen: unknown[] = [];
    const r = await withBlobFallback(async (prep) => {
      const v = await prep({ png: new Blob(['a']) });
      seen.push(v.png);
      if (v.png instanceof Blob) throw refuse();
      return 'ok';
    });
    expect(r).toBe('ok');
    expect(seen.length).toBe(2);
    expect(seen[1] instanceof Blob).toBe(false);
    expect(idbBytesMode()).toBe(true);
  });

  test('any other error is thrown without a retry', async () => {
    let calls = 0;
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    await expect(withBlobFallback(async () => { calls++; throw quota; })).rejects.toBe(quota);
    expect(calls).toBe(1);
    expect(idbBytesMode()).toBe(false);
  });
});
