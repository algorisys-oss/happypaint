import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { canMergeAsVectors, mergeNotice, mergeVectorSpecs, type MergeLook } from './merge-vectors';
import { flattenIds, reconcileTree, type VectorNode } from './vector-tree';

const shape = (id: string, extra: Partial<PathSpec> = {}): PathSpec => ({ subpaths: [], id, ...extra } as PathSpec);
const S = (id: string): VectorNode => ({ kind: 'shape', id });
const G = (id: string, ...children: VectorNode[]): VectorNode => ({ kind: 'group', group: { id, name: id }, children });
const plain = (over: Partial<MergeLook> = {}): MergeLook => ({
  kind: 'layer', visible: true, opacity: 1, blendMode: 'normal', clipped: false, paths: [], ...over,
});

describe('canMergeAsVectors', () => {
  test('two plain vector layers keep their shapes', () => {
    expect(canMergeAsVectors(plain(), plain())).toBe(true);
  });

  test('anything that changes how the upper shapes would look rasterizes', () => {
    const cases: Partial<MergeLook>[] = [
      { paths: undefined }, // a paint layer
      { texts: [{}] }, // a text layer
      { opacity: 0.5 },
      { blendMode: 'multiply' },
      { visible: false },
      { clipped: true },
      { maskTexture: {} },
      { blendIf: {} },
      { vectorMask: {} },
      { knockout: 'shallow' },
      { metallic: 0.4 },
      { inheritAlpha: true },
      { overflow: {} },
      { filters: [{}] },
      { styles: {} },
      { adjustmentKind: 'levels' },
    ];
    for (const c of cases) {
      expect(canMergeAsVectors(plain(c), plain())).toBe(false);
      expect(canMergeAsVectors(plain(), plain(c))).toBe(false);
    }
  });
});

describe('mergeVectorSpecs', () => {
  test('the upper layer\'s shapes go on top, in order, groups kept', () => {
    const lower = { paths: [shape('a'), shape('b')], vectorTree: [S('a'), G('g1', S('b'))] };
    const upper = { paths: [shape('c'), shape('d')], vectorTree: [G('g2', S('c'), S('d'))] };
    const r = mergeVectorSpecs(lower, upper);
    expect(r.paths.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(flattenIds(r.tree)).toEqual(['a', 'b', 'c', 'd']);
    expect(r.tree.map((n) => (n.kind === 'group' ? n.group.id : n.id))).toEqual(['a', 'g1', 'g2']);
    expect(r.idMap.size).toBe(0);
    // The engine's reconcile keeps that order.
    const rec = reconcileTree(r.tree, r.paths);
    expect(rec.paths.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('layers without trees merge as top-level shapes', () => {
    const r = mergeVectorSpecs({ paths: [shape('a')] }, { paths: [shape('b')] });
    expect(r.paths.map((p) => p.id)).toEqual(['a', 'b']);
    expect(r.tree).toEqual([S('a'), S('b')]);
  });

  test('a duplicate merged into its original: colliding ids are renamed, references follow', () => {
    let n = 0;
    const fresh = () => `n${++n}`;
    const conn = shape('k', { connector: { route: 'straight', from: { id: 'a', sub: 0, seg: 0, t: 0 }, to: { id: 'b', sub: 0, seg: 1, t: 0.5 } } });
    const label = shape('L', { labelFor: 'k' });
    const layer = { paths: [shape('a'), shape('b'), conn, label], vectorTree: [S('a'), G('g', S('b')), S('k'), S('L')] };
    const r = mergeVectorSpecs(layer, structuredClone(layer), fresh);
    const ids = r.paths.map((p) => p.id!);
    expect(new Set(ids).size).toBe(ids.length); // all unique
    const up = r.paths.slice(4);
    const m = (id: string) => r.idMap.get(id)!;
    expect(up.map((p) => p.id)).toEqual([m('a'), m('b'), m('k'), m('L')]);
    expect(up[2].connector!.from!.id).toBe(m('a'));
    expect(up[2].connector!.to!.id).toBe(m('b'));
    expect(up[3].labelFor).toBe(m('k'));
    // The lower layer is untouched, and its group id stays; the copy's group is renamed.
    expect(r.paths[2].connector!.from!.id).toBe('a');
    const groups = r.tree.filter((x) => x.kind === 'group').map((x) => (x as { group: { id: string } }).group.id);
    expect(groups[0]).toBe('g');
    expect(groups[1]).not.toBe('g');
    expect(flattenIds(r.tree)).toEqual(ids);
  });

  test('does not change its inputs', () => {
    const lower = { paths: [shape('a')] };
    const upper = { paths: [shape('a')] };
    const before = JSON.stringify([lower, upper]);
    mergeVectorSpecs(lower, upper);
    expect(JSON.stringify([lower, upper])).toBe(before);
  });
});

describe('mergeNotice', () => {
  test('says what happened, whichever layer was the object layer', () => {
    expect(mergeNotice({ vectors: true, rasterizes: [], bakes: false })).toBe('Merged: the shapes stay editable');
    expect(mergeNotice({ vectors: false, rasterizes: ['vector'], bakes: false })).toBe('Vector layer rasterized on merge');
    expect(mergeNotice({ vectors: false, rasterizes: ['text'], bakes: false })).toBe('Text layer rasterized on merge');
    expect(mergeNotice({ vectors: false, rasterizes: ['text', 'vector'], bakes: false })).toBe('Text and vector layers rasterized on merge');
    expect(mergeNotice({ vectors: false, rasterizes: ['vector', 'vector'], bakes: false })).toBe('Vector layer rasterized on merge');
    expect(mergeNotice({ vectors: false, rasterizes: [], bakes: true })).toBe('Adjustment baked into the layer below');
    expect(mergeNotice({ vectors: false, rasterizes: [], bakes: false })).toBeNull();
  });
});
