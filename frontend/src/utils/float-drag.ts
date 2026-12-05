import type { FloatPos } from '../state/dock-store';

/**
 * float-drag — the shared title-bar drag behavior for dockable panels
 * (generalizes the color popover's proven pattern): pointer-down on the
 * title pins the panel at its current screen rect (undocking it if it was
 * docked), then the panel follows the pointer, clamped to the viewport.
 * Buttons inside the title are ignored so they stay clickable.
 *
 * Listeners go on `window`, NOT via pointer capture on the title element:
 * tearing a docked panel off re-mounts it under a different parent, which
 * destroys the original element mid-drag — window listeners (keyed by
 * pointerId) survive the re-mount, and the re-mounted panel follows along
 * because it renders from the store position being updated.
 *
 * `onDrop` fires on release with the raw event — callers use it for
 * dock-zone snaps. `begin` is `down` without the button guard, for a caller
 * that has already decided the gesture is a drag (the dock's tab strip).
 */
export function createFloatDrag(
  getEl: () => HTMLElement | null | undefined,
  setPos: (pos: FloatPos) => void,
  opts: {
    onMove?: (e: PointerEvent) => void;
    onDrop?: (e: PointerEvent) => void;
    /** Pinned in place (v0.241.12): the drag does nothing. A panel root
     *  carrying `panel--pinned` counts too, so panels need not pass this. */
    pinned?: () => boolean;
  } = {},
) {
  let off = { x: 0, y: 0 };
  let size = { w: 0, h: 0 };
  let activeId: number | null = null;

  const move = (e: PointerEvent): void => {
    if (e.pointerId !== activeId) return;
    setPos({
      x: Math.max(4, Math.min(window.innerWidth - size.w - 4, e.clientX - off.x)),
      y: Math.max(4, Math.min(window.innerHeight - size.h - 4, e.clientY - off.y)),
    });
    opts.onMove?.(e);
  };

  const up = (e: PointerEvent): void => {
    if (e.pointerId !== activeId) return;
    activeId = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    opts.onDrop?.(e);
  };

  /**
   * Start dragging from `e` without the interactive-element guard below.
   * The dock's tab strip uses this: it has already decided the gesture is a
   * drag (the pointer passed a threshold), and by then the event's target is
   * whatever happens to sit under the cursor — which may well be a button,
   * and would abort a drag the user has visibly begun.
   */
  const begin = (e: PointerEvent): void => {
    if (activeId !== null) return;
    const el = getEl();
    if (!el) return;
    if (opts.pinned?.() || el.classList.contains('panel--pinned')) {
      pinnedHint();
      return;
    }
    e.preventDefault();
    const r = el.getBoundingClientRect();
    off = { x: e.clientX - r.left, y: e.clientY - r.top };
    size = { w: r.width, h: r.height };
    activeId = e.pointerId;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    setPos({ x: r.left, y: r.top }); // pin the current spot, then float & follow
  };

  const down = (e: PointerEvent): void => {
    // Buttons inside the title stay clickable.
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    begin(e);
  };

  return { down, begin, isDragging: () => activeId !== null };
}

/** Say why a pinned panel did not move (once a second at most). */
let pinnedHintAt = 0;
function pinnedHint(): void {
  const now = Date.now();
  if (now - pinnedHintAt < 1000) return;
  pinnedHintAt = now;
  void import('../state/ui-store').then((m) => m.flashNotice('Panel is pinned — unpin it (the pin in its title) to move it', 2200));
}
