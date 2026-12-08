import { type Component, createSignal, Show } from 'solid-js';
import { viewportState, panBy } from '../../state/viewport-store';
import { pointerReadout } from '../../state/pointer-readout';
import { guidesState } from '../../state/guides-store';
import { isCompact, uiState } from '../../state/ui-store';
import { replayState } from '../../state/replay-store';
import { RULER_PX } from './guides-overlay';
import { axisBar, docScreenExtent, pageStep, thumbDragToPan, type AxisBar } from '../../utils/scrollbars';
import './canvas-scrollbars.css';

/**
 * Canvas scrollbars (artist feedback round 23 item 3, v0.192.0): Photoshop /
 * Krita style bars along the bottom and right of the canvas. The thumb shows
 * where the view sits over the document; drag it to pan, click the track to
 * jump most of a view. Screen-space geometry (`utils/scrollbars.ts`), so they
 * work at any rotation; a bar shows whenever there is anything to scroll,
 * margin included, and stays while its thumb is held (round 47).
 *
 * DOM elements over the canvas, not drawn on it, so they never take a press
 * meant for painting. Desktop only (touch pans with two fingers), off in Zen
 * mode and during a replay, and switchable in View → Scrollbars.
 */

/** Bar thickness, px (it turns more opaque on hover, CSS). */
const BAR = 10;

const CanvasScrollbars: Component<{ docWidth: number; docHeight: number }> = (props) => {
  const view = () => ({ width: pointerReadout.viewWidth, height: pointerReadout.viewHeight });
  const reserve = () => (guidesState.rulers ? RULER_PX : 0);
  const ext = () =>
    docScreenExtent(
      { scale: viewportState.scale, rotation: viewportState.rotation, offsetX: viewportState.offsetX, offsetY: viewportState.offsetY },
      view(),
      { width: props.docWidth, height: props.docHeight },
    );
  const hTrack = () => Math.max(0, view().width - reserve() - BAR);
  const vTrack = () => Math.max(0, view().height - reserve() - BAR);
  // The view the bars measure starts after the rulers (they cover the canvas).
  const h = () => axisBar(view().width - reserve() - BAR, ext().x0 - reserve(), ext().x1 - reserve(), hTrack());
  const v = () => axisBar(view().height - reserve() - BAR, ext().y0 - reserve(), ext().y1 - reserve(), vTrack());
  // The axis whose thumb is held: its bar stays mounted for the whole drag,
  // even if the drag brings the document to where nothing is left to scroll.
  const [dragging, setDragging] = createSignal<'x' | 'y' | null>(null);
  const shown = () =>
    uiState.scrollbars && !isCompact() && !uiState.chromeHidden && !replayState.active && view().width > 0;

  /** Drag a thumb. The mapping is taken at press time, so the range shifting as
   *  the view moves can't feed back into the drag. */
  const dragThumb = (axis: 'x' | 'y', e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const bar0: AxisBar = axis === 'x' ? h() : v();
    const start = axis === 'x' ? e.clientX : e.clientY;
    const lo = -bar0.thumbStart;
    const hi = bar0.track - bar0.thumbSize - bar0.thumbStart;
    let applied = 0;
    const pid = e.pointerId;
    setDragging(axis);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      const d = Math.max(lo, Math.min(hi, (axis === 'x' ? ev.clientX : ev.clientY) - start));
      const pan = thumbDragToPan(bar0, d);
      if (axis === 'x') panBy(pan - applied, 0);
      else panBy(0, pan - applied);
      applied = pan;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      setDragging(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  /** Click the track (not the thumb): page toward the click. */
  const pageTrack = (axis: 'x' | 'y', e: PointerEvent) => {
    if ((e.target as HTMLElement).classList.contains('canvas-scroll__thumb')) return;
    e.preventDefault();
    e.stopPropagation();
    const bar = axis === 'x' ? h() : v();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const at = axis === 'x' ? e.clientX - r.left : e.clientY - r.top;
    const dir = at < bar.thumbStart ? -1 : 1;
    if (axis === 'x') panBy(pageStep(bar.view, dir), 0);
    else panBy(0, pageStep(bar.view, dir));
  };

  return (
    <Show when={shown()}>
      <Show when={h().visible || dragging() === 'x'}>
        <div
          class="canvas-scroll canvas-scroll--h"
          style={{ left: `${reserve()}px`, width: `${hTrack()}px`, height: `${BAR}px` }}
          role="scrollbar"
          aria-orientation="horizontal"
          aria-label="Scroll the canvas horizontally"
          onPointerDown={(e) => pageTrack('x', e)}
        >
          <div
            class="canvas-scroll__thumb"
            style={{ left: `${h().thumbStart}px`, width: `${h().thumbSize}px` }}
            onPointerDown={(e) => dragThumb('x', e)}
          />
        </div>
      </Show>
      <Show when={v().visible || dragging() === 'y'}>
        <div
          class="canvas-scroll canvas-scroll--v"
          style={{ top: `${reserve()}px`, height: `${vTrack()}px`, width: `${BAR}px` }}
          role="scrollbar"
          aria-orientation="vertical"
          aria-label="Scroll the canvas vertically"
          onPointerDown={(e) => pageTrack('y', e)}
        >
          <div
            class="canvas-scroll__thumb"
            style={{ top: `${v().thumbStart}px`, height: `${v().thumbSize}px` }}
            onPointerDown={(e) => dragThumb('y', e)}
          />
        </div>
      </Show>
    </Show>
  );
};

export default CanvasScrollbars;
