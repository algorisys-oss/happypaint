/**
 * tree-snapshot — freeze a layer tree's SHAPE for a walk that yields.
 *
 * Autosave walks the layer tree and yields to the main thread every few ms
 * (v0.205.0), so the artist can keep drawing. Layer ops (delete, move, group,
 * merge) `splice` the live arrays in place, so an iterator over them could skip
 * a layer or read one twice (review follow-up N1, 2026-11-11). A snapshot
 * copies every children array — nodes stay the same objects, so metadata reads
 * stay current — and `sameTree` tells the save afterwards whether the shape it
 * walked is still the document's. Node identity, not id, is compared: a reload
 * frees every texture and mints new nodes under the old ids, and pixels read
 * from those freed textures come back transparent.
 */

export interface TreeNode {
  id: string;
  kind?: string;
  children?: TreeNode[];
}

/** A node plus the children array it had when the snapshot was taken. */
export interface SnapNode<N extends TreeNode> {
  node: N;
  children: SnapNode<N>[] | null;
}

export interface TreeSnapshot<N extends TreeNode> {
  /** The top-level nodes as they were; walk `children` here, not `node.children`. */
  root: SnapNode<N>[];
}

const isGroupNode = (n: TreeNode): boolean => n.kind === 'group';

function snap<N extends TreeNode>(nodes: N[]): SnapNode<N>[] {
  return nodes.map((node) => ({
    node,
    children: isGroupNode(node) ? snap((node.children ?? []) as N[]) : null,
  }));
}

export function snapshotTree<N extends TreeNode>(nodes: N[]): TreeSnapshot<N> {
  return { root: snap(nodes) };
}

function same<N extends TreeNode>(s: SnapNode<N>[], live: TreeNode[]): boolean {
  if (s.length !== live.length) return false;
  for (let i = 0; i < s.length; i++) {
    const node = live[i];
    if (s[i].node !== node) return false;
    const kids = s[i].children;
    if (kids && !same(kids, node.children ?? [])) return false;
  }
  return true;
}

/** True when `live` still has exactly the snapshot's nodes, in its places. */
export function sameTree<N extends TreeNode>(snapshot: TreeSnapshot<N>, live: TreeNode[]): boolean {
  return same(snapshot.root, live);
}
