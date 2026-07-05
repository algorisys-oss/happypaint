/**
 * font-db — IndexedDB persistence for custom-font bytes.
 *
 * The custom-font *metadata* (label, family, kind) stays in localStorage where
 * it loads synchronously at startup; the heavy payload — the font file as a
 * data: URL (a single CJK .ttf can exceed localStorage's ~5 MB quota by
 * itself) — lives here, keyed by the CSS family id. Mirrors brush-asset-db:
 * own database so neither store's schema version ever forces an upgrade of
 * the other, and callers treat failures as "IndexedDB unavailable" and fall
 * back to inline-base64 localStorage persistence (the pre-0.137.1 behavior).
 */

const DB_NAME = 'happypaint-fonts';
const DB_VERSION = 1;
const STORE = 'fonts';

interface FontRecord {
  /** CSS family id (CustomFont.family) — unique per font. */
  family: string;
  /** The font file as a data: URL (the FontFace `url()` input). */
  src: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'family' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('IndexedDB open failed'));
    };
  });
  return dbPromise;
}

/** The stored data: URL for a family, or null (missing / IndexedDB failed). */
export async function loadFontSrc(family: string): Promise<string | null> {
  try {
    const db = await openDb();
    return await new Promise<string | null>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(family);
      req.onsuccess = () => resolve((req.result as FontRecord | undefined)?.src ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
  } catch {
    return null;
  }
}

/** Store one font's bytes. Resolves false (never rejects) when IndexedDB
 *  fails — the caller keeps the bytes inline in localStorage instead. */
export async function putFontSrc(family: string, src: string): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ family, src } satisfies FontRecord);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/** Best-effort delete (a leaked font is harmless). */
export async function deleteFontSrc(family: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(family);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // unavailable — nothing to delete
  }
}
