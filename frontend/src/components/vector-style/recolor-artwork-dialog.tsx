import { type Component, createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import { hexToRgb01 } from '../../engine/color/color';
import { colorKey, plannedMap, type ArtColor, type HslShift } from '../../engine/vector/recolor-artwork';
import type { Rgb } from '../../engine/vector/global-swatches';
import { recolorRows, setRecolorRows } from '../../state/shape-ops-store';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import { pushEscape } from '../../utils/escape-stack';
import './recolor-artwork-dialog.css';

/**
 * Recolour Artwork (v0.246.0; Illustrator's Edit Colors ▸ Recolor Artwork):
 * the selected shapes' colours as a list, each with a new colour, and a
 * hue / saturation / lightness shift over all of them. The canvas previews
 * every change; OK keeps it as one undo step, Cancel (or Esc) puts the shapes
 * back.
 */

const ZERO: HslShift = { hue: 0, saturation: 0, lightness: 0 };

export const RecolorArtworkDialog: Component = () => (
  <Show when={recolorRows()}>{(rows) => <Body rows={rows()} />}</Show>
);

const Body: Component<{ rows: ArtColor[] }> = (props) => {
  const [picks, setPicks] = createSignal<ReadonlyMap<string, Rgb>>(new Map());
  const [shift, setShift] = createSignal<HslShift>(ZERO);
  const planned = createMemo(() => plannedMap(props.rows, picks(), shift()));
  // Preview at most once a frame: a colour picker drag fires many inputs.
  let frame = 0;
  const close = (commit: boolean) => {
    cancelAnimationFrame(frame);
    // OK keeps what the dialog shows now, even if its frame has not run yet.
    if (commit) vectorSelectionActions()?.recolorPreview(planned());
    vectorSelectionActions()?.recolorEnd(commit);
    setRecolorRows(null);
  };
  onCleanup(pushEscape(() => close(false)));
  createEffect(
    on(planned, (map) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => vectorSelectionActions()?.recolorPreview(map));
    }, { defer: true }),
  );
  onCleanup(() => cancelAnimationFrame(frame));
  const pick = (key: string, hex: string | null) => {
    const next = new Map(picks());
    if (hex === null) next.delete(key);
    else next.set(key, hexToRgb01(hex));
    setPicks(next);
  };
  const setOne = (k: keyof HslShift, v: number) => setShift({ ...shift(), [k]: Number.isFinite(v) ? v : 0 });
  const changed = () => planned().size > 0;
  /** Any slider off zero: rows then show their final colour too. */
  const shifted = () => !!(shift().hue || shift().saturation || shift().lightness);
  const slider = (k: keyof HslShift, label: string, min: number, max: number) => (
    <label class="recolor__slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step="1" value={shift()[k]} data-testid={`recolor-${k}`} onInput={(e) => setOne(k, Number(e.currentTarget.value))} />
      <output>{shift()[k] > 0 ? `+${shift()[k]}` : shift()[k]}</output>
    </label>
  );
  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close(false)}>
      <div class="dialog recolor" role="dialog" aria-label="Recolour Artwork" data-testid="recolor-dialog">
        <h2 class="dialog__title">Recolour Artwork</h2>
        <p class="dialog__hint">
          {props.rows.length} colour{props.rows.length === 1 ? '' : 's'} in the shapes. Pick a new colour for any of them; Hue, Saturation and Lightness move them all.
        </p>
        <ul class="recolor__list">
          <For each={props.rows}>
            {(r) => {
              const picked = () => picks().get(r.key);
              return (
                <li class="recolor__row" data-testid="recolor-row">
                  <span class="recolor__chip" style={{ background: r.key }} title={r.key} />
                  <span class="recolor__arrow" aria-hidden="true">→</span>
                  <input
                    type="color"
                    class="recolor__pick"
                    data-testid="recolor-pick"
                    aria-label={`New colour for ${r.key}`}
                    value={picked() ? colorKey(picked()!) : r.key}
                    onInput={(e) => pick(r.key, e.currentTarget.value)}
                  />
                  <Show when={shifted()}>
                    <span
                      class="recolor__chip recolor__chip--final"
                      data-testid="recolor-final"
                      style={{ background: colorKey(planned().get(r.key) ?? r.color) }}
                      title={`After Hue / Saturation / Lightness: ${colorKey(planned().get(r.key) ?? r.color)}`}
                    />
                  </Show>
                  <span class="recolor__uses">{r.uses === 1 ? '1 use' : `${r.uses} uses`}</span>
                  <button
                    class="button button--icon"
                    aria-label={`Keep ${r.key}`}
                    data-tip="Back to the current colour"
                    disabled={!picked()}
                    onClick={() => pick(r.key, null)}
                  >
                    <RotateCcw size={14} />
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
        {slider('hue', 'Hue', -180, 180)}
        {slider('saturation', 'Saturation', -100, 100)}
        {slider('lightness', 'Lightness', -100, 100)}
        <div class="dialog__actions">
          <button
            class="button"
            data-testid="recolor-reset"
            disabled={!picks().size && shift() === ZERO}
            onClick={() => {
              setPicks(new Map());
              setShift(ZERO);
            }}
          >
            Reset
          </button>
          <button class="button" data-testid="recolor-cancel" onClick={() => close(false)}>
            Cancel
          </button>
          <button class="button button--primary" data-testid="recolor-ok" disabled={!changed()} onClick={() => close(true)}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
};
