import { type Component, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { pushEscape } from '../../utils/escape-stack';
import {
  HEAD_CHOICES,
  HEAD_OFFSET_PX_MAX,
  HEAD_SCALE_PCT_MAX,
  HEAD_SCALE_PCT_MIN,
  editSelectedArt,
  resolveArt,
  setVectorStyle,
  vectorStyle,
  VECTOR_WIDTH_MAX,
  VECTOR_WIDTH_MIN,
  type HeadChoice,
} from '../../state/vector-style-store';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import type { StrokeCap, StrokeJoin } from '../../engine/stroke/bezier-path';
import type { DashPreset } from '../../engine/vector/vector-paths';
import { ART_BRUSH_PRESETS } from '../../engine/vector/art-brush-presets';
import { SCATTER_MAX, SPACING_MAX, SPACING_MIN, TURN_MAX, type StrokeArt } from '../../engine/vector/art-brush';
import { drawingArtBrushes, selectedArt } from '../../state/art-brush-store';
import { vectorSelectionActions } from '../../state/vector-selection-store';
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
  // The Arrowhead options (v0.255.0): each end's size, offset and turn.
  const [headOpts, setHeadOpts] = createSignal(false);
  type End = 'start' | 'end';
  const scaleKey = (e: End) => (e === 'start' ? 'startScale' : 'endScale') as 'startScale' | 'endScale';
  const offsetKey = (e: End) => (e === 'start' ? 'startOffset' : 'endOffset') as 'startOffset' | 'endOffset';
  const flipKey = (e: End) => (e === 'start' ? 'startFlip' : 'endFlip') as 'startFlip' | 'endFlip';
  const commitNum = (input: HTMLInputElement, key: 'startScale' | 'endScale' | 'startOffset' | 'endOffset', suffix: string) => {
    const v = evaluateNumericExpression(input.value.replace(/(%|px)$/, ''), vectorStyle[key]);
    if (v !== null) setVectorStyle({ [key]: v });
    input.value = `${vectorStyle[key]}${suffix}`;
  };
  const numField = (key: 'startScale' | 'endScale' | 'startOffset' | 'endOffset', suffix: string, label: string, testid: string) => (
    <input
      class="toolbar__value toolbar__value--edit vector-style__width"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      spellcheck={false}
      data-testid={testid}
      aria-label={label}
      value={`${vectorStyle[key]}${suffix}`}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commitNum(e.currentTarget, key, suffix);
        else if (e.key === 'Escape') {
          e.currentTarget.value = `${vectorStyle[key]}${suffix}`;
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => commitNum(e.currentTarget, key, suffix)}
    />
  );
  const endOptions = (e: End) => {
    const kind = () => (e === 'start' ? vectorStyle.startHead : vectorStyle.endHead);
    return (
      <Show when={kind() !== 'none'}>
        <span class="vector-style__head-end" data-testid={`vector-head-options-${e}`}>
          <span class="vector-style__head-label">{e === 'start' ? 'Start' : 'End'}</span>
          <label class="toolbar__control" data-tip={`This end's head size, in percent (${HEAD_SCALE_PCT_MIN}–${HEAD_SCALE_PCT_MAX}%)`}>
            Size
            {numField(scaleKey(e), '%', `${e === 'start' ? 'Start' : 'End'} arrowhead size, in percent`, `vector-head-${e}-scale`)}
          </label>
          <label class="toolbar__control" data-tip={`Move the head along the line, in pixels: + out past the end (a gap), − back over the line (±${HEAD_OFFSET_PX_MAX})`}>
            Offset
            {numField(offsetKey(e), 'px', `${e === 'start' ? 'Start' : 'End'} arrowhead offset, in pixels`, `vector-head-${e}-offset`)}
          </label>
          <label class="toolbar__control" data-tip="Turn the head round so it points back into the line (Arrow and Triangle)">
            <input
              type="checkbox"
              data-testid={`vector-head-${e}-flip`}
              checked={vectorStyle[flipKey(e)]}
              disabled={kind() !== 'arrow' && kind() !== 'triangle'}
              onChange={(ev) => setVectorStyle({ [flipKey(e)]: ev.currentTarget.checked })}
            />
            Flip
          </label>
        </span>
      </Show>
    );
  };

  // ── Art, scatter and pattern brushes (v0.265.0) ──
  // The panel's place on screen (under its button), or null when closed.
  const [artOpts, setArtOpts] = createSignal<{ x: number; y: number } | null>(null);
  let artPanel: HTMLDivElement | undefined;
  createEffect(() => {
    const at = artOpts();
    if (!at || !artPanel) return;
    const w = artPanel.offsetWidth;
    const h = artPanel.offsetHeight;
    artPanel.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
    artPanel.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`;
  });
  createEffect(() => {
    if (artOpts()) onCleanup(pushEscape(() => setArtOpts(null)));
  });
  // No brush to edit (deleted, deselected): the panel closes.
  createEffect(() => {
    if (artOpts() && !editedArt()) setArtOpts(null);
  });
  const ownBrush = (id: string) => drawingArtBrushes().some((b) => b.id === id);
  /** The brush the options edit: the selected line's, else the drawing's
   *  brush picked for new lines (a built-in cannot change on its own). */
  const editedArt = (): StrokeArt | null => selectedArt() ?? (ownBrush(vectorStyle.art) ? resolveArt(vectorStyle.art) : null);
  const KIND_LABEL: Record<StrokeArt['kind'], string> = { art: 'Art', scatter: 'Scatter', pattern: 'Pattern' };
  const artNum = (label: string, testid: string, tip: string, get: (a: StrokeArt) => number, put: (v: number) => Partial<StrokeArt>, suffix: string) => (
    <label class="art-opts__row" data-tip={tip}>
      <span>{label}</span>
      <input
        class="toolbar__value toolbar__value--edit vector-style__width"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        spellcheck={false}
        data-testid={testid}
        aria-label={label}
        value={`${editedArt() ? Math.round(get(editedArt()!) * 100) / 100 : 0}${suffix}`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onChange={(e) => {
          const a = editedArt();
          if (!a) return;
          const v = evaluateNumericExpression(e.currentTarget.value.replace(/(%|°)$/, ''), get(a));
          if (v !== null) editSelectedArt(put(v));
          const now = editedArt();
          e.currentTarget.value = `${now ? Math.round(get(now) * 100) / 100 : 0}${suffix}`;
        }}
      />
    </label>
  );
  const artOptions = () => {
    const a = editedArt();
    if (!a) return null;
    const own = ownBrush(a.id);
    return (
      <div class="art-opts__body" data-testid="vector-art-options-row">
        <div class="art-opts__title">{KIND_LABEL[a.kind]} brush · {own ? 'this drawing' : selectedArt() ? "this line's copy" : 'built-in'}</div>
        <Show when={own}>
          <label class="art-opts__row" data-tip="The brush's name in this drawing's list">
            <span>Name</span>
            <input
              class="toolbar__value toolbar__value--edit vector-style__name"
              type="text"
              autocomplete="off"
              spellcheck={false}
              data-testid="vector-art-name"
              aria-label="Brush name"
              value={a.name}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onChange={(e) => editSelectedArt({ name: e.currentTarget.value })}
            />
          </label>
        </Show>
        <select
          class="brush-panel__select"
          value={a.colorize ?? 'own'}
          data-testid="vector-art-colorize"
          title="Colours — Own: the artwork's colours. Tints: tints of the stroke colour (black becomes the stroke colour, white stays white)"
          aria-label="Brush colours"
          onChange={(e) => editSelectedArt({ colorize: e.currentTarget.value === 'tint' ? 'tint' : undefined })}
        >
          <option value="own">Colours: Own</option>
          <option value="tint">Colours: Tints</option>
        </select>
        <label class="art-opts__row art-opts__check" data-tip="Mirror the artwork across the line">
          <input type="checkbox" data-testid="vector-art-flip" checked={!!a.flip} onChange={(e) => editSelectedArt({ flip: e.currentTarget.checked || undefined })} />
          <span>Flip across the line</span>
        </label>
        <Show when={a.kind === 'scatter'}>
          {artNum('Spacing', 'vector-art-spacing', `From one copy to the next, in percent of the copy's length: 100% touching (${SPACING_MIN * 100}–${SPACING_MAX * 100}%)`, (x) => (x.spacing ?? 1) * 100, (v) => ({ spacing: v / 100 }), '%')}
          {artNum('Scatter', 'vector-art-scatter', `Copies move off the line at random, up to this percent of the width to either side (0–${SCATTER_MAX * 100}%)`, (x) => (x.scatter ?? 0) * 100, (v) => ({ scatter: v / 100 }), '%')}
          {artNum('Size ±', 'vector-art-size', 'Each copy is up to this percent bigger or smaller, at random (0–100%)', (x) => (x.sizeJitter ?? 0) * 100, (v) => ({ sizeJitter: v / 100 }), '%')}
          {artNum('Turn ±', 'vector-art-turn', `Each copy turns up to this many degrees either way, at random (0–${TURN_MAX}°)`, (x) => x.turn ?? 0, (v) => ({ turn: v }), '°')}
          <label class="art-opts__row art-opts__check" data-tip="Copies stay upright instead of turning with the line">
            <input type="checkbox" data-testid="vector-art-upright" checked={!!a.upright} onChange={(e) => editSelectedArt({ upright: e.currentTarget.checked || undefined })} />
            <span>Keep copies upright</span>
          </label>
        </Show>
        <Show when={own}>
          <button
            class="button"
            data-testid="vector-art-delete"
            data-tip="Take this brush out of the drawing's list. Lines drawn with it keep their copy"
            onClick={() => vectorSelectionActions()?.deleteArtBrush(a.id)}
          >
            Delete brush
          </button>
        </Show>
      </div>
    );
  };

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
            value={vectorStyle.art}
            data-testid="vector-stroke-art"
            title="Brush — None: a line. Art: one artwork stretched along the line. Scatter: copies placed along it. Pattern: a tile repeated along it. The Width sets the brush's size. Make your own from selected shapes in the shape menu (New Art / Scatter / Pattern Brush)"
            aria-label="Brush"
            onChange={(e) => setVectorStyle({ art: e.currentTarget.value })}
          >
            <option value="none">Brush: None</option>
            <optgroup label="Built-in">
              <For each={ART_BRUSH_PRESETS}>{(b) => <option value={b.id}>{KIND_LABEL[b.kind]}: {b.name}</option>}</For>
            </optgroup>
            <Show when={drawingArtBrushes().length}>
              <optgroup label="This drawing">
                <For each={drawingArtBrushes()}>{(b) => <option value={b.id}>{KIND_LABEL[b.kind]}: {b.name}</option>}</For>
              </optgroup>
            </Show>
            <Show when={vectorStyle.art !== 'none' && !resolveArt(vectorStyle.art) && selectedArt()?.id === vectorStyle.art}>
              <option value={vectorStyle.art}>{KIND_LABEL[selectedArt()!.kind]}: {selectedArt()!.name} (this line's)</option>
            </Show>
          </select>
          <Show when={vectorStyle.art !== 'none'}>
            <button
              class="button vector-style__swap"
              classList={{ 'is-active': !!artOpts() }}
              data-testid="vector-art-options"
              data-tip={editedArt() ? "Brush options: colours, flip, and for a scatter brush the spacing, scatter, size and turn" : 'Brush options: select a line drawn with this brush (a built-in brush changes only on a line)'}
              aria-label="Brush options"
              aria-expanded={!!artOpts()}
              aria-haspopup="dialog"
              disabled={!editedArt()}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setArtOpts(artOpts() ? null : { x: r.left, y: r.bottom + 4 });
              }}
            >
              ···
            </button>
            <Show when={artOpts() && editedArt()}>
              <Portal>
                <div class="layer-menu__backdrop" onClick={() => setArtOpts(null)}>
                  <div ref={artPanel} class="layer-menu art-opts" role="dialog" aria-label="Brush options" onClick={(e) => e.stopPropagation()}>
                    {artOptions()}
                  </div>
                </div>
              </Portal>
            </Show>
          </Show>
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
            <button
              class="button vector-style__swap"
              classList={{ 'is-active': headOpts() }}
              data-testid="vector-head-options"
              data-tip="Arrowhead options: each end's size, offset along the line, and flip"
              aria-label="Arrowhead options"
              aria-expanded={headOpts()}
              onClick={() => setHeadOpts(!headOpts())}
            >
              ···
            </button>
            <Show when={headOpts()}>
              {endOptions('start')}
              {endOptions('end')}
            </Show>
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
