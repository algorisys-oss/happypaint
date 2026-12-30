import { type Component, createMemo, createSignal, For, Show } from 'solid-js';
import { guidesState, setGuideUnits } from '../../state/guides-store';
import { GUIDE_UNITS, type GuideUnits } from '../../state/guide-lines';
import AlignStartVertical from 'lucide-solid/icons/align-start-vertical';
import AlignCenterVertical from 'lucide-solid/icons/align-center-vertical';
import AlignEndVertical from 'lucide-solid/icons/align-end-vertical';
import AlignStartHorizontal from 'lucide-solid/icons/align-start-horizontal';
import AlignCenterHorizontal from 'lucide-solid/icons/align-center-horizontal';
import AlignEndHorizontal from 'lucide-solid/icons/align-end-horizontal';
import AlignHorizontalDistributeCenter from 'lucide-solid/icons/align-horizontal-distribute-center';
import AlignVerticalDistributeCenter from 'lucide-solid/icons/align-vertical-distribute-center';
import AlignHorizontalSpaceAround from 'lucide-solid/icons/align-horizontal-space-around';
import AlignVerticalSpaceAround from 'lucide-solid/icons/align-vertical-space-around';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import Link2 from 'lucide-solid/icons/link-2';
import Link2Off from 'lucide-solid/icons/link-2-off';
import Check from 'lucide-solid/icons/check';
import X from 'lucide-solid/icons/x';
import { createFloatDrag } from '../../utils/float-drag';
import {
  alignLayers,
  documentState,
  layerContentBounds,
  selectionBounds,
  transformApply,
  transformCancel,
} from '../../state/document-store';
import { toggleTransformUniform, toolState } from '../../state/tool-store';
import { liveVectorSelection, vectorSelectionActions } from '../../state/vector-selection-store';
import { geometryBox } from '../../engine/vector/selection-transform';
import { findLayerMeta } from '../../state/document-store';
import { selectedLayerIds, subjectIds } from '../../state/layer-selection';
import {
  applyPanelDrop,
  FLOAT_RESIZE,
  floatHome,
  panelDropPreview,
  panelSizeStyle,
  registerFloatPositioner,
  setDockPreview,
  setPanelSize,
} from '../../state/dock-store';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { flashNotice, toggleAlignPanel } from '../../state/ui-store';
import {
  alignOffsets,
  distributeOffsets,
  spacingOffsets,
  unionBounds,
  type AlignAxis,
  type AlignItem,
  type AlignMode,
} from '../../utils/layer-align';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { floatZ } from '../../state/float-stack';
import { RefPointPicker, TRANSFORM_FIELDS, TransformFieldInput, transformFieldsBusy } from '../transform-fields/transform-fields';
import './align-panel.css';

/**
 * Transform & Align panel. The Transform section (artist feedback round 35)
 * types exact X / Y / W / H in px and an angle into the Move tool's live box —
 * the maths is `canvas/transform-numeric.ts`. Editing a field arms the Move
 * tool, so the result is the same pending transform a handle drag makes:
 * Enter / Apply commits it, Esc / Cancel drops it. The W–H link is the Move
 * tool's own Uniform toggle, so "keep the aspect ratio" is one switch.
 *
 * The Align section — align, distribute and space whole layers by their content
 * boxes (artist feedback round 11). The maths is `utils/layer-align.ts`; this
 * file only decides WHAT to measure and WHERE to align it to.
 *
 * The subjects are the multi-selected layers (`transformableIds`, so hidden
 * and locked layers drop out and a selected group means its children) —
 * exactly the set the Move tool already transforms, so "selected" means one
 * thing across the app. With nothing multi-selected they are the ACTIVE layer,
 * which is also the Move tool's rule. Without that fallback, tapping a layer
 * (which makes it active, not selected) left every button disabled, and on a
 * tablet there is no Ctrl/Shift-click to get past it (artist round 28: "its
 * functions do not work on any layer").
 *
 * Align-to is Canvas or Selection. Selection falls back to the union of the
 * chosen layers when no marquee is live, which is what makes "centre these
 * eight faces on each other" a single click rather than a maths problem.
 */

const ICON = 15;

type AlignTarget = 'canvas' | 'selection';

// Module scope, like every other dockable panel: docking re-mounts the
// component and the drag has to outlive that.
let alignPanelEl: HTMLElement | undefined;
export const setAlignPanelEl = (el: HTMLElement): void => {
  alignPanelEl = el;
};

const POS_KEY = 'happypaint:align-panel-pos';

function loadPos(): { x: number; y: number } {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { x: number; y: number };
      if (typeof p?.x === 'number' && typeof p?.y === 'number') return p;
    }
  } catch {
    /* non-fatal — the panel just opens at its default spot */
  }
  return { x: 120, y: 140 };
}

const [panelPos, setPanelPosSignal] = createSignal(loadPos());
function setPanelPos(pos: { x: number; y: number }): void {
  setPanelPosSignal(pos);
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(pos));
  } catch {
    /* non-fatal */
  }
}
// A floating group dissolving down to this panel floats it where the group was.
registerFloatPositioner('align', (p) => setPanelPos(p));

// Align-to outlives a dock↔float re-mount, same as the drag state does.
const [target, setTarget] = createSignal<AlignTarget>('canvas');

export const alignDrag = createFloatDrag(
  () => alignPanelEl,
  (pos) => {
    floatHome('align'); // leave a dock or a floating group first
    setPanelPos(pos);
  },
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, alignPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('align', e, alignPanelEl);
    },
  },
);

/** The Transform section: typed position, size and angle for the live box.
 *  Fields, arithmetic and the reference point: `transform-fields/`. */
const TransformFieldsSection: Component = () => {
  const busy = transformFieldsBusy;
  const field = (f: (typeof TRANSFORM_FIELDS)[number]) => <TransformFieldInput field={f} class="align-panel__field" />;
  return (
    <div class="align-panel__group" role="group" aria-label="Transform">
      <div class="align-panel__label-row">
        <span class="align-panel__label">Transform</span>
        <select
          class="align-panel__units"
          data-testid="units-select"
          aria-label="Units"
          data-tip="Units for X, Y, W, H, the rulers and the measure readout (also View ▸ Units). mm, cm, in and pt use the drawing's DPI."
          value={guidesState.units}
          onChange={(e) => setGuideUnits(e.currentTarget.value as GuideUnits)}
        >
          <For each={GUIDE_UNITS}>{(u) => <option value={u}>{u}</option>}</For>
        </select>
        <RefPointPicker testId="ref-point-panel" />
      </div>
      <div class="align-panel__fields">
        {field(TRANSFORM_FIELDS[0])}
        {field(TRANSFORM_FIELDS[1])}
        {field(TRANSFORM_FIELDS[2])}
        {field(TRANSFORM_FIELDS[3])}
        <button
          class="button button--icon align-panel__link"
          classList={{ 'is-active': toolState.transformUniform }}
          data-tip={
            toolState.transformUniform
              ? 'Width and height linked — changing one keeps the aspect ratio (also the Move tool’s Uniform)'
              : 'Width and height unlinked — tap to keep the aspect ratio'
          }
          aria-label="Link width and height"
          aria-pressed={toolState.transformUniform}
          onClick={() => toggleTransformUniform()}
        >
          {toolState.transformUniform ? <Link2 size={ICON} /> : <Link2Off size={ICON} />}
        </button>
        {field(TRANSFORM_FIELDS[4])}
      </div>
      <Show when={documentState.transformPending}>
        <div class="align-panel__row">
          <button
            class="button button--icon"
            data-tip="Apply transform (Enter)"
            aria-label="Apply transform"
            onClick={() => transformApply()}
          >
            <Check size={ICON} />
          </button>
          <button
            class="button button--icon"
            data-tip="Cancel transform (Esc)"
            aria-label="Cancel transform"
            onClick={() => transformCancel()}
          >
            <X size={ICON} />
          </button>
        </div>
      </Show>
      <Show when={busy()}>
        <p class="align-panel__hint">Distort and Warp move corners freely — apply them to type numbers again.</p>
      </Show>
    </div>
  );
};

const ALIGN_BUTTONS: { mode: AlignMode; label: string; icon: Component }[] = [
  { mode: 'left', label: 'Align left edges', icon: () => <AlignStartVertical size={ICON} /> },
  { mode: 'hcenter', label: 'Centre horizontally', icon: () => <AlignCenterVertical size={ICON} /> },
  { mode: 'right', label: 'Align right edges', icon: () => <AlignEndVertical size={ICON} /> },
  { mode: 'top', label: 'Align top edges', icon: () => <AlignStartHorizontal size={ICON} /> },
  { mode: 'vcenter', label: 'Centre vertically', icon: () => <AlignCenterHorizontal size={ICON} /> },
  { mode: 'bottom', label: 'Align bottom edges', icon: () => <AlignEndHorizontal size={ICON} /> },
];

export const AlignPanelBody: Component<{ docked?: boolean }> = (props) => {
  /** The layers this panel acts on — the Move tool's set, so they agree. */
  const subjects = createMemo(() =>
    subjectIds(documentState.layers, selectedLayerIds(), documentState.activeLayerId),
  );
  /** True when the subjects are just the active layer, not a multi-selection. */
  const usingActive = () => selectedLayerIds().size === 0;

  /**
   * Shapes picked with Select Shape (v0.224.2): then THEY are the subjects,
   * measured by their geometry (as Illustrator aligns objects), and moved
   * inside their vector layer in one undo step. Ids are their indexes.
   */
  const shapeSubjects = createMemo((): AlignItem[] | null => {
    if (toolState.tool !== 'vselect') return null;
    const id = documentState.activeLayerId;
    const paths = id ? findLayerMeta(id)?.paths : undefined;
    if (!id || !paths) return null;
    const sel = liveVectorSelection(id, paths.length);
    if (!sel.length) return null;
    return sel.flatMap((i) => {
      const b = geometryBox([paths[i]]);
      return b ? [{ id: String(i), bounds: b }] : [];
    });
  });

  const measure = (): AlignItem[] =>
    shapeSubjects() ?? layerContentBounds(subjects()).map(({ id, bounds }) => ({ id, bounds }));

  const apply = (offsets: Map<string, { dx: number; dy: number }>, what: string): void => {
    if (!offsets.size) {
      flashNotice('Nothing to move');
      return;
    }
    if (shapeSubjects()) {
      const moved = vectorSelectionActions()?.moveShapes(new Map([...offsets].map(([k, d]) => [Number(k), d]))) ?? false;
      flashNotice(moved ? what : 'Already aligned');
      return;
    }
    // The engine refuses to align during a live transform (it would nest two
    // sessions), and would otherwise report that as "already aligned" — which
    // reads as "your click did nothing" rather than "commit the move first".
    if (documentState.transformPending) {
      flashNotice('Finish the move first (Enter), then align');
      return;
    }
    const moved = alignLayers([...offsets].map(([id, d]) => ({ id, dx: d.dx, dy: d.dy })));
    flashNotice(moved ? what : 'Already aligned');
  };

  const doAlign = (mode: AlignMode): void => {
    const items = measure();
    if (!items.length) {
      flashNotice(shapeSubjects() ? 'Select shapes to align' : 'Select layers with artwork on them');
      return;
    }
    // "Selection" with no marquee means the layers themselves — aligning every
    // layer to the canvas when the artist asked for "to selection" would fling
    // the artwork across the page.
    // One layer aligned to its own bounds never moves; say what would help.
    if (target() === 'selection' && items.length === 1 && !selectionBounds()) {
      flashNotice('Draw a selection to align to, or set Align to: Canvas');
      return;
    }
    const rect =
      target() === 'canvas'
        ? { x: 0, y: 0, width: documentState.docWidth, height: documentState.docHeight }
        : (selectionBounds() ?? unionBounds(items)!);
    apply(alignOffsets(items, mode, rect), 'Aligned');
  };

  const doDistribute = (axis: AlignAxis): void => {
    const items = measure();
    if (items.length < 3) {
      flashNotice(shapeSubjects() ? 'Distributing needs three shapes or more' : 'Distributing needs three layers or more');
      return;
    }
    apply(distributeOffsets(items, axis), 'Distributed');
  };

  const doSpacing = (axis: AlignAxis): void => {
    const items = measure();
    if (items.length < 3) {
      flashNotice(shapeSubjects() ? 'Even spacing needs three shapes or more' : 'Even spacing needs three layers or more');
      return;
    }
    apply(spacingOffsets(items, axis), 'Spacing evened');
  };

  const count = () => shapeSubjects()?.length ?? subjects().length;

  return (
    <>
      <div
        class="align-panel__title panel-title"
        onPointerDown={alignDrag.down}
        onDblClick={onFloatTitleDblClick('align', () => !props.docked)}
      >
        <GripHorizontal size={14} class="align-panel__grip panel-title__grip" />
        <span class="panel-title__name">Transform &amp; Align</span>
        <div class="align-panel__title-actions">
          <PinButton id="align" />
          <Show when={!props.docked}>
            <FloatCollapseButton id="align" />
          </Show>
          <button
            class="button button--icon panel-title__close"
            data-tip="Close"
            aria-label="Close transform and align panel"
            onClick={() => toggleAlignPanel(false)}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div class="align-panel__body">
        <TransformFieldsSection />

        <div class="align-panel__group" role="group" aria-label="Align">
          <span class="align-panel__label">Align</span>
          <div class="align-panel__row">
            <For each={ALIGN_BUTTONS}>
              {(b) => (
                <button
                  class="button button--icon"
                  data-tip={b.label}
                  aria-label={b.label}
                  disabled={count() < 1}
                  onClick={() => doAlign(b.mode)}
                >
                  {b.icon({})}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="align-panel__group" role="group" aria-label="Distribute">
          <span class="align-panel__label">Distribute centres</span>
          <div class="align-panel__row">
            <button
              class="button button--icon"
              data-tip="Space the centres evenly across (needs 3+ layers)"
              aria-label="Distribute horizontally"
              disabled={count() < 3}
              onClick={() => doDistribute('h')}
            >
              <AlignHorizontalDistributeCenter size={ICON} />
            </button>
            <button
              class="button button--icon"
              data-tip="Space the centres evenly down (needs 3+ layers)"
              aria-label="Distribute vertically"
              disabled={count() < 3}
              onClick={() => doDistribute('v')}
            >
              <AlignVerticalDistributeCenter size={ICON} />
            </button>
          </div>
        </div>

        <div class="align-panel__group" role="group" aria-label="Even spacing">
          <span class="align-panel__label">Even gaps</span>
          <div class="align-panel__row">
            <button
              class="button button--icon"
              data-tip="Equal gaps left to right — differs from distribute when the layers are different widths"
              aria-label="Even horizontal gaps"
              disabled={count() < 3}
              onClick={() => doSpacing('h')}
            >
              <AlignHorizontalSpaceAround size={ICON} />
            </button>
            <button
              class="button button--icon"
              data-tip="Equal gaps top to bottom — differs from distribute when the layers are different heights"
              aria-label="Even vertical gaps"
              disabled={count() < 3}
              onClick={() => doSpacing('v')}
            >
              <AlignVerticalSpaceAround size={ICON} />
            </button>
          </div>
        </div>

        <label class="align-panel__target">
          <span class="align-panel__label">Align to</span>
          <select
            value={target()}
            aria-label="Align to"
            onChange={(e) => setTarget(e.currentTarget.value as AlignTarget)}
          >
            <option value="canvas">Canvas</option>
            <option value="selection">Selection</option>
          </select>
        </label>

        <p class="align-panel__hint">
          <Show when={shapeSubjects()}>
            {(s) => <>{`${s().length} shape${s().length === 1 ? '' : 's'} selected (Select Shape) · aligned by their outlines`}</>}
          </Show>
          <Show
            when={!shapeSubjects() && count() > 0}
            fallback={shapeSubjects() ? '' : 'Choose a visible, unlocked layer in the Layers panel to align it.'}
          >
            <Show
              when={usingActive()}
              fallback={`${count()} layer${count() === 1 ? '' : 's'} selected · moved by their artwork's bounding box`}
            >
              Aligning the current layer. To align several, swipe their rows right (touch) or Ctrl/⌘- or
              Shift-click them.
            </Show>
          </Show>
        </p>
      </div>
    </>
  );
};

/** The floating window (placement 'home'/'float'); docked form lives in DockZone. */
const AlignPanel: Component = () => (
  <div
    ref={setAlignPanelEl}
    class="align-panel"
    data-float-panel="align"
    classList={{ ...floatCollapsedClass('align', true), ...floatDropClass('align') }}
    style={{ left: `${panelPos().x}px`, top: `${panelPos().y}px`, ...panelSizeStyle('align'), 'z-index': floatZ('align') }}
    role="dialog"
    aria-label="Transform and align"
  >
    <AlignPanelBody />
    <FloatResizeHandles
      getEl={() => alignPanelEl}
      min={FLOAT_RESIZE.align.min}
      onResize={(r) => {
        setPanelPos({ x: r.x, y: r.y });
        setPanelSize('align', { w: r.w, h: r.h });
      }}
    />
  </div>
);

export default AlignPanel;
