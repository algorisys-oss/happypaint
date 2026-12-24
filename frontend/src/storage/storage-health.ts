/**
 * storage-health — keep the drawings' browser storage from being cleared, and
 * say when it is filling up (2026-12-24, after an artist's 16-bit drawings
 * lost layers).
 *
 * Drawings live in IndexedDB. Without `navigator.storage.persist()` that
 * storage is "best-effort": when the disk runs low, Chromium (and the desktop
 * app's WebView2) may delete the whole site's data to make room. With it, the
 * browser keeps it until the user clears it. The allowance itself is large
 * (Chromium: up to ~60% of the disk per site) but shrinks as the disk fills,
 * and a big 16-bit drawing can take a gigabyte.
 *
 * `checkStorage` reads `navigator.storage.estimate()`; the last reading goes
 * into the diagnostic report, and a save near the limit gets a warning.
 */

export interface StorageReading {
  /** Bytes this site stores. */
  usage: number;
  /** Bytes it may store. */
  quota: number;
  /** null = this browser cannot say. */
  persisted: boolean | null;
  at: number;
}

/** Warn from here on (fraction of the allowance). */
export const STORAGE_WARN = 0.8;
/** The next save may fail. */
export const STORAGE_FULL = 0.95;

type StorageManagerLike = {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
};

const manager = (): StorageManagerLike | undefined =>
  typeof navigator !== 'undefined' ? (navigator as { storage?: StorageManagerLike }).storage : undefined;

let last: StorageReading | null = null;
let persistAsked: Promise<boolean | null> | null = null;

/** The last reading, or null before the first. */
export const lastStorageReading = (): StorageReading | null => last;

/**
 * Ask once per session for persistent storage. Chromium decides without a
 * prompt (usually yes for an installed app or a site in use); Safari may say
 * no, which changes nothing. Never throws.
 */
export function requestPersistentStorage(): Promise<boolean | null> {
  persistAsked ??= (async () => {
    const m = manager();
    try {
      if (m?.persisted && (await m.persisted())) return true;
      if (m?.persist) return await m.persist();
    } catch (e) {
      console.warn('[storage] persist request failed:', e);
    }
    return null;
  })();
  return persistAsked;
}

/** Read how full storage is. null when the browser cannot say. Never throws. */
export async function checkStorage(): Promise<StorageReading | null> {
  const m = manager();
  if (!m?.estimate) return null;
  try {
    const e = await m.estimate();
    let persisted: boolean | null = null;
    try {
      persisted = m.persisted ? await m.persisted() : null;
    } catch {
      persisted = null;
    }
    if (!e.quota) return null;
    last = { usage: e.usage ?? 0, quota: e.quota, persisted, at: Date.now() };
    return last;
  } catch (err) {
    console.warn('[storage] estimate failed:', err);
    return null;
  }
}

/** "3.2 GB" */
export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${n} B`;
}

export type StorageLevel = 'ok' | 'warn' | 'full';

export function storageLevel(r: StorageReading): StorageLevel {
  const f = r.usage / r.quota;
  return f >= STORAGE_FULL ? 'full' : f >= STORAGE_WARN ? 'warn' : 'ok';
}

/** One line for the report and Settings. */
export function describeStorage(r: StorageReading): string {
  const pct = Math.round((r.usage / r.quota) * 100);
  const kept = r.persisted === true ? 'persistent' : r.persisted === false ? 'not persistent — may be cleared when the disk runs low' : 'persistence unknown';
  return `${formatBytes(r.usage)} of ${formatBytes(r.quota)} (${pct}%) · ${kept}`;
}

/** The warning for a level, or null for 'ok'. */
export function storageWarning(level: StorageLevel): string | null {
  if (level === 'full') return 'Storage is almost full — the next save may fail. Save to a file (File ▸ Save) and delete drawings you no longer need.';
  if (level === 'warn') return 'Storage is getting full — consider saving older drawings to files and deleting them from the gallery.';
  return null;
}

/** Warn once per level per session: a warning on every autosave would nag. */
const warned = new Set<StorageLevel>();
export function warningOnce(r: StorageReading): string | null {
  const level = storageLevel(r);
  if (level === 'ok' || warned.has(level)) return null;
  warned.add(level);
  if (level === 'full') warned.add('warn');
  return storageWarning(level);
}
