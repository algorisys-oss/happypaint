import { type Component, For } from 'solid-js';
import type { BlendRange } from '../../engine/look-meta';

/**
 * BlendIfBar — one of Blend If's two bars (This Layer / Underlying Layer): a
 * tone gradient with a black slider and a white slider, as in Photoshop's
 * Blending Options. A slider moves as one; Alt-drag (or `split`) pulls its
 * two halves apart for a soft transition, and once split each half is
 * grabbed by whichever is nearer. Arrow keys move a focused slider.
 *
 * Values are Photoshop's: [black low, black high, white low, white high],
 * 0..255, kept ordered (black never passes white).
 */

type Handle = 'black' | 'white';

const clampOrder = (r: BlendRange): BlendRange => {
  const [bl, bh, wl, wh] = r.map((v) => Math.max(0, Math.min(255, Math.round(v))));
  const b0 = Math.min(bl, bh), b1 = Math.max(bl, bh);
  const w0 = Math.min(wl, wh), w1 = Math.max(wl, wh);
  // Black never passes white.
  return [b0, Math.min(b1, w0), Math.max(w0, b1), w1];
};

/** Move one slider (both halves, or one half when splitting) to `v`. */
export function moveHandle(r: BlendRange, h: Handle, v: number, part: 'both' | 'low' | 'high'): BlendRange {
  const [bl, bh, wl, wh] = r;
  if (h === 'black') {
    if (part === 'both') {
      const d = bh - bl;
      const lo = Math.max(0, Math.min(v, wl - d));
      return clampOrder([lo, lo + d, wl, wh]);
    }
    return clampOrder(part === 'low' ? [Math.min(v, bh), bh, wl, wh] : [bl, Math.max(v, bl), wl, wh]);
  }
  if (part === 'both') {
    const d = wh - wl;
    const lo = Math.max(bh, Math.min(v, 255 - d));
    return clampOrder([bl, bh, lo, lo + d]);
  }
  return clampOrder(part === 'low' ? [bl, bh, Math.min(v, wh), wh] : [bl, bh, wl, Math.max(v, wl)]);
}

const label = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo}/${hi}`);

const BlendIfBar: Component<{
  label: string;
  value: BlendRange;
  /** Track colour at 255 (gray = white; a channel = its colour). */
  tint: string;
  split: boolean;
  onBegin: () => void;
  onInput: (r: BlendRange) => void;
  onCommit: () => void;
}> = (props) => {
  let track!: HTMLDivElement;
  const toValue = (clientX: number) => {
    const r = track.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * 255);
  };
  const down = (h: Handle, e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    props.onBegin();
    const [bl, bh, wl, wh] = props.value;
    const [lo, hi] = h === 'black' ? [bl, bh] : [wl, wh];
    const splitting = e.altKey || props.split;
    const start = toValue(e.clientX);
    // Already split: grab the nearer half. Splitting now: the half the drag
    // heads toward (decided on the first move).
    let part: 'both' | 'low' | 'high' | null =
      lo !== hi ? (Math.abs(start - lo) <= Math.abs(start - hi) ? 'low' : 'high') : splitting ? null : 'both';
    const move = (ev: PointerEvent) => {
      const v = toValue(ev.clientX);
      if (part === null) {
        if (v === start) return;
        part = v < start ? 'low' : 'high';
      }
      props.onInput(moveHandle(props.value, h, v, part));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      props.onCommit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const key = (h: Handle, e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : 0;
    if (!d) return;
    e.preventDefault();
    props.onBegin();
    const [bl, , wl] = props.value;
    props.onInput(moveHandle(props.value, h, (h === 'black' ? bl : wl) + d, 'both'));
    props.onCommit();
  };
  const pct = (v: number) => `${(v / 255) * 100}%`;
  const halves = (h: Handle) => {
    const [bl, bh, wl, wh] = props.value;
    return h === 'black' ? [bl, bh] : [wl, wh];
  };
  return (
    <div class="blend-if-bar">
      <div class="blend-if-bar__head">
        <span>{props.label}</span>
        <span class="blend-if-bar__nums">
          {label(props.value[0], props.value[1])} · {label(props.value[2], props.value[3])}
        </span>
      </div>
      <div class="blend-if-bar__track" ref={track} style={{ background: `linear-gradient(to right, #000, ${props.tint})` }}>
        <For each={['black', 'white'] as Handle[]}>
          {(h) => (
            <div
              class="blend-if-bar__handle"
              classList={{ 'blend-if-bar__handle--white': h === 'white' }}
              role="slider"
              tabindex="0"
              aria-label={`${props.label} — ${h} slider`}
              aria-valuemin={0}
              aria-valuemax={255}
              aria-valuenow={halves(h)[0]}
              onPointerDown={(e) => down(h, e)}
              onKeyDown={(e) => key(h, e)}
            >
              <For each={halves(h)[0] === halves(h)[1] ? [halves(h)[0]] : halves(h)}>
                {(v, i) => (
                  <span
                    class="blend-if-bar__tri"
                    classList={{ 'is-half': halves(h)[0] !== halves(h)[1], 'is-left': i() === 0 }}
                    style={{ left: pct(v) }}
                  />
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  );
};

export default BlendIfBar;
