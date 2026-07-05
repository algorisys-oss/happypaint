/**
 * median-cut — extract a representative colour palette from image pixels
 * (Procreate's "New palette from Photo"). Classic median-cut quantisation:
 * start with one box holding every opaque pixel, repeatedly split the box
 * with the widest channel range at its median until `maxColors` boxes exist,
 * then average each box. Deterministic (no seeding), O(n log n) per split on
 * an already-downscaled thumbnail — callers should feed ≤ ~100×100 pixels.
 */

import { rgbBytesToHex } from './color';

interface Box {
  /** Pixel indices into the flat [r,g,b,...] triplet array. */
  pixels: Uint32Array;
}

/** Channel (0=r,1=g,2=b) with the widest min→max range in the box. */
function widestChannel(rgb: Uint8Array, box: Box): { channel: number; range: number } {
  const min = [255, 255, 255];
  const max = [0, 0, 0];
  for (const idx of box.pixels) {
    for (let c = 0; c < 3; c++) {
      const v = rgb[idx * 3 + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }
  let channel = 0;
  let range = -1;
  for (let c = 0; c < 3; c++) {
    if (max[c] - min[c] > range) {
      range = max[c] - min[c];
      channel = c;
    }
  }
  return { channel, range };
}

/**
 * Extract up to `maxColors` hex colours from RGBA pixels, ordered by how much
 * of the image each represents (largest first). Transparent pixels (alpha
 * < 128) are ignored; returns [] for a fully transparent / empty input.
 */
export function extractPaletteColors(rgba: Uint8Array | Uint8ClampedArray, maxColors: number): string[] {
  if (maxColors < 1) return [];
  // Compact to an opaque-only rgb triplet array.
  const count = rgba.length >> 2;
  const rgb = new Uint8Array(count * 3);
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (rgba[i * 4 + 3] < 128) continue;
    rgb[n * 3] = rgba[i * 4];
    rgb[n * 3 + 1] = rgba[i * 4 + 1];
    rgb[n * 3 + 2] = rgba[i * 4 + 2];
    n++;
  }
  if (n === 0) return [];

  const all = new Uint32Array(n);
  for (let i = 0; i < n; i++) all[i] = i;
  const boxes: Box[] = [{ pixels: all }];

  while (boxes.length < maxColors) {
    // Split the most populous box that still has colour spread.
    let bestBox = -1;
    let bestScore = 0;
    for (let b = 0; b < boxes.length; b++) {
      if (boxes[b].pixels.length < 2) continue;
      const { range } = widestChannel(rgb, boxes[b]);
      const score = boxes[b].pixels.length * range;
      if (range > 0 && score > bestScore) {
        bestScore = score;
        bestBox = b;
      }
    }
    if (bestBox < 0) break; // every box is a single colour — done

    const box = boxes[bestBox];
    const { channel } = widestChannel(rgb, box);
    const sorted = Uint32Array.from(box.pixels).sort(
      (a, b) => rgb[a * 3 + channel] - rgb[b * 3 + channel],
    );
    // Split at the value boundary nearest the median — a plain median split
    // can land inside a run of identical values and smear one dominant colour
    // across both boxes (400 red + 100 blue would average to mud).
    const val = (i: number) => rgb[sorted[i] * 3 + channel];
    const med = sorted.length >> 1;
    let down = -1;
    for (let i = med; i > 0; i--) {
      if (val(i - 1) !== val(i)) {
        down = i;
        break;
      }
    }
    let up = -1;
    for (let i = med + 1; i < sorted.length; i++) {
      if (val(i - 1) !== val(i)) {
        up = i;
        break;
      }
    }
    const mid = down < 0 ? up : up < 0 ? down : med - down <= up - med ? down : up;
    if (mid <= 0 || mid >= sorted.length) break; // single value — shouldn't happen (range > 0)
    boxes.splice(bestBox, 1, { pixels: sorted.slice(0, mid) }, { pixels: sorted.slice(mid) });
  }

  boxes.sort((a, b) => b.pixels.length - a.pixels.length);
  const seen = new Set<string>();
  const colors: string[] = [];
  for (const box of boxes) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const idx of box.pixels) {
      r += rgb[idx * 3];
      g += rgb[idx * 3 + 1];
      b += rgb[idx * 3 + 2];
    }
    const len = box.pixels.length;
    const hex = rgbBytesToHex(Math.round(r / len), Math.round(g / len), Math.round(b / len));
    if (!seen.has(hex)) {
      seen.add(hex);
      colors.push(hex);
    }
  }
  return colors;
}
