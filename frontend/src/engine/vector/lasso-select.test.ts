import { describe, expect, test } from 'bun:test';
import { objectsInLasso } from './lasso-select';
import type { PathSpec } from '../stroke/bezier-path';

const sq = (x: number, y: number, s: number): PathSpec => ({
  subpaths: [{ closed: true, anchors: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([ax, ay]) => ({ x: ax, y: ay, kind: 'corner' as const })) }],
});
const ring = (cx: number, cy: number, r: number) =>
  Array.from({ length: 24 }, (_, i) => ({ x: cx + r * Math.cos((i / 24) * 2 * Math.PI), y: cy + r * Math.sin((i / 24) * 2 * Math.PI) }));

describe('objectsInLasso (v0.259.1)', () => {
  const specs = [sq(0, 0, 10), sq(100, 0, 10), sq(0, 100, 300)];
  test('picks the shapes the loop goes round, not the others', () => {
    expect(objectsInLasso(specs, ring(5, 5, 20))).toEqual([0]);
  });
  test('a loop through part of a shape picks it', () => {
    expect(objectsInLasso(specs, ring(100, 0, 6))).toEqual([1]);
  });
  test('a loop wholly inside a big closed shape picks it', () => {
    expect(objectsInLasso(specs, ring(150, 250, 20))).toEqual([2]);
  });
  test('too few points pick nothing', () => {
    expect(objectsInLasso(specs, [{ x: 0, y: 0 }, { x: 5, y: 5 }])).toEqual([]);
  });
});
