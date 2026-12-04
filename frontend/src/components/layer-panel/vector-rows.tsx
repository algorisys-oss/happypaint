import { type Component, createSignal, For, Show } from 'solid-js';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import Folder from 'lucide-solid/icons/folder';
import Crop from 'lucide-solid/icons/crop';
import Eye from 'lucide-solid/icons/eye';
import EyeOff from 'lucide-solid/icons/eye-off';
import Lock from 'lucide-solid/icons/lock';
import LockOpen from 'lucide-solid/icons/lock-open';
import GripVertical from 'lucide-solid/icons/grip-vertical';
import type { LayerMeta } from '../../engine/paint-engine';
import type { PathSpec } from '../../engine/stroke/bezier-path';
import { clipInfo, flattenIds, treeOf, type VectorNode } from '../../engine/vector/vector-tree';
import { moveVectorNode, renameVectorGroup, setActiveLayer, setShapeFlags, setVectorGroupFlags } from '../../state/document-store';
import { setTool } from '../../state/tool-store';
import { liveVectorSelection, setVectorSelection, vectorSelection } from '../../state/vector-selection-store';

/**
 * vector-rows — a vector layer's groups and shapes under its row in the
 * Layers panel (v0.236.0, docs/vector-layers-panel-spec.md). Top first, as
 * layers are. A click selects the shape (or the group's shapes) with Select
 * Shape; Shift-click adds or removes; double-click a group's name to rename
 * it.
 */

/** Vector layers whose shapes are listed (UI state only, not saved). */
const [openLayers, setOpenLayers] = createSignal<ReadonlySet<string>>(new Set());
/** Groups folded shut (open by default). */
const [foldedGroups, setFoldedGroups] = createSignal<ReadonlySet<string>>(new Set());

export const shapesOpen = (layerId: string): boolean => openLayers().has(layerId);
export function toggleShapesOpen(layerId: string): void {
  const next = new Set(openLayers());
  if (!next.delete(layerId)) next.add(layerId);
  setOpenLayers(next);
}
const toggleFold = (groupId: string) => {
  const next = new Set(foldedGroups());
  if (!next.delete(groupId)) next.add(groupId);
  setFoldedGroups(next);
};

/** What a shape is called in the list. */
export function shapeLabel(spec: PathSpec | undefined): string {
  if (!spec) return 'Path';
  if (spec.symbol) return spec.symbol.name;
  if (spec.subpaths.length > 1) return 'Compound Path';
  return 'Path';
}

const swatch = (spec: PathSpec | undefined): string => {
  const c = spec?.fill?.color ?? spec?.stroke?.color;
  return c ? `rgb(${c.map((v) => Math.round(v * 255)).join(',')})` : 'transparent';
};

export const VectorRows: Component<{ node: LayerMeta; depth: number }> = (props) => {
  const paths = () => props.node.paths ?? [];
  const tree = () => treeOf(props.node.vectorTree, paths());
  const indexOf = () => new Map(paths().map((p, i) => [p.id ?? '', i]));
  const clips = () => clipInfo(props.node.vectorTree);
  const selected = (): ReadonlySet<number> => {
    void vectorSelection(); // track
    return new Set(liveVectorSelection(props.node.id, paths().length));
  };
  const [renaming, setRenaming] = createSignal<string | null>(null);
  // Drag to reorder (v0.239.6): drop on a row's upper / lower part to put the
  // dragged item above / below it; on a group's middle to put it inside.
  const [dragKey, setDragKey] = createSignal<string | null>(null);
  const [dropAt, setDropAt] = createSignal<{ key: string; where: 'above' | 'below' | 'inside' } | null>(null);
  const whereAt = (clientY: number, el: Element, isGroup: boolean): 'above' | 'below' | 'inside' => {
    const r = el.getBoundingClientRect();
    const f = (clientY - r.top) / Math.max(1, r.height);
    if (isGroup && f > 0.3 && f < 0.7) return 'inside';
    return f < 0.5 ? 'above' : 'below';
  };
  const whereOn = (e: DragEvent, isGroup: boolean) => whereAt(e.clientY, e.currentTarget as Element, isGroup);
  /**
   * The grip: the same reorder with pointer events, so a finger or a pen on a
   * touch screen can do it (native drag-and-drop is mouse-only there). The
   * row under the pointer is found with elementFromPoint.
   */
  const gripDown = (key: string) => (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget as HTMLElement;
    grip.setPointerCapture?.(e.pointerId);
    setDragKey(key);
    const hit = (ev: PointerEvent) => {
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-vector-key]');
      const k = row?.getAttribute('data-vector-key');
      if (!row || !k || k === key) return null;
      return { key: k, where: whereAt(ev.clientY, row, row.getAttribute('data-vector-group') === '1') };
    };
    const move = (ev: PointerEvent) => setDropAt(hit(ev));
    const up = (ev: PointerEvent) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', cancel);
      const d = hit(ev);
      setDragKey(null);
      setDropAt(null);
      if (d) moveVectorNode(props.node.id, key, d.key, d.where);
    };
    const cancel = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', cancel);
      setDragKey(null);
      setDropAt(null);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', cancel);
  };
  const Grip: Component<{ k: string }> = (gp) => (
    <span class="layer-row__grip vector-rows__grip" data-testid="vector-row-grip" title="Drag to restack" onPointerDown={gripDown(gp.k)} onClick={(e) => e.stopPropagation()}>
      <GripVertical size={12} />
    </span>
  );
  const dragProps = (key: string, isGroup: boolean) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      setDragKey(key);
      e.dataTransfer?.setData('text/plain', key);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    },
    onDragOver: (e: DragEvent) => {
      if (!dragKey() || dragKey() === key) return;
      e.preventDefault();
      setDropAt({ key, where: whereOn(e, isGroup) });
    },
    onDragLeave: () => setDropAt((d) => (d?.key === key ? null : d)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const from = dragKey();
      const where = whereOn(e, isGroup);
      setDragKey(null);
      setDropAt(null);
      if (from && from !== key) moveVectorNode(props.node.id, from, key, where);
    },
    onDragEnd: () => {
      setDragKey(null);
      setDropAt(null);
    },
  });
  const dropClass = (key: string) => {
    const d = dropAt();
    return d?.key === key ? `is-drop-${d.where}` : '';
  };

  const pick = (ids: string[], shift: boolean) => {
    const idx = ids.map((id) => indexOf().get(id)).filter((i): i is number => i !== undefined);
    if (!idx.length) return;
    setActiveLayer(props.node.id);
    setTool('vselect');
    const cur = selected();
    let next: number[];
    if (shift) {
      const all = idx.every((i) => cur.has(i));
      next = all ? [...cur].filter((i) => !idx.includes(i)) : [...new Set([...cur, ...idx])];
    } else next = idx;
    setVectorSelection(props.node.id, next.sort((a, b) => a - b));
  };

  const Rows: Component<{ nodes: VectorNode[]; depth: number }> = (p) => (
    <For each={[...p.nodes].reverse()}>
      {(n) => {
        if (n.kind === 'shape') {
          const spec = () => paths()[indexOf().get(n.id) ?? -1];
          const on = () => selected().has(indexOf().get(n.id) ?? -1);
          const isClip = () => !!clips()?.clipIds.has(n.id);
          return (
            <div class={`vector-rows__row ${dropClass(n.id)}`} classList={{ 'is-selected': on() }} style={{ 'padding-left': `${p.depth * 0.9}rem` }} data-testid="vector-row" data-vector-key={n.id} {...dragProps(n.id, false)}>
              <Grip k={n.id} />
              <span class="layer-row__twirl-spacer" aria-hidden="true" />
              <button
                class="button button--icon button--bare"
                data-testid="vector-row-shape-eye"
                aria-label={spec()?.hidden ? 'Show the shape' : 'Hide the shape'}
                title={spec()?.hidden ? 'Show the shape' : 'Hide the shape'}
                onClick={() => setShapeFlags(props.node.id, n.id, { hidden: !spec()?.hidden })}
              >
                {spec()?.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
              <button
                class="button button--icon button--bare"
                data-testid="vector-row-shape-lock"
                aria-label={spec()?.locked ? 'Unlock the shape' : 'Lock the shape'}
                title={spec()?.locked ? 'Unlock the shape' : 'Lock the shape (not selectable on the canvas)'}
                onClick={() => setShapeFlags(props.node.id, n.id, { locked: !spec()?.locked })}
              >
                {spec()?.locked ? <Lock size={12} /> : <LockOpen size={12} />}
              </button>
              <button class="vector-rows__name" data-testid="vector-row-shape" title="Select this shape (Shift: add / remove)" onClick={(e) => pick([n.id], e.shiftKey)}>
                <span class="vector-rows__swatch" style={{ background: swatch(spec()) }} />
                {shapeLabel(spec())}
                <Show when={isClip()}>
                  <span class="vector-rows__note">(clip)</span>
                </Show>
              </button>
            </div>
          );
        }
        const ids = () => flattenIds(n.children);
        const on = () => {
          const s = selected();
          return ids().length > 0 && ids().every((id) => s.has(indexOf().get(id) ?? -1));
        };
        const folded = () => foldedGroups().has(n.group.id);
        return (
          <>
            <div class={`vector-rows__row ${dropClass(n.group.id)}`} classList={{ 'is-selected': on() }} style={{ 'padding-left': `${p.depth * 0.9}rem` }} data-testid="vector-row" data-vector-key={n.group.id} data-vector-group="1" {...dragProps(n.group.id, true)}>
              <Grip k={n.group.id} />
              <button
                class="button button--icon button--bare layer-row__twirl"
                aria-label={folded() ? 'Expand group' : 'Collapse group'}
                aria-expanded={!folded()}
                onClick={() => toggleFold(n.group.id)}
              >
                {folded() ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </button>
              <button
                class="button button--icon button--bare"
                data-testid="vector-row-group-eye"
                aria-label={n.group.hidden ? 'Show the group' : 'Hide the group'}
                title={n.group.hidden ? 'Show the group' : 'Hide the group'}
                onClick={() => setVectorGroupFlags(props.node.id, n.group.id, { hidden: !n.group.hidden })}
              >
                {n.group.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
              <button
                class="button button--icon button--bare"
                data-testid="vector-row-group-lock"
                aria-label={n.group.locked ? 'Unlock the group' : 'Lock the group'}
                title={n.group.locked ? 'Unlock the group (selectable on the canvas)' : 'Lock the group (not selectable on the canvas)'}
                onClick={() => setVectorGroupFlags(props.node.id, n.group.id, { locked: !n.group.locked })}
              >
                {n.group.locked ? <Lock size={12} /> : <LockOpen size={12} />}
              </button>
              <Show
                when={renaming() === n.group.id}
                fallback={
                  <button
                    class="vector-rows__name"
                    data-testid="vector-row-group"
                    title="Select the group (Shift: add / remove) · double-click to rename"
                    onClick={(e) => pick(ids(), e.shiftKey)}
                    onDblClick={() => setRenaming(n.group.id)}
                  >
                    {n.group.clip ? <Crop size={12} /> : <Folder size={12} />} {n.group.name}
                  </button>
                }
              >
                <input
                  class="vector-rows__rename"
                  data-testid="vector-row-rename"
                  value={n.group.name}
                  ref={(el) => queueMicrotask(() => (el.focus(), el.select()))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const name = e.currentTarget.value;
                      setRenaming(null); // first: the input's blur must not rename again
                      renameVectorGroup(props.node.id, n.group.id, name);
                    } else if (e.key === 'Escape') setRenaming(null);
                    e.stopPropagation();
                  }}
                  onBlur={(e) => {
                    if (renaming() === n.group.id) renameVectorGroup(props.node.id, n.group.id, e.currentTarget.value);
                    setRenaming(null);
                  }}
                />
              </Show>
            </div>
            <Show when={!folded()}>
              <Rows nodes={n.children} depth={p.depth + 1} />
            </Show>
          </>
        );
      }}
    </For>
  );

  return (
    <div class="vector-rows" data-testid="vector-rows" style={{ 'padding-left': `${1.6 + props.depth * 1.1}rem` }}>
      <Show when={paths().length} fallback={<div class="vector-rows__empty">No shapes yet</div>}>
        <Rows nodes={tree()} depth={0} />
      </Show>
    </div>
  );
};
