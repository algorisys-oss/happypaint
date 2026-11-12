/**
 * tile-float — the lossless pixel encoding for 16- and 32-bit float drawings
 * (review F07, v0.207.0).
 *
 * A float drawing's layers live on the GPU as RGBA16F / RGBA32F, premultiplied
 * and scene-linear. PNG holds 8 bits per channel, so saving through PNG (as
 * every version before this one did) collapsed nearby values together and
 * clipped anything brighter than white. This keeps exactly what the GPU holds:
 *
 *   header (16 bytes, little-endian)
 *     0  'HPFT'             magic
 *     4  u8   format        1 = f16 (half), 2 = f32
 *     5  u8×3 reserved      0
 *     8  u32  width
 *     12 u32  height
 *   body: deflate-raw of the samples (RGBA, rows as the GPU reads them), as
 *         little-endian bytes split into byte planes (all low bytes, then the
 *         next, …) with each byte stored as the difference from the one
 *         before. Planes put the slowly-varying exponent bytes together, and
 *         the difference turns smooth paint into runs of small numbers —
 *         together about 20% smaller than deflating the samples as they are.
 *
 * Half floats read back from an RGBA16F texture as float32 values that are
 * exactly representable in half precision, so f16 is exact for 16-bit
 * drawings; f32 is exact for 32-bit ones. Masks stay 8-bit PNG (coverage).
 */

export type FloatTileFormat = 'f16' | 'f32';

const MAGIC = [0x48, 0x50, 0x46, 0x54]; // 'HPFT'
const HEADER = 16;
/** Largest side accepted on decode (the container's canvas limit). */
const MAX_SIDE = 32768;
/** Largest decoded body accepted (an overflow strip can be big; 1 GiB). */
const MAX_BODY = 1 << 30;

export const FLOAT_TILE_MIME = 'application/x-happypaint-float-tile';

export class FloatTileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FloatTileError';
  }
}

// ── half ⇄ single ──────────────────────────────────────────────────────────

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** float32 → IEEE half bits, round to nearest even (NaN/±Inf kept). */
export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0); // Inf / NaN
  const e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00; // overflow → Inf
  if (e <= 0) {
    // Subnormal half (or zero).
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    let h = mant >>> shift;
    const rem = mant & ((1 << shift) - 1);
    const half = 1 << (shift - 1);
    if (rem > half || (rem === half && h & 1)) h++;
    return sign | h;
  }
  let h = sign | (e << 10) | (mant >>> 13);
  const rem = mant & 0x1fff;
  if (rem > 0x1000 || (rem === 0x1000 && h & 1)) h++; // may carry into the exponent: correct
  return h;
}

/** IEEE half bits → float32. */
export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * mant * 2 ** -24;
  if (exp === 0x1f) return mant ? NaN : sign * Infinity;
  return sign * (1 + mant / 1024) * 2 ** (exp - 15);
}

// ── byte planes + delta ────────────────────────────────────────────────────

function toPlanes(bytes: Uint8Array, width: number): Uint8Array {
  const n = bytes.length / width;
  const out = new Uint8Array(bytes.length);
  let prev = 0;
  let o = 0;
  for (let k = 0; k < width; k++) {
    for (let i = 0; i < n; i++) {
      const b = bytes[i * width + k];
      out[o++] = (b - prev) & 0xff;
      prev = b;
    }
  }
  return out;
}

function fromPlanes(planes: Uint8Array, width: number): Uint8Array {
  const n = planes.length / width;
  const out = new Uint8Array(planes.length);
  let prev = 0;
  let o = 0;
  for (let k = 0; k < width; k++) {
    for (let i = 0; i < n; i++) {
      prev = (prev + planes[o++]) & 0xff;
      out[i * width + k] = prev;
    }
  }
  return out;
}

async function pump(input: Uint8Array, stream: CompressionStream | DecompressionStream, max: number): Promise<Uint8Array> {
  const reader = new Blob([input]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new FloatTileError('float tile unpacks past its stated size');
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

// ── encode / decode ────────────────────────────────────────────────────────

/** Encode `width×height` RGBA float samples (exactly as read back). */
export async function encodeFloatTile(
  px: Float32Array,
  width: number,
  height: number,
  format: FloatTileFormat,
): Promise<Blob> {
  if (px.length !== width * height * 4) throw new FloatTileError('float tile size mismatch');
  let bytes: Uint8Array;
  if (format === 'f16') {
    const h = new Uint16Array(px.length);
    for (let i = 0; i < px.length; i++) h[i] = toHalf(px[i]);
    bytes = new Uint8Array(h.buffer);
  } else {
    bytes = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
  }
  const body = await pump(toPlanes(bytes, format === 'f16' ? 2 : 4), new CompressionStream('deflate-raw'), Infinity);
  const head = new Uint8Array(HEADER);
  head.set(MAGIC, 0);
  head[4] = format === 'f16' ? 1 : 2;
  const dv = new DataView(head.buffer);
  dv.setUint32(8, width, true);
  dv.setUint32(12, height, true);
  return new Blob([head, body], { type: FLOAT_TILE_MIME });
}

/** The size stated in a float tile's header, without decoding; null if not one. */
export async function floatTileSize(blob: Blob): Promise<{ width: number; height: number; format: FloatTileFormat } | null> {
  const head = new Uint8Array(await blob.slice(0, HEADER).arrayBuffer());
  return parseHeader(head);
}

function parseHeader(head: Uint8Array): { width: number; height: number; format: FloatTileFormat } | null {
  if (head.length < HEADER || MAGIC.some((b, i) => head[i] !== b)) return null;
  const format = head[4] === 1 ? 'f16' : head[4] === 2 ? 'f32' : null;
  if (!format) return null;
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return { width: dv.getUint32(8, true), height: dv.getUint32(12, true), format };
}

/**
 * Decode a float tile back to its RGBA samples: float32, or — with `halves`
 * and an f16 tile — the raw half bits, half the memory, for a half-float
 * texture to take as they are.
 */
export async function decodeFloatTile(
  blob: Blob,
  opts?: { halves?: false },
): Promise<{ width: number; height: number; format: FloatTileFormat; pixels: Float32Array }>;
export async function decodeFloatTile(
  blob: Blob,
  opts: { halves: true },
): Promise<{ width: number; height: number; format: FloatTileFormat; pixels: Float32Array | Uint16Array }>;
export async function decodeFloatTile(
  blob: Blob,
  opts: { halves?: boolean } = {},
): Promise<{ width: number; height: number; format: FloatTileFormat; pixels: Float32Array | Uint16Array }> {
  const all = new Uint8Array(await blob.arrayBuffer());
  const h = parseHeader(all.subarray(0, HEADER));
  if (!h) throw new FloatTileError('not a float tile');
  const { width, height, format } = h;
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) throw new FloatTileError('float tile size out of range');
  const bps = format === 'f16' ? 2 : 4;
  const expect = width * height * 4 * bps;
  if (expect > MAX_BODY) throw new FloatTileError('float tile too large');
  const planes = await pump(all.subarray(HEADER), new DecompressionStream('deflate-raw'), expect);
  if (planes.length !== expect) throw new FloatTileError('float tile is truncated');
  const bytes = fromPlanes(planes, bps);
  let pixels: Float32Array | Uint16Array;
  if (format === 'f16' && opts.halves) {
    pixels = new Uint16Array(bytes.buffer);
  } else if (format === 'f16') {
    const halves = new Uint16Array(bytes.buffer);
    pixels = new Float32Array(halves.length);
    for (let i = 0; i < halves.length; i++) pixels[i] = fromHalf(halves[i]);
  } else {
    pixels = new Float32Array(bytes.buffer);
  }
  return { width, height, format, pixels };
}

/** Samples as float32 (half bits are widened; float32 passes through). */
export function halvesToFloat(src: Float32Array | Uint16Array): Float32Array {
  if (src instanceof Float32Array) return src;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = fromHalf(src[i]);
  return out;
}

/** The float format a drawing's depth is stored in; null = 8-bit (PNG). */
export function floatFormatFor(depth: string | null | undefined): FloatTileFormat | null {
  if (depth === '16-bit-float') return 'f16';
  if (depth === '32-bit-float') return 'f32';
  return null;
}

/**
 * Float samples (premultiplied, scene-linear) → the premultiplied sRGB bytes
 * an 8-bit layer texture holds — for opening a float drawing on a device
 * without float textures.
 */
export function floatToPremul8(src: Float32Array | Uint16Array, linearToSrgb: (v: number) => number): Uint8Array {
  const px = halvesToFloat(src);
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const a = Math.min(1, Math.max(0, px[i + 3]));
    const inv = a > 0 ? 1 / px[i + 3] : 0;
    for (let c = 0; c < 3; c++) {
      const straight = Math.min(1, Math.max(0, linearToSrgb(Math.max(0, px[i + c] * inv))));
      out[i + c] = Math.round(straight * a * 255);
    }
    out[i + 3] = Math.round(a * 255);
  }
  return out;
}
