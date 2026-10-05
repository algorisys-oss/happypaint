import { describe, expect, test } from 'bun:test';
import type { LayerMeta } from '../engine/paint-engine';
import { findLayerMeta } from './document-store';

// The layer panel's footer (opacity, blend, bevel) and its drag-to-reorder both
// resolve the node through this. A two-level lookup used to stand in for it
// there and lost every layer two groups deep (artist round 24).
const node = (id: string, children?: LayerMeta[]) =>
  ({ id, name: id, kind: children ? 'group' : 'layer', children }) as LayerMeta;

describe('findLayerMeta', () => {
  const tree = [
    node('bg'),
    node('outer', [node('mid'), node('inner', [node('deep'), node('deeper', [node('deepest')])])]),
  ];

  test('finds nodes at every depth', () => {
    for (const id of ['bg', 'outer', 'mid', 'inner', 'deep', 'deeper', 'deepest']) {
      expect(findLayerMeta(id, tree)?.id).toBe(id);
    }
  });

  test('null for an unknown id', () => {
    expect(findLayerMeta('nope', tree)).toBeNull();
  });
});
