/**
 * pattern-import — an image file → a Pattern fill's tile (v0.191.0).
 *
 * The tile is stored INSIDE the layer's params as a PNG data URL, so it goes
 * wherever params go (the .happypaint file, autosave, duplicate, undo,
 * recordings). That makes size matter: the image is scaled down to fit
 * PATTERN_IMPORT_MAX on its longer side, which keeps a tile to roughly
 * 50-300 KB. Patterns are meant to tile at small sizes anyway.
 */

export const PATTERN_IMPORT_MAX = 512;

/** The size an image is stored at: unchanged if it fits, else scaled down. */
export function fitWithin(w: number, h: number, max = PATTERN_IMPORT_MAX): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 1, h: 1 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Decode, scale to fit, encode as a PNG data URL. Rejects on an undecodable file. */
export async function imageFileToPatternUrl(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  try {
    const { w, h } = fitWithin(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    return c.toDataURL('image/png');
  } finally {
    bmp.close();
  }
}
