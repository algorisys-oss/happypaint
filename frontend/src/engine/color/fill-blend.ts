import { rgbToLinear, type Rgb } from './color';

/**
 * fill-blend — compositing a CPU-side coverage mask onto a layer region.
 *
 * Fill mode (`paint-engine.fillShape`) rasterizes a silhouette to coverage and
 * then has to get it into the layer's pixels. Until v0.164.4 it *overwrote*
 * them with an opaque colour, which meant the brush Opacity slider did nothing
 * in Fill mode and overlapping fills never built up. This is the corrected
 * math: premultiplied source-over at `coverage × opacity`.
 *
 * The layer buffer is whatever `readLayerRegion` handed back — `Uint8Array`
 * (0..255 sRGB) or `Float32Array` (0..1 scene-linear). The scale and the colour
 * conversion are picked from the buffer type, so callers pass a plain sRGB
 * colour either way.
 */

export interface FillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Composite `color` onto `pixels` (a `rect`-sized region of the document)
 * wherever `coverage` — a document-sized 0..255 map — is non-zero.
 *
 * `opacity` is the brush Opacity slider (0..1); the effective alpha per pixel is
 * `coverage/255 × opacity`, so a half-covered edge pixel at half opacity gets a
 * quarter of the fill.
 *
 * Under `alphaLock` the layer's silhouette is preserved: the fill recolours what
 * is already there (lerping toward the colour by the same alpha) and leaves the
 * destination alpha alone.
 */
export function blendCoverageFill(
  pixels: Uint8Array | Float32Array,
  rect: FillRect,
  coverage: Uint8Array,
  docWidth: number,
  color: Rgb,
  opacity: number,
  alphaLock: boolean,
): void {
  const op = Math.max(0, Math.min(1, opacity));
  if (op <= 0) return;
  const float = pixels instanceof Float32Array;
  const FULL = float ? 1 : 255;
  const enc = (v: number) => (float ? v : Math.round(v));
  const c = float ? rgbToLinear(color) : color; // scene-linear docs store linear-light

  for (let y = 0; y < rect.height; y++) {
    for (let x = 0; x < rect.width; x++) {
      const cov = coverage[(rect.y + y) * docWidth + (rect.x + x)];
      if (!cov) continue;
      const a = (cov / 255) * op;
      const inv = 1 - a;
      const i = (y * rect.width + x) * 4;
      if (alphaLock) {
        // Recolour toward the fill, keeping the pixel's own alpha — so the
        // premultiplied target is the colour scaled by that existing alpha.
        const da = pixels[i + 3];
        pixels[i] = enc(c[0] * da * a + pixels[i] * inv);
        pixels[i + 1] = enc(c[1] * da * a + pixels[i + 1] * inv);
        pixels[i + 2] = enc(c[2] * da * a + pixels[i + 2] * inv);
      } else {
        // Premultiplied source-over: out = fill·alpha + dst·(1 − alpha).
        pixels[i] = enc(c[0] * FULL * a + pixels[i] * inv);
        pixels[i + 1] = enc(c[1] * FULL * a + pixels[i + 1] * inv);
        pixels[i + 2] = enc(c[2] * FULL * a + pixels[i + 2] * inv);
        pixels[i + 3] = enc(FULL * a + pixels[i + 3] * inv);
      }
    }
  }
}

/**
 * Lasso Erase (v0.258.0): erase `pixels` wherever `coverage` is non-zero, by
 * `coverage/255 × opacity`. Premultiplied destination-out: every channel
 * scales by (1 − alpha), so a half-erased pixel keeps its colour at half
 * alpha. Callers skip alpha-locked layers (erasing is blocked there, as for
 * the eraser brush).
 */
export function blendCoverageErase(
  pixels: Uint8Array | Float32Array,
  rect: FillRect,
  coverage: Uint8Array,
  docWidth: number,
  opacity: number,
): void {
  const op = Math.max(0, Math.min(1, opacity));
  if (op <= 0) return;
  const float = pixels instanceof Float32Array;
  for (let y = 0; y < rect.height; y++) {
    for (let x = 0; x < rect.width; x++) {
      const cov = coverage[(rect.y + y) * docWidth + (rect.x + x)];
      if (!cov) continue;
      const keep = 1 - (cov / 255) * op;
      const i = (y * rect.width + x) * 4;
      for (let c = 0; c < 4; c++) pixels[i + c] = float ? pixels[i + c] * keep : Math.round(pixels[i + c] * keep);
    }
  }
}

/** Anti-alias off: coverage of half or more becomes full, the rest none. */
export function hardCoverage(coverage: Uint8Array): void {
  for (let i = 0; i < coverage.length; i++) coverage[i] = coverage[i] >= 128 ? 255 : 0;
}
