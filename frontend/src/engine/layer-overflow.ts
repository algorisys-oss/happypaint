/**
 * layer-overflow — the part of a paint layer that lies OUTSIDE the canvas
 * (round 22). Layer textures are exactly canvas-sized, so before this a move or
 * transform that pushed art past the edge threw those pixels away (Procreate
 * does the same; Photoshop and Krita keep them). Now the off-canvas remainder
 * is kept here, beside the texture, and comes back when the layer is moved
 * back in or the canvas grows over it.
 *
 * Kept on the CPU on purpose: it is only needed on the GPU for the length of a
 * transform, so a plain typed array costs no texture slot, survives a lost GL
 * context, and can be shared by reference between the live layer and its undo
 * entries. **An overflow is immutable** — every change builds a new one — which
 * is what makes that sharing safe.
 *
 * Invariant: an overflow never overlaps the canvas `[0,w)×[0,h)`. Pixels there
 * are zero, and `rect` is trimmed to its non-transparent content. Coordinates
 * are document pixels (row = doc y, the same orientation as the layer texture);
 * `rect` may be negative or past the canvas size.
 */

import type { Rect } from './history/history';

export type OverflowPixels = Uint8Array | Float32Array;

export interface LayerOverflow {
  /** Document-space bounds of the pixels (outside or straddling the canvas). */
  rect: Rect;
  /** Premultiplied RGBA rows, `rect.width × rect.height`, in the layer's format. */
  pixels: OverflowPixels;
}

/** Side of an off-canvas tile: the layer tile size (storage/tile-pixels). */
export const OVERFLOW_TILE = 256;

/**
 * One stored off-canvas tile (R7, v0.241.29). `x`, `y` are SIGNED tile
 * indices on the document grid: the tile covers document pixels
 * `[x·256, x·256+256) × [y·256, y·256+256)`, so a tile left of or above the
 * canvas has a negative index. Always a full 256² tile; pixels outside the
 * overflow's `rect` (and inside the canvas) are transparent.
 */
export interface StoredOverflowTile {
  x: number;
  y: number;
  png: Blob;
}

/**
 * The saved form (IndexedDB and `.happypaint`): the trimmed rect plus the
 * pixels, straight alpha sRGB (the layer-tile encoding), or exact float
 * samples when `fmt` is set (review F07).
 *
 * - `tiles` (R7, v0.241.29, what every save writes): the non-empty 256²
 *   tiles of the document grid the rect touches. No step needs a canvas
 *   bigger than one tile, so a large move no longer hits the browser's
 *   canvas-area limit. A file holding them lists `overflow-tiles` in
 *   `requires`: an older reader would drop them on its next save.
 * - `png` (round 22 – v0.241.28, read only): one image of the whole rect.
 */
export interface StoredOverflow {
  rect: Rect;
  tiles?: StoredOverflowTile[];
  /** Legacy single image of the whole rect (still read; never written). */
  png?: Blob;
  /** Present ⇒ the pixels are exact float samples (storage/tile-float.ts) of
   *  a 16/32-bit drawing, not PNG (review F07, v0.207.0). */
  fmt?: 'f16' | 'f32';
}

/** Raw pixels of one off-canvas tile (layer format, premultiplied). */
export interface OverflowTilePixels {
  x: number;
  y: number;
  pixels: OverflowPixels;
}

/**
 * Split an overflow into the 256² tiles of the document grid it touches,
 * skipping fully transparent ones. Each tile is a full `256×256` block in
 * the overflow's format; what lies outside `rect` is zero.
 */
export function overflowToTiles(ov: LayerOverflow): OverflowTilePixels[] {
  const T = OVERFLOW_TILE;
  const { rect, pixels } = ov;
  const float = pixels instanceof Float32Array;
  const out: OverflowTilePixels[] = [];
  const tx0 = Math.floor(rect.x / T), tx1 = Math.floor((rect.x + rect.width - 1) / T);
  const ty0 = Math.floor(rect.y / T), ty1 = Math.floor((rect.y + rect.height - 1) / T);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const x0 = Math.max(rect.x, tx * T), x1 = Math.min(rect.x + rect.width, tx * T + T);
      const y0 = Math.max(rect.y, ty * T), y1 = Math.min(rect.y + rect.height, ty * T + T);
      const tile = (float ? new Float32Array(T * T * 4) : new Uint8Array(T * T * 4)) as OverflowPixels;
      let any = false;
      for (let y = y0; y < y1; y++) {
        const src = ((y - rect.y) * rect.width + (x0 - rect.x)) * 4;
        const row = pixels.subarray(src, src + (x1 - x0) * 4);
        if (!any) for (let i = 3; i < row.length; i += 4) if (row[i] !== 0) { any = true; break; }
        tile.set(row, ((y - ty * T) * T + (x0 - tx * T)) * 4);
      }
      if (any) out.push({ x: tx, y: ty, pixels: tile });
    }
  }
  return out;
}

/**
 * Assemble stored tiles back into the pixels of `rect` (the inverse of
 * {@link overflowToTiles}). A tile that is missing, the wrong size or the
 * wrong format leaves its area transparent. The caller re-trims against the
 * canvas (overflowFromRegion), so the no-overlap invariant still holds.
 */
export function tilesToOverflowPixels(rect: Rect, tiles: readonly OverflowTilePixels[], float: boolean): OverflowPixels {
  const T = OVERFLOW_TILE;
  const out = (float ? new Float32Array(rect.width * rect.height * 4) : new Uint8Array(rect.width * rect.height * 4)) as OverflowPixels;
  for (const t of tiles) {
    if (t.pixels.length !== T * T * 4 || (t.pixels instanceof Float32Array) !== float) continue;
    const x0 = Math.max(rect.x, t.x * T), x1 = Math.min(rect.x + rect.width, t.x * T + T);
    const y0 = Math.max(rect.y, t.y * T), y1 = Math.min(rect.y + rect.height, t.y * T + T);
    if (x0 >= x1 || y0 >= y1) continue;
    for (let y = y0; y < y1; y++) {
      const src = ((y - t.y * T) * T + (x0 - t.x * T)) * 4;
      out.set(t.pixels.subarray(src, src + (x1 - x0) * 4), ((y - rect.y) * rect.width + (x0 - rect.x)) * 4);
    }
  }
  return out;
}

/** Bytes an overflow holds (for history budgeting). */
export function overflowBytes(ov: LayerOverflow | null | undefined): number {
  return ov ? ov.pixels.byteLength : 0;
}

/** Smallest rect covering both; either may be null. */
export function unionRects(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.width, b.x + b.width);
  const y1 = Math.max(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Integer rect enclosing a set of points (null when there are none). */
export function boundsOfPoints(pts: readonly { x: number; y: number }[]): Rect | null {
  if (!pts.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  if (x0 > x1 || y0 > y1) return null;
  const x = Math.floor(x0);
  const y = Math.floor(y0);
  return { x, y, width: Math.ceil(x1) - x, height: Math.ceil(y1) - y };
}

/** True when `r` lies entirely inside the `w×h` canvas. */
export function insideCanvas(r: Rect, w: number, h: number): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.width <= w && r.y + r.height <= h;
}

/**
 * Limit the off-screen render rect of a transform commit. A huge scale-up could
 * ask for a texture past the GPU limit (or gigabytes of readback), so the rect
 * is clipped to a `maxSide` square window centred on the canvas: content past
 * that is lost, as all of it was before round 22. Returns the rect unchanged
 * when it already fits.
 */
export function clampRenderRect(r: Rect, w: number, h: number, maxSide: number): Rect {
  const clampAxis = (lo: number, size: number, canvas: number): [number, number] => {
    if (size <= maxSide) return [lo, size];
    const win0 = Math.round(canvas / 2 - maxSide / 2);
    const a = Math.max(lo, win0);
    const b = Math.min(lo + size, win0 + maxSide);
    return [a, Math.max(0, b - a)];
  };
  const [x, width] = clampAxis(r.x, r.width, w);
  const [y, height] = clampAxis(r.y, r.height, h);
  return { x, y, width, height };
}

/**
 * Turn a rendered region (`pixels` covering `rect`) into the overflow it
 * implies: zero every pixel inside the `w×h` canvas, then trim to what is left.
 * Null when nothing lies outside. Never mutates `pixels`.
 */
export function overflowFromRegion(
  pixels: OverflowPixels,
  rect: Rect,
  w: number,
  h: number,
): LayerOverflow | null {
  const rw = rect.width;
  let minX = rw, minY = rect.height, maxX = -1, maxY = -1;
  for (let row = 0; row < rect.height; row++) {
    const dy = rect.y + row;
    const rowInside = dy >= 0 && dy < h;
    for (let col = 0; col < rw; col++) {
      const dx = rect.x + col;
      if (rowInside && dx >= 0 && dx < w) continue; // on the canvas: not overflow
      if (pixels[(row * rw + col) * 4 + 3] === 0) continue;
      if (col < minX) minX = col;
      if (col > maxX) maxX = col;
      if (row < minY) minY = row;
      if (row > maxY) maxY = row;
    }
  }
  if (maxX < 0) return null;
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const out = (pixels instanceof Float32Array
    ? new Float32Array(tw * th * 4)
    : new Uint8Array(tw * th * 4)) as OverflowPixels;
  for (let row = 0; row < th; row++) {
    const src = ((minY + row) * rw + minX) * 4;
    out.set(pixels.subarray(src, src + tw * 4), row * tw * 4);
  }
  const trimmed: LayerOverflow = {
    rect: { x: rect.x + minX, y: rect.y + minY, width: tw, height: th },
    pixels: out,
  };
  clearCanvasArea(trimmed, w, h);
  return trimmed;
}

/** Zero the pixels of `ov` that fall inside the `w×h` canvas (in place — only
 *  for an overflow still being built). */
function clearCanvasArea(ov: LayerOverflow, w: number, h: number): void {
  const { rect, pixels } = ov;
  const x0 = Math.max(0, rect.x);
  const x1 = Math.min(w, rect.x + rect.width);
  const y0 = Math.max(0, rect.y);
  const y1 = Math.min(h, rect.y + rect.height);
  if (x1 <= x0 || y1 <= y0) return;
  for (let y = y0; y < y1; y++) {
    const start = ((y - rect.y) * rect.width + (x0 - rect.x)) * 4;
    pixels.fill(0, start, start + (x1 - x0) * 4);
  }
}

/**
 * Re-express an overflow for a reframed canvas: shift it by `(dx, dy)` into
 * the new frame, hand back the part now INSIDE the new `w×h` canvas (to draw
 * into the layer — Photoshop's reveal when the canvas grows), and keep the
 * rest as the new overflow.
 */
export function reframeOverflow(
  ov: LayerOverflow,
  dx: number,
  dy: number,
  w: number,
  h: number,
): { inside: { rect: Rect; pixels: OverflowPixels } | null; outside: LayerOverflow | null } {
  const rect = { x: ov.rect.x + dx, y: ov.rect.y + dy, width: ov.rect.width, height: ov.rect.height };
  const ix0 = Math.max(0, rect.x);
  const iy0 = Math.max(0, rect.y);
  const ix1 = Math.min(w, rect.x + rect.width);
  const iy1 = Math.min(h, rect.y + rect.height);
  let inside: { rect: Rect; pixels: OverflowPixels } | null = null;
  if (ix1 > ix0 && iy1 > iy0) {
    const iw = ix1 - ix0;
    const ih = iy1 - iy0;
    const px = (ov.pixels instanceof Float32Array
      ? new Float32Array(iw * ih * 4)
      : new Uint8Array(iw * ih * 4)) as OverflowPixels;
    for (let row = 0; row < ih; row++) {
      const src = ((iy0 - rect.y + row) * rect.width + (ix0 - rect.x)) * 4;
      px.set(ov.pixels.subarray(src, src + iw * 4), row * iw * 4);
    }
    inside = { rect: { x: ix0, y: iy0, width: iw, height: ih }, pixels: px };
  }
  const outside = inside ? overflowFromRegion(ov.pixels, rect, w, h) : { rect, pixels: ov.pixels };
  return { inside, outside };
}

/**
 * Canvas pixels that a SHRINKING reframe pushes off the new canvas: given the
 * old full-canvas pixels (`ow×oh`) placed at `(dx, dy)` in a `w×h` canvas,
 * the part now outside, as an overflow in the new frame (null if none).
 */
export function croppedToOverflow(
  pixels: OverflowPixels,
  ow: number,
  oh: number,
  dx: number,
  dy: number,
  w: number,
  h: number,
): LayerOverflow | null {
  if (dx >= 0 && dy >= 0 && dx + ow <= w && dy + oh <= h) return null;
  return overflowFromRegion(pixels, { x: dx, y: dy, width: ow, height: oh }, w, h);
}

/**
 * Merge two disjoint-or-overlapping overflows into one covering both, `top`
 * drawn over `base` with premultiplied source-over (the pixel rule the canvas
 * uses when a moved selection lands on the rest of the layer).
 */
export function mergeOverflows(
  base: LayerOverflow | null,
  top: LayerOverflow | null,
): LayerOverflow | null {
  if (!base) return top;
  if (!top) return base;
  const rect = unionRects(base.rect, top.rect)!;
  const float = base.pixels instanceof Float32Array;
  const max = float ? 1 : 255;
  const out = (float
    ? new Float32Array(rect.width * rect.height * 4)
    : new Uint8Array(rect.width * rect.height * 4)) as OverflowPixels;
  const blit = (ov: LayerOverflow, over: boolean) => {
    const { rect: r, pixels: p } = ov;
    for (let row = 0; row < r.height; row++) {
      for (let col = 0; col < r.width; col++) {
        const s = (row * r.width + col) * 4;
        const d = ((r.y - rect.y + row) * rect.width + (r.x - rect.x + col)) * 4;
        const a = p[s + 3];
        if (!over) {
          out[d] = p[s]; out[d + 1] = p[s + 1]; out[d + 2] = p[s + 2]; out[d + 3] = a;
          continue;
        }
        if (a === 0) continue;
        const k = 1 - a / max;
        for (let c = 0; c < 4; c++) out[d + c] = p[s + c] + out[d + c] * k;
      }
    }
  };
  blit(base, false);
  blit(top, true);
  return { rect, pixels: out };
}

/**
 * An overflow at `opacity` (0..1): premultiplied, so every channel scales.
 * Merge Down uses it to carry the upper layer's off-canvas pixels at the
 * layer's opacity. Returns the input unchanged at 1, null at 0.
 */
export function fadeOverflow(ov: LayerOverflow | null, opacity: number): LayerOverflow | null {
  if (!ov || opacity <= 0) return null;
  if (opacity >= 1) return ov;
  const out = (ov.pixels instanceof Float32Array
    ? new Float32Array(ov.pixels.length)
    : new Uint8Array(ov.pixels.length)) as OverflowPixels;
  for (let i = 0; i < out.length; i++) out[i] = ov.pixels[i] * opacity;
  return { rect: ov.rect, pixels: out };
}

/** What {@link shiftLayerRegion} needs: the move, the canvas, and the layer. */
export interface ShiftRegionInput {
  /** The region whose pixels move (document px; may reach past the canvas). */
  src: Rect;
  dx: number;
  dy: number;
  /** Keep the source (duplicate) instead of clearing it (move). */
  copy: boolean;
  /** Canvas size. */
  W: number;
  H: number;
  /** The layer's canvas pixels in `r` (always inside the canvas). */
  read: (r: Rect) => OverflowPixels;
  /** The layer's off-canvas pixels. */
  overflow: LayerOverflow | null;
}

/** The layer after {@link shiftLayerRegion}: what to write back, and its whole new overflow. */
export interface ShiftRegionResult {
  /** The canvas part of the moved area (before and after), or null when it misses the canvas. */
  canvas: { rect: Rect; pixels: OverflowPixels; before: OverflowPixels } | null;
  overflow: LayerOverflow | null;
}

/**
 * Move (or copy) one layer's pixels inside `src` by (dx, dy), on and off the
 * canvas alike (v0.241.15): an artboard that reaches past the canvas edge
 * carries the paint stored outside it, and paint it moves past the edge is
 * kept in the overflow rather than cut off. The region is assembled from
 * the canvas pixels and the overflow, moved as one, and split back.
 * Premultiplied source-over where it lands; with a move the source is
 * cleared first. Null when nothing is painted inside `src`.
 */
export function shiftLayerRegion(input: ShiftRegionInput): ShiftRegionResult | null {
  const { dx, dy, copy, W, H, read, overflow } = input;
  const src: Rect = {
    x: Math.round(input.src.x),
    y: Math.round(input.src.y),
    width: Math.round(input.src.x + input.src.width) - Math.round(input.src.x),
    height: Math.round(input.src.y + input.src.height) - Math.round(input.src.y),
  };
  if (src.width <= 0 || src.height <= 0) return null;
  const U = unionRects(src, { x: src.x + dx, y: src.y + dy, width: src.width, height: src.height })!;
  const cx0 = Math.max(0, U.x);
  const cy0 = Math.max(0, U.y);
  const cx1 = Math.min(W, U.x + U.width);
  const cy1 = Math.min(H, U.y + U.height);
  const C: Rect | null = cx1 > cx0 && cy1 > cy0 ? { x: cx0, y: cy0, width: cx1 - cx0, height: cy1 - cy0 } : null;
  const canvasBefore = C ? read(C) : null;
  const float = canvasBefore ? canvasBefore instanceof Float32Array : overflow?.pixels instanceof Float32Array;
  const one = float ? 1 : 255;
  const make = (n: number): OverflowPixels => (float ? new Float32Array(n) : new Uint8Array(n));
  const before = make(U.width * U.height * 4);
  const blit = (r: Rect, px: OverflowPixels) => {
    const x0 = Math.max(r.x, U.x);
    const x1 = Math.min(r.x + r.width, U.x + U.width);
    if (x1 <= x0) return;
    for (let y = Math.max(r.y, U.y); y < Math.min(r.y + r.height, U.y + U.height); y++) {
      const s = ((y - r.y) * r.width + (x0 - r.x)) * 4;
      before.set(px.subarray(s, s + (x1 - x0) * 4), ((y - U.y) * U.width + (x0 - U.x)) * 4);
    }
  };
  if (C && canvasBefore) blit(C, canvasBefore);
  if (overflow) blit(overflow.rect, overflow.pixels);
  const at = (x: number, y: number) => ((y - U.y) * U.width + (x - U.x)) * 4;
  let any = false;
  for (let y = src.y; y < src.y + src.height && !any; y++) {
    for (let x = src.x; x < src.x + src.width; x++) {
      if (before[at(x, y) + 3] > 0) {
        any = true;
        break;
      }
    }
  }
  if (!any) return null;
  const after = before.slice() as OverflowPixels;
  if (!copy) for (let y = src.y; y < src.y + src.height; y++) after.fill(0, at(src.x, y), at(src.x + src.width, y));
  for (let y = src.y; y < src.y + src.height; y++) {
    for (let x = src.x; x < src.x + src.width; x++) {
      const si = at(x, y);
      const sa = before[si + 3];
      if (sa <= 0) continue;
      const di = at(x + dx, y + dy);
      const k = 1 - sa / one;
      for (let c = 0; c < 4; c++) {
        const v = before[si + c] + after[di + c] * k;
        after[di + c] = float ? v : Math.min(255, Math.round(v));
      }
    }
  }
  let canvas: ShiftRegionResult['canvas'] = null;
  if (C && canvasBefore) {
    const px = make(C.width * C.height * 4);
    for (let y = 0; y < C.height; y++) {
      const s = at(C.x, C.y + y);
      px.set(after.subarray(s, s + C.width * 4), y * C.width * 4);
    }
    canvas = { rect: C, pixels: px, before: canvasBefore };
  }
  // The overflow outside the moved area is untouched; inside it, the result.
  let rest: LayerOverflow | null = null;
  if (overflow) {
    const r = overflow.rect;
    const px = overflow.pixels.slice() as OverflowPixels;
    const x0 = Math.max(r.x, U.x);
    const x1 = Math.min(r.x + r.width, U.x + U.width);
    if (x1 > x0) {
      for (let y = Math.max(r.y, U.y); y < Math.min(r.y + r.height, U.y + U.height); y++) {
        px.fill(0, ((y - r.y) * r.width + (x0 - r.x)) * 4, ((y - r.y) * r.width + (x1 - r.x)) * 4);
      }
    }
    rest = overflowFromRegion(px, r, W, H);
  }
  return { canvas, overflow: mergeOverflows(rest, overflowFromRegion(after, U, W, H)) };
}
