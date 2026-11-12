import { describe, expect, test } from 'bun:test';
import { decodeTilesSettled, forEachPooled } from './tile-decode';

const tile = (key: number) => ({ key, png: new Blob([`t${key}`]) });
const fakeBitmap = (tag: string) => {
  const b = { tag, closed: false, close() { b.closed = true; } };
  return b;
};

describe('decodeTilesSettled: one bad tile costs one tile, not the layer (F03)', () => {
  test('every tile decodes, is handed on, and is closed after', async () => {
    const seen: [number, string, boolean][] = [];
    const made: ReturnType<typeof fakeBitmap>[] = [];
    const failed = await decodeTilesSettled(
      [tile(1), tile(2)],
      async (b) => {
        const bm = fakeBitmap(await b.text());
        made.push(bm);
        return bm as unknown as ImageBitmap;
      },
      (key, bm) => seen.push([key, (bm as unknown as { tag: string }).tag, (bm as unknown as { closed: boolean }).closed]),
    );
    expect(failed).toEqual([]);
    expect(seen).toEqual([[1, 't1', false], [2, 't2', false]]);
    expect(made.every((b) => b.closed)).toBe(true);
  });

  test('a tile that throws is reported and the rest still land', async () => {
    const keys: number[] = [];
    const failed = await decodeTilesSettled(
      [tile(1), tile(2), tile(3)],
      async (b) => {
        const t = await b.text();
        if (t === 't2') throw new Error('createImageBitmap failed');
        return fakeBitmap(t) as unknown as ImageBitmap;
      },
      (key) => keys.push(key),
    );
    expect(keys).toEqual([1, 3]);
    expect(failed).toEqual([2]);
  });
});

describe('forEachPooled: bounded decoding (review F13)', () => {
  test('never more than `limit` at once, and all of them run', async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    await forEachPooled(
      Array.from({ length: 50 }, (_, i) => i),
      async (i) => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, (i * 7) % 5));
        running--;
        return i;
      },
      (_i, r) => done.push(r),
      () => {},
      4,
    );
    expect(peak).toBe(4);
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });

  test('results are handed on as they land, not all at the end', async () => {
    const order: string[] = [];
    await forEachPooled(
      [30, 1],
      async (ms) => {
        await new Promise((r) => setTimeout(r, ms));
        order.push(`done ${ms}`);
        return ms;
      },
      (ms) => order.push(`use ${ms}`),
      () => {},
      2,
    );
    expect(order).toEqual(['done 1', 'use 1', 'done 30', 'use 30']);
  });

  test('an empty list resolves at once', async () => {
    await forEachPooled([], async () => 1, () => {}, () => {});
  });
});
