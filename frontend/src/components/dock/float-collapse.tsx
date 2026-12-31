import { For, Show, type Component } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { PANEL_ICON, PANEL_LABEL } from './panel-meta';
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
  <Show when={!isFloatCollapsed(props.id)} fallback={<FloatChip id={props.id} />}>
  <button
    class={`${props.class ?? 'button button--icon'} panel-title__collapse`}
    data-tip={isFloatCollapsed(props.id) ? 'Expand panel' : 'Collapse to title (double-click the title)'}
    aria-label={isFloatCollapsed(props.id) ? 'Expand panel' : 'Collapse panel to its title'}
    aria-expanded={!isFloatCollapsed(props.id)}
    onClick={() => toggleFloatCollapsed(props.id)}
  >
    {isFloatCollapsed(props.id) ? <ChevronRight size={props.size ?? 14} /> : <ChevronDown size={props.size ?? 14} />}
  </button>
  </Show>
);

/** Movement (px) past which a press on a chip is a drag, not a tap. */
const CHIP_TAP_SLOP = 6;

/**
 * A folded floating window shows only a chip: its icon and name (v0.271.4,
 * Shriraj's feedback — the full title strip was as wide as the panel). One CSS
 * rule (`.panel-float--collapsed .panel-title`) hides every other part of the
 * title, so no panel needs its own folded layout. Tap the chip to unfold;
 * drag it to move the panel: it is not a <button>, so the title's drag
 * (`float-drag.ts`, which ignores buttons) still takes the press, and a press
 * that moved is not a tap. `onToggle` is for a group with one open panel.
 */
export const FloatChip: Component<{ id: DockPanelId; onToggle?: () => void }> = (props) => {
  let at: { x: number; y: number } | null = null;
  const toggle = () => (props.onToggle ? props.onToggle() : toggleFloatCollapsed(props.id));
  const name = () => PANEL_LABEL[props.id];
  return (
    <span
      class="float-chip"
      role="button"
      tabindex={0}
      data-testid={`float-chip-${props.id}`}
      data-tip="Tap to unfold · drag to move"
      aria-label={`Unfold ${name()}`}
      aria-expanded={false}
      onPointerDown={(e) => (at = { x: e.clientX, y: e.clientY })}
      onClick={(e) => {
        // A keyboard click has no pointerdown before it: always a tap.
        const moved = at !== null && Math.hypot(e.clientX - at.x, e.clientY - at.y) > CHIP_TAP_SLOP;
        at = null;
        if (!moved) toggle();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <Dynamic component={PANEL_ICON[props.id]} size={15} />
      <span class="float-chip__name">{name()}</span>
    </span>
  );
};

/**
 * A folded GROUP's chip (v0.273.1, Sumedh's feedback: the old "Layers +2" said
 * neither which panels it held nor whether they were closed): one icon per
 * open panel, the showing one marked. Tap an icon to unfold the group on that
 * panel; drag anywhere on it to move the group.
 */
export const FloatGroupChip: Component<{
  ids: readonly DockPanelId[];
  active: DockPanelId | null;
  onPick: (id: DockPanelId) => void;
}> = (props) => {
  let at: { x: number; y: number } | null = null;
  return (
    <span class="float-chip float-chip--group" role="group" aria-label="Folded panels" onPointerDown={(e) => (at = { x: e.clientX, y: e.clientY })}>
      <For each={props.ids}>
        {(id) => (
          <span
            class="float-chip__icon"
            classList={{ 'is-active': props.active === id }}
            role="button"
            tabindex={0}
            data-testid={`float-chip-${id}`}
            data-tip={`${PANEL_LABEL[id]} — tap to open · drag to move`}
            aria-label={`Unfold ${PANEL_LABEL[id]}`}
            aria-expanded={false}
            onClick={(e) => {
              const moved = at !== null && Math.hypot(e.clientX - at.x, e.clientY - at.y) > CHIP_TAP_SLOP;
              at = null;
              if (!moved) props.onPick(id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                props.onPick(id);
              }
            }}
          >
            <Dynamic component={PANEL_ICON[id]} size={16} />
          </span>
        )}
      </For>
    </span>
  );
};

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
