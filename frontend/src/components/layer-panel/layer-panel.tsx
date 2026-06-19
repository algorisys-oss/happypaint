import type { Component, JSX } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import ArrowDownToLine from 'lucide-solid/icons/arrow-down-to-line';
import BoxSelect from 'lucide-solid/icons/box-select';
import Check from 'lucide-solid/icons/check';
import Contrast from 'lucide-solid/icons/contrast';
import Copy from 'lucide-solid/icons/copy';
import Eraser from 'lucide-solid/icons/eraser';
import Eye from 'lucide-solid/icons/eye';
import EyeOff from 'lucide-solid/icons/eye-off';
import Folder from 'lucide-solid/icons/folder';
import FolderOpen from 'lucide-solid/icons/folder-open';
import FolderPlus from 'lucide-solid/icons/folder-plus';
import GripVertical from 'lucide-solid/icons/grip-vertical';
import Lock from 'lucide-solid/icons/lock';
import LockOpen from 'lucide-solid/icons/lock-open';
import Merge from 'lucide-solid/icons/merge';
import MoreHorizontal from 'lucide-solid/icons/more-horizontal';
import Pencil from 'lucide-solid/icons/pencil';
import Plus from 'lucide-solid/icons/plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import Type from 'lucide-solid/icons/type';
import X from 'lucide-solid/icons/x';
import type { BlendMode } from '../../engine/layer';
import type { LayerMeta } from '../../state/document-store';
import { flashNotice, toggleLayersPanel } from '../../state/ui-store';
import {
  addLayer,
  clearLayer,
  deleteLayer,
  documentState,
  duplicateLayer,
  groupLayer,
  groupLayers,
  layerThumbnail,
  mergeDown,
  moveNodeTo,
  rasterizeTextLayer,
  selectLayerOpaque,
  setActiveLayer,
  setLayerProps,
  toggleClipped,
  toggleAlphaLock,
  toggleInheritAlpha,
  toggleLocked,
  ungroupLayer,
  addMask,
  deleteMask,
  toggleMaskActive,
  toggleMaskEnabled,
  invertMask,
  maskFromSelection,
  selectFromMask,
} from '../../state/document-store';
import { selectionState } from '../../state/selection-store';

/**
 * LayerPanel — layer tree UI (top first; groups indent their children).
 * Metadata only; pixels stay in the engine. Rows expose their actions through
 * a Procreate-style context menu (⋯ button / right-click), reorder via a
 * pointer-drag grip handle, and Procreate-style swipe gestures: swipe a row
 * LEFT for Lock / Duplicate / Delete, swipe RIGHT to multi-select (the header
 * bar then offers Group / Delete). Works with mouse, pen, and touch.
 */

const THUMB_W = 44;
const THUMB_H = 33;
const ICON = 15;
const MENU_W = 184;

/** Alpha-lock glyph — a transparency checkerboard (the universal "alpha" mark,
 * as in Procreate/Krita/Photoshop), clipped to a rounded swatch. */
let alphaIconSeq = 0;
const AlphaLockIcon: Component<{ size?: number }> = (props) => {
  const clip = `alpha-lock-clip-${alphaIconSeq++}`;
  const s = () => props.size ?? 16;
  return (
    <svg width={s()} height={s()} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <rect x="3" y="3" width="18" height="18" rx="3" />
        </clipPath>
      </defs>
      <g clip-path={`url(#${clip})`}>
        <rect x="3" y="3" width="9" height="9" fill="currentColor" />
        <rect x="12" y="12" width="9" height="9" fill="currentColor" />
      </g>
      <rect x="3" y="3" width="18" height="18" rx="3" stroke="currentColor" stroke-width="1.8" />
    </svg>
  );
};

/** Inherit-alpha glyph — the italic "α" mark Krita uses for alpha inheritance. */
const InheritAlphaIcon: Component<{ size?: number }> = (props) => {
  const s = () => props.size ?? 16;
  return (
    <svg width={s()} height={s()} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <text
        x="12"
        y="18.5"
        text-anchor="middle"
        font-size="24"
        font-style="italic"
        font-family="Georgia, 'Times New Roman', serif"
        fill="currentColor"
      >
        α
      </text>
    </svg>
  );
};

/** Blend modes in menu order, with display labels. Shared with the brush panel. */
export const BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'darken', label: 'Darken' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'color-burn', label: 'Color Burn' },
  { id: 'linear-burn', label: 'Linear Burn' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'screen', label: 'Screen' },
  { id: 'color-dodge', label: 'Color Dodge' },
  { id: 'add', label: 'Add (Linear Dodge)' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'hard-light', label: 'Hard Light' },
  { id: 'difference', label: 'Difference' },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'divide', label: 'Divide' },
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'color', label: 'Color' },
  { id: 'luminosity', label: 'Luminosity' },
];

/**
 * Blend modes offered for a *brush* stroke. Same list as layers plus `pigment`
 * (subtractive Kubelka-Munk glaze) — meaningful for painting through, but not a
 * layer compositing mode, so it's kept out of `BLEND_MODES`.
 */
export const BRUSH_BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  ...BLEND_MODES,
  { id: 'pigment', label: 'Pigment Glaze' },
];

// ── Context-menu state (single panel → module-level avoids prop-drilling) ──
const [menu, setMenu] = createSignal<{ node: LayerMeta; x: number; y: number } | null>(null);
const [renaming, setRenaming] = createSignal<string | null>(null);

// ── Drag-to-reorder state ──
type DropTarget = {
  parentId: string | null;
  index: number; // engine order (bottom-to-top) within that container
  rowId: string;
  place: 'above' | 'below' | 'into';
};
const rowEls = new Map<string, HTMLElement>();
const [dragId, setDragId] = createSignal<string | null>(null);
const [dropTarget, setDropTarget] = createSignal<DropTarget | null>(null);

function openMenuAt(node: LayerMeta, x: number, y: number): void {
  // Store the desired top-left; the menu clamps to the viewport after mount.
  setMenu({ node, x, y });
}

/** Display order (top-first) with each row's engine container + index. */
function flatRows(): Array<{
  id: string;
  node: LayerMeta;
  depth: number;
  parentId: string | null;
  engIndex: number;
}> {
  const out: ReturnType<typeof flatRows> = [];
  const top = documentState.layers; // bottom-to-top
  for (let i = top.length - 1; i >= 0; i--) {
    const n = top[i];
    out.push({ id: n.id, node: n, depth: 0, parentId: null, engIndex: i });
    if (n.children) {
      for (let j = n.children.length - 1; j >= 0; j--) {
        const c = n.children[j];
        out.push({ id: c.id, node: c, depth: 1, parentId: n.id, engIndex: j });
      }
    }
  }
  return out;
}

/** Resolve a pointer Y to a drop target, honouring single-level groups. */
function resolveDrop(clientY: number, dragNode: LayerMeta): DropTarget | null {
  const rects = flatRows()
    .map((r) => ({ r, rect: rowEls.get(r.id)?.getBoundingClientRect() }))
    .filter((x): x is { r: ReturnType<typeof flatRows>[number]; rect: DOMRect } => !!x.rect);
  if (!rects.length) return null;

  let hit = rects.find((x) => clientY >= x.rect.top && clientY <= x.rect.bottom);
  if (!hit) hit = clientY < rects[0].rect.top ? rects[0] : rects[rects.length - 1];
  const { r, rect } = hit;
  const frac = (clientY - rect.top) / Math.max(1, rect.height);
  const draggingGroup = dragNode.kind === 'group';

  // Dropping a layer onto a group: top third sits above it, otherwise enter it.
  if (r.node.kind === 'group' && !draggingGroup) {
    if (frac < 0.34) return { parentId: null, index: r.engIndex + 1, rowId: r.id, place: 'above' };
    return { parentId: r.id, index: r.node.children?.length ?? 0, rowId: r.id, place: 'into' };
  }

  const parentId = r.parentId;
  if (draggingGroup && parentId !== null) return null; // groups stay at top level
  // Display is reversed, so "above" (visually higher) is a higher engine index.
  if (frac < 0.5) return { parentId, index: r.engIndex + 1, rowId: r.id, place: 'above' };
  return { parentId, index: r.engIndex, rowId: r.id, place: 'below' };
}

function onDragMove(e: PointerEvent): void {
  const node = findMeta(documentState.layers, dragId());
  if (!node) return;
  setDropTarget(resolveDrop(e.clientY, node));
}

function onDragEnd(): void {
  const t = dropTarget();
  const id = dragId();
  if (id && t) moveNodeTo(id, t.parentId, t.index);
  setDragId(null);
  setDropTarget(null);
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
}

function startDrag(id: string, e: PointerEvent): void {
  e.preventDefault();
  e.stopPropagation();
  setActiveLayer(id);
  setDragId(id);
  setDropTarget(null);
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', onDragEnd);
}

// ── Swipe gestures (Procreate-style) ──
// Swipe a row LEFT to reveal Lock / Duplicate / Delete; swipe RIGHT to add it
// to a multi-select set (header bar offers Group / Delete). Works with finger,
// pen, and mouse. Vertical reorder still lives on the grip handle, so axis
// detection only claims the gesture once it's clearly horizontal.
const ACTIONS_W = 140; // px revealed by a left swipe
const SWIPE_THRESHOLD = 48;
const [selectedIds, setSelectedIds] = createSignal<Set<string>>(new Set());
const [revealedId, setRevealedId] = createSignal<string | null>(null);
const [swipe, setSwipe] = createSignal<{ id: string; dx: number } | null>(null);
let swipeStart: { id: string; x: number; y: number; axis: 'h' | 'v' | null } | null = null;
let justSwiped = false;

function toggleSelected(id: string): void {
  setSelectedIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
}

function clearSelection(): void {
  setSelectedIds(new Set<string>());
}

function onSwipeMove(e: PointerEvent): void {
  if (!swipeStart) return;
  const dx = e.clientX - swipeStart.x;
  const dy = e.clientY - swipeStart.y;
  if (swipeStart.axis === null) {
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) swipeStart.axis = 'h';
    else if (Math.abs(dy) > 10) {
      endSwipeTracking(); // vertical — let the list scroll, not our gesture
      return;
    } else return;
  }
  if (swipeStart.axis === 'h') {
    e.preventDefault();
    setSwipe({ id: swipeStart.id, dx: Math.max(-ACTIONS_W - 24, Math.min(ACTIONS_W + 24, dx)) });
  }
}

function onSwipeUp(): void {
  if (swipeStart?.axis === 'h') {
    const dx = swipe()?.dx ?? 0;
    const id = swipeStart.id;
    justSwiped = true; // suppress the click that follows a horizontal swipe
    if (dx <= -SWIPE_THRESHOLD) {
      setRevealedId(id);
    } else if (dx >= SWIPE_THRESHOLD) {
      toggleSelected(id);
      setRevealedId((r) => (r === id ? null : r));
    } else if (revealedId() === id && dx > 8) {
      setRevealedId(null);
    }
  }
  endSwipeTracking();
}

function endSwipeTracking(): void {
  swipeStart = null;
  setSwipe(null);
  window.removeEventListener('pointermove', onSwipeMove);
  window.removeEventListener('pointerup', onSwipeUp);
  window.removeEventListener('pointercancel', onSwipeUp);
}

function startSwipe(id: string, e: PointerEvent): void {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  if ((e.target as HTMLElement).closest('button, input, select')) return;
  swipeStart = { id, x: e.clientX, y: e.clientY, axis: null };
  window.addEventListener('pointermove', onSwipeMove, { passive: false });
  window.addEventListener('pointerup', onSwipeUp);
  window.addEventListener('pointercancel', onSwipeUp);
}

function groupSelected(): void {
  groupLayers([...selectedIds()]);
  clearSelection();
}

function deleteSelected(): void {
  for (const id of selectedIds()) deleteLayer(id);
  clearSelection();
}

const Thumb: Component<{ id: string }> = (props) => {
  let ref: HTMLCanvasElement | undefined;
  createEffect(() => {
    void documentState.contentVersion; // re-run when pixels change
    const pixels = layerThumbnail(props.id, THUMB_W, THUMB_H);
    const ctx = ref?.getContext('2d');
    if (pixels && ctx) ctx.putImageData(new ImageData(pixels, THUMB_W, THUMB_H), 0, 0);
  });
  // Ctrl/Cmd+click selects the layer's opaque pixels (Krita-style). +Shift adds,
  // +Alt subtracts, +Shift+Alt intersects. A plain click falls through to the
  // row (selects the layer).
  const onClick = (e: MouseEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    e.stopPropagation();
    const mode =
      e.shiftKey && e.altKey
        ? 'intersect'
        : e.altKey
          ? 'subtract'
          : e.shiftKey
            ? 'add'
            : 'replace';
    selectLayerOpaque(props.id, mode);
  };
  return (
    <canvas
      ref={ref}
      class="layer-thumb"
      width={THUMB_W}
      height={THUMB_H}
      title="Ctrl/⌘-click: select layer pixels (+Shift add · +Alt subtract)"
      onClick={onClick}
    />
  );
};

const Row: Component<{ node: LayerMeta; depth: number }> = (props) => {
  const node = () => props.node;
  const isRenaming = () => renaming() === node().id;
  const drop = () => (dropTarget()?.rowId === node().id ? dropTarget() : null);
  const isLayer = () => node().kind === 'layer';
  const selected = () => selectedIds().has(node().id);
  const revealed = () => revealedId() === node().id;

  // Horizontal offset: live finger position while swiping, else the settled
  // reveal position. The row animates back unless a swipe is in progress.
  const tx = () => {
    const s = swipe();
    if (s && s.id === node().id) return s.dx;
    return revealed() ? -ACTIONS_W : 0;
  };

  const commitRename = (value: string) => {
    const name = value.trim();
    if (name) setLayerProps(node().id, { name });
    setRenaming(null);
  };

  return (
    <div
      class="layer-row-wrap"
      classList={{
        'is-active': node().id === documentState.activeLayerId,
        'is-selected': selected(),
      }}
    >
      {/* Action tray revealed by a left swipe (sits behind the sliding row). */}
      <div class="layer-row__tray" aria-hidden={!revealed()}>
        <Show when={isLayer()}>
          <button
            class="layer-row__tray-btn"
            onClick={(e) => {
              e.stopPropagation();
              toggleLocked(node().id);
              setRevealedId(null);
            }}
          >
            {node().locked ? <LockOpen size={ICON} /> : <Lock size={ICON} />}
            {node().locked ? 'Unlock' : 'Lock'}
          </button>
          <button
            class="layer-row__tray-btn"
            onClick={(e) => {
              e.stopPropagation();
              duplicateLayer(node().id);
              setRevealedId(null);
            }}
          >
            <Copy size={ICON} />
            Duplicate
          </button>
        </Show>
        <button
          class="layer-row__tray-btn layer-row__tray-btn--danger"
          onClick={(e) => {
            e.stopPropagation();
            deleteLayer(node().id);
            setRevealedId(null);
          }}
        >
          <Trash2 size={ICON} />
          Delete
        </button>
      </div>

      <div
        ref={(el) => {
          const id = node().id;
          rowEls.set(id, el);
          onCleanup(() => rowEls.delete(id));
        }}
        class="layer-row"
        classList={{
          'is-active': node().id === documentState.activeLayerId,
          'layer-row--group': node().kind === 'group',
          'layer-row--has-mask': node().hasMask,
          'layer-row--locked': node().locked,
          'layer-row--dragging': dragId() === node().id,
          'layer-row--sliding': swipe()?.id === node().id,
          'layer-row--drop-above': drop()?.place === 'above',
          'layer-row--drop-below': drop()?.place === 'below',
          'layer-row--drop-into': drop()?.place === 'into',
        }}
        style={{
          'padding-left': `${0.5 + props.depth * 1.1 + (node().clipped ? 0.9 : 0)}rem`,
          transform: `translateX(${tx()}px)`,
        }}
        onPointerDown={(e) => startSwipe(node().id, e)}
        onClick={() => {
          if (justSwiped) {
            justSwiped = false;
            return;
          }
          if (revealed()) {
            setRevealedId(null);
            return;
          }
          setRevealedId(null);
          setActiveLayer(node().id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setActiveLayer(node().id);
          openMenuAt(node(), e.clientX, e.clientY);
        }}
      >
        <button
          class="button button--icon button--bare layer-row__grip"
          data-tip="Drag to reorder"
          aria-label="Drag to reorder"
          onPointerDown={(e) => startDrag(node().id, e)}
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical size={ICON} />
        </button>
        <button
          class="button button--icon button--bare"
          data-tip={node().visible ? 'Hide' : 'Show'}
          aria-label={node().visible ? 'Hide' : 'Show'}
          onClick={(e) => {
            e.stopPropagation();
            setLayerProps(node().id, { visible: !node().visible });
          }}
        >
          {node().visible ? <Eye size={ICON} /> : <EyeOff size={ICON} />}
        </button>
        <Show when={isLayer()} fallback={<Folder size={20} class="layer-row__folder" />}>
          <span class="layer-row__thumb-wrap">
            <Thumb id={node().id} />
            <Show when={node().texts?.length}>
              <span class="layer-row__text-badge" title="Text layer (editable)">
                T
              </span>
            </Show>
          </span>
        </Show>
        <Show
          when={!isRenaming()}
          fallback={
            <input
              class="layer-row__name-input"
              value={node().name}
              ref={(el) => queueMicrotask(() => el.select())}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') commitRename(e.currentTarget.value);
                else if (e.key === 'Escape') setRenaming(null);
              }}
              onBlur={(e) => commitRename(e.currentTarget.value)}
            />
          }
        >
          <span
            class="layer-row__name"
            title={node().name}
            onDblClick={(e) => {
              e.stopPropagation();
              setRenaming(node().id);
            }}
          >
            <Show when={node().clipped}>
              <ArrowDownToLine size={11} class="layer-row__clip-mark" />
            </Show>
            <Show when={node().locked}>
              <Lock size={11} class="layer-row__lock-mark" />
            </Show>
            {node().name}
          </span>
        </Show>
        <Show when={isLayer()}>
          <button
            class="button button--icon button--bare layer-row__toggle"
            classList={{ 'is-on': node().inheritAlpha }}
            title={
              node().inheritAlpha
                ? 'Inherit alpha: on — clipped to the layers below (click to release)'
                : 'Inherit alpha — show only where the layers below are opaque'
            }
            aria-label="Inherit alpha"
            aria-pressed={node().inheritAlpha}
            onClick={(e) => {
              e.stopPropagation();
              toggleInheritAlpha(node().id);
            }}
          >
            <InheritAlphaIcon size={15} />
          </button>
          <button
            class="button button--icon button--bare layer-row__toggle"
            classList={{ 'is-on': node().alphaLock }}
            title={
              node().alphaLock
                ? 'Alpha lock: on — paint recolours only existing pixels (click to release)'
                : 'Alpha lock — paint recolours only existing pixels, never changing the layer’s shape'
            }
            aria-label="Alpha lock"
            aria-pressed={node().alphaLock}
            onClick={(e) => {
              e.stopPropagation();
              toggleAlphaLock(node().id);
            }}
          >
            <AlphaLockIcon size={15} />
          </button>
          <Show when={node().hasMask}>
            <button
              class="button button--icon button--bare layer-row__toggle layer-row__toggle--always"
              classList={{ 'is-on': node().maskActive }}
              title={
                node().maskActive
                  ? 'Editing the mask — click to edit the layer'
                  : 'Layer has a mask — click to edit it (paint black to hide, white to reveal)'
              }
              aria-label="Edit mask"
              aria-pressed={node().maskActive}
              onClick={(e) => {
                e.stopPropagation();
                toggleMaskActive(node().id);
              }}
            >
              <Contrast size={15} />
            </button>
          </Show>
        </Show>
        <Show when={selected()}>
          <span class="layer-row__check" aria-label="Selected">
            <Check size={13} />
          </span>
        </Show>
        <button
          class="button button--icon button--bare layer-row__menu-btn"
          data-tip="Layer options"
          aria-label="Layer options"
          onClick={(e) => {
            e.stopPropagation();
            // Read the rect BEFORE setActiveLayer: selecting re-emits layer
            // metadata, which recreates the rows via <For> and detaches this
            // button — a detached element's getBoundingClientRect() is all zeros.
            const r = e.currentTarget.getBoundingClientRect();
            openMenuAt(node(), r.right - MENU_W, r.bottom + 4);
            setActiveLayer(node().id);
          }}
        >
          <MoreHorizontal size={ICON} />
        </button>
      </div>
    </div>
  );
};

const MenuItem: Component<{
  icon: JSX.Element;
  label: string;
  danger?: boolean;
  onSelect: () => void;
}> = (props) => (
  <button
    class="layer-menu__item"
    classList={{ 'layer-menu__item--danger': props.danger }}
    onClick={() => {
      props.onSelect();
      setMenu(null);
    }}
  >
    {props.icon}
    {props.label}
  </button>
);

const LayerMenu: Component = () => {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') setMenu(null);
  };
  window.addEventListener('keydown', onKey);
  onCleanup(() => window.removeEventListener('keydown', onKey));

  return (
    <Portal>
      <Show when={menu()}>
        {(m) => {
          const node = () => m().node;
          let el: HTMLDivElement | undefined;
          // Position imperatively after mount so the offsets are always valid
          // numbers; clamp with the menu's measured size so it never overflows.
          createEffect(() => {
            const { x, y } = m();
            if (!el) return;
            const w = el.offsetWidth || MENU_W;
            const h = el.offsetHeight;
            el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
            el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - h - 8))}px`;
          });
          return (
            <div
              class="layer-menu__backdrop"
              onClick={() => setMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(null);
              }}
            >
              <div
                ref={el}
                class="layer-menu"
                style={{ width: `${MENU_W}px` }}
                onClick={(e) => e.stopPropagation()}
              >
                <MenuItem
                  icon={<Pencil size={ICON} />}
                  label="Rename"
                  onSelect={() => setRenaming(node().id)}
                />
                <Show when={node().kind === 'layer'}>
                  <MenuItem
                    icon={node().locked ? <LockOpen size={ICON} /> : <Lock size={ICON} />}
                    label={node().locked ? 'Unlock' : 'Lock'}
                    onSelect={() => toggleLocked(node().id)}
                  />
                  <MenuItem
                    icon={<Copy size={ICON} />}
                    label="Duplicate"
                    onSelect={() => duplicateLayer(node().id)}
                  />
                  <MenuItem
                    icon={<BoxSelect size={ICON} />}
                    label="Select pixels"
                    onSelect={() => selectLayerOpaque(node().id, 'replace')}
                  />
                  <Show when={node().texts?.length}>
                    <MenuItem
                      icon={<Type size={ICON} />}
                      label="Convert to paint layer"
                      onSelect={() => rasterizeTextLayer(node().id)}
                    />
                  </Show>
                  <MenuItem
                    icon={<Merge size={ICON} />}
                    label="Merge down"
                    onSelect={() => {
                      if (node().texts?.length) flashNotice('Text layer rasterized on merge');
                      mergeDown(node().id);
                    }}
                  />
                  <MenuItem
                    icon={<ArrowDownToLine size={ICON} />}
                    label={node().clipped ? 'Release clipping mask' : 'Clipping mask'}
                    onSelect={() => toggleClipped(node().id)}
                  />
                  <MenuItem
                    icon={<AlphaLockIcon size={ICON} />}
                    label={node().alphaLock ? 'Release alpha lock' : 'Alpha lock'}
                    onSelect={() => toggleAlphaLock(node().id)}
                  />
                  <MenuItem
                    icon={<InheritAlphaIcon size={ICON} />}
                    label={node().inheritAlpha ? 'Release inherit alpha' : 'Inherit alpha'}
                    onSelect={() => toggleInheritAlpha(node().id)}
                  />
                  <Show when={!node().hasMask}>
                    <MenuItem
                      icon={<Contrast size={ICON} />}
                      label="Add mask"
                      onSelect={() => addMask(node().id)}
                    />
                  </Show>
                  <Show when={selectionState.active}>
                    <MenuItem
                      icon={<Contrast size={ICON} />}
                      label="Mask from selection"
                      onSelect={() => maskFromSelection(node().id)}
                    />
                  </Show>
                  <Show when={node().hasMask}>
                    <MenuItem
                      icon={<BoxSelect size={ICON} />}
                      label="Selection from mask"
                      onSelect={() => selectFromMask(node().id)}
                    />
                    <MenuItem
                      icon={<Contrast size={ICON} />}
                      label={node().maskActive ? 'Edit layer' : 'Edit mask'}
                      onSelect={() => toggleMaskActive(node().id)}
                    />
                    <MenuItem
                      icon={<Contrast size={ICON} />}
                      label="Invert mask"
                      onSelect={() => invertMask(node().id)}
                    />
                    <MenuItem
                      icon={<Contrast size={ICON} />}
                      label={node().maskEnabled ? 'Disable mask' : 'Enable mask'}
                      onSelect={() => toggleMaskEnabled(node().id)}
                    />
                    <MenuItem
                      icon={<Trash2 size={ICON} />}
                      label="Delete mask"
                      onSelect={() => deleteMask(node().id)}
                    />
                  </Show>
                  <MenuItem
                    icon={<FolderPlus size={ICON} />}
                    label="Group"
                    onSelect={() => groupLayer(node().id)}
                  />
                </Show>
                <Show when={node().kind === 'group'}>
                  <MenuItem
                    icon={<FolderOpen size={ICON} />}
                    label="Ungroup"
                    onSelect={() => ungroupLayer(node().id)}
                  />
                </Show>
                <div class="layer-menu__sep" />
                <Show when={node().kind === 'layer'}>
                  <MenuItem
                    icon={<Eraser size={ICON} />}
                    label="Clear"
                    danger
                    onSelect={() => clearLayer(node().id)}
                  />
                </Show>
                <MenuItem
                  icon={<Trash2 size={ICON} />}
                  label={node().kind === 'group' ? 'Delete group' : 'Delete'}
                  danger
                  onSelect={() => deleteLayer(node().id)}
                />
              </div>
            </div>
          );
        }}
      </Show>
    </Portal>
  );
};

function findMeta(nodes: LayerMeta[], id: string | null): LayerMeta | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = n.children?.find((c) => c.id === id);
    if (hit) return hit;
  }
  return undefined;
}

const LayerPanel: Component = () => {
  const active = () => findMeta(documentState.layers, documentState.activeLayerId);
  // Top first at every level.
  const reversedTop = () => [...documentState.layers].reverse();

  return (
    <aside class="layer-panel" aria-label="Layers">
      <header class="layer-panel__header">
        <span>Layers</span>
        <div class="layer-panel__header-actions">
          <button class="button button--icon" data-tip="Add layer" aria-label="Add layer" onClick={() => addLayer()}>
            <Plus size={ICON} />
          </button>
          <button
            class="button button--icon"
            data-tip="Close panel"
            aria-label="Close layers panel"
            onClick={() => toggleLayersPanel()}
          >
            <X size={ICON} />
          </button>
        </div>
      </header>

      <Show when={selectedIds().size > 0}>
        <div class="layer-panel__multibar">
          <span class="layer-panel__multibar-count">{selectedIds().size} selected</span>
          <button
            class="button button--small"
            disabled={selectedIds().size < 2}
            data-tip="Group selected layers"
            onClick={() => groupSelected()}
          >
            <FolderPlus size={ICON} />
            Group
          </button>
          <button
            class="button button--small button--danger"
            data-tip="Delete selected layers"
            onClick={() => deleteSelected()}
          >
            <Trash2 size={ICON} />
            Delete
          </button>
          <button class="button button--small button--ghost" onClick={() => clearSelection()}>
            Cancel
          </button>
        </div>
      </Show>

      <div class="layer-panel__list" classList={{ 'is-dragging': dragId() !== null }}>
        <For each={reversedTop()}>
          {(node) => (
            <>
              <Row node={node} depth={0} />
              <Show when={node.children}>
                <For each={[...node.children!].reverse()}>
                  {(child) => <Row node={child} depth={1} />}
                </For>
              </Show>
            </>
          )}
        </For>
      </div>

      <Show when={active()}>
        {(node) => (
          <footer class="layer-panel__detail">
            <label class="layer-panel__control" data-tip="Opacity">
              Opacity
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(node().opacity * 100)}
                onInput={(e) =>
                  setLayerProps(node().id, { opacity: Number(e.currentTarget.value) / 100 })
                }
              />
            </label>
            <label class="layer-panel__control" data-tip="Blend mode (overlay renders as normal for now)">
              Blend
              <select
                value={node().blendMode}
                onChange={(e) =>
                  setLayerProps(node().id, { blendMode: e.currentTarget.value as BlendMode })
                }
              >
                <For each={BLEND_MODES}>{(m) => <option value={m.id}>{m.label}</option>}</For>
              </select>
            </label>
          </footer>
        )}
      </Show>

      <LayerMenu />
    </aside>
  );
};

export default LayerPanel;
