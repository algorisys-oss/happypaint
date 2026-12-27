import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import { clearNotice, uiState } from '../../state/ui-store';

/**
 * Notice — a transient toast for brief status messages (e.g. "Convert to paint
 * layer to draw"). Driven by `uiState.notice` / `flashNotice()`. A notice from
 * `flashNoticeActions()` also carries buttons (v0.259.0); a plain one is
 * non-interactive.
 */
const Notice: Component = () => (
  <Show when={uiState.notice}>
    <div class="notice" classList={{ 'notice--actions': uiState.noticeActions.length > 0 }} role="status" aria-live="polite">
      <span>{uiState.notice}</span>
      <For each={uiState.noticeActions}>
        {(a) => (
          <button
            type="button"
            class="notice__action"
            onClick={() => {
              clearNotice();
              a.run();
            }}
          >
            {a.label}
          </button>
        )}
      </For>
    </div>
  </Show>
);

export default Notice;
