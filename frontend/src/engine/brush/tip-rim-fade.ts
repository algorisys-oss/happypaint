/**
 * Fade an image tip to zero at its inscribed circle (v0.258.3). A tip whose
 * glow still has value at the square's edge stamps a faint square around every
 * dab; with rotation jitter the squares turn and show as boxes along the
 * stroke (Soft Skin: about 17/255 left at the rim). Values inside `start` of
 * the radius are kept; from there to the rim they fall smoothly to 0, and the
 * corners outside the circle are 0.
 */
export function fadeTipRim(src: Uint8Array, side: number, start = 0.78): Uint8Array {
  const out = new Uint8Array(src.length);
  const c = (side - 1) / 2;
  const r = c; // to the centres of the edge pixels, so they reach 0
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const d = Math.hypot(x - c, y - c) / r; // 0 at the centre, 1 at the rim
      const i = y * side + x;
      if (d <= start) out[i] = src[i];
      else if (d >= 1) out[i] = 0;
      else {
        const t = (d - start) / (1 - start);
        out[i] = Math.round(src[i] * (1 - t * t * (3 - 2 * t))); // smoothstep down
      }
    }
  }
  return out;
}

/** The same, from and to the base64 bytes a baked tip is stored as. */
export function fadeTipRimBase64(base64: string): string {
  const bin = atob(base64);
  const src = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) src[i] = bin.charCodeAt(i);
  const side = Math.round(Math.sqrt(src.length));
  const out = fadeTipRim(src, side);
  let s = '';
  for (let i = 0; i < out.length; i++) s += String.fromCharCode(out[i]);
  return btoa(s);
}
