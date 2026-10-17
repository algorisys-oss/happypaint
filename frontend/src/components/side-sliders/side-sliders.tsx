import { type Component, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import Pipette from 'lucide-solid/icons/pipette';
import Undo2 from 'lucide-solid/icons/undo-2';
import Redo2 from 'lucide-solid/icons/redo-2';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import GripVertical from 'lucide-solid/icons/grip-vertical';
import Blend from 'lucide-solid/icons/blend';
import { brushState, setOpacity, setSize } from '../../state/brush-store';
import { floatSideSliders, setSideSlidersFloat, setSideSlidersOffset, settingsState } from '../../state/settings-store';
import { historyState, redo, undo } from '../../state/history-store';
import { oneShotEyedropperPending, startOneShotEyedropper, toolState } from '../../state/tool-store';
import { guidesState } from '../../state/guides-store';
import { sizeFromSlider, sliderFromSize } from '../../utils/size-curve';
import type { EntryRange } from '../../utils/slider-entry';
import ValueEntry from './value-entry';
import {
  clampFloat,
  edgeRoom,
  isEdgeMode,
  orientationOf,
  shouldTearOff,
  type StripOrientation,
} from '../../utils/side-sliders-placement';
import './side-sliders.css';

/**
 * SideSliders — Procreate's sidebar: brush Size, the eyedropper square,
 * Opacity, then undo / redo. It sits over the stage and does not move with the
 * canvas when you pan, zoom or rotate. Shown for every tool, as in Procreate;
 * Size and Opacity live here, not in the options row (decision 2026-10-10);
 * the Brush settings panel also has typed fields for both.
 *
 * Placement (round 27, `utils/side-sliders-placement.ts`): on any stage edge
 * (vertical on the sides, horizontal top and bottom, the grip slides it along
 * the edge), floating anywhere (pull it off an edge; double-click the grip to
 * turn it), or inside the tool panel (`embedded`, rendered by the toolbar).
 *
 * Size runs on a quadratic curve (`utils/size-curve.ts`) so small sizes get
 * most of the travel.
 *
 * Each track is named twice (artist round 28: the two tracks read alike): a
 * hover tip on the track, and a small icon on the track's outer end — a
 * small and a big dot for Size, two overlapping circles for Opacity — so a touch user,
 * who never sees a tip, can still tell them apart. The icons flank the pair so
 * each one touches only its own track.
 *
 * The icons are also buttons (artist round 29): tap one, or press Enter on a
 * focused track, to type an exact value (`value-entry.tsx`). Not a double-tap
 * on the track: its first tap would already have moved the value.
 */

/** One slider: drag anywhere on the track (pointer capture, so a pen that
 *  leaves the track keeps control), or the arrow keys with focus. */
const Slider: Component<{
  label: string;
  part: 'size' | 'opacity';
  orientation: StripOrientation;
  /** 0 = bottom / left, 1 = top / right. */
  value: () => number;
  onChange: (t: number) => void;
  readout: () => string;
  /** Enter on the focused track: type an exact value. */
  onEnter: () => void;
}> = (props) => {
  const [dragging, setDragging] = createSignal(false);
  let track!: HTMLDivElement;
  const vertical = () => props.orientation === 'vertical';

  const setFrom = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    props.onChange(vertical() ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width);
  };

  // The readout is portalled to <body> and placed beside the track toward the
  // middle of the screen, so a clipping parent (the tool rail scrolls) can't
  // hide it. Re-read on every value change while dragging.
  const bubbleStyle = () => {
    props.value();
    const r = track.getBoundingClientRect();
    if (vertical()) {
      const right = r.left + r.width / 2 < window.innerWidth / 2;
      return {
        top: `${r.top + r.height * (1 - props.value())}px`,
        left: right ? `${r.right + 14}px` : undefined,
        right: right ? undefined : `${window.innerWidth - r.left + 14}px`,
        transform: 'translateY(-50%)',
      };
    }
    const below = r.top + r.height / 2 < window.innerHeight / 2;
    return {
      left: `${r.left + r.width * props.value()}px`,
      top: below ? `${r.bottom + 12}px` : undefined,
      bottom: below ? undefined : `${window.innerHeight - r.top + 12}px`,
      transform: 'translateX(-50%)',
    };
  };

  return (
    <div
      ref={track}
      class={`side-sliders__track side-sliders__track--${props.part}`}
      classList={{ 'is-dragging': dragging() }}
      role="slider"
      tabindex="0"
      aria-label={props.label}
      // Not while dragging: the tip would sit over the value bubble.
      data-tip={dragging() ? undefined : props.label}
      aria-orientation={props.orientation}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(props.value() * 100)}
      aria-valuetext={props.readout()}
      onPointerDown={(e) => {
        e.preventDefault();
        track.setPointerCapture(e.pointerId);
        setDragging(true);
        setFrom(e);
      }}
      onPointerMove={(e) => {
        if (dragging()) setFrom(e);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.02;
        const up = vertical() ? 'ArrowUp' : 'ArrowRight';
        const down = vertical() ? 'ArrowDown' : 'ArrowLeft';
        if (e.key === 'Enter') props.onEnter();
        else if (e.key === up) props.onChange(props.value() + step);
        else if (e.key === down) props.onChange(props.value() - step);
        else return;
        e.preventDefault();
      }}
    >
      <div
        class="side-sliders__fill"
        style={vertical() ? { height: `${props.value() * 100}%` } : { width: `${props.value() * 100}%` }}
      />
      <div
        class="side-sliders__thumb"
        style={vertical() ? { bottom: `${props.value() * 100}%` } : { left: `${props.value() * 100}%` }}
      />
      <Show when={dragging()}>
        <Portal>
          <div class="side-sliders__bubble" style={bubbleStyle()}>
            {props.readout()}
          </div>
        </Portal>
      </Show>
    </div>
  );
};

/** Opacity is typed in whole percent; the store's floor is 1%. */
const OPACITY_RANGE: EntryRange = { min: 1, max: 100, decimals: 0 };

type Drag =
  | { kind: 'edge'; startX: number; startY: number; startOffset: number; stripX: number; stripY: number }
  | { kind: 'float'; startX: number; startY: number; startPos: { x: number; y: number } };

const SideSliders: Component<{
  /** Rendered inside the tool panel ("With the tools"); `vertical` = a narrow column. */
  embedded?: { vertical: boolean };
}> = (props) => {
  let root!: HTMLDivElement;
  let sizeIcon!: HTMLButtonElement;
  let opacityIcon!: HTMLButtonElement;
  let drag: Drag | null = null;

  // Typed entry. Pressing the open field's own icon commits and closes it on
  // pointerdown (value-entry.tsx), so the click that follows must not reopen it.
  const [editing, setEditing] = createSignal<'size' | 'opacity' | null>(null);
  let closed = { part: null as 'size' | 'opacity' | null, at: 0 };
  const closeEntry = () => {
    closed = { part: editing(), at: performance.now() };
    setEditing(null);
  };
  const toggleEntry = (part: 'size' | 'opacity') => {
    if (editing() === part) closeEntry();
    else if (!(closed.part === part && performance.now() - closed.at < 400)) setEditing(part);
  };
  onCleanup(() => setEditing(null));

  const max = () => settingsState.maxBrushSize;
  const sizeRange = (): EntryRange => ({ min: 1, max: max(), decimals: 1 });
  const mode = () => (props.embedded ? 'tools' : settingsState.sideSlidersMode);
  const orientation = () => orientationOf(mode(), settingsState.sideSlidersFloat, props.embedded?.vertical ?? true);
  /** Inside a narrow tool column the two tracks stand side by side. */
  const pair = () => !!props.embedded && orientation() === 'vertical';

  // Stage and strip sizes, re-measured whenever either resizes: saved
  // positions are applied clamped, so a smaller window can never park the
  // strip (and its grip) off the stage.
  const [stage, setStage] = createSignal({ w: Infinity, h: Infinity });
  const [strip, setStrip] = createSignal({ w: 0, h: 0 });
  onMount(() => {
    if (props.embedded) return;
    const stageEl = root.parentElement;
    if (!stageEl || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setStage({ w: stageEl.clientWidth, h: stageEl.clientHeight });
      setStrip({ w: root.offsetWidth, h: root.offsetHeight });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(stageEl);
    ro.observe(root);
    measure();
    onCleanup(() => ro.disconnect());
  });

  /** Room to slide along the current edge either way. */
  const room = () => {
    const m = mode();
    return m === 'top' || m === 'bottom' ? edgeRoom(stage().w, strip().w) : edgeRoom(stage().h, strip().h);
  };
  /** Keep the strip inside the stage however far it is dragged. */
  const clampOffset = (px: number) => Math.max(-room(), Math.min(room(), px));
  const floatPos = () => clampFloat(settingsState.sideSlidersFloat, strip(), stage(), guidesState.rulers);

  const onGripDown = (e: PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (mode() === 'float') {
      drag = { kind: 'float', startX: e.clientX, startY: e.clientY, startPos: floatPos() };
      return;
    }
    const s = root.getBoundingClientRect();
    const st = root.parentElement!.getBoundingClientRect();
    drag = {
      kind: 'edge',
      startX: e.clientX,
      startY: e.clientY,
      startOffset: clampOffset(settingsState.sideSlidersOffset),
      stripX: s.left - st.left,
      stripY: s.top - st.top,
    };
  };

  const onGripMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.kind === 'float') {
      setSideSlidersFloat(
        clampFloat({ x: drag.startPos.x + dx, y: drag.startPos.y + dy }, strip(), stage(), guidesState.rulers),
        false,
      );
      return;
    }
    const m = mode();
    if (shouldTearOff(m, dx, dy)) {
      // Pulled off the edge: float from where the strip is now, grip still under the pointer.
      const pos = { x: drag.stripX + dx, y: drag.stripY + dy };
      floatSideSliders({ ...pos, horizontal: orientation() === 'horizontal' });
      drag = { kind: 'float', startX: e.clientX, startY: e.clientY, startPos: pos };
      return;
    }
    const along = m === 'top' || m === 'bottom' ? dx : dy;
    setSideSlidersOffset(clampOffset(drag.startOffset + along), false);
  };

  const onGripUp = () => {
    if (!drag) return;
    const kind = drag.kind;
    drag = null;
    if (kind === 'float') setSideSlidersFloat(floatPos());
    else setSideSlidersOffset(settingsState.sideSlidersOffset);
  };
  onCleanup(() => (drag = null));

  const gripTip = () => {
    const m = mode();
    if (m === 'float') return `Drag to move · double-click to turn ${orientation() === 'vertical' ? 'horizontal' : 'vertical'}`;
    const along = m === 'top' || m === 'bottom' ? 'left or right' : 'up or down';
    return `Drag to move ${along} · pull away from the edge to float it`;
  };

  const style = () => {
    if (props.embedded) return {};
    if (mode() === 'float') {
      const p = floatPos();
      return { left: `${p.x}px`, top: `${p.y}px` };
    }
    return { '--side-offset': `${clampOffset(settingsState.sideSlidersOffset)}px` };
  };

  return (
    <div
      ref={root}
      class="side-sliders"
      classList={{
        [`side-sliders--${mode()}`]: true,
        'side-sliders--horizontal': orientation() === 'horizontal',
        'side-sliders--pair': pair(),
        'side-sliders--embedded': !!props.embedded,
        'side-sliders--rulers': guidesState.rulers,
      }}
      style={style()}
      role="group"
      aria-label="Brush size and opacity"
    >
      <Show when={!props.embedded}>
        <div
          class="side-sliders__grip"
          data-tip={gripTip()}
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
          onPointerCancel={onGripUp}
          onDblClick={() => {
            if (mode() === 'float') setSideSlidersFloat({ horizontal: orientation() === 'vertical' });
            else if (isEdgeMode(mode())) setSideSlidersOffset(0);
          }}
        >
          <Show when={orientation() === 'vertical'} fallback={<GripVertical size={14} />}>
            <GripHorizontal size={14} />
          </Show>
        </div>
      </Show>
      <button
        ref={sizeIcon}
        class="side-sliders__icon side-sliders__icon--size"
        classList={{ 'is-active': editing() === 'size' }}
        data-tip="Brush size · tap to type a value"
        aria-label="Type a brush size"
        aria-expanded={editing() === 'size'}
        onClick={() => toggleEntry('size')}
      >
        {/* Small dot, big dot. Lucide's `diameter` read as a "no entry" sign at 14px. */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5.5" cy="17" r="3" />
          <circle cx="15" cy="10" r="7" />
        </svg>
      </button>
      <Slider
        label="Brush size"
        part="size"
        orientation={orientation()}
        value={() => sliderFromSize(brushState.size, max())}
        onChange={(t) => setSize(sizeFromSlider(t, max()))}
        readout={() => `${Math.round(brushState.size)} px`}
        onEnter={() => setEditing('size')}
      />
      <button
        class="side-sliders__square"
        classList={{ 'is-active': toolState.tool === 'eyedropper' }}
        data-tip={
          oneShotEyedropperPending()
            ? 'Tap the canvas to pick a colour (tap here to cancel)'
            : 'Eyedropper — pick one colour, then back to your tool'
        }
        aria-label="Eyedropper"
        aria-pressed={toolState.tool === 'eyedropper'}
        onClick={() => startOneShotEyedropper()}
      >
        <Pipette size={14} />
      </button>
      <Slider
        label="Opacity"
        part="opacity"
        orientation={orientation()}
        value={() => brushState.opacity}
        onChange={(t) => setOpacity(t)}
        readout={() => `${Math.round(brushState.opacity * 100)}%`}
        onEnter={() => setEditing('opacity')}
      />
      <button
        ref={opacityIcon}
        class="side-sliders__icon side-sliders__icon--opacity"
        classList={{ 'is-active': editing() === 'opacity' }}
        data-tip="Opacity · tap to type a value"
        aria-label="Type an opacity"
        aria-expanded={editing() === 'opacity'}
        onClick={() => toggleEntry('opacity')}
      >
        <Blend size={14} aria-hidden="true" />
      </button>
      <Show when={editing() === 'size'}>
        <ValueEntry
          anchor={sizeIcon}
          orientation={orientation()}
          label="Brush size in pixels"
          unit="px"
          range={sizeRange()}
          value={brushState.size}
          commit={setSize}
          close={closeEntry}
        />
      </Show>
      <Show when={editing() === 'opacity'}>
        <ValueEntry
          anchor={opacityIcon}
          orientation={orientation()}
          label="Opacity in percent"
          unit="%"
          range={OPACITY_RANGE}
          value={brushState.opacity * 100}
          commit={(v) => setOpacity(v / 100)}
          close={closeEntry}
        />
      </Show>
      <button
        class="side-sliders__btn side-sliders__btn--undo"
        data-tip="Undo (Ctrl+Z · two-finger tap)"
        aria-label="Undo"
        disabled={!historyState.canUndo}
        onClick={() => undo()}
      >
        <Undo2 size={16} />
      </button>
      <button
        class="side-sliders__btn side-sliders__btn--redo"
        data-tip="Redo (Ctrl+Shift+Z · three-finger tap)"
        aria-label="Redo"
        disabled={!historyState.canRedo}
        onClick={() => redo()}
      >
        <Redo2 size={16} />
      </button>
    </div>
  );
};

export default SideSliders;
