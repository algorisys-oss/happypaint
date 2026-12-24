import { describe, expect, test } from 'bun:test';
import { reloadWhenSafe, type ReloadDeps } from './update-reload';

function deps(over: Partial<ReloadDeps> = {}) {
  const log: string[] = [];
  const d: ReloadDeps = {
    pointerDown: () => false,
    leave: async () => (log.push('leave'), true),
    stay: () => void log.push('stay'),
    reload: () => void log.push('reload'),
    wait: async (ms) => void log.push(`wait ${ms}`),
    ...over,
  };
  return { d, log };
}

describe('update reload waits for a save (review F12)', () => {
  test('saves, then reloads', async () => {
    const { d, log } = deps();
    expect(await reloadWhenSafe(d)).toBe(true);
    expect(log).toEqual(['leave', 'reload']);
  });

  test('waits for the pen to lift first', async () => {
    let downFor = 2;
    const { d, log } = deps({ pointerDown: () => downFor-- > 0 });
    await reloadWhenSafe(d);
    expect(log).toEqual(['wait 250', 'wait 250', 'leave', 'reload']);
  });

  test('a failed save keeps the drawing open and retries later', async () => {
    let tries = 0;
    const { d, log } = deps({ leave: async () => (log.push('leave'), ++tries > 1) });
    expect(await reloadWhenSafe(d)).toBe(true);
    expect(log).toEqual(['leave', 'stay', 'wait 30000', 'leave', 'reload']);
  });

  test('never reloads while saves keep failing', async () => {
    const { d, log } = deps({ leave: async () => false });
    expect(await reloadWhenSafe(d, 3)).toBe(false);
    expect(log.includes('reload')).toBe(false);
  });

  test('tells the artist why the update waits: on the first failed save, then every 10th', async () => {
    const told: number[] = [];
    const { d } = deps({ leave: async () => false, saveFailed: (n) => void told.push(n) });
    await reloadWhenSafe(d, 21);
    expect(told).toEqual([1, 11, 21]);
  });
});
