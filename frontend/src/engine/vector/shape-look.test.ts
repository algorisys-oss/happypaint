import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { isolatesShape, withoutShapeLook } from './vector-paths';
import { pathElement } from '../../storage/svg-export';

const square = (extra: Partial<PathSpec> = {}): PathSpec => ({
  subpaths: [{ closed: true, anchors: [[0, 0], [10, 0], [10, 10], [0, 10]].map(([x, y]) => ({ x, y, kind: 'corner' as const })) }],
  fill: { color: [1, 0, 0], opacity: 1 },
  ...extra,
});

describe('shape opacity and blend (v0.260.0)', () => {
  test('only a shape with its own opacity < 1 or a blend draws as one image', () => {
    expect(isolatesShape(square())).toBe(false);
    expect(isolatesShape(square({ opacity: 1 }))).toBe(false);
    expect(isolatesShape(square({ blend: 'normal' }))).toBe(false);
    expect(isolatesShape(square({ opacity: 0.5 }))).toBe(true);
    expect(isolatesShape(square({ blend: 'multiply' }))).toBe(true);
  });

  test('withoutShapeLook drops just those two fields', () => {
    const s = withoutShapeLook(square({ opacity: 0.3, blend: 'screen' }));
    expect('opacity' in s).toBe(false);
    expect('blend' in s).toBe(false);
    expect(s.fill).toEqual({ color: [1, 0, 0], opacity: 1 });
  });

  test('SVG: a group carries the opacity and mix-blend-mode', () => {
    const svg = pathElement(square({ opacity: 0.5, blend: 'multiply' }));
    expect(svg.startsWith('<g opacity="0.5" style="mix-blend-mode:multiply">')).toBe(true);
    expect(svg).toContain('<path');
    // A shape without them is written as before: no wrapping group.
    expect(pathElement(square()).startsWith('<path')).toBe(true);
  });
});

describe('a transform keeps the shape look (v0.260.1)', () => {
  test('move, scale and turn keep opacity and blend', () => {
    for (const m of [
      { a: 1, b: 0, c: 0, d: 1, e: 20, f: 5 },
      { a: 2, b: 0, c: 0, d: 3, e: 0, f: 0 },
      { a: Math.cos(1), b: Math.sin(1), c: -Math.sin(1), d: Math.cos(1), e: 0, f: 0 },
    ]) {
      const out = affinePathSpec(square({ opacity: 0.6, blend: 'multiply' }), m);
      expect(out.opacity).toBe(0.6);
      expect(out.blend).toBe('multiply');
    }
  });
  test('a shape without them gains none', () => {
    const out = affinePathSpec(square(), { a: 1, b: 0, c: 0, d: 1, e: 1, f: 1 });
    expect('opacity' in out).toBe(false);
    expect('blend' in out).toBe(false);
  });
});
