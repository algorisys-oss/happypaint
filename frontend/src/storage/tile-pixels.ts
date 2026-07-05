import type { TilePng } from '../engine/paint-engine';
import { tileKeyToRect } from '../engine/history/tile-grid';
import { bitmapWithRetry, blobToBitmap } from './decode-image';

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
): Promise<ImageBitmap | null> {
  if (tiles.length === 0) return null; // blank layer
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for tile compose');
  // Resilient decode: a single flaky tile (iOS createImageBitmap throwing) must
  // not reject the whole layer and drop it (the Background especially).
  const bitmaps = await Promise.all(tiles.map((t) => blobToBitmap(t.png)));
  bitmaps.forEach((bmp, i) => {
    const rect = tileKeyToRect(tiles[i].key, width, height);
    if (rect) ctx.drawImage(bmp, rect.x, rect.y);
    bmp.close?.();
  });
  return bitmapWithRetry(canvas);
}
