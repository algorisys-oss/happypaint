/**
 * image-icc — embed an ICC colour profile into an encoded PNG or JPEG blob,
 * the same patch-the-container approach as `image-dpi.ts` (pixel data is never
 * touched; on any parse surprise the original blob is returned unchanged).
 *
 *   PNG  → an `iCCP` chunk after IHDR: keyword + 0 + method 0 + zlib(profile).
 *          Any pre-existing `iCCP`/`sRGB` chunk is dropped (the spec forbids
 *          both, and ours is authoritative).
 *   JPEG → an APP2 segment after the JFIF APP0: "ICC_PROFILE\0" + seq/count
 *          (1/1 — our profiles are ~600 B, far under the 64 KB segment limit).
 *
 * The zlib stream uses stored (uncompressed) deflate blocks written by hand —
 * ~20 lines, zero dependencies, and always valid. Compressing a 600-byte
 * profile would save nothing worth an async CompressionStream round-trip.
 */

import { concat, pngChunk } from './image-dpi';
import { buildIccProfile, iccProfileName, type ExportColorSpace } from '../engine/color/icc';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Wrap `data` in a zlib stream of stored deflate blocks (RFC 1950/1951). */
function zlibStored(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])]; // zlib header, no compression preset
  for (let off = 0; off < data.length || off === 0; off += 0xffff) {
    const chunk = data.subarray(off, Math.min(off + 0xffff, data.length));
    const last = off + 0xffff >= data.length;
    parts.push(
      new Uint8Array([last ? 1 : 0, chunk.length & 0xff, chunk.length >> 8, ~chunk.length & 0xff, (~chunk.length >> 8) & 0xff]),
      chunk,
    );
    if (last) break;
  }
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  parts.push(new Uint8Array([(b >> 8) & 0xff, b & 0xff, (a >> 8) & 0xff, a & 0xff]));
  return concat(parts);
}

function setPngIcc(bytes: Uint8Array, profile: Uint8Array, name: string): Uint8Array {
  const keyword = name.slice(0, 79);
  const data = concat([
    new Uint8Array([...keyword].map((c) => c.charCodeAt(0) & 0x7f)),
    new Uint8Array([0, 0]), // null separator + compression method 0 (zlib)
    zlibStored(profile),
  ]);
  const iccp = pngChunk('iCCP', data);

  const out: Uint8Array[] = [bytes.subarray(0, 8)];
  let off = 8;
  while (off + 8 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(0);
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const total = 12 + len;
    if (type === 'iCCP' || type === 'sRGB') {
      off += total; // ours replaces any existing colour-space claim
      continue;
    }
    out.push(bytes.subarray(off, off + total));
    if (type === 'IHDR') out.push(iccp); // iCCP must precede PLTE/IDAT
    off += total;
  }
  return concat(out);
}

function setJpegIcc(bytes: Uint8Array, profile: Uint8Array): Uint8Array {
  const marker = enc('ICC_PROFILE\0');
  const payload = concat([marker, new Uint8Array([1, 1]), profile]);
  const seg = new Uint8Array(4 + payload.length);
  seg[0] = 0xff;
  seg[1] = 0xe2; // APP2
  seg[2] = ((payload.length + 2) >> 8) & 0xff;
  seg[3] = (payload.length + 2) & 0xff;
  seg.set(payload, 4);

  // Insert after the last leading APP0/APP1 segment (JFIF/Exif stay first).
  let off = 2;
  while (off + 4 <= bytes.length && bytes[off] === 0xff && (bytes[off + 1] === 0xe0 || bytes[off + 1] === 0xe1)) {
    off += 2 + ((bytes[off + 2] << 8) | bytes[off + 3]);
  }
  return concat([bytes.subarray(0, off), seg, bytes.subarray(off)]);
}

function enc(s: string): Uint8Array {
  return new Uint8Array([...s].map((c) => c.charCodeAt(0)));
}

/** Return a copy of `blob` (PNG or JPEG) tagged with the profile for `space`. */
export async function embedIcc(blob: Blob, space: ExportColorSpace = 'srgb'): Promise<Blob> {
  try {
    const profile = buildIccProfile(space);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (PNG_SIG.every((v, i) => bytes[i] === v)) {
      return new Blob([setPngIcc(bytes, profile, iccProfileName(space))], { type: 'image/png' });
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      return new Blob([setJpegIcc(bytes, profile)], { type: 'image/jpeg' });
    }
  } catch {
    // Metadata is best-effort — never block an export over it.
  }
  return blob;
}
