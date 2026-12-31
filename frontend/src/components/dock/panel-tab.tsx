import { Show, type Component } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import X from 'lucide-solid/icons/x';
import type { DockPanelId } from '../../state/dock-store';
import { PANEL_ICON, PANEL_LABEL } from './panel-meta';

/** A press this soon (ms) after a tab was picked can't close it: picking a tab
 *  moves the strip, so the second tap of a double tap may land on the new ✕. */
const CLOSE_GUARD_MS = 400;

/**
 * One tab of a side dock or a floating group (v0.273.1, Sumedh's feedback):
 * the open panel shows its icon and name, the others only their icon, so more
 * tabs fit; the name is the tooltip and the accessible name.
 */
export const PanelTab: Component<{
  id: DockPanelId;
  active: boolean;
  /** What dragging the tab does, for the tooltip. */
  hint: string;
  onPointerDown: (e: PointerEvent) => void;
  onSelect: () => void;
  onClose: () => void;
}> = (props) => {
  let pickedAt = -Infinity;
  return (
    <div
      class="dock__tab"
      classList={{ 'is-active': props.active }}
      role="tab"
      tabindex={0}
      data-tab={props.id}
      aria-selected={props.active}
      aria-label={PANEL_LABEL[props.id]}
      data-tip={`${PANEL_LABEL[props.id]} — ${props.hint}`}
      onPointerDown={(e) => {
        if (!props.active) pickedAt = performance.now();
        props.onPointerDown(e);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return; // the ✕ has its own keys
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          props.onSelect();
        }
      }}
    >
      <Dynamic component={PANEL_ICON[props.id]} size={14} />
      <Show when={props.active}>
        <span class="dock__tab-label">{PANEL_LABEL[props.id]}</span>
        <button
          class="dock__tab-close"
          aria-label={`Close ${PANEL_LABEL[props.id]}`}
          onClick={() => {
            if (performance.now() - pickedAt > CLOSE_GUARD_MS) props.onClose();
          }}
        >
          <X size={12} />
        </button>
      </Show>
    </div>
  );
};
