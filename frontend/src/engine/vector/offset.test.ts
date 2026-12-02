import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { shapeToSubpath } from './shape-paths';
import { specArea } from './pathfinder';
import { dashLines, offsetSpec, outlineStrokeSpecs, sweep } from './offset';

/**
 * Offset Path and Outline Stroke. What these pin: a square offset out by d
 * has area (s + 2d)² − (4 − π)d² (round corners) and in by d is (s − 2d)²
 * (sharp); a circle offset stays a circle of r ± d; offsetting a shape away
 * to nothing gives null; an open line offsets to a capsule; Outline Stroke
 * of a line is a w × L band (butt), + w²·… for square, and a filled shape
 * keeps its fill as a separate object; style is kept.
 */

/** Within 1% (the refit follows a curve to a fraction of a pixel). */
const near = (got: number, want: number) => expect(Math.abs(got - want) / want).toBeLessThan(0.01);
const areaOf = (s: PathSpec) => {
  let t = 0;
  for (const poly of specArea(s)) {
    poly.forEach((ring, k) => {
      let a = 0;
      for (let i = 0; i < ring.length; i++) {
        const [x0, y0] = ring[i];
        const [x1, y1] = ring[(i + 1) % ring.length];
        a += x0 * y1 - x1 * y0;
      }
      t += (k === 0 ? 1 : -1) * Math.abs(a) / 2;
    });
  }
  return t;
};
const square = (s: number): PathSpec => ({
  subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: s, y: 0, kind: 'corner' }, { x: s, y: s, kind: 'corner' }, { x: 0, y: s, kind: 'corner' }] }],
  fill: { color: [1, 0, 0], opacity: 1 },
  stroke: { kind: 'plain', brushId: 'x', size: 4, color: [0, 0, 1], opacity: 1, cap: 'butt' } as PathSpec['stroke'],
});
const line = (cap: 'butt' | 'round' | 'square'): PathSpec => ({
  subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }] }],
  stroke: { kind: 'plain', brushId: 'x', size: 10, color: [0, 0, 0], opacity: 0.5, cap } as PathSpec['stroke'],
});

describe('offsetSpec', () => {
  test('a square: out with round corners, in with sharp ones; the style is kept', () => {
    const out = offsetSpec(square(100), 10).spec!;
    near(areaOf(out), 120 * 120 - (4 - Math.PI) * 100);
    expect(out.fill!.color).toEqual([1, 0, 0]);
    expect(out.stroke!.size).toBe(4);
    const inner = offsetSpec(square(100), -10).spec!;
    near(areaOf(inner), 80 * 80);
    expect(inner.subpaths[0].anchors.length).toBe(4);
  });

  test('a circle stays a circle of r ± d', () => {
    const c: PathSpec = { subpaths: [shapeToSubpath({ kind: 'ellipse', cx: 0, cy: 0, rx: 50, ry: 50, rot: 0 })], fill: { color: [0, 0, 0], opacity: 1 } };
    for (const d of [20, -20]) {
      const r = offsetSpec(c, d).spec!;
      for (const a of r.subpaths[0].anchors) expect(Math.abs(Math.hypot(a.x, a.y) - (50 + d))).toBeLessThan(0.8);
    }
  });

  test('inward past the middle leaves nothing; an open line goes out as a capsule', () => {
    expect(offsetSpec(square(100), -60).spec).toBeNull();
    const cap = offsetSpec(line('butt'), 10).spec!;
    near(areaOf(cap), 100 * 20 + Math.PI * 100);
    expect(cap.fill?.opacity).toBe(0.5); // filled with the stroke colour
    expect(offsetSpec(line('butt'), -10).spec).toBeNull();
  });
});

describe('outlineStrokeSpecs', () => {
  test('caps: butt, round, square', () => {
    const butt = outlineStrokeSpecs(line('butt')).specs;
    expect(butt.length).toBe(1);
    near(areaOf(butt[0]), 1000);
    expect(butt[0].fill).toEqual({ color: [0, 0, 0], opacity: 0.5 });
    expect(butt[0].stroke).toBeUndefined();
    near(areaOf(outlineStrokeSpecs(line('square')).specs[0]), 1100);
    near(areaOf(outlineStrokeSpecs(line('round')).specs[0]), 1000 + Math.PI * 25);
  });

  test('a filled, stroked square: the fill stays, under a ring 4 px wide', () => {
    const out = outlineStrokeSpecs(square(100)).specs;
    expect(out.length).toBe(2);
    expect(out[0].stroke).toBeUndefined();
    expect(out[0].fill!.color).toEqual([1, 0, 0]);
    expect(out[1].fill!.color).toEqual([0, 0, 1]);
    expect(out[1].subpaths.length).toBe(2); // outer and inner edge
    near(areaOf(out[1]), 104 * 104 - 96 * 96 - (4 - Math.PI) * 4);
  });

  test('sweep of nothing is nothing', () => {
    expect(sweep([], 5)).toEqual([]);
    expect(outlineStrokeSpecs({ subpaths: [] }).specs).toEqual([]);
  });
});

describe('outline joins and dashes', () => {
  const ringOf = (join: 'miter' | 'bevel' | 'round', miterLimit?: number): PathSpec => ({
    subpaths: square(100).subpaths,
    stroke: { kind: 'plain', brushId: 'x', size: 4, color: [0, 0, 0], opacity: 1, cap: 'butt', join, ...(miterLimit ? { miterLimit } : {}) } as PathSpec['stroke'],
  });
  test('miter: sharp outer corners; bevel: cut; round: rounded', () => {
    near(areaOf(outlineStrokeSpecs(ringOf('miter')).specs[0]), 104 * 104 - 96 * 96);
    near(areaOf(outlineStrokeSpecs(ringOf('bevel')).specs[0]), 104 * 104 - 96 * 96 - 4 * 2);
    near(areaOf(outlineStrokeSpecs(ringOf('round')).specs[0]), 104 * 104 - 96 * 96 - (4 - Math.PI) * 4);
    // A right angle's miter is √2 × half-width: a limit of 1.2 forces a bevel.
    near(areaOf(outlineStrokeSpecs(ringOf('miter', 1.2)).specs[0]), 104 * 104 - 96 * 96 - 4 * 2);
  });

  test('dashes: each dash outlined with the caps', () => {
    const dashed = (cap: 'butt' | 'square'): PathSpec => ({ ...line(cap), stroke: { ...line(cap).stroke!, dash: [10, 10] } as PathSpec['stroke'] });
    const butt = outlineStrokeSpecs(dashed('butt')).specs[0];
    expect(butt.subpaths.length).toBe(5);
    near(areaOf(butt), 5 * 10 * 10);
    near(areaOf(outlineStrokeSpecs(dashed('square')).specs[0]), 5 * 20 * 10 - 0); // each dash 10 + 2·5 long; they touch
  });

  test('dashLines: the pattern runs on across segments and round a closed path', () => {
    // 8 on, 4 off along 15 → 15: the second dash (12 → 20) turns the corner.
    const d = dashLines([{ pts: [{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 15, y: 15 }], closed: false }], [8, 4]);
    expect(d.map((l) => l.pts.map((p) => [p.x, p.y]))).toEqual([
      [[0, 0], [8, 0]],
      [[12, 0], [15, 0], [15, 5]],
      [[15, 9], [15, 15]],
    ]);
    // A closed 10 × 10 square, 5 on 5 off: four dashes, the last on the closing side.
    const sq4 = dashLines([{ pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], closed: true }], [5]);
    expect(sq4.map((l) => l.pts.map((p) => [p.x, p.y]))).toEqual([
      [[0, 0], [5, 0]],
      [[10, 0], [10, 5]],
      [[10, 10], [5, 10]],
      [[0, 10], [0, 5]],
    ]);
  });
});
