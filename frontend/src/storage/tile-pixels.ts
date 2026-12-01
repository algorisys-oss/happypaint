import type { TilePng } from '../engine/paint-engine';
import { tileKeyToRect } from '../engine/history/tile-grid';
import { bitmapWithRetry, blobToBitmap } from './decode-image';
import { decodeTilesSettled } from './tile-decode';

/** Off switch for the per-tile open path (tests compare it with the composed
 *  one, which must give identical pixels). */
export const tileUpload = { enabled: true };

/**
 * tile-pixels — compose a layer's stored 256² tiles back into one full-canvas
 * ImageBitmap for upload (the engine's restore path takes a single bitmap per
 * layer; tiles exist for storage, not for rendering). Shared by the editor's
 * document open, the context-restore reload and the `.happypaint` import.
 */
export async function tilesToBitmap(
  tiles: Array<Pick<TilePng, 'key' | 'png'>>,
  width: number,
  height: number,
  /** Called once per tile that would not decode; that tile composes as blank. */
  onTileFailed?: (key: number) => void,
): Promise<ImageBitmap | null> {
  if (tiles.length === 0) return null; // blank layer
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for tile compose');
  // Resilient decode: a single bad tile (iOS createImageBitmap throwing past
  // its retries, a corrupt blob) must not reject the whole layer and drop it
  // (the Background especially). It costs that tile, and the caller is told.
  // Through a small pool, each tile drawn and closed as it lands (review
  // F13): decoding them all at once held every decoded tile until the last.
  const failed = await decodeTilesSettled(tiles, blobToBitmap, (key, bitmap) => {
    const rect = tileKeyToRect(key, width, height);
    if (rect) ctx.drawImage(bitmap, rect.x, rect.y);
  });
  for (const key of failed) onTileFailed?.(key);
  return bitmapWithRetry(canvas);
}

/**
 * The same tiles as `tilesToBitmap`, but one bitmap per tile instead of one
 * full-canvas bitmap per layer (round 42 #6, v0.215.11). Opening composed
 * every 8-bit layer and mask into a canvas the size of the drawing, all of
 * them before the engine started: 50 layers at 3840×2160 held ~1.6 GB of
 * full-size images at once. Per tile, memory follows the painted area.
 *
 * Each tile goes through a 2D canvas of its own size, drawn at (0, 0): the
 * same pipeline (premultiplied 8-bit backing, no resampling at integer
 * offsets) the full canvas applied to it, so the pixels uploaded are
 * identical to the composed path's.
 */
export async function tilesToTileBitmaps(
  tiles: Array<Pick<TilePng, 'key' | 'png'>>,
  width: number,
  height: number,
  onTileFailed?: (key: number) => void,
): Promise<Array<{ key: number; bitmap: ImageBitmap }>> {
  if (tiles.length === 0) return [];
  const canvases: Array<{ key: number; canvas: HTMLCanvasElement }> = [];
  const failed = await decodeTilesSettled(tiles, blobToBitmap, (key, bitmap) => {
    const rect = tileKeyToRect(key, width, height);
    if (!rect) return;
    const canvas = document.createElement('canvas');
    canvas.width = rect.width;
    canvas.height = rect.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for tile upload');
    ctx.drawImage(bitmap, 0, 0);
    canvases.push({ key, canvas });
  });
  for (const key of failed) onTileFailed?.(key);
  const out: Array<{ key: number; bitmap: ImageBitmap }> = [];
  for (const c of canvases) out.push({ key: c.key, bitmap: await bitmapWithRetry(c.canvas) });
  return out;
}
