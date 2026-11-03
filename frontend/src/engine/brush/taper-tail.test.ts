import { describe, expect, test } from 'bun:test';
import { buildTail, tailFactor } from './taper-tail';
import { FLOATS_PER_INSTANCE } from './stamp-renderer';

/**
 * The exit taper's deferred tail (artist round 32: Comic Inker "lags"). The
 * last `exit` px of a stroke are held back until the length is known; the
 * live tail draws them tapered toward the CURRENT end every move, and the
 * tail drawn on lift must be exactly the last live one — so both go through
 * these two functions.
 */
const dab = (cumDist: number, x: number, radius: number, copies = 1) => {
  const data = new Float32Array(FLOATS_PER_INSTANCE * copies);
  for (let c = 0; c < copies; c++) {
    const o = c * FLOATS_PER_INSTANCE;
    data[o] = x + c * 100; // a symmetry copy elsewhere
    data[o + 1] = 50;
    data[o + 2] = radius;
    data[o + 5] = 1; // aspect
  }
  return { cumDist, data };
};

describe('tailFactor', () => {
  test('ramps from full size, exit px before the end, to a point at the end', () => {
    const t = { entry: 0, exit: 20 };
    expect(tailFactor(t, 50, 100)).toBe(1);
    expect(tailFactor(t, 80, 100)).toBe(1);
    expect(tailFactor(t, 90, 100)).toBeCloseTo(0.5);
    expect(tailFactor(t, 100, 100)).toBe(0);
  });

  test('entry taper multiplies in', () => {
    expect(tailFactor({ entry: 10, exit: 20 }, 5, 100)).toBeCloseTo(0.5);
    expect(tailFactor({ entry: 10, exit: 20 }, 5, 10)).toBeCloseTo(0.5 * 0.25);
  });

  test('a tap (no travel) is drawn full size, so a dot still leaves a mark', () => {
    expect(tailFactor({ entry: 10, exit: 20 }, 0, 0)).toBe(1);
    expect(tailFactor({ entry: 10, exit: 20 }, 0.5, 1)).toBe(1);
  });
});

describe('buildTail', () => {
  test('scales every dab (and every symmetry copy) by its factor; inputs untouched', () => {
    const items = [dab(80, 10, 4, 2), dab(90, 20, 4, 2)];
    const out = buildTail(items, (d) => (d === 80 ? 1 : 0.5));
    expect(out.count).toBe(4);
    expect(out.data[2]).toBe(4);
    expect(out.data[FLOATS_PER_INSTANCE + 2]).toBe(4);
    expect(out.data[2 * FLOATS_PER_INSTANCE + 2]).toBe(2);
    expect(out.data[3 * FLOATS_PER_INSTANCE + 2]).toBe(2);
    expect(items[1].data[2]).toBe(4);
  });

  test('bounds cover every copy at its base radius', () => {
    const out = buildTail([dab(1, 10, 4, 2)], () => 0.5);
    expect(out.bounds).toEqual({ minX: 10 - 5, minY: 50 - 5, maxX: 110 + 5, maxY: 50 + 5 });
  });

  test('nothing deferred → nothing to draw', () => {
    const out = buildTail([], () => 1);
    expect(out.count).toBe(0);
    expect(out.bounds).toBeNull();
  });
});
