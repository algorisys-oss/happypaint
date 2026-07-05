import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import LayerPanel from '../layer-panel/layer-panel';
import { BrushPanelBody, brushMaximized, ColorPanelBody, setBrushPanelEl, setColorPanelEl } from '../toolbar/toolbar';
import { BrushLibraryBody, brushLibraryOpen } from '../brush-panel/brush-library';
import { ReferenceBody, setRefPanelEl } from '../reference-window/reference-window';
import { PalettePanelBody, setPalettePanelEl } from '../palette-panel/palette-panel';
import type { DockPanelId, DockSide } from '../../state/dock-store';
import {
  dockPreview,
  dockWeight,
  dockWidth,
  isDockCollapsed,
  panelsDockedTo,
  setDockWeights,
  setDockWidth,
  toggleDockCollapsed,
} from '../../state/dock-store';
import { uiState } from '../../state/ui-store';
import { colorState } from '../../state/color-store';

/**
 * DockZone — one side dock (left or right of the canvas stage). Panels
 * docked to its side stack as **vertical sections** in a user-chosen order
 * (Photoshop/Krita style — e.g. Layers on top, the brush library below,
 * both visible at once): the drop position picks the slot, and the splitter
 * between sections drags to rebalance their heights (persisted flex
 * weights). The inner edge carries a col-resize handle for the dock width.
 * Panels tear off by dragging their own title bars; the zone only hosts.
 */

const PANEL_LABEL: Record<DockPanelId, string> = {
  layers: 'Layers',
  brush: 'Brush',
  library: 'Brushes',
  reference: 'Reference',
  color: 'Color',
  palettes: 'Palettes',
};

const isOpen = (id: DockPanelId): boolean =>
  id === 'layers'
    ? uiState.layersPanelOpen
    : id === 'brush'
      ? uiState.brushPanelOpen && !brushMaximized()
      : id === 'reference'
        ? uiState.referenceOpen
        : id === 'color'
          ? colorState.pickerOpen
          : id === 'palettes'
            ? uiState.palettesOpen
            : brushLibraryOpen();

const DockZone: Component<{ side: DockSide }> = (props) => {
  const openIds = () => panelsDockedTo(props.side).filter(isOpen);

  /** Insertion-slot preview: the section index a dragged panel would land in
   *  (null unless a drag is hovering this zone's side; −1 = rail drag). */
  const insertHint = (): number | null => {
    const p = dockPreview();
    return p && p.side === props.side && p.index >= 0 ? Math.min(p.index, openIds().length) : null;
  };

  // Window-level listeners (not pointer capture): the handles are a few px
  // wide and the pointer leaves them immediately.
  const onWidthDown = (e: PointerEvent) => {
    e.preventDefault();
    const startW = dockWidth(props.side);
    const startX = e.clientX;
    const id = e.pointerId;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const d = (ev.clientX - startX) * (props.side === 'right' ? -1 : 1);
      setDockWidth(props.side, startW + d);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  /** Splitter between section i and i+1: convert the pixel delta into the
   *  pair's shared weight space, keeping their sum constant. */
  const onSplitDown = (above: DockPanelId, below: DockPanelId) => (e: PointerEvent) => {
    e.preventDefault();
    const zone = (e.currentTarget as HTMLElement).closest('.dock');
    const secs = zone ? Array.from(zone.querySelectorAll('.dock__section')) : [];
    const aEl = secs.find((s) => s.getAttribute('data-panel') === above);
    const bEl = secs.find((s) => s.getAttribute('data-panel') === below);
    if (!aEl || !bEl) return;
    const aH = aEl.getBoundingClientRect().height;
    const bH = bEl.getBoundingClientRect().height;
    const wa0 = dockWeight(above);
    const wb0 = dockWeight(below);
    const pxPerWeight = (aH + bH) / (wa0 + wb0);
    const startY = e.clientY;
    const id = e.pointerId;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dw = (ev.clientY - startY) / pxPerWeight;
      setDockWeights(above, below, wa0 + dw, wb0 - dw);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <Show when={openIds().length > 0}>
      <div
        class="dock"
        classList={{ 'dock--left': props.side === 'left', 'dock--right': props.side === 'right' }}
        style={{ width: `${dockWidth(props.side)}px` }}
      >
        <div class="dock__resize" aria-label="Resize dock" onPointerDown={onWidthDown} />
        <For each={openIds()}>
          {(id, i) => (
            <>
              <Show when={insertHint() === i()}>
                <div class="dock__insert-hint" aria-hidden="true" />
              </Show>
              <Show when={i() > 0 && !(isDockCollapsed(openIds()[i() - 1]) && isDockCollapsed(id))}>
                <div
                  class="dock__splitter"
                  aria-label="Resize sections"
                  onPointerDown={onSplitDown(openIds()[i() - 1], id)}
                />
              </Show>
              <div
                class="dock__section"
                classList={{ 'dock__section--collapsed': isDockCollapsed(id) }}
                data-panel={id}
                style={isDockCollapsed(id) ? undefined : { flex: `${dockWeight(id)} 1 0%` }}
              >
                <Show
                  when={!isDockCollapsed(id)}
                  fallback={
                    // Accordion strip: collapsed sections hold only their
                    // title; the freed space flows to the expanded ones.
                    <button
                      class="dock__section-strip"
                      aria-expanded={false}
                      onClick={() => toggleDockCollapsed(id)}
                    >
                      <span class="dock__section-chevron">▸</span>
                      {PANEL_LABEL[id]}
                    </button>
                  }
                >
                  <Show when={id === 'layers'}>
                    <LayerPanel />
                  </Show>
                  <Show when={id === 'brush'}>
                    <div ref={setBrushPanelEl} class="brush-panel brush-panel--docked">
                      <BrushPanelBody />
                    </div>
                  </Show>
                  <Show when={id === 'library'}>
                    <div class="brush-lib brush-lib--docked">
                      <BrushLibraryBody />
                    </div>
                  </Show>
                  <Show when={id === 'reference'}>
                    <div ref={setRefPanelEl} class="ref-window ref-window--docked">
                      <ReferenceBody docked />
                    </div>
                  </Show>
                  <Show when={id === 'color'}>
                    <div ref={setColorPanelEl} class="toolbar__color-popover toolbar__color-popover--docked">
                      <ColorPanelBody docked />
                    </div>
                  </Show>
                  <Show when={id === 'palettes'}>
                    <div ref={setPalettePanelEl} class="palette-panel--docked">
                      <PalettePanelBody docked />
                    </div>
                  </Show>
                </Show>
              </div>
            </>
          )}
        </For>
        <Show when={insertHint() === openIds().length}>
          <div class="dock__insert-hint" aria-hidden="true" />
        </Show>
      </div>
    </Show>
  );
};

export default DockZone;
