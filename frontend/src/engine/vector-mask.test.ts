import { describe, expect, test } from 'bun:test';
import { createCanvas } from '@napi-rs/canvas';
import { rasterizeVectorMask, svgPathData, transformVectorMask, vectorMaskFromPathSpecs, type VectorKnot, type VectorMaskSpec } from './vector-mask';
import type { PathSpec } from './stroke/bezier-path';

/** PSD parity 3e: vector masks — the path combination rules, rasterized. */

const make = (w: number, h: number) => createCanvas(w, h) as unknown as { getContext(t: '2d'): unknown };
/** A corner-pointed rectangle as knots (handles on their anchors). */
const rect = (x0: number, y0: number, x1: number, y1: number): VectorKnot[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x, y, x, y, x, y] as VectorKnot);
const at = (m: Uint8Array, w: number, x: number, y: number) => m[y * w + x];

describe('rasterizeVectorMask', () => {
  test('combine: inside shows, outside hides; invert flips it', () => {
    const spec: VectorMaskSpec = { paths: [{ op: 'combine', rule: 'non-zero', knots: rect(10, 10, 30, 30) }] };
    const m = rasterizeVectorMask(spec, 40, 40, make);
    expect([at(m, 40, 20, 20), at(m, 40, 5, 5)]).toEqual([255, 0]);
    const inv = rasterizeVectorMask({ ...spec, invert: true }, 40, 40, make);
    expect([at(inv, 40, 20, 20), at(inv, 40, 5, 5)]).toEqual([0, 255]);
  });

  test('subtract / intersect / exclude, in order', () => {
    const a = rect(0, 0, 30, 40);
    const b = rect(20, 0, 40, 40);
    const run = (op: 'subtract' | 'intersect' | 'exclude') =>
      rasterizeVectorMask({ paths: [{ op: 'combine', rule: 'non-zero', knots: a }, { op, rule: 'non-zero', knots: b }] }, 40, 40, make);
    const xs = [10, 25, 35];
    expect(xs.map((x) => at(run('subtract'), 40, x, 20))).toEqual([255, 0, 0]);
    expect(xs.map((x) => at(run('intersect'), 40, x, 20))).toEqual([0, 255, 0]);
    expect(xs.map((x) => at(run('exclude'), 40, x, 20))).toEqual([255, 0, 255]);
  });

  test('a first Subtract starts from everything (a hole in a full mask)', () => {
    const m = rasterizeVectorMask({ paths: [{ op: 'subtract', rule: 'non-zero', knots: rect(10, 10, 30, 30) }] }, 40, 40, make);
    expect([at(m, 40, 20, 20), at(m, 40, 5, 5)]).toEqual([0, 255]);
  });

  test('scale rasterizes at a multiple of the document size', () => {
    const m = rasterizeVectorMask({ paths: [{ op: 'combine', rule: 'non-zero', knots: rect(10, 10, 20, 20) }] }, 80, 80, make, 2);
    expect([at(m, 80, 30, 30), at(m, 80, 15, 15), at(m, 80, 45, 45)]).toEqual([255, 0, 0]);
  });
});

test('transform moves every point; svg data traces the curve', () => {
  const spec: VectorMaskSpec = { paths: [{ op: 'combine', rule: 'non-zero', knots: rect(0, 0, 10, 10) }] };
  const moved = transformVectorMask(spec, [1, 0, 0, 1, 5, 7]);
  expect(moved.paths[0].knots[2]).toEqual([15, 17, 15, 17, 15, 17]);
  expect(spec.paths[0].knots[2]).toEqual([10, 10, 10, 10, 10, 10]); // not mutated
  expect(svgPathData(spec.paths[0])).toBe('M0 0C0 0 10 0 10 0C10 0 10 10 10 10C10 10 0 10 0 10C0 10 0 0 0 0Z');
});

describe('vectorMaskFromPathSpecs (the Pen\'s Create Vector Mask)', () => {
  test('anchor-relative handles become absolute knots; every subpath combines, even-odd', () => {
    const specs: PathSpec[] = [{
      subpaths: [
        { closed: true, anchors: [
          { x: 10, y: 10, kind: 'corner' },
          { x: 30, y: 10, kind: 'smooth', inX: -5, inY: -2, outX: 5, outY: 2 },
          { x: 30, y: 30, kind: 'corner' },
        ] },
        { closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }] }, // encloses nothing
        { closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 8, y: 8, kind: 'corner', inX: 4, inY: -4 }] },
      ],
    }];
    const vm = vectorMaskFromPathSpecs(specs)!;
    expect(vm.paths.map((p) => [p.op, p.rule, p.knots.length])).toEqual([['combine', 'even-odd', 3], ['combine', 'even-odd', 2]]);
    expect(vm.paths[0].knots[1]).toEqual([25, 8, 30, 10, 35, 12]);
    expect(vm.paths[0].knots[0]).toEqual([10, 10, 10, 10, 10, 10]);
    expect(vm.paths[1].knots[1]).toEqual([12, 4, 8, 8, 8, 8]);
  });

  test('nothing enclosing an area ⇒ null', () => {
    expect(vectorMaskFromPathSpecs([])).toBeNull();
    expect(vectorMaskFromPathSpecs([{ subpaths: [{ closed: true, anchors: [{ x: 1, y: 1, kind: 'corner' }] }] }])).toBeNull();
  });

  test('the converted triangle rasterizes inside-only', () => {
    const vm = vectorMaskFromPathSpecs([{ subpaths: [{ closed: true, anchors: [
      { x: 0, y: 0, kind: 'corner' }, { x: 40, y: 0, kind: 'corner' }, { x: 0, y: 40, kind: 'corner' },
    ] }] }])!;
    const m = rasterizeVectorMask(vm, 40, 40, make);
    expect([at(m, 40, 5, 5), at(m, 40, 35, 35)]).toEqual([255, 0]);
  });
});
