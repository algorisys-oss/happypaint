import { type Component, createSignal, For, Show } from 'solid-js';
import Minus from 'lucide-solid/icons/minus';
import Plus from 'lucide-solid/icons/plus';
import Undo2 from 'lucide-solid/icons/undo-2';
import Redo2 from 'lucide-solid/icons/redo-2';
import Contrast from 'lucide-solid/icons/contrast';
import PaintBucket from 'lucide-solid/icons/paint-bucket';
import FlipHorizontal from 'lucide-solid/icons/square-centerline-dashed-horizontal';
import FlipVertical from 'lucide-solid/icons/square-centerline-dashed-vertical';
import Crosshair from 'lucide-solid/icons/crosshair';
import Spline from 'lucide-solid/icons/spline';
import MoreHorizontal from 'lucide-solid/icons/ellipsis';
import { brushState } from '../../state/brush-store';
import { customBrushes } from '../../state/custom-brushes';
import { currentHex } from '../../state/color-store';
import { documentState } from '../../state/document-store';
import type { LayerMeta } from '../../state/document-store';
import { canRedo, canUndo, redo, undo } from '../../state/history-store';
import { pointerReadout } from '../../state/pointer-readout';
import { setFillCloseGap, setFillGrow, setFillTolerance, toggleFillShapeMode, toolState, type Tool } from '../../state/tool-store';
import { MAX_CLOSE_GAP } from '../../engine/fill/close-gaps';
import { beginColorDropDrag } from '../../state/color-drop';
import { guidesState, setPerspectiveEditing, toggleSymmetryAxis, toggleSymmetryEditing } from '../../state/guides-store';
import { toggleDocProps, toggleGrayscale, uiState } from '../../state/ui-store';
import { hasUnseenWhatsNew, openWhatsNew } from '../whats-new-dialog/whats-new-dialog';
import {
  MAX_SCALE,
  MIN_SCALE,
  resetRotation,
  setRotation,
  viewportState,
  zoomAt,
  clearFlip,
} from '../../state/viewport-store';
import { getPreset } from '../../engine/brush/brush-presets';
import type { ColorDepth, ColorSpace } from '../../engine/renderer/gl-utils';
import DocumentProperties from '../document-properties/document-properties';
import { chooseWorkspace, listWorkspaceDefs, workspace, workspaceBlockedReason } from '../../state/workspace-store';
import './status-bar.css';

/** Compact depth badge for the status bar. */
const DEPTH_BADGE: Record<ColorDepth, string> = {
  '8-bit': '8-bit',
  '16-bit-float': '16f',
  '32-bit-float': '32f',
};

/** Friendly labels for tools (the store ids are terse). */
// Every tool, so a new one is a compile error here until it has a name (the
// status bar showed raw ids such as "vselect" and "select-wand" before).
const TOOL_LABELS: Record<Tool, string> = {
  brush: 'Brush',
  eraser: 'Eraser',
  fill: 'Fill',
  eyedropper: 'Eyedropper',
  move: 'Move',
  pan: 'Pan',
  zoom: 'Zoom',
  smudge: 'Smudge',
  mixer: 'Mixer',
  gradient: 'Gradient',
  liquify: 'Liquify',
  text: 'Text',
  pen: 'Pen',
  shape: 'Shape',
  vselect: 'Select Shape',
  artboard: 'Artboard',
  panel: 'Panel',
  'select-rect': 'Rect Select',
  'select-ellipse': 'Ellipse Select',
  'select-lasso': 'Lasso Select',
  'select-poly': 'Poly Select',
  'select-wand': 'Magic Wand',
};

const SAVE_LABEL: Record<string, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  dirty: 'Unsaved',
  error: 'Save failed',
};

/** Recursively find a layer (groups nest) so we can name the active one. */
function findLayer(layers: LayerMeta[], id: string | null): LayerMeta | null {
  if (!id) return null;
  for (const l of layers) {
    if (l.id === id) return l;
    if (l.children) {
      const hit = findLayer(l.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

/** Total paint-layer count, descending into groups. */
function countLayers(layers: LayerMeta[]): number {
  let n = 0;
  for (const l of layers) n += l.children ? countLayers(l.children) : 1;
  return n;
}

/** Degrees → compact label (drop a trailing ".0"). */
function fmtDeg(d: number): string {
  const r = Math.round(d * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * A small knob showing canvas rotation. Drag it to rotate about the view
 * centre; click (without dragging) resets to 0°. Mirrors the Ctrl+[ / Ctrl+]
 * (rotate) and 5 (reset) shortcuts.
 */
const RotationDial: Component = () => {
  let el!: SVGSVGElement;
  let moved = false;
  const view = () => ({ width: pointerReadout.viewWidth, height: pointerReadout.viewHeight });
  const deg = () => (viewportState.rotation * 180) / Math.PI;

  const angleAt = (clientX: number, clientY: number): number => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // 0 at the top, clockwise positive — matches the on-screen rotation.
    return Math.atan2(clientX - cx, -(clientY - cy));
  };

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    moved = false;
    el.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    const v = view();
    if (!v.width || !v.height) return;
    moved = true;
    setRotation(angleAt(e.clientX, e.clientY), v);
  };
  const onUp = (e: PointerEvent) => {
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    const v = view();
    if (!moved && v.width && v.height) resetRotation(v);
  };

  return (
    <svg
      ref={el}
      class="statusbar__dial"
      width="16"
      height="16"
      viewBox="-10 -10 20 20"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      <title>Drag to rotate · click to reset (Ctrl+[ / Ctrl+] · 5)</title>
      <circle class="statusbar__dial-ring" cx="0" cy="0" r="8" />
      <line
        class="statusbar__dial-needle"
        x1="0"
        y1="0"
        x2="0"
        y2="-7"
        transform={`rotate(${deg()})`}
      />
    </svg>
  );
};

const StatusBar: Component<{ docWidth: number; docHeight: number; dpi: number; depth: ColorDepth; colorSpace: ColorSpace; paper?: { grainId: string; scale?: number; strength: number }; onChangePaper?: (paper: { grainId: string; scale?: number; strength: number } | undefined) => void; onChangeDpi?: (dpi: number) => void }> = (props) => {
  // "New updates" dot on the version button — true when this build is newer than
  // the last What's-New the user opened.
  const [hasNews, setHasNews] = createSignal(hasUnseenWhatsNew(__APP_VERSION__));
  // On portrait / narrow screens the detail sections (`statusbar__hide-sm`) are
  // dropped from the bar to keep it from overflowing; this "…" popover brings
  // them back on demand so nothing is lost on a tablet.
  const [moreOpen, setMoreOpen] = createSignal(false);
  const toolLabel = () => TOOL_LABELS[toolState.tool] ?? toolState.tool;
  // Custom (saved/captured/imported) brushes aren't in the preset list —
  // getPreset would silently fall back to the first preset's name.
  const brushName = () =>
    customBrushes().find((b) => b.id === brushState.presetId)?.name ??
    getPreset(brushState.presetId).name;
  const activeLayer = () => findLayer(documentState.layers, documentState.activeLayerId);
  const isBrushy = () =>
    toolState.tool === 'brush' || toolState.tool === 'eraser' || toolState.tool === 'smudge' ||
    toolState.tool === 'mixer';

  const rotationDeg = () => {
    // Normalise to (−180, 180], avoid showing "-0".
    const d = ((((viewportState.rotation * 180) / Math.PI) % 360) + 540) % 360 - 180;
    return Math.abs(d) < 0.05 ? 0 : d;
  };

  const zoomToCenter = (factor: number) => {
    const w = pointerReadout.viewWidth;
    const h = pointerReadout.viewHeight;
    if (!w || !h) return;
    zoomAt({ x: w / 2, y: h / 2 }, factor, { width: w, height: h });
  };

  // Double-click the compass degree label to snap rotation back to 0° (the dial
  // itself resets on a single click; the label needs the double so a stray tap
  // on the readout doesn't nuke a carefully-set angle).
  const resetRotationToCenter = () => {
    const w = pointerReadout.viewWidth;
    const h = pointerReadout.viewHeight;
    if (w && h) resetRotation({ width: w, height: h });
  };

  return (
    <footer class="statusbar">
      {/* Save state */}
      <div class="statusbar__section statusbar__doc">
        <span
          class="statusbar__dot"
          classList={{ 'is-dirty': documentState.saveStatus !== 'saved' }}
          data-tip={SAVE_LABEL[documentState.saveStatus]}
        />
        <span>{SAVE_LABEL[documentState.saveStatus] ?? documentState.saveStatus}</span>
      </div>

      {/* Active tool */}
      <div class="statusbar__section">
        <span class="statusbar__strong">{toolLabel()}</span>
      </div>

      {/* Brush + size (painting tools only) */}
      <Show when={isBrushy()}>
        <div class="statusbar__section statusbar__hide-sm">
          <span>{brushName()}</span>
          <span class="statusbar__num">{Math.round(brushState.size)} px</span>
        </div>
      </Show>

      {/* Colour — drag the swatch onto the canvas to flood-fill (ColorDrop). */}
      <div class="statusbar__section">
        <span
          class="statusbar__swatch statusbar__swatch--drag"
          style={{ background: currentHex() }}
          data-tip="Drag onto the canvas to fill (ColorDrop) · hold + slide to set threshold"
          onPointerDown={(e) => {
            e.preventDefault();
            beginColorDropDrag(e, currentHex());
          }}
        />
        <span class="statusbar__num">{currentHex().toUpperCase()}</span>
      </div>

      {/* Fill threshold + grow (shown for Fill tool / ColorDrop) */}
      <Show when={toolState.tool === 'fill' && toolState.fillMethod === 'bucket'}>
        <div class="statusbar__section statusbar__hide-sm" data-tip="ColorDrop / fill threshold">
          <span class="statusbar__muted">Threshold</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(toolState.fillTolerance * 100)}
            onInput={(e) => setFillTolerance(Number(e.currentTarget.value) / 100)}
            aria-label="Fill threshold"
          />
          <span class="statusbar__num">{Math.round(toolState.fillTolerance * 100)}%</span>
        </div>
        <div
          class="statusbar__section statusbar__hide-sm"
          data-tip="Grow the fill under anti-aliased edges (closes the gap at a line)"
        >
          <span class="statusbar__muted">Grow</span>
          <input
            type="range"
            min="0"
            max="8"
            value={toolState.fillGrow}
            onInput={(e) => setFillGrow(Number(e.currentTarget.value))}
            aria-label="Fill grow"
          />
          <span class="statusbar__num">{toolState.fillGrow}px</span>
        </div>
        <div
          class="statusbar__section statusbar__hide-sm"
          data-tip="Close gaps: openings up to this size in the lines count as closed, so the fill does not leak out (0 = off)"
        >
          <span class="statusbar__muted">Gaps</span>
          <input
            type="range"
            min="0"
            max={MAX_CLOSE_GAP}
            value={toolState.fillCloseGap}
            onInput={(e) => setFillCloseGap(Number(e.currentTarget.value))}
            aria-label="Close gaps"
          />
          <span class="statusbar__num">{toolState.fillCloseGap > 0 ? `${toolState.fillCloseGap}px` : 'Off'}</span>
        </div>
      </Show>

      {/* Active layer */}
      <Show when={activeLayer()}>
        {(layer) => (
          <div class="statusbar__section statusbar__hide-sm">
            <span class="statusbar__muted">Layer</span>
            <span>{layer().name}</span>
          </div>
        )}
      </Show>

      {/* Cursor position (document px) */}
      <div class="statusbar__section statusbar__coords statusbar__hide-sm">
        <span>X {pointerReadout.over ? pointerReadout.x : '–'}</span>
        <span>Y {pointerReadout.over ? pointerReadout.y : '–'}</span>
      </div>

      {/* Ruler measurement — shown only while there is one, and NOT hidden on
          small screens: it is the whole output of the measure drag, so hiding
          it there would make the tool useless on the device most likely to be
          used for a quick proportion check. */}
      <Show when={pointerReadout.measure}>
        {(m) => (
          <div class="statusbar__section statusbar__coords" data-tip="Measured distance and angle (Escape clears)">
            <span class="statusbar__num">{m().length}</span>
            <span class="statusbar__muted">{m().angleDeg.toFixed(1)}°</span>
          </div>
        )}
      </Show>

      <div class="statusbar__spacer" />

      {/* Document size + print resolution + depth — opens full properties */}
      <button
        class="statusbar__section statusbar__doc-btn statusbar__hide-sm"
        data-tip="Document properties"
        aria-label="Document properties"
        onClick={() => toggleDocProps(true)}
      >
        <span class="statusbar__num">
          {props.docWidth} × {props.docHeight}
        </span>
        <span class="statusbar__muted">{props.dpi} DPI</span>
        <span class="statusbar__muted">{DEPTH_BADGE[props.depth]}</span>
        <Show when={props.colorSpace === 'display-p3'}>
          <span class="statusbar__muted">P3</span>
        </Show>
      </button>
      <Show when={uiState.docPropsOpen}>
        <DocumentProperties
          width={props.docWidth}
          height={props.docHeight}
          dpi={props.dpi}
          depth={props.depth}
          colorSpace={props.colorSpace}
          paper={props.paper}
          onChangePaper={props.onChangePaper}
          onChangeDpi={props.onChangeDpi}
          onClose={() => toggleDocProps(false)}
        />
      </Show>

      {/* Layer count */}
      <div class="statusbar__section statusbar__hide-sm">
        <span>{countLayers(documentState.layers)} layers</span>
      </div>

      {/* Mirror canvas (v0.240.5): always visible while mirrored — a flipped
          view must never be mistaken for the drawing. Click to unmirror. */}
      <Show when={viewportState.flipX || viewportState.flipY}>
        <button
          class="statusbar__section statusbar__mirrored"
          data-tip="The view is mirrored (the drawing is not) — click to unmirror"
          aria-label="View mirrored — click to unmirror"
          onClick={() => clearFlip()}
        >
          {viewportState.flipX && viewportState.flipY ? 'Mirrored ⇋⇵' : viewportState.flipX ? 'Mirrored ⇋' : 'Mirrored ⇵'}
        </button>
      </Show>

      {/* Rotation dial — drag to rotate, click dial (or double-click the label)
          to reset (Ctrl+[ / Ctrl+] · 5) */}
      <div class="statusbar__section statusbar__hide-sm statusbar__rotate">
        <RotationDial />
        <span
          class="statusbar__num statusbar__rotate-val"
          onDblClick={resetRotationToCenter}
          data-tip="Double-click to reset rotation to 0°"
        >
          {fmtDeg(rotationDeg())}°
        </span>
      </div>

      {/* Zoom */}
      <div class="statusbar__section statusbar__group">
        <button
          class="statusbar__btn"
          onClick={() => zoomToCenter(1 / 1.2)}
          disabled={viewportState.scale <= MIN_SCALE}
          data-tip="Zoom out"
          aria-label="Zoom out"
        >
          <Minus size={14} />
        </button>
        <button
          class="statusbar__num statusbar__zoom-val"
          onClick={() => zoomToCenter(1 / viewportState.scale)}
          data-tip="Reset zoom to 100%"
          aria-label="Reset zoom to 100%"
        >
          {Math.round(viewportState.scale * 100)}%
        </button>
        <button
          class="statusbar__btn"
          onClick={() => zoomToCenter(1.2)}
          disabled={viewportState.scale >= MAX_SCALE}
          data-tip="Zoom in"
          aria-label="Zoom in"
        >
          <Plus size={14} />
        </button>
      </div>

      {/* Undo / redo */}
      <div class="statusbar__section statusbar__group">
        <button
          class="statusbar__btn"
          onClick={() => undo()}
          disabled={!canUndo()}
          data-tip="Undo (Ctrl+Z · two-finger tap)"
          aria-label="Undo"
        >
          <Undo2 size={14} />
        </button>
        <button
          class="statusbar__btn"
          onClick={() => redo()}
          disabled={!canRedo()}
          data-tip="Redo (Ctrl+Shift+Z · three-finger tap)"
          aria-label="Redo"
        >
          <Redo2 size={14} />
        </button>
      </div>

      {/* Symmetry: vertical / horizontal mirror axes + move-axis (Krita-style) */}
      <div class="statusbar__section statusbar__group">
        <button
          class="statusbar__btn"
          classList={{ 'is-active': guidesState.symmetry.mode === 'vertical' || guidesState.symmetry.mode === 'both' }}
          onClick={() => toggleSymmetryAxis('vertical')}
          data-tip="Vertical symmetry — mirror left/right (Y toggles symmetry)"
          aria-label="Toggle vertical symmetry"
          aria-pressed={guidesState.symmetry.mode === 'vertical' || guidesState.symmetry.mode === 'both'}
        >
          <FlipHorizontal size={14} />
        </button>
        <button
          class="statusbar__btn"
          classList={{ 'is-active': guidesState.symmetry.mode === 'horizontal' || guidesState.symmetry.mode === 'both' }}
          onClick={() => toggleSymmetryAxis('horizontal')}
          data-tip="Horizontal symmetry — mirror up/down (Y toggles symmetry)"
          aria-label="Toggle horizontal symmetry"
          aria-pressed={guidesState.symmetry.mode === 'horizontal' || guidesState.symmetry.mode === 'both'}
        >
          <FlipVertical size={14} />
        </button>
        <Show when={guidesState.symmetry.mode !== 'off'}>
          <button
            class="statusbar__btn"
            classList={{ 'is-active': guidesState.symmetry.editing }}
            onClick={() => toggleSymmetryEditing()}
            data-tip="Move symmetry axis — drag the canvas to reposition (Shift+Y)"
            aria-label="Toggle move symmetry axis"
            aria-pressed={guidesState.symmetry.editing}
          >
            <Crosshair size={14} />
          </button>
        </Show>
      </div>

      {/* Perspective: edit vanishing-point handles (shown when perspective is on) */}
      <Show when={guidesState.perspective.enabled}>
        <div class="statusbar__section statusbar__group">
          <button
            class="statusbar__btn"
            classList={{ 'is-active': guidesState.perspective.editing }}
            onClick={() => setPerspectiveEditing(!guidesState.perspective.editing)}
            data-tip="Edit vanishing points — drag the VP handles on the canvas (P)"
            aria-label="Toggle edit perspective points"
            aria-pressed={guidesState.perspective.editing}
          >
            <Spline size={14} />
          </button>
        </div>
      </Show>

      {/* Fill mode (Alchemy silhouette) + grayscale (value-check) view toggles */}
      <div class="statusbar__section statusbar__group">
        <button
          class="statusbar__btn"
          classList={{ 'is-active': toolState.fillShapeMode }}
          onClick={() => toggleFillShapeMode()}
          data-tip="Fill mode — brush strokes fill their silhouette (F)"
          aria-label="Toggle fill mode"
          aria-pressed={toolState.fillShapeMode}
        >
          <PaintBucket size={14} />
        </button>
        <button
          class="statusbar__btn"
          classList={{ 'is-active': uiState.grayscale }}
          onClick={() => toggleGrayscale()}
          data-tip="Grayscale value-check view (Ctrl+Y)"
          aria-label="Toggle grayscale value-check view"
          aria-pressed={uiState.grayscale}
        >
          <Contrast size={14} />
        </button>
      </div>

      {/* Overflow "…" — only rendered on narrow/portrait screens (CSS-gated).
          Opens a popover with the detail readouts that the compact bar drops. */}
      <div class="statusbar__section statusbar__more-wrap statusbar__show-sm">
        <button
          class="statusbar__btn"
          classList={{ 'is-active': moreOpen() }}
          onClick={() => setMoreOpen((v) => !v)}
          data-tip="More details"
          aria-label="More status details"
          aria-expanded={moreOpen()}
        >
          <MoreHorizontal size={16} />
        </button>
        <Show when={moreOpen()}>
          {/* Click-away backdrop closes the popover. */}
          <div class="statusbar__overflow-backdrop" onClick={() => setMoreOpen(false)} />
          <div class="statusbar__overflow" role="menu">
            <Show when={isBrushy()}>
              <div class="statusbar__overflow-row">
                <span class="statusbar__muted">Brush</span>
                <span>{brushName()}</span>
                <span class="statusbar__num">{Math.round(brushState.size)} px</span>
              </div>
            </Show>
            <Show when={activeLayer()}>
              {(layer) => (
                <div class="statusbar__overflow-row">
                  <span class="statusbar__muted">Layer</span>
                  <span>{layer().name}</span>
                </div>
              )}
            </Show>
            <div class="statusbar__overflow-row">
              <span class="statusbar__muted">Cursor</span>
              <span class="statusbar__num">X {pointerReadout.over ? pointerReadout.x : '–'}</span>
              <span class="statusbar__num">Y {pointerReadout.over ? pointerReadout.y : '–'}</span>
            </div>
            <button
              class="statusbar__overflow-row statusbar__overflow-btn"
              onClick={() => {
                setMoreOpen(false);
                toggleDocProps(true);
              }}
            >
              <span class="statusbar__muted">Document</span>
              <span class="statusbar__num">
                {props.docWidth} × {props.docHeight}
              </span>
              <span class="statusbar__muted">{props.dpi} DPI</span>
              <span class="statusbar__muted">{DEPTH_BADGE[props.depth]}</span>
            </button>
            <div class="statusbar__overflow-row">
              <span class="statusbar__muted">Layers</span>
              <span>{countLayers(documentState.layers)}</span>
            </div>
            <div class="statusbar__overflow-row statusbar__rotate">
              <span class="statusbar__muted">Rotation</span>
              <RotationDial />
              <span
                class="statusbar__num statusbar__rotate-val"
                onDblClick={resetRotationToCenter}
                data-tip="Double-click to reset rotation to 0°"
              >
                {fmtDeg(rotationDeg())}°
              </span>
            </div>
          </div>
        </Show>
      </div>

      {/* Workspace switcher (pro-workspace-spec): Paint (Procreate-style) or
          Pro (Krita-style). Desktop widths only; also in View ▸ Workspace. */}
      <label class="statusbar__section statusbar__workspace statusbar__hide-sm" data-tip="Workspace — how the panels are arranged">
        <select
          aria-label="Workspace"
          data-testid="workspace-select"
          value={workspace()}
          onChange={(e) => {
            const id = e.currentTarget.value;
            chooseWorkspace(id);
            e.currentTarget.value = workspace(); // a refused switch snaps back
          }}
        >
          <For each={listWorkspaceDefs()}>
            {(w) => (
              <option value={w.id} disabled={w.id !== workspace() && !!workspaceBlockedReason(w.id)}>
                {w.label}
              </option>
            )}
          </For>
        </select>
      </label>

      {/* App version — tap to open "What's new" (recent releases + a
          "Check for updates" button inside). A dot appears when the running
          build is newer than the last one you read. */}
      <button
        class="statusbar__section statusbar__version"
        data-tip="What’s new"
        aria-label="What’s new"
        onClick={() => {
          openWhatsNew();
          setHasNews(false);
        }}
      >
        v{__APP_VERSION__}
        <Show when={hasNews()}>
          <span class="statusbar__news-dot" aria-hidden="true" />
        </Show>
      </button>

      {/* Copyright (hidden on narrow screens to keep the bar tidy).
          The "Made with ❤️ in India" tagline lives on the gallery footer. */}
      <div class="statusbar__section statusbar__credit statusbar__hide-sm">
        © {new Date().getFullYear()} Algorisys Technologies Pvt. Ltd
      </div>
    </footer>
  );
};

export default StatusBar;
