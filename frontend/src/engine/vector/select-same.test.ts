import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { sameKey, selectSame } from './select-same';

const sub = [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' as const }, { x: 10, y: 0, kind: 'corner' as const }, { x: 0, y: 10, kind: 'corner' as const }] }];
const shape = (o: Partial<PathSpec>): PathSpec => ({ subpaths: sub, ...o });
const red = { color: [1, 0, 0] as [number, number, number], opacity: 1 };
const stroke = (size: number, color: [number, number, number] = [0, 0, 0]) => ({ kind: 'plain' as const, brushId: 'pen', size, color, opacity: 1 });

describe('Select Same (v0.252.11)', () => {
  const paths: PathSpec[] = [
    shape({ fill: red, stroke: stroke(2) }),
    shape({ fill: { color: [1, 0.0001, 0], opacity: 0.4 }, stroke: stroke(5) }), // same red at 8 bits, other opacity
    shape({ fill: { color: [0, 0, 1], opacity: 1 }, stroke: stroke(2) }),
    shape({ stroke: stroke(2, [1, 0, 0]) }), // no fill
    shape({ fill: red, stroke: stroke(2), hidden: true }),
  ];

  test('fill colour: same colour at 8 bits, any opacity; hidden left out', () => {
    expect(selectSame(paths, [0], 'fill', (i) => !!paths[i].hidden)).toEqual([0, 1]);
  });

  test('None fill matches None fill', () => {
    expect(selectSame(paths, [3], 'fill')).toEqual([3]);
  });

  test('stroke weight', () => {
    expect(selectSame(paths, [0], 'stroke-weight')).toEqual([0, 2, 3, 4]);
  });

  test('stroke colour compares the stroke, not the fill', () => {
    expect(selectSame(paths, [3], 'stroke')).toEqual([3]);
    expect(selectSame(paths, [0], 'stroke')).toEqual([0, 1, 2, 4]);
  });

  test('fill & stroke needs both', () => {
    expect(selectSame(paths, [0], 'fill-stroke')).toEqual([0, 1, 4]);
  });

  test('several picked shapes: any of their values', () => {
    expect(selectSame(paths, [0, 2], 'fill')).toEqual([0, 1, 2, 4]);
  });

  test('appearance ignores geometry and key order, but not opacity', () => {
    const a = shape({ fill: red, stroke: stroke(2) });
    const b: PathSpec = { stroke: { opacity: 1, color: [0, 0, 0], size: 2, brushId: 'pen', kind: 'plain' }, fill: { opacity: 1, color: [1, 0, 0] }, subpaths: [] };
    expect(sameKey(a, 'appearance')).toBe(sameKey(b, 'appearance'));
    expect(sameKey(a, 'appearance')).not.toBe(sameKey(shape({ fill: { color: [1, 0, 0], opacity: 0.5 }, stroke: stroke(2) }), 'appearance'));
  });

  test('symbol: copies of the same symbol; nothing for plain shapes', () => {
    const link = (id: string, instance: string) => ({ id, name: id, instance, transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } });
    const ps = [shape({ symbol: link('s1', 'a') }), shape({ symbol: link('s1', 'b') }), shape({ symbol: link('s2', 'c') }), shape({})];
    expect(selectSame(ps, [0], 'symbol')).toEqual([0, 1]);
    expect(selectSame(ps, [3], 'symbol')).toEqual([]);
  });
});
