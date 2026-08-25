import type { Component, JSX } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import ArrowDownToLine from 'lucide-solid/icons/arrow-down-to-line';
import BoxSelect from 'lucide-solid/icons/box-select';
import Check from 'lucide-solid/icons/check';
import ClipboardPaste from 'lucide-solid/icons/clipboard-paste';
import Contrast from 'lucide-solid/icons/contrast';
import Sparkles from 'lucide-solid/icons/sparkles';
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
import ChevronDown from 'lucide-solid/icons/chevron-down';
import MoreHorizontal from 'lucide-solid/icons/more-horizontal';
import PanelRight from 'lucide-solid/icons/panel-right';
import Pencil from 'lucide-solid/icons/pencil';
import CopyPlus from 'lucide-solid/icons/copy-plus';
import Layers from 'lucide-solid/icons/layers';
import Plus from 'lucide-solid/icons/plus';
import SlidersHorizontal from 'lucide-solid/icons/sliders-horizontal';
import Trash2 from 'lucide-solid/icons/trash-2';
import Type from 'lucide-solid/icons/type';
import Spline from 'lucide-solid/icons/spline';
import X from 'lucide-solid/icons/x';
import type { BlendMode } from '../../engine/layer';
import type { LayerMeta } from '../../state/document-store';
import { flashNotice, isCompact, toggleLayersPanel } from '../../state/ui-store';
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
  rasterizePathLayer,
  rasterizeTextLayer,
  selectLayerOpaque,
  setActiveLayer,
  setLayerProps,
  commitLayerProps,
  toggleClipped,
  toggleAlphaLock,
  toggleMetallic,
  setLayerMetallic,
  bevelFromAlpha,
  clearBevel,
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
  stampVisible,
  flattenImage,
  previewAdjustmentParams,
  commitAdjustmentParams,
} from '../../state/document-store';
import { selectionState } from '../../state/selection-store';
import { pasteImageFromSystem } from '../../state/clipboard-store';
import { dockInsertIndex, dropDockSide, panelDropPreview, panelFloat, placement, setDockPreview, setPanelFloat, setPlacement, toggleDockCollapsed } from '../../state/dock-store';
import { createFloatDrag } from '../../utils/float-drag';
import type { AdjustmentKind, AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';
import type { CurvePoint } from '../../engine/brush/dynamics';
import CurveEditor from '../brush-panel/curve-editor';
import GradientStops, { gradientStopsOf } from '../adjustments/gradient-stops';
import ColorSampleStack, { newColorSample } from '../adjustments/color-samples';

const toHex = (c?: [number, number, number]): string =>
  '#' +
  (c ?? [0, 0, 0])
    .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'))
    .join('');
const fromHex = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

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

/**
 * Adjustment-layer kinds offered in the panel, with their editable params.
 * `scale` maps the integer slider value → the engine param value. This is the
 * first slice (Brightness/Contrast end-to-end) plus a few simple siblings; the
 * full adjustment set can be added here as their editors are wired.
 */
type AdjField =
  | { type?: 'range'; key: keyof AdjustmentParams; label: string; min: number; max: number; scale: number }
  | { type: 'color'; key: keyof AdjustmentParams; label: string }
  | { type: 'check'; key: keyof AdjustmentParams; label: string };
const ADJUSTMENT_LAYERS: { kind: AdjustmentKind; label: string; fields: AdjField[] }[] = [
  {
    kind: 'brightness-contrast',
    label: 'Brightness / Contrast',
    fields: [
      { key: 'brightness', label: 'Brightness', min: -100, max: 100, scale: 0.01 },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'hue-saturation',
    label: 'Hue / Saturation',
    fields: [
      { key: 'hue', label: 'Hue', min: -180, max: 180, scale: 1 },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'black-white',
    label: 'Black & White',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'color-balance',
    label: 'Color Balance',
    fields: [
      { key: 'cyanRed', label: 'Cyan ⇆ Red', min: -100, max: 100, scale: 0.01 },
      { key: 'magentaGreen', label: 'Magenta ⇆ Green', min: -100, max: 100, scale: 0.01 },
      { key: 'yellowBlue', label: 'Yellow ⇆ Blue', min: -100, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'levels',
    label: 'Levels',
    fields: [
      { key: 'inBlack', label: 'In Black', min: 0, max: 100, scale: 0.01 },
      { key: 'inWhite', label: 'In White', min: 0, max: 100, scale: 0.01 },
      { key: 'gamma', label: 'Gamma', min: 10, max: 300, scale: 0.01 },
      { key: 'outBlack', label: 'Out Black', min: 0, max: 100, scale: 0.01 },
      { key: 'outWhite', label: 'Out White', min: 0, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'posterize',
    label: 'Posterize',
    fields: [{ key: 'levels', label: 'Levels', min: 2, max: 32, scale: 1 }],
  },
  {
    kind: 'threshold',
    label: 'Threshold',
    fields: [{ key: 'threshold', label: 'Threshold', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'gaussian-blur',
    label: 'Gaussian Blur',
    fields: [{ key: 'radius', label: 'Radius', min: 0, max: 50, scale: 1 }],
  },
  {
    kind: 'motion-blur',
    label: 'Motion Blur',
    fields: [
      { key: 'angle', label: 'Angle', min: 0, max: 360, scale: 1 },
      { key: 'distance', label: 'Distance', min: 0, max: 50, scale: 1 },
    ],
  },
  {
    kind: 'sharpen',
    label: 'Sharpen',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'noise',
    label: 'Noise',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'chromatic-aberration',
    label: 'Chromatic Aberration',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'bloom',
    label: 'Bloom',
    fields: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 100, scale: 0.01 },
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
      { key: 'radius', label: 'Radius', min: 0, max: 50, scale: 1 },
    ],
  },
  {
    kind: 'halftone',
    label: 'Halftone',
    fields: [
      { key: 'cellSize', label: 'Cell size', min: 2, max: 24, scale: 1 },
      { key: 'angle', label: 'Angle', min: 0, max: 90, scale: 1 },
      { type: 'check', key: 'mono', label: 'Black ink' },
    ],
  },
  {
    kind: 'glitch',
    label: 'Glitch',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'replace-color',
    label: 'Replace Color',
    fields: [
      { type: 'color', key: 'target', label: 'From' },
      { type: 'color', key: 'replace', label: 'To' },
      { key: 'threshold', label: 'Tolerance', min: 0, max: 100, scale: 0.01 },
    ],
  },
  // Rich-widget kinds (no plain sliders) — handled specially in AdjustmentEditor.
  { kind: 'selective-color', label: 'Selective Color+', fields: [] },
  { kind: 'curves', label: 'Curves', fields: [] },
  { kind: 'gradient-map', label: 'Gradient Map', fields: [] },
  { kind: 'invert', label: 'Invert', fields: [] },
];

/** Re-editable parameters for the selected adjustment layer. Every edit previews
 *  live (no history); each gesture commits once (one undo step). `before` is
 *  captured at gesture start so undo restores the pre-drag state. */
const AdjustmentEditor: Component<{ node: () => LayerMeta }> = (props) => {
  const spec = () => ADJUSTMENT_LAYERS.find((a) => a.kind === props.node().adjustmentKind);
  const params = (): AdjustmentParams => props.node().adjustmentParams ?? {};
  let before: AdjustmentParams | null = null;
  const begin = () => (before = { ...params() });
  const preview = (patch: Partial<AdjustmentParams>) =>
    previewAdjustmentParams(props.node().id, { ...params(), ...patch });
  const commit = () =>
    commitAdjustmentParams(props.node().id, before ?? params(), { ...params() });
  // Discrete change (colour-picker close, mode toggle): one self-contained step.
  const commitPatch = (patch: Partial<AdjustmentParams>) => {
    const prev = { ...params() };
    commitAdjustmentParams(props.node().id, prev, { ...prev, ...patch });
  };

  return (
    <div class="layer-panel__adjust">
      <div class="layer-panel__adjust-title">{spec()?.label ?? 'Adjustment'}</div>

      {/* Curves: reuse the brush response-curve editor (commit on drag release). */}
      <Show when={props.node().adjustmentKind === 'curves'}>
        <div onPointerDown={begin} onPointerUp={commit}>
          <CurveEditor
            points={params().curve ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }]}
            mode={params().curveMode ?? 'smooth'}
            onChange={(pts: CurvePoint[]) => preview({ curve: pts })}
            onModeChange={(m) => commitPatch({ curveMode: m })}
          />
        </div>
      </Show>

      {/* Gradient Map: multi-stop gradient editor. */}
      <Show when={props.node().adjustmentKind === 'gradient-map'}>
        <GradientStops
          stops={gradientStopsOf(params())}
          onPreview={(stops) => {
            if (!before) begin();
            preview({ gradientStops: stops });
          }}
          onCommit={(stops) => {
            const prev = before ?? params();
            commitAdjustmentParams(props.node().id, prev, { ...params(), gradientStops: stops });
            before = null;
          }}
        />
      </Show>

      {/* Selective Colour+: the stacked sampled-range editor. */}
      <Show when={props.node().adjustmentKind === 'selective-color'}>
        <ColorSampleStack
          samples={params().colorSamples ?? [newColorSample(0)]}
          showRange={!!params().showRange}
          samplingSlot={null}
          onSample={() => {}}
          onPreview={(samples) => {
            if (!before) begin();
            preview({ colorSamples: samples });
          }}
          onCommit={(samples) => {
            const prev = before ?? params();
            commitAdjustmentParams(props.node().id, prev, { ...params(), colorSamples: samples });
            before = null;
          }}
          onShowRange={(on) => commitPatch({ showRange: on })}
        />
      </Show>

      {/* Slider / colour / checkbox fields. */}
      <For each={spec()?.fields ?? []}>
        {(f) => {
          if (f.type === 'color') {
            return (
              <label class="layer-panel__control" data-tip={f.label}>
                {f.label}
                <input
                  type="color"
                  value={toHex(params()[f.key] as [number, number, number])}
                  onInput={(e) => {
                    if (!before) begin();
                    preview({ [f.key]: fromHex(e.currentTarget.value) });
                  }}
                  onChange={() => {
                    commit();
                    before = null;
                  }}
                />
              </label>
            );
          }
          if (f.type === 'check') {
            return (
              <label class="layer-panel__control" data-tip={f.label}>
                <input
                  type="checkbox"
                  checked={!!params()[f.key]}
                  onChange={(e) => commitPatch({ [f.key]: e.currentTarget.checked })}
                />
                {f.label}
              </label>
            );
          }
          return (
            <label class="layer-panel__control" data-tip={f.label}>
              {f.label}
              <input
                type="range"
                min={f.min}
                max={f.max}
                value={Math.round(((params()[f.key] as number) ?? 0) / f.scale)}
                onPointerDown={begin}
                onInput={(e) => preview({ [f.key]: Number(e.currentTarget.value) * f.scale })}
                onChange={commit}
              />
            </label>
          );
        }}
      </For>

      <Show when={props.node().adjustmentKind === 'invert'}>
        <div class="layer-panel__adjust-empty">No options</div>
      </Show>
    </div>
  );
};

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

// Bevel is DERIVED from the layer's alpha, so there is nothing on the layer to read a
// slider position back from — these remember where the sliders were left. Panel state, not
// document state: a reopened file shows the relief it saved, with the sliders back at rest.
const [bevelDepth, setBevelDepth] = createSignal(0);
const [bevelSoftness, setBevelSoftness] = createSignal(0.25);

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
let swipeStart: {
  id: string;
  x: number;
  y: number;
  axis: 'h' | 'v' | null;
  revealed0: boolean; // was this row's action tray already open when the swipe began?
} | null = null;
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
  swipeStart = { id, x: e.clientX, y: e.clientY, axis: null, revealed0: revealedId() === id };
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
    if (name) commitLayerProps(node().id, { name: node().name }, { name });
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
            commitLayerProps(node().id, { visible: node().visible }, { visible: !node().visible });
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
            <Show when={node().paths?.length}>
              <span class="layer-row__text-badge" title="Vector path layer (editable)">
                <Spline size={11} />
              </span>
            </Show>
            <Show when={node().adjustmentKind}>
              <span class="layer-row__text-badge" title="Adjustment layer (non-destructive)">
                <Contrast size={11} />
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
                  <Show when={clipboardReadSupported}>
                    <MenuItem
                      icon={<ClipboardPaste size={ICON} />}
                      label="Paste from clipboard"
                      onSelect={() => pasteImageFromSystem()}
                    />
                  </Show>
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
                  <Show when={node().paths?.length}>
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
                      else if (node().paths?.length) flashNotice('Path layer rasterized on merge');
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

// Dockable chrome at MODULE scope: tearing the panel off re-mounts it (dock
// host → floating host), so the drag state and the "current element" ref must
// outlive any single component instance — each mount re-points panelEl.
let panelEl: HTMLElement | undefined;
const layersDrag = createFloatDrag(
  () => panelEl,
  (pos) => setPanelFloat('layers', pos),
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, panelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      const side = dropDockSide(e, panelEl);
      if (side) setPlacement('layers', { kind: 'dock', side }, dockInsertIndex(side, e.clientY));
    },
  },
);

const LayerPanel: Component = () => {
  const active = () => findMeta(documentState.layers, documentState.activeLayerId);
  // Opacity the slider held when the current drag began — committed as one undo
  // step on release (onChange), while onInput updates live without history.
  let opacityBaseline: number | null = null;
  // Top first at every level.
  const reversedTop = () => [...documentState.layers].reverse();
  const [adjMenu, setAdjMenu] = createSignal(false);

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
      classList={{ 'layer-panel--float': !!floating() }}
      style={floating() ? { left: `${floating()!.x}px`, top: `${floating()!.y}px` } : undefined}
      aria-label="Layers"
    >
      <header
        class="layer-panel__header layer-panel__header--drag"
        onPointerDown={(e) => {
          if (!isCompact()) layersDrag.down(e);
        }}
      >
        <span>Layers</span>
        <div class="layer-panel__header-actions">
          <Show when={!isCompact() && placement('layers').kind !== 'float'}>
            <button
              class="button button--icon"
              data-tip="Collapse to title (accordion)"
              aria-label="Collapse layers section"
              onClick={() => toggleDockCollapsed('layers')}
            >
              <ChevronDown size={ICON} />
            </button>
          </Show>
          <Show when={floating()}>
            <button
              class="button button--icon layer-panel__dock-btn"
              data-tip="Dock back to the right edge"
              aria-label="Dock layers panel"
              onClick={() => setPlacement('layers', { kind: 'home' })}
            >
              <PanelRight size={ICON} />
            </button>
          </Show>
          <div class="layer-panel__adjust-add">
            <button
              class="button button--icon"
              classList={{ 'is-active': adjMenu() }}
              data-tip="Add adjustment layer"
              aria-label="Add adjustment layer"
              onClick={() => setAdjMenu((v) => !v)}
            >
              <SlidersHorizontal size={ICON} />
            </button>
            <Show when={adjMenu()}>
              <div class="layer-panel__adjust-menu" onPointerLeave={() => setAdjMenu(false)}>
                <For each={ADJUSTMENT_LAYERS}>
                  {(a) => (
                    <button
                      class="layer-panel__adjust-menu-item"
                      onClick={() => {
                        createAdjustmentLayer(a.kind);
                        setAdjMenu(false);
                      }}
                    >
                      {a.label}
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
          <button
            class="button button--icon"
            data-tip="Merge visible to new layer"
            aria-label="Merge visible to new layer"
            onClick={() => stampVisible()}
          >
            <CopyPlus size={ICON} />
          </button>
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
            <Show when={node().adjustmentKind}>
              <AdjustmentEditor node={node} />
            </Show>
            {/* Bevel & Emboss. The sliders re-derive on every input rather than editing a
                stored value, because the relief comes from what is painted NOW — there is no
                "current bevel" to nudge, only a recipe to re-run. Cheap enough to drag: it
                is one CPU pass over the doc, and the paint itself never moves. */}
            <label class="layer-panel__control" data-tip="Emboss this layer from its own shape — how far the surface rises">
              Bevel
              <input
                type="range"
                min="0"
                max="150"
                value={Math.round(bevelDepth() * 100)}
                onInput={(e) => {
                  const d = Number(e.currentTarget.value) / 100;
                  setBevelDepth(d);
                  if (d > 0) bevelFromAlpha(node().id, { depth: d, softness: bevelSoftness() });
                  else clearBevel(node().id);
                }}
              />
              <span class="layer-panel__value">{Math.round(bevelDepth() * 100)}%</span>
            </label>
            <Show when={bevelDepth() > 0}>
              <label class="layer-panel__control" data-tip="Rounder, softer relief — at the cost of fine detail">
                Bevel soften
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round(bevelSoftness() * 100)}
                  onInput={(e) => {
                    const sft = Number(e.currentTarget.value) / 100;
                    setBevelSoftness(sft);
                    bevelFromAlpha(node().id, { depth: bevelDepth(), softness: sft });
                  }}
                />
                <span class="layer-panel__value">{Math.round(bevelSoftness() * 100)}%</span>
              </label>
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
            <label class="layer-panel__control" data-tip="Blend mode (overlay renders as normal for now)">
              Blend
              <select
                value={node().blendMode}
                onChange={(e) =>
                  commitLayerProps(
                    node().id,
                    { blendMode: node().blendMode },
                    { blendMode: e.currentTarget.value as BlendMode },
                  )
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
