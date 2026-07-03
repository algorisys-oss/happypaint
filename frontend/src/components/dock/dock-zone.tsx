import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import LayerPanel from '../layer-panel/layer-panel';
import { BrushPanelBody, brushMaximized, setBrushPanelEl } from '../toolbar/toolbar';
import { BrushLibraryBody, brushLibraryOpen } from '../brush-panel/brush-library';
import type { DockPanelId, DockSide } from '../../state/dock-store';
import {
  activeDockTab,
  dockWidth,
  panelsDockedTo,
  setActiveDockTab,
  setDockWidth,
} from '../../state/dock-store';
import { uiState } from '../../state/ui-store';

/**
 * DockZone — one side dock (left or right of the canvas stage). Renders the
 * panels docked to its side; when more than one is docked AND open, they
 * tab-stack with a tab strip on top (Krita/Photoshop style). The inner edge
 * carries a col-resize handle (width persisted per side in dock-store).
 * Panels tear off by dragging their own title bars (each panel owns that);
 * the zone only hosts them.
 */

const PANEL_LABEL: Record<DockPanelId, string> = { layers: 'Layers', brush: 'Brush', library: 'Brushes' };

const isOpen = (id: DockPanelId): boolean =>
  id === 'layers'
    ? uiState.layersPanelOpen
    : id === 'brush'
      ? uiState.brushPanelOpen && !brushMaximized()
      : brushLibraryOpen();

const DockZone: Component<{ side: DockSide }> = (props) => {
  const openIds = () => panelsDockedTo(props.side).filter(isOpen);
  const active = (): DockPanelId | null => {
    const ids = openIds();
    const a = activeDockTab(props.side);
    return a && ids.includes(a) ? a : (ids[0] ?? null);
  };

  // Window-level listeners (not pointer capture): the handle is 8px wide and
  // the pointer leaves it immediately; window listeners track the whole drag.
  const onResizeDown = (e: PointerEvent) => {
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

  return (
    <Show when={openIds().length > 0}>
      <div
        class="dock"
        classList={{ 'dock--left': props.side === 'left', 'dock--right': props.side === 'right' }}
        style={{ width: `${dockWidth(props.side)}px` }}
      >
        <div class="dock__resize" aria-label="Resize dock" onPointerDown={onResizeDown} />
        <Show when={openIds().length > 1}>
          <div class="dock__tabs" role="tablist">
            <For each={openIds()}>
              {(id) => (
                <button
                  role="tab"
                  aria-selected={active() === id}
                  classList={{ 'is-active': active() === id }}
                  onClick={() => setActiveDockTab(props.side, id)}
                >
                  {PANEL_LABEL[id]}
                </button>
              )}
            </For>
          </div>
        </Show>
        <div class="dock__body">
          <Show when={active() === 'layers'}>
            <LayerPanel />
          </Show>
          <Show when={active() === 'brush'}>
            <div ref={setBrushPanelEl} class="brush-panel brush-panel--docked">
              <BrushPanelBody />
            </div>
          </Show>
          <Show when={active() === 'library'}>
            <div class="brush-lib brush-lib--docked">
              <BrushLibraryBody />
            </div>
          </Show>
        </div>
      </div>
    </Show>
  );
};

export default DockZone;
