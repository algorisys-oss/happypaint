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
  /** Saved selections (v0.194.0): store / recall / forget a named selection. */
  save(name: string): 'ok' | 'none' | 'too-detailed';
  load(id: string, mode: 'replace' | 'add' | 'subtract' | 'intersect'): void;
  deleteSaved(id: string): void;
}

/** Default Expand/Contract/Smooth amount, doc px. */
export const SELECTION_REFINE_STEP = 2;
/** Largest feather radius, doc px — Photoshop's ceiling too (round 35). */
export const SELECTION_FEATHER_MAX = 1000;
/** The engine caps a single grow/shrink pass here (see PaintEngine.growSelection). */
export const SELECTION_REFINE_MAX = 200;

const [state, setState] = createStore({
  active: false,
  /** Saved selections of the open document (v0.194.0), names only. */
  saved: [] as { id: string; name: string }[],
  feather: 0,
  /**
   * How far Expand / Contract / Smooth move the edge, in document pixels.
   *
   * It used to be the fixed `SELECTION_REFINE_STEP`, which meant trimming 20px
   * off a lasso was ten clicks — the artist asked for "expand or contract the
   * selected area by a specific amount" (round 8). Photoshop and Krita both put
   * a number on it; so do we.
   */
  refineAmount: SELECTION_REFINE_STEP,
});

export const selectionState = state;

let handler: SelectionHandler | null = null;

export function registerSelectionHandler(h: SelectionHandler | null): void {
  handler = h;
  if (!h) setState({ active: false });
}

export function setSelectionActive(active: boolean): void {
  setState('active', active);
}

/** The document's saved selections (names), pushed by the engine. */
export function setSavedSelectionList(list: { id: string; name: string }[]): void {
  setState('saved', list);
}
export const saveSelection = (name: string): 'ok' | 'none' | 'too-detailed' => handler?.save(name) ?? 'none';
export const loadSavedSelection = (id: string, mode: 'replace' | 'add' | 'subtract' | 'intersect'): void => handler?.load(id, mode);
export const deleteSavedSelection = (id: string): void => handler?.deleteSaved(id);

export function selectAll(): void {
  handler?.selectAll();
}

export function invertSelection(): void {
  handler?.invert();
}

export function setSelectionFeather(radiusPx: number): void {
  const n = Math.round(radiusPx);
  if (!Number.isFinite(n)) return;
  const px = Math.min(SELECTION_FEATHER_MAX, Math.max(0, n));
  setState('feather', px);
  handler?.feather(px);
}

export function setSelectionRefineAmount(px: number): void {
  const n = Math.round(px);
  if (!Number.isFinite(n)) return;
  setState('refineAmount', Math.min(SELECTION_REFINE_MAX, Math.max(1, n)));
}

export function growSelection(deltaPx: number): void {
  handler?.grow(deltaPx);
}

/** Expand the selection by the current amount. */
export function expandSelection(): void {
  handler?.grow(state.refineAmount);
}

/** Contract the selection by the current amount. */
export function contractSelection(): void {
  handler?.grow(-state.refineAmount);
}

export function smoothSelection(px: number): void {
  handler?.smooth(px);
}

/** Round jagged edges by the current amount. */
export function smoothSelectionByAmount(): void {
  handler?.smooth(state.refineAmount);
}

export function clearSelection(): void {
  handler?.clear();
}
