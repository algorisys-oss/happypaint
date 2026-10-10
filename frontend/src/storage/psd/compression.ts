import { PsdFormatError } from './bytes';

/**
 * compression — the four ways a PSD stores a channel: raw (0), RLE / PackBits
 * (1), ZIP (2) and ZIP with prediction (3). ZIP is a zlib stream; the
 * browser's `DecompressionStream('deflate')` reads it, so it is async.
 *
 * Every function works on one channel plane of `rows` rows, `rowBytes` bytes
 * each (width × bytes per sample). RLE row-length tables are 2 bytes per row
 * in PSD and 4 in PSB.
 */

export const Compression = {
  Raw: 0,
  Rle: 1,
  Zip: 2,
  ZipPredict: 3,
} as const;

/** Unpack one PackBits row into `out` at `at`; returns bytes consumed. */
function unpackRow(src: Uint8Array, start: number, end: number, out: Uint8Array, at: number, rowBytes: number): void {
  let i = start;
  let o = at;
  const stop = at + rowBytes;
  while (i < end && o < stop) {
    const n = src[i++];
    if (n < 128) {
      const count = n + 1;
      out.set(src.subarray(i, i + count), o);
      i += count;
      o += count;
    } else if (n > 128) {
      const count = 257 - n;
      out.fill(src[i++], o, o + count);
      o += count;
    }
    // 128 is a no-op.
  }
}

/**
 * RLE-decode `rows` rows. `data` starts with the row-length table (as stored
 * in a layer channel). Returns the plane and how many bytes it used.
 */
export function decodeRle(data: Uint8Array, rows: number, rowBytes: number, psb: boolean): Uint8Array {
  const out = new Uint8Array(rows * rowBytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const w = psb ? 4 : 2;
  let pos = rows * w;
  if (pos > data.byteLength) throw new PsdFormatError('RLE table runs past the channel');
  for (let r = 0; r < rows; r++) {
    const n = psb ? view.getUint32(r * 4) : view.getUint16(r * 2);
    unpackRow(data, pos, Math.min(pos + n, data.byteLength), out, r * rowBytes, rowBytes);
    pos += n;
  }
  return out;
}

/** PackBits-encode one row (Photoshop's flavour: runs of ≥ 3 repeat). */
function packRow(src: Uint8Array, out: number[]): void {
  let i = 0;
  const n = src.length;
  while (i < n) {
    // A repeat run?
    let run = 1;
    while (i + run < n && run < 128 && src[i + run] === src[i]) run++;
    if (run >= 3) {
      out.push(257 - run, src[i]);
      i += run;
      continue;
    }
    // A literal run, stopping before the next repeat of 3.
    const start = i;
    while (i < n && i - start < 128) {
      if (i + 2 < n && src[i] === src[i + 1] && src[i] === src[i + 2]) break;
      i++;
    }
    out.push(i - start - 1);
    for (let k = start; k < i; k++) out.push(src[k]);
  }
}

/** RLE-encode a plane: the row-length table, then the packed rows. */
export function encodeRle(plane: Uint8Array, rows: number, rowBytes: number, psb: boolean): Uint8Array {
  const packed: number[][] = [];
  let total = 0;
  for (let r = 0; r < rows; r++) {
    const out: number[] = [];
    packRow(plane.subarray(r * rowBytes, (r + 1) * rowBytes), out);
    packed.push(out);
    total += out.length;
  }
  const w = psb ? 4 : 2;
  const result = new Uint8Array(rows * w + total);
  const view = new DataView(result.buffer);
  let pos = rows * w;
  packed.forEach((row, r) => {
    if (psb) view.setUint32(r * 4, row.length);
    else view.setUint16(r * 2, row.length);
    result.set(row, pos);
    pos += row.length;
  });
  return result;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export const inflate = (data: Uint8Array): Promise<Uint8Array> => pipe(data, new DecompressionStream('deflate'));
export const deflate = (data: Uint8Array): Promise<Uint8Array> => pipe(data, new CompressionStream('deflate'));

/**
 * Undo ZIP prediction. 8-bit: each byte is a delta from the one to its left.
 * 16-bit: the same on big-endian 16-bit samples. 32-bit: each row is stored
 * byte-planar (all first bytes, then all second bytes, …) and delta-coded as
 * bytes; undo the delta, then interleave back to big-endian floats.
 */
export function unpredict(plane: Uint8Array, rows: number, width: number, depth: number): Uint8Array {
  if (depth === 8) {
    for (let r = 0; r < rows; r++) {
      const o = r * width;
      for (let x = 1; x < width; x++) plane[o + x] = (plane[o + x] + plane[o + x - 1]) & 0xff;
    }
    return plane;
  }
  if (depth === 16) {
    const view = new DataView(plane.buffer, plane.byteOffset, plane.byteLength);
    for (let r = 0; r < rows; r++) {
      const o = r * width * 2;
      for (let x = 1; x < width; x++) {
        const v = (view.getUint16(o + x * 2) + view.getUint16(o + (x - 1) * 2)) & 0xffff;
        view.setUint16(o + x * 2, v);
      }
    }
    return plane;
  }
  if (depth === 32) {
    const rowBytes = width * 4;
    const out = new Uint8Array(plane.length);
    for (let r = 0; r < rows; r++) {
      const o = r * rowBytes;
      for (let i = 1; i < rowBytes; i++) plane[o + i] = (plane[o + i] + plane[o + i - 1]) & 0xff;
      for (let x = 0; x < width; x++) {
        for (let b = 0; b < 4; b++) out[o + x * 4 + b] = plane[o + b * width + x];
      }
    }
    return out;
  }
  throw new PsdFormatError(`ZIP prediction at ${depth}-bit is not supported`);
}

/** The inverse of `unpredict` (writes a copy; the input is left alone). */
export function predict(src: Uint8Array, rows: number, width: number, depth: number): Uint8Array {
  const plane = src.slice();
  if (depth === 8) {
    for (let r = 0; r < rows; r++) {
      const o = r * width;
      for (let x = width - 1; x > 0; x--) plane[o + x] = (plane[o + x] - plane[o + x - 1]) & 0xff;
    }
    return plane;
  }
  if (depth === 16) {
    const view = new DataView(plane.buffer, plane.byteOffset, plane.byteLength);
    for (let r = 0; r < rows; r++) {
      const o = r * width * 2;
      for (let x = width - 1; x > 0; x--) {
        view.setUint16(o + x * 2, (view.getUint16(o + x * 2) - view.getUint16(o + (x - 1) * 2)) & 0xffff);
      }
    }
    return plane;
  }
  if (depth === 32) {
    const rowBytes = width * 4;
    const out = new Uint8Array(src.length);
    for (let r = 0; r < rows; r++) {
      const o = r * rowBytes;
      for (let x = 0; x < width; x++) {
        for (let b = 0; b < 4; b++) out[o + b * width + x] = src[o + x * 4 + b];
      }
      for (let i = rowBytes - 1; i > 0; i--) out[o + i] = (out[o + i] - out[o + i - 1]) & 0xff;
    }
    return out;
  }
  throw new PsdFormatError(`ZIP prediction at ${depth}-bit is not supported`);
}

/**
 * Decode one stored channel plane (`data` excludes the 2-byte compression
 * field) to raw big-endian samples, `rows × rowBytes` bytes.
 */
export async function decodePlane(
  compression: number,
  data: Uint8Array,
  rows: number,
  width: number,
  depth: number,
  psb: boolean,
): Promise<Uint8Array> {
  const rowBytes = depth === 1 ? Math.ceil(width / 8) : width * (depth / 8);
  const size = rows * rowBytes;
  switch (compression) {
    case Compression.Raw:
      if (data.byteLength < size) throw new PsdFormatError('Raw channel is shorter than its size');
      return data.slice(0, size);
    case Compression.Rle:
      return decodeRle(data, rows, rowBytes, psb);
    case Compression.Zip: {
      const out = await inflate(data);
      return out.byteLength >= size ? out.subarray(0, size) : padded(out, size);
    }
    case Compression.ZipPredict: {
      const out = await inflate(data);
      return unpredict(out.byteLength >= size ? out.slice(0, size) : padded(out, size), rows, width, depth);
    }
    default:
      throw new PsdFormatError(`Unknown compression ${compression}`);
  }
}

function padded(b: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  out.set(b.subarray(0, size));
  return out;
}
