import type { TilePng } from '../engine/paint-engine';
import { tileKeyToRect } from '../engine/history/tile-grid';
import { bitmapWithRetry, blobToBitmap } from './decode-image';
import { decodeTilesSettled } from './tile-decode';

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
