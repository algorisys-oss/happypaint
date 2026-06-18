import { createStore } from 'solid-js/store';

/**
 * color-drop — glue for the Procreate-style ColorDrop gesture. A colour swatch
 * (status bar / toolbar) starts a drag; window listeners track the pointer onto
 * the canvas and forward to a handler the canvas registers (it owns the
 * doc-coordinate mapping + engine). `colorDropState` drives the HUD + drag chip.
 *
 * Same registration shape as history-store / document-store: the canvas is the
 * source of truth; this module is the transport.
 */

export interface ColorDropHandler {
  /** Drag began on a swatch with the given colour (hex). */
  start(clientX: number, clientY: number, hex: string): void;
  move(clientX: number, clientY: number): void;
  /** Pointer released → commit the previewed fill (or no-op if off-canvas). */
  commit(): void;
  /** Esc / pointercancel → abort. */
  cancel(): void;
}

const [state, setState] = createStore<{
  /** A drag is in progress (chip is shown). */
  active: boolean;
  /** Seed locked + sliding to tune the threshold (HUD shows the %). */
  adjusting: boolean;
  threshold: number;
  chipX: number;
  chipY: number;
  hex: string;
}>({ active: false, adjusting: false, threshold: 0, chipX: 0, chipY: 0, hex: '#000000' });

export const colorDropState = state;

let handler: ColorDropHandler | null = null;
export function registerColorDropHandler(h: ColorDropHandler): void {
  handler = h;
}

/** Handler → HUD: reflect the threshold-adjust phase + value. */
export function setColorDropHud(adjusting: boolean, threshold: number): void {
  setState({ adjusting, threshold });
}

let dragging = false;

/** Begin a ColorDrop drag from the swatch the pointer pressed, colour `hex`.
 *
 * Tracks via **pointer capture on the swatch element** rather than window
 * listeners: on touch (iOS/iPadOS especially) the window-listener pattern is
 * unreliable once the finger leaves the tiny swatch, whereas an explicit
 * `setPointerCapture` routes every pointermove/up for that pointer to the
 * swatch no matter what it's over — so the drag tracks reliably onto the
 * canvas. Mouse/pen keep working identically. */
export function beginColorDropDrag(e: PointerEvent, hex: string): void {
  if (!handler || dragging) return;
  const el = e.currentTarget as Element | null;
  if (!el) return;
  const pointerId = e.pointerId;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    /* capture is best-effort; listeners on the element still fire without it */
  }
  dragging = true;
  setState({ active: true, adjusting: false, hex, chipX: e.clientX, chipY: e.clientY });

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    setState({ chipX: ev.clientX, chipY: ev.clientY });
    handler?.move(ev.clientX, ev.clientY);
  };
  const finish = (commit: boolean) => {
    if (!dragging) return;
    dragging = false;
    el.removeEventListener('pointermove', move as EventListener);
    el.removeEventListener('pointerup', up as EventListener);
    el.removeEventListener('pointercancel', onCancel as EventListener);
    el.removeEventListener('lostpointercapture', onCancel as EventListener);
    window.removeEventListener('keydown', onKey);
    try {
      el.releasePointerCapture(pointerId);
    } catch {
      /* already released (e.g. on pointerup) */
    }
    setState({ active: false, adjusting: false });
    if (commit) handler?.commit();
    else handler?.cancel();
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) finish(true);
  };
  const onCancel = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) finish(false);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') finish(false);
  };

  el.addEventListener('pointermove', move as EventListener);
  el.addEventListener('pointerup', up as EventListener);
  el.addEventListener('pointercancel', onCancel as EventListener);
  // Safety net: if capture is lost unexpectedly (element detached, etc.), abort.
  el.addEventListener('lostpointercapture', onCancel as EventListener);
  window.addEventListener('keydown', onKey);
  handler.start(e.clientX, e.clientY, hex);
}
