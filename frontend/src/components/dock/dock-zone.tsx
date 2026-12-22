import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import Columns3 from 'lucide-solid/icons/columns-3';
import PictureInPicture2 from 'lucide-solid/icons/picture-in-picture-2';
import Rows3 from 'lucide-solid/icons/rows-3';
import X from 'lucide-solid/icons/x';
import type { DockPanelId, DockSide } from '../../state/dock-store';
import { CLOSE_PANEL, DockedPanelBody, isPanelOpen as isOpen, PANEL_LABEL, tabTearOff } from './panel-registry';
import { createGroupDrag, groupWindowEl } from './float-group-window';
import {
  activeDockTab,
  dockPreview,
  dockWeight,
  floatDockedAsGroup,
  groupMinSize,
  hostedMinWidth,
  isDockCollapsed,
  isDockTabbed,
  panelsDockedTo,
  renderedDockWidth,
  setActiveDockTab,
  setDockTabbed,
  setDockWeights,
  setDockWidth,
  setGroupRect,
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
 *
 * The panels docked here also leave TOGETHER, as one floating group (artist
 * feedback round 38): drag the tab strip's empty space, or press Float
 * (an icon in the strip; a button at the foot of a stacked dock). Dropping a group back on a side docks it whole
 * (`float-group-window.tsx`, `dockGroup`).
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

  /** Drawn width: never narrower than the docked panels' content. A narrower
   *  dock cut off Layers' row ⋯ buttons and its Opacity slider. */
  const width = () => renderedDockWidth(props.side, openIds());

  let zoneEl: HTMLDivElement | undefined;

  /** Float this side's open panels as one group at `at` (default: just inside
   *  the dock, clear of the edge so it doesn't read as a dock drop). */
  const floatTogether = (at?: { x: number; y: number }): string | null => {
    const r = zoneEl?.getBoundingClientRect();
    if (!r) return null;
    const ids = openIds();
    const tmp = floatDockedAsGroup(props.side, ids, { x: 0, y: 0, w: 0, h: 0 });
    if (!tmp) return null;
    const min = groupMinSize(tmp);
    const w = Math.max(min.w, Math.round(r.width));
    const h = Math.max(min.h, Math.min(Math.round(r.height), 560));
    const x = at?.x ?? (props.side === 'left' ? r.left + 64 : r.right - w - 64);
    const y = at?.y ?? r.top + 24;
    setGroupRect(tmp, { x, y, w, h });
    return tmp;
  };

  /**
   * Pointer-down on the tab strip's empty space: past 6px, the whole side
   * floats as one group under the pointer and the gesture becomes that
   * group's own drag — so it can be dropped on the other side, or back.
   */
  const onStripDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('.dock__tab, button')) return;
    const r = zoneEl?.getBoundingClientRect();
    if (!r) return;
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
      // Keep the grab point under the pointer: the group's strip sits where
      // this one was, so the window starts at the dock's own corner.
      const gid = floatTogether({ x: r.left + (ev.clientX - startX), y: r.top + (ev.clientY - startY) });
      if (gid) createGroupDrag(gid, () => groupWindowEl(gid)).begin(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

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
  // The drag starts from the width on screen and stops at the hosted panels'
  // minimum, so pulling past it and back has no dead zone.
  const onWidthDown = (e: PointerEvent) => {
    e.preventDefault();
    const startW = width();
    const minW = hostedMinWidth(openIds());
    const startX = e.clientX;
    const id = e.pointerId;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const d = (ev.clientX - startX) * (props.side === 'right' ? -1 : 1);
      setDockWidth(props.side, Math.max(minW, startW + d));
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
        ref={zoneEl}
        class="dock"
        classList={{
          'dock--left': props.side === 'left',
          'dock--right': props.side === 'right',
          'dock--tab-target': tabHint(),
        }}
        style={{ width: `${width()}px` }}
      >
        <div class="dock__resize" aria-label="Resize dock" onPointerDown={onWidthDown} />
        <Show when={tabbed()}>
          {/* The strip IS the title bar in this mode: it carries the name, the
              tear-off drag and the close, and CSS strips those three from the
              panel's own title row below so nothing is said twice. */}
          <div
            class="dock__tabs"
            role="tablist"
            aria-label={`${props.side} dock panels`}
            onPointerDown={onStripDown}
          >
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
              class="dock__tabs-mode dock__float-all"
              data-tip="Float these panels together, as one group"
              aria-label="Float panels together"
              onClick={() => floatTogether()}
            >
              <PictureInPicture2 size={13} />
            </button>
            <button
              class="dock__tabs-mode dock__tabs-mode--next"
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
          <div class="dock__foot">
            <button
              class="dock__tabs-mode dock__tabs-mode--stacked"
              data-tip="Stack these panels as tabs (Photoshop style)"
              aria-label="Tab panels"
              onClick={() => setDockTabbed(props.side, true)}
            >
              <Columns3 size={13} />
              <span>Tabs</span>
            </button>
            <button
              class="dock__tabs-mode dock__tabs-mode--stacked"
              data-tip="Float these panels together, as one group"
              aria-label="Float panels together"
              onClick={() => floatTogether()}
            >
              <PictureInPicture2 size={13} />
              <span>Float</span>
            </button>
          </div>
        </Show>
      </div>
    </Show>
  );
};

export default DockZone;
