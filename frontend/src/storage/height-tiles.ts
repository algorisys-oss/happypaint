import { tileKeyToRect } from '../engine/history/tile-grid';
import { forEachPooled } from './tile-decode';

/**
 * height-tiles — put a layer's stored impasto relief tiles (v0.208.0, review
 * F14) back into one full-canvas field for the height renderer. Tiles decode
 * through the bounded pool and are copied in as they land; a tile that won't
 * decode stays flat and is reported. Missing tiles are flat (no relief).
 */
export async function composeHeightTiles(
  tiles: Array<{ key: number; png: Blob }>,
  width: number,
  height: number,
  decode: (png: Blob, w: number, h: number) => Promise<Float32Array | null>,
  onTileFailed?: (key: number) => void,
): Promise<Float32Array> {
  const field = new Float32Array(width * height);
  await forEachPooled(
    tiles,
    async (t) => {
      const rect = tileKeyToRect(t.key, width, height);
      if (!rect) throw new Error('relief tile outside the canvas');
      const r = await decode(t.png, rect.width, rect.height);
      if (!r || r.length < rect.width * rect.height) throw new Error('relief tile did not decode');
      return { rect, r };
    },
    (_t, { rect, r }) => {
      for (let y = 0; y < rect.height; y++) {
        field.set(r.subarray(y * rect.width, (y + 1) * rect.width), (rect.y + y) * width + rect.x);
      }
    },
    (t) => onTileFailed?.(t.key),
  );
  return field;
}
