import type { Recording } from '../engine/recording/recorder';
import { openIdb } from './idb-open';
import { unpackBlobs, withBlobFallback } from './idb-bytes';

/**
 * recording-db — IndexedDB persistence for recordings (separate DB so it never
 * touches the document store's schema). Two stores: lightweight `meta` for
 * listing, heavy `data` (docInit PNGs + command log) loaded only on replay.
 */

const DB_NAME = 'happypaint-recordings';
const DB_VERSION = 1;
const META = 'meta';
const DATA = 'data';

export interface RecordingMeta {
  id: string;
  /** The document this was recorded from. */
  docId: string;
  name: string;
  createdAt: number;
  durationMs: number;
  commandCount: number;
  /**
   * Recording flavour. `commands` (default / undefined for back-compat) is the
   * editable, replayable command log. `screen` is a full-UI screencast video
   * (getDisplayMedia) — played/downloaded as-is, not replayed through the engine.
   */
  kind?: 'commands' | 'screen';
  /** Container mime type, for `screen` recordings (e.g. `video/webm`). */
  mime?: string;
}

interface RecordingData {
  id: string;
  recording: Recording;
}

interface ScreenData {
  id: string;
  /** The captured screencast video blob. */
  video: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = openIdb(DB_NAME, DB_VERSION, {
    upgrade: (db) => {
      if (!db.objectStoreNames.contains(META)) {
        db.createObjectStore(META, { keyPath: 'id' }).createIndex('docId', 'docId');
      }
      if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' });
    },
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function asPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export async function putRecording(meta: RecordingMeta, recording: Recording): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readwrite');
  tx.objectStore(META).put(meta);
  tx.objectStore(DATA).put({ id: meta.id, recording } satisfies RecordingData);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
  });
}

/** Persist a full-UI screencast video (kind: 'screen') + its meta. */
export async function putScreenRecording(meta: RecordingMeta, video: Blob): Promise<void> {
  // Bytes where the browser cannot store Blobs (idb-bytes.ts, v0.255.5).
  await withBlobFallback(async (prep) => {
    const v = await prep(video);
    const db = await openDb();
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).put(meta);
    const req = tx.objectStore(DATA).put({ id: meta.id, video: v } satisfies ScreenData);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(req.error ?? tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(req.error ?? tx.error ?? new Error('IndexedDB write aborted'));
    });
  });
}

/** The video blob for a `screen` recording (null if missing / wrong kind). */
export async function getScreenVideo(id: string): Promise<Blob | null> {
  const db = await openDb();
  const row = await asPromise(
    db.transaction(DATA, 'readonly').objectStore(DATA).get(id) as IDBRequest<ScreenData | undefined>,
  );
  return row?.video ? unpackBlobs(row.video) : null;
}

/** List recordings (lightweight meta), newest first; optionally filtered by doc. */
export async function listRecordings(docId?: string): Promise<RecordingMeta[]> {
  const db = await openDb();
  const store = db.transaction(META, 'readonly').objectStore(META);
  const metas = await asPromise(
    (docId
      ? store.index('docId').getAll(docId)
      : store.getAll()) as IDBRequest<RecordingMeta[]>,
  );
  return metas.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getRecording(id: string): Promise<Recording | null> {
  const db = await openDb();
  const row = await asPromise(
    db.transaction(DATA, 'readonly').objectStore(DATA).get(id) as IDBRequest<RecordingData | undefined>,
  );
  return row?.recording ?? null;
}

export async function deleteRecording(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readwrite');
  tx.objectStore(META).delete(id);
  tx.objectStore(DATA).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
  });
}
