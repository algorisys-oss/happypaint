import { describe, expect, test } from 'bun:test';
import { fadeTipRim } from './tip-rim-fade';

const side = 64;
const flat = (v: number) => new Uint8Array(side * side).fill(v);
const at = (d: Uint8Array, x: number, y: number) => d[y * side + x];

describe('fadeTipRim', () => {
  test('the rim reaches zero: corners and edge midpoints are 0', () => {
    const d = fadeTipRim(flat(40), side);
    expect(at(d, 0, 0)).toBe(0);
    expect(at(d, side - 1, side - 1)).toBe(0);
    expect(at(d, 0, side / 2)).toBe(0);
    expect(at(d, side / 2, side - 1)).toBe(0);
  });
  test('the middle is untouched', () => {
    const src = flat(200);
    const d = fadeTipRim(src, side);
    expect(at(d, side / 2, side / 2)).toBe(200);
    expect(at(d, side / 2 + 10, side / 2)).toBe(200); // well inside the fade's start
  });
  test('the fade only lowers values and falls toward the rim', () => {
    const d = fadeTipRim(flat(255), side);
    const row = side / 2;
    let prev = 256;
    for (let x = side / 2; x < side; x++) {
      const v = at(d, x, row);
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
  });
  test('the source array is not changed', () => {
    const src = flat(90);
    fadeTipRim(src, side);
    expect(src.every((v) => v === 90)).toBe(true);
  });
});
