/**
 * color — small color helpers for the engine.
 * Channels are 0..1 (straight alpha unless noted; the GPU side premultiplies).
 */

export type Rgb = [number, number, number];

/**
 * sRGB ⇄ linear-light transfer (the exact IEC 61966-2-1 piecewise curve).
 * Scene-linear float documents store linear-light premultiplied color; these
 * convert at the boundaries (brush/fill/import in, display/export/eyedropper
 * out). 8-bit documents stay sRGB-encoded and never call these.
 */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  const x = c < 0 ? 0 : c;
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/** Linear value at which the sRGB byte steps from b to b+1 (b = 0..254). */
let srgbByteSteps: Float64Array | null = null;
/** The byte at the start of each of SRGB_BUCKETS equal slices of 0..1. */
let srgbByteStart: Uint8Array | null = null;
const SRGB_BUCKETS = 4096;

/**
 * `linearToSrgb(c) * 255` rounded to a byte, without a Math.pow per call
 * (2026-12-11): a slice table gives the byte at most one or two steps short,
 * and the exact step points finish it. A 640×480 save thumbnail of a float
 * drawing spent ~60 ms in Math.pow.
 */
export function linearToSrgbByte(c: number): number {
  if (!(c > 0)) return 0; // also NaN
  if (c >= 1) return 255;
  let steps = srgbByteSteps;
  let start = srgbByteStart;
  if (!steps || !start) {
    steps = new Float64Array(255);
    for (let b = 0; b < 255; b++) steps[b] = srgbToLinear((b + 0.5) / 255);
    start = new Uint8Array(SRGB_BUCKETS);
    let b = 0;
    for (let k = 0; k < SRGB_BUCKETS; k++) {
      const x = k / SRGB_BUCKETS;
      while (b < 255 && x >= steps[b]) b++;
      start[k] = b;
    }
    srgbByteSteps = steps;
    srgbByteStart = start;
  }
  let b = start[(c * SRGB_BUCKETS) | 0];
  while (b < 255 && c >= steps[b]) b++;
  return b;
}

/** Linearize the rgb of a 0..1 sRGB triple (alpha is light-independent). */
export function rgbToLinear(c: Rgb): Rgb {
  return [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
}

/**
 * GLSL helpers (`srgb2lin`/`lin2srgb`, vec3) for shaders that must wrap their
 * math in sRGB while storage is linear (blend modes, adjustments) or convert on
 * present. Inject once near the top of a fragment shader.
 */
export const SRGB_GLSL = `
vec3 srgb2lin(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(hi, lo, step(c, vec3(0.04045)));
}
vec3 lin2srgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, step(c, vec3(0.0031308)));
}`;

/**
 * GLSL: re-encode an sRGB-encoded colour into Display-P3 encoding (P3 shares the
 * sRGB transfer curve, so this is a linear-light primaries rotation, sRGB→P3).
 * In-gamut sRGB maps to in-gamut P3, so the displayed colour is unchanged — this
 * is what lets a P3-tagged canvas show our sRGB content correctly. Requires
 * `SRGB_GLSL` (uses `srgb2lin`/`lin2srgb`). Matrix: linear Rec.709 → linear P3.
 */
export const P3_GLSL = `
vec3 srgb2displayP3(vec3 c) {
  vec3 lin = srgb2lin(c);
  vec3 p3 = vec3(
    dot(vec3(0.8224621, 0.1775380, 0.0000000), lin),
    dot(vec3(0.0331941, 0.9668058, 0.0000000), lin),
    dot(vec3(0.0170827, 0.0723974, 0.9105199), lin)
  );
  return lin2srgb(p3);
}`;

/** Parse "#rrggbb" (or "#rgb") to 0..1 channels. Falls back to black. */
export function hexToRgb01(hex: string): Rgb {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  let s = m[1];
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s, 16);
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

/** 0..255 byte channels to "#rrggbb". */
export function rgbBytesToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** h 0..360, s/v 0..1. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export function rgb01ToHsv(r: number, g: number, b: number): Hsv {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb01(h: number, s: number, v: number): Rgb {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

export function hsvToHex(h: number, s: number, v: number): string {
  const [r, g, b] = hsvToRgb01(h, s, v);
  return rgbBytesToHex(r * 255, g * 255, b * 255);
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = hexToRgb01(hex);
  return rgb01ToHsv(r, g, b);
}
