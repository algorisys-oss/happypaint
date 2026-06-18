import { type Component, For, Show, Switch, Match } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import X from 'lucide-solid/icons/x';
import {
  addSwatch,
  colorState,
  currentHex,
  removeSwatch,
  setHex,
  setHsv,
  setPickerMode,
} from '../../state/color-store';
import type { PickerMode } from '../../state/color-store';
import { hsvToHex } from '../../engine/color/color';

/**
 * ColorPicker — switchable HSV pickers (Square SV+hue, hue Wheel, Sliders) plus
 * a hex field, swatches and recents. Pure pointer-event dragging (mouse, pen,
 * touch) via capture; the chosen mode persists.
 */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

type PointerHandlers = {
  onPointerDown: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerMove: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerUp: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerCancel: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
};

/** Pointer-capture drag; `compute(el, e)` does the work. */
function makeDrag(compute: (el: HTMLElement, e: PointerEvent) => void): PointerHandlers {
  let active = false;
  const release = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };
  return {
    onPointerDown(e) {
      e.preventDefault();
      active = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      compute(e.currentTarget, e);
    },
    onPointerMove(e) {
      if (active) compute(e.currentTarget, e);
    },
    onPointerUp: release,
    onPointerCancel: release,
  };
}

const HUE_GRADIENT = 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';
const RING_GRADIENT = 'conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';

const MODES: Array<{ id: PickerMode; label: string }> = [
  { id: 'square', label: 'Square' },
  { id: 'wheel', label: 'Wheel' },
  { id: 'sliders', label: 'Sliders' },
];

const ColorPicker: Component = () => {
  const hueColor = () => `hsl(${colorState.h}, 100%, 50%)`;

  const svDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    setHsv({ s: clamp01((e.clientX - r.left) / r.width), v: 1 - clamp01((e.clientY - r.top) / r.height) });
  });
  const hueDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    setHsv({ h: clamp01((e.clientX - r.left) / r.width) * 360 });
  });
  const ringDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    setHsv({ h: (((deg + 90) % 360) + 360) % 360 });
  });

  // Hue cursor position on the ring (red at top, clockwise).
  const ringCursor = () => {
    const a = ((colorState.h - 90) * Math.PI) / 180;
    return { x: 50 + 42 * Math.cos(a), y: 50 + 42 * Math.sin(a) };
  };

  const SvSquare: Component = () => (
    <div
      class="color-picker__sv"
      style={{ background: `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, ${hueColor()})` }}
      onPointerDown={svDrag.onPointerDown}
      onPointerMove={svDrag.onPointerMove}
      onPointerUp={svDrag.onPointerUp}
      onPointerCancel={svDrag.onPointerCancel}
    >
      <div class="color-picker__sv-cursor" style={{ left: `${colorState.s * 100}%`, top: `${(1 - colorState.v) * 100}%` }} />
    </div>
  );

  const GradientRange: Component<{ label: string; max: number; value: number; track: string; onInput: (v: number) => void }> = (
    props,
  ) => (
    <label class="color-picker__slider">
      <span class="color-picker__slider-label">{props.label}</span>
      <input
        type="range"
        class="color-picker__slider-input"
        style={{ background: props.track }}
        min="0"
        max={props.max}
        value={props.value}
        onInput={(e) => props.onInput(Number(e.currentTarget.value))}
      />
      <span class="color-picker__slider-val">{Math.round(props.value)}</span>
    </label>
  );

  return (
    <div class="color-picker">
      <div class="color-picker__modes" role="group" aria-label="Picker style">
        <For each={MODES}>
          {(m) => (
            <button
              class="color-picker__mode"
              classList={{ 'is-active': colorState.pickerMode === m.id }}
              aria-pressed={colorState.pickerMode === m.id}
              onClick={() => setPickerMode(m.id)}
            >
              {m.label}
            </button>
          )}
        </For>
      </div>

      <Switch>
        <Match when={colorState.pickerMode === 'square'}>
          <SvSquare />
          <div
            class="color-picker__hue"
            style={{ background: HUE_GRADIENT }}
            onPointerDown={hueDrag.onPointerDown}
            onPointerMove={hueDrag.onPointerMove}
            onPointerUp={hueDrag.onPointerUp}
            onPointerCancel={hueDrag.onPointerCancel}
          >
            <div class="color-picker__hue-cursor" style={{ left: `${(colorState.h / 360) * 100}%` }} />
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'wheel'}>
          <div class="color-picker__wheel">
            <div
              class="color-picker__ring"
              style={{ background: RING_GRADIENT }}
              onPointerDown={ringDrag.onPointerDown}
              onPointerMove={ringDrag.onPointerMove}
              onPointerUp={ringDrag.onPointerUp}
              onPointerCancel={ringDrag.onPointerCancel}
            >
              <div class="color-picker__ring-cursor" style={{ left: `${ringCursor().x}%`, top: `${ringCursor().y}%` }} />
            </div>
            <div class="color-picker__wheel-sv">
              <SvSquare />
            </div>
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'sliders'}>
          <div class="color-picker__sliders">
            <GradientRange label="H" max={360} value={colorState.h} track={HUE_GRADIENT} onInput={(v) => setHsv({ h: v })} />
            <GradientRange
              label="S"
              max={100}
              value={colorState.s * 100}
              track={`linear-gradient(to right, ${hsvToHex(colorState.h, 0, colorState.v)}, ${hsvToHex(colorState.h, 1, colorState.v)})`}
              onInput={(v) => setHsv({ s: v / 100 })}
            />
            <GradientRange
              label="V"
              max={100}
              value={colorState.v * 100}
              track={`linear-gradient(to right, #000, ${hsvToHex(colorState.h, colorState.s, 1)})`}
              onInput={(v) => setHsv({ v: v / 100 })}
            />
          </div>
        </Match>
      </Switch>

      <div class="color-picker__row">
        <span class="color-picker__preview" style={{ background: currentHex() }} />
        <input
          class="color-picker__hex"
          value={currentHex()}
          spellcheck={false}
          aria-label="Hex color"
          onChange={(e) => setHex(e.currentTarget.value)}
        />
        <button
          class="button button--icon"
          data-tip="Save as swatch"
          aria-label="Save as swatch"
          onClick={() => addSwatch(currentHex())}
        >
          <Plus size={14} />
        </button>
      </div>

      <div class="color-picker__section">Swatches</div>
      <div class="color-picker__grid">
        <For each={colorState.swatches}>
          {(hex) => (
            <span class="color-picker__swatch-wrap">
              <button
                class="color-picker__swatch"
                style={{ background: hex }}
                data-tip={hex}
                aria-label={`Use ${hex}`}
                onClick={() => setHex(hex)}
              />
              <button
                class="color-picker__swatch-remove"
                aria-label={`Remove ${hex}`}
                onClick={() => removeSwatch(hex)}
              >
                <X size={9} />
              </button>
            </span>
          )}
        </For>
      </div>

      <Show when={colorState.recent.length > 0}>
        <div class="color-picker__section">Recent</div>
        <div class="color-picker__grid">
          <For each={colorState.recent}>
            {(hex) => (
              <button
                class="color-picker__swatch"
                style={{ background: hex }}
                data-tip={hex}
                aria-label={`Use ${hex}`}
                onClick={() => setHex(hex)}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
};

export default ColorPicker;
