import { describe, expect, test } from 'bun:test';
import type { PathAnchor, PathSpec } from '../stroke/bezier-path';
import { closeSpec, joinSpecs, reverseSubpath } from './join';

/** Join (v0.242.0): close one open path, or connect two at their nearest ends. */

const c = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });
const open = (...pts: [number, number][]): PathSpec => ({
  subpaths: [{ closed: false, anchors: pts.map(([x, y]) => c(x, y)) }],
  stroke: { kind: 'plain', brushId: 'x', size: 2, color: [0, 0, 0], opacity: 1 },
});
const xy = (s: PathSpec) => s.subpaths[0].anchors.map((a) => [a.x, a.y]);

describe('reverseSubpath', () => {
  test('reverses anchors and swaps handles; twice is the identity', () => {
    const sp = { closed: false, anchors: [{ x: 0, y: 0, kind: 'smooth' as const, outX: 5, outY: 0 }, { x: 10, y: 0, kind: 'corner' as const, inX: -3, inY: 2 }] };
    const r = reverseSubpath(sp);
    expect(r.anchors[0]).toEqual({ x: 10, y: 0, kind: 'corner', outX: -3, outY: 2 });
    expect(r.anchors[1]).toEqual({ x: 0, y: 0, kind: 'smooth', inX: 5, inY: 0 });
    expect(reverseSubpath(r)).toEqual(sp);
  });
});

describe('closeSpec', () => {
  test('an open path closes with a straight side', () => {
    const r = closeSpec(open([0, 0], [10, 0], [10, 10]));
    if (!r.ok) throw new Error(r.reason);
    expect(r.spec.subpaths[0].closed).toBe(true);
    expect(xy(r.spec)).toEqual([[0, 0], [10, 0], [10, 10]]);
    expect(r.spec.stroke?.size).toBe(2);
  });
  test('ends that touch merge into one anchor, keeping both handles', () => {
    const s = open([0, 0], [10, 0], [10, 10], [0.2, 0.1]);
    s.subpaths[0].anchors[0].outX = 4;
    s.subpaths[0].anchors[0].outY = 0;
    s.subpaths[0].anchors[3].inX = 0;
    s.subpaths[0].anchors[3].inY = 4;
    const r = closeSpec(s);
    if (!r.ok) throw new Error(r.reason);
    expect(r.spec.subpaths[0].anchors).toHaveLength(3);
    const a0 = r.spec.subpaths[0].anchors[0];
    expect([a0.inX, a0.inY, a0.outX, a0.outY]).toEqual([0, 4, 4, 0]);
  });
  test('a closed shape or a compound shape is refused', () => {
    expect(closeSpec({ subpaths: [{ closed: true, anchors: [c(0, 0), c(1, 0), c(1, 1)] }] }).ok).toBe(false);
    const two = open([0, 0], [1, 1]);
    two.subpaths.push({ closed: false, anchors: [c(5, 5), c(6, 6)] });
    expect(closeSpec(two).ok).toBe(false);
  });
});

describe('joinSpecs', () => {
  test('end to start: concatenated in order', () => {
    const r = joinSpecs(open([0, 0], [10, 0]), open([20, 0], [30, 0]));
    if (!r.ok) throw new Error(r.reason);
    expect(xy(r.spec)).toEqual([[0, 0], [10, 0], [20, 0], [30, 0]]);
    expect(r.spec.subpaths[0].closed).toBe(false);
  });
  test('nearest ends are found, reversing either path as needed', () => {
    const r = joinSpecs(open([10, 0], [0, 0]), open([30, 0], [20, 0]));
    if (!r.ok) throw new Error(r.reason);
    expect(xy(r.spec)).toEqual([[0, 0], [10, 0], [20, 0], [30, 0]]);
  });
  test('touching ends merge; the front shape style wins', () => {
    const front = open([10, 0], [10, 10]);
    front.stroke!.size = 9;
    const r = joinSpecs(open([0, 0], [10, 0]), front);
    if (!r.ok) throw new Error(r.reason);
    expect(xy(r.spec)).toEqual([[0, 0], [10, 0], [10, 10]]);
    expect(r.spec.stroke?.size).toBe(9);
  });
  test('a closed shape cannot be joined', () => {
    expect(joinSpecs(open([0, 0], [1, 0]), { subpaths: [{ closed: true, anchors: [c(0, 0), c(1, 0), c(1, 1)] }] }).ok).toBe(false);
  });

  test('the joined or closed shape leaves any symbol instance', () => {
    const link = { id: 'sym', instance: 'i1', transform: [1, 0, 0, 1, 0, 0] } as unknown as PathSpec['symbol'];
    const front = { ...open([10, 0], [20, 0]), symbol: link };
    const r = joinSpecs(open([0, 0], [10, 0]), front);
    if (!r.ok) throw new Error(r.reason);
    expect(r.spec.symbol).toBeUndefined();
    const c2 = closeSpec({ ...open([0, 0], [10, 0], [10, 10]), symbol: link });
    if (!c2.ok) throw new Error(c2.reason);
    expect(c2.spec.symbol).toBeUndefined();
  });
});
