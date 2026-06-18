/**
 * selection — CPU-side selection mask math. The mask is a document-sized
 * Uint8Array (1 = selected); every selection tool produces a polygon which is
 * rasterized into the mask (even-odd scanline fill).
 */

export interface SelPoint {
  x: number;
  y: number;
}

/** Boolean combination mode for a new selection against the committed one. */
export type SelMode = 'replace' | 'add' | 'subtract' | 'intersect';

/** Rasterize a closed polygon into `mask`, writing `value` (1=add, 0=subtract). */
export function rasterizePolygon(
  mask: Uint8Array,
  width: number,
  height: number,
  points: SelPoint[],
  value: 0 | 1,
): void {
  if (points.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  const xs: number[] = [];

  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j];
      const b = points[i];
      if (a.y <= cy === b.y <= cy) continue; // edge doesn't cross this scanline
      xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xStart = Math.max(0, Math.round(xs[k]));
      const xEnd = Math.min(width - 1, Math.round(xs[k + 1]) - 1);
      if (xEnd < xStart) continue;
      mask.fill(value, y * width + xStart, y * width + xEnd + 1);
    }
  }
}

export function rectPolygon(a: SelPoint, b: SelPoint): SelPoint[] {
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ];
}

export function ellipsePolygon(a: SelPoint, b: SelPoint, segments = 64): SelPoint[] {
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const rx = Math.abs(b.x - a.x) / 2;
  const ry = Math.abs(b.y - a.y) / 2;
  const out: SelPoint[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    out.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
  }
  return out;
}

/**
 * Feather a binary mask into a soft-edged 0..255 mask via a separable box blur
 * of the given pixel radius. Returns a fresh Uint8Array (the input is unchanged
 * so boolean ops can keep operating on the crisp binary selection).
 */
export function featherMask(
  binary: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const r = Math.max(1, Math.round(radius));
  const win = 2 * r + 1;
  const clamp = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);

  const src = new Float32Array(width * height);
  for (let i = 0; i < binary.length; i++) src[i] = binary[i] ? 1 : 0;

  const tmp = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[row + clamp(k, width - 1)];
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / win;
      sum += src[row + clamp(x + r + 1, width - 1)] - src[row + clamp(x - r, width - 1)];
    }
  }

  const out = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[clamp(k, height - 1) * width + x];
    for (let y = 0; y < height; y++) {
      out[y * width + x] = Math.round(Math.min(1, sum / win) * 255);
      sum += tmp[clamp(y + r + 1, height - 1) * width + x] - tmp[clamp(y - r, height - 1) * width + x];
    }
  }
  return out;
}

/** True if any byte in the mask is set (Uint32 stride for speed). */
export function maskHasContent(mask: Uint8Array): boolean {
  const words = new Uint32Array(mask.buffer, mask.byteOffset, mask.byteLength >> 2);
  for (let i = 0; i < words.length; i++) if (words[i] !== 0) return true;
  for (let i = words.length << 2; i < mask.length; i++) if (mask[i] !== 0) return true;
  return false;
}
