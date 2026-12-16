import { type Component, createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import Dices from 'lucide-solid/icons/dices';
import { TRANSFORM_EACH_DEFAULTS, type TransformEachOptions } from '../../engine/vector/transform-each';
import { newSeed } from '../../engine/vector/effects';
import { activeDpi, guidesState } from '../../state/guides-store';
import { unitDecimals, unitFactor, unitSize } from '../../state/guide-lines';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import { pushEscape } from '../../utils/escape-stack';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import { REF_GRID, refPointName } from '../../state/transform-ref-store';
import '../transform-fields/transform-fields.css';
import './transform-each-dialog.css';

/**
 * Transform Each (v0.252.0; Illustrator's Object ▸ Transform ▸ Transform
 * Each): scale, move, rotate and reflect every selected object about its own
 * reference point. Random gives each object its own amount (a new draw with
 * the dice). The canvas previews; OK keeps it as one undo step, Copy keeps
 * the originals and adds transformed copies, Cancel (Esc) puts them back.
 * Move distances are in the ruler units (View ▸ Units) and take `10mm` etc.
 */

const KEY = 'happypaint:transform-each';

/** The last settings, so a repeat is one click (Illustrator remembers them). */
function loadLast(): TransformEachOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<TransformEachOptions> | null;
    if (!raw || typeof raw !== 'object') return { ...TRANSFORM_EACH_DEFAULTS };
    const out = { ...TRANSFORM_EACH_DEFAULTS };
    for (const k of Object.keys(out) as (keyof TransformEachOptions)[]) {
      const v = raw[k];
      if (typeof v === typeof out[k] && (typeof v !== 'number' || Number.isFinite(v))) (out as Record<string, unknown>)[k] = v;
    }
    return out;
  } catch {
    return { ...TRANSFORM_EACH_DEFAULTS };
  }
}

const [objects, setObjects] = createSignal<number | null>(null);

/** Open Transform Each on the selection (the canvas refuses with a note). */
export function openTransformEach(): void {
  const n = vectorSelectionActions()?.transformEachBegin();
  if (n) setObjects(n);
}

export const TransformEachDialog: Component = () => <Show when={objects()}>{(n) => <Body count={n()} />}</Show>;

const Body: Component<{ count: number }> = (props) => {
  const [o, setO] = createSignal<TransformEachOptions>(loadLast());
  const [seed, setSeed] = createSignal(newSeed());
  let frame = 0;
  const close = (commit: boolean, copy = false) => {
    cancelAnimationFrame(frame);
    if (commit) {
      vectorSelectionActions()?.transformEachPreview(o(), seed());
      try {
        localStorage.setItem(KEY, JSON.stringify(o()));
      } catch {
        /* non-fatal */
      }
    }
    vectorSelectionActions()?.transformEachEnd(commit, copy);
    setObjects(null);
  };
  onCleanup(pushEscape(() => close(false)));
  createEffect(
    on([o, seed], ([opts, s]) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => vectorSelectionActions()?.transformEachPreview(opts, s));
    }),
  );
  onCleanup(() => cancelAnimationFrame(frame));
  const set = <K extends keyof TransformEachOptions>(k: K, v: TransformEachOptions[K]) => setO({ ...o(), [k]: v });

  const pxPer = () => unitSize(guidesState.units, activeDpi());
  const num = (
    key: 'scaleX' | 'scaleY' | 'moveX' | 'moveY' | 'angle',
    label: string,
    unit: 'length' | '%' | '°',
  ) => {
    const isLen = unit === 'length';
    const shown = () => {
      const v = o()[key];
      return isLen ? String(Number((v / pxPer()).toFixed(unitDecimals(guidesState.units) + 1))) : String(Number(v.toFixed(2)));
    };
    return (
      <label class="each__field">
        <span class="each__name">{label}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          spellcheck={false}
          class="each__input"
          data-testid={`each-${key}`}
          aria-label={`${label} (${isLen ? guidesState.units : unit})`}
          value={shown()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onChange={(e) => {
            const input = e.currentTarget;
            const k = pxPer();
            const units = guidesState.units;
            const v = isLen
              ? evaluateNumericExpression(input.value, o()[key] / k, (u) => unitFactor(u, units, activeDpi()))
              : evaluateNumericExpression(input.value, o()[key]);
            if (v !== null) set(key, isLen ? v * k : key === 'angle' ? v : Math.max(-10000, Math.min(10000, v)));
            input.value = shown();
          }}
        />
        <span class="each__unit">{isLen ? guidesState.units : unit}</span>
      </label>
    );
  };

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close(false)}>
      <div class="dialog each" role="dialog" aria-label="Transform Each" data-testid="each-dialog">
        <h2 class="dialog__title">Transform Each</h2>
        <p class="dialog__hint">
          {props.count} object{props.count === 1 ? '' : 's'}, each about its own reference point. Groups move as one.
        </p>
        <fieldset class="each__group">
          <legend>Scale</legend>
          {num('scaleX', 'Horizontal', '%')}
          {num('scaleY', 'Vertical', '%')}
        </fieldset>
        <fieldset class="each__group">
          <legend>Move</legend>
          {num('moveX', 'Horizontal', 'length')}
          {num('moveY', 'Vertical', 'length')}
        </fieldset>
        <fieldset class="each__group">
          <legend>Rotate</legend>
          {num('angle', 'Angle', '°')}
        </fieldset>
        <div class="each__row">
          <div class="each__checks">
            <label class="each__check">
              <input type="checkbox" data-testid="each-reflectX" checked={o().reflectX} onChange={(e) => set('reflectX', e.currentTarget.checked)} /> Reflect X
            </label>
            <label class="each__check">
              <input type="checkbox" data-testid="each-reflectY" checked={o().reflectY} onChange={(e) => set('reflectY', e.currentTarget.checked)} /> Reflect Y
            </label>
            <label class="each__check" data-tip="Each object gets its own amount, between none and the values above">
              <input type="checkbox" data-testid="each-random" checked={o().random} onChange={(e) => set('random', e.currentTarget.checked)} /> Random
              <Show when={o().random}>
                <button type="button" class="button button--icon" aria-label="New random amounts" data-tip="New random amounts" data-testid="each-reseed" onClick={() => setSeed(newSeed())}>
                  <Dices size={14} />
                </button>
              </Show>
            </label>
          </div>
          <div class="ref-point" role="radiogroup" aria-label="Reference point" data-testid="each-ref">
            <For each={REF_GRID}>
              {(p) => {
                const on = () => o().fx === p.fx && o().fy === p.fy;
                return (
                  <button
                    type="button"
                    role="radio"
                    class="ref-point__dot"
                    classList={{ 'is-on': on() }}
                    aria-checked={on()}
                    aria-label={`Reference point: ${refPointName(p)}`}
                    data-tip={`Each object turns and scales about its ${refPointName(p).toLowerCase()}`}
                    onClick={() => setO({ ...o(), fx: p.fx, fy: p.fy })}
                  />
                );
              }}
            </For>
          </div>
        </div>
        <div class="dialog__buttons">
          <button
            class="button"
            data-testid="each-reset"
            onClick={() => setO({ ...TRANSFORM_EACH_DEFAULTS })}
          >
            Reset
          </button>
          <button class="button" data-testid="each-cancel" onClick={() => close(false)}>
            Cancel
          </button>
          <button class="button" data-testid="each-copy" data-tip="Keep the originals and add transformed copies" onClick={() => close(true, true)}>
            Copy
          </button>
          <button class="button button--primary" data-testid="each-ok" onClick={() => close(true)}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
};
