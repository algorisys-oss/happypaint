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
        // A hidden group hides everything in it, whatever the children's own
        // flags say: moving them would change pixels nobody can see (N8).
        if (n.visible) walk(n.children ?? [], picked);
        continue;
      }
      if (picked && n.visible && !n.locked) out.push(n.id);
    }
  };
  walk(layers, false);
  return out;
}

/**
 * The layers a whole-layer command (Align, …) acts on: the multi-selection, or
 * the active layer when nothing is multi-selected — the Move tool's rule. A
 * plain tap on a row makes that layer active without selecting it, so without
 * the fallback a tablet user (no Ctrl/Shift-click) could never reach these
 * commands (artist round 28).
 */
export function subjectIds(
  layers: LayerMeta[],
  selected: ReadonlySet<string>,
  activeId: string | null,
): string[] {
  const ids = selected.size || !activeId ? selected : new Set([activeId]);
  return transformableIds(layers, ids);
}

/**
 * What the Move tool lifts: the multi-selection, else the active layer — and an
 * active GROUP means its children. Grouping clears the selection and makes the
 * new group active, so resolving only the selection left a fresh group
 * unmovable (artist round 34).
 */
export function selectedTransformableIds(): string[] {
  return subjectIds(documentState.layers, selectedLayerIds(), documentState.activeLayerId);
}
