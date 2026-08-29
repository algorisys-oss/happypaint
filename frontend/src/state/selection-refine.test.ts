import { describe, expect, test } from 'bun:test';
import {
  SELECTION_REFINE_MAX,
  SELECTION_REFINE_STEP,
  selectionState,
  setSelectionRefineAmount,
} from './selection-store';

/**
 * Expand / Contract by a *specific* amount (artist feedback round 7). The
 * buttons used to move the edge a hard-coded 2px, so trimming 20px off a lasso
 * was ten clicks. The clamp matters because the engine caps one grow/shrink
 * pass at 200px (`PaintEngine.growSelection`) — a field that let you ask for
 * 5000 would silently do 200.
 */
describe('selection refine amount', () => {
  test('starts at the old fixed step, so nothing changes for anyone who ignores it', () => {
    expect(selectionState.refineAmount).toBe(SELECTION_REFINE_STEP);
  });

  test('takes a specific amount', () => {
    setSelectionRefineAmount(20);
    expect(selectionState.refineAmount).toBe(20);
  });

  test('clamps to what the engine can actually do in one pass', () => {
    setSelectionRefineAmount(10_000);
    expect(selectionState.refineAmount).toBe(SELECTION_REFINE_MAX);
  });

  test('never drops to zero or below — a 0px expand is a no-op button', () => {
    setSelectionRefineAmount(0);
    expect(selectionState.refineAmount).toBe(1);
    setSelectionRefineAmount(-50);
    expect(selectionState.refineAmount).toBe(1);
  });

  test('rounds, since the mask is integer pixels', () => {
    setSelectionRefineAmount(7.6);
    expect(selectionState.refineAmount).toBe(8);
  });

  test('an empty field (NaN) leaves the last good value standing', () => {
    setSelectionRefineAmount(12);
    setSelectionRefineAmount(Number.NaN);
    expect(selectionState.refineAmount).toBe(12);
    setSelectionRefineAmount(Number.POSITIVE_INFINITY);
    expect(selectionState.refineAmount).toBe(12);
  });
});
