import { type Component, For, Show } from 'solid-js';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import X from 'lucide-solid/icons/x';
import { createFloatDrag } from '../../utils/float-drag';
import {
  applyGroupDrop,
  floatDropPreview,
  floatGroups,
  isGroupPinned,
  groupDropPreview,
  setDockPreview,
  groupMinSize,
  setGroupActive,
  setGroupPos,
  setGroupRect,
  toggleGroupCollapsed,
} from '../../state/dock-store';
import { activeGroupTab } from '../../state/float-groups';
import { CLOSE_PANEL, DockedPanelBody, isPanelOpen, PANEL_LABEL, tabTearOff } from './panel-registry';
import { FloatResizeHandles } from './float-resize-handles';
import './float-group-window.css';
import { floatZ } from '../../state/float-stack';
import { FloatChip } from './float-collapse';

/**
 * FloatGroupWindow — floating panels docked into each other (artist feedback
 * round 23 item 5, v0.190.0). One window, one tab per panel, the active
 * panel's body below: the side dock's tab mode, floating.
 *
 * - Drop a floating panel on another floating panel's title bar (or on this
 *   strip) to join; drag a tab out to float it alone. Down to one panel, the
 *   group dissolves and that panel floats where the group was.
 * - Dragging the strip's empty space moves the whole window; its chevron (or
 *   a double-click) folds it to the strip; ✕ closes every panel in it.
 * - Released at a dock edge, or on a docked panel's header, the whole group
 *   docks as one unit (round 38; `createGroupDrag`).
 * - A closed tab keeps its place: reopening the panel brings it back here.
 *
 * Bodies are the same `DockedPanelBody` the side docks use, inside
 * `dock__section--tabbed`, which hides each panel's own title chrome — the
 * strip says it once.
 */
/**
 * The drag that moves a group window, and docks the whole group when it is
 * released over a dock edge or a docked header (artist feedback round 38).
 * Shared with the side dock, which floats its panels as a group and hands the
 * same gesture on to this (`DockZone`'s tab strip).
 */
export function createGroupDrag(gid: string, getEl: () => HTMLElement | null | undefined) {
  return createFloatDrag(getEl, (pos) => setGroupPos(gid, pos), {
    // A group stays put while any panel in it is pinned (v0.241.12).
    pinned: () => isGroupPinned(gid),
    onMove: (e) => setDockPreview(groupDropPreview(e, getEl())),
    onDrop: (e) => {
      setDockPreview(null);
      applyGroupDrop(gid, e, getEl());
    },
  });
}

/** The live window of group `gid`, if mounted. */
export const groupWindowEl = (gid: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-float-group="${CSS.escape(gid)}"]`);

const FloatGroupWindow: Component<{ gid: string }> = (props) => {
  let el: HTMLDivElement | undefined;
  const g = () => floatGroups()[props.gid];
  const openIds = () => (g()?.members ?? []).filter(isPanelOpen);
  const active = () => (g() ? activeGroupTab(g(), openIds()) : null);
  const collapsed = () => !!g()?.collapsed;

  const drag = createGroupDrag(props.gid, () => el);

  return (
    <Show when={g() && openIds().length > 0}>
      <div
        ref={el}
        class="float-group"
        classList={{
          'panel-float--collapsed': collapsed(),
          'float-group--target': floatDropPreview() === `group:${props.gid}`,
          // Any member pinned: the group stays put, no grips (v0.241.12).
          'panel--pinned': isGroupPinned(props.gid),
        }}
        data-float-group={props.gid}
        style={{
          left: `${g()!.x}px`,
          top: `${g()!.y}px`,
          width: g()!.w !== undefined ? `${g()!.w}px` : undefined,
          height: !collapsed() && g()!.h !== undefined ? `${g()!.h}px` : undefined,
          'z-index': floatZ(`group:${props.gid}`),
        }}
        role="dialog"
        aria-label={`Panel group: ${openIds().map((id) => PANEL_LABEL[id]).join(', ')}`}
      >
        {/* The strip is this window's title bar (`panel-title`, so the shared
            fold rule hides everything after it), its tab bar and its handle. */}
        <div
          class="float-group__strip panel-title dock__tabs"
          role="tablist"
          aria-label="Grouped panels"
          onPointerDown={drag.down}
          onDblClick={(e) => {
            if ((e.target as HTMLElement).closest('.dock__tab, button')) return;
            toggleGroupCollapsed(props.gid);
          }}
        >
          {/* Folded (v0.271.4): only a chip — the active panel's icon and
              name, and how many more panels the group holds. */}
          <Show when={collapsed() && active()}>
            {(id) => <FloatChip id={id()} extra={openIds().length - 1} onToggle={() => toggleGroupCollapsed(props.gid)} />}
          </Show>
          <For each={openIds()}>
            {(id) => (
              <div
                class="dock__tab"
                classList={{ 'is-active': active() === id }}
                role="tab"
                tabindex={0}
                aria-selected={active() === id}
                title={`${PANEL_LABEL[id]} — drag out to float it alone`}
                onPointerDown={(e) => tabTearOff(e, id, active() === id, () => setGroupActive(props.gid, id))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setGroupActive(props.gid, id);
                  }
                }}
              >
                <span class="dock__tab-label">{PANEL_LABEL[id]}</span>
                <Show when={active() === id}>
                  <button class="dock__tab-close" aria-label={`Close ${PANEL_LABEL[id]}`} onClick={() => CLOSE_PANEL[id]()}>
                    <X size={12} />
                  </button>
                </Show>
              </div>
            )}
          </For>
          <span class="float-group__grab" aria-hidden="true" title="Drag to move; drop at a side to dock the whole group" />
          <button
            class="button button--icon float-group__btn"
            data-tip={collapsed() ? 'Unfold' : 'Fold to the tab strip'}
            aria-label={collapsed() ? 'Unfold panel group' : 'Fold panel group'}
            onClick={() => toggleGroupCollapsed(props.gid)}
          >
            {collapsed() ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </button>
          <button
            class="button button--icon float-group__btn"
            data-tip="Close these panels"
            aria-label="Close panel group"
            onClick={() => openIds().forEach((id) => CLOSE_PANEL[id]())}
          >
            <X size={13} />
          </button>
        </div>
        <div class="float-group__body dock__section dock__section--tabbed" data-panel={active() ?? undefined}>
          <Show when={active()} keyed>
            {(id) => <DockedPanelBody id={id} />}
          </Show>
        </div>
        <FloatResizeHandles
          getEl={() => el}
          min={groupMinSize(props.gid)}
          onResize={(r) => setGroupRect(props.gid, r)}
        />
      </div>
    </Show>
  );
};

export default FloatGroupWindow;
