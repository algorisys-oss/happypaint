import { type Component, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { pushEscape } from '../../utils/escape-stack';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import { PATTERN_PRESETS } from '../../engine/vector/pattern-presets';
import { PATTERN_SCALE_MAX, PATTERN_SCALE_MIN, placementOf, type PatternPlacement } from '../../engine/vector/pattern-fill';
import { drawingPatterns, selectedPattern } from '../../state/pattern-store';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import './vector-style-bar.css';

/**
 * The Pattern list and options for a pattern fill (v0.266.0), shown beside
 * the Fill picker (Select Shape's bar, and the Properties panel) when the
 * selected shape's fill is a pattern. The list holds the built-ins and the
 * drawing's own patterns; ··· opens a small panel with the scale, angle,
 * offset and colours, and for the drawing's patterns the name and Delete.
 */
export const PatternFillControls: Component<{ testPrefix: string }> = (props) => {
  const [opts, setOpts] = createSignal<{ x: number; y: number } | null>(null);
  let panel: HTMLDivElement | undefined;
  createEffect(() => {
    const at = opts();
    if (!at || !panel) return;
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    panel.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`;
  });
  createEffect(() => {
    if (opts()) onCleanup(pushEscape(() => setOpts(null)));
  });
  // No pattern selected any more: the panel closes.
  createEffect(() => {
    if (opts() && !selectedPattern()) setOpts(null);
  });
  const own = (id: string) => drawingPatterns().some((p) => p.id === id);
  const known = (id: string) => own(id) || PATTERN_PRESETS.some((p) => p.id === id);
  const place = (): PatternPlacement | null => {
    const p = selectedPattern();
    return p ? placementOf(p.transform) : null;
  };
  const round = (v: number) => Math.round(v * 100) / 100;

  const numField = (label: string, testid: string, tip: string, get: (p: PatternPlacement) => number, put: (v: number) => Partial<PatternPlacement>, suffix: string) => (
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
        value={`${place() ? round(get(place()!)) : 0}${suffix}`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onChange={(e) => {
          const p = place();
          if (!p) return;
          const v = evaluateNumericExpression(e.currentTarget.value.replace(/(%|°|px)$/, ''), get(p));
          if (v !== null) vectorSelectionActions()?.setPatternPlacement(put(v));
          const now = place();
          e.currentTarget.value = `${now ? round(get(now)) : 0}${suffix}`;
        }}
      />
    </label>
  );

  return (
    <>
      <select
        class="brush-panel__select"
        value={selectedPattern()?.id ?? ''}
        data-testid={`${props.testPrefix}-pattern`}
        title="Pattern — the artwork tiled across the shape. Make your own from selected shapes in the shape menu (New Pattern)"
        aria-label="Pattern"
        onChange={(e) => vectorSelectionActions()?.setFillPattern(e.currentTarget.value)}
      >
        <optgroup label="Built-in">
          <For each={PATTERN_PRESETS}>{(p) => <option value={p.id}>{p.name}</option>}</For>
        </optgroup>
        <Show when={drawingPatterns().length}>
          <optgroup label="This drawing">
            <For each={drawingPatterns()}>{(p) => <option value={p.id}>{p.name}</option>}</For>
          </optgroup>
        </Show>
        <Show when={selectedPattern() && !known(selectedPattern()!.id)}>
          <option value={selectedPattern()!.id}>{selectedPattern()!.name} (this shape's)</option>
        </Show>
      </select>
      <button
        class="button vector-style__swap"
        classList={{ 'is-active': !!opts() }}
        data-testid={`${props.testPrefix}-pattern-options`}
        data-tip="Pattern options: scale, angle, offset and colours"
        aria-label="Pattern options"
        aria-expanded={!!opts()}
        aria-haspopup="dialog"
        disabled={!selectedPattern()}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpts(opts() ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        ···
      </button>
      <Show when={opts() && selectedPattern()}>
        <Portal>
          <div class="layer-menu__backdrop" onClick={() => setOpts(null)}>
            <div ref={panel} class="layer-menu art-opts" role="dialog" aria-label="Pattern options" data-testid="pattern-options-panel" onClick={(e) => e.stopPropagation()}>
              <div class="art-opts__body">
                <div class="art-opts__title">
                  Pattern · {own(selectedPattern()!.id) ? 'this drawing' : known(selectedPattern()!.id) ? 'built-in' : "this shape's copy"}
                </div>
                <Show when={own(selectedPattern()!.id)}>
                  <label class="art-opts__row" data-tip="The pattern's name in this drawing's list">
                    <span>Name</span>
                    <input
                      class="toolbar__value toolbar__value--edit vector-style__name"
                      type="text"
                      autocomplete="off"
                      spellcheck={false}
                      data-testid="pattern-name"
                      aria-label="Pattern name"
                      value={selectedPattern()!.name}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      onChange={(e) => vectorSelectionActions()?.renamePattern(selectedPattern()!.id, e.currentTarget.value)}
                    />
                  </label>
                </Show>
                {numField('Scale', 'pattern-scale', `The tile's size, in percent of the artwork's own (${PATTERN_SCALE_MIN * 100}–${PATTERN_SCALE_MAX * 100}%)`, (p) => p.scale * 100, (v) => ({ scale: v / 100 }), '%')}
                {numField('Angle', 'pattern-angle', 'Turn the pattern inside the shape, in degrees', (p) => p.angle, (v) => ({ angle: v }), '°')}
                {numField('Move X', 'pattern-x', 'Slide the pattern across, in pixels (the tiles start here)', (p) => p.x, (v) => ({ x: v }), 'px')}
                {numField('Move Y', 'pattern-y', 'Slide the pattern down, in pixels', (p) => p.y, (v) => ({ y: v }), 'px')}
                <select
                  class="brush-panel__select"
                  value={selectedPattern()!.colorize ?? 'own'}
                  data-testid="pattern-colorize"
                  title="Colours — Own: the artwork's colours. Tints: tints of the fill colour (black becomes the fill colour, white stays white)"
                  aria-label="Pattern colours"
                  onChange={(e) => vectorSelectionActions()?.setPatternColorize(e.currentTarget.value === 'tint')}
                >
                  <option value="own">Colours: Own</option>
                  <option value="tint">Colours: Tints of the fill</option>
                </select>
                <Show when={own(selectedPattern()!.id)}>
                  <button
                    class="button"
                    data-testid="pattern-delete"
                    data-tip="Take this pattern out of the drawing's list. Shapes filled with it keep their copy"
                    onClick={() => vectorSelectionActions()?.deletePattern(selectedPattern()!.id)}
                  >
                    Delete pattern
                  </button>
                </Show>
              </div>
            </div>
          </div>
        </Portal>
      </Show>
    </>
  );
};
