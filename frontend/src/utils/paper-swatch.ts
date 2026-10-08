/**
 * paper-swatch — the paper picker's previews (v0.197.0): a patch of the sheet
 * lit from the upper left, on its sheet colour, with a granulating ultramarine
 * wash across one corner so the swatch shows how paint sits in the tooth.
 *
 * `swatchPixels` is pure (testable); `paperSwatchUrl` draws it to a canvas
 * once per paper and memoises the data URL.
 */

import { getGrain, grainTile } from '../engine/brush/brush-grain';
import { paperLooks } from '../engine/brush/paper-field';
import { paperHeights, PAPER_KINDS, type PaperKind } from '../engine/brush/paper-field';
import type { PaperPreset } from './paper-presets';

/** Swatch size (CSS px; drawn at 2× for sharp previews). */
export const SWATCH_W = 96;
export const SWATCH_H = 64;
/** Paper units per swatch pixel: ~0.14 mm, so the tooth reads at a glance. */
const UNITS_PER_PX = 0.75;
/** How strongly the relief is lit in the preview. */
const BUMP = 7;
const WASH: [number, number, number] = [0.16, 0.3, 0.68];

const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** Height samples (0..1) for a swatch of `w` × `h` px, or null for no tooth. */
function swatchHeights(preset: PaperPreset, w: number, h: number): Float32Array | null {
  const grainId = preset.paper?.grainId;
  if (!grainId) return null;
  const kind = grainId.startsWith('paper-') ? (grainId.slice(6) as PaperKind) : null;
  if (kind && PAPER_KINDS.includes(kind)) {
    // Sample the procedural field at the swatch's unit spacing (with a margin
    // for the lighting gradient), nearest texel.
    const uw = Math.ceil(w * UNITS_PER_PX) + 2;
    const uh = Math.ceil(h * UNITS_PER_PX) + 2;
    const src = paperHeights(kind, 0, 0, uw, uh);
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        out[y * w + x] = src[Math.floor(y * UNITS_PER_PX) * uw + Math.floor(x * UNITS_PER_PX)];
      }
    }
    return out;
  }
  // A classic grain: its tile at the preset's scale, as the canvas shows it.
  const pattern = getGrain(grainId);
  if (!pattern) return null;
  const tile = grainTile(pattern);
  const scale = preset.paper?.scale ?? 1;
  // Same doc-px pitch the procedural papers get at 300 dpi (units × 2.13),
  // bilinear so fine weaves don't moiré.
  const step = (UNITS_PER_PX * 2.13) / scale;
  const n = tile.size;
  const tap = (x: number, y: number) => tile.data[((y % n) + n) % n * n + (((x % n) + n) % n)] / 255;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x * step;
      const v = y * step;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const fx = u - i;
      const fy = v - j;
      const a = tap(i, j) + (tap(i + 1, j) - tap(i, j)) * fx;
      const b = tap(i, j + 1) + (tap(i + 1, j + 1) - tap(i, j + 1)) * fx;
      out[y * w + x] = a + (b - a) * fy;
    }
  }
  return out;
}

/** RGBA bytes of a preset's swatch, `w` × `h`. */
export function swatchPixels(preset: PaperPreset, w = SWATCH_W, h = SWATCH_H): Uint8ClampedArray {
  const base = hexRgb(preset.tint ?? '#ffffff');
  const hts = swatchHeights(preset, w, h);
  const strength = preset.paper?.strength ?? 0;
  // The sheet's mottle and flecks (procedural papers, v0.198.2).
  const grainId = preset.paper?.grainId ?? '';
  const pattern = grainId ? getGrain(grainId) : null;
  const kind = grainId.startsWith('paper-') ? (grainId.slice(6) as PaperKind) : null;
  let looks: Float32Array | null = null;
  let lw = 0;
  if (pattern?.look && kind && PAPER_KINDS.includes(kind)) {
    lw = Math.ceil(w * UNITS_PER_PX) + 2;
    looks = paperLooks(kind, 0, 0, lw, Math.ceil(h * UNITS_PER_PX) + 2);
  }
  const px = new Uint8ClampedArray(w * h * 4);
  // light from the upper left (y down), toward the viewer
  const L = [-0.5, -0.6, 0.62];
  const ll = Math.hypot(L[0], L[1], L[2]);
  const lx = L[0] / ll, ly = L[1] / ll, lz = L[2] / ll;
  const at = (x: number, y: number) =>
    hts![Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let lit = 1;
      let g = 0.5;
      if (hts) {
        g = at(x, y);
        const nx = (at(x - 1, y) - at(x + 1, y)) * BUMP;
        const ny = (at(x, y - 1) - at(x, y + 1)) * BUMP;
        const nl = Math.hypot(nx, ny, 1);
        const d = (nx * lx + ny * ly + lz) / nl;
        // relief + a touch of occlusion in the valleys, scaled by the paper's strength
        lit = 1 + strength * ((d - lz) * 0.9 + (g - 0.5) * 0.25);
      }
      // the wash: a band across the lower-right corner, granulating into the
      // valleys (low height) the way the live sim settles pigment
      const t = (x / w + y / h - 1.05) * 6;
      let wash = Math.min(1, Math.max(0, t)) * 0.75;
      if (hts) wash *= Math.max(0, 1 + 0.9 * strength * (1 - 2 * g));
      wash = Math.min(1, wash);
      const o = (y * w + x) * 4;
      const tone = [lit, lit, lit];
      if (looks && pattern?.look) {
        const li = (Math.floor(y * UNITS_PER_PX) * lw + Math.floor(x * UNITS_PER_PX)) * 2;
        const m = 1 + (looks[li] - 0.5) * pattern.look.mottle * 2 * strength;
        const fl = (looks[li + 1] - 0.5) * 2 * strength;
        for (let c = 0; c < 3; c++) {
          tone[c] *= m * (fl < 0 ? 1 + (pattern.look.fleck[c] - 1) * -fl : 1 + 0.12 * fl);
        }
      }
      for (let c = 0; c < 3; c++) {
        const paper = Math.min(1, base[c] * tone[c]);
        px[o + c] = Math.round(255 * paper * (1 - wash + wash * WASH[c]));
      }
      px[o + 3] = 255;
    }
  }
  return px;
}

const urlCache = new Map<string, string>();

/** A preset's swatch as a data URL (2× for sharp previews), memoised. */
export function paperSwatchUrl(preset: PaperPreset): string {
  const hit = urlCache.get(preset.id);
  if (hit) return hit;
  const w = SWATCH_W * 2;
  const h = SWATCH_H * 2;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(w, h);
  img.data.set(swatchPixels(preset, w, h));
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL('image/png');
  urlCache.set(preset.id, url);
  return url;
}
