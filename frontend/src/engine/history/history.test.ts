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
});
