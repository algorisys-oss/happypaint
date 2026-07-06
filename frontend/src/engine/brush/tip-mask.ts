/**
 * tip-mask — shared helpers that turn pixels into a brush-tip coverage mask
 * (the 128² single-channel data a `kind:'image'` tip wants). Used by both
 * "Capture brush" (canvas pixels, via the engine) and "Import image" (a picked
 * file, via the brush library), so the coverage convention and the
 * aspect-preserving fit stay identical.
 *
 * Coverage convention: dark marks = opaque, white/empty = transparent
 * (`alpha·(1−luminance)`), or `alpha·luminance` when inverted (for light-on-dark
 * source art). Browser Canvas2D does the high-quality downscale.
 */

export const TIP_SIZE = 128;

/**
 * Find the tight bbox of the meaningful coverage and contain-fit it (centred,
 * aspect-preserved, rest = 0) into a TIP_SIZE² mask. Returns null when the
 * coverage is empty (nothing worth capturing).
 */
export function coverageToTipMask(cov: Uint8Array, w: number, h: number): Uint8Array | null {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let i = 0; i < w * h; i++) {
    if (cov[i] > 8) {
      const x = i % w;
      const y = (i / w) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const src = document.createElement('canvas');
  src.width = cw;
  src.height = ch;
  const sctx = src.getContext('2d');
  if (!sctx) return null;
  const img = sctx.createImageData(cw, ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const c = cov[(minY + y) * w + (minX + x)];
      const o = (y * cw + x) * 4;
      img.data[o] = c;
      img.data[o + 1] = c;
      img.data[o + 2] = c;
      img.data[o + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);

  const S = TIP_SIZE;
  const dst = document.createElement('canvas');
  dst.width = S;
  dst.height = S;
  const dctx = dst.getContext('2d');
  if (!dctx) return null;
  dctx.fillStyle = '#000';
  dctx.fillRect(0, 0, S, S);
  const scale = Math.min(S / cw, S / ch);
  const dw = Math.max(1, Math.round(cw * scale));
  const dh = Math.max(1, Math.round(ch * scale));
  dctx.imageSmoothingEnabled = true;
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(src, 0, 0, cw, ch, (S - dw) / 2, (S - dh) / 2, dw, dh);

  const out = dctx.getImageData(0, 0, S, S).data;
  const data = new Uint8Array(S * S);
  for (let i = 0; i < S * S; i++) data[i] = out[i * 4]; // R channel = coverage
  return data;
}

/**
 * Bake a one-time shape transform into a coverage bitmap (ABR import: the
 * tip block's fixed Angle / Roundness / flips). Our stamps have no static
 * angle/aspect fields, so the faithful move is transforming the mask itself
 * once at import. Returns the transformed coverage + its new dimensions
 * (bounds grow to fit the rotation; feed the result to coverageToTipMask).
 */
export function transformCoverage(
  cov: Uint8Array,
  w: number,
  h: number,
  t: { angleDeg: number; roundnessPct: number; flipX: boolean; flipY: boolean },
): { data: Uint8Array; width: number; height: number } | null {
  const rad = (-t.angleDeg * Math.PI) / 180; // PS angle is counter-clockwise
  const squash = Math.min(1, Math.max(0.01, t.roundnessPct / 100));
  // Rotated bounding box of the squashed rect.
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const sw = w;
  const sh = h * squash;
  const outW = Math.max(1, Math.ceil(sw * cos + sh * sin));
  const outH = Math.max(1, Math.ceil(sw * sin + sh * cos));

  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d');
  if (!sctx) return null;
  const img = sctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = cov[i];
    img.data[i * 4 + 1] = cov[i];
    img.data[i * 4 + 2] = cov[i];
    img.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);

  const dst = document.createElement('canvas');
  dst.width = outW;
  dst.height = outH;
  const dctx = dst.getContext('2d');
  if (!dctx) return null;
  dctx.imageSmoothingEnabled = true;
  dctx.imageSmoothingQuality = 'high';
  dctx.translate(outW / 2, outH / 2);
  dctx.rotate(rad);
  dctx.scale(t.flipX ? -1 : 1, (t.flipY ? -1 : 1) * squash);
  dctx.drawImage(src, -w / 2, -h / 2);

  const out = dctx.getImageData(0, 0, outW, outH).data;
  const data = new Uint8Array(outW * outH);
  for (let i = 0; i < data.length; i++) data[i] = out[i * 4];
  return { data, width: outW, height: outH };
}

/**
 * Build a tip mask from an arbitrary image source (an `<img>`/`ImageBitmap`).
 * Works on straight RGBA from Canvas2D (no premultiply). Large images are capped
 * to 1024 px on the long side before scanning to bound the work.
 */
export function imageToTipMask(
  src: CanvasImageSource,
  w: number,
  h: number,
  invert: boolean | 'auto',
): Uint8Array | null {
  const cap = 1024;
  const scale = Math.min(1, cap / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * scale));
  const sh = Math.max(1, Math.round(h * scale));
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, sw, sh);
  const px = ctx.getImageData(0, 0, sw, sh).data;

  // Polarity 'auto': shape art arrives in both conventions — white-on-black/
  // transparent (light = paint) *and* dark-on-white (a grey drawing on a white
  // field, e.g. many Procreate botanical/grain shapes). A fixed flag inverts
  // one of them, painting the background and holing the mark. Decide per image:
  //   • meaningful transparency → the shape rides the alpha channel; its opaque
  //     pixels are usually light (white-on-transparent) → light = paint.
  //   • otherwise (near-opaque) → the *majority* is the background, so paint the
  //     *minority* tone: a light mean = dark ink on white → dark = paint.
  let inv: boolean;
  if (invert === 'auto') {
    let lumSum = 0;
    let opaque = 0;
    let transparent = 0;
    for (let i = 0; i < sw * sh; i++) {
      const a = px[i * 4 + 3];
      if (a < 16) {
        transparent++;
        continue;
      }
      opaque++;
      lumSum += 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    }
    const transparentFrac = transparent / (sw * sh);
    const meanLum = opaque ? lumSum / (opaque * 255) : 0;
    inv = transparentFrac > 0.15 ? true : meanLum > 0.5 ? false : true;
  } else {
    inv = invert;
  }

  const cov = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const a = px[i * 4 + 3] / 255;
    let cv = 0;
    if (a > 0) {
      const r = px[i * 4] / 255;
      const g = px[i * 4 + 1] / 255;
      const b = px[i * 4 + 2] / 255;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      cv = Math.round((inv ? a * lum : a * (1 - lum)) * 255);
    }
    cov[i] = cv;
  }
  return coverageToTipMask(cov, sw, sh);
}
