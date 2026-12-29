import { describe, expect, test } from 'bun:test';
import { planarFaces } from './planar-faces';

const P = (pts: [number, number][], closed = false) => ({ closed, pts: pts.map(([x, y]) => ({ x, y })) });
const sq = (x: number, y: number, s: number) => P([[x, y], [x + s, y], [x + s, y + s], [x, y + s]], true);
const areas = (f: ReturnType<typeof planarFaces>) => f.map((x) => Math.round(x.area)).sort((a, b) => a - b);

describe('planar faces', () => {
  test('a grid of crossing lines gives its cells; overshoots enclose nothing', () => {
    const lines = [0, 100, 200].flatMap((v) => [P([[-20, v], [220, v]]), P([[v, -20], [v, 220]])]);
    expect(areas(planarFaces(lines))).toEqual([10000, 10000, 10000, 10000]);
  });

  test('a T-junction splits an area (a line ending on another)', () => {
    expect(areas(planarFaces([sq(0, 0, 100), P([[50, 0], [50, 100]])]))).toEqual([5000, 5000]);
  });

  test('an island is a hole in the area round it, and an area of its own', () => {
    const f = planarFaces([sq(0, 0, 100), sq(40, 40, 20)]);
    expect(areas(f)).toEqual([400, 9600]);
    expect(f.find((x) => Math.round(x.area) === 9600)!.rings.length).toBe(2);
  });

  test('Gap bridges an open end to a line within reach, and no further', () => {
    // A U with its open top 4 px short of a lid.
    const u = P([[0, 4], [0, 100], [100, 100], [100, 4]]);
    const lid = P([[-10, 0], [110, 0]]);
    expect(planarFaces([u, lid], 0).length).toBe(0);
    expect(planarFaces([u, lid], 3).length).toBe(0);
    expect(areas(planarFaces([u, lid], 5))).toEqual([10000]);
  });

  test('a figure eight (a line crossing itself) gives two areas', () => {
    const eight = P([[0, 0], [100, 100], [100, 0], [0, 100]], true);
    expect(areas(planarFaces([eight]))).toEqual([2500, 2500]);
  });
});
