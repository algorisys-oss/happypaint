import { type Component, createSignal, onCleanup, onMount, Show } from 'solid-js';
import Pipette from 'lucide-solid/icons/pipette';
import Undo2 from 'lucide-solid/icons/undo-2';
import Redo2 from 'lucide-solid/icons/redo-2';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import { brushState, setOpacity, setSize } from '../../state/brush-store';
import { settingsState, setSideSlidersOffset } from '../../state/settings-store';
import { historyState, redo, undo } from '../../state/history-store';
import { oneShotEyedropperPending, startOneShotEyedropper, toolState } from '../../state/tool-store';
import { guidesState } from '../../state/guides-store';
import { sizeFromSlider, sliderFromSize } from '../../utils/size-curve';
import './side-sliders.css';

/**
 * SideSliders — Procreate's sidebar: brush Size on top, the eyedropper square,
 * Opacity below it, then undo / redo. It floats over the stage edge (left by
 * default, right for left-handed use — Settings) and does not move with the
 * canvas when you pan, zoom or rotate. Shown for every tool, as in Procreate;
 * Size and Opacity live only here (decision 2026-10-10).
 *
 * Size runs on a quadratic curve (`utils/size-curve.ts`) so small sizes get
 * most of the travel. Drag the grip to slide the strip up or down.
 */

/** One vertical slider: drag anywhere on the track (pointer capture, so a pen
 *  that leaves the track keeps control), or ↑/↓ with focus. */
const VSlider: Component<{
  label: string;
  /** 0 = bottom, 1 = top. */
  value: () => number;
  onChange: (t: number) => void;
  readout: () => string;
}> = (props) => {
  const [dragging, setDragging] = createSignal(false);
  let track!: HTMLDivElement;

  const setFromY = (clientY: number) => {
    const r = track.getBoundingClientRect();
    props.onChange(1 - (clientY - r.top) / r.height);
  };

  return (
    <div
      ref={track}
      class="side-sliders__track"
      classList={{ 'is-dragging': dragging() }}
      role="slider"
      tabindex="0"
      aria-label={props.label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(props.value() * 100)}
      aria-valuetext={props.readout()}
      onPointerDown={(e) => {
        e.preventDefault();
        track.setPointerCapture(e.pointerId);
        setDragging(true);
        setFromY(e.clientY);
      }}
      onPointerMove={(e) => {
        if (dragging()) setFromY(e.clientY);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.02;
        if (e.key === 'ArrowUp') props.onChange(props.value() + step);
        else if (e.key === 'ArrowDown') props.onChange(props.value() - step);
        else return;
        e.preventDefault();
      }}
    >
      <div class="side-sliders__fill" style={{ height: `${props.value() * 100}%` }} />
      <div class="side-sliders__thumb" style={{ bottom: `${props.value() * 100}%` }} />
      <Show when={dragging()}>
        <div class="side-sliders__bubble">{props.readout()}</div>
      </Show>
    </div>
  );
};

const SideSliders: Component = () => {
  let root!: HTMLDivElement;
  let drag: { startY: number; startOffset: number } | null = null;

  const max = () => settingsState.maxBrushSize;

  // Room to move, re-measured whenever the stage or the strip resizes: the
  // saved offset is applied clamped, so a shorter window can never park the
  // strip (and its grip) under the header.
  const [room, setRoom] = createSignal(Infinity);
  onMount(() => {
    const stage = root.parentElement;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const measure = () => setRoom(Math.max(0, (stage.clientHeight - root.offsetHeight) / 2 - 8));
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    ro.observe(root);
    measure();
    onCleanup(() => ro.disconnect());
  });

  /** Keep the strip inside the stage however far it is dragged. */
  const clampOffset = (px: number) => Math.max(-room(), Math.min(room(), px));

  const onGripMove = (e: PointerEvent) => {
    if (!drag) return;
    setSideSlidersOffset(clampOffset(drag.startOffset + e.clientY - drag.startY), false);
  };
  const onGripUp = () => {
    if (!drag) return;
    drag = null;
    setSideSlidersOffset(settingsState.sideSlidersOffset);
  };
  onCleanup(() => (drag = null));

  return (
    <div
      ref={root}
      class="side-sliders"
      classList={{
        'side-sliders--right': settingsState.sideSlidersSide === 'right',
        'side-sliders--rulers': guidesState.rulers,
      }}
      style={{ '--side-offset': `${clampOffset(settingsState.sideSlidersOffset)}px` }}
      role="group"
      aria-label="Brush size and opacity"
    >
      <div
        class="side-sliders__grip"
        data-tip="Drag to move up or down"
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag = { startY: e.clientY, startOffset: clampOffset(settingsState.sideSlidersOffset) };
        }}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
        onDblClick={() => setSideSlidersOffset(0)}
      >
        <GripHorizontal size={14} />
      </div>
      <VSlider
        label="Brush size"
        value={() => sliderFromSize(brushState.size, max())}
        onChange={(t) => setSize(sizeFromSlider(t, max()))}
        readout={() => `${Math.round(brushState.size)} px`}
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
      <VSlider
        label="Brush opacity"
        value={() => brushState.opacity}
        onChange={(t) => setOpacity(t)}
        readout={() => `${Math.round(brushState.opacity * 100)}%`}
      />
      <button
        class="side-sliders__btn"
        data-tip="Undo (Ctrl+Z · two-finger tap)"
        aria-label="Undo"
        disabled={!historyState.canUndo}
        onClick={() => undo()}
      >
        <Undo2 size={16} />
      </button>
      <button
        class="side-sliders__btn"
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
