/**
 * layer-tree — pure walks over the layer tree, with no GL and no Solid.
 *
 * Groups nest (v0.179.0), so "is this node inside that one?" stopped being a
 * one-line parent check and became a real question — and it is asked in two
 * places over two different node types: the engine's `LayerNode` (every move
 * has to refuse a group dropped into its own subtree, which would cut that
 * branch out of the document and leak its textures) and the panel's `LayerMeta`
 * (the same rows must not be offered as drop targets in the first place).
 *
 * Both types are `{ id, children? }` and nothing else matters here, so the walk
 * is written once, structurally, and tested without a canvas.
 */

/** The shape both `LayerNode` and `LayerMeta` already have. */
export interface TreeNodeLike {
  id: string;
  children?: readonly TreeNodeLike[];
}

/**
 * True ⇒ `id` is `node` itself, or sits anywhere inside it.
 *
 * A null/undefined `id` means "the top level", which is inside nothing.
 */
export function nodeContains(node: TreeNodeLike, id: string | null | undefined): boolean {
  if (!id) return false;
  if (node.id === id) return true;
  return (node.children ?? []).some((child) => nodeContains(child, id));
}
