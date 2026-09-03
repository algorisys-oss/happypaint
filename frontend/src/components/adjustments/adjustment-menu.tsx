import { type Component, For, Show } from 'solid-js';
import type { AdjustmentKind } from '../../engine/adjustments/adjustment-renderer';
import {
  ADJUSTMENT_FILTER_START,
  ADJUSTMENT_GEN_START,
  ADJUSTMENT_KINDS,
  ADJUSTMENT_LABELS,
} from '../../state/adjustments-store';

/**
 * The Adjustments menu's items — every kind in display order, with the two
 * group dividers (colour · filters · generators).
 *
 * Shared, because the menu now hangs off two surfaces: the tool strip's wand
 * and the Layers panel header (v0.176.5 — artists work in the Layers panel and
 * forget adjustments exist somewhere else entirely). One list means the two can
 * never drift apart. Each host passes its own class names so the items inherit
 * whichever menu is drawing them.
 */
const AdjustmentMenuItems: Component<{
  itemClass: string;
  dividerClass: string;
  onPick: (kind: AdjustmentKind) => void;
}> = (props) => (
  <For each={ADJUSTMENT_KINDS}>
    {(kind, i) => (
      <>
        <Show when={i() === ADJUSTMENT_FILTER_START || i() === ADJUSTMENT_GEN_START}>
          <div class={props.dividerClass} />
        </Show>
        <button class={props.itemClass} role="menuitem" onClick={() => props.onPick(kind)}>
          {ADJUSTMENT_LABELS[kind]}
        </button>
      </>
    )}
  </For>
);

export default AdjustmentMenuItems;
