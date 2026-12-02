import { createStore, reconcile } from 'solid-js/store';
import type { HistoryStats } from '../engine/paint-engine';
import { adjustmentsState, redoAdjustmentEdit, undoAdjustmentEdit } from './adjustments-store';

/**
 * History store — undo/redo availability for the UI, plus dispatch to the
 * engine. The engine owns the actual snapshot history; the active canvas
 * registers a handler on mount and reports availability via
 * setHistoryAvailability.
 */

export interface HistoryHandler {
  undo(): void;
  redo(): void;
  /** Undo (negative) or redo (positive) several steps at once. */
  step?(steps: number): void;
}

const noStats: HistoryStats = { steps: 0, bytes: 0, memoryLimited: false };

interface HistoryUi {
  canUndo: boolean;
  canRedo: boolean;
  stats: HistoryStats;
  /** Step names, oldest first; `redo[0]` is what Redo brings back next. */
  labels: { undo: string[]; redo: string[] };
}

const noLabels = (): HistoryUi['labels'] => ({ undo: [], redo: [] });

const [state, setState] = createStore<HistoryUi>({ canUndo: false, canRedo: false, stats: noStats, labels: noLabels() });

export const historyState = state;

let handler: HistoryHandler | null = null;

export function registerHistoryHandler(h: HistoryHandler | null): void {
  handler = h;
  if (!h) {
    setState({ canUndo: false, canRedo: false, stats: noStats });
    setState('labels', noLabels());
  }
}

export function setHistoryAvailability(
  canUndo: boolean,
  canRedo: boolean,
  stats: HistoryStats = noStats,
): void {
  setState({ canUndo, canRedo, stats });
  // reconcile: one new step re-renders one row of the History panel, not all.
  setState('labels', reconcile(stats.labels ?? noLabels()));
}

/**
 * Whether Undo / Redo do anything right now — what the buttons and menu items
 * show (round 43). An open adjustment panel takes undo first: it always does
 * something there (steps back an edit, or closes the panel), and redo only
 * re-applies a stepped-back edit. Reactive: read inside JSX or an effect.
 */
export function canUndo(): boolean {
  return historyState.canUndo || adjustmentsState.activeKind !== null;
}

export function canRedo(): boolean {
  return adjustmentsState.activeKind !== null ? adjustmentsState.editForward > 0 : historyState.canRedo;
}

export function undo(): void {
  // An open adjustment panel takes the undo first: it steps back its own
  // edits, or closes (restoring the layer) before the document undo runs.
  if (undoAdjustmentEdit()) return;
  handler?.undo();
}

export function redo(): void {
  if (redoAdjustmentEdit()) return;
  handler?.redo();
}

/**
 * Go to a point in history: `index` counts undo steps from the start, so 0 is
 * "before every kept step" and `labels.undo.length` is "now". Indexes past now
 * redo. The Undo History panel's click (docs/pro-workspace-spec.md, phase 3).
 * Refused while an adjustment panel is open: undo belongs to its edits then.
 */
export function goToHistoryStep(index: number): void {
  if (adjustmentsState.activeKind !== null) return;
  const delta = Math.trunc(index) - state.labels.undo.length;
  if (!delta || !handler) return;
  if (handler.step) {
    handler.step(delta);
    return;
  }
  for (let i = 0; i < Math.abs(delta); i += 1) (delta < 0 ? handler.undo : handler.redo)();
}
