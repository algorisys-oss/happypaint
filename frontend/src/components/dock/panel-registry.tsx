import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import LayerPanel, { layersDrag } from '../layer-panel/layer-panel';
import { brushDrag, BrushPanelBody, brushMaximized, colorDrag, ColorPanelBody, setBrushPanelEl, setColorPanelEl } from '../toolbar/toolbar';
import { BrushLibraryBody, brushLibraryOpen, closeBrushLibrary, libDrag, setLibEl } from '../brush-panel/brush-library';
import { refDrag, ReferenceBody, setRefPanelEl } from '../reference-window/reference-window';
import { palDrag, PalettePanelBody, setPalettePanelEl } from '../palette-panel/palette-panel';
import { alignDrag, AlignPanelBody, setAlignPanelEl } from '../align-panel/align-panel';
import { propertiesDrag, PropertiesPanelBody, setPropertiesPanelEl } from '../properties-panel/properties-panel';
import { setTextPanelEl, textDrag, TextPanelBody } from '../text-panel/text-panel';
import { navigatorDrag, NavigatorPanelBody, setNavigatorPanelEl } from '../navigator-panel/navigator-panel';
import { historyDrag, HistoryPanelBody, setHistoryPanelEl } from '../history-panel/history-panel';
import type { DockPanelId } from '../../state/dock-store';
import { setTextPanelOpen, toolState } from '../../state/tool-store';
import {
  setBrushPanelOpen,
  setLayersPanelOpen,
  toggleAlignPanel,
  togglePalettes,
  toggleHistoryPanel,
  toggleNavigatorPanel,
  togglePropertiesPanel,
  toggleReference,
  uiState,
} from '../../state/ui-store';
import { colorState, togglePicker } from '../../state/color-store';

/**
 * panel-registry — what every dockable panel is, in one place (v0.190.0):
 * its label, its own tear-off drag, how to close it, whether it is open, and
 * its body in hosted form. The side docks (DockZone) and floating panel groups
 * (FloatGroupWindow) both host panels through this, so a tab behaves the same
 * whichever window it sits in. Each map is a `Record<DockPanelId, …>`: a new
 * panel id is a compile error here until it is wired.
 */

export const PANEL_LABEL: Record<DockPanelId, string> = {
  layers: 'Layers',
  brush: 'Brush',
  library: 'Brushes',
  reference: 'Reference',
  color: 'Color',
  palettes: 'Palettes',
  align: 'Transform & Align',
  properties: 'Properties',
  text: 'Text',
  navigator: 'Navigator',
  history: 'Undo History',
};

/** Each panel's own tear-off drag, so a tab drags exactly like its title bar. */
export const PANEL_DRAG: Record<DockPanelId, { begin: (e: PointerEvent) => void }> = {
  layers: layersDrag,
  brush: brushDrag,
  library: libDrag,
  reference: refDrag,
  color: colorDrag,
  palettes: palDrag,
  align: alignDrag,
  properties: propertiesDrag,
  text: textDrag,
  navigator: navigatorDrag,
  history: historyDrag,
};

/** Closing a panel from its tab — the counterpart of `isOpen` below. */
export const CLOSE_PANEL: Record<DockPanelId, () => void> = {
  layers: () => setLayersPanelOpen(false),
  brush: () => setBrushPanelOpen(false),
  library: () => closeBrushLibrary(),
  reference: () => toggleReference(false),
  color: () => togglePicker(false),
  palettes: () => togglePalettes(false),
  align: () => toggleAlignPanel(false),
  properties: () => togglePropertiesPanel(false),
  text: () => setTextPanelOpen(false),
  navigator: () => toggleNavigatorPanel(false),
  history: () => toggleHistoryPanel(false),
};

// A Record, not a ternary chain: the chain's last branch was a fallback, so a
// new panel id silently took the brush library's open state (v0.189.0).
export const PANEL_OPEN: Record<DockPanelId, () => boolean> = {
  layers: () => uiState.layersPanelOpen,
  brush: () => uiState.brushPanelOpen && !brushMaximized(),
  library: () => brushLibraryOpen(),
  reference: () => uiState.referenceOpen,
  color: () => colorState.pickerOpen,
  palettes: () => uiState.palettesOpen,
  align: () => uiState.alignOpen,
  properties: () => uiState.propertiesOpen,
  // Under any tool once docked: setTool leaves a docked panel's flag alone.
  text: () => toolState.textPanelOpen,
  navigator: () => uiState.navigatorOpen,
  history: () => uiState.historyOpen,
};
export const isPanelOpen = (id: DockPanelId): boolean => PANEL_OPEN[id]();

/** One docked panel's body, keyed by id — shared by the section and tab layouts. */
export const DockedPanelBody: Component<{ id: DockPanelId }> = (props) => (
  <>
    <Show when={props.id === 'layers'}>
      <LayerPanel />
    </Show>
    <Show when={props.id === 'brush'}>
      <div ref={setBrushPanelEl} class="brush-panel brush-panel--docked">
        <BrushPanelBody />
      </div>
    </Show>
    <Show when={props.id === 'library'}>
      <div ref={setLibEl} class="brush-lib brush-lib--docked">
        <BrushLibraryBody />
      </div>
    </Show>
    <Show when={props.id === 'reference'}>
      <div ref={setRefPanelEl} class="ref-window ref-window--docked">
        <ReferenceBody docked />
      </div>
    </Show>
    <Show when={props.id === 'color'}>
      <div ref={setColorPanelEl} class="toolbar__color-popover toolbar__color-popover--docked">
        <ColorPanelBody docked />
      </div>
    </Show>
    <Show when={props.id === 'palettes'}>
      <div ref={setPalettePanelEl} class="palette-panel--docked">
        <PalettePanelBody docked />
      </div>
    </Show>
    <Show when={props.id === 'align'}>
      <div ref={setAlignPanelEl} class="align-panel--docked">
        <AlignPanelBody docked />
      </div>
    </Show>
    <Show when={props.id === 'properties'}>
      <div ref={setPropertiesPanelEl} class="properties-panel--docked">
        <PropertiesPanelBody docked />
      </div>
    </Show>
    <Show when={props.id === 'text'}>
      <div ref={setTextPanelEl} class="text-panel--docked">
        <TextPanelBody docked />
      </div>
    </Show>
    <Show when={props.id === 'navigator'}>
      <div ref={setNavigatorPanelEl} class="dock-window--docked">
        <NavigatorPanelBody docked />
      </div>
    </Show>
    <Show when={props.id === 'history'}>
      <div ref={setHistoryPanelEl} class="dock-window--docked">
        <HistoryPanelBody docked />
      </div>
    </Show>
  </>
);

/**
 * Pointer-down on a panel tab. Selecting happens at once (tabs should feel
 * instant), and only the ALREADY-active tab arms a tear-off: an inactive tab's
 * panel is not mounted, so its drag would measure a detached element. Past a
 * 6px threshold the gesture becomes that panel's own float drag, so dragging a
 * tab and dragging a title bar are the same code path.
 */
export function tabTearOff(e: PointerEvent, id: DockPanelId, wasActive: boolean, select: () => void): void {
  if ((e.target as HTMLElement).closest('button')) return; // the tab's own ✕
  e.stopPropagation(); // a group's strip would otherwise start moving the window
  select();
  if (!wasActive) return;
  const startX = e.clientX;
  const startY = e.clientY;
  const pid = e.pointerId;
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
    stop();
    PANEL_DRAG[id].begin(ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}
