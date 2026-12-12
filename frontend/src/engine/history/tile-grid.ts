/**
 * tile-grid — fixed 256² tile grid over the document, for tile-based history.
 *
 * A paint op reports which tiles its dabs actually touched (a Set of packed
 * keys); history then snapshots only those tiles instead of the whole dirty
 * bounding box. For a sparse stroke (a thin diagonal across a 4K canvas) the
 * bbox is nearly the whole document but only a band of tiles is touched, so the
 * snapshot — and the undo memory — shrinks dramatically.
 */

import type { Rect, TileSnapshot } from './history';

export const TILE_SIZE = 256;

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pack a tile's (tileX, tileY) into one int (tileX in the high 16 bits). */
export function packTile(tx: number, ty: number): number {
  return ((tx & 0xffff) << 16) | (ty & 0xffff);
}

/**
 * Add every tile key overlapping the doc-space box [x0,x1]×[y0,y1] to `set`.
 * Out-of-document tiles (negative / past the edge) may be added but resolve to
 * null in `tileKeyToRect`, so callers skip them — no need to clamp here.
 */
export function addTilesForBox(set: Set<number>, x0: number, y0: number, x1: number, y1: number): void {
  const txa = Math.floor(x0 / TILE_SIZE);
  const txb = Math.floor(x1 / TILE_SIZE);
  const tya = Math.floor(y0 / TILE_SIZE);
  const tyb = Math.floor(y1 / TILE_SIZE);
  for (let ty = tya; ty <= tyb; ty++) {
    for (let tx = txa; tx <= txb; tx++) {
      if (tx < 0 || ty < 0) continue; // off the top/left edge — no pixels there
      set.add(packTile(tx, ty));
    }
  }
}

/** Copy the sub-rect `sub` (doc coords) out of a rect-relative RGBA buffer. */
function sliceSubRect(
  src: Uint8Array | Float32Array,
  rect: Rect,
  sub: TileRect,
): Uint8Array | Float32Array {
  const out =
    src instanceof Float32Array
      ? new Float32Array(sub.width * sub.height * 4)
      : new Uint8Array(sub.width * sub.height * 4);
  for (let y = 0; y < sub.height; y++) {
    const s = ((sub.y - rect.y + y) * rect.width + (sub.x - rect.x)) * 4;
    out.set(src.subarray(s, s + sub.width * 4), y * sub.width * 4);
  }
  return out;
}

/**
 * Tile-diff a region snapshot (tile-history phases 2–3): split `rect` (with
 * rect-relative `before`/`after` RGBA rows) along the document's 256² tile
 * grid and keep only the tiles whose pixels actually changed.
 *
 * Returns the per-tile snapshots to retain — possibly `[]` when the op was a
 * no-op — or `null` when changed tiles cover ≥75% of the region, where the
 * single-region entry is the better deal (same memory, one texSubImage2D, no
 * copies). Compare-then-copy: the (cheap) equality pass runs first so the
 * dense case allocates nothing.
 */
export function diffRegionTiles(
  rect: Rect,
  before: Uint8Array | Float32Array,
  after: Uint8Array | Float32Array,
): TileSnapshot[] | null {
  const changed: TileRect[] = [];
  let changedArea = 0;
  const tx0 = Math.floor(rect.x / TILE_SIZE);
  const tx1 = Math.floor((rect.x + rect.width - 1) / TILE_SIZE);
  const ty0 = Math.floor(rect.y / TILE_SIZE);
  const ty1 = Math.floor((rect.y + rect.height - 1) / TILE_SIZE);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const x = Math.max(rect.x, tx * TILE_SIZE);
      const y = Math.max(rect.y, ty * TILE_SIZE);
      const x2 = Math.min(rect.x + rect.width, (tx + 1) * TILE_SIZE);
      const y2 = Math.min(rect.y + rect.height, (ty + 1) * TILE_SIZE);
      const sub: TileRect = { x, y, width: x2 - x, height: y2 - y };
      let differs = false;
      for (let yy = 0; yy < sub.height && !differs; yy++) {
        const s = ((sub.y - rect.y + yy) * rect.width + (sub.x - rect.x)) * 4;
        for (let i = s, e = s + sub.width * 4; i < e; i++) {
          if (before[i] !== after[i]) {
            differs = true;
            break;
          }
        }
      }
      if (differs) {
        changed.push(sub);
        changedArea += sub.width * sub.height;
      }
    }
  }
  if (changedArea >= rect.width * rect.height * 0.75) return null;
  return changed.map((sub) => ({
    rect: sub,
    before: sliceSubRect(before, rect, sub),
    after: sliceSubRect(after, rect, sub),
  }));
}

/** True when a tile's RGBA pixels are fully transparent (alpha all zero) —
 *  such tiles are simply not stored by the tiled persistence forms. */
export function tileIsTransparent(px: Uint8Array | Float32Array): boolean {
  for (let i = 3; i < px.length; i += 4) {
    if (px[i] !== 0) return false;
  }
  return true;
}

/**
 * A fast content hash over 32-bit words (FNV-1a style, two lanes): a quarter
 * of `tileHash`'s steps, for whole-layer fingerprints (engine/psd-meta.ts).
 * `bytes.byteLength` must be a multiple of 4 (RGBA always is).
 */
export function wordHash(bytes: Uint8Array | Uint8ClampedArray | Float32Array): string {
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2);
  let a = 0x811c9dc5;
  let b = 0xcbf29ce4;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    a = Math.imul(a ^ w, 0x01000193) >>> 0;
    b = Math.imul(b ^ (w >>> 16) ^ (w << 16), 0x01000197) >>> 0;
  }
  return `${a.toString(16)}-${b.toString(16)}`;
}

/**
 * Content hash of a tile's pixels for the save cache / file dedup: two
 * FNV-1a 32-bit passes with different offset bases over the raw bytes,
 * formatted as one hex string (~64-bit collision space — a collision would
 * silently persist a stale tile, so one 32-bit hash is not enough). Stored in
 * files and browser storage: never change what it returns.
 */
export function tileHash(px: Uint8Array | Float32Array): string {
  const h = tileHasher(px);
  h.update(h.length);
  return h.digest();
}

/** Bytes per slice of `tileHashSliced`. */
export const TILE_HASH_SLICE_BYTES = 64 * 1024;

/**
 * `tileHash` in slices, awaiting `pause` between them (2026-12-11). The
 * same value; a save passes its yield so one tile never holds the main
 * thread long. A float tile is 1 MB, and the first tiles hashed in a session
 * run before the loop is optimized: 52 ms each, measured.
 */
export async function tileHashSliced(
  px: Uint8Array | Float32Array,
  pause: () => Promise<void>,
  sliceBytes = TILE_HASH_SLICE_BYTES,
): Promise<string> {
  const h = tileHasher(px);
  for (let at = 0; at < h.length; ) {
    at = Math.min(h.length, at + sliceBytes);
    h.update(at);
    if (at < h.length) await pause();
  }
  return h.digest();
}

/** The running state of `tileHash` over one tile's bytes. */
function tileHasher(px: Uint8Array | Float32Array) {
  const bytes = px instanceof Float32Array ? new Uint8Array(px.buffer, px.byteOffset, px.byteLength) : px;
  let a = 0x811c9dc5;
  let b = 0xcbf29ce4;
  let done = 0;
  return {
    length: bytes.length,
    /** Hash on up to byte `end` (exclusive). */
    update(end: number): void {
      let x = a;
      let y = b;
      for (let i = done; i < end; i++) {
        x = Math.imul(x ^ bytes[i], 0x01000193) >>> 0;
        y = Math.imul(y ^ bytes[i], 0x01000197) >>> 0;
      }
      a = x;
      b = y;
      done = Math.max(done, end);
    },
    digest: (): string => `${a.toString(16)}-${b.toString(16)}`,
  };
}

/** A tile key → its document-space rect, clamped to the doc; null if entirely
 *  outside (off the right/bottom edge, or a wrapped negative key). */
export function tileKeyToRect(key: number, docW: number, docH: number): TileRect | null {
  const tx = key >>> 16;
  const ty = key & 0xffff;
  const x = tx * TILE_SIZE;
  const y = ty * TILE_SIZE;
  if (x >= docW || y >= docH) return null;
  const x2 = Math.min(docW, x + TILE_SIZE);
  const y2 = Math.min(docH, y + TILE_SIZE);
  return { x, y, width: x2 - x, height: y2 - y };
}
