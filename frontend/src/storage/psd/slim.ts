import { Writer } from './bytes';
import { Compression, decodePlane, deflate, encodeRle, predict } from './compression';
import { mergedPlanes } from './channels';
import { ColorMode, type ChannelData, type LayerRecord, type PsdFile } from './model';

/**
 * slim — keeping a PSD's own data small without losing any of it
 * (docs/psd-parity-spec.md §"Stored compactly", v0.241.24).
 *
 * A PSD import keeps each layer's original record so an untouched layer goes
 * back to Photoshop as it came (engine/psd-meta.ts). Most of a record is its
 * pixels, which happypaint also holds as tiles: a 127 MB PSD stored 107 MB of
 * them twice. Two lossless steps, 8-bit only (16/32-bit records are already
 * ZIP, and their samples are finer than our tiles):
 *
 * - **slim**: a layer whose pixels our tiles hold exactly drops its colour and
 *   alpha channel data. Exactly = an RGB layer inside the canvas whose alpha is
 *   only 0 or 255: an 8-bit layer is stored premultiplied, which keeps an
 *   opaque pixel to the bit but rounds a semi-transparent one. The channel
 *   entries stay, empty, so the record keeps its shape; export refills them
 *   from the layer's pixels. The colour under a fully transparent pixel is not
 *   kept (it is invisible, and Photoshop shows it only through tools that
 *   reveal hidden colour).
 * - **compact**: every other 8-bit channel, and the merged image, is stored as
 *   ZIP with prediction when that is smaller than Photoshop's RLE. Export turns
 *   it back into RLE, so the file Photoshop gets has the same pixels.
 */

/** Can `rec` drop its colour + alpha data? `rgba` is its decoded pixels. */
export function canSlim(file: PsdFile, rec: LayerRecord, rgba: Uint8ClampedArray | null): boolean {
  const { mode, depth, width, height } = file.header;
  if (depth !== 8 || mode !== ColorMode.RGB || !rgba) return false;
  if (rec.left < 0 || rec.top < 0 || rec.right > width || rec.bottom > height) return false;
  if (rec.right <= rec.left || rec.bottom <= rec.top) return false;
  // Exactly the layer's pixels, or no decision (a detached or foreign buffer).
  if (rgba.length !== (rec.right - rec.left) * (rec.bottom - rec.top) * 4) return false;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 0 && rgba[i] !== 255) return false;
  return true;
}

/** `rec` without its colour + alpha data: the entries stay, empty (mask channels are kept). */
export function slimRecord(rec: LayerRecord): LayerRecord {
  return {
    ...rec,
    channels: rec.channels.map((c) => (c.id >= -1 ? { id: c.id, compression: Compression.Raw, data: new Uint8Array(0) } : c)),
  };
}

/** zlib deflate; the import passes a worker pool's (utils/png-pool.ts). It may take the input's buffer. */
export type Zip = (bytes: Uint8Array) => Promise<Uint8Array>;

/** Channels stored in fewer bytes than this stay as they are. */
const MIN_COMPACT_BYTES = 64 * 1024;

/** The 8-bit colour + alpha channels of `rec` as ZIP-with-prediction, where that is smaller. */
export async function compactRecord(rec: LayerRecord, psb: boolean, zip: Zip = deflate): Promise<LayerRecord> {
  const w = rec.right - rec.left;
  const h = rec.bottom - rec.top;
  if (w <= 0 || h <= 0) return rec;
  // Channels at once: with a worker pool, each deflates on its own core.
  const channels = await Promise.all(
    rec.channels.map(async (c): Promise<ChannelData> => {
      // Small already (an empty or flat channel is a few bytes a row in RLE):
      // re-compressing it would cost a full plane of work to save next to nothing.
      if (c.id < -1 || c.data.byteLength < MIN_COMPACT_BYTES || (c.compression !== Compression.Rle && c.compression !== Compression.Raw)) return c;
      const plane = await decodePlane(c.compression, c.data, h, w, 8, psb);
      const z = await zip(predict(plane, h, w, 8));
      return z.byteLength < c.data.byteLength ? { id: c.id, compression: Compression.ZipPredict, data: z } : c;
    }),
  );
  return { ...rec, channels };
}

/**
 * For writing an 8-bit file: ZIP colour + alpha channels back to RLE, as
 * Photoshop writes them (some readers expect it). Same pixels. Leaves 16/32-bit
 * and mask channels alone.
 */
export async function rleRecord(rec: LayerRecord, depth: number, psb: boolean): Promise<LayerRecord> {
  if (depth !== 8) return rec;
  const w = rec.right - rec.left;
  const h = rec.bottom - rec.top;
  if (w <= 0 || h <= 0) return rec;
  if (!rec.channels.some((c) => c.id >= -1 && (c.compression === Compression.Zip || c.compression === Compression.ZipPredict))) return rec;
  const channels: ChannelData[] = [];
  for (const c of rec.channels) {
    if (c.id < -1 || (c.compression !== Compression.Zip && c.compression !== Compression.ZipPredict)) {
      channels.push(c);
      continue;
    }
    const plane = await decodePlane(c.compression, c.data, h, w, 8, psb);
    channels.push({ id: c.id, compression: Compression.Rle, data: encodeRle(plane, h, w, psb) });
  }
  return { ...rec, channels };
}

/** The merged image as ZIP with prediction, where that is smaller (8-bit RLE only). */
export async function compactMerged(file: PsdFile, zip: Zip = deflate): Promise<PsdFile> {
  const m = file.merged;
  if (!m || m.compression !== Compression.Rle || file.header.depth !== 8) return file;
  const planes = await mergedPlanes(file);
  const { width, height } = file.header;
  const w = new Writer();
  for (const p of planes) w.bytes(predict(p, height, width, 8));
  const z = await zip(w.result());
  return z.byteLength < m.data.byteLength ? { ...file, merged: { compression: Compression.ZipPredict, data: z } } : file;
}

/** The merged image back to RLE for writing an 8-bit file (inverse of compactMerged). */
export async function rleMerged(file: PsdFile): Promise<PsdFile> {
  const m = file.merged;
  if (!m || file.header.depth !== 8 || (m.compression !== Compression.Zip && m.compression !== Compression.ZipPredict)) return file;
  const planes = await mergedPlanes(file);
  return { ...file, merged: { compression: Compression.Rle, data: rleImage(planes, file.header.height, file.header.width, file.header.version === 2) } };
}

/** 8-bit planes as an image-data section: every channel's row table, then every channel's rows. */
export function rleImage(planes: Uint8Array[], rows: number, rowBytes: number, psb: boolean): Uint8Array {
  const tables: Uint8Array[] = [];
  const datas: Uint8Array[] = [];
  const t = rows * (psb ? 4 : 2);
  for (const p of planes) {
    const enc = encodeRle(p, rows, rowBytes, psb);
    tables.push(enc.subarray(0, t));
    datas.push(enc.subarray(t));
  }
  const w = new Writer();
  tables.forEach((x) => w.bytes(x));
  datas.forEach((x) => w.bytes(x));
  return w.result();
}

/** Fill a slim record's empty colour + alpha entries from straight RGBA covering its bounds. */
export function refillSlim(rec: LayerRecord, fresh: ChannelData[]): LayerRecord {
  const byId = new Map(fresh.map((c) => [c.id, c]));
  return {
    ...rec,
    channels: rec.channels.map((c) => (c.id >= -1 ? (byId.get(c.id) ?? c) : c)),
  };
}
