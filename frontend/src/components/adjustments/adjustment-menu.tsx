import { type Component, For, Show } from 'solid-js';
import type { AdjustmentKind } from '../../engine/adjustments/adjustment-renderer';
import { ADJUSTMENT_LABELS, ADJUSTMENT_SECTIONS } from '../../state/adjustments-store';
import { setTool } from '../../state/tool-store';

const TOOL_LABELS = { liquify: 'Liquify (brush tool)' } as const;

/**
 * The Adjustments menu's items — every kind in display order, under
 * Photoshop's category names (Color · Blur · … · Render).
 *
 * Shared, because the menu now hangs off two surfaces: the tool strip's wand
 * and the Layers panel header (v0.176.5 — artists work in the Layers panel and
 * forget adjustments exist somewhere else entirely). One list means the two can
 * never drift apart. Each host passes its own class names so the items inherit
 * whichever menu is drawing them. A section's tools (Liquify) switch tool and
 * then `onClose` the host's menu.
 */
const AdjustmentMenuItems: Component<{
  itemClass: string;
  dividerClass: string;
  headerClass: string;
  onPick: (kind: AdjustmentKind) => void;
  onClose: () => void;
}> = (props) => (
  <For each={ADJUSTMENT_SECTIONS}>
    {(section, i) => (
      <>
        <Show when={i() > 0}>
          <div class={props.dividerClass} />
        </Show>
        <div class={props.headerClass} role="presentation">
          {section.title}
        </div>
        <For each={section.kinds}>
          {(kind) => (
            <button class={props.itemClass} role="menuitem" onClick={() => props.onPick(kind)}>
              {ADJUSTMENT_LABELS[kind]}
            </button>
          )}
        </For>
        <For each={section.tools ?? []}>
          {(tool) => (
            <button
              class={props.itemClass}
              role="menuitem"
              onClick={() => {
                setTool(tool);
                props.onClose();
              }}
            >
              {TOOL_LABELS[tool]}
            </button>
          )}
        </For>
      </>
    )}
  </For>
);

export default AdjustmentMenuItems;
