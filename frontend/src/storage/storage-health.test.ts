import { afterEach, describe, expect, test } from 'bun:test';

const g = globalThis as { navigator?: unknown };
const realNav = g.navigator;
afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', { value: realNav, configurable: true, writable: true });
});
const fakeStorage = (s: object) =>
  Object.defineProperty(globalThis, 'navigator', { value: { storage: s }, configurable: true, writable: true });

// Fresh module per test: it remembers the persist request and the warnings.
const load = async () => import(`./storage-health.ts?${Math.random()}`) as Promise<typeof import('./storage-health')>;

describe('storage-health', () => {
  test('asks for persistent storage once, and reports the estimate', async () => {
    let asked = 0;
    fakeStorage({
      persisted: async () => asked > 0,
      persist: async () => (asked++, true),
      estimate: async () => ({ usage: 3.2e9, quota: 180e9 }),
    });
    const m = await load();
    expect(await m.requestPersistentStorage()).toBe(true);
    expect(await m.requestPersistentStorage()).toBe(true);
    expect(asked).toBe(1);
    const r = await m.checkStorage();
    expect(r && m.describeStorage(r)).toBe('3.2 GB of 180.0 GB (2%) · persistent');
    expect(m.lastStorageReading()?.usage).toBe(3.2e9);
  });

  test('warns once per level: getting full at 80%, almost full at 95%', async () => {
    fakeStorage({ estimate: async () => ({ usage: 0, quota: 1 }) });
    const m = await load();
    const at = (f: number) => ({ usage: f * 1e9, quota: 1e9, persisted: true, at: 0 });
    expect(m.warningOnce(at(0.5))).toBeNull();
    expect(m.warningOnce(at(0.85))).toContain('getting full');
    expect(m.warningOnce(at(0.86))).toBeNull();
    expect(m.warningOnce(at(0.96))).toContain('almost full');
    expect(m.warningOnce(at(0.97))).toBeNull();
  });

  test('a browser without the API, or one that throws, gives null and never throws', async () => {
    fakeStorage({});
    let m = await load();
    expect(await m.checkStorage()).toBeNull();
    expect(await m.requestPersistentStorage()).toBeNull();
    fakeStorage({ persist: async () => { throw new Error('no'); }, estimate: async () => { throw new Error('no'); } });
    m = await load();
    expect(await m.checkStorage()).toBeNull();
    expect(await m.requestPersistentStorage()).toBeNull();
  });
});
