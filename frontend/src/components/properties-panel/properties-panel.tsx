import { type Component, createSignal, Show } from 'solid-js';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import X from 'lucide-solid/icons/x';
import { createFloatDrag } from '../../utils/float-drag';
import { documentState, findLayerMeta } from '../../state/document-store';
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
import { isCompact, isPhone, togglePropertiesPanel } from '../../state/ui-store';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { floatZ } from '../../state/float-stack';
import { AdjustmentEditor } from './adjustment-editor';
import { LayerLookEditor } from './layer-look-editor';
import { activeVectorSel, VectorProperties } from './vector-properties';
import { TextProperties } from './text-properties';
import { toolState } from '../../state/tool-store';
import './properties-panel.css';

/**
 * Properties — the selected shapes on a vector layer (v0.260.0,
 * vector-properties.tsx) and the selected adjustment layer's settings, in a panel of their
 * own (artist feedback round 25, v0.189.0; Photoshop's Properties panel). They
 * used to fill the Layers panel's footer, which crowded the layer list as soon
 * as an adjustment had a curve or a few sliders. Same dockable shell as Align:
 * floats, docks, tabs, folds, resizes.
 */

// Module scope, like every dockable panel: docking re-mounts the component
// and the drag has to outlive that.
let propertiesPanelEl: HTMLElement | undefined;
export const setPropertiesPanelEl = (el: HTMLElement): void => {
  propertiesPanelEl = el;
};

const POS_KEY = 'happypaint:properties-panel-pos';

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
  // Left of where the Layers panel usually sits.
  return { x: Math.max(16, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 560), y: 120 };
}

const [panelPos, setPanelPosSignal] = createSignal(loadPos());
/** Has the artist put the window somewhere (dragged or resized it)? */
const [posSaved, setPosSaved] = createSignal(((): boolean => {
  try {
    return !!localStorage.getItem(POS_KEY);
  } catch {
    return false;
  }
})());
/**
 * Tablet portrait (601–900 px; phones get a bottom sheet in CSS): until the
 * artist moves it, the window sits bottom-right above the toolbar, not over
 * the middle of the canvas — the Text tool opens it, and the text being typed
 * must stay visible (v0.267.0).
 */
const tabletDefault = () => isCompact() && !isPhone() && !posSaved();
function setPanelPos(p: { x: number; y: number }): void {
  setPanelPosSignal(p);
  setPosSaved(true);
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(p));
  } catch {
    /* non-fatal */
  }
}
// A floating group dissolving down to this panel floats it where the group was.
registerFloatPositioner('properties', (p) => setPanelPos(p));

export const propertiesDrag = createFloatDrag(
  () => propertiesPanelEl,
  (p) => {
    floatHome('properties'); // leave a dock or a floating group first
    setPanelPos(p);
  },
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, propertiesPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('properties', e, propertiesPanelEl);
    },
  },
);

/** The selected layer, if it is an adjustment (or fill) layer. */
const activeAdjustment = () => {
  const id = documentState.activeLayerId;
  const m = id ? findLayerMeta(id) : null;
  return m && m.adjustmentKind ? m : null;
};

/** The selected layer when it is a layer (not a group): it has a look to edit. */
const activeLayer = () => {
  const id = documentState.activeLayerId;
  const m = id ? findLayerMeta(id) : null;
  return m && !m.children ? m : null;
};

export const PropertiesPanelBody: Component<{ docked?: boolean }> = (props) => (
  <>
    <div
      class="properties-panel__title panel-title"
      onPointerDown={propertiesDrag.down}
      onDblClick={onFloatTitleDblClick('properties', () => !props.docked)}
    >
      <GripHorizontal size={14} class="properties-panel__grip panel-title__grip" />
      <span class="panel-title__name">Properties</span>
      <div class="properties-panel__title-actions">
        <PinButton id="properties" />
        <Show when={!props.docked}>
          <FloatCollapseButton id="properties" />
        </Show>
        <button
          class="button button--icon panel-title__close"
          data-tip="Close"
          aria-label="Close properties panel"
          onClick={() => togglePropertiesPanel(false)}
        >
          <X size={14} />
        </button>
      </div>
    </div>

    <div class="properties-panel__body" data-testid="properties-body">
      {/* The Text tool's settings (v0.267.0; they were a floating window). */}
      <Show when={toolState.tool === 'text'}>
        <TextProperties />
      </Show>
      {/* A vector layer: the selected shapes first (v0.260.0), then the
          layer's own look below. */}
      <Show when={activeVectorSel()}>{(sel) => <VectorProperties sel={sel()} />}</Show>
      <Show when={activeAdjustment()?.id} keyed>
        {/* Keyed on the layer id: switching layers mounts a fresh editor, so
            one layer's undo baseline never leaks into the next. */}
        {(id) => <AdjustmentEditor node={() => findLayerMeta(id)!} />}
      </Show>
      <Show
        when={activeLayer()?.id}
        keyed
        fallback={<p class="properties-panel__empty">Select a layer to edit its settings.</p>}
      >
        {(id) => <LayerLookEditor node={() => findLayerMeta(id)!} />}
      </Show>
    </div>
  </>
);

/** The floating window (placement 'home'/'float'); docked form lives in DockZone. */
const PropertiesPanel: Component = () => (
  <div
    ref={setPropertiesPanelEl}
    class="properties-panel"
    data-float-panel="properties"
    classList={{ 'properties-panel--tablet-default': tabletDefault(), ...floatCollapsedClass('properties', true), ...floatDropClass('properties') }}
    style={{ ...(tabletDefault() ? {} : { left: `${panelPos().x}px`, top: `${panelPos().y}px` }), ...panelSizeStyle('properties'), 'z-index': floatZ('properties') }}
    role="dialog"
    aria-label="Properties"
  >
    <PropertiesPanelBody />
    <FloatResizeHandles
      getEl={() => propertiesPanelEl}
      min={FLOAT_RESIZE.properties.min}
      onResize={(r) => {
        setPanelPos({ x: r.x, y: r.y });
        setPanelSize('properties', { w: r.w, h: r.h });
      }}
    />
  </div>
);

export default PropertiesPanel;
