/**
 * idb-bytes — store Blobs as plain bytes where the browser cannot store Blobs
 * in IndexedDB (v0.255.5).
 *
 * WebKit can fail every write that holds a Blob with "UnknownError: Error
 * preparing Blob/File data to be stored in object store" — open for private
 * browsing (WebKit bug 268037) and seen across iOS releases (188438). Every
 * iOS browser is WebKit, so Chrome on an iPad hit it: 24 autosaves failed in
 * eight minutes (artist report, 2026-12-24) and the drawing was not kept.
 *
 * Blobs stay the normal form: a Blob read back from IndexedDB is not loaded
 * into memory until it is used, which matters on an iPad. Only after the
 * browser has refused a Blob does the app switch to bytes — `{ __hpBytes,
 * type }` in place of each Blob, an ArrayBuffer that every engine stores — and
 * remember the switch for this browser. Reads accept both forms, so drawings
 * saved either way open, and switching never strands one.
 */

const FLAG = 'happypaint-idb-bytes';

/** A Blob as stored in bytes mode. */
export interface PackedBlob {
  __hpBytes: ArrayBuffer;
  type: string;
}

let bytesMode = readFlag();

function readFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

/** True once this browser has been found unable to store Blobs. */
export function idbBytesMode(): boolean {
  return bytesMode;
}

/** Store bytes from now on (and in later sessions of this browser). */
export function enableIdbBytesMode(): void {
  bytesMode = true;
  try {
    localStorage.setItem(FLAG, '1');
  } catch {
    // Private mode may refuse localStorage too: bytes mode then lasts the session.
  }
}

/** Test hook: back to Blobs. */
export function resetIdbBytesMode(): void {
  bytesMode = false;
  try {
    localStorage.removeItem(FLAG);
  } catch {
    /* ignore */
  }
}

/**
 * Is this the browser refusing to store a Blob? WebKit's UnknownError
 * ("Error preparing Blob/File data…"), and the older iOS DataCloneError
 * ("BlobURLs are not yet supported").
 */
export function isBlobStoreError(e: unknown): boolean {
  const err = e as { name?: string; message?: string } | null;
  if (!err) return false;
  const msg = err.message ?? '';
  return (
    (err.name === 'UnknownError' && /blob|file/i.test(msg)) ||
    (err.name === 'DataCloneError' && /blob/i.test(msg))
  );
}

/** A stored Blob's size, in either form. */
export function storedBlobSize(b: Blob | PackedBlob): number {
  return b instanceof Blob ? b.size : b.__hpBytes.byteLength;
}

function isPacked(v: unknown): v is PackedBlob {
  return !!v && typeof v === 'object' && (v as PackedBlob).__hpBytes instanceof ArrayBuffer;
}

function isPlain(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== 'object') return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

/**
 * Bytes already read for a Blob: an autosave writes every tile again, and
 * most are the same Blobs as last time, so each is read only once.
 */
const packedOf = new WeakMap<Blob, ArrayBuffer>();

/**
 * A copy of `value` with every Blob (in plain objects and arrays, at any
 * depth) replaced by its bytes. Anything else is kept as is; the input is not
 * changed. Async because a Blob's bytes are read asynchronously — call it
 * before opening the transaction, which would commit on the first await.
 */
export async function packBlobs<T>(value: T): Promise<T> {
  const pending: Promise<void>[] = [];
  const walk = (v: unknown): unknown => {
    if (v instanceof Blob) {
      const out: PackedBlob = { __hpBytes: new ArrayBuffer(0), type: v.type };
      const known = packedOf.get(v);
      if (known) out.__hpBytes = known;
      else
        pending.push(
          v.arrayBuffer().then((buf) => {
            packedOf.set(v, buf);
            out.__hpBytes = buf;
          }),
        );
      return out;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (isPlain(v) && !isPacked(v)) {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(v)) o[k] = walk(v[k]);
      return o;
    }
    return v;
  };
  const out = walk(value) as T;
  await Promise.all(pending);
  return out;
}

/** The reverse of `packBlobs`: every packed Blob back to a Blob. A value with
 *  none comes back unchanged (the same object). */
export function unpackBlobs<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (isPacked(v)) {
      const b = new Blob([v.__hpBytes], { type: v.type });
      packedOf.set(b, v.__hpBytes);
      return b;
    }
    if (Array.isArray(v)) {
      let changed = false;
      const out = v.map((x) => {
        const y = walk(x);
        if (y !== x) changed = true;
        return y;
      });
      return changed ? out : v;
    }
    if (isPlain(v)) {
      let changed = false;
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(v)) {
        o[k] = walk(v[k]);
        if (o[k] !== v[k]) changed = true;
      }
      return changed ? o : v;
    }
    return v;
  };
  return walk(value) as T;
}

/**
 * Run a write in the current mode; if the browser refuses its Blobs, switch
 * to bytes and run it once more. `write(pack)` gets the function to prepare
 * each value with (identity in Blob mode).
 */
export async function withBlobFallback<R>(write: (prep: <T>(v: T) => Promise<T>) => Promise<R>): Promise<R> {
  const prep = <T>(v: T): Promise<T> => (bytesMode ? packBlobs(v) : Promise.resolve(v));
  try {
    return await write(prep);
  } catch (e) {
    if (bytesMode || !isBlobStoreError(e)) throw e;
    console.warn('[db] this browser cannot store Blobs in IndexedDB; storing bytes from now on', e);
    enableIdbBytesMode();
    return await write(prep);
  }
}
