/**
 * Curve editor — one property's value over time, inside the Motion panel
 * (animation A1, slice 4). Drag a key to retime it and change its value; drag
 * the round handles to shape the span after the playhead's key. Drag empty
 * space to look along the timeline, tap it to move the playhead, pinch or
 * scroll to zoom. Works the same by finger, pen and mouse: hits are found by
 * distance, with a finger-sized reach.
 */

import { type Component, For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Diamond from 'lucide-solid/icons/diamond';
import X from 'lucide-solid/icons/x';
import ZoomIn from 'lucide-solid/icons/zoom-in';
import ZoomOut from 'lucide-solid/icons/zoom-out';
import { controlsOf, EASE_PRESETS, easeLabel, easePath, tickStep, valueRange, withPropKeyMoved, type Bez, type EasePreset } from '../../engine/anim/curve';
import { evaluateTrack } from '../../engine/anim/keyframes';
import { cloneMotion, motionProps, type AnimMotion, type MotionProp } from '../../engine/anim/motion';
import { animationState, setSlot, totalSlots } from '../../state/animation-store';
import { targetMotion } from '../../state/animation-motion';
import {
  applyPreset, commitCurve, curveKeys, curveSpan, deleteEase, easeAll, easedMotion, previewCurve, savedEases, saveEase,
  setCurveKey, setCurveProp, setEaseAll, shownProp, smoothCurveKey, stepCurveKey, tidyValue, toggleCurveKey,
} from '../../state/motion-curves';
import { flashNotice } from '../../state/ui-store';
import './curve-editor.css';

/** Left gutter for values, bottom strip for frames, breathing room at the top. */
const PAD = { l: 40, r: 14, t: 12, b: 20 };
/** How near a press must land to take hold of a key or handle, CSS px. */
const REACH = { mouse: 12, touch: 24 };
/** A handle that sits on its key is drawn this far along, so it can be held. */
const MIN_ARM = 30;
const MIN_FRAMES = 4;

interface Hit {
  kind: 'key' | 'h1' | 'h2';
  x: number;
  y: number;
}

const CurveEditor: Component<{ labels: Record<MotionProp, string>; units: Record<MotionProp, string> }> = (props) => {
  let svg!: SVGSVGElement;
  const [box, setBox] = createSignal({ w: 320, h: 190 });
  const [naming, setNaming] = createSignal(false);
  /** The frames in view; null = the whole timeline. */
  const [view, setView] = createSignal<[number, number] | null>(null);
  /** Value range held still while something is dragged. */
  const [heldRange, setHeldRange] = createSignal<[number, number] | null>(null);

  onMount(() => {
    const ro = new ResizeObserver(() => setBox({ w: Math.max(120, svg.clientWidth), h: Math.max(80, svg.clientHeight) }));
    ro.observe(svg);
    onCleanup(() => ro.disconnect());
  });

  const last = () => Math.max(1, totalSlots() - 1, ...curveKeys().map((k) => k.t));
  const frames = createMemo<[number, number]>(() => {
    const v = view();
    if (!v) return [0, last()];
    const span = Math.min(last(), v[1] - v[0]);
    const a = Math.max(0, Math.min(last() - span, v[0]));
    return [a, a + span];
  });
  const span = createMemo(() => curveSpan());
  /** The active span's control points, in frames and values. */
  const handles = createMemo(() => {
    const s = span();
    const c = s?.next && controlsOf(s.key);
    if (!s?.next || !c) return null;
    const dt = s.next.t - s.key.t;
    const dv = s.next.v - s.key.v;
    return { bez: c, p1: { t: s.key.t + c[0] * dt, v: s.key.v + c[1] * dv }, p2: { t: s.key.t + c[2] * dt, v: s.key.v + c[3] * dv } };
  });
  const values = createMemo<[number, number]>(() => {
    const held = heldRange();
    if (held) return held;
    let [lo, hi] = valueRange(curveKeys(), ...frames());
    const h = handles();
    if (h) {
      lo = Math.min(lo, h.p1.v, h.p2.v);
      hi = Math.max(hi, h.p1.v, h.p2.v);
    }
    const pad = Math.max((hi - lo) * 0.12, 5);
    return [lo - pad, hi + pad];
  });
  const plotW = () => box().w - PAD.l - PAD.r;
  const plotH = () => box().h - PAD.t - PAD.b;
  const px = (t: number) => PAD.l + ((t - frames()[0]) / (frames()[1] - frames()[0])) * plotW();
  const py = (v: number) => PAD.t + (1 - (v - values()[0]) / (values()[1] - values()[0])) * plotH();
  const frameAt = (x: number) => frames()[0] + ((x - PAD.l) / plotW()) * (frames()[1] - frames()[0]);
  const perFrame = () => plotW() / (frames()[1] - frames()[0]);
  const perValue = () => plotH() / (values()[1] - values()[0]);

  const line = createMemo(() => {
    const ks = curveKeys();
    if (!ks.length) return '';
    const [a, b] = frames();
    const n = Math.max(60, Math.min(600, Math.round(plotW())));
    const ts = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
    // The keys themselves, and just before each: a Hold jumps upright.
    for (const k of ks) if (k.t >= a && k.t <= b) ts.push(k.t, Math.max(a, k.t - 1e-6));
    ts.sort((x, y) => x - y);
    return ts.map((t, i) => `${i ? 'L' : 'M'}${px(t).toFixed(1)} ${py(evaluateTrack(ks, t)!).toFixed(1)}`).join('');
  });

  const ticksT = createMemo(() => {
    const [a, b] = frames();
    const step = tickStep(b - a, plotW() / 55, true);
    const out: number[] = [];
    // Frame numbers count from 1: tick 1, 1 + step, …
    for (let t = Math.ceil(a / step) * step; t <= b + 1e-6; t += step) out.push(t);
    return out;
  });
  const ticksV = createMemo(() => {
    const [a, b] = values();
    const step = tickStep(b - a, plotH() / 34);
    const out: number[] = [];
    for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  });

  /** Where each handle is drawn: on its point, or pushed clear of its key. */
  const arm = (kt: number, kv: number, p: { t: number; v: number }, away: 1 | -1) => {
    const kx = px(kt);
    const ky = py(kv);
    const dx = px(p.t) - kx;
    const dy = py(p.v) - ky;
    const d = Math.hypot(dx, dy);
    if (d >= MIN_ARM) return { x: kx + dx, y: ky + dy, kx, ky };
    return d < 1 ? { x: kx + away * MIN_ARM, y: ky, kx, ky } : { x: kx + (dx / d) * MIN_ARM, y: ky + (dy / d) * MIN_ARM, kx, ky };
  };
  const knobs = createMemo(() => {
    const s = span();
    const h = handles();
    if (!s?.next || !h) return null;
    return { h1: arm(s.key.t, s.key.v, h.p1, 1), h2: arm(s.next.t, s.next.v, h.p2, -1) };
  });

  // ── Pointer: keys, handles, look around, pinch ──
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch: { dist: number; mid: number; view: [number, number] } | null = null;
  let drag:
    | { id: number; x: number; y: number; moved: boolean; before: AnimMotion | undefined; next: AnimMotion | undefined }
      & ({ kind: 'key'; t: number; v: number; at: number; slot: number } | { kind: 'h1' | 'h2'; t: number; bez: Bez } | { kind: 'blank'; view: [number, number] })
    | null = null;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hitAt = (x: number, y: number, reach: number): (Hit & { t: number; v: number }) | null => {
    const found: (Hit & { t: number; v: number; d: number })[] = [];
    const see = (kind: Hit['kind'], hx: number, hy: number, t: number, v: number, bias = 0) => {
      const d = Math.hypot(hx - x, hy - y);
      if (d <= reach) found.push({ kind, x: hx, y: hy, t, v, d: d + bias });
    };
    for (const k of curveKeys()) see('key', px(k.t), py(k.v), k.t, k.v);
    const kn = knobs();
    if (kn) {
      see('h1', kn.h1.x, kn.h1.y, 0, 0);
      see('h2', kn.h2.x, kn.h2.y, 0, 0);
    }
    return found.sort((a, b) => a.d - b.d)[0] ?? null;
  };
  const endDrag = (keep: boolean) => {
    const d = drag;
    drag = null;
    setHeldRange(null);
    if (!d || d.kind === 'blank' || !d.moved) return;
    if (keep) commitCurve(d.before, d.next, d.kind === 'key' ? 'Move keyframe' : 'Keyframe curve');
    else {
      previewCurve(d.before);
      if (d.kind === 'key') setSlot(d.slot);
    }
  };
  const zoom = (factor: number, about = (frames()[0] + frames()[1]) / 2) => {
    const [a, b] = frames();
    const size = Math.max(Math.min(MIN_FRAMES, last()), (b - a) * factor);
    if (size >= last()) return setView(null);
    const start = about - ((about - a) / (b - a)) * size;
    setView([start, start + size]);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button > 0 || !curveKeys().length) return;
    e.preventDefault();
    const p = local(e);
    pointers.set(e.pointerId, p);
    svg.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      endDrag(false); // a second finger means zoom, not edit
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.max(10, Math.abs(a.x - b.x)), mid: frameAt((a.x + b.x) / 2), view: [...frames()] };
      return;
    }
    if (pointers.size > 2) return;
    const before = cloneMotion(targetMotion());
    const base = { id: e.pointerId, x: p.x, y: p.y, moved: false, before, next: before };
    const hit = hitAt(p.x, p.y, e.pointerType === 'mouse' ? REACH.mouse : REACH.touch);
    const s = span();
    const h = handles();
    if (hit?.kind === 'key') {
      drag = { ...base, kind: 'key', t: hit.t, v: hit.v, at: hit.t, slot: animationState.slot };
      setHeldRange([...values()]);
      setSlot(hit.t);
    } else if (hit && s && h) {
      drag = { ...base, kind: hit.kind as 'h1' | 'h2', t: s.key.t, bez: [...h.bez] };
      setHeldRange([...values()]);
    } else drag = { ...base, kind: 'blank', view: [...frames()] };
  };

  const onMove = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const size = Math.max(Math.min(MIN_FRAMES, last()), ((pinch.view[1] - pinch.view[0]) * pinch.dist) / Math.max(10, Math.abs(a.x - b.x)));
      const start = pinch.mid - (((a.x + b.x) / 2 - PAD.l) / plotW()) * size;
      setView(size >= last() ? null : [start, start + size]);
      return;
    }
    const d = drag;
    if (!d || d.id !== e.pointerId) return;
    let dx = p.x - d.x;
    let dy = p.y - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    // Shift keeps to one direction, as elsewhere in the app.
    if (e.shiftKey && d.kind !== 'blank') Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
    if (d.kind === 'blank') {
      if (!view()) return;
      const by = dx / perFrame();
      setView([d.view[0] - by, d.view[1] - by]);
      return;
    }
    const prop = shownProp();
    if (d.kind === 'key') {
      const r = withPropKeyMoved(d.before, prop, d.t, d.t + dx / perFrame(), tidyValue(prop, d.v - dy / perValue()), totalSlots() - 1);
      d.next = r.motion;
      previewCurve(r.motion);
      if (r.t !== d.at) setSlot((d.at = r.t));
      return;
    }
    const s = span();
    if (!s?.next) return;
    const i = d.kind === 'h1' ? 0 : 2;
    const bez: Bez = [...d.bez];
    const dv = s.next.v - s.key.v;
    bez[i] = Math.min(1, Math.max(0, bez[i] + dx / perFrame() / (s.next.t - s.key.t)));
    // Between two equal values there is no height to shape.
    if (dv !== 0) bez[i + 1] = Math.min(4, Math.max(-3, bez[i + 1] - dy / perValue() / dv));
    d.next = easedMotion(d.before, d.t, 'bezier', bez.map((n) => Math.round(n * 1000) / 1000) as Bez);
    previewCurve(d.next);
  };

  const onUp = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      return;
    }
    if (drag?.id !== e.pointerId) return;
    if (drag.kind === 'blank' && !drag.moved && e.type === 'pointerup') {
      setSlot(Math.max(0, Math.min(totalSlots() - 1, Math.round(frameAt(drag.x)))));
    }
    endDrag(e.type === 'pointerup');
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag(false);
  };
  onMount(() => {
    window.addEventListener('keydown', onEsc, true);
    // Solid's delegated wheel is passive; this one must stop the page zooming.
    const wheel = (e: WheelEvent) => {
      if (!curveKeys().length) return;
      e.preventDefault();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        if (!view()) return;
        const by = (e.deltaX || e.deltaY) / perFrame();
        setView([frames()[0] + by, frames()[1] + by]);
      } else zoom(Math.exp(Math.sign(e.deltaY) * 0.2), frameAt(local(e).x));
    };
    svg.addEventListener('wheel', wheel, { passive: false });
    onCleanup(() => {
      window.removeEventListener('keydown', onEsc, true);
      svg.removeEventListener('wheel', wheel);
      endDrag(false); // the panel closed mid-drag
    });
  });

  const onKeyHere = () => span()?.key.t === animationState.slot;
  const unit = () => props.units[shownProp()];
  const useName = (el: HTMLInputElement) => {
    const h = handles();
    if (!h) return;
    const kept = saveEase(el.value, h.bez);
    setNaming(false);
    flashNotice(kept ? 'Ease saved' : 'Ease saved until you close the app: this browser is not storing settings');
  };
  const Tile: Component<{ p: EasePreset; saved?: boolean }> = (t) => {
    const on = () => {
      const s = span();
      return !!s && (s.key.ease ?? 'linear') === t.p.ease && (!t.p.bez || String(s.key.bez) === String(t.p.bez));
    };
    return (
      <div class="curve-ed__tile-wrap">
        <button
          class="curve-ed__tile"
          classList={{ 'is-active': on() }}
          aria-pressed={on()}
          disabled={!span()?.next}
          data-testid={`curve-preset-${t.saved ? 'saved' : t.p.id}`}
          onClick={() => applyPreset(t.p)}
        >
          <svg viewBox="0 0 48 30" aria-hidden="true"><path d={easePath(t.p, 48, 30)} /></svg>
          <span>{t.p.label}</span>
        </button>
        <Show when={t.saved}>
          <button class="curve-ed__tile-x" aria-label={`Delete the ease ${t.p.label}`} onClick={() => deleteEase(t.p.id)}>
            <X size={12} />
          </button>
        </Show>
      </div>
    );
  };

  return (
    <div class="curve-ed" data-testid="curve-editor">
      <div class="curve-ed__row" role="group" aria-label="Property shown">
        <For each={motionProps(targetMotion())}>
          {(p) => (
            <button
              class="anim-bar__ops-btn anim-motion__chip"
              classList={{ 'is-active': shownProp() === p }}
              aria-pressed={shownProp() === p}
              disabled={!targetMotion()?.[p]?.length}
              data-testid={`curve-prop-${p}`}
              onClick={() => setCurveProp(p)}
            >
              {props.labels[p]}
            </button>
          )}
        </For>
      </div>
      <svg
        ref={svg}
        class="curve-ed__graph"
        role="img"
        aria-label={`${props.labels[shownProp()]} over time`}
        data-testid="curve-graph"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <g class="curve-ed__grid">
          <For each={ticksV()}>
            {(v) => (
              <>
                <line x1={PAD.l} x2={box().w - PAD.r} y1={py(v)} y2={py(v)} classList={{ 'is-zero': v === 0 }} />
                <text x={PAD.l - 5} y={py(v) + 3.5} text-anchor="end">{v}</text>
              </>
            )}
          </For>
          <For each={ticksT()}>
            {(t) => (
              <>
                <line x1={px(t)} x2={px(t)} y1={PAD.t} y2={box().h - PAD.b} />
                <text x={px(t)} y={box().h - 6} text-anchor="middle">{t + 1}</text>
              </>
            )}
          </For>
        </g>
        <Show when={curveKeys().length} fallback={<text class="curve-ed__empty" x="50%" y="50%" text-anchor="middle">No keys yet: add one here, then another later</text>}>
          <Show when={animationState.slot >= frames()[0] - 0.001 && animationState.slot <= frames()[1] + 0.001}>
            <line class="curve-ed__playhead" x1={px(animationState.slot)} x2={px(animationState.slot)} y1={PAD.t - 6} y2={box().h - PAD.b} />
          </Show>
          <path class="curve-ed__line" d={line()} data-testid="curve-line" />
          <Show when={knobs()}>
            {(k) => (
              <For each={['h1', 'h2'] as const}>
                {(h) => (
                  <g class="curve-ed__handle">
                    <line x1={k()[h].kx} y1={k()[h].ky} x2={k()[h].x} y2={k()[h].y} />
                    <circle cx={k()[h].x} cy={k()[h].y} r="6" data-testid={`curve-${h}`} />
                  </g>
                )}
              </For>
            )}
          </Show>
          <For each={curveKeys().filter((k) => k.t >= frames()[0] - 0.001 && k.t <= frames()[1] + 0.001)}>
            {(k) => (
              <rect
                class="curve-ed__key"
                classList={{ 'is-active': span()?.key.t === k.t }}
                data-testid={`curve-key-${k.t}`}
                x={px(k.t) - 5}
                y={py(k.v) - 5}
                width="10"
                height="10"
                transform={`rotate(45 ${px(k.t)} ${py(k.v)})`}
              />
            )}
          </For>
        </Show>
      </svg>
      <div class="curve-ed__row">
        <button class="anim-bar__ops-btn" aria-label="Previous key of this property" data-testid="curve-prev" disabled={!curveKeys().some((k) => k.t < animationState.slot)} onClick={() => stepCurveKey(-1)}>
          <ChevronLeft size={14} />
        </button>
        <button
          class="anim-bar__ops-btn"
          data-testid="curve-key"
          data-tip={onKeyHere() ? 'Remove this key of this property' : 'Add a key on the curve at the playhead: the motion stays the same'}
          onClick={toggleCurveKey}
        >
          <Diamond size={14} /> {onKeyHere() ? 'Remove key' : 'Add key'}
        </button>
        <button class="anim-bar__ops-btn" aria-label="Next key of this property" data-testid="curve-next" disabled={!curveKeys().some((k) => k.t > animationState.slot)} onClick={() => stepCurveKey(1)}>
          <ChevronRight size={14} />
        </button>
        <span class="curve-ed__gap" />
        <button class="anim-bar__ops-btn" aria-label="Zoom out in time" data-testid="curve-zoom-out" disabled={!view()} onClick={() => zoom(1.6)}>
          <ZoomOut size={14} />
        </button>
        <button class="anim-bar__ops-btn" aria-label="Zoom in on the playhead" data-testid="curve-zoom-in" disabled={last() <= MIN_FRAMES} onClick={() => zoom(1 / 1.6, animationState.slot)}>
          <ZoomIn size={14} />
        </button>
        <button class="anim-bar__ops-btn" data-testid="curve-fit" data-tip="Show the whole timeline" disabled={!view()} onClick={() => setView(null)}>
          Fit
        </button>
      </div>
      <Show when={span()}>
        {(s) => (
          <>
            <div class="curve-ed__row">
              <label class="curve-ed__field">
                Frame
                <input type="number" class="anim-motion__num" min={1} step={1} value={s().key.t + 1} data-testid="curve-frame"
                  onChange={(e) => { setCurveKey({ t: Number(e.currentTarget.value) - 1 }); e.currentTarget.value = String(s().key.t + 1); }} />
              </label>
              <label class="curve-ed__field">
                {props.labels[shownProp()]}
                <input type="number" class="anim-motion__num" step={shownProp() === 'x' || shownProp() === 'y' ? 1 : 0.1} value={tidyValue(shownProp(), s().key.v)} data-testid="curve-value"
                  onChange={(e) => { setCurveKey({ v: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value) }); e.currentTarget.value = String(s().key.v); }} />
                <span class="anim-motion__unit">{unit()}</span>
              </label>
              <button class="anim-bar__ops-btn" data-testid="curve-smooth" data-tip="Round off the corner at this key, so the motion flows through it" disabled={curveKeys().length < 2} onClick={smoothCurveKey}>
                Smooth
              </button>
            </div>
            <div class="curve-ed__row">
              <span class="curve-ed__ease" data-testid="curve-ease-name">
                {s().next ? `To the next key: ${easeLabel(s().key)}` : 'The last key: the value stays from here on'}
              </span>
              <button class="anim-bar__ops-btn" data-testid="curve-save" data-tip="Keep this curve in the list, for any drawing on this device" disabled={!handles()} onClick={() => setNaming(!naming())}>
                Save ease…
              </button>
            </div>
            <Show when={naming()}>
              <form class="curve-ed__row" onSubmit={(e) => { e.preventDefault(); useName(e.currentTarget.elements.namedItem('ease') as HTMLInputElement); }}>
                <input name="ease" class="curve-ed__name" maxLength={40} placeholder={`My ease ${savedEases().length + 1}`} aria-label="Name for this ease" data-testid="curve-name" ref={(el) => queueMicrotask(() => el.focus())} />
                <button class="anim-bar__ops-btn" type="submit" data-testid="curve-name-ok">Save</button>
              </form>
            </Show>
            <Show when={s().next}>
              <div class="curve-ed__library" role="group" aria-label="Ready-made eases" data-testid="curve-presets">
                <For each={savedEases()}>{(p) => <Tile p={p} saved />}</For>
                <For each={EASE_PRESETS}>{(p) => <Tile p={p} />}</For>
              </div>
            </Show>
            <label class="curve-ed__all">
              <input type="checkbox" checked={easeAll()} data-testid="curve-all" onChange={(e) => setEaseAll(e.currentTarget.checked)} />
              Same curve for every property keyed at this frame
            </label>
          </>
        )}
      </Show>
    </div>
  );
};

export default CurveEditor;
