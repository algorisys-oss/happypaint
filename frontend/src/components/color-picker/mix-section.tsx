import { type Component, For, Index, Show, createMemo } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import { createPalette, currentHex, setHex } from '../../state/color-store';
import { mixGridState, setMixCols, setMixCorner, setMixRows, setMixSpace } from '../../state/mix-grid-store';
import { MIX_COLS_MAX, MIX_COLS_MIN, MIX_ROWS_MAX, MIX_ROWS_MIN, mixGrid, type MixSpace } from '../../engine/color/mix-grid';
import { flashNotice } from '../../state/ui-store';
import './mix-section.css';

/**
 * The colour picker's Mix mode — an intermediate-colour grid (Clip Studio
 * Paint's "Intermediate Color", artist round 27). Four corner wells; tapping
 * one sets it to the current colour. The grid between them blends the corners
 * (engine/color/mix-grid.ts); tapping a cell paints with it. One row is a
 * two-colour ramp between the top corners.
 */

const CORNER_NAMES = ['Top-left', 'Top-right', 'Bottom-left', 'Bottom-right'] as const;

const SPACES: Array<{ id: MixSpace; label: string; tip: string }> = [
  { id: 'oklab', label: 'Perceptual', tip: 'Even steps in lightness and hue; blends stay clean (OKLab)' },
  { id: 'rgb', label: 'RGB', tip: 'Straight RGB blend, like Clip Studio Paint; midpoints run darker and greyer' },
];

const Corner: Component<{ index: 0 | 1 | 2 | 3 }> = (props) => (
  <button
    class="mix__corner"
    style={{ background: mixGridState.corners[props.index] }}
    data-tip={`${CORNER_NAMES[props.index]} corner, ${mixGridState.corners[props.index]}. Tap to set it to your colour`}
    aria-label={`Set ${CORNER_NAMES[props.index].toLowerCase()} corner to the current colour`}
    onClick={() => setMixCorner(props.index, currentHex())}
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
  const grid = createMemo(() =>
    mixGrid([...mixGridState.corners], mixGridState.rows, mixGridState.cols, mixGridState.space),
  );

  const saveAsPalette = () => {
    const colors = [...new Set(grid().flat())];
    const p = createPalette(`Mix ${mixGridState.rows}×${mixGridState.cols}`, colors);
    flashNotice(`Saved ${colors.length} colours as “${p.name}”`);
  };

  return (
    <div class="mix">
      <div class="mix__edge">
        <Corner index={0} />
        <span class="mix__hint">Tap a corner to set it</span>
        <Corner index={1} />
      </div>
      <div
        class="mix__grid"
        role="group"
        aria-label="Intermediate colours"
        style={{ 'grid-template-columns': `repeat(${mixGridState.cols}, minmax(0, 1fr))` }}
      >
        <Index each={grid().flat()}>
          {(hex) => (
            <button
              class="mix__cell"
              classList={{ 'is-current': hex() === currentHex() }}
              style={{ background: hex() }}
              data-tip={hex()}
              aria-label={`Use ${hex()}`}
              onClick={() => setHex(hex())}
            />
          )}
        </Index>
      </div>
      <Show when={mixGridState.rows > 1}>
        <div class="mix__edge">
          <Corner index={2} />
          <Corner index={3} />
        </div>
      </Show>
      <Stepper label="Rows" value={mixGridState.rows} min={MIX_ROWS_MIN} max={MIX_ROWS_MAX} onInput={setMixRows} />
      <Stepper label="Cols" value={mixGridState.cols} min={MIX_COLS_MIN} max={MIX_COLS_MAX} onInput={setMixCols} />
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
