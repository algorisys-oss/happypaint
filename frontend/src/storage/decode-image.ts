/**
 * decode-image — resilient image decoding for document load.
 *
 * iOS Safari's `createImageBitmap` intermittently **throws** (notably under
 * memory pressure when many decodes run concurrently — e.g. `Promise.all` over a
 * layer's ~35 tiles). A single such throw rejected the whole `Promise.all`, which
 * `decodeNode`'s catch turned into "skip the layer" — so a document would open
 * with its **Background** (the fullest, most-tiled layer) missing, then load fine
 * on a retry. We retry, then fall back to a fully-decoded `<img>` element, which
 * is more reliable on iOS.
 */

const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** `createImageBitmap` with a few retries (iOS throws intermittently). */
export async function bitmapWithRetry(source: ImageBitmapSource, tries = 3): Promise<ImageBitmap> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await createImageBitmap(source);
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await delay(30 * (i + 1));
    }
  }
  throw lastErr ?? new Error('createImageBitmap failed');
}

/**
 * Decode an image Blob to an ImageBitmap, resiliently: retry `createImageBitmap`,
 * then fall back to decoding through an `<img>` element (object URL) — the path
 * iOS handles most reliably.
 */
export async function blobToBitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await bitmapWithRetry(blob);
  } catch {
    // fall through to the <img> fallback
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    if (img.decode) {
      await img.decode();
    } else {
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('image load failed'));
      });
    }
    return await bitmapWithRetry(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}
