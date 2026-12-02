import type { LayerMeta } from '../engine/paint-engine';

/**
 * layer-filter — search & filtering for the Layers panel (Photoshop's filter
 * bar). Deliberately a pure module with no Solid signals in it: the panel owns
 * the state, this owns the rules, and the rules get unit tests.
 *
 * Three independent dimensions, AND-ed together; within each, several picks
 * are OR-ed:
 *   query  — case-insensitive substring of the layer name
 *   kinds  — what the layer IS (paint / text / path / adjustment / group / mask)
 *   attrs  — what has been DONE to it (locked, hidden, clipped, …)
 *
 * So "text + adjustment, locked" reads as *(text or adjustment) and locked* —
 * combining two kinds is common ("show me everything that isn't pixels"),
 * combining two attributes almost never is.
 */

/** What a layer is. `paint` is a plain pixel layer — no text, paths or adjustment. */
export type LayerFilterKind = 'paint' | 'text' | 'path' | 'adjustment' | 'group' | 'mask';

/** What has been done to a layer. */
export type LayerFilterAttr =
  | 'locked'
  | 'hidden'
  | 'clipped'
  | 'alpha-locked'
  | 'masked'
  | 'blended'
  | 'selected';

export interface LayerFilter {
  query: string;
  kinds: LayerFilterKind[];
  attrs: LayerFilterAttr[];
}

export const EMPTY_FILTER: LayerFilter = { query: '', kinds: [], attrs: [] };

/** Labels for the filter menu, in menu order. */
export const KIND_LABELS: Array<{ id: LayerFilterKind; label: string }> = [
  { id: 'paint', label: 'Paint' },
  { id: 'text', label: 'Text' },
  { id: 'path', label: 'Vector path' },
  { id: 'adjustment', label: 'Adjustment' },
  { id: 'group', label: 'Group' },
  { id: 'mask', label: 'Has a mask' },
];

export const ATTR_LABELS: Array<{ id: LayerFilterAttr; label: string }> = [
  { id: 'locked', label: 'Locked' },
  { id: 'hidden', label: 'Hidden' },
  { id: 'clipped', label: 'Clipped' },
  { id: 'alpha-locked', label: 'Alpha locked' },
  { id: 'masked', label: 'Masked' },
  { id: 'blended', label: 'Blend ≠ Normal' },
  { id: 'selected', label: 'Selected' },
];

/** True when the filter would hide anything — a blank query doesn't count. */
export function filterActive(f: LayerFilter): boolean {
  return f.query.trim().length > 0 || f.kinds.length > 0 || f.attrs.length > 0;
}

const isText = (n: LayerMeta): boolean => !!n.texts?.length;
const isPath = (n: LayerMeta): boolean => !!n.paths; // a vector layer, even empty
const isAdjustment = (n: LayerMeta): boolean => !!n.adjustmentKind;
const isGroup = (n: LayerMeta): boolean => n.kind === 'group';

function hasKind(n: LayerMeta, kind: LayerFilterKind): boolean {
  switch (kind) {
    case 'text':
      return isText(n);
    case 'path':
      return isPath(n);
    case 'adjustment':
      return isAdjustment(n);
    case 'group':
      return isGroup(n);
    case 'mask':
      return n.hasMask;
    case 'paint':
      // Plain pixels: everything an object/adjustment layer or a group is not.
      // A mask doesn't change that — a masked paint layer is still paint.
      return !isGroup(n) && !isText(n) && !isPath(n) && !isAdjustment(n);
  }
}

function hasAttr(n: LayerMeta, attr: LayerFilterAttr, selected?: Set<string>): boolean {
  switch (attr) {
    case 'locked':
      return n.locked;
    case 'hidden':
      return !n.visible;
    case 'clipped':
      return n.clipped;
    case 'alpha-locked':
      return n.alphaLock;
    case 'masked':
      return n.hasMask;
    case 'blended':
      return n.blendMode !== 'normal';
    case 'selected':
      return !!selected?.has(n.id);
  }
}

/**
 * Does this one node pass? `selected` is the panel's multi-selection, passed in
 * so this module stays free of panel state.
 */
export function matchesFilter(
  node: LayerMeta,
  f: LayerFilter,
  selected?: Set<string>,
): boolean {
  const q = f.query.trim().toLowerCase();
  if (q && !node.name.toLowerCase().includes(q)) return false;
  if (f.kinds.length && !f.kinds.some((k) => hasKind(node, k))) return false;
  if (f.attrs.length && !f.attrs.some((a) => hasAttr(node, a, selected))) return false;
  return true;
}

/**
 * Filter a layer tree, keeping its shape and stack order.
 *
 * Groups follow the rule an artist expects: a group that matches on its own
 * (its name, or "Group" as a kind) comes through **with all of its contents**,
 * because asking for that group means asking for what's in it. A group that
 * doesn't match itself survives only if some child does, and then shows just
 * those children. Returns the input array unchanged when nothing is filtered,
 * so the panel's reactive list doesn't churn while the filter is empty.
 */
export function filterTree(
  layers: LayerMeta[],
  f: LayerFilter,
  selected?: Set<string>,
): LayerMeta[] {
  if (!filterActive(f)) return layers;
  // Recursive: groups nest, so a match three levels down still has to pull its
  // whole chain of ancestors onto the screen.
  const walk = (nodes: LayerMeta[]): LayerMeta[] => {
    const out: LayerMeta[] = [];
    for (const node of nodes) {
      const self = matchesFilter(node, f, selected);
      if (!node.children) {
        if (self) out.push(node);
        continue;
      }
      if (self) {
        out.push(node);
        continue;
      }
      const kids = walk(node.children);
      if (kids.length) out.push({ ...node, children: kids });
    }
    return out;
  };
  return walk(layers);
}
