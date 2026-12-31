import { describe, expect, test } from 'bun:test';
import {
  cloneMotion,
  easeAt,
  hasMotion,
  isRest,
  keyTimes,
  motionAt,
  motionValue,
  sanitizeMotion,
  withEaseAt,
  withKey,
  withKeysMoved,
  withoutKey,
  withoutPoseKey,
  withPoseKey,
  type AnimMotion,
  copiedKeys,
  stretchedTimes,
  withKeysPasted,
  withKeysRetimed,
  withoutKeysAt,
} from './motion';

const DOC = { width: 400, height: 200 };

describe('motion (A1 slice 1)', () => {
  test('no keys: nothing to apply, every property at rest', () => {
    expect(motionAt(undefined, 3, DOC)).toBeNull();
    expect(motionAt({}, 3, DOC)).toBeNull();
    expect(motionAt({ pivot: [5, 5] }, 3, DOC)).toBeNull();
    expect(hasMotion({ x: [] })).toBe(false);
    expect(motionValue(undefined, 'scale', 0)).toBe(100);
    expect(motionValue(undefined, 'opacity', 0)).toBe(100);
  });

  test('x keyed 0 → 100 over 10 slots moves 50 px at slot 5; the rest stays put', () => {
    const m = withKey(withKey(undefined, 'x', 0, 0), 'x', 10, 100);
    const a = motionAt(m, 5, DOC)!;
    expect(a.dx).toBeCloseTo(50, 6);
    expect(a.dy).toBe(0);
    expect(a.rot).toBe(0);
    expect(a.scale).toBe(1);
    expect(a.opacity).toBe(1);
    expect([a.px, a.py]).toEqual([200, 100]); // canvas centre
    expect(isRest(motionAt(m, 0, DOC)!)).toBe(true);
    expect(isRest(a)).toBe(false);
  });

  test('units: degrees → radians, percent → factors, pivot kept', () => {
    let m: AnimMotion = { pivot: [10, 20] };
    m = withKey(m, 'rot', 0, 90);
    m = withKey(m, 'scale', 0, 50);
    m = withKey(m, 'opacity', 0, 25);
    const a = motionAt(m, 0, DOC)!;
    expect(a.rot).toBeCloseTo(Math.PI / 2, 9);
    expect(a.scale).toBeCloseTo(0.5, 9);
    expect(a.opacity).toBeCloseTo(0.25, 9);
    expect([a.px, a.py]).toEqual([10, 20]);
  });

  test('rotation is not wrapped: 0 → 720 spins twice', () => {
    const m = withKey(withKey(undefined, 'rot', 0, 0), 'rot', 4, 720);
    expect(motionAt(m, 2, DOC)!.rot).toBeCloseTo((360 * Math.PI) / 180, 9);
  });

  test('scale stays positive and opacity in 0..1 under overshoot', () => {
    const m: AnimMotion = {
      scale: [{ t: 0, v: 100 }, { t: 1, v: -50 }],
      opacity: [{ t: 0, v: 100 }, { t: 1, v: 180 }],
    };
    const a = motionAt(m, 1, DOC)!;
    expect(a.scale).toBeGreaterThan(0);
    expect(a.opacity).toBe(1);
  });

  test('a pose key pins every property at its current value', () => {
    const m = withKey(withKey(undefined, 'x', 0, 0), 'x', 10, 100);
    const p = withPoseKey(m, 5);
    expect(keyTimes(p)).toEqual([0, 5, 10]);
    expect(p.x!.find((k) => k.t === 5)!.v).toBeCloseTo(50, 6);
    expect(p.scale!.find((k) => k.t === 5)!.v).toBe(100);
    // Pinning does not change what slot 5 shows.
    expect(motionAt(p, 5, DOC)!.dx).toBeCloseTo(motionAt(m, 5, DOC)!.dx, 6);
    // The input is untouched (history holds it).
    expect(keyTimes(m)).toEqual([0, 10]);
  });

  test('removing keys: one property, a whole pose, and back to nothing', () => {
    let m: AnimMotion | undefined = withPoseKey(undefined, 3);
    expect(keyTimes(m)).toEqual([3]);
    m = withoutKey(m, 'x', 3);
    expect(m!.x).toBeUndefined();
    expect(hasMotion(m)).toBe(true);
    expect(withoutPoseKey(m, 3)).toBeUndefined();
    expect(withoutPoseKey({ ...withPoseKey(undefined, 3), pivot: [1, 2] }, 3)).toEqual({ pivot: [1, 2] });
  });

  test('ease at a time: set for every key there, read back, mixed when they differ', () => {
    let m: AnimMotion | undefined = withPoseKey(withPoseKey(undefined, 0), 10);
    expect(easeAt(m, 0)).toBe('linear');
    m = withEaseAt(m, 0, 'hold');
    expect(easeAt(m, 0)).toBe('hold');
    m = withKey(m, 'x', 10, 80);
    m = withKey(m, 'x', 0, 0, 'easeIn');
    expect(easeAt(m, 0)).toBe('mixed');
    expect(easeAt(m, 7)).toBeNull();
    // A hold key keeps its value to the next key.
    const h = withEaseAt(withKey(withKey(undefined, 'y', 0, 5), 'y', 10, 50), 0, 'hold');
    expect(motionAt(h, 9.9, DOC)!.dy).toBe(5);
    expect(motionAt(h, 10, DOC)!.dy).toBe(50);
  });

  test('moving keys in time carries every property and replaces what was there', () => {
    let m: AnimMotion | undefined = withPoseKey(undefined, 2);
    m = withKey(m, 'x', 2, 30);
    m = withKey(m, 'x', 6, 99);
    const moved = withKeysMoved(m, 2, 6)!;
    expect(keyTimes(moved)).toEqual([6]);
    expect(moved.x).toEqual([{ t: 6, v: 30, ease: 'linear' }]);
  });

  test('clone is deep and drops empty lists', () => {
    const m: AnimMotion = { x: [{ t: 0, v: 1, ease: 'bezier', bez: [0.1, 0.2, 0.3, 0.4] }], y: [], pivot: [3, 4] };
    const c = cloneMotion(m)!;
    expect(c.y).toBeUndefined();
    c.x![0].bez![0] = 9;
    c.pivot![0] = 9;
    expect(m.x![0].bez![0]).toBe(0.1);
    expect(m.pivot![0]).toBe(3);
    expect(cloneMotion({ y: [] })).toBeUndefined();
  });

  test('sanitize keeps good keys and drops junk', () => {
    const s = sanitizeMotion({
      x: [{ t: 5, v: 1 }, { t: 1, v: 2, ease: 'easeOut' }, { t: 'a', v: 3 }, null, { t: 2, v: Infinity }],
      rot: [{ t: 0, v: 1, ease: 'wobble', bez: [1, 2] }],
      color: [{ t: 0, v: 1 }],
      pivot: [1, 'x'],
    });
    expect(s).toEqual({ x: [{ t: 1, v: 2, ease: 'easeOut' }, { t: 5, v: 1 }], rot: [{ t: 0, v: 1 }] });
    expect(sanitizeMotion(null)).toBeUndefined();
    expect(sanitizeMotion({ x: 'no' })).toBeUndefined();
    expect(sanitizeMotion({ pivot: [1, 2] })).toEqual({ pivot: [1, 2] });
  });

  test('a group of keys shifts onto its own old places without losing any', () => {
    let m: AnimMotion | undefined;
    for (const t of [0, 1, 2]) m = withKey(m, 'x', t, t * 10);
    m = withKey(m, 'x', 3, 99);
    const out = withKeysRetimed(m, new Map([[0, 1], [1, 2], [2, 3]]))!;
    expect(out.x!.map((k) => [k.t, k.v])).toEqual([[1, 0], [2, 10], [3, 20]]);
    expect(m!.x!.map((k) => k.t)).toEqual([0, 1, 2, 3]); // the source is untouched
  });

  test('retiming replaces only the properties that land', () => {
    const m = withKey(withKey(withKey(undefined, 'x', 0, 1), 'x', 5, 2), 'y', 5, 7);
    const out = withKeysRetimed(m, new Map([[0, 5]]))!;
    expect(out.x!.map((k) => [k.t, k.v])).toEqual([[5, 1]]);
    expect(out.y!.map((k) => [k.t, k.v])).toEqual([[5, 7]]);
  });

  test('stretching keeps proportions, and never merges keys', () => {
    expect([...stretchedTimes([2, 4, 12], 20).values()]).toEqual([2, 6, 22]);
    expect([...stretchedTimes([2, 4, 12], 5).values()]).toEqual([2, 3, 7]);
    expect([...stretchedTimes([0, 1, 2, 30], 3).values()]).toEqual([0, 1, 2, 3]);
    expect([...stretchedTimes([0, 28, 29, 30], 0).values()]).toEqual([0, 1, 2, 3]);
    expect(stretchedTimes([4], 9).size).toBe(0);
  });

  test('copy counts from the first key and drops the pivot; paste merges, cut at the end', () => {
    let m: AnimMotion | undefined = withKey(withKey(undefined, 'x', 3, 1, 'hold'), 'rot', 7, 90);
    m = { ...m, pivot: [1, 2] };
    const clip = copiedKeys(m, [3, 7])!;
    expect(clip).toEqual({ x: [{ t: 0, v: 1, ease: 'hold' }], rot: [{ t: 4, v: 90, ease: 'linear' }] });
    expect(copiedKeys(m, [5])).toBeUndefined();
    const out = withKeysPasted(withKey(undefined, 'x', 10, 55, 'easeIn'), clip, 10, 20)!;
    expect(out.x).toEqual([{ t: 10, v: 1, ease: 'hold' }]);
    expect(out.rot!.map((k) => k.t)).toEqual([14]);
    expect(withKeysPasted(undefined, clip, 10, 12)!.rot).toBeUndefined();
  });

  test('deleting several times at once keeps the pivot', () => {
    const m: AnimMotion = { ...withKey(withKey(undefined, 'x', 0, 1), 'y', 5, 2), pivot: [3, 4] };
    expect(withoutKeysAt(m, [0, 5])).toEqual({ pivot: [3, 4] });
    expect(keyTimes(withoutKeysAt(m, [0]))).toEqual([5]);
  });
});
