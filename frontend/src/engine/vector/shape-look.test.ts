import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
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
