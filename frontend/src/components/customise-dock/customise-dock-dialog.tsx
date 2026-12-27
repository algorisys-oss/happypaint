import { type Component, For, onCleanup, Show } from 'solid-js';
import { pushEscape } from '../../utils/escape-stack';
import {
  closeCustomiseDock,
  customiseDockOpen,
  dockHidden,
  dockHiddenCount,
  resetDock,
  setDockHidden,
  VECTOR_DOCK,
} from '../../state/vector-dock-prefs';
import './customise-dock-dialog.css';

/**
 * Customise toolbar (vector toolbox, v0.259.1): tick the vector tools the
 * dock shows. A group whose tools are all hidden leaves the dock; Reset
 * shows every tool again. Opened from the dock's VECTOR heading, Settings ▸
 * Interface or the command palette.
 */
export const CustomiseDockDialog: Component = () => (
  <Show when={customiseDockOpen()}>
    <Body />
  </Show>
);

const Body: Component = () => {
  onCleanup(pushEscape(closeCustomiseDock));
  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeCustomiseDock()}>
      <div class="dialog customise-dock" role="dialog" aria-label="Customise the vector toolbar" data-testid="customise-dock">
        <h2 class="dialog__title">Customise the vector toolbar</h2>
        <p class="dialog__hint">
          Untick a tool to leave it out of the vector dock; its shortcut (if it has one) and the command palette still reach it. Navigation, the selection tools,
          undo and redo are shared with the paint dock and always show.
        </p>
        <div class="customise-dock__groups">
          <For each={VECTOR_DOCK}>
            {(g) => (
              <fieldset class="customise-dock__group">
                <legend>{g.group}</legend>
                <For each={g.items}>
                  {(it) => (
                    <label class="customise-dock__item">
                      <input
                        type="checkbox"
                        data-testid={`customise-${it.key}`}
                        checked={!dockHidden(it.key)}
                        onChange={(e) => setDockHidden(it.key, !e.currentTarget.checked)}
                      />
                      {it.label}
                    </label>
                  )}
                </For>
              </fieldset>
            )}
          </For>
        </div>
        <div class="dialog__buttons">
          <button class="button" data-testid="customise-reset" disabled={dockHiddenCount() === 0} onClick={() => resetDock()}>
            Reset
          </button>
          <button class="button button--primary" data-testid="customise-done" onClick={() => closeCustomiseDock()}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
