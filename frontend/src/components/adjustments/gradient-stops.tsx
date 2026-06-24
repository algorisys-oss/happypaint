import { type Component, createSignal, For, Show } from 'solid-js';
import type { GradientStop } from '../../engine/adjustments/adjustment-renderer';
import { gradientStopsOf } from '../../engine/adjustments/adjustment-renderer';
import { hexToRgb01, rgbBytesToHex } from '../../engine/color/color';
import './gradient-stops.css';

/**
 * GradientStops — a multi-stop gradient editor (Photoshop/Procreate-style) for
 * the Gradient Map adjustment. A gradient bar with draggable colour stops:
 * click the bar to add a stop, drag a stop to move/reorder it, double-click to
 * delete (min 2 stops), and click a stop to recolour it. Emits the full stop
 * list on every preview-worthy change, and once on gesture end (commit).
 */

const toHex = (c: [number, number, number]) => rgbBytesToHex(c[0] * 255, c[1] * 255, c[2] * 255);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Colour at position t by linear interpolation between sorted stops. */
function colorAt(sorted: GradientStop[], t: number): [number, number, number] {
  if (t <= sorted[0].pos) return sorted[0].color;
  const last = sorted[sorted.length - 1];
  if (t >= last.pos) return last.color;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.pos && t <= b.pos) {
      const f = b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos);
      return [
        a.color[0] + (b.color[0] - a.color[0]) * f,
        a.color[1] + (b.color[1] - a.color[1]) * f,
        a.color[2] + (b.color[2] - a.color[2]) * f,
      ];
    }
  }
  return last.color;
}

const GradientStops: Component<{
  stops: GradientStop[];
  /** Live update while editing (drag / colour pick) — no history. */
  onPreview: (stops: GradientStop[]) => void;
  /** Settle one edit (drag release, stop add/delete, colour committed). */
  onCommit: (stops: GradientStop[]) => void;
}> = (props) => {
  let bar!: HTMLDivElement;
  const [selected, setSelected] = createSignal(0);

  const sorted = () => [...props.stops].sort((a, b) => a.pos - b.pos);
  const css = () =>
    `linear-gradient(to right, ${sorted()
      .map((s) => `${toHex(s.color)} ${(s.pos * 100).toFixed(1)}%`)
      .join(', ')})`;

  const posFromEvent = (clientX: number) => {
    const r = bar.getBoundingClientRect();
    return clamp01((clientX - r.left) / Math.max(1, r.width));
  };

  const dragStop = (i: number, e: PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setSelected(i);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const next = props.stops.map((s, j) => (j === i ? { ...s, pos: posFromEvent(ev.clientX) } : s));
      props.onPreview(next);
    };
    const up = (ev: PointerEvent) => {
      const next = props.stops.map((s, j) => (j === i ? { ...s, pos: posFromEvent(ev.clientX) } : s));
      props.onCommit(next);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const addStop = (e: MouseEvent) => {
    const pos = posFromEvent(e.clientX);
    const next = [...props.stops, { pos, color: colorAt(sorted(), pos) }];
    props.onCommit(next);
    setSelected(next.length - 1);
  };

  const removeStop = (i: number, e: MouseEvent) => {
    e.stopPropagation();
    if (props.stops.length <= 2) return; // keep at least two stops
    const next = props.stops.filter((_, j) => j !== i);
    props.onCommit(next);
    setSelected(0);
  };

  const recolor = (hex: string, commit: boolean) => {
    const i = Math.min(selected(), props.stops.length - 1);
    const next = props.stops.map((s, j) => (j === i ? { ...s, color: hexToRgb01(hex) } : s));
    (commit ? props.onCommit : props.onPreview)(next);
  };

  return (
    <div class="grad-stops">
      <div
        class="grad-stops__bar"
        ref={bar}
        style={{ background: css() }}
        onClick={addStop}
        title="Click to add a stop"
      >
        <For each={props.stops}>
          {(s, i) => (
            <button
              class="grad-stops__handle"
              classList={{ 'is-selected': selected() === i() }}
              style={{ left: `${s.pos * 100}%`, background: toHex(s.color) }}
              title="Drag to move · double-click to delete"
              onPointerDown={(e) => dragStop(i(), e)}
              onClick={(e) => e.stopPropagation()}
              onDblClick={(e) => removeStop(i(), e)}
            />
          )}
        </For>
      </div>
      <Show when={props.stops[Math.min(selected(), props.stops.length - 1)]}>
        {(stop) => (
          <label class="grad-stops__color" data-tip="Selected stop colour">
            Stop
            <input
              type="color"
              value={toHex(stop().color)}
              onInput={(e) => recolor(e.currentTarget.value, false)}
              onChange={(e) => recolor(e.currentTarget.value, true)}
            />
          </label>
        )}
      </Show>
    </div>
  );
};

export { gradientStopsOf };
export default GradientStops;
