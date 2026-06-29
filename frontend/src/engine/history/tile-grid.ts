/**
 * tile-grid — fixed 256² tile grid over the document, for tile-based history.
 *
 * A paint op reports which tiles its dabs actually touched (a Set of packed
 * keys); history then snapshots only those tiles instead of the whole dirty
 * bounding box. For a sparse stroke (a thin diagonal across a 4K canvas) the
 * bbox is nearly the whole document but only a band of tiles is touched, so the
 * snapshot — and the undo memory — shrinks dramatically.
 */

export const TILE_SIZE = 256;

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pack a tile's (tileX, tileY) into one int (tileX in the high 16 bits). */
function packTile(tx: number, ty: number): number {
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
