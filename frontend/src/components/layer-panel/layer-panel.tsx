import { ArtboardRows } from './artboard-rows';
import { LockBadge } from '../licence-dialog/lock-badge';
import { shapesOpen, toggleShapesOpen, VectorRows } from './vector-rows';
import { createOutlines } from '../../state/text-outlines-action';
import type { Component, JSX } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import ArrowDownToLine from 'lucide-solid/icons/arrow-down-to-line';
import BoxSelect from 'lucide-solid/icons/square-dashed';
import Check from 'lucide-solid/icons/check';
import ClipboardCopy from 'lucide-solid/icons/clipboard-copy';
import ClipboardPaste from 'lucide-solid/icons/clipboard-paste';
import Contrast from 'lucide-solid/icons/contrast';
import CopyPlus from 'lucide-solid/icons/copy-plus';
import CopyMinus from 'lucide-solid/icons/copy-minus';
import Blend from 'lucide-solid/icons/blend';
import Sparkles from 'lucide-solid/icons/sparkles';
import Copy from 'lucide-solid/icons/copy';
import Eraser from 'lucide-solid/icons/eraser';
import Eye from 'lucide-solid/icons/eye';
import ChevronUp from 'lucide-solid/icons/chevron-up';
import SlidersHorizontal from 'lucide-solid/icons/sliders-horizontal';
import EyeOff from 'lucide-solid/icons/eye-off';
import Folder from 'lucide-solid/icons/folder';
import FolderOpen from 'lucide-solid/icons/folder-open';
import FolderPlus from 'lucide-solid/icons/folder-plus';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Ban from 'lucide-solid/icons/ban';
import GripVertical from 'lucide-solid/icons/grip-vertical';
import Lock from 'lucide-solid/icons/lock';
import LockOpen from 'lucide-solid/icons/lock-open';
import Merge from 'lucide-solid/icons/merge';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import MoreHorizontal from 'lucide-solid/icons/ellipsis';
import TriangleAlert from 'lucide-solid/icons/triangle-alert';
import { addFontFromFile, firstFamily } from '../../state/text-store';
import Pencil from 'lucide-solid/icons/pencil';
import Layers from 'lucide-solid/icons/layers';
import Plus from 'lucide-solid/icons/plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import Type from 'lucide-solid/icons/type';
import Spline from 'lucide-solid/icons/spline';
import SquareDashed from 'lucide-solid/icons/square-dashed';
import Search from 'lucide-solid/icons/search';
import Filter from 'lucide-solid/icons/funnel';
import X from 'lucide-solid/icons/x';
import type { LayerMeta } from '../../state/document-store';
import { flashNotice, isCompact, toggleLayersPanel } from '../../state/ui-store';
import {
  addLayer,
  createVectorLayer,
  clearLayer,
  deleteLayer,
  documentState,
  duplicateLayer,
  groupLayer,
  groupLayers,
  requestLayerThumbnail,
  mergeDown,
  moveNodeTo,
  moveNodesTo,
  batchHistory,
  rasterizePathLayer,
  setSmartFilters,
  bakeSmartFilters,
  bakeLayerStyles,
  setLayerStyles,
  rasterizeTextLayer,
  selectLayerOpaque,
  setActiveLayer,
  setLayerProps,
  commitLayerProps,
  setGroupCollapsed,
  setLayerColor,
  toggleClipped,
  toggleAlphaLock,
  toggleMetallic,
  setLayerMetallic,
  clearBevel,
  hasRelief,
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
  createAdjustmentLayer,
  createFillLayer,
  stampVisible,
  flattenImage,
  findLayerMeta,
} from '../../state/document-store';
import { selectionState } from '../../state/selection-store';
import {
  clearLayerSelection as clearSelection,
  selectedLayerIds as selectedIds,
  selectionAnchor as anchorId,
  setSelectedLayerIds as setSelectedIds,
  setSelectionAnchor as setAnchorId,
  toggleLayerSelected as toggleSelected,
} from '../../state/layer-selection';
import {
  ATTR_LABELS,
  EMPTY_FILTER,
  KIND_LABELS,
  filterActive,
  filterTree,
  type LayerFilter,
  type LayerFilterAttr,
  type LayerFilterKind,
} from '../../state/layer-filter';
import { setPathMenuAt } from '../../state/path-ops-store';
import { clipboardNode, copyLayer, pasteClipboard, pasteImageFromSystem, pasteSource } from '../../state/clipboard-store';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { applyPanelDrop, FLOAT_RESIZE, panelDropPreview, panelFloat, panelSizeStyle, placement, resizeFloatingPanel, setDockPreview, setPanelFloat, setPlacement, toggleDockCollapsed } from '../../state/dock-store';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { createFloatDrag } from '../../utils/float-drag';
import { fitThumb } from '../../utils/thumb-fit';
import { LAYER_COLOR_SWATCHES, layerColorCss } from './layer-colors';
import type { LayerColor } from '../../engine/layer';
import { nodeContains } from '../../engine/layer-tree';
import { ADJUSTMENT_LABELS, ADJUSTMENT_SECTIONS, adjustmentSectionOf, adjustmentsState, editSmartFilter, startAdjustment } from '../../state/adjustments-store';
import { gradientState } from '../../state/gradient-store';
import { backgroundHex, currentHex } from '../../state/color-store';
import { toolState } from '../../state/tool-store';
import { hasActiveStyles, hasStyles } from '../../engine/styles/layer-styles';
import { canStyle, copyLayerStyle, openLayerStyle, pasteLayerStyle, styleClipboard } from '../../state/layer-style-store';
import { revealColorPanel, revealPropertiesPanel } from '../../state/reveal-color-panel';
import { defaultEnds, fillParamsFromTool } from '../../utils/gradient-fill';
import { drawFillThumb } from '../color-picker/gradient-preview';
import { defaultParams, isFillKind } from '../../engine/adjustments/adjustment-renderer';
import { hexToRgb01 } from '../../engine/color/color';
import type { SmartFilter } from '../../engine/layer';
import CategoryMenu, { type MenuSection, adjustmentSections } from '../adjustments/adjustment-menu';
import { ADJUSTMENT_LAYERS, FILL_LAYERS } from '../properties-panel/adjustment-editor';


/**
 * LayerPanel — layer tree UI (top first; groups indent their children).
 * Metadata only; pixels stay in the engine. Rows expose their actions through
 * a Procreate-style context menu (⋯ button / right-click), reorder via a
 * pointer-drag grip handle, and Procreate-style swipe gestures: swipe a row
 * LEFT for Lock / Duplicate / Delete. Works with mouse, pen, and touch.
 *
 * Several rows can be selected at once — swipe RIGHT (touch), or Ctrl/⌘-click
 * to toggle and Shift-click to extend a range (desktop). The bar above the
 * list then acts on the whole set: group, merge, duplicate, lock, hide,
 * delete; dragging any selected row's grip reorders them together. Each of
 * those is ONE undo step, not one per layer (`batchHistory`).
 */

/** Thumbnail box. The layer is fitted inside it at the DOCUMENT's aspect
 *  ratio (`fitThumb`) — a portrait canvas stretched into this landscape box
 *  otherwise. Every layer of a document gets the same size, so rows stay
 *  aligned. */
const THUMB_W = 44;
const THUMB_H = 33;
const thumbSize = () => fitThumb(THUMB_W, THUMB_H, documentState.docWidth, documentState.docHeight);
const ICON = 15;
const MENU_W = 184;

/** The adjustment-layer menu, under the same section names as the Adjustments
 *  menu (empty sections dropped: the Render generators are not layer kinds). */
const ADJUSTMENT_LAYER_SECTIONS = ADJUSTMENT_SECTIONS.map((s) => ({
  title: s.title,
  entries: ADJUSTMENT_LAYERS.filter((a) => adjustmentSectionOf(a.kind) === s.title),
})).filter((s) => s.entries.length > 0);

/**
 * A Gradient fill layer above the active layer, from the Gradient tool's
 * current shape, stops and Reverse, spanning the canvas (`defaultEnds`). The
 * Colour panel opens on it, since that is where its stops are edited.
 */
/** A Solid Color fill layer in the foreground colour; Properties opens on it. */
export function addSolidFillLayer(): void {
  if (createFillLayer('solid-fill', { fillColor: hexToRgb01(currentHex()) })) revealPropertiesPanel();
}

/** A Pattern fill layer (Checker, in the foreground / background colours);
 *  Properties opens on it to pick a pattern or import an image. */
export function addPatternFillLayer(): void {
  const params = { ...defaultParams('pattern-fill'), patternColorA: hexToRgb01(currentHex()), patternColorB: hexToRgb01(backgroundHex()) };
  if (createFillLayer('pattern-fill', params)) revealPropertiesPanel();
}

export function addGradientFillLayer(): void {
  const shape = gradientState.shape;
  const params = {
    ...fillParamsFromTool(
      { shape, stops: gradientState.stops, reverse: toolState.gradientReverse },
      currentHex(), backgroundHex(), { x: 0, y: 0 }, { x: 0, y: 0 }, { width: 1, height: 1 },
    ),
    ...defaultEnds(shape),
  };
  if (createFillLayer('gradient-fill', params)) revealColorPanel();
}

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

import { BLEND_MODES, BRUSH_BLEND_MODES, GROUP_BLEND_MODES } from './blend-modes';
import { BlendModePicker } from './blend-mode-picker';
export { BLEND_MODES, BRUSH_BLEND_MODES, GROUP_BLEND_MODES };

// Async Clipboard read (paste an image straight off the system clipboard) is
// only offered where the browser supports it — notably touch-only iPadOS
// Safari, which has no Cmd+V. We can't peek the clipboard's contents without
// prompting, so the menu item attempts the read on click and falls back to the
// file picker if it holds no image.
const clipboardReadSupported =
  typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';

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

/**
 * Pick a font file for a drawing's missing font (R5): it is added under that
 * text's exact family, so the text finds it.
 */
function pickFontFor(family: string): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.ttf,.otf,.woff,.woff2,font/*';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    const added = await addFontFromFile(f, family);
    flashNotice(added ? `Added “${firstFamily(family)}”. The text can be edited now.` : 'That file could not be read as a font.');
  };
  input.click();
}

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
  const real = documentState.layers; // bottom-to-top, the engine's own order
  const shown = visibleLayers(); // the same tree with filtered-out rows removed
  // `engIndex` has to stay an index into the REAL container — it's what a drop
  // is converted into — so it's looked up by id rather than taken from the
  // filtered array's position. Identical arrays when no filter is active.
  const indexIn = (id: string, siblings: LayerMeta[]) => siblings.findIndex((n) => n.id === id);
  // Groups nest, so this walks rather than iterating two fixed levels; `real`
  // descends in step with `shown` so every depth indexes its own container.
  const walk = (
    nodes: LayerMeta[],
    realSiblings: LayerMeta[],
    depth: number,
    parentId: string | null,
  ): void => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      out.push({ id: n.id, node: n, depth, parentId, engIndex: indexIn(n.id, realSiblings) });
      // A collapsed group's children are not on screen, so they are not rows:
      // range selection, drop resolution and the multi-select bar all read this,
      // and every one of them would otherwise act on layers the artist can't see.
      if (n.children && !isCollapsed(n)) {
        walk(n.children, realSiblings.find((x) => x.id === n.id)?.children ?? [], depth + 1, n.id);
      }
    }
  };
  walk(shown, real, 0, null);
  return out;
}



/** Resolve a pointer Y to a drop target. Groups nest, so the only forbidden
 *  destination is the dragged group's own subtree. */
function resolveDrop(clientY: number, dragNode: LayerMeta): DropTarget | null {
  const rects = flatRows()
    .map((r) => ({ r, rect: rowEls.get(r.id)?.getBoundingClientRect() }))
    .filter((x): x is { r: ReturnType<typeof flatRows>[number]; rect: DOMRect } => !!x.rect);
  if (!rects.length) return null;

  let hit = rects.find((x) => clientY >= x.rect.top && clientY <= x.rect.bottom);
  if (!hit) hit = clientY < rects[0].rect.top ? rects[0] : rects[rects.length - 1];
  const { r, rect } = hit;
  const frac = (clientY - rect.top) / Math.max(1, rect.height);

  // Dropping onto a group: top third sits above it, otherwise enter it — for a
  // group too, which is how a group ends up inside another group.
  if (r.node.kind === 'group' && !nodeContains(dragNode, r.node.id)) {
    if (frac < 0.34) {
      return { parentId: r.parentId, index: r.engIndex + 1, rowId: r.id, place: 'above' };
    }
    return { parentId: r.id, index: r.node.children?.length ?? 0, rowId: r.id, place: 'into' };
  }

  const parentId = r.parentId;
  if (nodeContains(dragNode, parentId)) return null; // never into its own subtree
  // Display is reversed, so "above" (visually higher) is a higher engine index.
  if (frac < 0.5) return { parentId, index: r.engIndex + 1, rowId: r.id, place: 'above' };
  return { parentId, index: r.engIndex, rowId: r.id, place: 'below' };
}

function onDragMove(e: PointerEvent): void {
  const id = dragId();
  const node = id ? findLayerMeta(id) : null;
  if (!node) return;
  setDropTarget(resolveDrop(e.clientY, node));
}

function onDragEnd(): void {
  const t = dropTarget();
  const id = dragId();
  if (id && t) {
    // Dragging a row that's part of the selection carries the whole set, so
    // several layers reorder in one gesture (and one undo step). Grabbing a row
    // outside it moves that row alone — without dropping the set, which would
    // retract the action bar and shift every row mid-drag.
    const ids = selectedIds().has(id) ? selectedRows().map((r) => r.id) : [id];
    if (ids.length > 1) moveNodesTo(ids, t.parentId, t.index);
    else moveNodeTo(id, t.parentId, t.index);
  }
  setDragId(null);
  setDropTarget(null);
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragEnd);
}

function startDrag(id: string, e: PointerEvent): void {
  // A drop position is meaningless in a filtered list — the row above may not
  // be the layer above. Photoshop disables reorder while filtering too.
  if (isFiltering()) return;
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

// ── Search & filter (Photoshop's layer filter bar) ──
// The rules live in state/layer-filter.ts; the panel only holds the state and
// draws the controls. Everything downstream — the rendered list, `flatRows`,
// range selection, drop targets, the multi-select bar — reads the FILTERED
// tree, so nothing can act on a layer the artist can't see.
const [filterBar, setFilterBar] = createSignal(false);
const [filterQuery, setFilterQuery] = createSignal('');
const [filterKinds, setFilterKinds] = createSignal<LayerFilterKind[]>([]);
const [filterAttrs, setFilterAttrs] = createSignal<LayerFilterAttr[]>([]);
const [filterMenu, setFilterMenu] = createSignal(false);

const layerFilter = (): LayerFilter => ({
  query: filterQuery(),
  kinds: filterKinds(),
  attrs: filterAttrs(),
});
const isFiltering = () => filterActive(layerFilter());
const filterCount = () => filterKinds().length + filterAttrs().length;

/** The tree as the panel shows it — filtered, or the real one when it isn't. */
const visibleLayers = (): LayerMeta[] =>
  filterTree(documentState.layers, layerFilter(), selectedIds());

function clearFilter(): void {
  setFilterQuery(EMPTY_FILTER.query);
  setFilterKinds([]);
  setFilterAttrs([]);
  setFilterMenu(false);
}

function toggleKind(k: LayerFilterKind): void {
  setFilterKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
}

function toggleAttr(a: LayerFilterAttr): void {
  setFilterAttrs((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
}
/**
 * Group collapse. The flag itself lives on the group (persisted with the
 * document — see `engine/label-meta.ts`); this is only the rule for *honouring*
 * it, which has one exception: while the filter bar is narrowing the list, a
 * collapsed group opens anyway. Otherwise a search would report "no layers
 * match" for a layer that matched perfectly and was simply folded away, which
 * is the same doorway problem rounds 10-12 kept turning up.
 */
const isCollapsed = (node: LayerMeta): boolean => !!node.collapsed && !isFiltering();

function toggleCollapsed(id: string, collapsed: boolean): void {
  setGroupCollapsed(id, collapsed);
}

const [revealedId, setRevealedId] = createSignal<string | null>(null);
const [swipe, setSwipe] = createSignal<{ id: string; dx: number } | null>(null);
let swipeStart: {
  id: string;
  x: number;
  y: number;
  axis: 'h' | 'v' | null;
  revealed0: boolean; // was this row's action tray already open when the swipe began?
} | null = null;
let justSwiped = false;


/**
 * Click selection (desktop): a plain click replaces the set, Ctrl/⌘-click
 * toggles one row, Shift-click extends from the anchor — the last row picked
 * without Shift. Ranges run over the DISPLAYED order, so a range across a
 * group takes the group and its children, exactly as it looks.
 *
 * Ctrl/⌘-click on the *thumbnail* still selects the layer's pixels; that
 * handler stops the event before it reaches the row.
 */
function selectRangeTo(id: string): void {
  const rows = flatRows();
  const from = anchorId() ?? documentState.activeLayerId ?? id;
  const a = rows.findIndex((r) => r.id === from);
  const b = rows.findIndex((r) => r.id === id);
  if (a < 0 || b < 0) {
    toggleSelected(id);
    return;
  }
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  setSelectedIds(new Set(rows.slice(lo, hi + 1).map((r) => r.id)));
}

function onRowClick(id: string, e: MouseEvent): void {
  if (e.shiftKey) {
    selectRangeTo(id);
  } else if (e.ctrlKey || e.metaKey) {
    // The active row already reads as "current", so the FIRST Ctrl-click
    // extends from it — otherwise clicking A then Ctrl-clicking B leaves a set
    // holding B alone, which is not what either app or artist means by it.
    const active = documentState.activeLayerId;
    if (selectedIds().size === 0 && active && active !== id) setSelectedIds(new Set([active, id]));
    else toggleSelected(id);
    setAnchorId(id);
  } else {
    clearSelection();
    setAnchorId(id);
  }
  setActiveLayer(id);
}

// ── Multi-selection actions (the bar above the list) ──
// Every one of these is several engine calls but a single thing the artist
// did, so they run inside `batchHistory` — one undo brings it all back.

/** Selected rows in display order (top-first); ids that vanished drop out. */
function selectedRows(): ReturnType<typeof flatRows> {
  const ids = selectedIds();
  return flatRows().filter((r) => ids.has(r.id));
}

/** Just the paint layers of the selection — groups can't be locked. */
function selectedLayerRows(): ReturnType<typeof flatRows> {
  return selectedRows().filter((r) => r.node.kind === 'layer');
}

/**
 * The selection as a mergeable set, top-first, or null: ≥2 paint layers, and
 * every one below the top must have pixels to receive (an adjustment layer
 * has none). They need not be next to each other — `mergeSelected` gathers
 * them first (field request 2026-11-12: select Layer 1 and Layer 3, merge,
 * Layer 2 untouched).
 */
function mergeableRun(): ReturnType<typeof flatRows> | null {
  const picked = selectedRows();
  if (picked.length < 2) return null;
  if (picked.some((r) => r.node.kind !== 'layer')) return null;
  if (picked.slice(1).some((r) => r.node.adjustmentKind)) return null;
  return picked;
}

/** Are these rows (top-first) already one unbroken run in one container? */
function isStackedRun(run: ReturnType<typeof flatRows>): boolean {
  const rows = flatRows();
  const first = rows.indexOf(run[0]);
  return run.every((r, i) => r.parentId === run[0].parentId && rows[first + i] === r);
}

const allSelectedLocked = () => {
  const rows = selectedLayerRows();
  return rows.length > 0 && rows.every((r) => r.node.locked);
};

const allSelectedHidden = () => {
  const rows = selectedRows();
  return rows.length > 0 && rows.every((r) => !r.node.visible);
};

function duplicateSelected(): void {
  // Groups included (v0.179.0) — but not a row already travelling inside a
  // selected group at any depth, or it would be copied twice.
  const byId = new Map(flatRows().map((r) => [r.id, r]));
  const insideSelection = (parentId: string | null): boolean => {
    for (let p = parentId; p; p = byId.get(p)?.parentId ?? null) {
      if (selectedIds().has(p)) return true;
    }
    return false;
  };
  const rows = selectedRows().filter((r) => !insideSelection(r.parentId));
  if (!rows.length) return;
  batchHistory(() => {
    for (const r of rows) duplicateLayer(r.id);
  });
  clearSelection();
}

function mergeSelected(): void {
  const run = mergeableRun();
  if (!run) return;
  batchHistory(() => {
    // Scattered: gather the rest directly under the topmost selected layer
    // (the result keeps its place in the stack), so the merge sees one run.
    // Layers in between keep their place; one undo step covers both.
    if (!isStackedRun(run)) moveNodesTo(run.map((r) => r.id), run[0].parentId, run[0].engIndex + 1);
    // Each call folds a row into the next one down, which is the next selected
    // row — so the whole run collapses into the bottom-most layer.
    for (let i = 0; i < run.length - 1; i += 1) mergeDown(run[i].id);
  });
  clearSelection();
}

/** Lock or unlock the whole selection (lock isn't an undo step, as elsewhere). */
function setSelectedLocked(locked: boolean): void {
  for (const r of selectedLayerRows()) if (!!r.node.locked !== locked) toggleLocked(r.id);
}

function setSelectedVisible(visible: boolean): void {
  const rows = selectedRows().filter((r) => !!r.node.visible !== visible);
  if (!rows.length) return;
  batchHistory(() => {
    for (const r of rows) commitLayerProps(r.id, { visible: r.node.visible }, { visible });
  });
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
    if (swipeStart.revealed0) {
      // Tray already open: the row follows the finger from its open position and
      // can only travel back toward closed, so a left→right swipe feels 1:1
      // instead of snapping shut and re-chasing the finger.
      const off = Math.max(-ACTIONS_W, Math.min(0, -ACTIONS_W + dx));
      setSwipe({ id: swipeStart.id, dx: off });
    } else {
      setSwipe({ id: swipeStart.id, dx: Math.max(-ACTIONS_W - 24, Math.min(ACTIONS_W + 24, dx)) });
    }
  }
}

function onSwipeUp(): void {
  if (swipeStart?.axis === 'h') {
    const off = swipe()?.dx ?? 0;
    const id = swipeStart.id;
    justSwiped = true; // suppress the click that follows a horizontal swipe
    if (swipeStart.revealed0) {
      // Closing gesture: released far enough back toward closed → close; a firm
      // right swipe just closes here, it never toggles selection.
      if (off >= -ACTIONS_W + SWIPE_THRESHOLD) setRevealedId((r) => (r === id ? null : r));
    } else if (off <= -SWIPE_THRESHOLD) {
      setRevealedId(id);
    } else if (off >= SWIPE_THRESHOLD) {
      toggleSelected(id);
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
  // A Shift-click extends the selection; without this the browser also drags a
  // text range across the layer names it passes over.
  if (e.shiftKey) e.preventDefault();
  swipeStart = { id, x: e.clientX, y: e.clientY, axis: null, revealed0: revealedId() === id };
  window.addEventListener('pointermove', onSwipeMove, { passive: false });
  window.addEventListener('pointerup', onSwipeUp);
  window.addEventListener('pointercancel', onSwipeUp);
}

function groupSelected(): void {
  groupLayers([...selectedIds()]);
  clearSelection();
}

/**
 * Colour every selected row at once — the reason a colour label earns its keep
 * on a stack this size. One `batchHistory` so eight faces come back with one
 * undo, matching every other multi-select action here.
 */
function setSelectedColor(color: LayerColor | null): void {
  const ids = [...selectedIds()];
  batchHistory(() => {
    for (const id of ids) setLayerColor(id, color);
  });
}

/** The colour shared by every selected row, or undefined when they differ. */
function selectedColor(): LayerColor | undefined {
  const rows = selectedRows();
  const first = rows[0]?.node.colorLabel;
  return rows.every((r) => r.node.colorLabel === first) ? first : undefined;
}

function deleteSelected(): void {
  const ids = [...selectedIds()];
  batchHistory(() => {
    for (const id of ids) deleteLayer(id);
  });
  clearSelection();
}

/**
 * One layer thumbnail — the layer's pixels, or with `mask` its layer mask. A
 * masked layer shows the pair side by side, Photoshop-style (round 22): clicking
 * either one picks what the brush paints into, and the one being painted wears
 * the accent frame. Before this the single thumbnail swapped to the mask while
 * editing it, so the layer's own content had no thumbnail at all.
 */
/** Wait after a content change before refreshing thumbnails (coalesces a burst). */
const THUMB_DELAY_MS = 120;

const Thumb: Component<{ node: LayerMeta; mask?: boolean }> = (props) => {
  let ref: HTMLCanvasElement | undefined;
  let thumbTicket = 0;
  const isGradientFill = () => props.node.adjustmentKind === 'gradient-fill';
  createEffect(() => {
    void documentState.contentVersion; // re-run when pixels change
    void props.node.hasMask; // …and when a mask is added or removed
    const { width, height } = thumbSize();
    // A fill layer has no pixels of its own (it is generated): draw what it makes.
    if (!props.mask && isFillKind(props.node.adjustmentKind)) {
      const ctx = ref?.getContext('2d');
      if (ctx) drawFillThumb(ctx, width, height, props.node.adjustmentKind, JSON.parse(JSON.stringify(props.node.adjustmentParams ?? {})), documentState.docWidth);
      return;
    }
    // Read back asynchronously, a moment after the change: a stroke or a Dry
    // bumps contentVersion once for every thumbnail in the panel, and reading
    // each back synchronously stalled the GPU pipeline once per layer. The
    // timer also coalesces a burst of changes into one refresh; a result a
    // newer change has overtaken is dropped.
    const ticket = ++thumbTicket;
    const id = props.node.id;
    const mask = !!props.mask;
    const timer = setTimeout(() => {
      void requestLayerThumbnail(id, width, height, mask).then((pixels) => {
        if (ticket !== thumbTicket) return;
        const ctx = ref?.getContext('2d');
        if (pixels && ctx) ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
      });
    }, THUMB_DELAY_MS);
    onCleanup(() => clearTimeout(timer));
  });
  /** This thumbnail is the paint target (only marked when there's a choice). */
  const targeted = () => !!props.node.hasMask && !!props.node.maskActive === !!props.mask;
  // Ctrl/Cmd+click loads the layer's alpha as the selection (Photoshop / Krita's
  // Select Opaque) — or on the mask thumbnail, the mask's greys. Both are soft:
  // partly opaque / grey pixels are partly selected. +Shift adds, +Alt
  // subtracts, +Shift+Alt intersects. A plain click falls through to the row
  // (selects the layer) after pointing painting at this thumbnail.
  const onClick = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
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
      if (props.mask) selectFromMask(props.node.id, mode);
      else selectLayerOpaque(props.node.id, mode);
      return;
    }
    if (props.node.hasMask && !!props.node.maskActive !== !!props.mask) toggleMaskActive(props.node.id);
  };
  return (
    <canvas
      ref={ref}
      class="layer-thumb"
      classList={{
        'layer-thumb--mask': !!props.mask,
        'layer-thumb--target': targeted(),
      }}
      width={thumbSize().width}
      height={thumbSize().height}
      title={
        props.mask
          ? 'Layer mask — click to paint on the mask (black hides, white reveals) · Ctrl/⌘-click: selection from mask'
          : isGradientFill()
            ? 'Gradient fill — double-click to edit its stops in the Colour panel · drag its ends on the canvas'
            : props.node.adjustmentKind
              ? `${isFillKind(props.node.adjustmentKind) ? 'Fill' : 'Adjustment'} layer — double-click to edit its settings in Properties`
              : props.node.hasMask
              ? 'Layer content — click to paint on the layer · Ctrl/⌘-click: select layer pixels'
                : 'Ctrl/⌘-click: select layer pixels (+Shift add · +Alt subtract)'
      }
      aria-label={props.mask ? 'Layer mask thumbnail' : 'Layer thumbnail'}
      aria-pressed={props.node.hasMask ? targeted() : undefined}
      onClick={onClick}
      onDblClick={() => {
        // Photoshop: double-click a fill or adjustment layer's thumbnail to edit it.
        if (props.mask) return;
        if (isGradientFill()) revealColorPanel();
        else if (props.node.adjustmentKind) revealPropertiesPanel();
      }}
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
    if (name) commitLayerProps(node().id, { name: node().name }, { name });
    setRenaming(null);
  };

  return (
    <div
      class="layer-row-wrap"
      classList={{
        'is-active': node().id === documentState.activeLayerId,
        'is-selected': selected(),
        'has-label': !!node().colorLabel,
      }}
      style={
        layerColorCss(node().colorLabel)
          ? { '--layer-label': layerColorCss(node().colorLabel)! }
          : undefined
      }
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
        </Show>
        {/* Outside the layer-only block: a group duplicates whole. */}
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
        onClick={(e) => {
          if (justSwiped) {
            justSwiped = false;
            return;
          }
          if (revealed()) {
            setRevealedId(null);
            return;
          }
          setRevealedId(null);
          onRowClick(node().id, e);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setActiveLayer(node().id);
          openMenuAt(node(), e.clientX, e.clientY);
        }}
      >
        <Show
          when={node().kind === 'group'}
          fallback={
            <Show when={node().paths} fallback={<span class="layer-row__twirl-spacer" aria-hidden="true" />}>
              <button
                class="button button--icon button--bare layer-row__twirl"
                data-testid="vector-shapes-twirl"
                data-tip={shapesOpen(node().id) ? 'Hide the shapes' : `Show the shapes (${node().paths!.length})`}
                aria-label={shapesOpen(node().id) ? 'Hide the shapes' : 'Show the shapes'}
                aria-expanded={shapesOpen(node().id)}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleShapesOpen(node().id);
                }}
              >
                {shapesOpen(node().id) ? <ChevronDown size={ICON} /> : <ChevronRight size={ICON} />}
              </button>
            </Show>
          }
        >
          <button
            class="button button--icon button--bare layer-row__twirl"
            data-tip={node().collapsed ? 'Expand group' : 'Collapse group'}
            aria-label={node().collapsed ? 'Expand group' : 'Collapse group'}
            aria-expanded={!node().collapsed}
            disabled={isFiltering()}
            onClick={(e) => {
              e.stopPropagation();
              toggleCollapsed(node().id, !node().collapsed);
            }}
          >
            {node().collapsed ? <ChevronRight size={ICON} /> : <ChevronDown size={ICON} />}
          </button>
        </Show>
        <button
          class="button button--icon button--bare layer-row__grip"
          disabled={isFiltering()}
          data-tip={isFiltering() ? 'Clear the filter to reorder' : 'Drag to reorder'}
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
            commitLayerProps(node().id, { visible: node().visible }, { visible: !node().visible });
          }}
        >
          {node().visible ? <Eye size={ICON} /> : <EyeOff size={ICON} />}
        </button>
        <Show when={isLayer()} fallback={<Folder size={20} class="layer-row__folder" />}>
          <span class="layer-row__thumb-wrap">
            <Thumb node={node()} />
            <Show when={node().texts?.length}>
              <span class="layer-row__text-badge" title="Text layer (editable)">
                T
              </span>
            </Show>
            <Show when={node().missingFont}>
              <button
                type="button"
                class="layer-row__font-warn"
                data-testid="missing-font-badge"
                aria-label={`Missing font: ${firstFamily(node().missingFont!)}`}
                title={`Missing font: ${firstFamily(node().missingFont!)}. The text keeps its saved look; add the font to edit it.`}
                onClick={(e) => {
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  openMenuAt(node(), r.left, r.bottom + 4);
                  setActiveLayer(node().id);
                }}
              >
                <TriangleAlert size={11} />
              </button>
            </Show>
            <Show when={node().paths}>
              <span class="layer-row__text-badge" title="Vector layer (editable shapes)">
                <Spline size={11} />
              </span>
            </Show>
            <Show when={node().vectorMask && !node().vectorMask!.disabled}>
              <span class="layer-row__text-badge" title="Vector mask (Properties panel)">
                <SquareDashed size={11} />
              </span>
            </Show>
            <Show when={node().adjustmentKind}>
              <span class="layer-row__text-badge" title="Adjustment layer (non-destructive)">
                <Contrast size={11} />
              </span>
            </Show>
          </span>
          <Show when={node().hasMask}>
            <span
              class="layer-row__thumb-wrap"
              classList={{ 'layer-row__thumb-wrap--off': node().maskEnabled === false }}
            >
              <Thumb node={node()} mask />
            </span>
          </Show>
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
        <Show when={hasStyles(node().styles)}>
          <button
            class="button button--icon button--bare layer-row__fx"
            classList={{ 'is-off': !hasActiveStyles(node().styles) }}
            title="Layer style — click to edit (stroke, shadows, glows, overlays)"
            aria-label="Edit layer style"
            onClick={(e) => {
              e.stopPropagation();
              setActiveLayer(node().id);
              openLayerStyle(node().id);
            }}
          >
            fx
          </button>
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

/**
 * The colour-label picker: a "no label" chip then the seven swatches, on one
 * row. A row rather than eight menu items because picking a colour is a visual
 * choice — a list of words named "Red", "Orange" … reads slower than the
 * colours themselves, and eight more items would double the layer menu.
 */
const ColorSwatches: Component<{
  current: LayerColor | undefined;
  onPick: (color: LayerColor | null) => void;
}> = (props) => (
  <div class="layer-colors" role="group" aria-label="Layer colour">
    <button
      class="layer-colors__swatch layer-colors__swatch--none"
      classList={{ 'is-current': !props.current }}
      data-tip="No colour"
      aria-label="No colour"
      aria-pressed={!props.current}
      onClick={() => props.onPick(null)}
    >
      <Ban size={12} />
    </button>
    <For each={LAYER_COLOR_SWATCHES}>
      {(sw) => (
        <button
          class="layer-colors__swatch"
          classList={{ 'is-current': props.current === sw.id }}
          style={{ background: sw.css }}
          data-tip={sw.label}
          aria-label={sw.label}
          aria-pressed={props.current === sw.id}
          onClick={() => props.onPick(sw.id)}
        />
      )}
    </For>
  </div>
);

/**
 * One level of the layer tree, top-first, recursing into every expanded group.
 * Recursive rather than the two hand-written levels it replaced: groups nest
 * (v0.179.0), and a fixed second level silently stopped drawing anything
 * deeper. `depth` only feeds the row's indent.
 */
/**
 * A layer's smart filters, listed under it the way Photoshop lists them under
 * a Smart Object (round 21): each can be hidden, re-opened to edit (click the
 * name), moved up/down the stack, or deleted — none of it touches the pixels.
 * Top of the list = last to run, as in Photoshop.
 */
const SmartFilterRows: Component<{ node: LayerMeta; depth: number }> = (props) => {
  const list = () => props.node.filters ?? [];
  const plain = () => JSON.parse(JSON.stringify(list())) as SmartFilter[];
  const update = (next: SmartFilter[]) => setSmartFilters(props.node.id, next);
  const move = (i: number, d: 1 | -1) => {
    const next = plain();
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  };
  return (
    <div class="smart-filters" style={{ 'padding-left': `${1.6 + props.depth * 1.1}rem` }}>
      <div class="smart-filters__title">Smart filters</div>
      {/* Listed last-run first, like Photoshop; stored first-run first. */}
      <For each={[...list().keys()].reverse()}>
        {(i) => {
          const f = () => list()[i];
          const on = () => f().enabled !== false;
          return (
            <div class="smart-filters__row" classList={{ 'is-off': !on() }}>
              <button
                class="button button--icon button--bare"
                aria-label={on() ? `Hide ${ADJUSTMENT_LABELS[f().kind]}` : `Show ${ADJUSTMENT_LABELS[f().kind]}`}
                title={on() ? 'Hide this filter' : 'Show this filter'}
                onClick={() => update(plain().map((x, k) => (k === i ? { ...x, enabled: !on() } : x)))}
              >
                {on() ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button
                class="smart-filters__name"
                title="Edit this filter’s settings"
                onClick={() => {
                  setActiveLayer(props.node.id);
                  editSmartFilter(props.node.id, JSON.parse(JSON.stringify(f())) as SmartFilter);
                }}
              >
                <SlidersHorizontal size={12} /> {ADJUSTMENT_LABELS[f().kind]}
              </button>
              <button class="button button--icon button--bare" aria-label="Move up (runs later)" title="Move up — runs later" disabled={i === list().length - 1} onClick={() => move(i, 1)}>
                <ChevronUp size={13} />
              </button>
              <button class="button button--icon button--bare" aria-label="Move down (runs earlier)" title="Move down — runs earlier" disabled={i === 0} onClick={() => move(i, -1)}>
                <ChevronDown size={13} />
              </button>
              <button
                class="button button--icon button--bare"
                aria-label={`Delete ${ADJUSTMENT_LABELS[f().kind]}`}
                title="Delete this filter"
                onClick={() => update(plain().filter((_, k) => k !== i))}
              >
                <X size={13} />
              </button>
            </div>
          );
        }}
      </For>
    </div>
  );
};

const NodeRows: Component<{ nodes: LayerMeta[]; depth: number }> = (props) => (
  <For each={props.nodes}>
    {(node) => (
      <>
        <Row node={node} depth={props.depth} />
        <Show when={!node.children && node.filters?.length}>
          <SmartFilterRows node={node} depth={props.depth} />
        </Show>
        <Show when={node.paths && shapesOpen(node.id)}>
          <VectorRows node={node} depth={props.depth} />
        </Show>
        <Show when={node.children && !isCollapsed(node)}>
          <NodeRows nodes={[...node.children!].reverse()} depth={props.depth + 1} />
        </Show>
      </>
    )}
  </For>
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
                {/* Colour label — for groups as well as layers, and left OPEN
                    rather than closing the menu on pick, so a mis-click is one
                    more click to fix instead of a re-open. */}
                <div class="layer-menu__swatches">
                  <ColorSwatches
                    current={node().colorLabel}
                    onPick={(c) => setLayerColor(node().id, c)}
                  />
                </div>
                {/* Duplicate is not layer-only: a group duplicates whole,
                    with everything inside it (v0.179.0). */}
                <MenuItem
                  icon={<Copy size={ICON} />}
                  label={node().kind === 'group' ? 'Duplicate group' : 'Duplicate'}
                  onSelect={() => duplicateLayer(node().id)}
                />
                {/* Copy / Paste a whole layer or group (round 21): Duplicate
                    only works in place, this goes to another spot or another
                    drawing, keeping blend mode, mask and every layer inside. */}
                <Show when={node().filters?.length}>
                  <MenuItem
                    icon={<SlidersHorizontal size={ICON} />}
                    label="Bake smart filters"
                    onSelect={() => bakeSmartFilters(node().id)}
                  />
                </Show>
                {/* Layer styles (round 26) — Photoshop's Blending Options and
                    its Copy / Paste / Clear / Rasterize Layer Style. */}
                <Show when={canStyle(node())}>
                  <MenuItem
                    icon={<span class="layer-menu__fx">fx</span>}
                    label={hasStyles(node().styles) ? 'Edit layer style…' : 'Blending options…'}
                    onSelect={() => openLayerStyle(node().id)}
                  />
                  <Show when={hasStyles(node().styles)}>
                    <MenuItem
                      icon={<Copy size={ICON} />}
                      label="Copy layer style"
                      onSelect={() => copyLayerStyle(node().id)}
                    />
                  </Show>
                  <Show when={styleClipboard()}>
                    <MenuItem
                      icon={<ClipboardPaste size={ICON} />}
                      label="Paste layer style"
                      onSelect={() => pasteLayerStyle(node().id)}
                    />
                  </Show>
                  {/* A group has no pixels of its own to bake into. */}
                  <Show when={hasStyles(node().styles) && node().kind === 'layer'}>
                    <MenuItem
                      icon={<Sparkles size={ICON} />}
                      label="Bake layer style"
                      onSelect={() => bakeLayerStyles(node().id)}
                    />
                  </Show>
                  <Show when={hasStyles(node().styles)}>
                    <MenuItem
                      icon={<X size={ICON} />}
                      label="Clear layer style"
                      onSelect={() => setLayerStyles(node().id, undefined)}
                    />
                  </Show>
                </Show>
                <MenuItem
                  icon={<ClipboardCopy size={ICON} />}
                  label={node().kind === 'group' ? 'Copy group' : 'Copy layer'}
                  onSelect={() => copyLayer(node().id)}
                />
                <Show when={pasteSource()}>
                  {(src) => (
                    <MenuItem
                      icon={<ClipboardPaste size={ICON} />}
                      label={
                        src() === 'node'
                          ? clipboardNode()?.root.kind === 'group' ? 'Paste group above' : 'Paste layer above'
                          : 'Paste pixels above'
                      }
                      onSelect={() => {
                        setActiveLayer(node().id);
                        pasteClipboard();
                      }}
                    />
                  )}
                </Show>
                <Show when={node().kind === 'layer'}>
                  <MenuItem
                    icon={node().locked ? <LockOpen size={ICON} /> : <Lock size={ICON} />}
                    label={node().locked ? 'Unlock' : 'Lock'}
                    onSelect={() => toggleLocked(node().id)}
                  />
                  <Show when={clipboardReadSupported}>
                    <MenuItem
                      icon={<ClipboardPaste size={ICON} />}
                      label="Paste image from clipboard"
                      onSelect={() => pasteImageFromSystem()}
                    />
                  </Show>
                  <MenuItem
                    icon={<BoxSelect size={ICON} />}
                    label="Select pixels"
                    onSelect={() => selectLayerOpaque(node().id, 'replace')}
                  />
                  {/* The other three booleans the thumbnail's Ctrl-click modifiers
                      give (+Shift add, +Alt subtract, +Shift+Alt intersect). They
                      are here because the modifier path needs a keyboard: on a
                      tablet there was no way to subtract a layer's pixels from the
                      selection at all. Shown only with a selection to combine
                      with — against nothing they would all mean "replace". */}
                  <Show when={selectionState.active}>
                    <MenuItem
                      icon={<CopyPlus size={ICON} />}
                      label="Add to selection"
                      onSelect={() => selectLayerOpaque(node().id, 'add')}
                    />
                    <MenuItem
                      icon={<CopyMinus size={ICON} />}
                      label="Subtract from selection"
                      onSelect={() => selectLayerOpaque(node().id, 'subtract')}
                    />
                    <MenuItem
                      icon={<Blend size={ICON} />}
                      label="Intersect with selection"
                      onSelect={() => selectLayerOpaque(node().id, 'intersect')}
                    />
                  </Show>
                  <Show when={node().missingFont}>
                    <MenuItem
                      icon={<TriangleAlert size={ICON} />}
                      label={`Add font “${firstFamily(node().missingFont!)}”…`}
                      onSelect={() => pickFontFor(node().missingFont!)}
                    />
                  </Show>
                  <Show when={node().texts?.length}>
                    <MenuItem
                      icon={<Spline size={ICON} />}
                      label="Create outlines"
                      onSelect={() => void createOutlines(node().id)}
                    />
                    <MenuItem
                      icon={<Type size={ICON} />}
                      label="Convert to paint layer"
                      onSelect={() => rasterizeTextLayer(node().id)}
                    />
                  </Show>
                  <Show when={node().paths}>
                    {/* The Pen's path menu, reachable without the Pen (round 21). */}
                    <MenuItem
                      icon={<Spline size={ICON} />}
                      label="Path operations…"
                      onSelect={() => {
                        const at = { x: m().x, y: m().y };
                        setActiveLayer(node().id);
                        setPathMenuAt(at);
                      }}
                    />
                    <MenuItem
                      icon={<Spline size={ICON} />}
                      label="Convert to paint layer"
                      onSelect={() => rasterizePathLayer(node().id)}
                    />
                  </Show>
                  <MenuItem
                    icon={<Merge size={ICON} />}
                    label={node().adjustmentKind ? 'Merge down (bake)' : 'Merge down'}
                    onSelect={() => {
                      if (node().texts?.length) flashNotice('Text layer rasterized on merge');
                      else if (node().paths) flashNotice('Vector layer rasterized on merge');
                      else if (node().adjustmentKind) flashNotice('Adjustment baked into the layer below');
                      mergeDown(node().id);
                    }}
                  />
                  <MenuItem
                    icon={<Layers size={ICON} />}
                    label="Flatten image"
                    onSelect={() => flattenImage()}
                  />
                  <MenuItem
                    icon={<ArrowDownToLine size={ICON} />}
                    label={node().clipped ? 'Release clipping mask' : 'Clipping mask'}
                    onSelect={() => toggleClipped(node().id)}
                  />
                  <Show when={!node().adjustmentKind}>
                    <MenuItem
                      icon={<AlphaLockIcon size={ICON} />}
                      label={node().alphaLock ? 'Release alpha lock' : 'Alpha lock'}
                      onSelect={() => toggleAlphaLock(node().id)}
                    />
                  </Show>
                  <MenuItem
                    icon={<InheritAlphaIcon size={ICON} />}
                    label={node().inheritAlpha ? 'Release inherit alpha' : 'Inherit alpha'}
                    onSelect={() => toggleInheritAlpha(node().id)}
                  />
                  <MenuItem
                    icon={<Sparkles size={ICON} />}
                    label={node().metallic ? 'Metallic paint off' : 'Metallic paint'}
                    onSelect={() => toggleMetallic(node().id)}
                  />
                  {/* The Bevel slider that used to sit in the footer became the
                      Bevel & Emboss layer style (v0.196.1). Its old results are
                      relief (a height field), as impasto is: this removes either. */}
                  <Show when={hasRelief(node().id)}>
                    <MenuItem
                      icon={<Eraser size={ICON} />}
                      label="Remove relief"
                      onSelect={() => clearBevel(node().id)}
                    />
                  </Show>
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
                  {/* Groups nest, so a group can be wrapped in a group too —
                      the only way in from the row menu (the other is dragging
                      one group onto another). */}
                  <MenuItem
                    icon={<FolderPlus size={ICON} />}
                    label="Group"
                    onSelect={() => groupLayer(node().id)}
                  />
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

// Dockable chrome at MODULE scope: tearing the panel off re-mounts it (dock
// host → floating host), so the drag state and the "current element" ref must
// outlive any single component instance — each mount re-points panelEl.
let panelEl: HTMLElement | undefined;
/**
 * Ref callback for a portalled menu: hang it under `getBtn()`'s live rect,
 * clamped inside the viewport. Portalled because the header sits inside
 * `.dock__section`'s `overflow: hidden`, which would otherwise slice the menu
 * off; re-anchored on resize because the panel moves under an open menu (dock
 * resize, rotate, a tablet keyboard appearing).
 */
function anchorTo(getBtn: () => HTMLElement | undefined) {
  return (el: HTMLElement): void => {
    const place = () => {
      const r = getBtn()?.getBoundingClientRect();
      if (!r) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      el.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))}px`;
      el.style.top = `${Math.max(8, Math.min(r.bottom + 4, window.innerHeight - h - 8))}px`;
    };
    createEffect(place);
    window.addEventListener('resize', place);
    onCleanup(() => window.removeEventListener('resize', place));
  };
}

export const layersDrag = createFloatDrag(
  () => panelEl,
  (pos) => setPanelFloat('layers', pos),
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, panelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('layers', e, panelEl);
    },
  },
);

const LayerPanel: Component = () => {
  // Any depth: a shallower lookup lost the whole footer (opacity, blend, …) for
  // a layer two groups deep (artist round 24).
  const active = () => (documentState.activeLayerId ? findLayerMeta(documentState.activeLayerId) : null);
  // Opacity the slider held when the current drag began — committed as one undo
  // step on release (onChange), while onInput updates live without history.
  let opacityBaseline: number | null = null;
  // Top first at every level, and only what the filter lets through.
  const reversedTop = () => [...visibleLayers()].reverse();
  // The adjustment-layer menu is wider than the button it hangs off, so anchored
  // in place it spills past the panel's left edge — where `.dock__section`'s
  // `overflow: hidden` cut the first few characters off every name (and, on a
  // short window, the bottom of the list off entirely). It is portalled to the
  // body and positioned from the button's rect, clamped to the viewport, so
  // nothing clips it.
  const [adjMenu, setAdjMenu] = createSignal(false);
  const [moreMenu, setMoreMenu] = createSignal(false);
  let moreBtn: HTMLButtonElement | undefined;
  // The destructive Adjustments menu — the same list as the tool strip's wand,
  // reachable without leaving the Layers panel (v0.176.5). An artist working
  // through a stack of layers forgot adjustments existed at all, because the
  // only way in was a button in a different corner of the screen.
  const [applyMenu, setApplyMenu] = createSignal(false);
  // Both menus open on categories (CategoryMenu); built once, since the open
  // category is matched by identity.
  const applySections: MenuSection[] = adjustmentSections(
    (kind) => {
      setApplyMenu(false);
      startAdjustment(kind);
    },
    () => setApplyMenu(false),
  );
  const adjustmentLayerSections: MenuSection[] = ADJUSTMENT_LAYER_SECTIONS.map((s) => ({
    title: s.title,
    items: s.entries.map((a) => ({
      id: a.kind,
      label: a.label,
      run: () => {
        // Photoshop opens Properties on a new adjustment layer; it is also how
        // the panel gets found. Already open: it just shows the new layer.
        if (createAdjustmentLayer(a.kind)) revealPropertiesPanel();
        setAdjMenu(false);
      },
    })),
  }));
  createEffect(() => {
    if (!adjMenu()) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAdjMenu(false);
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });
  createEffect(() => {
    if (!applyMenu()) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setApplyMenu(false);
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  // Dockable: drag the header to tear the panel off into a floating window;
  // drop it in an edge band to dock to that side (left or right), or hit the
  // dock button. Compact viewports keep the slide-in drawer — no floating.
  const floating = () => (isCompact() ? null : panelFloat('layers'));

  return (
    <aside
      ref={(el) => {
        panelEl = el; // module-level: survives dock↔float re-mounts mid-drag
      }}
      class="layer-panel"
      data-float-panel="layers"
      classList={{ 'layer-panel--float': !!floating(), ...floatCollapsedClass('layers', !!floating()), ...floatDropClass('layers') }}
      style={floating() ? { left: `${floating()!.x}px`, top: `${floating()!.y}px`, ...panelSizeStyle('layers') } : undefined}
      aria-label="Layers"
    >
      <header
        class="layer-panel__header layer-panel__header--drag panel-title"
        onPointerDown={(e) => {
          if (!isCompact()) layersDrag.down(e);
        }}
        onDblClick={onFloatTitleDblClick('layers', () => !!floating())}
      >
        <span class="panel-title__name">Layers</span>
        <div class="layer-panel__header-actions">
          <Show when={!isCompact() && placement('layers').kind !== 'float'}>
            <button
              class="button button--icon panel-title__collapse"
              data-tip="Collapse to title (accordion)"
              aria-label="Collapse layers section"
              onClick={() => toggleDockCollapsed('layers')}
            >
              <ChevronDown size={ICON} />
            </button>
          </Show>
          <PinButton id="layers" size={ICON} />
          <Show when={floating()}>
            <FloatCollapseButton id="layers" size={ICON} />
          </Show>
          <button
            class="button button--icon"
            classList={{ 'is-active': filterBar() || isFiltering() }}
            data-tip="Search & filter layers"
            aria-label="Search and filter layers"
            aria-pressed={filterBar()}
            onClick={() => {
              const open = !filterBar();
              setFilterBar(open);
              if (!open) clearFilter(); // closing the bar shouldn't leave rows hidden
            }}
          >
            <Search size={ICON} />
          </button>
          {/* Overflow (v0.177.0). The header carried eight icons and an artist
              reported it as noise they had to read every time to find the one
              they wanted. Only Search and Add stayed out — everything else is
              one tap in here, and the two adjustment menus hang off this
              button's rect now that their own buttons are gone. */}
          <div class="layer-panel__adjust-add">
            <button
              ref={moreBtn}
              class="button button--icon"
              classList={{ 'is-active': moreMenu() || applyMenu() || adjMenu() || !!adjustmentsState.activeKind }}
              data-tip="More layer actions"
              aria-label="More layer actions"
              aria-haspopup="menu"
              aria-expanded={moreMenu()}
              onClick={() => setMoreMenu((v) => !v)}
            >
              <MoreHorizontal size={ICON} />
            </button>
            <Show when={moreMenu()}>
              <Portal>
                <div class="layer-panel__adjust-backdrop" onClick={() => setMoreMenu(false)}>
                  <div class="layer-panel__adjust-menu" role="menu" ref={anchorTo(() => moreBtn)} onClick={(e) => e.stopPropagation()}>
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        setMoreMenu(false);
                        setApplyMenu(true);
                      }}
                    >
                      Adjustments — apply to this layer…
                    </button>
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        setMoreMenu(false);
                        setAdjMenu(true);
                      }}
                    >
                      Add adjustment layer…
                    </button>
                    {/* Photoshop's New Fill Layer. Solid Color takes the
                        foreground colour and opens Properties; Gradient is seeded
                        from the Gradient tool and edited in the Colour panel. */}
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        setMoreMenu(false);
                        addSolidFillLayer();
                      }}
                    >
                      New fill layer: Solid Color
                    </button>
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        setMoreMenu(false);
                        addGradientFillLayer();
                      }}
                    >
                      New fill layer: Gradient
                    </button>
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        setMoreMenu(false);
                        addPatternFillLayer();
                      }}
                    >
                      New fill layer: Pattern
                    </button>
                    <div class="layer-panel__adjust-menu-divider" />
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        setMoreMenu(false);
                        stampVisible();
                      }}
                    >
                      Merge visible to a new layer
                    </button>
                    <Show when={floating()}>
                      <div class="layer-panel__adjust-menu-divider" />
                      <button
                        class="layer-panel__adjust-menu-item"
                        onClick={() => {
                          setMoreMenu(false);
                          setPlacement('layers', { kind: 'home' });
                        }}
                      >
                        Dock back to the right edge
                      </button>
                    </Show>
                  </div>
                </div>
              </Portal>
            </Show>

            {/* Adjustments (applied to the layer's pixels) — the tool strip's
                wand menu, mirrored here so the whole adjust-this-layer
                vocabulary sits with the layer controls: this one bakes in, the
                next adds a non-destructive adjustment layer. Portalled because
                this header sits inside `.dock__section`'s `overflow: hidden`,
                which slices anything that overflows it. */}
            <Show when={applyMenu()}>
              <Portal>
                <div class="layer-panel__adjust-backdrop" onClick={() => setApplyMenu(false)}>
                  <div class="layer-panel__adjust-menu" role="menu" ref={anchorTo(() => moreBtn)} onClick={(e) => e.stopPropagation()}>
                    <CategoryMenu
                      sections={applySections}
                      itemClass="layer-panel__adjust-menu-item"
                      dividerClass="layer-panel__adjust-menu-divider"
                      headerClass="layer-panel__adjust-menu-header"
                    />
                  </div>
                </div>
              </Portal>
            </Show>
            <Show when={adjMenu()}>
              <Portal>
                <div class="layer-panel__adjust-backdrop" onClick={() => setAdjMenu(false)}>
                  <div class="layer-panel__adjust-menu" role="menu" ref={anchorTo(() => moreBtn)} onClick={(e) => e.stopPropagation()}>
                    <CategoryMenu
                      sections={adjustmentLayerSections}
                      itemClass="layer-panel__adjust-menu-item"
                      dividerClass="layer-panel__adjust-menu-divider"
                      headerClass="layer-panel__adjust-menu-header"
                    />
                  </div>
                </div>
              </Portal>
            </Show>
          </div>
          <button class="button button--icon" data-tip="Add layer" aria-label="Add layer" onClick={() => addLayer()}>
            <Plus size={ICON} />
          </button>
          <button
            class="button button--icon has-lock"
            data-tip="New vector layer — the Pen and Shape tools draw editable vector shapes on it"
            aria-label="New vector layer"
            data-testid="add-vector-layer"
            onClick={() => createVectorLayer()}
          >
            <Spline size={ICON} />
            <LockBadge feature="vector-layers" />
          </button>
          <button
            class="button button--icon panel-title__close"
            data-tip="Close panel"
            aria-label="Close layers panel"
            onClick={() => toggleLayersPanel()}
          >
            <X size={ICON} />
          </button>
        </div>
      </header>

      <Show when={filterBar()}>
        <div class="layer-panel__filter">
          <input
            class="layer-panel__filter-input"
            type="search"
            placeholder="Search layers…"
            aria-label="Search layers by name"
            value={filterQuery()}
            ref={(el) => queueMicrotask(() => el.focus())}
            onInput={(e) => setFilterQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              e.stopPropagation(); // the editor's single-key shortcuts must not fire here
              if (e.key === 'Escape') {
                clearFilter();
                setFilterBar(false);
              }
            }}
          />
          <div class="layer-panel__filter-menu-wrap">
            <button
              class="button button--icon"
              classList={{ 'is-active': filterMenu() || filterCount() > 0 }}
              data-tip="Filter by kind or attribute"
              aria-label="Filter by kind or attribute"
              aria-pressed={filterMenu()}
              onClick={() => setFilterMenu((v) => !v)}
            >
              <Filter size={ICON} />
              <Show when={filterCount() > 0}>
                <span class="layer-panel__filter-count">{filterCount()}</span>
              </Show>
            </button>
            <Show when={filterMenu()}>
              <div class="layer-panel__filter-menu" role="group" aria-label="Layer filters">
                <p class="layer-panel__filter-heading">Kind</p>
                <For each={KIND_LABELS}>
                  {(k) => (
                    <label class="layer-panel__filter-item">
                      <input
                        type="checkbox"
                        checked={filterKinds().includes(k.id)}
                        onChange={() => toggleKind(k.id)}
                      />
                      {k.label}
                    </label>
                  )}
                </For>
                <p class="layer-panel__filter-heading">Attribute</p>
                <For each={ATTR_LABELS}>
                  {(a) => (
                    <label class="layer-panel__filter-item">
                      <input
                        type="checkbox"
                        checked={filterAttrs().includes(a.id)}
                        onChange={() => toggleAttr(a.id)}
                      />
                      {a.label}
                    </label>
                  )}
                </For>
                <button
                  class="button button--small button--ghost layer-panel__filter-clear"
                  disabled={!isFiltering()}
                  onClick={() => clearFilter()}
                >
                  Clear filter
                </button>
              </div>
            </Show>
          </div>
        </div>
      </Show>

      <Show when={selectedRows().length > 0}>
        <div class="layer-panel__multibar">
          <span class="layer-panel__multibar-count">{selectedRows().length} selected</span>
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
            class="button button--small"
            disabled={!mergeableRun()}
            data-tip={
              mergeableRun()
                ? 'Merge selected layers into one'
                : 'Merge needs two or more paint layers selected'
            }
            onClick={() => mergeSelected()}
          >
            <Merge size={ICON} />
            Merge
          </button>
          <button
            class="button button--small"
            disabled={selectedRows().length === 0}
            data-tip="Duplicate selected layers"
            onClick={() => duplicateSelected()}
          >
            <Copy size={ICON} />
            Duplicate
          </button>
          <button
            class="button button--small"
            disabled={selectedLayerRows().length === 0}
            data-tip={allSelectedLocked() ? 'Unlock selected layers' : 'Lock selected layers'}
            onClick={() => setSelectedLocked(!allSelectedLocked())}
          >
            {allSelectedLocked() ? <LockOpen size={ICON} /> : <Lock size={ICON} />}
            {allSelectedLocked() ? 'Unlock' : 'Lock'}
          </button>
          <button
            class="button button--small"
            data-tip={allSelectedHidden() ? 'Show selected layers' : 'Hide selected layers'}
            onClick={() => setSelectedVisible(allSelectedHidden())}
          >
            {allSelectedHidden() ? <Eye size={ICON} /> : <EyeOff size={ICON} />}
            {allSelectedHidden() ? 'Show' : 'Hide'}
          </button>
          <ColorSwatches current={selectedColor()} onPick={(c) => setSelectedColor(c)} />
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
        <ArtboardRows />
        <NodeRows nodes={reversedTop()} depth={0} />
        <Show when={isFiltering() && reversedTop().length === 0}>
          <p class="layer-panel__filter-empty">
            No layers match.{' '}
            <button class="layer-panel__filter-reset" onClick={() => clearFilter()}>
              Clear filter
            </button>
          </p>
        </Show>
      </div>

      <Show when={active()}>
        {(node) => (
          <footer class="layer-panel__detail">
            {/* An adjustment's settings live in Properties (round 25): the footer
                keeps one row that names the layer and takes you there. A
                Gradient fill's settings live in the Colour panel. */}
            <Show when={node().adjustmentKind}>
              {(kind) => (
                <div class="layer-panel__adjust-link">
                  {/* The adjustment LAYER's name (as Properties titles it), not the
                      destructive filter's ("Hue / Saturation", not "Hue, Saturation,
                      Brightness"). */}
                  <span class="layer-panel__adjust-title">
                    {[...ADJUSTMENT_LAYERS, ...FILL_LAYERS].find((a) => a.kind === kind())?.label ?? ADJUSTMENT_LABELS[kind()] ?? 'Unknown adjustment'}
                  </span>
                  <button
                    class="button layer-panel__fill-edit"
                    onClick={() => (kind() === 'gradient-fill' ? revealColorPanel() : revealPropertiesPanel())}
                  >
                    {kind() === 'gradient-fill' ? 'Edit gradient…' : 'Edit settings…'}
                  </button>
                </div>
              )}
            </Show>
            <Show when={(node().metallic ?? 0) > 0}>
              <label class="layer-panel__control" data-tip="Metallic strength — how strongly the paint reads as metal">
                Metallic
                <input
                  type="range"
                  min="5"
                  max="100"
                  value={Math.round((node().metallic ?? 1) * 100)}
                  onInput={(e) => setLayerMetallic(node().id, Number(e.currentTarget.value) / 100)}
                />
                <span class="layer-panel__value">{Math.round((node().metallic ?? 1) * 100)}%</span>
              </label>
            </Show>
            <label class="layer-panel__control" data-tip="Opacity">
              Opacity
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(node().opacity * 100)}
                onPointerDown={() => {
                  if (opacityBaseline === null) opacityBaseline = node().opacity;
                }}
                onFocus={() => {
                  if (opacityBaseline === null) opacityBaseline = node().opacity;
                }}
                onInput={(e) => {
                  if (opacityBaseline === null) opacityBaseline = node().opacity;
                  setLayerProps(node().id, { opacity: Number(e.currentTarget.value) / 100 });
                }}
                onChange={(e) => {
                  const before = opacityBaseline ?? node().opacity;
                  opacityBaseline = null;
                  commitLayerProps(
                    node().id,
                    { opacity: before },
                    { opacity: Number(e.currentTarget.value) / 100 },
                  );
                }}
              />
            </label>
            <div class="layer-panel__control" data-tip="Blend mode — point at one to preview it">
              Blend
              <BlendModePicker
                value={node().blendMode}
                modes={node().kind === 'group' ? GROUP_BLEND_MODES : BLEND_MODES}
                onPreview={(m) => setLayerProps(node().id, { blendMode: m })}
                onCommit={(m, original) => {
                  if (m === original) setLayerProps(node().id, { blendMode: m });
                  else commitLayerProps(node().id, { blendMode: original }, { blendMode: m });
                }}
              />
            </div>
          </footer>
        )}
      </Show>

      <LayerMenu />
      <Show when={floating()}>
        <FloatResizeHandles
          getEl={() => panelEl}
          min={FLOAT_RESIZE.layers.min}
          onResize={(r) => resizeFloatingPanel('layers', r)}
        />
      </Show>
    </aside>
  );
};

export default LayerPanel;
