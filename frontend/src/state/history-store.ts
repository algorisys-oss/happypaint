import { createStore } from 'solid-js/store';
import type { HistoryStats } from '../engine/paint-engine';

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

export function undo(): void {
  handler?.undo();
}

export function redo(): void {
  handler?.redo();
}
