import { type Component, Show } from 'solid-js';
import { colorDropState } from '../../state/color-drop';

/**
 * ColorDropHud — the floating colour chip that follows the pointer while a
 * ColorDrop is dragged, plus a threshold readout pill once the seed locks and
 * sliding tunes the fill threshold. Purely presentational; non-interactive.
 */
const ColorDropHud: Component = () => (
  <Show when={colorDropState.active}>
    <div
      class="colordrop-chip"
      style={{
        left: `${colorDropState.chipX}px`,
        top: `${colorDropState.chipY}px`,
        background: colorDropState.hex,
      }}
    />
    <Show when={colorDropState.adjusting}>
      <div class="colordrop-pill" role="status" aria-live="polite">
        Threshold {Math.round(colorDropState.threshold * 100)}%
      </div>
    </Show>
  </Show>
);

export default ColorDropHud;
