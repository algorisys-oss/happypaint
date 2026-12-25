import { type Component, For, Index, Show, createMemo } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import { createPalette, pickerHex, setPickerHex } from '../../state/color-store';
import { mixGridState, setMixCols, setMixCount, setMixRows, setMixSpace, setMixWell } from '../../state/mix-grid-store';
import {
  MIX_COLS_MAX,
  MIX_COLS_MIN,
  MIX_COUNT_MAX,
  MIX_COUNT_MIN,
  MIX_LAYOUT,
  MIX_ROWS_MAX,
  MIX_ROWS_MIN,
  mixEdges,
  mixGrid,
  type MixSlot,
  type MixSpace,
} from '../../engine/color/mix-grid';
import { flashNotice } from '../../state/ui-store';
import './mix-section.css';

/**
 * The colour picker's Mix mode — an intermediate-colour grid (Clip Studio
 * Paint's "Intermediate Color", artist round 27). 2 to 6 colour wells (round
 * 29) on the grid's top and bottom edges; tapping one sets it to the current
 * colour. The grid between them blends the wells (engine/color/mix-grid.ts);
 * tapping a cell paints with it. Two colours, or one row, is a ramp.
 */

const WELL_NAMES: Record<MixSlot, string> = {
  tl: 'Top-left',
  tm: 'Top-middle',
  tr: 'Top-right',
  bl: 'Bottom-left',
  bm: 'Bottom-middle',
  br: 'Bottom-right',
};

const SPACES: Array<{ id: MixSpace; label: string; tip: string }> = [
  { id: 'oklab', label: 'Perceptual', tip: 'Even steps in lightness and hue; blends stay clean (OKLab)' },
  { id: 'rgb', label: 'RGB', tip: 'Straight RGB blend, like Clip Studio Paint; midpoints run darker and greyer' },
  { id: 'pigment', label: 'Pigment', tip: 'Mixed like real paint: blue and yellow make green, black and yellow an olive, red and white a warm pink' },
];

const Well: Component<{ slot: MixSlot }> = (props) => (
  <button
    class="mix__corner"
    style={{ background: mixGridState.wells[props.slot] }}
    data-tip={`${WELL_NAMES[props.slot]} colour, ${mixGridState.wells[props.slot]}. Tap to set it to your colour`}
    aria-label={`Set the ${WELL_NAMES[props.slot].toLowerCase()} colour to the current colour`}
    onClick={() => setMixWell(props.slot, pickerHex())}
  />
);

const Stepper: Component<{ label: string; value: number; min: number; max: number; onInput: (v: number) => void }> = (props) => (
  <label class="color-picker__slider mix__stepper">
    <span class="color-picker__slider-label">{props.label}</span>
    <input
      type="range"
      class="mix__range"
      min={props.min}
      max={props.max}
      step="1"
      value={props.value}
      aria-label={props.label}
      onInput={(e) => props.onInput(Number(e.currentTarget.value))}
    />
    <span class="color-picker__slider-val">{props.value}</span>
  </label>
);

const MixSection: Component = () => {
  const layout = () => MIX_LAYOUT[mixGridState.count] ?? MIX_LAYOUT[4];
  /** Columns can't drop below the wells on an edge (the engine widens anyway). */
  const minCols = () => Math.max(MIX_COLS_MIN, layout().top.length, layout().bottom.length);
  const rows = () => (layout().bottom.length ? mixGridState.rows : 1);
  const cols = () => Math.max(minCols(), mixGridState.cols);
  const grid = createMemo(() => {
    const { top, bottom } = mixEdges(mixGridState.wells, mixGridState.count);
    return mixGrid(top, bottom, mixGridState.rows, mixGridState.cols, mixGridState.space);
  });

  const saveAsPalette = () => {
    const colors = [...new Set(grid().flat())];
    const p = createPalette(`Mix ${rows()}×${cols()}`, colors);
    flashNotice(`Saved ${colors.length} colours as “${p.name}”`);
  };

  return (
    <div class="mix">
      <div class="mix__edge">
        <For each={layout().top}>
          {(slot, i) => (
            <>
              <Well slot={slot} />
              <Show when={layout().top.length === 2 && i() === 0}>
                <span class="mix__hint">Tap a colour to set it</span>
              </Show>
            </>
          )}
        </For>
      </div>
      <div
        class="mix__grid"
        role="group"
        aria-label="Intermediate colours"
        style={{ 'grid-template-columns': `repeat(${cols()}, minmax(0, 1fr))` }}
      >
        <Index each={grid().flat()}>
          {(hex) => (
            <button
              class="mix__cell"
              classList={{ 'is-current': hex() === pickerHex() }}
              style={{ background: hex() }}
              data-tip={hex()}
              aria-label={`Use ${hex()}`}
              onClick={() => setPickerHex(hex())}
            />
          )}
        </Index>
      </div>
      <Show when={rows() > 1}>
        <div class="mix__edge" classList={{ 'mix__edge--one': layout().bottom.length === 1 }}>
          <For each={layout().bottom}>{(slot) => <Well slot={slot} />}</For>
        </div>
      </Show>
      <Stepper label="Colours" value={mixGridState.count} min={MIX_COUNT_MIN} max={MIX_COUNT_MAX} onInput={setMixCount} />
      <Show when={layout().bottom.length > 0}>
        <Stepper label="Rows" value={mixGridState.rows} min={MIX_ROWS_MIN} max={MIX_ROWS_MAX} onInput={setMixRows} />
      </Show>
      <Stepper label="Cols" value={cols()} min={minCols()} max={MIX_COLS_MAX} onInput={setMixCols} />
      <div class="mix__bar">
        <div class="color-picker__modes mix__spaces" role="group" aria-label="Mixing">
          <For each={SPACES}>
            {(s) => (
              <button
                class="color-picker__mode"
                classList={{ 'is-active': mixGridState.space === s.id }}
                aria-pressed={mixGridState.space === s.id}
                data-tip={s.tip}
                onClick={() => setMixSpace(s.id)}
              >
                {s.label}
              </button>
            )}
          </For>
        </div>
        <button
          class="button button--icon"
          data-tip="Save the whole grid as a new palette"
          aria-label="Save grid as a new palette"
          onClick={saveAsPalette}
        >
          <Plus size={12} />
        </button>
      </div>
    </div>
  );
};

export default MixSection;
