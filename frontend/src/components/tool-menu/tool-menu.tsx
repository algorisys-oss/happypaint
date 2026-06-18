import { type Component, type JSX, createSignal, For, Show } from 'solid-js';
import './tool-menu.css';

/**
 * tool-menu — a small labelled dropdown for grouping topbar actions (File,
 * Capture, …). Mirrors view-menu's backdrop-to-close pattern, but its items are
 * *actions* (icon + label, optional active state) rather than checkboxes. The
 * menu closes after an item is chosen. Keeps the top bar from sprawling into a
 * dozen loose icons.
 */

export interface ToolMenuItem {
  /** Item label (omit for a divider). */
  label?: string;
  icon?: () => JSX.Element;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  /** Render a divider instead of a button (label/onClick ignored). */
  divider?: boolean;
}

interface ToolMenuProps {
  /** Top-button icon. */
  icon: () => JSX.Element;
  /** Accessible label + hover tip for the top button. */
  label: string;
  items: () => ToolMenuItem[];
  /** Light up the top button (e.g. recording in progress). */
  buttonActive?: () => boolean;
  /** Extra classes for the top button (e.g. the red record dot). */
  buttonClass?: () => Record<string, boolean>;
}

const ToolMenu: Component<ToolMenuProps> = (props) => {
  const [open, setOpen] = createSignal(false);

  return (
    <div class="tool-menu">
      <button
        class="button button--icon tip-right"
        classList={{ 'is-active': open() || !!props.buttonActive?.(), ...(props.buttonClass?.() ?? {}) }}
        data-tip={props.label}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={open()}
        onClick={() => setOpen((o) => !o)}
      >
        {props.icon()}
      </button>
      <Show when={open()}>
        <div class="tool-menu__backdrop" onClick={() => setOpen(false)} />
        <div class="tool-menu__menu" role="menu">
          <For each={props.items()}>
            {(item) =>
              item.divider ? (
                <div class="tool-menu__divider" />
              ) : (
                <button
                  class="tool-menu__item"
                  classList={{ 'is-active': item.active }}
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    item.onClick?.();
                    setOpen(false);
                  }}
                >
                  <span class="tool-menu__icon">
                    <Show when={item.icon}>{item.icon!()}</Show>
                  </span>
                  <span>{item.label}</span>
                </button>
              )
            }
          </For>
        </div>
      </Show>
    </div>
  );
};

export default ToolMenu;
