import { describe, expect, test } from 'bun:test';
import {
  checkCanvas, checkManifestSpan, checkNodes, checkRef, FileFormatError, inflateLimited, MAX_DEPTH, parseManifest,
} from './container-guard';

const deflate = async (b: Uint8Array) =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

describe('container-guard (review F10)', () => {
  test('a manifest running past the end of the file is refused', () => {
    expect(() => checkManifestSpan(12, 100, 50, 'file')).toThrow(FileFormatError);
    expect(() => checkManifestSpan(12, 0, 50, 'file')).toThrow(FileFormatError);
    expect(() => checkManifestSpan(12, 30, 50, 'file')).not.toThrow();
  });

  test('a decompression bomb stops at the budget', async () => {
    const bomb = await deflate(new Uint8Array(4 * 1024 * 1024)); // 4 MB of zeros → a few KB
    expect(bomb.byteLength).toBeLessThan(64 * 1024);
    await expect(inflateLimited(bomb, 1024 * 1024, 'file')).rejects.toThrow('too large');
    expect((await inflateLimited(bomb, 8 * 1024 * 1024, 'file')).byteLength).toBe(4 * 1024 * 1024);
  });

  test('bytes that are not deflate are a clean error', async () => {
    await expect(inflateLimited(new Uint8Array([255, 255, 255, 255]), 1024, 'file')).rejects.toThrow(FileFormatError);
  });

  test('the manifest must be a JSON object', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(() => parseManifest(enc('nope'), 'file')).toThrow(FileFormatError);
    expect(() => parseManifest(enc('[1]'), 'file')).toThrow(FileFormatError);
    expect(parseManifest(enc('{"a":1}'), 'file')).toEqual({ a: 1 });
  });

  test('canvas sizes must be sane whole numbers', () => {
    expect(() => checkCanvas(0, 10, 'file')).toThrow(FileFormatError);
    expect(() => checkCanvas(1e9, 10, 'file')).toThrow(FileFormatError);
    expect(() => checkCanvas(10.5, 10, 'file')).toThrow(FileFormatError);
    expect(() => checkCanvas('10', 10, 'file')).toThrow(FileFormatError);
    expect(() => checkCanvas(4000, 3000, 'file')).not.toThrow();
  });

  test('chunk references stay inside the chunk area', () => {
    expect(() => checkRef({ offset: 0, len: 10 }, 10, 'file')).not.toThrow();
    expect(() => checkRef({ offset: 5, len: 10 }, 10, 'file')).toThrow(FileFormatError);
    expect(() => checkRef({ offset: -1, len: 1 }, 10, 'file')).toThrow(FileFormatError);
    expect(() => checkRef({ offset: '0', len: 1 }, 10, 'file')).toThrow(FileFormatError);
    expect(() => checkRef(undefined, 10, 'file')).not.toThrow();
  });

  test('the node tree: ids, refs in tiles and overflow, depth budget', () => {
    const ok = [{ id: 'g', children: [{ id: 'a', tiles: [{ key: 0, chunk: { offset: 0, len: 4 } }], overflow: { rect: {}, chunk: { offset: 4, len: 4 } } }] }];
    expect(() => checkNodes(ok, 8, 'file')).not.toThrow();
    expect(() => checkNodes([{ id: 'a', tiles: [{ key: 0, chunk: { offset: 6, len: 4 } }] }], 8, 'file')).toThrow(FileFormatError);
    // Off-canvas tiles (R7): each chunk checked like a layer tile; a non-list is damage.
    expect(() => checkNodes([{ id: 'a', overflow: { rect: {}, tiles: [{ x: -1, y: 0, chunk: { offset: 0, len: 4 } }] } }], 8, 'file')).not.toThrow();
    expect(() => checkNodes([{ id: 'a', overflow: { rect: {}, tiles: [{ x: -1, y: 0, chunk: { offset: 6, len: 4 } }] } }], 8, 'file')).toThrow(FileFormatError);
    expect(() => checkNodes([{ id: 'a', overflow: { rect: {}, tiles: 'x' } }], 8, 'file')).toThrow(FileFormatError);
    expect(() => checkNodes([{ name: 'no id' }], 8, 'file')).toThrow(FileFormatError);
    expect(() => checkNodes([{ id: 'g', children: 'x' }], 8, 'file')).toThrow(FileFormatError);
    expect(() => checkNodes({}, 8, 'file')).toThrow(FileFormatError);
    let deep: Record<string, unknown> = { id: 'leaf' };
    for (let i = 0; i < MAX_DEPTH + 2; i++) deep = { id: `g${i}`, children: [deep] };
    expect(() => checkNodes([deep], 8, 'file')).toThrow('too deeply');
  });
});

describe('tiled relief refs are checked too (v11)', () => {
  test('a relief tile pointing past the chunks is refused', async () => {
    const { checkNodes, FileFormatError } = await import('./container-guard');
    const node = (len: number) => [{ id: 'a', name: 'L', heightTiles: [{ key: 0, chunk: { offset: 0, len } }] }];
    expect(() => checkNodes(node(10), 10, 'file')).not.toThrow();
    expect(() => checkNodes(node(11), 10, 'file')).toThrow(FileFormatError);
  });
});
