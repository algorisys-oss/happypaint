/**
 * Minimal zip reader for brush-file import (Procreate `.brush`/`.brushset` are
 * zips). Zero-dep: DataView for the directory structures + native
 * `DecompressionStream('deflate-raw')` for compressed entries — the same
 * primitives `.happypaint` already uses. Supports `stored` (0) and `deflate`
 * (8) entries, which covers these formats in practice. No zip64 (brush files
 * are far below 4 GB).
 */

export interface ZipEntry {
  name: string;
  /** Uncompressed entry bytes (decoded lazily). */
  data(): Promise<Uint8Array>;
}

const EOCD_SIG = 0x06054b50; // end of central directory
const CDIR_SIG = 0x02014b50; // central directory file header
const LOCAL_SIG = 0x04034b50; // local file header

// ── Writer (for .happybrush export) ─────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Build a zip from entries, stored (uncompressed) — the payloads are PNGs
 * and small JSON, so deflate would buy nothing and stored keeps every other
 * tool able to open the archive.
 */
export function writeZip(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const nameB = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + nameB.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, LOCAL_SIG, true);
    dv.setUint16(4, 20, true); // version needed
    dv.setUint32(14, crc, true);
    dv.setUint32(18, f.data.length, true); // compressed (stored)
    dv.setUint32(22, f.data.length, true); // uncompressed
    dv.setUint16(26, nameB.length, true);
    local.set(nameB, 30);
    chunks.push(local, f.data);

    const cd = new Uint8Array(46 + nameB.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, CDIR_SIG, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, f.data.length, true);
    cdv.setUint32(24, f.data.length, true);
    cdv.setUint16(28, nameB.length, true);
    cdv.setUint32(42, offset, true);
    cd.set(nameB, 46);
    central.push(cd);
    offset += local.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, eocd], { type: 'application/zip' });
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Parse a zip's central directory into lazily-decoded entries (dirs skipped). */
export function readZip(bytes: Uint8Array): ZipEntry[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // EOCD is at the end, preceded by an up-to-64K comment — scan backwards.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip: end-of-central-directory not found');

  const count = dv.getUint16(eocd + 10, true);
  const cdirOffset = dv.getUint32(eocd + 16, true);
  const utf8 = new TextDecoder();

  const entries: ZipEntry[] = [];
  let p = cdirOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== CDIR_SIG) break;
    const method = dv.getUint16(p + 10, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue; // directory entry
    entries.push({
      name,
      data: async () => {
        // The local header's own name/extra lengths can differ from the
        // central directory's — trust the local header for the data offset.
        if (dv.getUint32(localOffset, true) !== LOCAL_SIG) {
          throw new Error(`zip: bad local header for ${name}`);
        }
        const lNameLen = dv.getUint16(localOffset + 26, true);
        const lExtraLen = dv.getUint16(localOffset + 28, true);
        const start = localOffset + 30 + lNameLen + lExtraLen;
        const raw = bytes.subarray(start, start + compressedSize);
        if (method === 0) return raw.slice();
        if (method === 8) return inflateRaw(raw);
        throw new Error(`zip: unsupported compression method ${method} (${name})`);
      },
    });
  }
  return entries;
}
