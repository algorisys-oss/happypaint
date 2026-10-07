import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import Columns3 from 'lucide-solid/icons/columns-3';
import Rows3 from 'lucide-solid/icons/rows-3';
import X from 'lucide-solid/icons/x';
import type { DockPanelId, DockSide } from '../../state/dock-store';
import { CLOSE_PANEL, DockedPanelBody, isPanelOpen as isOpen, PANEL_LABEL, tabTearOff } from './panel-registry';
import {
  activeDockTab,
  dockPreview,
  dockWeight,
  dockWidth,
  isDockCollapsed,
  isDockTabbed,
  panelsDockedTo,
  setActiveDockTab,
  setDockTabbed,
  setDockWeights,
  setDockWidth,
  toggleDockCollapsed,
} from '../../state/dock-store';
/**
 * DockZone — one side dock (left or right of the canvas stage). Panels
 * docked to its side stack as **vertical sections** in a user-chosen order
 * (Photoshop/Krita style — e.g. Layers on top, the brush library below,
 * both visible at once): the drop position picks the slot, and the splitter
 * between sections drags to rebalance their heights (persisted flex
 * weights). The inner edge carries a col-resize handle for the dock width.
 * Panels tear off by dragging their own title bars; the zone only hosts.
 *
 * A side can instead run in **tab mode** (v0.177.0): one tab strip, one panel
 * body, the rest one click away. Sections let you watch two panels at once;
 * tabs give the height back to whichever panel you are actually using — a
 * tall Layers list on a laptop is the case that asked for it.
 */

const DockZone: Component<{ side: DockSide }> = (props) => {
  const openIds = () => panelsDockedTo(props.side).filter(isOpen);

  /** Tab mode only earns its row from two panels up: one tab is a title bar
   *  that costs height and says nothing the panel's own chrome doesn't. */
  const tabbed = () => isDockTabbed(props.side) && openIds().length > 1;
  const active = () => activeDockTab(props.side, openIds());

  /**
   * Pointer-down on a tab. Selecting happens immediately (tabs should feel
   * instant), and only the ALREADY-active tab arms a tear-off drag: an
   * inactive tab's panel is not mounted yet, so its drag would measure a
   * detached element. Past a 6px threshold the gesture is handed to that
   * panel's own float drag, so dragging a tab and dragging a title bar are
   * the same code path — including the dock-back-to-an-edge snap.
   */
  const onTabDown = (id: DockPanelId) => (e: PointerEvent) =>
    tabTearOff(e, id, active() === id, () => setActiveDockTab(props.side, id));

  /** Insertion-slot preview: the section index a dragged panel would land in
   *  (null unless a drag is hovering this zone's side; −1 = rail drag). */
  const insertHint = (): number | null => {
    const p = dockPreview();
    return p && p.side === props.side && p.index >= 0 ? Math.min(p.index, openIds().length) : null;
  };

  /** A drag hovering a header on THIS side: releasing joins it as tabs. */
  const tabHint = (): boolean => {
    const p = dockPreview();
    return !!p?.tab && p.side === props.side;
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
        classList={{
          'dock--left': props.side === 'left',
          'dock--right': props.side === 'right',
          'dock--tab-target': tabHint(),
        }}
        style={{ width: `${dockWidth(props.side)}px` }}
      >
        <div class="dock__resize" aria-label="Resize dock" onPointerDown={onWidthDown} />
        <Show when={tabbed()}>
          {/* The strip IS the title bar in this mode: it carries the name, the
              tear-off drag and the close, and CSS strips those three from the
              panel's own title row below so nothing is said twice. */}
          <div class="dock__tabs" role="tablist" aria-label={`${props.side} dock panels`}>
            <For each={openIds()}>
              {(id) => (
                <div
                  class="dock__tab"
                  classList={{ 'is-active': active() === id }}
                  role="tab"
                  tabindex={0}
                  aria-selected={active() === id}
                  title={`${PANEL_LABEL[id]} — drag to tear off`}
                  onPointerDown={onTabDown(id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveDockTab(props.side, id);
                    }
                  }}
                >
                  <span class="dock__tab-label">{PANEL_LABEL[id]}</span>
                  <Show when={active() === id}>
                    <button
                      class="dock__tab-close"
                      aria-label={`Close ${PANEL_LABEL[id]}`}
                      onClick={() => CLOSE_PANEL[id]()}
                    >
                      <X size={12} />
                    </button>
                  </Show>
                </div>
              )}
            </For>
            <button
              class="dock__tabs-mode"
              data-tip="Stack the panels instead of tabbing them"
              aria-label="Stack panels"
              onClick={() => setDockTabbed(props.side, false)}
            >
              <Rows3 size={13} />
            </button>
          </div>
          <div class="dock__section dock__section--tabbed" data-panel={active()}>
            <Show when={active()} keyed>
              {(id) => <DockedPanelBody id={id} />}
            </Show>
          </div>
        </Show>
        <Show when={!tabbed()}>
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
                  <DockedPanelBody id={id} />
                </Show>
              </div>
            </>
          )}
        </For>
        <Show when={insertHint() === openIds().length}>
          <div class="dock__insert-hint" aria-hidden="true" />
        </Show>
        </Show>
        {/* Only offered from two panels up — one panel in a tab strip is just
            a title bar that costs a row of height. */}
        <Show when={!tabbed() && openIds().length > 1}>
          <button
            class="dock__tabs-mode dock__tabs-mode--stacked"
            data-tip="Stack these panels as tabs (Photoshop style)"
            aria-label="Tab panels"
            onClick={() => setDockTabbed(props.side, true)}
          >
            <Columns3 size={13} />
            <span>Tabs</span>
          </button>
        </Show>
      </div>
    </Show>
  );
};

export default DockZone;
