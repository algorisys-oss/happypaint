import { describe, expect, test } from 'bun:test';
import { aboveFlattenable, cacheSplit, rangeHolds } from './layer-cache';
import type { LayerNode } from './layer';

// Just the fields the split logic reads.
const L = (id: string, o: Record<string, unknown> = {}) =>
  ({ kind: 'layer', id, visible: true, opacity: 1, blendMode: 'normal', clipped: false, ...o }) as unknown as LayerNode;
const G = (id: string, children: LayerNode[], o: Record<string, unknown> = {}) =>
  ({ kind: 'group', id, visible: true, opacity: 1, blendMode: 'normal', children, ...o }) as unknown as LayerNode;

describe('cacheSplit', () => {
  test('a plain layer splits the stack around itself', () => {
    const nodes = [L('bg'), L('a'), L('b'), L('c')];
    expect(cacheSplit(nodes, 'b')).toEqual({ start: 2, end: 3 });
  });

  test('a layer inside a group makes the whole group the active unit', () => {
    const nodes = [L('bg'), G('g', [L('x'), G('inner', [L('deep')])]), L('top')];
    expect(cacheSplit(nodes, 'deep')).toEqual({ start: 1, end: 2 });
  });

  test('a clip family is one unit: painting the base or a rider', () => {
    const nodes = [L('bg'), L('base'), L('r1', { clipped: true }), L('r2', { clipped: true }), L('top')];
    expect(cacheSplit(nodes, 'base')).toEqual({ start: 1, end: 4 });
    expect(cacheSplit(nodes, 'r2')).toEqual({ start: 1, end: 4 });
  });

  test('layers clipped to a group ride with the group', () => {
    const nodes = [L('bg'), G('g', [L('x')]), L('rider', { clipped: true }), L('top')];
    expect(cacheSplit(nodes, 'x')).toEqual({ start: 1, end: 3 });
    expect(cacheSplit(nodes, 'rider')).toEqual({ start: 1, end: 3 });
  });

  test('an unknown layer gives no split', () => {
    expect(cacheSplit([L('bg'), L('a')], 'nope')).toBeNull();
  });
});

describe('aboveFlattenable', () => {
  const nb = () => false;

  test('normal layers, groups and families above can be flattened', () => {
    const nodes = [L('a'), L('b', { opacity: 0.5 }), G('g', [L('x', { blendMode: 'multiply' })]), L('c'), L('r', { clipped: true, blendMode: 'screen' })];
    expect(aboveFlattenable(nodes, 1, nb)).toBe(true);
  });

  test('a blend mode that reads what is below rules it out', () => {
    expect(aboveFlattenable([L('a'), L('b', { blendMode: 'multiply' })], 1, nb)).toBe(false);
    expect(aboveFlattenable([L('a'), G('g', [L('x')], { blendMode: 'overlay' })], 1, nb)).toBe(false);
  });

  test('adjustment layers, inherit-alpha bases and backdrop styles rule it out', () => {
    expect(aboveFlattenable([L('a'), L('adj', { adjustmentKind: 'curves' })], 1, nb)).toBe(false);
    expect(aboveFlattenable([L('a'), L('b', { inheritAlpha: true })], 1, nb)).toBe(false);
    const styled = L('s', { styles: { fillOpacity: 1, effects: [] } });
    expect(aboveFlattenable([L('a'), styled], 1, () => true)).toBe(false);
    expect(aboveFlattenable([L('a'), styled], 1, () => false)).toBe(true);
  });

  test('hidden nodes do not count against it', () => {
    expect(aboveFlattenable([L('a'), L('b', { blendMode: 'multiply', visible: false })], 1, nb)).toBe(true);
  });
});

describe('rangeHolds', () => {
  const nodes = [L('bg'), G('g', [L('x'), G('inner', [L('deep')])]), L('top')];

  test('finds a layer anywhere inside the range, groups included', () => {
    expect(rangeHolds(nodes, 0, 2, ['deep'])).toBe(true);
    expect(rangeHolds(nodes, 0, 1, ['deep'])).toBe(false);
    expect(rangeHolds(nodes, 2, 3, ['top', 'nope'])).toBe(true);
  });

  test('an empty id list or empty range holds nothing', () => {
    expect(rangeHolds(nodes, 0, 3, [])).toBe(false);
    expect(rangeHolds(nodes, 1, 1, ['x'])).toBe(false);
  });
});
