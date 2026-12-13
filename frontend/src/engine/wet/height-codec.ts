/**
 * height-pixels — persist the impasto relief height field (docs/wet-engine-spec.md
 * Phase 3). The `HeightRenderer` keeps a per-layer doc-sized RGBA16F texture whose
 * R channel is paint height; the compositor lights the layer from it. That field
 * is display-only lighting data (not colour, not in the layer texture), so it
 * needs its own persistence path or impasto goes flat on reload.
 *
 * Encoding: the single float height channel is quantized to 16-bit fixed point
 * and packed into the R (high byte) + G (low byte) of an 8-bit RGBA PNG (B = 0,
 * A = 255 so nothing is treated as transparent). PNG is lossless and its deflate
 * squashes the mostly-zero field to almost nothing. 16 bits keeps the fine
 * per-pixel gradients the relief normal derives from free of visible banding.
 *
 * `HEIGHT_STORE_MAX` caps the stored range: additive dab build-up realistically
 * stays well under it (≈0.14/dab), and 16-bit precision over 16.0 is ~2.4e-4 per
 * step — far finer than the shading needs.
 */

export const HEIGHT_STORE_MAX = 16;

/**
 * A height as its stored 16-bit value, rounded to nearest (v0.241.34). Saves
 * read heights off the RGBA16F texture, and a stored value reopens as the
 * nearest half; truncating here lost a step on each reopen-and-save whenever
 * that half was a hair lower (1 → 2^-12 → 0.99998 → 0: the faintest relief
 * vanished). Rounded, every half in range packs to a value that reopens to
 * the same half (height-codec.test.ts checks all of them).
 */
export function packHeight(v: number): number {
  return Math.round(Math.max(0, Math.min(1, v / HEIGHT_STORE_MAX)) * 65535);
}

/** A stored 16-bit value as a height. */
export function unpackHeight(n: number): number {
  return (n / 65535) * HEIGHT_STORE_MAX;
}

/**
 * Pack an R-channel height array (length w·h) into a PNG Blob, or null when the
 * field is entirely flat (nothing to persist — the layer reloads without relief).
 */
export async function encodeHeightPng(
  height: Float32Array,
  w: number,
  h: number,
): Promise<Blob | null> {
  if (height.length < w * h) return null;
  const rgba = new Uint8ClampedArray(w * h * 4);
  let any = false;
  for (let i = 0; i < w * h; i++) {
    const v = height[i];
    if (v > 0) any = true;
    const n = packHeight(v);
    rgba[i * 4] = n >> 8; // high byte
    rgba[i * 4 + 1] = n & 0xff; // low byte
    rgba[i * 4 + 2] = 0;
    rgba[i * 4 + 3] = 255; // opaque so the byte pair round-trips losslessly
  }
  if (!any) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/**
 * Decode a height PNG back into an R-channel Float32 array (length w·h), or null
 * on any failure (the layer just loads flat — no worse than before persistence).
 */
export async function decodeHeightField(
  blob: Blob,
  w: number,
  h: number,
): Promise<Float32Array | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bmp.close?.();
      return null;
    }
    ctx.drawImage(bmp, 0, 0);
    bmp.close?.();
    const data = ctx.getImageData(0, 0, w, h).data;
    const out = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const packed = (data[i * 4] << 8) | data[i * 4 + 1];
      out[i] = unpackHeight(packed);
    }
    return out;
  } catch {
    return null;
  }
}
