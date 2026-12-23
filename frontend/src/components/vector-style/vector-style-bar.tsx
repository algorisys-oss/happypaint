import { type Component, For, Show } from 'solid-js';
import {
  HEAD_CHOICES,
  HEAD_SCALE_PCT_MAX,
  HEAD_SCALE_PCT_MIN,
  setVectorStyle,
  vectorStyle,
  VECTOR_WIDTH_MAX,
  VECTOR_WIDTH_MIN,
  type HeadChoice,
} from '../../state/vector-style-store';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import type { StrokeCap, StrokeJoin } from '../../engine/stroke/bezier-path';
import type { DashPreset } from '../../engine/vector/vector-paths';
import './vector-style-bar.css';

/**
 * VectorStyleBar — the Pen's stroke and fill style in the options bar (the
 * first step of the vector port, docs/pro-vector-roadmap.md):
 * - Stroke: Brush (the textured nib, as before) or Plain (an exact vector line
 *   that stays sharp at any zoom), and for Plain its width, ends, corners and
 *   dashes.
 * - Fill colour: the foreground (as before) or the background swatch, for a
 *   two-colour shape.
 * The Pen shows it for Shape output (a bare Path has no style; Pixels paints
 * with the brush), the Shape tool on a vector layer.
 */
const HEAD_LABEL: Record<HeadChoice, string> = {
  none: 'None',
  arrow: 'Arrow',
  triangle: 'Triangle',
  diamond: 'Diamond',
  dot: 'Dot',
  circle: 'Circle',
  bar: 'Bar',
};

const VectorStyleBar: Component<{
  /** Show the stroke controls. */
  stroke: boolean;
  /** Show the fill colour choice (Fill is on). */
  fill: boolean;
}> = (props) => {
  const plain = () => vectorStyle.stroke === 'plain';

  const commitWidth = (input: HTMLInputElement) => {
    const v = evaluateNumericExpression(input.value, vectorStyle.width);
    if (v !== null) setVectorStyle({ width: v });
    input.value = String(vectorStyle.width);
  };

  const commitHeadScale = (input: HTMLInputElement) => {
    const v = evaluateNumericExpression(input.value.replace(/%$/, ''), vectorStyle.headScale);
    if (v !== null) setVectorStyle({ headScale: v });
    input.value = String(vectorStyle.headScale);
  };
  const anyHead = () => vectorStyle.startHead !== 'none' || vectorStyle.endHead !== 'none';

  return (
    <div class="toolbar__group vector-style" role="group" aria-label="Stroke and fill style">
      <Show when={props.stroke}>
        <select
          class="brush-panel__select"
          value={vectorStyle.stroke}
          data-testid="vector-stroke-kind"
          title="Stroke — Brush: the current brush's textured line. Plain: an exact vector line with a set width, ends, corners and dashes, sharp at any zoom"
          aria-label="Stroke kind"
          onChange={(e) => setVectorStyle({ stroke: e.currentTarget.value as 'brush' | 'plain' })}
        >
          <option value="brush">Stroke: Brush</option>
          <option value="plain">Stroke: Plain</option>
        </select>
        <Show when={plain()}>
          <label class="toolbar__control" data-tip="Stroke width in pixels · arithmetic works: *2, 50%, +1">
            W
            <input
              class="toolbar__value toolbar__value--edit vector-style__width"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              spellcheck={false}
              data-testid="vector-stroke-width"
              aria-label="Stroke width, in pixels"
              value={String(vectorStyle.width)}
              onKeyDown={(e) => {
                e.stopPropagation(); // digits are tool shortcuts on the canvas
                if (e.key === 'Enter') commitWidth(e.currentTarget);
                else if (e.key === 'Escape') {
                  e.currentTarget.value = String(vectorStyle.width);
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => commitWidth(e.currentTarget)}
            />
          </label>
          <select
            class="brush-panel__select"
            value={vectorStyle.cap}
            data-testid="vector-stroke-cap"
            title={`Line ends — Butt: stop at the end point. Round: a half-circle. Square: half the width past the end (width ${VECTOR_WIDTH_MIN}–${VECTOR_WIDTH_MAX}px)`}
            aria-label="Line ends"
            onChange={(e) => setVectorStyle({ cap: e.currentTarget.value as StrokeCap })}
          >
            <option value="butt">Ends: Butt</option>
            <option value="round">Ends: Round</option>
            <option value="square">Ends: Square</option>
          </select>
          <select
            class="brush-panel__select"
            value={vectorStyle.join}
            data-testid="vector-stroke-join"
            title="Corners — Miter: sharp (up to 4× the width, then bevelled). Round. Bevel: cut off"
            aria-label="Corners"
            onChange={(e) => setVectorStyle({ join: e.currentTarget.value as StrokeJoin })}
          >
            <option value="miter">Corners: Miter</option>
            <option value="round">Corners: Round</option>
            <option value="bevel">Corners: Bevel</option>
          </select>
          <select
            class="brush-panel__select"
            value={vectorStyle.dash}
            data-testid="vector-stroke-dash"
            title="Dashes — in proportion to the width: Dashed is 3× long with 2× gaps, Dotted 1× with 1.5× gaps"
            aria-label="Dashes"
            onChange={(e) => setVectorStyle({ dash: e.currentTarget.value as DashPreset })}
          >
            <option value="solid">Solid</option>
            <option value="dash">Dashed</option>
            <option value="dot">Dotted</option>
          </select>
          <select
            class="brush-panel__select"
            value={vectorStyle.startHead}
            data-testid="vector-start-head"
            title="Arrowhead at the start of an open line (closed shapes have no ends)"
            aria-label="Start arrowhead"
            onChange={(e) => setVectorStyle({ startHead: e.currentTarget.value as HeadChoice })}
          >
            <For each={HEAD_CHOICES}>{(k) => <option value={k}>Start: {HEAD_LABEL[k]}</option>}</For>
          </select>
          <button
            class="button vector-style__swap"
            data-testid="vector-swap-heads"
            data-tip="Swap the start and end arrowheads"
            aria-label="Swap arrowheads"
            disabled={vectorStyle.startHead === vectorStyle.endHead}
            onClick={() => setVectorStyle({ startHead: vectorStyle.endHead, endHead: vectorStyle.startHead })}
          >
            ⇄
          </button>
          <select
            class="brush-panel__select"
            value={vectorStyle.endHead}
            data-testid="vector-end-head"
            title="Arrowhead at the end of an open line (closed shapes have no ends)"
            aria-label="End arrowhead"
            onChange={(e) => setVectorStyle({ endHead: e.currentTarget.value as HeadChoice })}
          >
            <For each={HEAD_CHOICES}>{(k) => <option value={k}>End: {HEAD_LABEL[k]}</option>}</For>
          </select>
          <Show when={anyHead()}>
            <label class="toolbar__control" data-tip={`Arrowhead size, in percent: 100% is 4 × the line width long (${HEAD_SCALE_PCT_MIN}–${HEAD_SCALE_PCT_MAX}%)`}>
              Head
              <input
                class="toolbar__value toolbar__value--edit vector-style__width"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                spellcheck={false}
                data-testid="vector-head-scale"
                aria-label="Arrowhead size, in percent"
                value={`${vectorStyle.headScale}%`}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commitHeadScale(e.currentTarget);
                  else if (e.key === 'Escape') {
                    e.currentTarget.value = `${vectorStyle.headScale}%`;
                    e.currentTarget.blur();
                  }
                }}
                onChange={(e) => commitHeadScale(e.currentTarget)}
              />
            </label>
          </Show>
        </Show>
      </Show>
      <Show when={props.fill}>
        <div class="toolbar__seg" role="radiogroup" aria-label="Fill colour">
          <button
            class="button vector-style__fill"
            classList={{ 'is-active': vectorStyle.fillFrom === 'fg' }}
            role="radio"
            aria-checked={vectorStyle.fillFrom === 'fg'}
            data-tip="Fill with the foreground colour (the stroke's colour)"
            onClick={() => setVectorStyle({ fillFrom: 'fg' })}
          >
            Fill: FG
          </button>
          <button
            class="button vector-style__fill"
            classList={{ 'is-active': vectorStyle.fillFrom === 'bg' }}
            role="radio"
            aria-checked={vectorStyle.fillFrom === 'bg'}
            data-testid="vector-fill-bg"
            data-tip="Fill with the background colour — stroke in the foreground, fill in the background, as in Illustrator (X swaps them)"
            onClick={() => setVectorStyle({ fillFrom: 'bg' })}
          >
            BG
          </button>
        </div>
      </Show>
    </div>
  );
};

export default VectorStyleBar;
