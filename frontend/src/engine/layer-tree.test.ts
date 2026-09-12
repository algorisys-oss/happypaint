import { describe, expect, test } from 'bun:test';
import { nodeContains } from './layer-tree';

/**
 * The guard that keeps a nestable group tree a TREE.
 *
 * Groups nest since v0.179.0, which introduced a move that can destroy the
 * document: drop a group into itself (or into one of its own children) and the
 * branch is spliced out of its parent and into a container that is no longer
 * reachable — every layer in it gone, its textures leaked, and no error
 * anywhere. Both the engine's move and the panel's drop resolver refuse those
 * destinations by asking this one question.
 */
describe('nodeContains', () => {
  const tree = {
    id: 'outer',
    children: [
      { id: 'a' },
      { id: 'inner', children: [{ id: 'b' }, { id: 'deep', children: [{ id: 'c' }] }] },
    ],
  };

  test('a node contains itself — you cannot drop a group into itself', () => {
    expect(nodeContains(tree, 'outer')).toBe(true);
  });

  test('finds a direct child', () => {
    expect(nodeContains(tree, 'a')).toBe(true);
    expect(nodeContains(tree, 'inner')).toBe(true);
  });

  test('finds a descendant at any depth', () => {
    expect(nodeContains(tree, 'b')).toBe(true);
    expect(nodeContains(tree, 'deep')).toBe(true);
    expect(nodeContains(tree, 'c')).toBe(true);
  });

  test('a sibling or a stranger is not inside', () => {
    expect(nodeContains(tree, 'elsewhere')).toBe(false);
    expect(nodeContains({ id: 'leaf' }, 'leaf2')).toBe(false);
  });

  test('the top level is inside nothing — a null/undefined parent is always false', () => {
    expect(nodeContains(tree, null)).toBe(false);
    expect(nodeContains(tree, undefined)).toBe(false);
    // Not even for the node itself: "" and null both mean "no parent".
    expect(nodeContains(tree, '')).toBe(false);
  });

  test('a childless node contains only itself', () => {
    expect(nodeContains({ id: 'x' }, 'x')).toBe(true);
    expect(nodeContains({ id: 'x', children: [] }, 'y')).toBe(false);
  });
});
