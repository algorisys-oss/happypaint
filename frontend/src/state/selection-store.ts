import { createStore } from 'solid-js/store';

/**
 * Selection store — selection availability for the UI plus dispatch to the
 * engine (same registered-handler pattern as history-store). The engine owns
 * the actual mask; the active canvas registers a handler on mount and reports
 * whether a committed selection exists via setSelectionActive.
 */

export interface SelectionHandler {
  selectAll(): void;
  invert(): void;
  feather(radiusPx: number): void;
  /** Grow (>0) or shrink (<0) the selection by N doc px. */
  grow(deltaPx: number): void;
  /** Round jagged edges by N doc px. */
  smooth(px: number): void;
  clear(): void;
}

const [state, setState] = createStore({ active: false, feather: 0 });

export const selectionState = state;

let handler: SelectionHandler | null = null;

export function registerSelectionHandler(h: SelectionHandler | null): void {
  handler = h;
  if (!h) setState({ active: false });
}

export function setSelectionActive(active: boolean): void {
  setState('active', active);
}

export function selectAll(): void {
  handler?.selectAll();
}

export function invertSelection(): void {
  handler?.invert();
}

export function setSelectionFeather(radiusPx: number): void {
  const px = Math.min(100, Math.max(0, Math.round(radiusPx)));
  setState('feather', px);
  handler?.feather(px);
}

/** Step size (doc px) for one Expand/Contract/Smooth click. */
export const SELECTION_REFINE_STEP = 2;

export function growSelection(deltaPx: number): void {
  handler?.grow(deltaPx);
}

export function smoothSelection(px: number): void {
  handler?.smooth(px);
}

export function clearSelection(): void {
  handler?.clear();
}
