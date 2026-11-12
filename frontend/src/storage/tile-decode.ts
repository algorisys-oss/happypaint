/**
 * tile-decode — decode a layer's stored tiles one by one, so a tile that will
 * not decode costs that tile and not the whole layer.
 *
 * The compose step used `Promise.all`, and one rejected tile rejected the
 * layer — which the loader then dropped from the document, and the next save
 * made that permanent (review F03). Kept free of the DOM so it can be tested.
 */
export interface TileBlob {
  key: number;
  png: Blob;
}

export async function decodeTilesSettled(
  tiles: TileBlob[],
  decode: (png: Blob) => Promise<ImageBitmap>,
): Promise<{ decoded: Array<{ key: number; bitmap: ImageBitmap }>; failed: number[] }> {
  const results = await Promise.allSettled(tiles.map((t) => decode(t.png)));
  const decoded: Array<{ key: number; bitmap: ImageBitmap }> = [];
  const failed: number[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') decoded.push({ key: tiles[i].key, bitmap: r.value });
    else failed.push(tiles[i].key);
  });
  return { decoded, failed };
}
