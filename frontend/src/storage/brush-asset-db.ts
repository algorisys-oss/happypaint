/**
 * brush-asset-db — IndexedDB persistence for custom-brush bitmaps.
 *
 * The custom brush/grain *metadata* (settings, names, ids) stays in
 * localStorage where it loads synchronously at startup; the heavy bitmaps —
 * captured/imported tip masks (~22 KB base64 each) and grain textures
 * (~87 KB) — live here, keyed by their runtime id (`custom:<id>` /
 * `customgrain:<id>`). localStorage's ~5 MB quota capped the library at a
 * couple hundred tips (a single imported .abr pack blew past it, v0.129.0);
 * IndexedDB is effectively unbounded for this use.
 *
 * Own database (not the `happypaint` document DB) so neither store's schema
 * version ever forces an upgrade of the other. Callers treat failures as
 * "IndexedDB unavailable" and fall back to inline-base64 localStorage
 * persistence per brush (the pre-0.129.4 behavior).
 */

const DB_NAME = 'happypaint-brushes';
const DB_VERSION = 1;

export type AssetStore = 'tips' | 'grains';

export interface BrushAsset {
  /** Runtime id the engine resolves (`custom:<id>` tip / `customgrain:<id>`). */
  id: string;
  /** Base64 of the raw mask/texture bytes (the registerX input format). */
  data: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tips')) db.createObjectStore('tips', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('grains')) db.createObjectStore('grains', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('IndexedDB open failed'));
    };
  });
  return dbPromise;
}

/** All stored assets of one kind (startup registration). [] on any failure. */
export async function loadAssets(store: AssetStore): Promise<BrushAsset[]> {
  try {
    const db = await openDb();
    return await new Promise<BrushAsset[]>((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result as BrushAsset[]);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
  } catch {
    return [];
  }
}

/** Store one asset. Resolves false (never rejects) when IndexedDB fails —
 *  the caller falls back to inline localStorage persistence. */
export async function putAsset(store: AssetStore, id: string, data: string): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put({ id, data } satisfies BrushAsset);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/** Best-effort delete (a leaked asset is harmless). */
export async function deleteAsset(store: AssetStore, id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // unavailable — nothing to delete
  }
}
