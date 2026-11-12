/**
 * tile-decode — decode a layer's stored tiles through a small pool, handing
 * each one on as it lands.
 *
 * Two failures this guards against:
 * - One rejected tile used to reject the whole layer, which the loader then
 *   dropped, and the next save made that permanent (review F03). A tile that
 *   will not decode now costs that tile only.
 * - Every tile of a layer used to decode at once (`Promise.all`), so a 8192²
 *   layer held ~1,000 decoded tiles (~256 MiB) until the slowest finished
 *   (review F13). At most `limit` decode at a time, and `use` gets each one
 *   the moment it lands, so the caller can draw it and let it go.
 *
 * Kept free of the DOM so it can be tested.
 */

/** Tiles decoding at once: enough to keep the decoder busy, a few MB at most. */
export const TILE_DECODE_CONCURRENCY = 8;

/**
 * Run `work` over `items`, at most `limit` at a time, in order of start.
 * `use` receives each result as it lands; an item whose `work` (or `use`)
 * throws is reported to `failed` instead. Resolves when all have settled.
 */
export async function forEachPooled<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
  use: (item: T, result: R) => void,
  failed: (item: T, err: unknown) => void,
  limit = TILE_DECODE_CONCURRENCY,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        use(item, await work(item));
      } catch (err) {
        failed(item, err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}

export interface TileBlob {
  key: number;
  png: Blob;
}

/**
 * Decode tiles to bitmaps through the pool, passing each to `use` and closing
 * it right after. Returns the keys of the tiles that would not decode.
 */
export async function decodeTilesSettled(
  tiles: TileBlob[],
  decode: (png: Blob) => Promise<ImageBitmap>,
  use: (key: number, bitmap: ImageBitmap) => void,
  limit = TILE_DECODE_CONCURRENCY,
): Promise<number[]> {
  const failedKeys: number[] = [];
  await forEachPooled(
    tiles,
    (t) => decode(t.png),
    (t, bitmap) => {
      try {
        use(t.key, bitmap);
      } finally {
        bitmap.close?.();
      }
    },
    (t) => failedKeys.push(t.key),
    limit,
  );
  return failedKeys.sort((a, b) => a - b);
}
