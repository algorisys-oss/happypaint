import { createStore } from 'solid-js/store';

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

const [state, setState] = createStore({ canUndo: false, canRedo: false });

export const historyState = state;

let handler: HistoryHandler | null = null;

export function registerHistoryHandler(h: HistoryHandler | null): void {
  handler = h;
  if (!h) setState({ canUndo: false, canRedo: false });
}

export function setHistoryAvailability(canUndo: boolean, canRedo: boolean): void {
  setState({ canUndo, canRedo });
}

export function undo(): void {
  handler?.undo();
}

export function redo(): void {
  handler?.redo();
}
