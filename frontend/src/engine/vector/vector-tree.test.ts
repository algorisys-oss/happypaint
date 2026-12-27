import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { arrangeItems, clipInfo, groupAbove, moveNode, expandToUnits, inScope, mapScope, unitGroupOf, ensureShapeIds, makeClipGroup, releaseClipGroups, expandToGroups, flattenIds, unitsOf, groupItems, reconcileTree, treeOf, ungroupItems, type VectorNode } from './vector-tree';

const shape = (id?: string): PathSpec => ({ subpaths: [], ...(id ? { id } : {}) });
const ids = (ps: readonly PathSpec[]) => ps.map((p) => p.id);
const S = (id: string): VectorNode => ({ kind: 'shape', id });
const G = (id: string, ...children: VectorNode[]): VectorNode => ({ kind: 'group', group: { id, name: id }, children });

describe('ensureShapeIds', () => {
  test('missing and duplicate ids get fresh ones; the same array when nothing changes', () => {
    let n = 0;
    const out = ensureShapeIds([shape('a'), shape(), shape('a')], () => `n${++n}`);
    expect(ids(out)).toEqual(['a', 'n1', 'n2']);
    const same = [shape('x'), shape('y')];
    expect(ensureShapeIds(same)).toBe(same);
  });
});

describe('reconcileTree', () => {
  test('no groups: no tree stored, ids given', () => {
    const r = reconcileTree(undefined, [shape('a'), shape()]);
    expect(r.tree).toBeUndefined();
    expect(r.paths.every((p) => p.id)).toBe(true);
  });

  test('the list is re-sorted into tree order', () => {
    const tree = [S('c'), G('g', S('a'), S('b'))];
    const r = reconcileTree(tree, [shape('a'), shape('b'), shape('c')]);
    expect(ids(r.paths)).toEqual(['c', 'a', 'b']);
  });

  test('removed shapes leave, empty groups go, a lone shape keeps the group', () => {
    const tree = [G('g1', S('a')), G('g2', S('b'), S('c'))];
    const r = reconcileTree(tree, [shape('b')]);
    expect(r.tree).toEqual([G('g2', S('b'))]);
  });

  test('a new shape joins next to the one below it in the list (inside its group)', () => {
    const tree = [S('x'), G('g', S('a'), S('b'))];
    const r = reconcileTree(tree, [shape('x'), shape('a'), shape('new'), shape('b')]);
    expect(r.tree).toEqual([S('x'), G('g', S('a'), S('new'), S('b'))]);
    expect(ids(r.paths)).toEqual(['x', 'a', 'new', 'b']);
    // At the bottom: before the one above it.
    const r2 = reconcileTree([G('g', S('a'))], [shape('n'), shape('a')]);
    expect(r2.tree).toEqual([G('g', S('n'), S('a'))]);
  });

  test('a shape listed twice in the tree keeps its first place', () => {
    const r = reconcileTree([G('g', S('a'), S('a'))], [shape('a')]);
    expect(r.tree).toEqual([G('g', S('a'))]);
  });
});

describe('group / ungroup / arrange', () => {
  const base = [S('a'), S('b'), G('g', S('c'), S('d')), S('e')];

  test('grouping takes whole top-level items to the topmost one’s place, in order', () => {
    const r = groupItems(base, new Set(['a', 'd']), { name: 'n', id: 'n' })!;
    expect(r.tree).toEqual([S('b'), G('n', S('a'), G('g', S('c'), S('d'))), S('e')]);
    expect(flattenIds(r.tree)).toEqual(['b', 'a', 'c', 'd', 'e']);
  });

  test('ungroup puts the children in the group’s place', () => {
    expect(ungroupItems(base, new Set(['c']))).toEqual([S('a'), S('b'), S('c'), S('d'), S('e')]);
    expect(ungroupItems(base, new Set(['a']))).toBeNull();
  });

  test('arrange moves whole top-level items', () => {
    expect(flattenIds(arrangeItems(base, new Set(['c']), 'front')!)).toEqual(['a', 'b', 'e', 'c', 'd']);
    expect(flattenIds(arrangeItems(base, new Set(['c']), 'back')!)).toEqual(['c', 'd', 'a', 'b', 'e']);
    expect(flattenIds(arrangeItems(base, new Set(['a']), 'forward')!)).toEqual(['b', 'a', 'c', 'd', 'e']);
    expect(arrangeItems(base, new Set(['e']), 'front')).toBeNull();
  });
});

describe('expandToGroups', () => {
  test('a click on one shape of a group selects the whole group', () => {
    const paths = [shape('a'), shape('c'), shape('d'), shape('e')];
    const tree = [S('a'), G('g', S('c'), S('d')), S('e')];
    expect(expandToGroups(tree, paths, [1])).toEqual([1, 2]);
    expect(expandToGroups(tree, paths, [0, 3])).toEqual([0, 3]);
    expect(expandToGroups(undefined, paths, [2])).toEqual([2]);
  });
  test('treeOf: no tree is all top-level shapes', () => {
    expect(treeOf(undefined, [shape('a'), shape('b')])).toEqual([S('a'), S('b')]);
  });
});

describe('clipping masks', () => {
  const C = (id: string, ...children: VectorNode[]): VectorNode => ({ kind: 'group', group: { id, name: id, clip: true }, children });
  test('the topmost item clips the rest; nested clips chain outermost first', () => {
    const info = clipInfo([S('x'), C('c', S('a'), C('d', S('b'), S('k2')), S('k1'))])!;
    expect([...info.clipIds].sort()).toEqual(['k1', 'k2']);
    expect(info.chainOf.get('a')).toEqual(['k1']);
    expect(info.chainOf.get('b')).toEqual(['k1', 'k2']);
    expect(info.chainOf.get('k2')).toEqual(['k1']);
    expect(info.chainOf.has('x')).toBe(false);
    expect(clipInfo([G('g', S('a'))])).toBeNull();
  });
  test('make needs two items and a shape on top; release ungroups', () => {
    const base = [S('a'), G('g', S('b')), S('c')];
    const made = makeClipGroup(base, new Set(['a', 'b', 'c']), 'Clip')!;
    expect(made.tree.length).toBe(1);
    expect(made.tree[0].kind === 'group' && made.tree[0].group.clip).toBe(true);
    expect(makeClipGroup(base, new Set(['a']), 'Clip')).toBeNull();
    expect(makeClipGroup([S('a'), G('g', S('b'))], new Set(['a', 'b']), 'Clip')).toBeNull();
    expect(flattenIds(releaseClipGroups(made.tree, new Set(['a']))!)).toEqual(['a', 'b', 'c']);
    expect(releaseClipGroups(base, new Set(['a']))).toBeNull();
  });
});

describe('isolation scope', () => {
  const tree = [S('x'), G('g', S('a'), G('h', S('b'), S('c')), S('d'))];
  const paths = ['x', 'a', 'b', 'c', 'd'].map((id) => shape(id));
  test('inside a group, clicks select its items (whole subgroups); outside shapes drop', () => {
    expect(expandToUnits(tree, paths, [2], 'g')).toEqual([2, 3]);
    expect(expandToUnits(tree, paths, [1], 'g')).toEqual([1]);
    expect(expandToUnits(tree, paths, [0, 1], 'g')).toEqual([1]);
    expect(expandToUnits(tree, paths, [1])).toEqual([1, 2, 3, 4]); // no scope: the top-level group
  });
  test('the group a double-click enters', () => {
    expect(unitGroupOf(tree, 'b')?.id).toBe('g');
    expect(unitGroupOf(tree, 'b', 'g')?.id).toBe('h');
    expect(unitGroupOf(tree, 'a', 'g')).toBeNull();
    expect(inScope(tree, 'c', 'g')).toBe(true);
    expect(inScope(tree, 'x', 'g')).toBe(false);
  });
  test('grouping inside the scope changes only its items', () => {
    const r = mapScope(tree, 'g', (items) => groupItems(items, new Set(['a', 'd']), { name: 'n', id: 'n' })?.tree ?? null)!;
    expect(r).toEqual([S('x'), G('g', G('h', S('b'), S('c')), G('n', S('a'), S('d')))]);
    expect(mapScope(tree, 'gone', () => [])).toBeNull();
  });
});

describe('moveNode (panel drag)', () => {
  const tree = [S('a'), G('g', S('b'), S('c')), S('d')];
  test('above / below in the stacking order, across groups', () => {
    expect(flattenIds(moveNode(tree, 'a', 'd', 'above')!)).toEqual(['b', 'c', 'd', 'a']);
    expect(flattenIds(moveNode(tree, 'd', 'a', 'below')!)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveNode(tree, 'a', 'c', 'above')).toEqual([G('g', S('b'), S('c'), S('a')), S('d')]);
  });
  test('inside a group goes on top of its items; a group cannot go into itself', () => {
    expect(moveNode(tree, 'd', 'g', 'inside')).toEqual([S('a'), G('g', S('b'), S('c'), S('d'))]);
    expect(moveNode(tree, 'g', 'b', 'above')).toBeNull();
    expect(moveNode(tree, 'a', 'a', 'above')).toBeNull();
    expect(moveNode(tree, 'a', 'd', 'inside')).toBeNull();
  });
});

describe('unitsOf (Transform Each, v0.252.0)', () => {
  const paths = ['a', 'b', 'c', 'd'].map((id) => shape(id));
  const tree: VectorNode[] = [
    { kind: 'shape', id: 'a' },
    { kind: 'group', group: { id: 'g', name: 'G' }, children: [{ kind: 'shape', id: 'b' }, { kind: 'shape', id: 'c' }] },
    { kind: 'shape', id: 'd' },
  ];
  test('a group is one object; loose shapes one each', () => {
    expect(unitsOf(tree, paths, [0, 1, 2, 3])).toEqual([[0], [1, 2], [3]]);
  });
  test('no tree: every shape on its own; symbol instance parts together', () => {
    const sym = [shape('x'), { ...shape('y'), symbol: { id: 's', instance: 'i1' } }, { ...shape('z'), symbol: { id: 's', instance: 'i1' } }] as PathSpec[];
    expect(unitsOf(undefined, sym, [2, 0, 1])).toEqual([[0], [1, 2]]);
  });
  test('inside an isolated group, its members are separate objects', () => {
    expect(unitsOf(tree, paths, [1, 2], 'g')).toEqual([[1], [2]]);
  });
});

describe('groupAbove (Group Select, v0.259.1)', () => {
  const paths = ['a', 'b', 'c', 'd'].map((id) => ({ id, subpaths: [] }) as PathSpec);
  const g = (id: string, children: VectorNode[]): VectorNode => ({ kind: 'group', group: { id, name: id }, children });
  const s = (id: string): VectorNode => ({ kind: 'shape', id });
  // outer( inner(a, b), c ), d
  const tree = [g('outer', [g('inner', [s('a'), s('b')]), s('c')]), s('d')];
  test('one shape → its group → the group around that → none', () => {
    expect(groupAbove(tree, paths, [0])).toEqual([0, 1]);
    expect(groupAbove(tree, paths, [0, 1])).toEqual([0, 1, 2]);
    expect(groupAbove(tree, paths, [0, 1, 2])).toBeNull();
  });
  test('a shape in no group has none', () => {
    expect(groupAbove(tree, paths, [3])).toBeNull();
    expect(groupAbove(undefined, paths, [0])).toBeNull();
  });
});
