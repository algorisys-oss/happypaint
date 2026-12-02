import { beforeEach, describe, expect, test } from 'bun:test';
import { goToHistoryStep, historyState, registerHistoryHandler, setHistoryAvailability } from './history-store';

/**
 * The Undo History panel's jump (docs/pro-workspace-spec.md, phase 3): a click
 * on a row becomes the right number of undos or redos, and the names reach the
 * store. Run with `bun run test` (from `frontend/`).
 */

const stats = (undo: string[], redo: string[]) => ({ steps: undo.length, bytes: 0, memoryLimited: false, labels: { undo, redo } });

let calls: string[] = [];
beforeEach(() => {
  calls = [];
  registerHistoryHandler({ undo: () => calls.push('undo'), redo: () => calls.push('redo') });
  setHistoryAvailability(true, true, stats(['A', 'B', 'C'], ['D']));
});

describe('goToHistoryStep', () => {
  test('the store holds the names', () => {
    expect(historyState.labels).toEqual({ undo: ['A', 'B', 'C'], redo: ['D'] });
  });

  test('going back undoes the difference; forward redoes it; now is a no-op', () => {
    goToHistoryStep(1);
    expect(calls).toEqual(['undo', 'undo']);
    calls = [];
    goToHistoryStep(4);
    expect(calls).toEqual(['redo']);
    calls = [];
    goToHistoryStep(3);
    expect(calls).toEqual([]);
  });

  test('a handler that can step does it in one call', () => {
    const steps: number[] = [];
    registerHistoryHandler({ undo: () => {}, redo: () => {}, step: (n) => steps.push(n) });
    setHistoryAvailability(true, false, stats(['A', 'B', 'C'], []));
    goToHistoryStep(0);
    expect(steps).toEqual([-3]);
  });

  test('no canvas, no names', () => {
    registerHistoryHandler(null);
    expect(historyState.labels).toEqual({ undo: [], redo: [] });
  });
});
