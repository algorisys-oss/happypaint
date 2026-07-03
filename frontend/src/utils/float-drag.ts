import type { FloatPos } from '../state/dock-store';

/**
 * float-drag — the shared title-bar drag behavior for dockable panels
 * (generalizes the color popover's proven pattern): pointer-down on the
 * title pins the panel at its current screen rect (undocking it if it was
 * docked), then the panel follows the pointer, clamped to the viewport.
 * Buttons inside the title are ignored so they stay clickable. `onDrop`
 * fires on release with the raw event — callers use it for dock-zone snaps.
 */
export function createFloatDrag(
  getEl: () => HTMLElement | null | undefined,
  setPos: (pos: FloatPos) => void,
  opts: { onMove?: (e: PointerEvent) => void; onDrop?: (e: PointerEvent) => void } = {},
) {
  let off = { x: 0, y: 0 };
  let dragging = false;

  const down = (e: PointerEvent): void => {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    const el = getEl();
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    off = { x: e.clientX - r.left, y: e.clientY - r.top };
    setPos({ x: r.left, y: r.top }); // pin the current spot, then float & follow
    dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const move = (e: PointerEvent): void => {
    if (!dragging) return;
    const el = getEl();
    const w = el?.offsetWidth ?? 0;
    const h = el?.offsetHeight ?? 0;
    setPos({
      x: Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX - off.x)),
      y: Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY - off.y)),
    });
    opts.onMove?.(e);
  };

  const up = (e: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    opts.onDrop?.(e);
  };

  return { down, move, up, isDragging: () => dragging };
}
