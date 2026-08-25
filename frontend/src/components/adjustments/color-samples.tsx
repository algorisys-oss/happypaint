import { type Component, createSignal, For, Show } from 'solid-js';
import Pipette from 'lucide-solid/icons/pipette';
import Trash2 from 'lucide-solid/icons/trash-2';
import Plus from 'lucide-solid/icons/plus';
import { MAX_COLOR_SAMPLES, type ColorSample } from '../../engine/adjustments/selective-color';
import { hexToRgb01, rgbBytesToHex } from '../../engine/color/color';
import './color-samples.css';

/**
 * ColorSampleStack — the Selective Colour+ editor: a stack of sampled colour
 * ranges, each with its own reach/softness and H/S/V shift.
 *
 * One row at a time is expanded (an accordion), because eight rows × five
 * sliders would bury the canvas. Emits the whole sample list on every
 * preview-worthy change and once on gesture end, exactly like GradientStops —
 * so the destructive panel and the re-editable adjustment layer can both use it.
 */

const toHex = (c: [number, number, number]) => rgbBytesToHex(c[0] * 255, c[1] * 255, c[2] * 255);

const HUE_TRACK = 'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
const VAL_TRACK = 'linear-gradient(to right,#000,#fff)';

/** Starting colours for freshly added rows — distinct hues so a stack of
 *  samples stays readable at a glance before they're eyedroppered. */
const SEED_COLORS: Array<[number, number, number]> = [
  [1, 0, 0], [0.2, 0.45, 1], [0.15, 0.7, 0.3], [1, 0.75, 0],
  [0.65, 0.25, 0.85], [0, 0.7, 0.75], [1, 0.45, 0.1], [0.5, 0.5, 0.5],
];

export const newColorSample = (index: number): ColorSample => ({
  target: SEED_COLORS[index % SEED_COLORS.length],
  reach: 0.25,
  falloff: 0.15,
  dh: 0,
  ds: 0,
  dv: 0,
});

/** Compact "what does this row do" summary for the collapsed header. */
function summarize(s: ColorSample): string {
  const parts: string[] = [];
  if (s.dh) parts.push(`${s.dh > 0 ? '+' : ''}${Math.round(s.dh)}°`);
  if (s.ds) parts.push(`${s.ds > 0 ? '+' : ''}${Math.round(s.ds * 100)}% sat`);
  if (s.dv) parts.push(`${s.dv > 0 ? '+' : ''}${Math.round(s.dv * 100)}% val`);
  return parts.length ? parts.join(' · ') : 'no shift';
}

const SampleSlider: Component<{
  label: string;
  min: number;
  max: number;
  value: number;
  track?: string;
  onInput: (v: number) => void;
  onCommit: () => void;
}> = (props) => (
  <label class="color-samples__slider">
    <span>{props.label}</span>
    <input
      type="range"
      min={props.min}
      max={props.max}
      value={props.value}
      classList={{ 'has-track': !!props.track }}
      style={props.track ? { background: props.track } : undefined}
      onInput={(e) => props.onInput(Number(e.currentTarget.value))}
      onChange={props.onCommit}
    />
    <output>{props.value}</output>
  </label>
);

const ColorSampleStack: Component<{
  samples: ColorSample[];
  showRange: boolean;
  /** Row whose eyedropper is armed (null = none). */
  samplingSlot: number | null;
  /** Arm the eyedropper for a row, or disarm it with null. */
  onSample: (index: number | null) => void;
  /** Live update while editing — no history. */
  onPreview: (samples: ColorSample[]) => void;
  /** Settle one edit (slider release, add/delete/toggle, colour committed). */
  onCommit: (samples: ColorSample[]) => void;
  onShowRange: (on: boolean) => void;
}> = (props) => {
  const [selected, setSelected] = createSignal(0);

  const write = (next: ColorSample[], commit: boolean) =>
    commit ? props.onCommit(next) : props.onPreview(next);

  const patch = (i: number, over: Partial<ColorSample>, commit = false) =>
    write(props.samples.map((s, j) => (j === i ? { ...s, ...over } : s)), commit);

  const add = () => {
    if (props.samples.length >= MAX_COLOR_SAMPLES) return;
    setSelected(props.samples.length);
    props.onCommit([...props.samples, newColorSample(props.samples.length)]);
  };

  const remove = (i: number) => {
    if (props.samplingSlot === i) props.onSample(null);
    setSelected((cur) => (cur > i || cur >= props.samples.length - 1 ? Math.max(0, cur - 1) : cur));
    props.onCommit(props.samples.filter((_, j) => j !== i));
  };

  return (
    <div class="color-samples">
      <For each={props.samples}>
        {(s, i) => (
          <div class="color-samples__row" classList={{ 'is-open': selected() === i() }}>
            <div class="color-samples__head">
              <input
                type="checkbox"
                class="color-samples__enable"
                checked={s.enabled !== false}
                title={s.enabled === false ? 'Enable this colour' : 'Disable this colour'}
                aria-label="Enable this colour"
                onChange={(e) => patch(i(), { enabled: e.currentTarget.checked }, true)}
              />
              <input
                type="color"
                class="color-samples__swatch"
                value={toHex(s.target)}
                aria-label="Sampled colour"
                onInput={(e) => patch(i(), { target: hexToRgb01(e.currentTarget.value) })}
                onChange={(e) => patch(i(), { target: hexToRgb01(e.currentTarget.value) }, true)}
              />
              <button
                type="button"
                class="button button--icon color-samples__pipette"
                classList={{ 'is-active': props.samplingSlot === i() }}
                data-tip="Sample this colour — click the canvas"
                aria-label="Sample colour from canvas"
                aria-pressed={props.samplingSlot === i()}
                onClick={() => props.onSample(props.samplingSlot === i() ? null : i())}
              >
                <Pipette size={14} />
              </button>
              <button
                type="button"
                class="color-samples__summary"
                aria-expanded={selected() === i()}
                onClick={() => setSelected(i())}
              >
                {summarize(s)}
              </button>
              <button
                type="button"
                class="button button--icon color-samples__remove"
                data-tip="Remove this colour"
                aria-label="Remove this colour"
                disabled={props.samples.length <= 1}
                onClick={() => remove(i())}
              >
                <Trash2 size={14} />
              </button>
            </div>

            <Show when={selected() === i()}>
              <div class="color-samples__body">
                <SampleSlider
                  label="Reach"
                  min={0}
                  max={100}
                  value={Math.round(s.reach * 100)}
                  onInput={(v) => patch(i(), { reach: v / 100 })}
                  onCommit={() => patch(i(), {}, true)}
                />
                <SampleSlider
                  label="Softness"
                  min={0}
                  max={100}
                  value={Math.round(s.falloff * 100)}
                  onInput={(v) => patch(i(), { falloff: v / 100 })}
                  onCommit={() => patch(i(), {}, true)}
                />
                <SampleSlider
                  label="Hue"
                  min={-180}
                  max={180}
                  value={Math.round(s.dh)}
                  track={HUE_TRACK}
                  onInput={(v) => patch(i(), { dh: v })}
                  onCommit={() => patch(i(), {}, true)}
                />
                <SampleSlider
                  label="Sat"
                  min={-100}
                  max={100}
                  value={Math.round(s.ds * 100)}
                  track={`linear-gradient(to right,#808080,${toHex(s.target)})`}
                  onInput={(v) => patch(i(), { ds: v / 100 })}
                  onCommit={() => patch(i(), {}, true)}
                />
                <SampleSlider
                  label="Val"
                  min={-100}
                  max={100}
                  value={Math.round(s.dv * 100)}
                  track={VAL_TRACK}
                  onInput={(v) => patch(i(), { dv: v / 100 })}
                  onCommit={() => patch(i(), {}, true)}
                />
              </div>
            </Show>
          </div>
        )}
      </For>

      <div class="color-samples__foot">
        <button
          type="button"
          class="button color-samples__add"
          disabled={props.samples.length >= MAX_COLOR_SAMPLES}
          data-tip={`Stack another colour (max ${MAX_COLOR_SAMPLES})`}
          onClick={add}
        >
          <Plus size={14} /> Add colour
        </button>
        <label class="color-samples__range-toggle" data-tip="Show which pixels are selected">
          <input
            type="checkbox"
            checked={props.showRange}
            onChange={(e) => props.onShowRange(e.currentTarget.checked)}
          />
          Show range
        </label>
      </div>
    </div>
  );
};

export default ColorSampleStack;
