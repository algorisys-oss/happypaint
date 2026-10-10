/**
 * mask-params — the parts of a PSD layer record that tune how a layer shows
 * rather than what it holds (PSD parity phase 3e):
 *
 * - **Layer mask parameters**: density (how strongly the mask hides, 0..1)
 *   and feather (a blur of the mask, in px), stored after the mask flags when
 *   flag bit 4 is set. Order per Adobe's file format spec (and psd-tools):
 *   rect · default colour · flags · [parameters] · padding | real flags …
 * - **Blending ranges** ("Blend If"): for gray and each colour channel, the
 *   source ("This Layer") and destination ("Underlying Layer") slider pairs,
 *   four bytes each: black low, black high, white low, white high.
 *
 * Pure byte functions; the engine never sees PSD bytes.
 */

export interface MaskParams {
  /** User mask density 0..1 (1 = the mask hides fully). */
  density?: number;
  /** User mask feather, px. */
  feather?: number;
  vectorDensity?: number;
  vectorFeather?: number;
}

import { FULL_RANGE, isFullRange as isFull, type BlendIf, type BlendRange } from '../../engine/look-meta';

export { FULL_RANGE, type BlendIf, type BlendRange };

/** Where the parameters sit in a mask record, and what they say. */
function locate(mask: Uint8Array): { at: number; end: number; params: MaskParams } | null {
  if (mask.byteLength < 18 || !(mask[17] & 0x10)) return null;
  const v = new DataView(mask.buffer, mask.byteOffset, mask.byteLength);
  let o = 18;
  if (o >= mask.byteLength) return null;
  const which = mask[o++];
  const params: MaskParams = {};
  const need = (n: number) => o + n <= mask.byteLength;
  if (which & 1) {
    if (!need(1)) return null;
    params.density = mask[o++] / 255;
  }
  if (which & 2) {
    if (!need(8)) return null;
    params.feather = v.getFloat64(o);
    o += 8;
  }
  if (which & 4) {
    if (!need(1)) return null;
    params.vectorDensity = mask[o++] / 255;
  }
  if (which & 8) {
    if (!need(8)) return null;
    params.vectorFeather = v.getFloat64(o);
    o += 8;
  }
  return { at: 18, end: o, params };
}

/** The mask parameters a layer's mask record carries (empty when none). */
export function readMaskParams(mask: Uint8Array): MaskParams {
  return locate(mask)?.params ?? {};
}

/** Parameter bytes for these values (none when all are at their defaults). */
function paramBytes(p: MaskParams): Uint8Array | null {
  const parts: number[] = [];
  let which = 0;
  const f64 = (x: number) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, x);
    return [...b];
  };
  if (p.density !== undefined && p.density < 1) {
    which |= 1;
    parts.push(Math.round(Math.max(0, p.density) * 255));
  }
  if (p.feather !== undefined && p.feather > 0) {
    which |= 2;
    parts.push(...f64(p.feather));
  }
  if (p.vectorDensity !== undefined && p.vectorDensity < 1) {
    which |= 4;
    parts.push(Math.round(Math.max(0, p.vectorDensity) * 255));
  }
  if (p.vectorFeather !== undefined && p.vectorFeather > 0) {
    which |= 8;
    parts.push(...f64(p.vectorFeather));
  }
  return which ? new Uint8Array([which, ...parts]) : null;
}

/**
 * The mask record with its parameters replaced by `p` (flag bit 4 set or
 * cleared to match); everything else — rect, flags, real-mask data,
 * padding — is kept byte for byte.
 */
export function writeMaskParams(mask: Uint8Array, p: MaskParams): Uint8Array {
  if (mask.byteLength < 18) return mask;
  const old = locate(mask);
  const head = mask.slice(0, 18);
  const tail = mask.slice(old ? old.end : 18);
  const bytes = paramBytes(p);
  head[17] = bytes ? head[17] | 0x10 : head[17] & ~0x10;
  const out = new Uint8Array(head.byteLength + (bytes?.byteLength ?? 0) + tail.byteLength);
  out.set(head, 0);
  if (bytes) out.set(bytes, 18);
  out.set(tail, 18 + (bytes?.byteLength ?? 0));
  return out;
}

/** A layer record's blending ranges, or null when they let everything through. */
export function readBlendIf(ranges: Uint8Array): BlendIf | null {
  if (ranges.byteLength < 8) return null;
  const out: BlendIf = [];
  for (let o = 0; o + 8 <= ranges.byteLength; o += 8) {
    out.push({
      src: [...ranges.subarray(o, o + 4)] as BlendRange,
      dst: [...ranges.subarray(o + 4, o + 8)] as BlendRange,
    });
  }
  return out.every((r) => isFull(r.src) && isFull(r.dst)) ? null : out;
}

/** Blending-range bytes for `b` over `channels` colour channels (+ gray). */
export function writeBlendIf(b: BlendIf | null | undefined, channels: number): Uint8Array {
  const n = channels + 1;
  const out = new Uint8Array(n * 8);
  for (let i = 0; i < n; i++) {
    const r = b?.[i] ?? { src: FULL_RANGE, dst: FULL_RANGE };
    out.set(r.src, i * 8);
    out.set(r.dst, i * 8 + 4);
  }
  return out;
}

/** True when the two say the same (absent ≡ all full). */
export function sameBlendIf(a: BlendIf | null | undefined, b: BlendIf | null | undefined): boolean {
  const norm = (x: BlendIf | null | undefined) => (x && !x.every((r) => isFull(r.src) && isFull(r.dst)) ? x : null);
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return !na && !nb;
  const len = Math.max(na.length, nb.length);
  for (let i = 0; i < len; i++) {
    const x = na[i] ?? { src: FULL_RANGE, dst: FULL_RANGE };
    const y = nb[i] ?? { src: FULL_RANGE, dst: FULL_RANGE };
    if (x.src.some((v, j) => v !== y.src[j]) || x.dst.some((v, j) => v !== y.dst[j])) return false;
  }
  return true;
}

/**
 * Blend If's weight for one value (0..255) through one slider pair: 0 below
 * the black low, ramping to 1 at black high, 1 to white low, ramping to 0 at
 * white high. Unsplit sliders cut hard. (The shader does the same per pixel.)
 */
export function blendRangeWeight(r: BlendRange, v: number): number {
  const [bl, bh, wl, wh] = r;
  if (v < bl || v > wh) return 0;
  if (v < bh) return (v - bl) / (bh - bl);
  if (v > wl) return (wh - v) / (wh - wl);
  return 1;
}
