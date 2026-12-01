import { createStore } from 'solid-js/store';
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
}

const noStats: HistoryStats = { steps: 0, bytes: 0, memoryLimited: false };

const [state, setState] = createStore({ canUndo: false, canRedo: false, stats: noStats });

export const historyState = state;

let handler: HistoryHandler | null = null;

export function registerHistoryHandler(h: HistoryHandler | null): void {
  handler = h;
  if (!h) setState({ canUndo: false, canRedo: false, stats: noStats });
}

export function setHistoryAvailability(
  canUndo: boolean,
  canRedo: boolean,
  stats: HistoryStats = noStats,
): void {
  setState({ canUndo, canRedo, stats });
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
