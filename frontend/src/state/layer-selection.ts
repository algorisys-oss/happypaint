import { createSignal } from 'solid-js';
import type { LayerMeta } from '../engine/paint-engine';
import { documentState } from './document-store';

/**
 * layer-selection — the set of layers picked out in the Layers panel.
 *
 * This started life as a signal inside `layer-panel.tsx`, which was right while
 * only the panel acted on it. The Move tool transforms the whole selection now,
 * so the canvas needs it too: the selection is document state, not panel state.
 *
 * It holds ids only — never nodes — so a layer that vanishes (deleted, merged,
 * grouped) simply stops resolving instead of leaving a stale object behind.
 */

const [selectedLayerIds, setSelectedLayerIds] = createSignal<Set<string>>(new Set());
/** Last row picked without Shift — where a Shift-click range starts from. */
const [selectionAnchor, setSelectionAnchor] = createSignal<string | null>(null);

export { selectedLayerIds, setSelectedLayerIds, selectionAnchor, setSelectionAnchor };

export function toggleLayerSelected(id: string): void {
  setSelectedLayerIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
}

export function clearLayerSelection(): void {
  setSelectedLayerIds(new Set<string>());
  setSelectionAnchor(null);
}

/**
 * Layers a transform should move, in engine order, or `[]` to mean "just the
 * active layer" — the caller's existing single-layer behaviour.
 *
 * The Move tool can only touch pixels it is allowed to touch, so hidden and
 * locked layers drop out, and so do groups (their children carry the pixels; a
 * group is only a container). Selecting a group therefore transforms what is
 * inside it, which is what the folder looks like it means.
 *
 * Returns `[]` — not the active layer — when the selection holds nothing
 * eligible, so the caller can fall back deliberately rather than by accident.
 */
export function transformableIds(
  layers: LayerMeta[],
  selected: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  const walk = (nodes: LayerMeta[], inSelectedGroup: boolean): void => {
    for (const n of nodes) {
      const picked = inSelectedGroup || selected.has(n.id);
      if (n.kind === 'group') {
        walk(n.children ?? [], picked);
        continue;
      }
      if (picked && n.visible && !n.locked) out.push(n.id);
    }
  };
  walk(layers, false);
  return out;
}

/** The current selection resolved to transformable layer ids. */
export function selectedTransformableIds(): string[] {
  return transformableIds(documentState.layers, selectedLayerIds());
}
