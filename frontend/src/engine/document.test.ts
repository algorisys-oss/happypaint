import { describe, expect, test } from 'bun:test';
import { flattenPaintLayers } from './document';
import type { Layer, LayerGroup, LayerNode } from './layer';

/**
 * `flattenPaintLayers` is the engine's answer to "which layers actually hold
 * pixels?" — it decides what gets destroyed on close, counted against the
 * never-delete-the-last-layer rule, serialized, resized and scaled. It walked
 * exactly one level while groups were single-level; with nesting (v0.179.0) a
 * layer two deep would have been invisible to every one of those, which is a
 * leak at best and a silently dropped layer at worst.
 *
 * The nodes here are the structural shape only — no GL context is created, so
 * the cast is the point rather than a shortcut.
 */
const leaf = (id: string): Layer => ({ id, kind: 'layer', name: id }) as unknown as Layer;
const grp = (id: string, children: LayerNode[]): LayerGroup =>
  ({ id, kind: 'group', name: id, children }) as unknown as LayerGroup;

describe('flattenPaintLayers', () => {
  test('returns plain layers as they are, bottom-to-top', () => {
    expect(flattenPaintLayers([leaf('a'), leaf('b')]).map((l) => l.id)).toEqual(['a', 'b']);
  });

  test('descends into a group', () => {
    const tree = [leaf('bg'), grp('g', [leaf('a'), leaf('b')])];
    expect(flattenPaintLayers(tree).map((l) => l.id)).toEqual(['bg', 'a', 'b']);
  });

  test('descends into nested groups, depth-first, and keeps stack order', () => {
    const tree = [
      leaf('bg'),
      grp('outer', [grp('inner', [leaf('a'), leaf('b')]), leaf('c')]),
      leaf('top'),
    ];
    expect(flattenPaintLayers(tree).map((l) => l.id)).toEqual(['bg', 'a', 'b', 'c', 'top']);
  });

  test('an empty group contributes nothing', () => {
    expect(flattenPaintLayers([grp('g', [grp('h', [])])]).map((l) => l.id)).toEqual([]);
  });
});
