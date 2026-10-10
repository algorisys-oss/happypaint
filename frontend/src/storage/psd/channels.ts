import { PsdFormatError } from './bytes';
import { Compression, decodePlane, decodeRle, deflate, encodeRle, inflate, predict, unpredict } from './compression';
import { type ChannelData, ColorMode, type LayerRecord, type PsdFile } from './model';
import { labToSrgb, srgbToLab } from '../../engine/color/press-profile';
import { cmykToRgbProfile, rgbToCmykProfile } from '../../engine/color/press-profile';
import { parseCmykProfile } from '../../engine/color/icc-cmyk';
import { cmykToProofRgb, separateRgb } from '../../engine/color/cmyk';

/**
 * channels — a PSD's stored channels ⇄ 8-bit straight-alpha RGBA, for any
 * colour mode and depth. Decoding is for display and editing; the original
 * channel bytes stay in the file model, so an untouched layer is never
 * re-encoded (16-bit precision and CMYK ink values survive a round trip).
 *
 * Colour: 32-bit samples are linear light (sRGB-encoded here, alpha not).
 * CMYK goes through the file's own ICC profile when it has one, else the
 * built-in press model; Lab is D50 (the ICC PCS), as Photoshop stores it.
 */

export interface Rgba8 {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const l2s = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const s2l = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Sample `i` of a decoded plane as 0..1. */
function sampleAt(plane: Uint8Array, view: DataView, i: number, depth: number): number {
  if (depth === 8) return plane[i] / 255;
  if (depth === 16) return view.getUint16(i * 2) / 65535;
  if (depth === 32) return view.getFloat32(i * 4);
  return (plane[i >> 3] >> (7 - (i & 7))) & 1 ? 0 : 1; // 1-bit: 1 = black
}

/** How many colour channels a mode has. */
export function colorChannels(mode: number): number {
  switch (mode) {
    case ColorMode.RGB:
    case ColorMode.Lab:
      return 3;
    case ColorMode.CMYK:
      return 4;
    default:
      return 1;
  }
}

const ICC_RESOURCE = 1039;

/** CMYK → sRGB, baked once per file into a 4-D grid (17⁴) and interpolated. */
function cmykConverter(file: PsdFile): (c: number, m: number, y: number, k: number) => [number, number, number] {
  const icc = file.resources.find((r) => r.id === ICC_RESOURCE);
  let toRgb: (cmyk: number[]) => [number, number, number] = (cmyk) =>
    cmykToProofRgb(cmyk as [number, number, number, number]);
  if (icc) {
    try {
      const profile = parseCmykProfile(icc.data);
      toRgb = (cmyk) => cmykToRgbProfile(profile, cmyk);
    } catch {
      /* not a usable CMYK profile — the built-in press model it is */
    }
  }
  const G = 17;
  const lut = new Float32Array(G * G * G * G * 3);
  let o = 0;
  for (let k = 0; k < G; k++)
    for (let y = 0; y < G; y++)
      for (let m = 0; m < G; m++)
        for (let c = 0; c < G; c++) {
          const rgb = toRgb([c / (G - 1), m / (G - 1), y / (G - 1), k / (G - 1)]);
          lut[o++] = rgb[0];
          lut[o++] = rgb[1];
          lut[o++] = rgb[2];
        }
  const idx = (c: number, m: number, y: number, k: number) => (((k * G + y) * G + m) * G + c) * 3;
  return (c, m, y, k) => {
    const g = G - 1;
    const fc = c * g, fm = m * g, fy = y * g, fk = k * g;
    const c0 = Math.min(g - 1, Math.floor(fc)), m0 = Math.min(g - 1, Math.floor(fm));
    const y0 = Math.min(g - 1, Math.floor(fy)), k0 = Math.min(g - 1, Math.floor(fk));
    const dc = fc - c0, dm = fm - m0, dy = fy - y0, dk = fk - k0;
    const out: [number, number, number] = [0, 0, 0];
    for (let n = 0; n < 16; n++) {
      const bc = n & 1, bm = (n >> 1) & 1, by = (n >> 2) & 1, bk = (n >> 3) & 1;
      const w = (bc ? dc : 1 - dc) * (bm ? dm : 1 - dm) * (by ? dy : 1 - dy) * (bk ? dk : 1 - dk);
      if (w === 0) continue;
      const i = idx(c0 + bc, m0 + bm, y0 + by, k0 + bk);
      out[0] += w * lut[i];
      out[1] += w * lut[i + 1];
      out[2] += w * lut[i + 2];
    }
    return out;
  };
}

/** A per-pixel colour converter for the file's mode: samples (0..1) → sRGB 0..1. */
function converter(file: PsdFile): (v: number[]) => [number, number, number] {
  const { mode, depth } = file.header;
  const lin = depth === 32;
  switch (mode) {
    case ColorMode.RGB:
      return lin ? (v) => [l2s(clamp01(v[0])), l2s(clamp01(v[1])), l2s(clamp01(v[2]))] : (v) => [v[0], v[1], v[2]];
    case ColorMode.CMYK: {
      const conv = cmykConverter(file);
      // Stored inverted: 1.0 is no ink.
      return (v) => conv(1 - v[0], 1 - v[1], 1 - v[2], 1 - v[3]);
    }
    case ColorMode.Lab:
      return (v) => labToSrgb(v[0] * 100, v[1] * 255 - 128, v[2] * 255 - 128);
    case ColorMode.Indexed: {
      const t = file.colorModeData;
      return (v) => {
        const i = Math.round(v[0] * 255);
        return [t[i] / 255, t[256 + i] / 255, t[512 + i] / 255];
      };
    }
    default: {
      // Grayscale, duotone (its gray), bitmap, multichannel (first channel).
      return lin ? (v) => { const g = l2s(clamp01(v[0])); return [g, g, g]; } : (v) => [v[0], v[0], v[0]];
    }
  }
}

/** Indexed colour's transparent index (resource 1047), if any. */
function transparentIndex(file: PsdFile): number | null {
  const r = file.resources.find((x) => x.id === 1047);
  return r && r.data.byteLength >= 2 ? (r.data[0] << 8) | r.data[1] : null;
}

/** Planes (colour…, alpha?) → 8-bit straight RGBA. */
function planesToRgba(
  file: PsdFile,
  colour: Uint8Array[],
  alpha: Uint8Array | null,
  width: number,
  height: number,
): Uint8ClampedArray {
  const { depth } = file.header;
  const conv = converter(file);
  const views = colour.map((p) => new DataView(p.buffer, p.byteOffset, p.byteLength));
  const av = alpha && new DataView(alpha.buffer, alpha.byteOffset, alpha.byteLength);
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);
  // Fast path: 8-bit RGB / gray needs no conversion at all.
  if (depth === 8 && (file.header.mode === ColorMode.RGB || ((file.header.mode === ColorMode.Grayscale || file.header.mode === ColorMode.Duotone) && colour.length === 1))) {
    const [r, g = r, b = r] = colour;
    for (let i = 0; i < n; i++) {
      out[i * 4] = r[i];
      out[i * 4 + 1] = g[i];
      out[i * 4 + 2] = b[i];
      out[i * 4 + 3] = alpha ? alpha[i] : 255;
    }
    return out;
  }
  const vals = new Array<number>(colour.length);
  const prevVals = new Array<number>(colour.length).fill(NaN);
  const tIdx = file.header.mode === ColorMode.Indexed ? transparentIndex(file) : null;
  // Many pixels repeat (flat colour, transparency): skip the conversion when
  // the samples match the previous pixel's.
  let prev: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    let same = true;
    for (let c = 0; c < colour.length; c++) {
      const v = sampleAt(colour[c], views[c], i, depth);
      vals[c] = v;
      if (v !== prevVals[c]) same = false;
    }
    if (!same) {
      prev = conv(vals);
      for (let c = 0; c < colour.length; c++) prevVals[c] = vals[c];
    }
    const rgb = prev;
    out[i * 4] = Math.round(clamp01(rgb[0]) * 255);
    out[i * 4 + 1] = Math.round(clamp01(rgb[1]) * 255);
    out[i * 4 + 2] = Math.round(clamp01(rgb[2]) * 255);
    let a = alpha && av ? clamp01(sampleAt(alpha, av, i, depth)) : 1;
    if (tIdx !== null && Math.round(vals[0] * 255) === tIdx) a = 0;
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

const isColour = (id: number, mode: number) => id >= 0 && id < colorChannels(mode);

/** A layer's pixels as RGBA over its own rectangle (null when it has none). */
export async function decodeLayer(file: PsdFile, layer: LayerRecord): Promise<Rgba8 | null> {
  const width = layer.right - layer.left;
  const height = layer.bottom - layer.top;
  if (width <= 0 || height <= 0) return null;
  const { mode, depth, version } = file.header;
  const psb = version === 2;
  const plane = (ch: ChannelData) =>
    ch.compression < 0
      ? Promise.resolve(new Uint8Array(height * width * Math.max(1, depth / 8)))
      : decodePlane(ch.compression, ch.data, height, width, depth, psb);
  const count = colorChannels(mode);
  const colour: Uint8Array[] = [];
  for (let c = 0; c < count; c++) {
    const ch = layer.channels.find((x) => x.id === c);
    // A missing colour channel reads as 0 (Photoshop fills the same way).
    colour.push(ch ? await plane(ch) : new Uint8Array(height * width * Math.max(1, depth / 8)));
  }
  const a = layer.channels.find((x) => x.id === -1);
  const alpha = a ? await plane(a) : null;
  if (!layer.channels.some((ch) => isColour(ch.id, mode) || ch.id === -1)) return null;
  return { data: planesToRgba(file, colour, alpha, width, height), width, height };
}

export interface LayerMaskInfo {
  top: number;
  left: number;
  bottom: number;
  right: number;
  /** 0 or 255: the mask value outside its rectangle. */
  defaultColor: number;
  disabled: boolean;
  /** Mask position is relative to the layer (flag bit 0). */
  relative: boolean;
}

/** The user mask fields of a layer record's mask data. */
export function maskInfo(layer: LayerRecord): LayerMaskInfo | null {
  const m = layer.mask;
  if (m.byteLength < 18) return null;
  const v = new DataView(m.buffer, m.byteOffset, m.byteLength);
  const flags = m[17];
  return {
    top: v.getInt32(0),
    left: v.getInt32(4),
    bottom: v.getInt32(8),
    right: v.getInt32(12),
    defaultColor: m[16],
    disabled: (flags & 0x02) !== 0,
    relative: (flags & 0x01) !== 0,
  };
}

/** A layer's user mask as a gray plane over the mask rectangle. */
export async function decodeMask(file: PsdFile, layer: LayerRecord): Promise<{ info: LayerMaskInfo; data: Uint8Array } | null> {
  const info = maskInfo(layer);
  const ch = layer.channels.find((x) => x.id === -2);
  if (!info || !ch) return null;
  const width = info.right - info.left;
  const height = info.bottom - info.top;
  if (width <= 0 || height <= 0) return { info, data: new Uint8Array(0) };
  const { depth, version } = file.header;
  const plane = ch.compression < 0 ? new Uint8Array(width * height * Math.max(1, depth / 8)) : await decodePlane(ch.compression, ch.data, height, width, depth, version === 2);
  const view = new DataView(plane.buffer, plane.byteOffset, plane.byteLength);
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(clamp01(sampleAt(plane, view, i, depth)) * 255);
  return { info, data: out };
}

/**
 * The merged image's channels as raw planes at the file's depth (all of them:
 * colour, transparency, extra alpha / spot channels). `dims` overrides the
 * header's size (a shell whose header was already updated).
 */
export async function mergedPlanes(file: PsdFile, dims?: { width: number; height: number }): Promise<Uint8Array[]> {
  const m = file.merged;
  if (!m) return [];
  const { width, height } = dims ?? file.header;
  const { channels, depth, version } = file.header;
  const all = await mergedBytes(m, width, height, channels, depth, version === 2);
  const rowBytes = depth === 1 ? Math.ceil(width / 8) : width * (depth / 8);
  const planeSize = rowBytes * height;
  return Array.from({ length: channels }, (_, c) => all.slice(c * planeSize, (c + 1) * planeSize));
}

async function mergedBytes(
  m: { compression: number; data: Uint8Array },
  width: number,
  height: number,
  channels: number,
  depth: number,
  psb: boolean,
): Promise<Uint8Array> {
  const rowBytes = depth === 1 ? Math.ceil(width / 8) : width * (depth / 8);
  const planeSize = rowBytes * height;
  let all: Uint8Array;
  switch (m.compression) {
    case Compression.Raw:
      all = m.data;
      break;
    case Compression.Rle: {
      const w = psb ? 4 : 2;
      const view = new DataView(m.data.buffer, m.data.byteOffset, m.data.byteLength);
      all = new Uint8Array(planeSize * channels);
      let pos = channels * height * w;
      if (pos > m.data.byteLength) throw new PsdFormatError('The merged image is shorter than its row table');
      for (let c = 0; c < channels; c++) {
        let len = 0;
        for (let r = 0; r < height; r++) len += psb ? view.getUint32((c * height + r) * 4) : view.getUint16((c * height + r) * 2);
        const table = m.data.subarray(c * height * w, (c + 1) * height * w);
        const packed = m.data.subarray(pos, pos + len);
        const one = new Uint8Array(table.byteLength + packed.byteLength);
        one.set(table);
        one.set(packed, table.byteLength);
        all.set(decodeRle(one, height, rowBytes, psb), c * planeSize);
        pos += len;
      }
      break;
    }
    case Compression.Zip:
      all = await inflate(m.data);
      break;
    case Compression.ZipPredict: {
      const raw = await inflate(m.data);
      all = new Uint8Array(planeSize * channels);
      for (let c = 0; c < channels; c++) {
        all.set(unpredict(raw.slice(c * planeSize, (c + 1) * planeSize), height, width, depth), c * planeSize);
      }
      break;
    }
    default:
      throw new PsdFormatError(`Unknown compression ${m.compression}`);
  }
  if (all.byteLength < planeSize * channels) {
    const padded = new Uint8Array(planeSize * channels);
    padded.set(all);
    all = padded;
  }
  return all;
}

/** The merged (flattened) image as RGBA, or null when the file has none. */
export async function decodeMerged(file: PsdFile): Promise<Rgba8 | null> {
  const m = file.merged;
  if (!m) return null;
  const { width, height, channels, depth, mode, version } = file.header;
  const rowBytes = depth === 1 ? Math.ceil(width / 8) : width * (depth / 8);
  const planeSize = rowBytes * height;
  const all = await mergedBytes(m, width, height, channels, depth, version === 2);
  const count = Math.min(colorChannels(mode), channels);
  const colour = Array.from({ length: count }, (_, c) => all.subarray(c * planeSize, (c + 1) * planeSize));
  // The merged image's first extra channel is its transparency only when the
  // layer count is negative (Photoshop's flag for it).
  const info = file.layerInfo ?? file.globalBlocks.find((b) => b.layerInfo)?.layerInfo ?? null;
  const hasAlpha = channels > count && !!info && info.count < 0;
  const alpha = hasAlpha ? all.subarray(count * planeSize, (count + 1) * planeSize) : null;
  return { data: planesToRgba(file, colour, alpha, width, height), width, height };
}

// ── Encoding (edited / new layers) ────────────────────────────────────────

/** sRGB 0..1 → the file mode's samples 0..1 (CMYK inverted, as stored). */
function encoder(file: PsdFile): (r: number, g: number, b: number) => number[] {
  const { mode, depth } = file.header;
  switch (mode) {
    case ColorMode.RGB:
      return depth === 32 ? (r, g, b) => [s2l(r), s2l(g), s2l(b)] : (r, g, b) => [r, g, b];
    case ColorMode.CMYK: {
      const icc = file.resources.find((x) => x.id === ICC_RESOURCE);
      let sep = (r: number, g: number, b: number): number[] => separateRgb(r, g, b);
      if (icc) {
        try {
          const profile = parseCmykProfile(icc.data);
          sep = (r, g, b) => rgbToCmykProfile(profile, r, g, b);
        } catch {
          /* built-in press */
        }
      }
      const cache = new Map<number, number[]>();
      return (r, g, b) => {
        const key = (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
        let v = cache.get(key);
        if (!v) {
          v = sep(r, g, b).map((x) => 1 - x);
          cache.set(key, v);
        }
        return v;
      };
    }
    case ColorMode.Lab:
      return (r, g, b) => {
        const [L, A, B] = srgbToLab(r, g, b);
        return [L / 100, (A + 128) / 255, (B + 128) / 255];
      };
    default:
      // Grayscale (and modes we write as grayscale): Rec. 601 luma, as Photoshop.
      return depth === 32
        ? (r, g, b) => [0.299 * s2l(r) + 0.587 * s2l(g) + 0.114 * s2l(b)]
        : (r, g, b) => [0.299 * r + 0.587 * g + 0.114 * b];
  }
}

/** Write one 0..1 sample into a plane at the file's depth. */
function put(plane: Uint8Array, view: DataView, i: number, v: number, depth: number): void {
  if (depth === 8) plane[i] = Math.round(clamp01(v) * 255);
  else if (depth === 16) view.setUint16(i * 2, Math.round(clamp01(v) * 65535));
  else view.setFloat32(i * 4, v);
}

/**
 * RGBA (straight, 8-bit) → the file's channels: colour, then transparency
 * (-1). 8-bit is RLE (what Photoshop writes); 16 / 32-bit are ZIP with
 * prediction.
 */
export async function encodeChannels(
  file: PsdFile,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  /** 'planes' = uncompressed planes (for the merged image, which compresses all channels together). */
  as: 'channels' | 'planes' = 'channels',
): Promise<ChannelData[]> {
  const { mode, depth, version } = file.header;
  const writeMode = mode === ColorMode.Indexed || mode === ColorMode.Bitmap ? ColorMode.RGB : mode;
  const count = colorChannels(writeMode);
  const enc = encoder(file);
  const bps = depth / 8;
  const n = width * height;
  const planes = Array.from({ length: count + 1 }, () => new Uint8Array(n * bps));
  const views = planes.map((p) => new DataView(p.buffer));
  for (let i = 0; i < n; i++) {
    const v = enc(rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255);
    for (let c = 0; c < count; c++) put(planes[c], views[c], i, v[c], depth);
    put(planes[count], views[count], i, rgba[i * 4 + 3] / 255, depth);
  }
  const ids = [...Array.from({ length: count }, (_, c) => c), -1];
  if (as === 'planes') return planes.map((data, c) => ({ id: ids[c], compression: Compression.Raw, data }));
  const out: ChannelData[] = [];
  for (let c = 0; c < planes.length; c++) {
    if (depth === 8) {
      out.push({ id: ids[c], compression: Compression.Rle, data: encodeRle(planes[c], height, width, version === 2) });
    } else {
      out.push({ id: ids[c], compression: Compression.ZipPredict, data: await deflate(predict(planes[c], height, width, depth)) });
    }
  }
  return out;
}

/** A gray mask plane (8-bit) → a channel at the file's depth. */
export async function encodeMaskChannel(file: PsdFile, data: Uint8Array, width: number, height: number, id = -2): Promise<ChannelData> {
  const { depth, version } = file.header;
  const plane = new Uint8Array(width * height * (depth / 8));
  const view = new DataView(plane.buffer);
  for (let i = 0; i < width * height; i++) put(plane, view, i, data[i] / 255, depth);
  return depth === 8
    ? { id, compression: Compression.Rle, data: encodeRle(plane, height, width, version === 2) }
    : { id, compression: Compression.ZipPredict, data: await deflate(predict(plane, height, width, depth)) };
}
