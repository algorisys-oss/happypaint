/**
 * netpbm — decoder for the Netpbm family (`.ppm` / `.pgm` / `.pbm` / `.pnm`).
 *
 * Browsers don't decode these natively (no `createImageBitmap` support), so the
 * gallery's "Open file" path runs the bytes through here and hands the result to
 * {@link createDocumentFromImage} as a PNG. All six classic magics are handled:
 *
 * | magic | kind     | encoding |
 * |-------|----------|----------|
 * | `P1`  | bitmap   | ASCII    |
 * | `P2`  | graymap  | ASCII    |
 * | `P3`  | pixmap   | ASCII    |
 * | `P4`  | bitmap   | binary (row-packed bits, 1 = black) |
 * | `P5`  | graymap  | binary   |
 * | `P6`  | pixmap   | binary   |
 *
 * `maxval` up to 65535 is supported (16-bit big-endian samples, scaled to 8-bit).
 * Comments (`# …` to end of line) may appear anywhere in the header. Files that
 * concatenate several images are read as their first image only.
 */

/** Extensions we accept as Netpbm. `.pnm` is the family-generic one. */
export const NETPBM_EXTS = ['.ppm', '.pgm', '.pbm', '.pnm'] as const;

/** Does this filename look like a Netpbm image? */
export function isNetpbmName(name: string): boolean {
  return /\.(ppm|pgm|pbm|pnm)$/i.test(name);
}

const isSpace = (c: number): boolean => c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12;

/** Cursor over the header: skips whitespace + `#` comments, reads one token. */
class HeaderReader {
  pos = 0;
  constructor(private readonly bytes: Uint8Array) {}

  /** Next non-comment token, or `null` at end of data. */
  token(): string | null {
    const b = this.bytes;
    while (this.pos < b.length) {
      const c = b[this.pos];
      if (isSpace(c)) {
        this.pos++;
      } else if (c === 35 /* # */) {
        while (this.pos < b.length && b[this.pos] !== 10) this.pos++;
      } else {
        break;
      }
    }
    if (this.pos >= b.length) return null;
    const start = this.pos;
    while (this.pos < b.length && !isSpace(b[this.pos]) && b[this.pos] !== 35) this.pos++;
    return String.fromCharCode(...b.subarray(start, this.pos));
  }

  /** Next token parsed as a non-negative integer. */
  int(what: string): number {
    const t = this.token();
    const n = t === null ? NaN : Number(t);
    if (!Number.isInteger(n) || n < 0) throw new Error(`bad ${what} in Netpbm header`);
    return n;
  }
}

/** A decoded image: RGBA8, straight (non-premultiplied) alpha, always opaque. */
export interface NetpbmImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Guard against a corrupt/hostile header claiming an absurd canvas. */
const MAX_PIXELS = 64 * 1024 * 1024;

/**
 * Decode a Netpbm buffer to RGBA. Throws a human-readable `Error` on anything
 * malformed — callers surface it as "Couldn't open file: …".
 */
export function decodeNetpbm(buffer: ArrayBuffer): NetpbmImage {
  const bytes = new Uint8Array(buffer);
  const h = new HeaderReader(bytes);
  const magic = h.token();
  if (!magic || !/^P[1-6]$/.test(magic)) throw new Error('not a Netpbm image (bad magic)');
  const kind = Number(magic[1]);
  const width = h.int('width');
  const height = h.int('height');
  if (width === 0 || height === 0) throw new Error('Netpbm image has zero size');
  if (width * height > MAX_PIXELS) throw new Error('Netpbm image is too large');
  // P1/P4 (bitmaps) carry no maxval — every sample is a single bit.
  const maxval = kind === 1 || kind === 4 ? 1 : h.int('maxval');
  if (maxval < 1 || maxval > 65535) throw new Error(`unsupported Netpbm maxval ${maxval}`);

  const channels = kind === 3 || kind === 6 ? 3 : 1;
  const out = new Uint8ClampedArray(width * height * 4);
  const binary = kind >= 4;

  if (binary) {
    // Exactly one whitespace character separates the header from the raster.
    let p = h.pos;
    if (p < bytes.length && isSpace(bytes[p])) p++;
    if (kind === 4) {
      readPackedBits(bytes, p, width, height, out);
    } else {
      readBinarySamples(bytes, p, width, height, channels, maxval, out);
    }
  } else {
    readAsciiSamples(h, width, height, channels, maxval, kind === 1, out);
  }

  return { width, height, data: out };
}

/** P4: one bit per pixel, rows padded to a byte boundary, 1 = black. */
function readPackedBits(
  bytes: Uint8Array, start: number, width: number, height: number, out: Uint8ClampedArray,
): void {
  const rowBytes = (width + 7) >> 3;
  if (bytes.length - start < rowBytes * height) throw new Error('Netpbm data is truncated');
  for (let y = 0; y < height; y++) {
    const row = start + y * rowBytes;
    for (let x = 0; x < width; x++) {
      const bit = (bytes[row + (x >> 3)] >> (7 - (x & 7))) & 1;
      const v = bit ? 0 : 255;
      const i = (y * width + x) * 4;
      out[i] = out[i + 1] = out[i + 2] = v;
      out[i + 3] = 255;
    }
  }
}

/** P5/P6: raw samples, 8- or 16-bit big-endian, scaled to 8-bit. */
function readBinarySamples(
  bytes: Uint8Array, start: number, width: number, height: number,
  channels: number, maxval: number, out: Uint8ClampedArray,
): void {
  const wide = maxval > 255;
  const need = width * height * channels * (wide ? 2 : 1);
  if (bytes.length - start < need) throw new Error('Netpbm data is truncated');
  const scale = 255 / maxval;
  let p = start;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    for (let c = 0; c < channels; c++) {
      const raw = wide ? (bytes[p] << 8) | bytes[p + 1] : bytes[p];
      p += wide ? 2 : 1;
      out[o + c] = raw * scale;
    }
    if (channels === 1) out[o + 1] = out[o + 2] = out[o];
    out[o + 3] = 255;
  }
}

/** P1/P2/P3: whitespace-separated decimal samples (P1 bits: 1 = black). */
function readAsciiSamples(
  h: HeaderReader, width: number, height: number,
  channels: number, maxval: number, bitmap: boolean, out: Uint8ClampedArray,
): void {
  const scale = 255 / maxval;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    for (let c = 0; c < channels; c++) {
      const t = h.token();
      if (t === null) throw new Error('Netpbm data is truncated');
      const n = Number(t);
      if (!Number.isFinite(n)) throw new Error('bad sample in Netpbm data');
      out[o + c] = bitmap ? (n ? 0 : 255) : n * scale;
    }
    if (channels === 1) out[o + 1] = out[o + 2] = out[o];
    out[o + 3] = 255;
  }
}

/** Decode a Netpbm buffer straight to an ImageBitmap (for insert-as-layer). */
export async function netpbmToBitmap(buffer: ArrayBuffer): Promise<ImageBitmap> {
  const img = decodeNetpbm(buffer);
  return createImageBitmap(new ImageData(img.data, img.width, img.height));
}

/** MIME type browsers/OSes use for `.ppm` (only meaningful to the save picker). */
export const PPM_MIME = 'image/x-portable-pixmap';

/**
 * Encode RGBA bytes as a `.ppm` (P6 binary, or P3 ASCII when `ascii`). PPM has
 * **no alpha**, so callers flatten onto white first — the encoder just drops the
 * A channel. maxval is 255; the ASCII form wraps at ~70 columns per the spec.
 */
export function encodePpm(
  rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, ascii = false,
): Blob {
  const header = `P${ascii ? 3 : 6}\n${width} ${height}\n255\n`;
  if (!ascii) {
    const body = new Uint8Array(width * height * 3);
    for (let i = 0, o = 0; o < body.length; i += 4, o += 3) {
      body[o] = rgba[i];
      body[o + 1] = rgba[i + 1];
      body[o + 2] = rgba[i + 2];
    }
    return new Blob([new TextEncoder().encode(header), body], { type: PPM_MIME });
  }
  // ASCII: one pixel ("r g b") per group, ≤70 chars a line as the spec asks.
  const parts: string[] = [header];
  let line = '';
  for (let i = 0; i < width * height * 4; i += 4) {
    const px = `${rgba[i]} ${rgba[i + 1]} ${rgba[i + 2]}`;
    if (line.length + px.length + 1 > 70) {
      parts.push(line + '\n');
      line = '';
    }
    line += (line ? ' ' : '') + px;
  }
  if (line) parts.push(line + '\n');
  return new Blob(parts, { type: PPM_MIME });
}

/** Decode a Netpbm file and re-encode it as a PNG Blob the rest of the app can load. */
export async function netpbmToPngBlob(buffer: ArrayBuffer): Promise<Blob> {
  const img = decodeNetpbm(buffer);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'),
  );
}
