/**
 * saved-selection — named selections kept with the document (v0.194.0;
 * Photoshop's Select › Save Selection / Load Selection). Pure.
 *
 * The selection is a binary mask (`Uint8Array`, 1 = selected), so a saved one
 * is stored as RUN LENGTHS in the document's JSON metadata — the same place
 * guides live — and so it goes everywhere that metadata goes (autosave, the
 * .happypaint file, import, export) with no blob handling. A lasso or wand
 * selection is a few runs per row; a noise-like one could be millions, so
 * encoding refuses past MAX_RLE_RUNS rather than bloat every save.
 *
 * Format: base-36 run lengths separated by ',', alternating unselected /
 * selected, starting with unselected (a leading 0 when the mask starts on).
 */

/** Past this many runs a selection is too detailed to store. */
export const MAX_RLE_RUNS = 400_000;

export interface StoredSavedSelection {
  id: string;
  name: string;
  /** The canvas size the mask was saved at (checked on load). */
  w: number;
  h: number;
  rle: string;
}

/** Run-length encode a binary mask, or null when it is too detailed. */
export function encodeMaskRle(mask: Uint8Array): string | null {
  const runs: number[] = [];
  let cur = 0;
  let len = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ? 1 : 0;
    if (v === cur) {
      len++;
      continue;
    }
    runs.push(len);
    if (runs.length > MAX_RLE_RUNS) return null;
    cur = v;
    len = 1;
  }
  runs.push(len);
  return runs.map((r) => r.toString(36)).join(',');
}

/** Decode for a w×h canvas; null if it doesn't describe exactly w·h pixels. */
export function decodeMaskRle(rle: string, w: number, h: number): Uint8Array | null {
  if (!rle) return null;
  const n = w * h;
  const out = new Uint8Array(n);
  let i = 0;
  let v = 0;
  for (const part of rle.split(',')) {
    if (!/^[0-9a-z]+$/.test(part)) return null;
    const len = parseInt(part, 36);
    if (!Number.isFinite(len) || i + len > n) return null;
    if (v) out.fill(1, i, i + len);
    i += len;
    v ^= 1;
  }
  return i === n ? out : null;
}

/**
 * Canvas Size / crop / trim: the old canvas's origin lands at (offX, offY) in
 * the new one. Pixels that fall outside are dropped; new area is unselected.
 */
export function shiftMask(mask: Uint8Array, w: number, h: number, nw: number, nh: number, offX: number, offY: number): Uint8Array {
  const out = new Uint8Array(nw * nh);
  const y0 = Math.max(0, offY);
  const y1 = Math.min(nh, h + offY);
  const x0 = Math.max(0, offX);
  const x1 = Math.min(nw, w + offX);
  for (let y = y0; y < y1; y++) {
    const src = (y - offY) * w;
    out.set(mask.subarray(src + (x0 - offX), src + (x1 - offX)), y * nw + x0);
  }
  return out;
}

/** Image Size: nearest-neighbour resample (the mask is binary). */
export function resampleMask(mask: Uint8Array, w: number, h: number, nw: number, nh: number): Uint8Array {
  if (nw === w && nh === h) return mask.slice();
  const out = new Uint8Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / nh));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(w - 1, Math.floor(((x + 0.5) * w) / nw));
      out[y * nw + x] = mask[sy * w + sx];
    }
  }
  return out;
}
