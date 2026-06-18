import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import { uiState } from '../../state/ui-store';

/**
 * Notice — a transient toast for brief status messages (e.g. "Convert to paint
 * layer to draw"). Driven by `uiState.notice` / `flashNotice()`; non-interactive.
 */
const Notice: Component = () => (
  <Show when={uiState.notice}>
    <div class="notice" role="status" aria-live="polite">
      {uiState.notice}
    </div>
  </Show>
);

export default Notice;
