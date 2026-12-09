import type { Layer as AgLayer } from 'ag-psd';
import { vectorMaskFromPsd } from './vector-mask-map';
import { readBlendIf, readMaskParams } from './mask-params';
import type { StoredNode, StoredPsdDoc } from '../document-db';
import { blendFromPsd } from '../../engine/psd-blend';
import { adjustmentFromPsd, fillFromPsd } from '../psd-map';
import { psdToStyles } from '../psd-effects';
import { agLayerOf, readResources } from './blocks';
import { toBlendMode } from 'ag-psd/dist-es/helpers';
import { colorChannels, decodeLayer, decodeMask, decodeMerged } from './channels';
import { encodeRecords } from './layer-raw';
import { canSlim, compactMerged, compactRecord, slimRecord, type Zip } from './slim';
import { ColorMode, type LayerRecord, type PsdFile } from './model';
import { readPsdFile } from './read';
import { writePsdFile } from './write';
import { guidesFromPsd } from '../psd-file';
import { packTile, TILE_SIZE } from '../../engine/history/tile-grid';
import { mapPool } from '../../utils/map-pool';
import { deflatePooled, encodePngPooled } from '../../utils/png-pool';

/**
 * import — a PSD / PSB as our stored layer tree (docs/psd-parity-spec.md,
 * phase 2). Every colour mode and depth opens; what we can edit today
 * (pixels, groups, masks, blend modes, opacity, styles, the adjustment and
 * fill kinds psd-map knows) is mapped, and every layer keeps its original
 * record (`psd.raw`) so export can write it back unchanged. Text, smart
 * objects and shapes show as Photoshop rendered them until their phases make
 * them editable.
 */

export interface PsdImport {
  name: string;
  width: number;
  height: number;
  dpi?: number;
  /** The file's bits per channel (1, 8, 16, 32). */
  bitDepth: number;
  layers: StoredNode[];
  guides?: { id: string; x: number; y: number; angle: number }[];
  /** The original file around its layers, for export (absent with keep 'none'). */
  psd?: StoredPsdDoc;
  /** Things the artist should know, for one notice after opening. */
  notices: string[];
}

/**
 * How much of the PSD's own data a drawing keeps (v0.241.24):
 * - `compact` (default): all of it, stored losslessly smaller (slim.ts);
 * - `full`: all of it as the file had it (drawings imported before v0.241.24);
 * - `none`: none — the drawing is plain happypaint, and PSD export writes it
 *   as a new file (Settings ▸ "Keep Photoshop data", off).
 */
export type PsdKeep = 'compact' | 'full' | 'none';

export type ToPng = (rgba: Uint8ClampedArray, width: number, height: number) => Promise<Blob>;

/** The default encoder: exact straight RGBA → PNG, on a few workers
 *  (utils/png-encode.ts, png-pool.ts). */
export const canvasPng: ToPng = (rgba, width, height) => encodePngPooled(rgba, width, height);

/** Place `src` at (left, top) on a full-document RGBA buffer (clipped). */
function placeOnCanvas(
  src: Uint8ClampedArray | Uint8Array,
  sw: number,
  sh: number,
  left: number,
  top: number,
  dw: number,
  dh: number,
  channels: 1 | 4,
  fill = 0,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dw * dh * 4);
  if (fill) out.fill(fill);
  for (let y = Math.max(0, -top); y < sh && top + y < dh; y++) {
    for (let x = Math.max(0, -left); x < sw && left + x < dw; x++) {
      const s = y * sw + x;
      const d = ((top + y) * dw + left + x) * 4;
      if (channels === 4) {
        out[d] = src[s * 4];
        out[d + 1] = src[s * 4 + 1];
        out[d + 2] = src[s * 4 + 2];
        out[d + 3] = src[s * 4 + 3];
      } else {
        out[d] = out[d + 1] = out[d + 2] = src[s];
        out[d + 3] = 255;
      }
    }
  }
  return out;
}

/**
 * A layer's pixels (its own rectangle, placed at left / top) as the stored
 * form a save writes: the non-empty 256² tiles of the document grid. Tiles are
 * cut straight from the layer with row copies — building a document-sized
 * buffer first cost seconds per layer on a 5000 × 3333 file.
 */
async function layerTiles(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  left: number,
  top: number,
  w: number,
  h: number,
  toPng: ToPng,
): Promise<{ key: number; png: Blob }[]> {
  const cut: { key: number; tile: Uint8ClampedArray; tw: number; th: number }[] = [];
  const x0 = Math.max(0, left), y0 = Math.max(0, top);
  const x1 = Math.min(w, left + sw), y1 = Math.min(h, top + sh);
  if (x1 <= x0 || y1 <= y0) return [];
  for (let ty = Math.floor(y0 / TILE_SIZE); ty * TILE_SIZE < y1; ty++) {
    for (let tx = Math.floor(x0 / TILE_SIZE); tx * TILE_SIZE < x1; tx++) {
      const tX = tx * TILE_SIZE, tY = ty * TILE_SIZE;
      const tw = Math.min(TILE_SIZE, w - tX), th = Math.min(TILE_SIZE, h - tY);
      // The part of this tile the layer covers.
      const cx0 = Math.max(tX, x0), cx1 = Math.min(tX + tw, x1);
      const cy0 = Math.max(tY, y0), cy1 = Math.min(tY + th, y1);
      if (cx1 <= cx0 || cy1 <= cy0) continue;
      const tile = new Uint8ClampedArray(tw * th * 4);
      let any = false;
      for (let y = cy0; y < cy1; y++) {
        const from = ((y - top) * sw + (cx0 - left)) * 4;
        const row = src.subarray(from, from + (cx1 - cx0) * 4);
        if (!any) for (let k = 3; k < row.length; k += 4) if (row[k]) { any = true; break; }
        tile.set(row, ((y - tY) * tw + (cx0 - tX)) * 4);
      }
      if (any) cut.push({ key: packTile(tx, ty), tile, tw, th });
    }
  }
  // PNG encoding is most of an import; the browser's encoder runs off the
  // main thread, so several at once (a few, to bound the memory in flight).
  return mapPool(cut, TILE_ENCODES, async (t) => ({ key: t.key, png: await toPng(t.tile, t.tw, t.th) }));
}

/** Tiles PNG-encoded at once during an import (spread over the worker pool). */
const TILE_ENCODES = 12;

const SECTION_OPEN = 1;
const SECTION_CLOSED = 2;
const SECTION_END = 3;

/** Block keys whose content we only show as Photoshop's pixels for now. */
const SHOWN_AS_PIXELS: Record<string, string> = {
  TySh: 'text',
  SoLd: 'smart objects',
  PlLd: 'smart objects',
  SoLE: 'smart objects',
  vstk: 'shapes',
  vogk: 'shapes',
};

export async function importPsd(
  buffer: ArrayBuffer | Uint8Array,
  fallbackName: string,
  toPng: ToPng = canvasPng,
  /** Called as each layer is done (a big file takes seconds). */
  onProgress?: (done: number, total: number) => void,
  keep: PsdKeep = 'compact',
  /** Deflate for compacting: the worker pool (in place where there are no workers). */
  zip: Zip = deflatePooled,
): Promise<PsdImport> {
  const file = readPsdFile(buffer);
  const { width: w, height: h, mode, depth, version } = file.header;
  const psb = version === 2;
  const ctx = { width: w, height: h };
  const res = readResources(file) as {
    resolutionInfo?: { horizontalResolution?: number; horizontalResolutionUnit?: string };
    gridAndGuidesInformation?: { guides?: { location: number; direction: 'horizontal' | 'vertical' }[] };
    globalAngle?: number;
    globalAltitude?: number;
  };
  const light = { angle: res.globalAngle ?? 120, altitude: res.globalAltitude ?? 30 };
  const notices = new Set<string>();
  const shownAsPixels = new Set<string>();

  // Where the layers live: the layer info section, or (16 / 32-bit) a global block.
  const block = file.globalBlocks.find((b) => b.layerInfo && b.layerInfo.layers.length);
  const records: LayerRecord[] = file.layerInfo?.layers.length ? file.layerInfo.layers : (block?.layerInfo?.layers ?? []);
  const layersIn: StoredPsdDoc['layersIn'] = file.layerInfo?.layers.length ? 'main' : ((block?.key as StoredPsdDoc['layersIn']) ?? 'main');
  // The merged image is the biggest single deflate: it runs alongside the
  // layers rather than after them. (Awaited at the end; the catch only keeps a
  // failure from being reported twice if the import stops before that.)
  const mergedCompaction = keep === 'compact' ? compactMerged(file, zip) : null;
  mergedCompaction?.catch(() => {});
  /** Layer records still compacting (see layerNode). */
  const pendingRecords: Promise<void>[] = [];

  /** A layer's record as `keep` stores it. `rgba` = its decoded pixels, when it has them. */
  const keptRecord = async (rec: LayerRecord, rgba: Uint8ClampedArray | null): Promise<StoredNode['psd']> => {
    if (keep === 'full' || depth !== 8) return { raw: new Blob([encodeRecords([rec], psb) as Uint8Array<ArrayBuffer>]) };
    const slim = canSlim(file, rec, rgba);
    const kept = slim ? slimRecord(rec) : await compactRecord(rec, psb, zip);
    return {
      raw: new Blob([encodeRecords([kept], psb) as Uint8Array<ArrayBuffer>]),
      compact: true,
      ...(slim ? { slim: true as const } : {}),
    };
  };

  const layerNode = async (rec: LayerRecord, ag: AgLayer): Promise<StoredNode> => {
    const styles = psdToStyles(ag.effects, ag.fillOpacity, ctx, light);
    const blendMode = blendFromPsd(ag.blendMode);
    const node: StoredNode = {
      id: crypto.randomUUID(),
      name: ag.name ?? 'Layer',
      visible: !ag.hidden,
      opacity: rec.opacity / 255,
      blendMode: blendMode === 'pass-through' ? 'normal' : blendMode,
      clipped: rec.clipping === 1,
      ...(styles ? { styles } : {}),
      ...(ag.layerColor && ag.layerColor !== 'none' ? { colorLabel: ag.layerColor } : {}),
    };
    const lock = ag.protected;
    if (lock?.composite || (lock?.position && lock?.transparency)) node.locked = true;
    else if (lock?.transparency) node.alphaLock = true;
    // A shape's origination data (vogk) rides vector masks on ordinary layers
    // too; only a real shape layer (a fill) is "a shape shown as pixels".
    for (const b of rec.blocks) {
      if (b.key === 'vogk' && !ag.vectorFill) continue;
      if (SHOWN_AS_PIXELS[b.key]) shownAsPixels.add(SHOWN_AS_PIXELS[b.key]);
    }
    // A vector mask on an ordinary layer comes in live (phase 3e). A shape
    // layer's pixels are already cut to its path and stay as they are.
    if (ag.vectorMask && !ag.vectorFill && ag.vectorMask.paths.length) node.vectorMask = vectorMaskFromPsd(ag.vectorMask);
    // Knockout (Blending Options): one byte, 1 shallow / 2 deep. Read raw —
    // ag-psd folds it to a boolean.
    const knko = rec.blocks.find((b) => b.key === 'knko')?.data[0];
    if (knko === 1) node.knockout = 'shallow';
    else if (knko === 2) node.knockout = 'deep';
    // Adjustment and fill layers we can rebuild come in live (psd-map.ts). A
    // fill with a vector mask is a shape layer: it keeps Photoshop's pixels.
    const live =
      ag.vectorFill && !ag.vectorStroke && !ag.vectorMask
        ? fillFromPsd(ag.vectorFill, ctx)
        : ag.adjustment
          ? adjustmentFromPsd(ag.adjustment)
          : null;
    let pixels: Uint8ClampedArray | null = null;
    if (live) {
      node.adjustmentKind = live.kind;
      node.adjustmentParams = live.params;
    } else {
      if (ag.adjustment) shownAsPixels.add('some adjustment layers');
      const img = await decodeLayer(file, rec);
      pixels = img?.data ?? null;
      if (img) node.tiles = await layerTiles(img.data, img.width, img.height, rec.left, rec.top, w, h, toPng);
    }
    const mask = await decodeMask(file, rec);
    if (mask) {
      const mw = mask.info.right - mask.info.left;
      const mh = mask.info.bottom - mask.info.top;
      const full = placeOnCanvas(mask.data, mw, mh, mask.info.left, mask.info.top, w, h, 1, mask.info.defaultColor);
      for (let i = 3; i < full.length; i += 4) full[i] = 255; // a mask is opaque gray
      // Every tile present (a missing mask tile would read as hidden).
      node.maskTiles = await layerTiles(full, w, h, 0, 0, w, h, toPng);
      if (mask.info.disabled) node.maskEnabled = false;
      // Properties ▸ Masks: density and feather (phase 3e).
      const mp = readMaskParams(rec.mask);
      if (mp.density !== undefined && mp.density < 1) node.maskDensity = mp.density;
      if (mp.feather !== undefined && mp.feather > 0) node.maskFeather = mp.feather;
    }
    // Blend If, for RGB files: CMYK and Lab ranges are per ink / per
    // component, which our RGB layers can't express (they still round-trip
    // untouched in the record).
    if (file.header.mode === ColorMode.RGB) {
      const bif = readBlendIf(rec.blendRanges);
      if (bif) node.blendIf = bif;
    }
    // Compacting deflates in workers: started here, awaited at the end, so the
    // next layers decode and tile meanwhile. (The slim check runs now, before
    // the first await, while `pixels` is this layer's.)
    if (keep !== 'none') {
      const done = keptRecord(rec, pixels).then((p) => {
        node.psd = p;
      });
      done.catch(() => {}); // reported once, by the Promise.all below
      pendingRecords.push(done);
    }
    return node;
  };

  // Records run bottom to top; a group is its end marker (below its children)
  // and its folder record (above them).
  const stack: { end: LayerRecord | null; children: StoredNode[] }[] = [{ end: null, children: [] }];
  let done = 0;
  for (const rec of records) {
    onProgress?.(done++, records.length);
    const ag = agLayerOf(rec, ctx, 'Layer');
    const type = ag.sectionDivider?.type ?? 0;
    if (type === SECTION_END) {
      stack.push({ end: rec, children: [] });
      continue;
    }
    if (type === SECTION_OPEN || type === SECTION_CLOSED) {
      const frame = stack.length > 1 ? stack.pop()! : { end: null, children: [] };
      const styles = psdToStyles(ag.effects, ag.fillOpacity, ctx, light);
      const group: StoredNode = {
        id: crypto.randomUUID(),
        name: ag.name ?? 'Group',
        visible: !ag.hidden,
        opacity: rec.opacity / 255,
        blendMode: blendFromPsd(ag.sectionDivider?.key ? (toBlendMode as Record<string, string>)[ag.sectionDivider.key] : ag.blendMode),
        children: frame.children,
        ...(styles ? { styles } : {}),
        ...(ag.layerColor && ag.layerColor !== 'none' ? { colorLabel: ag.layerColor } : {}),
        ...(type === SECTION_CLOSED ? { collapsed: true } : {}),
        ...(ag.protected?.composite ? { locked: true } : {}),
        ...(keep !== 'none' ? { psd: { raw: new Blob([encodeRecords(frame.end ? [frame.end, rec] : [rec], psb) as Uint8Array<ArrayBuffer>]) } } : {}),
      };
      stack[stack.length - 1].children.push(group);
      continue;
    }
    stack[stack.length - 1].children.push(await layerNode(rec, ag));
  }
  await Promise.all(pendingRecords);
  // Unbalanced markers: fold any open frame into its parent rather than lose it.
  while (stack.length > 1) {
    const frame = stack.pop()!;
    stack[stack.length - 1].children.push(...frame.children);
  }
  const layers = stack[0].children;

  // A file saved without layers is all merged image: one Background layer.
  if (layers.length === 0) {
    const merged = await decodeMerged(file);
    if (merged) {
      layers.push({
        id: crypto.randomUUID(),
        name: 'Background',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        clipped: false,
        png: await toPng(merged.data, w, h),
        // An empty record = "this is the file's merged image": exported
        // untouched, the file stays flattened and keeps its own pixels.
        ...(keep !== 'none' ? { psd: { raw: new Blob([]) } } : {}),
      });
    }
  }

  if (keep === 'none') {
    // Nothing goes back to Photoshop as it came, so the notices below that
    // promise it would be wrong; one line says what happens instead.
    if (mode !== ColorMode.RGB || depth > 8 || shownAsPixels.size) {
      notices.add(
        'Photoshop data isn’t kept (Settings ▸ Keep Photoshop data is off). This drawing opens as plain happypaint layers; exporting it as PSD writes them as a new 8-bit RGB file.',
      );
    }
  } else if (mode !== ColorMode.RGB) {
    const label = ({ [ColorMode.CMYK]: 'CMYK', [ColorMode.Lab]: 'Lab', [ColorMode.Grayscale]: 'Grayscale', [ColorMode.Indexed]: 'Indexed colour', [ColorMode.Duotone]: 'Duotone', [ColorMode.Bitmap]: 'Bitmap', [ColorMode.Multichannel]: 'Multichannel' } as Record<number, string>)[mode] ?? 'non-RGB';
    notices.add(
      `This is ${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label} file. HappyPaint shows and paints it in RGB; exporting as PSD writes ${label === 'Indexed colour' || label === 'Bitmap' ? 'RGB' : label} again, and layers you haven't painted on keep their original values.`,
    );
  }
  if (keep !== 'none' && depth > 8) notices.add(`This is a ${depth}-bit file. Layers you haven't painted on keep their full ${depth}-bit values when you export it as PSD.`);
  if (keep !== 'none' && shownAsPixels.size) {
    notices.add(
      `Some layers (${[...shownAsPixels].join(', ')}) show as Photoshop rendered them and can't be edited here yet. They go back to Photoshop unchanged — unless you paint on one, which turns that layer into pixels.`,
    );
  }

  const dpiRes = res.resolutionInfo?.horizontalResolution;
  // No resolution resource means 72 ppi to Photoshop (and to the export, which
  // then leaves it out again).
  const dpi = dpiRes ? (res.resolutionInfo?.horizontalResolutionUnit === 'PPCM' ? dpiRes * 2.54 : dpiRes) : 72;
  const guides = guidesFromPsd(res.gridAndGuidesInformation?.guides);
  return {
    name: fallbackName,
    width: w,
    height: h,
    dpi,
    bitDepth: depth,
    layers,
    ...(guides.length ? { guides } : {}),
    ...(keep !== 'none' ? { psd: await keptShell(file, layersIn, block, mergedCompaction) } : {}),
    notices: [...notices],
  };
}

async function keptShell(
  file: PsdFile,
  layersIn: StoredPsdDoc['layersIn'],
  block: PsdFile['globalBlocks'][number] | undefined,
  compacted: Promise<PsdFile> | null,
): Promise<StoredPsdDoc> {
  const shell = compacted ? await compacted : file;
  return {
    shell: new Blob([shellOf(shell, layersIn) as Uint8Array<ArrayBuffer>]),
    layersIn,
    layerCount: (file.layerInfo ?? block?.layerInfo)?.count ?? 0,
    layerTrailing: (file.layerInfo ?? block?.layerInfo)?.trailing?.byteLength ?? 0,
    ...(shell !== file ? { compact: true as const } : {}),
  };
}

/** The file without its layers (but with its merged image), for export. */
function shellOf(file: PsdFile, layersIn: StoredPsdDoc['layersIn']): Uint8Array {
  const shell: PsdFile = {
    ...file,
    layerInfo: layersIn === 'main' ? null : file.layerInfo,
    globalBlocks: file.globalBlocks.map((b) =>
      b.key === layersIn && b.layerInfo ? { ...b, layerInfo: { count: 0, layers: [] } } : b,
    ),
  };
  return writePsdFile(shell);
}

export { colorChannels };
