/**
 * initial-pixels — let go of a drawing's decoded pixels once the engine has
 * them on the GPU (v0.267.1).
 *
 * Opening a drawing decodes every layer's saved tiles into memory (16-bit
 * tiles as Uint16Arrays, 8-bit ones as ImageBitmaps) and hands them to the
 * engine as `initialLayers`. The engine copies them to the GPU in its
 * constructor and never reads them again, but the editor kept the decoded
 * drawing for as long as it stayed open. On a 22-layer 16-bit drawing that
 * was about as many bytes again as the layers take on the GPU, and on an
 * iPad the GPU and the page share the same memory.
 *
 * After the engine is built, `releaseInitialPixels` drops the pixel fields
 * and records the list as released. The metadata (names, opacity, texts,
 * paths, the save cache's encoded tiles) stays. A canvas must never be built
 * from a released list: it would open blank and its autosave would write the
 * blank layers over the drawing. `initialPixelsReleased` is the guard.
 */
import type { InitialNode } from './paint-engine';

const released = new WeakSet<object>();
/** Bytes let go so far this page load (tests, diagnostics). */
export const initialPixelStats = { releasedBytes: 0, releases: 0 };

/** Has this list's pixel data been dropped? */
export function initialPixelsReleased(nodes: readonly InitialNode[] | undefined): boolean {
  return !!nodes && released.has(nodes);
}

const close = (b: ImageBitmap | undefined): void => {
  try {
    b?.close();
  } catch {
    /* already closed or not closable: nothing held */
  }
};

/**
 * Drop the decoded pixels from a loaded layer list, in place. Returns the
 * bytes let go (an estimate for ImageBitmaps: 4 per pixel). Safe to call
 * twice. Overflow images stay: they are rare, small, and decoded lazily.
 */
export function releaseInitialPixels(nodes: InitialNode[]): number {
  if (released.has(nodes)) return 0;
  released.add(nodes);
  let bytes = 0;
  const bmp = (b: ImageBitmap | undefined): number => (b ? b.width * b.height * 4 : 0);
  const walk = (ns: InitialNode[]): void => {
    for (const n of ns) {
      if (n.children) walk(n.children);
      if (n.floatTiles) for (const t of n.floatTiles) bytes += t.pixels.byteLength;
      if (n.bitmapTiles) for (const t of n.bitmapTiles) { bytes += bmp(t.bitmap); close(t.bitmap); }
      if (n.maskBitmapTiles) for (const t of n.maskBitmapTiles) { bytes += bmp(t.bitmap); close(t.bitmap); }
      bytes += bmp(n.bitmap) + bmp(n.maskBitmap) + (n.heightField?.byteLength ?? 0);
      close(n.bitmap);
      close(n.maskBitmap);
      delete n.floatTiles;
      delete n.bitmapTiles;
      delete n.maskBitmapTiles;
      delete n.bitmap;
      delete n.maskBitmap;
      delete n.heightField;
    }
  };
  walk(nodes);
  initialPixelStats.releasedBytes += bytes;
  initialPixelStats.releases++;
  return bytes;
}
