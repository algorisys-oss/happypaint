/**
 * saved-selection — named selections kept with the document (v0.194.0;
 * Photoshop's Select › Save Selection / Load Selection). Pure.
 *
 * The selection is a coverage mask (`Uint8Array`, 0..255 — see selection.ts),
 * stored as RUN LENGTHS in the document's JSON metadata — the same place
 * guides live — and so it goes everywhere that metadata goes (autosave, the
 * .happypaint file, import, export) with no blob handling. A lasso or wand
 * selection is a few runs per row; a noise-like one could be millions, so
 * encoding refuses past MAX_RLE_RUNS rather than bloat every save.
 *
 * Two formats, and the encoder picks:
 *   - hard (only 0 and 255): base-36 run lengths separated by ',',
 *     alternating unselected / selected, starting with unselected (a leading
 *     0 when the mask starts on). This is the v0.194.0 format unchanged, so a
 *     hard selection saves to the same string it always did.
 *   - soft (v0.195.0): 'b:' then ',' separated `length.value` pairs, both
 *     base 36 — one per run of equal coverage.
 * Decoding gives coverage either way (the hard format's "selected" is 255).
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

const SOFT_TAG = 'b:';

/** Run-length encode a coverage mask, or null when it is too detailed. */
export function encodeMaskRle(mask: Uint8Array): string | null {
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 0 && mask[i] !== 255) return encodeSoft(mask);
  }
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

function encodeSoft(mask: Uint8Array): string | null {
  const parts: string[] = [];
  let i = 0;
  while (i < mask.length) {
    const v = mask[i];
    let j = i + 1;
    while (j < mask.length && mask[j] === v) j++;
    parts.push(`${(j - i).toString(36)}.${v.toString(36)}`);
    if (parts.length > MAX_RLE_RUNS) return null;
    i = j;
  }
  return SOFT_TAG + parts.join(',');
}

function decodeSoft(body: string, n: number): Uint8Array | null {
  const out = new Uint8Array(n);
  let i = 0;
  for (const part of body.split(',')) {
    const m = /^([0-9a-z]+)\.([0-9a-z]+)$/.exec(part);
    if (!m) return null;
    const len = parseInt(m[1], 36);
    const v = parseInt(m[2], 36);
    if (!Number.isFinite(len) || v > 255 || i + len > n) return null;
    if (v) out.fill(v, i, i + len);
    i += len;
  }
  return i === n ? out : null;
}

/** Decode for a w×h canvas into coverage (0..255); null if it doesn't
 *  describe exactly w·h pixels. */
export function decodeMaskRle(rle: string, w: number, h: number): Uint8Array | null {
  if (!rle) return null;
  const n = w * h;
  if (rle.startsWith(SOFT_TAG)) return decodeSoft(rle.slice(SOFT_TAG.length), n);
  const out = new Uint8Array(n);
  let i = 0;
  let v = 0;
  for (const part of rle.split(',')) {
    if (!/^[0-9a-z]+$/.test(part)) return null;
    const len = parseInt(part, 36);
    if (!Number.isFinite(len) || i + len > n) return null;
    if (v) out.fill(255, i, i + len);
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

/** Image Size: nearest-neighbour resample (keeps a hard mask hard). */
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
