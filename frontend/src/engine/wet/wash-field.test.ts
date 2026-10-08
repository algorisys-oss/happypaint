import { describe, expect, test } from 'bun:test';
import { chamfer, washField } from './wash-field';

const full = (w: number, h: number) => new Uint8Array(w * h).fill(1);

describe('chamfer', () => {
  test('distances are near-Euclidean (within 4%) from a single source', () => {
    const w = 201, h = 201;
    const d = chamfer(full(w, h), w, h, [100 * w + 100], 1e9);
    for (const [x, y] of [[200, 100], [200, 200], [150, 190], [100, 0]]) {
      const e = Math.hypot(x - 100, y - 100);
      expect(Math.abs(d[y * w + x] / 5 - e) / e).toBeLessThan(0.04);
    }
  });

  test('paths stay inside the mask (a wall forces the long way round)', () => {
    const w = 50, h = 50;
    const m = full(w, h);
    for (let y = 0; y < 45; y++) m[y * w + 25] = 0; // wall down the middle, gap at the bottom
    const d = chamfer(m, w, h, [10 * w + 10], 1e9);
    const straight = 30; // (10,10) → (40,10) as the crow flies
    expect(d[10 * w + 40] / 5).toBeGreaterThan(straight * 2);
    expect(d[10 * w + 25]).toBe(-1); // the wall itself is never reached
  });
});

describe('washField', () => {
  test('null when the tap is outside the region', () => {
    const m = new Uint8Array(100);
    expect(washField(m, 10, 10, 5, 5)).toBeNull();
  });

  test('only the connected region, with its bbox; edge distance grows inward', () => {
    const w = 40, h = 40;
    const m = new Uint8Array(w * h);
    for (let y = 5; y < 25; y++) for (let x = 5; x < 25; x++) m[y * w + x] = 1; // 20×20 square
    m[35 * w + 35] = 1; // a stray pixel not connected to the tap
    const f = washField(m, w, h, 10, 10, { wobble: 0 })!;
    expect([f.x0, f.y0, f.x1, f.y1]).toEqual([5, 5, 25, 25]);
    expect(f.count).toBe(400);
    const at = (x: number, y: number) => ((y - f.y0) * (f.x1 - f.x0) + (x - f.x0)) * 4;
    expect(f.data[at(10, 10)]).toBe(0); // the tap
    expect(f.data[at(5, 15) + 1]).toBe(0); // on the edge
    expect(f.data[at(15, 15) + 1]).toBeGreaterThan(8); // the middle
    expect(f.data[at(10, 10) + 2]).toBe(1); // no selection → full weight
    expect(f.maxDist).toBeGreaterThan(19);
  });

  test('the document border is not an edge', () => {
    const w = 20, h = 20;
    const f = washField(full(w, h), w, h, 10, 10, { wobble: 0 })!;
    expect(f.data[(0 * 20 + 0) * 4 + 1]).toBe(48); // corner pixel: capped, not 0
  });

  test('deterministic (the wobble is anchored to the document)', () => {
    const w = 64, h = 64;
    const a = washField(full(w, h), w, h, 30, 30)!;
    const b = washField(full(w, h), w, h, 30, 30)!;
    expect(Buffer.from(a.data.buffer).equals(Buffer.from(b.data.buffer))).toBe(true);
  });

  test('soft selection weight rides channel b', () => {
    const w = 10, h = 10;
    const weight = new Uint8Array(100).fill(128);
    const f = washField(full(w, h), w, h, 5, 5, { weight })!;
    expect(f.data[2]).toBeCloseTo(128 / 255, 5);
  });
});
