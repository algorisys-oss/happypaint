import { type Component, For } from 'solid-js';
import type { BlurPin } from '../../engine/adjustments/adjustment-renderer';
import './blur-pins.css';

/**
 * Field Blur's pin list. Pins are placed and moved on the canvas; this is
 * where each one's blur is set, and where a pin is removed (the canvas has no
 * gesture for that — a click there adds). Emits the full list on every
 * preview-worthy change, and once on gesture end, like GradientStops.
 */
const BlurPins: Component<{
  pins: BlurPin[];
  onPreview: (pins: BlurPin[]) => void;
  onCommit: (pins: BlurPin[]) => void;
}> = (props) => {
  const withBlur = (i: number, blur: number) => props.pins.map((q, j) => (j === i ? { ...q, blur } : q));
  return (
    <div class="blur-pins">
      <For each={props.pins}>
        {(pin, i) => (
          <div class="blur-pins__row">
            <span class="blur-pins__label">Pin {i() + 1}</span>
            <input
              type="range"
              class="blur-pins__range"
              min={0}
              max={100}
              value={Math.round(pin.blur)}
              aria-label={`Pin ${i() + 1} blur`}
              onInput={(e) => props.onPreview(withBlur(i(), Number(e.currentTarget.value)))}
              onChange={(e) => props.onCommit(withBlur(i(), Number(e.currentTarget.value)))}
            />
            <span class="blur-pins__value">{Math.round(pin.blur)}</span>
            <button
              class="button button--icon blur-pins__remove"
              aria-label={`Remove pin ${i() + 1}`}
              data-tip="Remove pin"
              disabled={props.pins.length <= 1}
              onClick={() => props.onCommit(props.pins.filter((_, j) => j !== i()))}
            >
              ✕
            </button>
          </div>
        )}
      </For>
    </div>
  );
};

export default BlurPins;
