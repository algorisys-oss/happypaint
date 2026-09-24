import { linearToSrgb } from '../color/color';

/**
 * mixer-patch — CPU helpers for the Mixer's patch load (artist feedback round
 * 20; Photoshop's Alt-click "load the brush from the canvas"). The patch
 * itself lives on the GPU (`SmudgeRenderer.loadPatch`); the engine reads the
 * pickup back once per load, and these turn it into the Mixer strip's swatch
 * and decide whether there was anything under the brush to load.
 *
 * Input pixels are what `readPixels` gives for the pickup: `size`×`size`,
 * premultiplied, rows bottom-up, and either float linear-light (float docs)
 * or 8-bit sRGB.
 */

/**
 * `out`×`out` straight-alpha sRGB bytes, rows top-down (ready for ImageData).
 * Each output pixel box-averages its source block, weighted by coverage, so
 * a half-transparent block keeps its colour and halves its alpha.
 */
export function patchSwatch(
  pixels: Uint8Array | Float32Array,
  size: number,
  float: boolean,
  out: number,
): Uint8ClampedArray {
  const res = new Uint8ClampedArray(out * out * 4);
  const scale = float ? 1 : 1 / 255;
  for (let oy = 0; oy < out; oy++) {
    // Output row 0 is the top; GL row 0 is the bottom.
    const gy0 = Math.floor(((out - 1 - oy) * size) / out);
    const gy1 = Math.max(gy0 + 1, Math.floor(((out - oy) * size) / out));
    for (let ox = 0; ox < out; ox++) {
      const gx0 = Math.floor((ox * size) / out);
      const gx1 = Math.max(gx0 + 1, Math.floor(((ox + 1) * size) / out));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = gy0; y < gy1; y++) {
        for (let x = gx0; x < gx1; x++) {
          const i = (y * size + x) * 4;
          r += pixels[i] * scale;
          g += pixels[i + 1] * scale;
          b += pixels[i + 2] * scale;
          a += pixels[i + 3] * scale;
          n++;
        }
      }
      const o = (oy * out + ox) * 4;
      if (a <= 1e-6) continue; // fully transparent block
      // Premultiplied sums / alpha sum = the coverage-weighted straight colour.
      let sr = r / a, sg = g / a, sb = b / a;
      if (float) {
        sr = linearToSrgb(sr);
        sg = linearToSrgb(sg);
        sb = linearToSrgb(sb);
      }
      res[o] = Math.round(sr * 255);
      res[o + 1] = Math.round(sg * 255);
      res[o + 2] = Math.round(sb * 255);
      res[o + 3] = Math.round((a / n) * 255);
    }
  }
  return res;
}

/** Mean coverage (alpha) of the patch, 0..1 — 0 means nothing to load. */
export function patchCoverage(pixels: Uint8Array | Float32Array, float: boolean): number {
  const n = pixels.length / 4;
  if (n === 0) return 0;
  let a = 0;
  for (let i = 3; i < pixels.length; i += 4) a += pixels[i];
  return a / n / (float ? 1 : 255);
}
