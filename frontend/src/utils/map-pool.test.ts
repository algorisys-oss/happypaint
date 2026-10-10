import { describe, expect, test } from 'bun:test';
import { mapPool } from './map-pool';

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('mapPool', () => {
  test('keeps input order whatever order the work finishes in', async () => {
    const out = await mapPool([30, 5, 20, 1], 2, async (ms, i) => { await tick(ms); return i; });
    expect(out).toEqual([0, 1, 2, 3]);
  });

  test('never runs more than `limit` at once, and does use it', async () => {
    let running = 0, peak = 0;
    await mapPool(Array.from({ length: 8 }, (_, i) => i), 3, async () => {
      running++; peak = Math.max(peak, running);
      await tick(5);
      running--;
    });
    expect(peak).toBe(3);
  });

  test('calls onEach once per item as each finishes', async () => {
    const seen: number[] = [];
    await mapPool([10, 1, 5], 3, async (ms) => { await tick(ms); return ms; }, (v) => seen.push(v));
    expect(seen.sort((a, b) => a - b)).toEqual([1, 5, 10]);
  });

  test('empty input', async () => {
    expect(await mapPool([], 4, async (x) => x)).toEqual([]);
  });
});
