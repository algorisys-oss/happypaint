import type { Component } from 'solid-js';
import { For } from 'solid-js';
import { resizeRect, type Rect, type ResizeEdge, type Size } from '../../utils/float-resize';

/**
 * Edge and corner grips for a floating panel (artist feedback round 15). Drop
 * one inside any fixed-position panel; it measures the panel when a drag
 * starts and reports the new screen rect, which the panel writes to wherever
 * it keeps its position and size.
 *
 * The grips are absolutely positioned inside the panel's border, so the panel
 * must not be its own scroll container — content that scrolls would carry the
 * grips away with it. Panels whose body scrolls wrap it in an inner scroller.
 *
 * Pointer capture on the grip (rather than window listeners, which float-drag
 * needs) is safe here: resizing never re-mounts the panel.
 */

const BOTH: ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const X_ONLY: ResizeEdge[] = ['e', 'w'];

export const FloatResizeHandles: Component<{
  getEl: () => HTMLElement | null | undefined;
  min: Size;
  axes?: 'both' | 'x';
  onResize: (rect: Rect) => void;
}> = (props) => {
  let start: Rect | null = null;
  let origin = { x: 0, y: 0 };

  const down = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.button !== 0) return;
    const el = props.getEl();
    if (!el) return;
    e.preventDefault();
    e.stopPropagation(); // never also start the panel's title drag
    const r = el.getBoundingClientRect();
    start = { x: r.left, y: r.top, w: r.width, h: r.height };
    origin = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (edge: ResizeEdge, e: PointerEvent) => {
    if (!start) return;
    const view = { w: window.innerWidth, h: window.innerHeight };
    props.onResize(resizeRect(start, edge, e.clientX - origin.x, e.clientY - origin.y, props.min, view));
  };
  const up = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    start = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <For each={props.axes === 'x' ? X_ONLY : BOTH}>
      {(edge) => (
        <div
          class={`float-resize float-resize--${edge}`}
          aria-hidden="true"
          onPointerDown={down}
          onPointerMove={(e) => move(edge, e)}
          onPointerUp={up}
          onPointerCancel={up}
        />
      )}
    </For>
  );
};
