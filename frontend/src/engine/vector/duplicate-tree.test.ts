import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { duplicateTree } from './duplicate-tree';
import type { VectorNode } from './vector-tree';

const sh = (id: string, extra: Partial<PathSpec> = {}): PathSpec => ({ id, subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 1, y: 1, kind: 'corner' }] }], ...extra });
const ids = () => {
  let n = 0;
  return () => `n${++n}`;
};
const S = (id: string): VectorNode => ({ kind: 'shape', id });

describe('duplicateTree', () => {
  test('a group copied whole is a new group with the same options', () => {
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'g', name: 'Blend 1', blend: { spacing: 'steps', steps: 3, distance: 20, spine: 'c' } }, children: [S('a'), S('b'), S('c')] }];
    const d = duplicateTree(tree, [sh('a'), sh('b'), sh('c')], ids());
    expect(d.tree.length).toBe(1);
    const g = d.tree[0];
    expect(g.kind).toBe('group');
    if (g.kind !== 'group') return;
    expect(g.group.id).not.toBe('g');
    expect(g.group.name).toBe('Blend 1');
    expect(g.children.map((c) => (c.kind === 'shape' ? c.id : ''))).toEqual(d.specs.map((s) => s.id));
    // The spine names the copied spine.
    expect(g.group.blend?.spine).toBe(d.specs[2].id);
    expect(d.specs.every((s) => !['a', 'b', 'c'].includes(s.id!))).toBe(true);
  });

  test("made shapes inside a copied group are marked for the new group", () => {
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'r', name: 'Repeat 1', repeat: { kind: 'radial', count: 3, radius: 9, cols: 3, rows: 3, gapX: 0, gapY: 0, offset: 0, angle: 0 } }, children: [S('a'), S('r~r1~0'), S('r~r2~0')] }];
    const d = duplicateTree(tree, [sh('a', { effects: [{ kind: 'repeat', frame: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } }] }), sh('r~r1~0', { repeatCopy: { repeat: 'r' } }), sh('r~r2~0', { repeatCopy: { repeat: 'r' } })], ids());
    const g = d.tree[0];
    if (g.kind !== 'group') throw new Error('no group');
    expect(d.specs[1].repeatCopy?.repeat).toBe(g.group.id);
    // The source keeps its frame: it is still in a repeat.
    expect(d.specs[0].effects?.[0].kind).toBe('repeat');
  });

  test('a shape copied without the rest of its group goes in at the top, plain', () => {
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'r', name: 'R', repeat: { kind: 'mirror', count: 2, radius: 0, cols: 1, rows: 2, gapX: 0, gapY: 0, offset: 0, angle: 0 } }, children: [S('a'), S('r~r1~0')] }];
    const d = duplicateTree(tree, [sh('a', { effects: [{ kind: 'repeat', frame: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } }] }), sh('r~r1~0', { repeatCopy: { repeat: 'r' } })].slice(1), ids());
    expect(d.tree).toEqual([{ kind: 'shape', id: d.specs[0].id! }]);
    expect(d.specs[0].repeatCopy).toBeUndefined();
    const e = duplicateTree(tree, [sh('a', { effects: [{ kind: 'repeat', frame: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } }] })], ids());
    expect(e.specs[0].effects).toBeUndefined();
  });

  test('nested: an inner group copied whole inside an outer one copied in part', () => {
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'o', name: 'O' }, children: [S('x'), { kind: 'group', group: { id: 'i', name: 'I', clip: true }, children: [S('a'), S('b')] }] }];
    const d = duplicateTree(tree, [sh('a'), sh('b')], ids());
    expect(d.tree.length).toBe(1);
    const g = d.tree[0];
    expect(g.kind === 'group' && g.group.name === 'I' && g.group.clip).toBe(true);
  });

  test('copies from elsewhere (no tree, unknown ids): fresh ids at the top, no marks', () => {
    const d = duplicateTree(undefined, [sh('q', { blendStep: { blend: 'zz' } }), sh('q')], ids());
    expect(d.specs.length).toBe(2);
    expect(new Set(d.specs.map((s) => s.id)).size).toBe(2);
    expect(d.specs[0].blendStep).toBeUndefined();
    expect(d.tree.length).toBe(2);
  });
});
