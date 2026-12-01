// Round 43: undo inside an open adjustment, and moving it to a newly selected
// layer. A fake handler stands in for the engine and records what it is asked.
import { beforeEach, describe, expect, test } from 'bun:test';
import type { AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import {
  adjustmentsState,
  applyAdjustment,
  cancelAdjustment,
  redoAdjustmentEdit,
  registerAdjustmentHandler,
  retargetAdjustment,
  setAdjustmentParam,
  startAdjustment,
  undoAdjustmentEdit,
} from './adjustments-store';
import { canRedo, canUndo, redo, registerHistoryHandler, setHistoryAvailability, undo } from './history-store';

let calls: string[];
let shown: AdjustmentParams[];
let canBegin: boolean;
let docUndos: number;

beforeEach(() => {
  cancelAdjustment();
  calls = [];
  shown = [];
  canBegin = true;
  docUndos = 0;
  registerAdjustmentHandler({
    begin: (kind) => {
      calls.push(`begin:${kind}`);
      return canBegin ? { hue: 0 } : null;
    },
    update: (p) => {
      shown.push({ ...p });
    },
    commit: () => calls.push('commit'),
    cancel: () => calls.push('cancel'),
    addSmartFilter: () => true,
    smartPreview: () => {},
    smartCommit: () => {},
    smartCancel: () => {},
  });
  registerHistoryHandler({ undo: () => docUndos++, redo: () => {} });
});

describe('undo inside an open adjustment', () => {
  test('steps back the panel edits one at a time, then closes and undoes the document', () => {
    startAdjustment('hue-saturation');
    let now = 0;
    const realNow = performance.now.bind(performance);
    performance.now = () => now;
    try {
      now = 1000; setAdjustmentParam({ hue: 10 });
      now = 1100; setAdjustmentParam({ hue: 20 }); // same drag: joins the step
      now = 3000; setAdjustmentParam({ hue: 40 });
      expect(adjustmentsState.params.hue).toBe(40);

      undo();
      expect(adjustmentsState.params.hue).toBe(20);
      expect(shown.at(-1)?.hue).toBe(20); // the preview follows
      undo();
      expect(adjustmentsState.params.hue).toBe(0);
      expect(docUndos).toBe(0);

      redo();
      expect(adjustmentsState.params.hue).toBe(20);
      undo();
      // Nothing left to step back: the panel closes (layer restored) and the
      // document undo runs.
      undo();
      expect(adjustmentsState.activeKind).toBeNull();
      expect(calls).toContain('cancel');
      expect(docUndos).toBe(1);
    } finally {
      performance.now = realNow;
    }
  });

  test('redo while open never reaches the document', () => {
    startAdjustment('bloom');
    expect(redoAdjustmentEdit()).toBe(true);
    expect(adjustmentsState.activeKind).toBe('bloom');
  });

  test('a new edit clears the redo steps', () => {
    let now = 0;
    const realNow = performance.now.bind(performance);
    performance.now = () => now;
    try {
      startAdjustment('hue-saturation');
      now = 1000; setAdjustmentParam({ hue: 10 });
      undoAdjustmentEdit();
      now = 3000; setAdjustmentParam({ hue: 5 });
      redoAdjustmentEdit();
      expect(adjustmentsState.params.hue).toBe(5);
    } finally {
      performance.now = realNow;
    }
  });

  test('undo with no panel open is the document undo', () => {
    expect(undoAdjustmentEdit()).toBe(false);
    undo();
    expect(docUndos).toBe(1);
  });

  test('Apply forgets the panel history', () => {
    startAdjustment('hue-saturation');
    setAdjustmentParam({ hue: 10 });
    applyAdjustment();
    startAdjustment('hue-saturation');
    undo(); // nothing to step back in the new session: closes it
    expect(adjustmentsState.activeKind).toBeNull();
  });
});

describe('selecting another layer while an adjustment is open', () => {
  test('moves the preview with its settings', () => {
    startAdjustment('hue-saturation');
    setAdjustmentParam({ hue: 30 });
    calls = [];
    retargetAdjustment();
    expect(calls).toEqual(['cancel', 'begin:hue-saturation']);
    expect(adjustmentsState.activeKind).toBe('hue-saturation');
    expect(adjustmentsState.params.hue).toBe(30);
    expect(shown.at(-1)?.hue).toBe(30);
  });

  test('closes when the new layer cannot take it', () => {
    startAdjustment('hue-saturation');
    canBegin = false;
    retargetAdjustment();
    expect(adjustmentsState.activeKind).toBeNull();
  });

  test('leaves new-layer kinds alone (they select their own layer)', () => {
    startAdjustment('line-art');
    calls = [];
    retargetAdjustment();
    expect(calls).toEqual([]);
    expect(adjustmentsState.activeKind).toBe('line-art');
  });
});

describe('what the undo and redo buttons show', () => {
  test('undo is available with a panel open even when the drawing has no history', () => {
    setHistoryAvailability(false, true);
    expect(canUndo()).toBe(false);
    expect(canRedo()).toBe(true);
    startAdjustment('hue-saturation');
    expect(canUndo()).toBe(true);
    expect(canRedo()).toBe(false); // the document redo is held back under the preview
  });

  test('redo follows the stepped-back panel edits', () => {
    let now = 0;
    const realNow = performance.now.bind(performance);
    performance.now = () => now;
    try {
      setHistoryAvailability(false, false);
      startAdjustment('hue-saturation');
      now = 1000; setAdjustmentParam({ hue: 10 });
      expect(canRedo()).toBe(false);
      undo();
      expect(canRedo()).toBe(true);
      redo();
      expect(canRedo()).toBe(false);
      cancelAdjustment();
      expect(canUndo()).toBe(false);
    } finally {
      performance.now = realNow;
    }
  });
});
