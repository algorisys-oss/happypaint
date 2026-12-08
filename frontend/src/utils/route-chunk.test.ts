import { describe, expect, test } from 'bun:test';
import { CHUNK_RELOAD_KEY, routeChunk } from './route-chunk';

/**
 * Route chunk recovery: a route chunk that fails to load reloads the tab once,
 * and the guard re-arms only when a chunk LOADS — so a second failure later in
 * the same tab (a laptop changing Wi-Fi, another deploy) recovers too, while a
 * chunk that is genuinely broken still gets one reload and then the error
 * screen (no reload loop).
 */

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

const ok = () => Promise.resolve('module');
const fail = () => Promise.reject(new Error('Failed to fetch dynamically imported module'));

function harness() {
  const storage = memoryStorage();
  let reloads = 0;
  const env = { storage, reload: () => void reloads++, log: () => {} };
  const load = async (loader: () => Promise<string>) => {
    try {
      await routeChunk(loader, env)();
      return 'loaded';
    } catch {
      return 'threw';
    }
  };
  return { storage, load, reloads: () => reloads };
}

describe('routeChunk', () => {
  test('a failed chunk reloads the tab once', async () => {
    const h = harness();
    expect(await h.load(fail)).toBe('threw');
    expect(h.reloads()).toBe(1);
  });

  test('failing again before anything loads does not reload again (no loop)', async () => {
    const h = harness();
    await h.load(fail);
    await h.load(fail); // the reloaded tab hits the same broken chunk
    expect(h.reloads()).toBe(1);
  });

  test('a chunk that loads re-arms the guard, so a LATER failure recovers too', async () => {
    const h = harness();
    await h.load(fail); // a network blip: reload
    expect(await h.load(ok)).toBe('loaded'); // the reloaded tab is fine
    expect(h.storage.getItem(CHUNK_RELOAD_KEY)).toBeNull();
    await h.load(fail); // another blip, much later
    expect(h.reloads()).toBe(2);
  });

  test('without storage it still reloads (and cannot loop-guard, as before)', async () => {
    let reloads = 0;
    const broken = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    await routeChunk(fail, { storage: broken, reload: () => void reloads++, log: () => {} })().catch(() => {});
    expect(reloads).toBe(1);
    expect(await routeChunk(ok, { storage: broken, reload: () => {}, log: () => {} })()).toBe('module');
  });
});
