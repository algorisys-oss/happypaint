import { type Component, createSignal, Show } from 'solid-js';
import { brushState, setOpacity, setSize } from '../../state/brush-store';
import { settingsState } from '../../state/settings-store';
import { sizeFromSlider, sliderFromSize } from '../../utils/size-curve';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import './options-sliders.css';

/**
 * OptionsSizeOpacity — Krita's slider-spinboxes for brush Size and Opacity, in
 * the header's options row. The Pro workspace shows these instead of the side
 * sliders (docs/pro-workspace-spec.md).
 *
 * One control is both a slider and a number field, as in Krita: drag across it
 * to set the value from the pointer's position, or click without dragging to
 * type an exact value or a sum — `*2`, `50%` (Enter commits, Esc cancels). Arrow keys step it while
 * focused. Size uses the side slider's quadratic curve, so small sizes get most
 * of the travel here too.
 */

/** Pixels the pointer must travel before a press counts as a drag, not a click. */
const DRAG_SLOP = 3;

const SliderSpin: Component<{
  /** Visible label and the base of the test id. */
  label: string;
  /** 0..1 fill of the bar. */
  fraction: () => number;
  /** Set from a 0..1 bar position. */
  onFraction: (t: number) => void;
  /** The number shown and edited. */
  display: () => number;
  unit: string;
  decimals: number;
  min: number;
  max: () => number;
  /** Commit a typed or stepped number (in display units). */
  onValue: (v: number) => void;
  /** Arrow-key step, in display units. */
  step: number;
}> = (props) => {
  const [editing, setEditing] = createSignal(false);
  let press: { x: number; dragged: boolean } | null = null;
  let input: HTMLInputElement | undefined;

  const fromPointer = (el: HTMLElement, clientX: number) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0) return;
    props.onFraction(Math.min(1, Math.max(0, (clientX - r.left) / r.width)));
  };

  const commit = () => {
    if (!input) return;
    // Arithmetic, as in the Transform fields: `*2`, `50%`, `+10`… (eval-expr).
    const v = evaluateNumericExpression(input.value, props.display());
    if (v !== null) props.onValue(Math.min(props.max(), Math.max(props.min, v)));
    setEditing(false);
  };

  const id = props.label.toLowerCase();
  return (
    <Show
      when={!editing()}
      fallback={
        <label class="opt-spin opt-spin--editing">
          <span class="opt-spin__label">{props.label}</span>
          <input
            ref={(el) => {
              input = el;
              queueMicrotask(() => {
                el.focus();
                el.select();
              });
            }}
            class="opt-spin__input"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            spellcheck={false}
            data-testid={`options-${id}-input`}
            aria-label={`${props.label} (${props.unit})`}
            value={props.display().toFixed(props.decimals)}
            onKeyDown={(e) => {
              e.stopPropagation(); // typing digits must not switch tools
              if (e.key === 'Enter') commit();
              else if (e.key === 'Escape') setEditing(false);
            }}
            onBlur={commit}
          />
          <span class="opt-spin__unit">{props.unit}</span>
        </label>
      }
    >
      <div
        class="opt-spin"
        role="slider"
        tabIndex={0}
        data-testid={`options-${id}`}
        data-tip={`${props.label} · drag, or click to type`}
        aria-label={props.label}
        aria-valuemin={props.min}
        aria-valuemax={props.max()}
        aria-valuenow={Number(props.display().toFixed(props.decimals))}
        aria-valuetext={`${props.display().toFixed(props.decimals)} ${props.unit}`}
        style={{ '--fill': `${props.fraction() * 100}%` }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press = { x: e.clientX, dragged: false };
        }}
        onPointerMove={(e) => {
          if (!press) return;
          if (!press.dragged && Math.abs(e.clientX - press.x) < DRAG_SLOP) return;
          press.dragged = true;
          fromPointer(e.currentTarget, e.clientX);
        }}
        onPointerUp={() => {
          const clicked = press && !press.dragged;
          press = null;
          if (clicked) setEditing(true);
        }}
        onPointerCancel={() => (press = null)}
        onKeyDown={(e) => {
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
          if (dir) {
            e.preventDefault();
            e.stopPropagation();
            const v = props.display() + dir * props.step * (e.shiftKey ? 10 : 1);
            props.onValue(Math.min(props.max(), Math.max(props.min, v)));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            setEditing(true);
          }
        }}
      >
        <span class="opt-spin__label">{props.label}</span>
        <span class="opt-spin__value">
          {props.display().toFixed(props.decimals)}
          <span class="opt-spin__unit">{props.unit}</span>
        </span>
      </div>
    </Show>
  );
};

const OptionsSizeOpacity: Component = () => {
  const max = () => settingsState.maxBrushSize;
  return (
    <div class="opt-spins" role="group" aria-label="Brush size and opacity">
      <SliderSpin
        label="Size"
        fraction={() => sliderFromSize(brushState.size, max())}
        onFraction={(t) => setSize(sizeFromSlider(t, max()))}
        display={() => brushState.size}
        unit="px"
        decimals={brushState.size < 10 ? 1 : 0}
        min={1}
        max={max}
        onValue={setSize}
        step={1}
      />
      <SliderSpin
        label="Opacity"
        fraction={() => brushState.opacity}
        onFraction={(t) => setOpacity(t)}
        display={() => brushState.opacity * 100}
        unit="%"
        decimals={0}
        min={1}
        max={() => 100}
        onValue={(v) => setOpacity(v / 100)}
        step={1}
      />
    </div>
  );
};

export default OptionsSizeOpacity;
