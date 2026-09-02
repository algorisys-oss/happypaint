/**
 * `.happypaint-book` — a chapter as a single file (docs/manga-spec.md P5).
 *
 * **A real ZIP**, not a new container format, holding one ordinary
 * `.happypaint` file per page plus a `book.json` manifest. That is a deliberate
 * choice over inventing a fourth binary layout: unzip a book with anything and
 * you get your pages back as files the app already opens, which is the property
 * that matters when the format outlives the app that wrote it.
 *
 * Entries are **STORED, not deflated**. A `.happypaint` file is already almost
 * entirely PNG chunks and a deflated manifest, so a second compression pass
 * costs time to save perhaps a percent. Only `book.json` is small enough for it
 * not to matter, and it is stored too for uniformity.
 *
 * Zip64 is not written, so a book is capped at 4 GB with fewer than 65 535
 * pages. Both are far beyond a chapter.
 */

export interface BookManifest {
  /** Format version of book.json itself. */
  version: 1;
  name: string;
  layout: 'pages' | 'strip';
  readingDirection?: 'ltr' | 'rtl';
  startsOn?: 'left' | 'right';
  /** Page filenames within the zip, in reading order. */
  pages: { file: string; name: string }[];
  appVersion: string;
}

const MANIFEST = 'book.json';

/** File extension for a packed book. */
export const BOOK_EXT = '.happypaint-book';

/* --- CRC32 (the one thing a zip needs that the platform does not provide) --- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ------------------------------- writing -------------------------------- */

interface Entry {
  name: Uint8Array;
  data: Uint8Array;
  crc: number;
  offset: number;
}

function u32(view: DataView, at: number, v: number): void {
  view.setUint32(at, v, true);
}

function localHeader(e: Entry): Uint8Array {
  const buf = new Uint8Array(30 + e.name.length);
  const v = new DataView(buf.buffer);
  u32(v, 0, 0x04034b50);
  v.setUint16(4, 20, true); // version needed
  v.setUint16(6, 0, true); // flags
  v.setUint16(8, 0, true); // method 0 = stored
  v.setUint16(10, 0, true); // time
  v.setUint16(12, 0, true); // date
  u32(v, 14, e.crc);
  u32(v, 18, e.data.length);
  u32(v, 22, e.data.length);
  v.setUint16(26, e.name.length, true);
  v.setUint16(28, 0, true); // extra len
  buf.set(e.name, 30);
  return buf;
}

function centralHeader(e: Entry): Uint8Array {
  const buf = new Uint8Array(46 + e.name.length);
  const v = new DataView(buf.buffer);
  u32(v, 0, 0x02014b50);
  v.setUint16(4, 20, true); // version made by
  v.setUint16(6, 20, true); // version needed
  v.setUint16(8, 0, true);
  v.setUint16(10, 0, true); // stored
  v.setUint16(12, 0, true);
  v.setUint16(14, 0, true);
  u32(v, 16, e.crc);
  u32(v, 20, e.data.length);
  u32(v, 24, e.data.length);
  v.setUint16(28, e.name.length, true);
  v.setUint16(30, 0, true);
  v.setUint16(32, 0, true);
  v.setUint16(34, 0, true);
  v.setUint16(36, 0, true);
  u32(v, 38, 0);
  u32(v, 42, e.offset);
  buf.set(e.name, 46);
  return buf;
}

/** Build a ZIP from named byte payloads, stored (uncompressed). */
export function zipStore(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const entries: Entry[] = [];
  let offset = 0;
  for (const f of files) {
    const e: Entry = { name: enc.encode(f.name), data: f.data, crc: crc32(f.data), offset };
    const head = localHeader(e);
    parts.push(head, e.data);
    offset += head.length + e.data.length;
    entries.push(e);
  }
  const centralStart = offset;
  let centralLen = 0;
  for (const e of entries) {
    const c = centralHeader(e);
    parts.push(c);
    centralLen += c.length;
  }
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  u32(v, 0, 0x06054b50);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  u32(v, 12, centralLen);
  u32(v, 16, centralStart);
  parts.push(end);
  return new Blob(parts as BlobPart[], { type: 'application/zip' });
}

/* ------------------------------- reading -------------------------------- */

/**
 * Read a stored-entry ZIP back to named payloads.
 *
 * Walks the **central directory** rather than scanning local headers, because
 * only the central directory is authoritative about what a zip contains — a
 * local header can be present for an entry that was later removed.
 */
export function unzipStore(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record is last, but a comment can follow it,
  // so scan backwards for its signature.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip file (no end-of-central-directory record)');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt zip central directory');
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error(`Unsupported compression in "${name}" — expected stored`);
    // The local header's own name/extra lengths decide where the data starts;
    // the central directory's extra field is a different length from the local
    // one more often than not.
    const lNameLen = v.getUint16(local + 26, true);
    const lExtraLen = v.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    out.set(name, bytes.subarray(start, start + size));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Filename for a page inside a book, zero-padded so it sorts in reading order. */
export function pageFileName(index: number, name: string): string {
  const safe = name.replace(/[^\w\- ]+/g, '').trim() || 'Page';
  return `pages/${String(index + 1).padStart(4, '0')} ${safe}.happypaint`;
}

/** Pack a book: one `.happypaint` per page plus the manifest. */
export async function encodeBook(
  manifest: Omit<BookManifest, 'version'>,
  pages: Blob[],
): Promise<Blob> {
  const files: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < pages.length; i++) {
    files.push({
      name: manifest.pages[i].file,
      data: new Uint8Array(await pages[i].arrayBuffer()),
    });
  }
  const json = JSON.stringify({ version: 1, ...manifest } satisfies BookManifest, null, 2);
  // The manifest goes LAST so a reader that streams still sees every page it
  // describes, and first-in-central-directory order is not relied on.
  files.push({ name: MANIFEST, data: new TextEncoder().encode(json) });
  return zipStore(files);
}

/** Unpack a book into its manifest and page blobs, in reading order. */
export async function decodeBook(
  file: Blob,
): Promise<{ manifest: BookManifest; pages: Blob[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = unzipStore(bytes);
  const raw = entries.get(MANIFEST);
  if (!raw) throw new Error('Not a happypaint book (no book.json)');
  const manifest = JSON.parse(new TextDecoder().decode(raw)) as BookManifest;
  if (!Array.isArray(manifest.pages)) throw new Error('Corrupt book manifest');
  const pages = manifest.pages.map((p) => {
    const data = entries.get(p.file);
    if (!data) throw new Error(`Book is missing page "${p.file}"`);
    return new Blob([data as BlobPart]);
  });
  return { manifest, pages };
}
