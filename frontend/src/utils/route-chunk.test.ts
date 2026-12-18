import { describe, expect, test } from 'bun:test';
import { CHUNK_RELOAD_KEY, clearNavigationNote, moveToNavigationTarget, noteNavigation, routeChunk } from './route-chunk';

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

function harness(hash = '#/') {
  const storage = memoryStorage();
  let reloads = 0;
  const events: string[] = [];
  const at = { hash };
  const env = {
    storage,
    reload: () => { reloads++; events.push(`reload ${at.hash}`); },
    log: () => {},
    hash: () => at.hash,
    goTo: (h: string, replace: boolean) => { at.hash = h; events.push(`${replace ? 'replace' : 'push'} ${h}`); },
  };
  const load = async (loader: () => Promise<string>) => {
    try {
      await routeChunk(loader, env)();
      return 'loaded';
    } catch {
      return 'threw';
    }
  };
  return { storage, load, reloads: () => reloads, events, at };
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

/**
 * The reload lands where the user was GOING (todo follow-up, 2026-12-13).
 * `navigate()` writes the new address only once the route's chunk has loaded
 * (@solidjs/router `navigateEnd`), so a failed chunk used to reload the page
 * being left — the gallery, with the new drawing in it.
 */
describe('routeChunk: reload to the destination', () => {
  test('an in-app navigation whose chunk fails reloads at the destination', async () => {
    clearNavigationNote();
    const h = harness('#/');
    noteNavigation('/editor/abc', false);
    expect(await h.load(fail)).toBe('threw');
    expect(h.events).toEqual(['push #/editor/abc', 'reload #/editor/abc']);
  });

  test('a replace navigation replaces, so Back is unchanged', async () => {
    clearNavigationNote();
    const h = harness('#/editor/old');
    noteNavigation('/editor/new', true);
    await h.load(fail);
    expect(h.events).toEqual(['replace #/editor/new', 'reload #/editor/new']);
  });

  test('a typed address (already in the address bar) reloads as is', async () => {
    clearNavigationNote();
    const h = harness('#/editor/abc');
    noteNavigation('/editor/abc', false);
    await h.load(fail);
    expect(h.events).toEqual(['reload #/editor/abc']);
  });

  test('a held-back then retried navigation (bar shows neither end) still lands', async () => {
    clearNavigationNote();
    const h = harness('#/editor/abc'); // the save-first leave put the old address back
    noteNavigation('/docs', false);
    await h.load(fail);
    expect(h.events).toEqual(['push #/docs', 'reload #/docs']);
  });

  test('a cleared note (navigation landed, or Back) reloads as is', async () => {
    const h = harness('#/');
    noteNavigation('/editor/abc', false);
    clearNavigationNote();
    await h.load(fail);
    expect(h.events).toEqual(['reload #/']);
  });

  test('no navigation noted (first load): a plain reload', async () => {
    clearNavigationNote();
    const h = harness('#/editor/abc');
    await h.load(fail);
    expect(h.events).toEqual(['reload #/editor/abc']);
  });

  test('a note is used once', async () => {
    clearNavigationNote();
    const h = harness('#/');
    noteNavigation('/editor/abc', false);
    await h.load(fail);
    await h.load(ok); // the reloaded tab is fine
    h.at.hash = '#/'; // the user goes back to the gallery by a typed address
    await h.load(fail);
    expect(h.events).toEqual(['push #/editor/abc', 'reload #/editor/abc', 'reload #/']);
  });

  test('the loop guard still holds: no second reload, no address change', async () => {
    clearNavigationNote();
    const h = harness('#/');
    noteNavigation('/editor/abc', false);
    await h.load(fail);
    noteNavigation('/docs', false);
    await h.load(fail); // same broken build
    expect(h.events).toEqual(['push #/editor/abc', 'reload #/editor/abc']);
  });
});

/**
 * The stuck-route watchdog (app.tsx) reloads a navigation that has been
 * silent for 12 s. A slow chunk has not written the address either, so it
 * moves to the destination first, as a failed chunk does (v0.252.3: it
 * reloaded to the gallery).
 */
describe('moveToNavigationTarget (the stuck-route watchdog)', () => {
  test('a stalled in-app navigation moves to its destination', () => {
    clearNavigationNote();
    const h = harness('#/');
    noteNavigation('/editor/abc', false);
    moveToNavigationTarget({ storage: h.storage, reload: () => {}, log: () => {}, hash: () => h.at.hash, goTo: (to, replace) => { h.at.hash = to; h.events.push(`${replace ? 'replace' : 'push'} ${to}`); } });
    expect(h.events).toEqual(['push #/editor/abc']);
    expect(h.at.hash).toBe('#/editor/abc');
  });

  test('nothing noted (a first load stalled): the address stays', () => {
    clearNavigationNote();
    const h = harness('#/editor/abc');
    moveToNavigationTarget({ storage: h.storage, reload: () => {}, log: () => {}, hash: () => h.at.hash, goTo: (to) => { h.at.hash = to; h.events.push(`push ${to}`); } });
    expect(h.events).toEqual([]);
    expect(h.at.hash).toBe('#/editor/abc');
  });
});
