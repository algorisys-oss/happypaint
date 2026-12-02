import { describe, expect, test } from 'bun:test';
import { DEFAULT_MAX_HISTORY_ENTRIES, History, type HistoryEntry } from './history';

/**
 * The undo/redo step cap is user-configurable (Settings → History), so the
 * stack has to honour a limit that changes *while it holds entries* — lowering
 * it must drop the oldest steps there and then, not just on the next push.
 *
 * Entries here cost 1 byte each, so `history.bytes` doubles as the entry count
 * (the stacks themselves are private).
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** A 1-byte entry that records the undo/redo calls it receives. */
function entry(log: string[] = [], id = ''): HistoryEntry {
  return { bytes: 1, undo: () => log.push(`undo${id}`), redo: () => log.push(`redo${id}`) };
}

function pushMany(h: History, n: number): void {
  for (let i = 0; i < n; i += 1) h.push(entry([], String(i)));
}

describe('History entry cap', () => {
  test('defaults to the built-in step count', () => {
    const h = new History();
    pushMany(h, DEFAULT_MAX_HISTORY_ENTRIES + 25);
    expect(h.bytes).toBe(DEFAULT_MAX_HISTORY_ENTRIES);
  });

  test('a custom cap is honoured from construction', () => {
    const h = new History(undefined, undefined, 5);
    pushMany(h, 12);
    expect(h.bytes).toBe(5);
  });

  test('lowering the cap trims the oldest steps immediately', () => {
    const h = new History(undefined, undefined, 50);
    pushMany(h, 40);
    expect(h.bytes).toBe(40);
    h.setMaxEntries(10);
    expect(h.bytes).toBe(10);
  });

  test('trimming drops the OLDEST steps — the newest stay undoable', () => {
    const log: string[] = [];
    const h = new History(undefined, undefined, 10);
    for (let i = 0; i < 4; i += 1) h.push(entry(log, String(i)));
    h.setMaxEntries(2);
    h.undo();
    h.undo();
    h.undo(); // nothing left — the first two were evicted
    expect(log).toEqual(['undo3', 'undo2']);
  });

  test('raising the cap lets more steps accumulate', () => {
    const h = new History(undefined, undefined, 5);
    pushMany(h, 20);
    expect(h.bytes).toBe(5);
    h.setMaxEntries(30);
    pushMany(h, 20);
    expect(h.bytes).toBe(25); // the 5 kept + 20 new
  });

  test('the latest step always survives, however small the cap', () => {
    const log: string[] = [];
    const h = new History(undefined, undefined, 1);
    h.push(entry(log, 'a'));
    h.push(entry(log, 'b'));
    expect(h.canUndo).toBe(true);
    h.undo();
    expect(log).toEqual(['undob']);
  });

  test('a junk cap falls back to something usable instead of wiping history', () => {
    const h = new History(undefined, undefined, 10);
    pushMany(h, 6);
    h.setMaxEntries(Number.NaN);
    expect(h.bytes).toBe(6);
    h.setMaxEntries(0);
    expect(h.canUndo).toBe(true); // clamped to ≥1, never to an empty stack
  });

  test('changing the cap notifies the UI so undo/redo buttons re-enable', () => {
    let changes = 0;
    const h = new History(() => { changes += 1; }, undefined, 10);
    pushMany(h, 4);
    changes = 0;
    h.setMaxEntries(2);
    expect(changes).toBe(1);
  });

  test('the byte budget still evicts under a generous step cap', () => {
    const h = new History(undefined, 3, 1000);
    pushMany(h, 10);
    expect(h.bytes).toBeLessThanOrEqual(3);
  });

  // Settings → History shows how many steps are really kept, and says so when
  // memory — not the step setting — is what cut history short.
  test('reports steps kept and whether memory cut history short', () => {
    const h = new History(undefined, 3, 1000);
    pushMany(h, 3);
    expect(h.steps).toBe(3);
    expect(h.memoryLimited).toBe(false);
    pushMany(h, 2);
    expect(h.steps).toBe(3);
    expect(h.memoryLimited).toBe(true);
    h.clear();
    expect(h.memoryLimited).toBe(false);
  });

  test('trimming by the step cap is not reported as a memory limit', () => {
    const h = new History(undefined, 1000, 2);
    pushMany(h, 5);
    expect(h.steps).toBe(2);
    expect(h.memoryLimited).toBe(false);
  });
});

/**
 * `transact` exists for multi-layer operations: deleting or merging five
 * selected layers is five engine calls but ONE thing the artist did, so it has
 * to be one undo step. The children must unwind newest-first, or a merge would
 * undo in the wrong order and lose pixels.
 */
describe('History.transact', () => {
  test('collapses every push inside it into one undo step', () => {
    const h = new History(undefined, undefined, 100);
    h.transact(() => {
      h.push(entry([], 'a'));
      h.push(entry([], 'b'));
      h.push(entry([], 'c'));
    });
    expect(h.bytes).toBe(3); // one entry, carrying its children's bytes
    h.undo();
    expect(h.canUndo).toBe(false);
  });

  test('undo runs the children newest-first, redo oldest-first', () => {
    const log: string[] = [];
    const h = new History();
    h.transact(() => {
      h.push(entry(log, '1'));
      h.push(entry(log, '2'));
      h.push(entry(log, '3'));
    });
    h.undo();
    expect(log).toEqual(['undo3', 'undo2', 'undo1']);
    log.length = 0;
    h.redo();
    expect(log).toEqual(['redo1', 'redo2', 'redo3']);
  });

  test('a single push inside a transaction stays a plain entry', () => {
    const log: string[] = [];
    const h = new History();
    h.transact(() => h.push(entry(log, 'only')));
    h.undo();
    expect(log).toEqual(['undoonly']);
  });

  test('a transaction that pushes nothing leaves history untouched', () => {
    const h = new History();
    h.push(entry());
    h.transact(() => {});
    expect(h.bytes).toBe(1);
    expect(h.canUndo).toBe(true);
  });

  test('a throwing transaction still commits what it pushed', () => {
    const log: string[] = [];
    const h = new History();
    expect(() =>
      h.transact(() => {
        h.push(entry(log, 'a'));
        h.push(entry(log, 'b'));
        throw new Error('layer vanished mid-batch');
      }),
    ).toThrow('layer vanished mid-batch');
    h.undo();
    expect(log).toEqual(['undob', 'undoa']); // both, as one step
  });

  test('entries pushed after the transaction are separate steps again', () => {
    const log: string[] = [];
    const h = new History();
    h.transact(() => {
      h.push(entry(log, 'a'));
      h.push(entry(log, 'b'));
    });
    h.push(entry(log, 'c'));
    h.undo();
    expect(log).toEqual(['undoc']);
  });

  test('nested transactions collapse into the outermost step', () => {
    const log: string[] = [];
    const h = new History();
    h.transact(() => {
      h.push(entry(log, 'a'));
      h.transact(() => {
        h.push(entry(log, 'b'));
        h.push(entry(log, 'c'));
      });
      h.push(entry(log, 'd'));
    });
    h.undo();
    expect(log).toEqual(['undod', 'undoc', 'undob', 'undoa']);
    expect(h.canUndo).toBe(false);
  });

  test('a transaction invalidates the redo branch exactly once', () => {
    const h = new History();
    h.push(entry());
    h.undo(); // one entry now sits on the redo stack
    expect(h.canRedo).toBe(true);
    h.transact(() => {
      h.push(entry());
      h.push(entry());
    });
    expect(h.canRedo).toBe(false);
    expect(h.bytes).toBe(2);
  });
});

describe('History with entries whose size is known later (deferred snapshots)', () => {
  /** An entry whose `bytes` is 0 until it "settles". */
  function lateEntry(final: number) {
    let settled = false;
    return { e: { get bytes() { return settled ? final : 0; }, undo() {}, redo() {} } as HistoryEntry, settle: () => { settled = true; } };
  }

  test('the byte total follows an entry that settles after it was pushed', () => {
    const h = new History(undefined, 100);
    const a = lateEntry(40);
    h.push(a.e);
    expect(h.bytes).toBe(0);
    a.settle();
    expect(h.bytes).toBe(40);
  });

  test('rebalance() applies the budget once sizes are known, never dropping the latest', () => {
    const h = new History(undefined, 100);
    const old = lateEntry(60);
    const mid = lateEntry(30);
    const late = lateEntry(50);
    h.push(old.e); h.push(mid.e); h.push(late.e);
    old.settle(); mid.settle(); late.settle(); // 140 > 100
    h.rebalance();
    expect(h.bytes).toBe(80); // the oldest went
    const big = lateEntry(500);
    h.push(big.e);
    big.settle();
    h.rebalance();
    expect(h.bytes).toBe(500); // only the latest is left, even over budget
  });

  test('a pending (0-byte) entry does not push older steps out early', () => {
    const h = new History(undefined, 100);
    const a = lateEntry(90);
    h.push(a.e); a.settle();
    h.push(lateEntry(90).e); // still pending: 0 bytes
    expect(h.bytes).toBe(90);
  });
});

describe('step names (the Undo History panel)', () => {
  test('each step keeps its name; undo moves it to the redo list', () => {
    const h = new History();
    h.push(entry(), 'Brush stroke');
    h.push(entry(), 'New layer');
    h.push(entry());
    expect(h.labels()).toEqual({ undo: ['Brush stroke', 'New layer', 'Edit'], redo: [] });
    h.undo();
    h.undo();
    // redo lists the next Redo first.
    expect(h.labels()).toEqual({ undo: ['Brush stroke'], redo: ['New layer', 'Edit'] });
    h.redo();
    expect(h.labels()).toEqual({ undo: ['Brush stroke', 'New layer'], redo: ['Edit'] });
  });

  test('a new step drops the redo names, as it drops the redo steps', () => {
    const h = new History();
    h.push(entry(), 'A');
    h.push(entry(), 'B');
    h.undo();
    h.push(entry(), 'C');
    expect(h.labels()).toEqual({ undo: ['A', 'C'], redo: [] });
  });

  test('a transaction is one step: its own name, else its first child\'s', () => {
    const h = new History();
    h.transact(() => {
      h.push(entry(), 'Delete layer');
      h.push(entry(), 'Delete layer');
    });
    h.transact(() => {
      h.push(entry(), 'Merge down');
      h.transact(() => h.push(entry(), 'inner'), 'ignored: nested');
    }, 'Merge visible');
    expect(h.labels().undo).toEqual(['Delete layer', 'Merge visible']);
  });

  test('evicted steps take their names with them', () => {
    const h = new History(undefined, Infinity, 2);
    h.push(entry(), 'A');
    h.push(entry(), 'B');
    h.push(entry(), 'C');
    expect(h.labels().undo).toEqual(['B', 'C']);
  });
});
