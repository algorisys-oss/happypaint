import { describe, expect, test } from 'bun:test';
import type { PathSpec, Subpath } from '../stroke/bezier-path';
import { makeCompound, releaseCompound } from './compound';

const sq = (x0: number, y0: number, x1: number, y1: number): Subpath => ({
  closed: true,
  anchors: [
    { x: x0, y: y0, kind: 'corner' },
    { x: x1, y: y0, kind: 'corner' },
    { x: x1, y: y1, kind: 'corner' },
    { x: x0, y: y1, kind: 'corner' },
  ],
});
const shape = (id: string, color: [number, number, number], ...subs: Subpath[]): PathSpec => ({ id, subpaths: subs, fill: { color, opacity: 1 } });

describe('makeCompound', () => {
  test('all subpaths in order, the topmost style and id, even-odd', () => {
    const out = makeCompound([shape('a', [1, 0, 0], sq(0, 0, 100, 100)), { ...shape('b', [0, 0, 1], sq(25, 25, 75, 75)), fillRule: 'nonzero' }])!;
    expect(out.id).toBe('b');
    expect(out.fill!.color).toEqual([0, 0, 1]);
    expect(out.subpaths.length).toBe(2);
    expect(out.subpaths[0].anchors[0]).toMatchObject({ x: 0, y: 0 });
    expect(out.fillRule).toBeUndefined(); // even-odd: the inner square is a hole
    expect(makeCompound([shape('a', [1, 0, 0], sq(0, 0, 1, 1))])).toBeNull();
  });
});

describe('releaseCompound', () => {
  test('a donut and a separate square: two shapes, the hole stays with the donut', () => {
    const donut = shape('d', [0, 1, 0], sq(0, 0, 100, 100), sq(25, 25, 75, 75), sq(200, 0, 260, 60));
    const out = releaseCompound(donut)!;
    expect(out.length).toBe(2);
    expect(out[0].id).toBe('d');
    expect(out[0].subpaths.length).toBe(2);
    expect(out[1].subpaths.length).toBe(1);
    expect(out[1].id).toBeUndefined();
    expect(out[1].fill!.color).toEqual([0, 1, 0]);
  });

  test('an island inside a hole is its own shape', () => {
    const target = shape('t', [0, 0, 0], sq(0, 0, 100, 100), sq(20, 20, 80, 80), sq(40, 40, 60, 60));
    const out = releaseCompound(target)!;
    expect(out.map((s) => s.subpaths.length)).toEqual([2, 1]);
  });

  test('one piece: nothing to release', () => {
    expect(releaseCompound(shape('o', [0, 0, 0], sq(0, 0, 10, 10), sq(2, 2, 8, 8)))).toBeNull();
    expect(releaseCompound(shape('s', [0, 0, 0], sq(0, 0, 10, 10)))).toBeNull();
  });
});
