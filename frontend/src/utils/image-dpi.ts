/**
 * image-dpi — embed a print resolution (DPI / pixels-per-inch) into an encoded
 * PNG or JPEG blob. The browser's `canvas.toBlob` writes no meaningful density,
 * so other apps (Photoshop's Image Size, print dialogs) assume 72. We patch the
 * metadata only — pixel data is never touched — so a 2048px @ 300 DPI export
 * prints at the right physical size.
 *
 *   PNG  → a `pHYs` chunk (pixels-per-metre, inserted after IHDR)
 *   JPEG → the JFIF APP0 density fields (units = dots-per-inch)
 *
 * Best-effort: on any parse surprise we return the original blob unchanged
 * rather than risk corrupting the file.
 */

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const METRES_PER_INCH = 0.0254;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** Build a complete PNG chunk: [len][type][data][crc(type+data)]. */
export function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function setPngDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  const ppm = Math.round(dpi / METRES_PER_INCH); // pixels per metre
  const data = new Uint8Array(9);
  const dv = new DataView(data.buffer);
  dv.setUint32(0, ppm); // pixels-per-unit, X
  dv.setUint32(4, ppm); // pixels-per-unit, Y
  data[8] = 1; // unit specifier: 1 = metre
  const phys = pngChunk('pHYs', data);

  const out: Uint8Array[] = [bytes.subarray(0, 8)]; // signature
  let off = 8;
  while (off + 8 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(0);
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const total = 12 + len;
    if (type === 'pHYs') {
      off += total; // drop any pre-existing density so ours is authoritative
      continue;
    }
    out.push(bytes.subarray(off, off + total));
    if (type === 'IHDR') out.push(phys); // pHYs must precede IDAT
    off += total;
  }
  return concat(out);
}

/** Locate the JFIF APP0 segment and patch its density to `dpi`, or insert one. */
function setJpegDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  const d = Math.max(1, Math.min(0xffff, Math.round(dpi)));
  let off = 2; // skip SOI (FF D8)
  while (off + 4 <= bytes.length && bytes[off] === 0xff) {
    const marker = bytes[off + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / start-of-scan: no more headers
    const len = (bytes[off + 2] << 8) | bytes[off + 3];
    const isJfif =
      marker === 0xe0 &&
      bytes[off + 4] === 0x4a && // J
      bytes[off + 5] === 0x46 && // F
      bytes[off + 6] === 0x49 && // I
      bytes[off + 7] === 0x46 && // F
      bytes[off + 8] === 0x00;
    if (isJfif) {
      const copy = bytes.slice();
      const u = off + 9 + 2; // segment + "JFIF\0" + version(2)
      copy[u] = 1; // density units: dots per inch
      copy[u + 1] = (d >> 8) & 0xff;
      copy[u + 2] = d & 0xff;
      copy[u + 3] = (d >> 8) & 0xff;
      copy[u + 4] = d & 0xff;
      return copy;
    }
    off += 2 + len;
  }
  // No JFIF APP0 (rare for canvas output) — splice a minimal one in after SOI.
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01,
    (d >> 8) & 0xff, d & 0xff, (d >> 8) & 0xff, d & 0xff, 0x00, 0x00,
  ]);
  return concat([bytes.subarray(0, 2), app0, bytes.subarray(2)]);
}

/** Return a copy of `blob` (PNG or JPEG) tagged with `dpi`; original on failure. */
export async function embedDpi(blob: Blob, dpi: number): Promise<Blob> {
  if (!(dpi > 0)) return blob;
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (PNG_SIG.every((v, i) => bytes[i] === v)) {
      return new Blob([setPngDpi(bytes, dpi)], { type: 'image/png' });
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      return new Blob([setJpegDpi(bytes, dpi)], { type: 'image/jpeg' });
    }
  } catch {
    // Metadata is best-effort — never block an export over it.
  }
  return blob;
}
