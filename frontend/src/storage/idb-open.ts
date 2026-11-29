/**
 * Open an IndexedDB database, falling back to an in-memory one when the real
 * database cannot be opened.
 *
 * Why: a failed open used to reach the app's error screen, so the whole app was
 * unusable — no gallery, no new drawing, no painting. That happened for real
 * (v0.213.1): the Linux AppImage bundles WebKitGTK 2.50, and a folder written
 * by the system's WebKitGTK 2.52 holds databases in a newer on-disk format
 * ("MetadataVersion 2"), which 2.50 refuses with "Unable to establish IDB
 * database file". Private browsing modes and full or corrupt profiles fail in
 * the same place.
 *
 * Now the database opens in memory instead (`fake-indexeddb`, loaded only on
 * this path), `storageFailure()` records why, and the app shell shows a banner:
 * the artist can paint, Save to a file and Export, and knows nothing is kept
 * after the app closes. The real database is not touched, so whatever it holds
 * is still there for a build that can read it.
 *
 * "Blocked" (another tab holds an older version open) is not a failure of the
 * database: callers handle it with their own message, and it never falls back.
 */
import { createSignal } from 'solid-js';

export interface StorageFailure {
  /** The first database that failed to open. */
  db: string;
  /** The browser's own error text, e.g. "Unable to establish IDB database file". */
  message: string;
}

const [failure, setFailure] = createSignal<StorageFailure | null>(null);

/** Set once any database had to fall back to memory this session. */
export const storageFailure = failure;

export interface OpenIdbOptions {
  /** Create stores / indexes; runs on a fresh or older database. */
  upgrade: (db: IDBDatabase) => void;
  /** The open is blocked by another tab: reject with this error, no fallback. */
  onBlocked?: () => Error;
  /**
   * Fall back to memory when the real open fails (default true). Off for
   * stores whose callers already keep a durable fallback of their own
   * (custom brush tips and fonts go to localStorage), where memory would be
   * worse: it is gone when the app closes.
   */
  memoryFallback?: boolean;
  /** Test seam: the real factory (defaults to `globalThis.indexedDB`). */
  factory?: IDBFactory | null;
  /** Test seam: the in-memory factory used on failure. */
  memoryFactory?: () => Promise<IDBFactory>;
}

class BlockedOpen extends Error {
  constructor(readonly cause: Error) {
    super(cause.message);
  }
}

let memory: Promise<IDBFactory> | null = null;
function defaultMemoryFactory(): Promise<IDBFactory> {
  memory ??= import('fake-indexeddb').then((m) => m.indexedDB as unknown as IDBFactory);
  return memory;
}

function openWith(
  factory: IDBFactory,
  name: string,
  version: number,
  opts: OpenIdbOptions,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(name, version);
    } catch (err) {
      // Some browsers throw synchronously when storage is disabled.
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    req.onupgradeneeded = () => opts.upgrade(req.result);
    if (opts.onBlocked) {
      const onBlocked = opts.onBlocked;
      req.onblocked = () => reject(new BlockedOpen(onBlocked()));
    }
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function messageOf(err: unknown): string {
  if (err instanceof Error || (typeof DOMException !== 'undefined' && err instanceof DOMException)) {
    return (err as Error).message || (err as Error).name;
  }
  return String(err);
}

export async function openIdb(name: string, version: number, opts: OpenIdbOptions): Promise<IDBDatabase> {
  const real = opts.factory !== undefined ? opts.factory : (globalThis.indexedDB ?? null);
  let reason: unknown = new Error('IndexedDB is not available');
  if (real) {
    try {
      return await openWith(real, name, version, opts);
    } catch (err) {
      if (err instanceof BlockedOpen) throw err.cause;
      if (opts.memoryFallback === false) throw err;
      reason = err;
    }
  }
  if (opts.memoryFallback === false) throw reason;
  console.error(`[storage] "${name}" could not be opened; using memory for this session`, reason);
  if (!failure()) setFailure({ db: name, message: messageOf(reason) });
  const fallback = await (opts.memoryFactory ?? defaultMemoryFactory)();
  return openWith(fallback, name, version, opts);
}

/** Test-only: forget a recorded failure. */
export function resetStorageFailureForTests(): void {
  setFailure(null);
}
