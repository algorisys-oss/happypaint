import { describe, expect, test } from 'bun:test';
import {
  cubicBezierEase,
  easeValue,
  evaluateTrack,
  setKey,
  removeKey,
  type Key,
} from './keyframes';

/**
 * Keyframes are the motion core of animation phase A1
 * (docs/animation-pro-plan.md). The picture at time t must be a pure function
 * of the document and t, so evaluation is plain maths with no state: these
 * tests pin it without a GL context. Run with `bun run test`.
 */

const k = (t: number, v: number, ease: Key['ease'] = 'linear'): Key => ({ t, v, ease });

describe('evaluateTrack', () => {
  test('an empty track has no value', () => {
    expect(evaluateTrack([], 5)).toBeUndefined();
  });

  test('one key holds its value at every time', () => {
    const keys = [k(10, 3)];
    expect(evaluateTrack(keys, 0)).toBe(3);
    expect(evaluateTrack(keys, 10)).toBe(3);
    expect(evaluateTrack(keys, 99)).toBe(3);
  });

  test('before the first key and after the last, the end values hold', () => {
    const keys = [k(10, 0), k(20, 100)];
    expect(evaluateTrack(keys, 0)).toBe(0);
    expect(evaluateTrack(keys, 30)).toBe(100);
  });

  test('linear goes in a straight line between keys', () => {
    const keys = [k(0, 0), k(10, 100)];
    expect(evaluateTrack(keys, 0)).toBe(0);
    expect(evaluateTrack(keys, 2.5)).toBeCloseTo(25, 9);
    expect(evaluateTrack(keys, 10)).toBe(100);
  });

  test('a key on the exact time returns that key, not a mix', () => {
    const keys = [k(0, 0), k(10, 100), k(20, 50)];
    expect(evaluateTrack(keys, 10)).toBe(100);
  });

  test('the ease of the LEFT key shapes the span after it', () => {
    const keys = [k(0, 0, 'hold'), k(10, 100, 'linear'), k(20, 0)];
    expect(evaluateTrack(keys, 9.9)).toBe(0); // hold until the next key
    expect(evaluateTrack(keys, 15)).toBeCloseTo(50, 9); // linear after
  });

  test('ease in/out is slow at both ends and passes the middle', () => {
    const keys = [k(0, 0, 'ease'), k(10, 100)];
    const early = evaluateTrack(keys, 1)!;
    const mid = evaluateTrack(keys, 5)!;
    expect(early).toBeLessThan(10); // slower than linear at the start
    expect(mid).toBeCloseTo(50, 6); // symmetric curve
    expect(evaluateTrack(keys, 9)!).toBeGreaterThan(90);
  });

  test('ease-in starts slow, ease-out ends slow', () => {
    const inn = evaluateTrack([k(0, 0, 'easeIn'), k(10, 100)], 5)!;
    const out = evaluateTrack([k(0, 0, 'easeOut'), k(10, 100)], 5)!;
    expect(inn).toBeLessThan(50);
    expect(out).toBeGreaterThan(50);
  });

  test('a bezier key uses its own handles', () => {
    const keys: Key[] = [{ t: 0, v: 0, ease: 'bezier', bez: [0, 0, 1, 1] }, k(10, 100)];
    // (0,0,1,1) is the straight line.
    expect(evaluateTrack(keys, 3)).toBeCloseTo(30, 4);
  });

  test('angles take the short way round', () => {
    const keys = [k(0, 350), k(10, 10)];
    // 350 → 10 is +20 degrees, not −340.
    expect(evaluateTrack(keys, 5, { angle: true })).toBeCloseTo(360, 6);
    const back = [k(0, 10), k(10, 350)];
    expect(evaluateTrack(back, 5, { angle: true })).toBeCloseTo(0, 6);
  });

  test('keys out of order are still read in time order', () => {
    const keys = [k(10, 100), k(0, 0)];
    expect(evaluateTrack(keys, 5)).toBeCloseTo(50, 9);
  });

  test('bad numbers in a saved file never produce NaN', () => {
    const keys = [k(0, 0), { t: 10, v: Number.NaN, ease: 'linear' as const }];
    const v = evaluateTrack(keys, 5);
    expect(Number.isFinite(v)).toBe(true);
  });
});

describe('easing curves', () => {
  test('every ease starts at 0 and ends at 1', () => {
    for (const e of ['linear', 'ease', 'easeIn', 'easeOut'] as const) {
      expect(easeValue(e, 0)).toBeCloseTo(0, 9);
      expect(easeValue(e, 1)).toBeCloseTo(1, 9);
    }
  });

  test('cubic bezier matches the CSS ease reference values', () => {
    // CSS `ease` = cubic-bezier(0.25, 0.1, 0.25, 1); at x = 0.5 y ≈ 0.8024.
    expect(cubicBezierEase(0.25, 0.1, 0.25, 1, 0.5)).toBeCloseTo(0.8024, 3);
  });

  test('a bezier with overshoot handles may leave 0..1', () => {
    const y = cubicBezierEase(0.3, 1.6, 0.6, 1.4, 0.6);
    expect(y).toBeGreaterThan(1);
  });
});

describe('setKey / removeKey', () => {
  test('setKey adds a key in time order and replaces one at the same time', () => {
    let keys: Key[] = [];
    keys = setKey(keys, k(10, 1));
    keys = setKey(keys, k(0, 0));
    keys = setKey(keys, k(10, 5));
    expect(keys.map((x) => [x.t, x.v])).toEqual([[0, 0], [10, 5]]);
  });

  test('setKey keeps the ease of the key it replaces unless given one', () => {
    const keys = setKey([k(0, 0, 'hold')], { t: 0, v: 9 });
    expect(keys[0]).toEqual({ t: 0, v: 9, ease: 'hold' });
  });

  test('setKey returns a new array and leaves the old one alone', () => {
    const before = [k(0, 0)];
    const after = setKey(before, k(5, 1));
    expect(before.length).toBe(1);
    expect(after).not.toBe(before);
  });

  test('removeKey takes out the key at that time only', () => {
    const keys = removeKey([k(0, 0), k(5, 1), k(10, 2)], 5);
    expect(keys.map((x) => x.t)).toEqual([0, 10]);
  });
});
