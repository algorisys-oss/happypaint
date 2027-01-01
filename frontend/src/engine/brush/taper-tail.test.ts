import { describe, expect, test } from 'bun:test';
import { buildTail, tailFactor, taperFitScale } from './taper-tail';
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

/**
 * Small marks (user, 2027-01-01: "in Procreate/Krita I can use any pen to draw
 * the smallest dots"). A stroke shorter than entry + exit had its two ramps
 * multiplied: an 8 px G-pen flick (18 / 34) peaked at 2 % of the nib and left
 * nothing. With `fit` both lengths shrink to the stroke.
 */
describe('tailFactor with fit (v0.276.4)', () => {
  const gpen = { entry: 18, exit: 34 };
  const fit = { ...gpen, fit: true };
  const peak = (t: { entry: number; exit: number; fit?: boolean }, total: number) => {
    // The ramps cross where the stroke splits as entry : exit; sample around it too.
    let m = tailFactor(t, (total * t.entry) / (t.entry + t.exit), total);
    for (let d = 0; d <= total; d += 0.25) m = Math.max(m, tailFactor(t, d, total));
    return m;
  };

  test('without fit a short stroke is thinned to almost nothing (as strokes stored before)', () => {
    expect(peak(gpen, 8)).toBeLessThan(0.03);
    expect(peak(gpen, 16)).toBeLessThan(0.11); // 16² / (4 · 18 · 34)
  });

  test('with fit a short stroke reaches full width at one point and is a point at both ends', () => {
    for (const total of [2, 4, 8, 16, 40]) {
      expect(peak(fit, total)).toBeCloseTo(1, 5);
      expect(tailFactor(fit, 0, total)).toBe(0);
      expect(tailFactor(fit, total, total)).toBe(0);
    }
  });

  test('the point of full width splits the stroke as entry : exit', () => {
    // 52 px of taper into 26 px: entry 9, exit 17.
    expect(tailFactor(fit, 9, 26)).toBeCloseTo(1, 5);
    expect(tailFactor(fit, 4.5, 26)).toBeCloseTo(0.5, 5);
    expect(tailFactor(fit, 17.5, 26)).toBeCloseTo(0.5, 5);
  });

  test('a stroke as long as entry + exit, or longer, is exactly as without fit', () => {
    for (const total of [52, 53, 80, 400]) {
      for (let d = 0; d <= total; d += 0.5) expect(tailFactor(fit, d, total)).toBe(tailFactor(gpen, d, total));
    }
    expect(taperFitScale(fit, 52)).toBe(1);
    expect(taperFitScale(fit, 51)).toBeCloseTo(51 / 52, 10);
    expect(taperFitScale(gpen, 8)).toBe(1); // no fit: the lengths stay
  });

  test('a tap is still a full dot, and an exit-only taper fits too', () => {
    expect(tailFactor(fit, 0.5, 1)).toBe(1);
    expect(peak({ entry: 0, exit: 20, fit: true }, 5)).toBe(1); // full at the start, a point at the end
    expect(tailFactor({ entry: 0, exit: 20, fit: true }, 2.5, 5)).toBeCloseTo(0.5, 5);
    expect(taperFitScale({ entry: 0, exit: 0, fit: true }, 5)).toBe(1);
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
