import { describe, expect, test } from 'bun:test';
import { sameTree, type SnapNode, snapshotTree, type TreeNode } from './tree-snapshot';

const leaf = (id: string): TreeNode => ({ id });
const group = (id: string, children: TreeNode[]): TreeNode => ({ id, kind: 'group', children });

/** Walk a snapshot the way serializeLayers does, yielding between nodes. */
async function walkIds(nodes: SnapNode<TreeNode>[], between: () => void): Promise<string[]> {
  const out: string[] = [];
  const walk = async (s: SnapNode<TreeNode>) => {
    out.push(s.node.id);
    between();
    await Promise.resolve();
    for (const c of s.children ?? []) await walk(c);
  };
  for (const n of nodes) await walk(n);
  return out;
}

describe('snapshotTree: a walk is immune to splices on the live tree', () => {
  test('deleting an earlier layer mid-walk does not skip a later one', async () => {
    const live = [leaf('A'), leaf('B'), leaf('C'), leaf('D')];
    const snap = snapshotTree(live);
    let step = 0;
    const ids = await walkIds(snap.root, () => {
      if (++step === 3) live.splice(0, 1); // delete A while the walk is on C
    });
    expect(ids).toEqual(['A', 'B', 'C', 'D']);
  });

  test('a move inside a group mid-walk neither skips nor repeats', async () => {
    const kids = [leaf('a'), leaf('b'), leaf('c')];
    const live = [group('G', kids)];
    const snap = snapshotTree(live);
    let step = 0;
    const ids = await walkIds(snap.root, () => {
      if (++step === 2) kids.splice(0, 0, ...kids.splice(2, 1)); // c to the top
    });
    expect(ids).toEqual(['G', 'a', 'b', 'c']);
  });
});

describe('sameTree: did the structure change while the save ran?', () => {
  test('an untouched tree matches', () => {
    const live = [leaf('A'), group('G', [leaf('b')])];
    expect(sameTree(snapshotTree(live), live)).toBe(true);
  });

  test('metadata edits do not count as a structure change', () => {
    const a = leaf('A');
    const live = [a];
    const snap = snapshotTree(live);
    (a as { name?: string }).name = 'renamed';
    expect(sameTree(snap, live)).toBe(true);
  });

  test('delete, insert and reorder at the top level are caught', () => {
    const mk = () => [leaf('A'), leaf('B')];
    let live = mk();
    let snap = snapshotTree(live);
    live.splice(0, 1);
    expect(sameTree(snap, live)).toBe(false);
    live = mk();
    snap = snapshotTree(live);
    live.push(leaf('C'));
    expect(sameTree(snap, live)).toBe(false);
    live = mk();
    snap = snapshotTree(live);
    live.reverse();
    expect(sameTree(snap, live)).toBe(false);
  });

  test('a change inside a group is caught', () => {
    const kids = [leaf('a'), leaf('b')];
    const live = [group('G', kids)];
    const snap = snapshotTree(live);
    kids.pop();
    expect(sameTree(snap, live)).toBe(false);
  });

  test('a reload that rebuilds nodes under the same ids is caught', () => {
    // loadLayers / restoreLayers free every texture and mint new node objects
    // with the old ids — a save that read the freed textures must not land.
    const live = [leaf('A')];
    const snap = snapshotTree(live);
    live[0] = leaf('A');
    expect(sameTree(snap, live)).toBe(false);
  });

  test('grouping (a node moved under a new group) is caught', () => {
    const a = leaf('A');
    const live: TreeNode[] = [a, leaf('B')];
    const snap = snapshotTree(live);
    live.splice(0, 1, group('G', [a]));
    expect(sameTree(snap, live)).toBe(false);
  });
});
