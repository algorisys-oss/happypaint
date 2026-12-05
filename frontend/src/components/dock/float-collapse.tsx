import type { Component } from 'solid-js';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Pin from 'lucide-solid/icons/pin';
import PinOff from 'lucide-solid/icons/pin-off';
import { floatDropPreview, isFloatCollapsed, isPanelPinned, toggleFloatCollapsed, togglePanelPinned, type DockPanelId } from '../../state/dock-store';

/**
 * Fold a FLOATING panel to its title bar (artist feedback round 23) — the
 * docked accordion's chevron, for panels that float over the canvas. The
 * panel root carries `panel-float--collapsed` (see `floatCollapsedClass`), and
 * one CSS rule hides everything after its `.panel-title` row, plus the
 * resize grips, so no panel needs its own collapsed layout.
 */
export const FloatCollapseButton: Component<{ id: DockPanelId; size?: number; class?: string }> = (props) => (
  <button
    class={`${props.class ?? 'button button--icon'} panel-title__collapse`}
    data-tip={isFloatCollapsed(props.id) ? 'Expand panel' : 'Collapse to title (double-click the title)'}
    aria-label={isFloatCollapsed(props.id) ? 'Expand panel' : 'Collapse panel to its title'}
    aria-expanded={!isFloatCollapsed(props.id)}
    onClick={() => toggleFloatCollapsed(props.id)}
  >
    {isFloatCollapsed(props.id) ? <ChevronRight size={props.size ?? 14} /> : <ChevronDown size={props.size ?? 14} />}
  </button>
);

/**
 * Pin a panel where it is (v0.241.12, tester request): while pinned it cannot
 * be dragged, docked, undocked or resized — no accidental moves while
 * working. In every panel's title, docked or floating, beside the fold button.
 */
export const PinButton: Component<{ id: DockPanelId; size?: number; class?: string }> = (props) => (
  <button
    class={`${props.class ?? 'button button--icon'} panel-title__pin`}
    classList={{ 'is-active': isPanelPinned(props.id) }}
    data-testid={`pin-${props.id}`}
    data-tip={isPanelPinned(props.id) ? 'Unpin — let the panel move again' : 'Pin — keep the panel where it is'}
    aria-label={isPanelPinned(props.id) ? 'Unpin panel' : 'Pin panel in place'}
    aria-pressed={isPanelPinned(props.id)}
    onClick={() => togglePanelPinned(props.id)}
  >
    {isPanelPinned(props.id) ? <Pin size={props.size ?? 14} /> : <PinOff size={props.size ?? 14} />}
  </button>
);

/** classList entry for a floating panel's root element. */
export const floatCollapsedClass = (id: DockPanelId, floating: boolean): Record<string, boolean> => ({
  'panel-float--collapsed': floating && isFloatCollapsed(id),
  // Pinned (v0.241.12): the shared drag refuses to move it, CSS hides its
  // resize grips.
  'panel--pinned': isPanelPinned(id),
});

/**
 * Double-click on a floating panel's title folds it, as in Photoshop. Clicks
 * that land on the title's own buttons/fields are theirs, not the title's.
 */
export const onFloatTitleDblClick = (id: DockPanelId, floating: () => boolean) => (e: MouseEvent): void => {
  if (!floating()) return;
  if ((e.target as HTMLElement).closest('button, input, select, textarea')) return;
  toggleFloatCollapsed(id);
};

/**
 * A floating panel's window, as a drop target for another panel (v0.190.0):
 * spread onto its root. `data-float-panel` is what the drop hit-test looks
 * for; the class lights the window up while a dragged panel hovers its title.
 */
export const floatDropClass = (id: DockPanelId): Record<string, boolean> => ({
  'float-drop-target': floatDropPreview() === `panel:${id}`,
});
