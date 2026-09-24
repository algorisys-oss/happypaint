import { createStore } from 'solid-js/store';
import { resizeCanvas } from './document-store';
import { backgroundHex, currentHex } from './color-store';
import { resolveExtendColor, type CanvasExtendColor, type CanvasRect } from '../utils/canvas-resize';

/**
 * canvas-resize-store — the live "drag the canvas edges" session (v0.173.0).
 * Nothing is committed while it runs: the store holds a pending rect in the
 * ORIGINAL document's coordinates (a negative x/y = the canvas grew past the
 * old top-left) and the canvas draws it; Apply hands it to the engine as one
 * undoable `resizeCanvas`.
 *
 * It's a session, not a tool: any tool can be active underneath, and painting
 * is suspended while it runs (the same shape as a pending transform).
 */

const [state, setState] = createStore<{
  /** True while the edge-drag session is running. */
  active: boolean;
  /** The pending canvas rect, in the original document's space. */
  rect: CanvasRect;
  /** The document size the session started from — what `rect` is relative to. */
  base: { width: number; height: number };
  /** What fills the area a grown canvas exposes (Photoshop's "Canvas extension
   *  color"). Shared by the edge-drag session and the numeric Resize button, so
   *  the choice means the same thing whichever way you resize. */
  extendColor: CanvasExtendColor;
}>({
  active: false,
  rect: { x: 0, y: 0, width: 0, height: 0 },
  base: { width: 0, height: 0 },
  extendColor: 'transparent',
});

export const canvasResizeState = state;

/** Start an edge-drag session on a `width`×`height` document. `rect` presets
 *  the pending crop (Trim to artwork previews its bounds this way, round 20);
 *  omitted = the whole canvas. */
export function beginCanvasResize(width: number, height: number, rect?: CanvasRect): void {
  setState({
    active: true,
    rect: rect ?? { x: 0, y: 0, width, height },
    base: { width, height },
  });
}

/** Choose what fills a grown canvas's new area. */
export function setCanvasExtendColor(choice: CanvasExtendColor): void {
  setState('extendColor', choice);
}

/** The current choice resolved against the live foreground/background colours. */
export function canvasExtendFill(): [number, number, number, number] | null {
  return resolveExtendColor(state.extendColor, currentHex(), backgroundHex());
}

/** Replace the pending rect (from a handle drag). */
export function setCanvasResizeRect(rect: CanvasRect): void {
  if (!state.active) return;
  setState('rect', rect);
}

/** Drop the session without touching the document. */
export function cancelCanvasResize(): void {
  setState('active', false);
}

/**
 * Commit the pending rect. The old content's top-left lands at (-x, -y) in the
 * new canvas, which is exactly how a negative rect origin means "grew". A rect
 * identical to the base is a no-op, so Enter on an untouched session doesn't
 * push an empty undo step.
 */
export function applyCanvasResize(): void {
  if (!state.active) return;
  const { x, y, width, height } = state.rect;
  const { width: bw, height: bh } = state.base;
  setState('active', false);
  if (x === 0 && y === 0 && width === bw && height === bh) return;
  resizeCanvas(width, height, -x, -y, canvasExtendFill());
}
