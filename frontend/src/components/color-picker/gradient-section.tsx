import { type Component, createEffect, createMemo, createSignal, For, Index, on, onCleanup, Show } from 'solid-js';
import ArrowLeftRight from 'lucide-solid/icons/arrow-left-right';
import Plus from 'lucide-solid/icons/plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import { backgroundHex, currentHex, routePicker, syncPickerStop } from '../../state/color-store';
import {
  allGradientPresets,
  applyGradientPreset,
  deleteGradientPreset,
  gradientState,
  saveGradientPreset,
} from '../../state/gradient-store';
import { gradientTarget } from '../../state/gradient-target';
import { hexToRgb01, rgbBytesToHex } from '../../engine/color/color';
import {
  GRADIENT_SHAPE_LABELS,
  GRADIENT_SHAPES,
  MID_MAX,
  MID_MIN,
  resolveStops,
  reverseStops,
  sampleStops,
  type ColorStop,
  type GradientShape,
  type ResolvedStop,
  type StopSource,
} from '../../utils/gradient';
import { drawGradientImage } from './gradient-preview';
import './gradient-section.css';

/**
 * GradientSection — the Gradient tool's options, shown inside the Colour panel
 * while that tool is active (round 25, v0.188.0). The artist asked for it there
 * rather than in another panel: gradient colours ARE colour choices, and the
 * toolbar's three bare icons "blended into" the brush strip.
 *
 * Shape (Photoshop's five), the stop bar, the selected stop (where its colour
 * comes from, and its opacity), Reverse, and presets. Every thumbnail is drawn
 * with `shapeT`/`sampleStops`, the CPU twin of the shader, so what you see is
 * what the tool paints.
 *
 * It edits `gradientTarget()`: a selected Gradient fill layer when there is
 * one (Photoshop's rule for a live gradient), otherwise the tool's own stops.
 * A fill layer keeps actual colours, so there Fg / Bg copy the swatch once
 * rather than following it.
 */

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const toHex = (c: readonly number[]) => rgbBytesToHex(c[0] * 255, c[1] * 255, c[2] * 255);

/** The stops as painted right now: Fg/Bg looked up, Reverse applied. */
const liveStops = (stops: readonly ColorStop[] = gradientTarget().stops): ResolvedStop[] =>
  resolveStops(gradientTarget().reverse ? reverseStops(stops) : stops, currentHex(), backgroundHex());

/** Paint a small preview of `shape` with `stops` into a canvas (straight alpha). */
function drawPreview(canvas: HTMLCanvasElement, shape: GradientShape, stops: ResolvedStop[]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  // Linear sweeps the whole width; the rest radiate from the centre to the edge.
  const a = shape === 'linear' ? { x: 0, y: h / 2 } : { x: w / 2, y: h / 2 };
  drawGradientImage(ctx, w, h, shape, stops, a, { x: w, y: h / 2 });
}

const Preview: Component<{ shape: GradientShape; stops: () => ResolvedStop[]; w: number; h: number; class: string }> = (props) => {
  let canvas!: HTMLCanvasElement;
  createEffect(() => drawPreview(canvas, props.shape, props.stops()));
  return <canvas ref={canvas} class={props.class} width={props.w} height={props.h} />;
};

const SOURCES: { id: StopSource; label: string; tip: string }[] = [
  { id: 'fg', label: 'Fg', tip: 'Follows the foreground colour' },
  { id: 'bg', label: 'Bg', tip: 'Follows the background colour' },
  { id: 'fixed', label: 'Colour', tip: 'Its own colour, whatever the swatches are' },
];

/** On a fill layer the stop keeps a colour, so Fg / Bg are one-shot copies. */
const FILL_SOURCES: { id: StopSource; label: string; tip: string }[] = [
  { id: 'fg', label: 'Fg', tip: 'Set this stop to the foreground colour (a fill layer keeps it; it does not follow the swatch)' },
  { id: 'bg', label: 'Bg', tip: 'Set this stop to the background colour (a fill layer keeps it; it does not follow the swatch)' },
];

const GradientSection: Component = () => {
  let bar!: HTMLDivElement;
  const [selected, setSelected] = createSignal(0);
  const target = () => gradientTarget();
  const isFill = () => target().layerId !== null;
  const stops = () => target().stops;
  const sel = () => Math.min(selected(), stops().length - 1);
  const selStop = () => stops()[sel()];

  // The bar shows the stops unreversed, in their editing positions; Reverse
  // shows in the thumbnails and on the canvas.
  const barStops = () => resolveStops(stops(), currentHex(), backgroundHex());

  /** One midpoint per segment between neighbouring stops (by position). The
   *  midpoint lives on the segment's left stop (`left` is its index in the
   *  unsorted store list). */
  const segments = () => {
    const order = stops()
      .map((s, i) => ({ i, pos: clamp01(s.pos) }))
      .sort((a, b) => a.pos - b.pos);
    const out: { left: number; from: number; to: number; x: number }[] = [];
    for (let k = 0; k < order.length - 1; k++) {
      const a = order[k];
      const b = order[k + 1];
      if (b.pos - a.pos < 0.02) continue; // too tight to grab; stays as it is
      const mid = stops()[a.i].mid ?? 0.5;
      out.push({ left: a.i, from: a.pos, to: b.pos, x: a.pos + mid * (b.pos - a.pos) });
    }
    return out;
  };
  const handleColor = (s: ColorStop) =>
    toHex(s.source === 'fg' ? hexToRgb01(currentHex()) : s.source === 'bg' ? hexToRgb01(backgroundHex()) : s.color);

  const posFromEvent = (clientX: number) => {
    const r = bar.getBoundingClientRect();
    return clamp01((clientX - r.left) / Math.max(1, r.width));
  };

  const patchStop = (i: number, patch: Partial<ColorStop>, commit = true) =>
    target().setStops(stops().map((s, j) => (j === i ? { ...s, ...patch } : s)), commit);

  // A drag's pointerup can land on the bar itself (the handle trails the
  // pointer), and its click must not add a stop there.
  let draggedAt = 0;

  const dragStop = (i: number, e: PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setSelected(i);
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      patchStop(i, { pos: posFromEvent(ev.clientX) }, false);
    };
    const up = (ev: PointerEvent) => {
      if (moved) {
        patchStop(i, { pos: posFromEvent(ev.clientX) });
        draggedAt = performance.now();
      }
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const dragMid = (left: number, from: number, to: number, e: PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const midAt = (clientX: number) =>
      Math.min(MID_MAX, Math.max(MID_MIN, (posFromEvent(clientX) - from) / Math.max(1e-6, to - from)));
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      patchStop(left, { mid: midAt(ev.clientX) }, false);
    };
    const up = (ev: PointerEvent) => {
      if (moved) {
        patchStop(left, { mid: midAt(ev.clientX) });
        draggedAt = performance.now();
      }
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  /** Click on the bar: a new Fixed stop with the colour already there. */
  const addStop = (e: MouseEvent) => {
    if (performance.now() - draggedAt < 300) return;
    const pos = posFromEvent(e.clientX);
    const c = sampleStops(resolveStops(stops(), currentHex(), backgroundHex()), pos);
    target().setStops([...stops(), { pos, source: 'fixed', color: [c[0], c[1], c[2]], opacity: c[3] }]);
    setSelected(stops().length - 1);
  };

  const removeStop = (i: number) => {
    if (stops().length <= 2) return; // a gradient needs two ends
    target().setStops(stops().filter((_, j) => j !== i));
    setSelected(0);
  };

  // The picker below edits the selected stop (round 39): Fg → foreground,
  // Bg → background, a Colour stop (every stop of a fill layer) → its own
  // colour. Picker drags preview live; the stop commits once they pause, so a
  // fill layer gets one undo step per pick, not one per pointer move.
  let commitTimer: ReturnType<typeof setTimeout> | undefined;
  let pending: { i: number; color: ColorStop['color'] } | null = null;
  const flush = () => {
    clearTimeout(commitTimer);
    commitTimer = undefined;
    const p = pending;
    pending = null;
    if (p && stops()[p.i]) patchStop(p.i, { color: p.color });
  };
  const sink = (hex: string) => {
    const i = sel();
    const color = hexToRgb01(hex) as ColorStop['color'];
    patchStop(i, { color }, false);
    pending = { i, color };
    clearTimeout(commitTimer);
    commitTimer = setTimeout(flush, 300);
  };
  // Re-route only when WHICH stop / what kind changes. Keyed on a memo string:
  // the stops array changes on every picker edit, and re-routing then would
  // commit each move (one undo step per move on a fill layer) and re-read the
  // hue from hex (dragging to the grey edge snapped the hue to red).
  const routeKey = createMemo(() => `${sel()}|${selStop()?.source ?? ''}|${isFill()}|${target().layerId ?? ''}`);
  createEffect(
    on(routeKey, () => {
      flush();
      const i = sel();
      const stop = selStop();
      if (!stop || (!isFill() && stop.source === 'fg')) routePicker('fg');
      else if (!isFill() && stop.source === 'bg') routePicker('bg', { label: `background colour (stop ${i + 1})` });
      else routePicker('stop', { hex: toHex(stop.color), sink, label: `stop ${i + 1}` });
    }),
  );
  // A stop changed outside the picker (its swatch input, undo): show it.
  createEffect(() => {
    const stop = selStop();
    if (stop && (isFill() || stop.source === 'fixed')) syncPickerStop(toHex(stop.color));
  });
  onCleanup(() => {
    flush();
    routePicker('fg');
  });

  const presetLive = (stopsOf: ColorStop[]) => () => liveStops(stopsOf);

  return (
    <div class="grad-section" data-testid="gradient-section">
      <div class="color-picker__section">
        {target().title}
      </div>

      <div class="grad-section__shapes" role="radiogroup" aria-label="Gradient shape">
        <For each={GRADIENT_SHAPES.filter((s) => !target().shapes || target().shapes!.includes(s))}>
          {(shape) => (
            <button
              class="grad-section__shape"
              classList={{ 'is-active': target().shape === shape }}
              role="radio"
              aria-checked={target().shape === shape}
              aria-label={`${GRADIENT_SHAPE_LABELS[shape]} gradient`}
              data-tip={`${GRADIENT_SHAPE_LABELS[shape]} gradient`}
              onClick={() => target().setShape(shape)}
            >
              <Preview shape={shape} stops={() => liveStops()} w={30} h={30} class="grad-section__thumb" />
            </button>
          )}
        </For>
      </div>
      {/* One caption for the chosen shape: five labels don't fit a panel this
          narrow ("Reflected" clipped), and the thumbnails carry the rest. */}
      <div class="grad-section__shape-name">{GRADIENT_SHAPE_LABELS[target().shape]}</div>

      <div class="grad-section__bar-wrap">
        <div
          class="grad-section__bar"
          ref={bar}
          onClick={addStop}
          data-tip="Click to add a stop · drag a stop to move it · double-click to delete"
        >
          {/* Drawn with sampleStops, not a CSS gradient: CSS colour hints use a
              different midpoint curve, so the bar would lie about midpoints. */}
          <Preview shape="linear" stops={barStops} w={256} h={1} class="grad-section__bar-fill" />
          <Index each={segments()}>
            {(g) => (
              <button
                class="grad-section__mid"
                style={{ left: `${g().x * 100}%` }}
                aria-label="Midpoint"
                data-tip="Midpoint — where the two colours are half and half · drag to slide · double-click to centre"
                onPointerDown={(e) => dragMid(g().left, g().from, g().to, e)}
                onClick={(e) => e.stopPropagation()}
                onDblClick={(e) => {
                  e.stopPropagation();
                  patchStop(g().left, { mid: undefined });
                }}
              />
            )}
          </Index>
          <Index each={stops()}>
            {(s, i) => (
              <button
                class="grad-section__handle"
                classList={{ 'is-selected': sel() === i }}
                style={{ left: `${s().pos * 100}%`, background: handleColor(s()) }}
                aria-label={`Stop ${i + 1}`}
                onPointerDown={(e) => dragStop(i, e)}
                onClick={(e) => e.stopPropagation()}
                onDblClick={(e) => {
                  e.stopPropagation();
                  removeStop(i);
                }}
              >
                <Show when={s().source !== 'fixed'}>
                  <span class="grad-section__handle-tag">{s().source === 'fg' ? 'F' : 'B'}</span>
                </Show>
              </button>
            )}
          </Index>
        </div>
      </div>

      <Show when={selStop()}>
        {(stop) => (
          <div class="grad-section__stop">
            <div class="toolbar__seg" role="radiogroup" aria-label="Stop colour">
              <For each={isFill() ? FILL_SOURCES : SOURCES}>
                {(src) => (
                  <button
                    class="button grad-section__src"
                    classList={{ 'is-active': stop().source === src.id }}
                    role="radio"
                    aria-checked={stop().source === src.id}
                    data-tip={src.tip}
                    onClick={() => patchStop(sel(), { source: src.id })}
                  >
                    {src.label}
                  </button>
                )}
              </For>
            </div>
            <Show when={stop().source === 'fixed' || isFill()}>
              <input
                type="color"
                class="grad-section__color"
                aria-label="Stop colour"
                value={toHex(stop().color)}
                onInput={(e) => patchStop(sel(), { color: hexToRgb01(e.currentTarget.value) }, false)}
                onChange={(e) => patchStop(sel(), { color: hexToRgb01(e.currentTarget.value) })}
              />
            </Show>
            <label class="grad-section__opacity" data-tip="Stop opacity">
              <span>Opacity</span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(stop().opacity * 100)}
                aria-label="Stop opacity"
                onInput={(e) => patchStop(sel(), { opacity: +e.currentTarget.value / 100 }, false)}
                onChange={(e) => patchStop(sel(), { opacity: +e.currentTarget.value / 100 })}
              />
              <span class="grad-section__val">{Math.round(stop().opacity * 100)}%</span>
            </label>
            <button
              class="button button--icon"
              data-tip="Delete this stop (a gradient keeps at least two)"
              aria-label="Delete stop"
              disabled={stops().length <= 2}
              onClick={() => removeStop(sel())}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </Show>

      <div class="grad-section__row">
        <button
          class="button grad-section__reverse"
          classList={{ 'is-active': target().reverse }}
          aria-pressed={target().reverse}
          data-tip="Reverse — paint the gradient the other way round"
          onClick={() => target().toggleReverse()}
        >
          <ArrowLeftRight size={13} /> Reverse
        </button>
      </div>

      <div class="color-picker__section">Gradient presets</div>
      <div class="grad-section__presets">
        <For each={allGradientPresets()}>
          {(p) => (
            <div class="grad-section__preset-wrap">
              <button
                class="grad-section__preset"
                classList={{ 'is-active': !isFill() && gradientState.activePresetId === p.id }}
                aria-label={`Use ${p.name}`}
                data-tip={p.name}
                onClick={() => {
                  // On a fill layer a preset's Fg/Bg stops take today's swatches.
                  if (isFill()) target().setStops(p.stops.map((x) => ({ ...x, color: [...x.color] as typeof x.color })));
                  else applyGradientPreset(p.id);
                  setSelected(0);
                }}
              >
                <Preview shape="linear" stops={presetLive(p.stops)} w={44} h={16} class="grad-section__preset-thumb" />
              </button>
              <Show when={gradientState.presets.some((u) => u.id === p.id)}>
                <button
                  class="color-picker__swatch-remove grad-section__preset-remove"
                  aria-label={`Delete ${p.name}`}
                  data-tip="Delete preset"
                  onClick={() => deleteGradientPreset(p.id)}
                >
                  ×
                </button>
              </Show>
            </div>
          )}
        </For>
        <button
          class="button button--icon grad-section__preset-add"
          data-tip="Save these stops as a preset"
          aria-label="Save gradient preset"
          onClick={() => saveGradientPreset(undefined, isFill() ? stops() : undefined)}
        >
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
};

export default GradientSection;
