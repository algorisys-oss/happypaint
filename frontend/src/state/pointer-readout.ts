import { createStore } from 'solid-js/store';

/**
 * Canvas readout — small UI-only metrics for the status bar: the cursor's
 * position in document pixels, plus the canvas view size (CSS px) so the status
 * bar's zoom buttons can keep the view centre fixed. Never touched by the paint
 * pipeline — values are coarse (integer-rounded) and updates are de-duped, so
 * publishing them on hover/resize doesn't ride the per-stamp hot path.
 */

interface CanvasReadout {
  x: number;
  y: number;
  /** Live ruler measurement (length already formatted in the chosen units, and
   *  the angle in degrees), or null when nothing has been measured. Sits here
   *  because the status bar is already the place canvas numbers are read. */
  measure: { length: string; angleDeg: number } | null;
  /** Pointer is currently over the canvas. */
  over: boolean;
  /** Canvas element size in CSS px. */
  viewWidth: number;
  viewHeight: number;
}

const [state, setState] = createStore<CanvasReadout>({
  x: 0,
  y: 0,
  measure: null,
  over: false,
  viewWidth: 0,
  viewHeight: 0,
});

export const pointerReadout = state;

export function setPointerReadout(x: number, y: number): void {
  const rx = Math.round(x);
  const ry = Math.round(y);
  // Skip no-op writes so reactive consumers only re-run on a real change.
  if (state.over && state.x === rx && state.y === ry) return;
  setState({ x: rx, y: ry, over: true });
}

export function clearPointerReadout(): void {
  if (state.over) setState('over', false);
}

export function setViewSize(width: number, height: number): void {
  if (state.viewWidth === width && state.viewHeight === height) return;
  setState({ viewWidth: width, viewHeight: height });
}

/** Publish (or clear) the ruler measurement shown in the status bar. */
export function setMeasureReadout(m: { length: string; angleDeg: number } | null): void {
  setState('measure', m);
}
