/**
 * export-preview — the pixel rules behind the Export dialog's preview
 * thumbnail (v0.211.12). The preview has to show what the file will hold, so
 * it applies the same per-format treatment the exporters do:
 *
 *   - PNG, PSD   keep transparency → shown over a checkerboard.
 *   - JPEG, PPM  have no alpha     → flattened onto white.
 *   - TIFF       flattened onto white, then soft-proofed through the press
 *                (see `proofThroughLut`), because the file is CMYK inks.
 *
 * Pure functions only; the component in `components/export-preview/` owns the
 * canvas.
 */

export type ExportFormat = 'png' | 'jpeg' | 'tiff' | 'psd' | 'ppm';

/** Does this format keep the drawing's transparency? */
export const keepsTransparency = (format: ExportFormat): boolean =>
  format === 'png' || format === 'psd';

/** Fit `w × h` inside `maxW × maxH`, never upscaling, at least 1 px each way. */
export function fitPreview(
  w: number,
  h: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  if (w <= 0 || h <= 0) return { width: 1, height: 1 };
  const s = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Flatten straight-alpha RGBA onto opaque white, in place — what the JPEG,
 *  PPM and TIFF exporters get by drawing over a white fill. */
export function flattenOnWhite(rgba: Uint8ClampedArray): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    rgba[i] = Math.round(rgba[i] * a + 255 * (1 - a));
    rgba[i + 1] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
    rgba[i + 2] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
    rgba[i + 3] = 255;
  }
}
