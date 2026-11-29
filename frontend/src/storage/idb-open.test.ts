import { beforeEach, describe, expect, test } from 'bun:test';
import { IDBFactory as FakeFactory } from 'fake-indexeddb';
import { openIdb, resetStorageFailureForTests, storageFailure } from './idb-open';

/** A factory whose open() fails the way WebKitGTK 2.50 does on a 2.52 database. */
function failingFactory(message = 'Unable to establish IDB database file'): IDBFactory {
  return {
    open() {
      const req: Record<string, unknown> = {};
      setTimeout(() => {
        req.error = new Error(message);
        (req.onerror as (() => void) | undefined)?.();
      });
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

/** A factory whose open() reports "blocked" (another tab holds an old version). */
function blockedFactory(): IDBFactory {
  return {
    open() {
      const req: Record<string, unknown> = {};
      setTimeout(() => (req.onblocked as (() => void) | undefined)?.());
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

const fresh = () => new FakeFactory() as unknown as IDBFactory;
const upgrade = (db: IDBDatabase) => {
  if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
};

async function roundTrip(db: IDBDatabase): Promise<unknown> {
  await new Promise<void>((res, rej) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ id: 'a', v: 42 });
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  return new Promise((res, rej) => {
    const req = db.transaction('meta', 'readonly').objectStore('meta').get('a');
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

describe('openIdb', () => {
  beforeEach(() => resetStorageFailureForTests());

  test('a working database opens normally and records no failure', async () => {
    const db = await openIdb('t-ok', 1, { upgrade, factory: fresh(), memoryFallback: false });
    expect(await roundTrip(db)).toEqual({ id: 'a', v: 42 });
    expect(storageFailure()).toBeNull();
  });

  test('a database that will not open falls back to memory and says why', async () => {
    const db = await openIdb('happypaint', 1, {
      upgrade,
      factory: failingFactory(),
      memoryFactory: async () => fresh(),
    });
    expect(await roundTrip(db)).toEqual({ id: 'a', v: 42 });
    expect(storageFailure()).toEqual({ db: 'happypaint', message: 'Unable to establish IDB database file' });
  });

  test('no IndexedDB at all also falls back to memory', async () => {
    const db = await openIdb('happypaint', 1, { upgrade, factory: null, memoryFactory: async () => fresh() });
    expect(await roundTrip(db)).toEqual({ id: 'a', v: 42 });
    expect(storageFailure()?.db).toBe('happypaint');
  });

  test('the first failure is the one reported', async () => {
    await openIdb('first', 1, { upgrade, factory: failingFactory('one'), memoryFactory: async () => fresh() });
    await openIdb('second', 1, { upgrade, factory: failingFactory('two'), memoryFactory: async () => fresh() });
    expect(storageFailure()).toEqual({ db: 'first', message: 'one' });
  });

  test('memoryFallback: false rejects and leaves the warning off', async () => {
    await expect(
      openIdb('happypaint-brushes', 1, { upgrade, factory: failingFactory(), memoryFallback: false }),
    ).rejects.toThrow('Unable to establish IDB database file');
    expect(storageFailure()).toBeNull();
  });

  test('blocked rejects with the caller\'s error and never falls back', async () => {
    class Blocked extends Error {}
    let memoryUsed = false;
    await expect(
      openIdb('happypaint', 2, {
        upgrade,
        factory: blockedFactory(),
        onBlocked: () => new Blocked('close the other tab'),
        memoryFactory: async () => {
          memoryUsed = true;
          return fresh();
        },
      }),
    ).rejects.toBeInstanceOf(Blocked);
    expect(memoryUsed).toBe(false);
    expect(storageFailure()).toBeNull();
  });
});
