import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';

const script = readFileSync(
  join(import.meta.dir, '../../../../desktop/src-tauri/src/desktop-webview-cleanup.js'),
  'utf8',
);

function runCleanup({
  registrations = [],
  cacheNames = [],
  controller = null,
  registrationError,
  protocol = 'tauri:',
  hostname = 'localhost',
}: {
  registrations?: Array<{ unregister: () => Promise<boolean> }>;
  cacheNames?: string[];
  controller?: unknown;
  registrationError?: Error;
  protocol?: string;
  hostname?: string;
} = {}) {
  const listeners: Record<string, (event?: unknown) => Promise<void>> = {};
  const removedCaches: string[] = [];
  const errors: unknown[][] = [];
  let reloads = 0;
  let indexedDbDeletes = 0;
  const stored = new Map<string, string>();
  const cacheStorage = {
    keys: async () => cacheNames,
    delete: async (name: string) => {
      removedCaches.push(name);
      return true;
    },
  };

  runInNewContext(script, {
    window: {
      caches: cacheStorage,
      addEventListener(name: string, listener: (event?: unknown) => Promise<void>) {
        listeners[name] = listener;
      },
      location: { protocol, hostname, reload: () => reloads++ },
    },
    navigator: {
      serviceWorker: {
        controller,
        getRegistrations: async () => {
          if (registrationError) throw registrationError;
          return registrations;
        },
      },
    },
    caches: cacheStorage,
    indexedDB: { deleteDatabase: () => indexedDbDeletes++ },
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    },
    console: { error: (...args: unknown[]) => errors.push(args) },
  });

  return {
    run: async () => listeners.load?.(),
    removedCaches,
    errors,
    get reloads() {
      return reloads;
    },
    get indexedDbDeletes() {
      return indexedDbDeletes;
    },
  };
}

describe('desktop WebView cache migration', () => {
  test('unregisters legacy workers, clears CacheStorage, and reloads once', async () => {
    let unregistered = 0;
    const cleanup = runCleanup({
      registrations: [{ unregister: async () => (unregistered++, true) }],
      cacheNames: ['workbox-precache-v2', 'google-fonts-webfonts'],
      controller: {},
    });

    await cleanup.run();

    expect(unregistered).toBe(1);
    expect(cleanup.removedCaches).toEqual(['workbox-precache-v2', 'google-fonts-webfonts']);
    expect(cleanup.reloads).toBe(1);
    expect(cleanup.indexedDbDeletes).toBe(0);
    expect(cleanup.errors).toEqual([]);
  });

  test('does not reload when there is no legacy worker or cache', async () => {
    const cleanup = runCleanup();

    await cleanup.run();

    expect(cleanup.removedCaches).toEqual([]);
    expect(cleanup.reloads).toBe(0);
    expect(cleanup.indexedDbDeletes).toBe(0);
    expect(cleanup.errors).toEqual([]);
  });

  test('recognizes the Windows Tauri WebView origin', async () => {
    const cleanup = runCleanup({
      cacheNames: ['workbox-precache-v2'],
      protocol: 'https:',
      hostname: 'tauri.localhost',
    });

    await cleanup.run();

    expect(cleanup.removedCaches).toEqual(['workbox-precache-v2']);
    expect(cleanup.reloads).toBe(1);
  });

  test('reports cleanup failures without reloading', async () => {
    const error = new Error('service worker storage unavailable');
    const cleanup = runCleanup({ registrationError: error });

    await cleanup.run();

    expect(cleanup.reloads).toBe(0);
    expect(cleanup.errors).toHaveLength(1);
    expect(cleanup.errors[0]).toContain(error);
  });

  test('does not clear storage on non-Tauri origins', async () => {
    let unregistered = 0;
    const cleanup = runCleanup({
      registrations: [{ unregister: async () => (unregistered++, true) }],
      cacheNames: ['site-cache'],
      protocol: 'https:',
      hostname: 'www.happypaint.art',
    });

    await cleanup.run();

    expect(unregistered).toBe(0);
    expect(cleanup.removedCaches).toEqual([]);
    expect(cleanup.reloads).toBe(0);
  });
});
