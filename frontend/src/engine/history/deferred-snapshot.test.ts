import { describe, expect, test } from 'bun:test';
import { createDeferredSnapshot } from './deferred-snapshot';

function harness(readyNow = false) {
  const log: string[] = [];
  let ready = readyNow;
  const snap = createDeferredSnapshot({
    ready: () => ready,
    take: () => { log.push('take'); return 'pixels'; },
    build: (d: string) => { log.push(`build:${d}`); return { bytes: 42, undo: () => log.push('undo'), redo: () => log.push('redo') }; },
    release: () => log.push('release'),
  });
  return { snap, log, makeReady: () => { ready = true; } };
}

describe('deferred stroke snapshot', () => {
  test('holds nothing until it settles, and settles only once the reads are done', () => {
    const { snap, log, makeReady } = harness();
    expect(snap.bytes).toBe(0);
    expect(snap.settle()).toBe(false);
    expect(log).toEqual([]);
    makeReady();
    expect(snap.settle()).toBe(true);
    expect(log).toEqual(['take', 'build:pixels', 'release']);
    expect(snap.bytes).toBe(42);
    expect(snap.settle()).toBe(true);
    expect(log.length).toBe(3); // once
  });

  test('undo before the reads finish settles on the spot, then undoes', () => {
    const { snap, log } = harness(false);
    snap.undo();
    expect(log).toEqual(['take', 'build:pixels', 'release', 'undo']);
    snap.redo();
    expect(log.at(-1)).toBe('redo');
  });

  test('a failed read (lost context) releases and leaves a step that does nothing', () => {
    const log: string[] = [];
    const snap = createDeferredSnapshot({
      ready: () => true,
      take: () => { throw new Error('context lost'); },
      build: () => ({ bytes: 1, undo: () => log.push('undo'), redo: () => log.push('redo') }),
      release: () => log.push('release'),
    });
    const err = console.error;
    console.error = () => {};
    try { snap.undo(); } finally { console.error = err; }
    expect(log).toEqual(['release']);
    expect(snap.bytes).toBe(0);
  });

  test('with prefetch, an unforced settle does one piece per call, then builds', () => {
    const log: string[] = [];
    const pieces = ['before', 'after'];
    const got: string[] = [];
    let ready = false;
    const snap = createDeferredSnapshot({
      ready: () => ready,
      prefetch: () => { got.push(pieces[got.length]); log.push(`piece:${got.at(-1)}`); return got.length === pieces.length; },
      take: () => { while (got.length < pieces.length) got.push(pieces[got.length]); log.push('take'); return got.join('+'); },
      build: (d: string) => { log.push(`build:${d}`); return { bytes: 7, undo: () => log.push('undo'), redo: () => log.push('redo') }; },
      release: () => log.push('release'),
    });
    expect(snap.settle()).toBe(false);
    expect(log).toEqual([]); // not ready: no piece taken
    expect(snap.partial).toBe(false);
    ready = true;
    expect(snap.settle()).toBe(false);
    expect(log).toEqual(['piece:before']);
    expect(snap.partial).toBe(true);
    expect(snap.settle()).toBe(false);
    expect(log).toEqual(['piece:before', 'piece:after']);
    expect(snap.settle()).toBe(true);
    expect(log).toEqual(['piece:before', 'piece:after', 'take', 'build:before+after', 'release']);
    expect(snap.partial).toBe(false);
    expect(snap.bytes).toBe(7);
  });

  test('undo part way through the pieces takes the rest at once', () => {
    const log: string[] = [];
    const got: string[] = [];
    const snap = createDeferredSnapshot({
      ready: () => true,
      prefetch: () => { got.push('a'); log.push('piece'); return false; },
      take: () => { got.push('rest'); log.push('take'); return got.join('+'); },
      build: (d: string) => { log.push(`build:${d}`); return { bytes: 1, undo: () => log.push('undo'), redo: () => log.push('redo') }; },
      release: () => log.push('release'),
    });
    expect(snap.settle()).toBe(false);
    snap.undo();
    expect(log).toEqual(['piece', 'take', 'build:a+rest', 'release', 'undo']);
  });
});
