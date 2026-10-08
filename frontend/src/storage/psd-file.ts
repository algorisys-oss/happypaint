import type { Layer as PsdLayer, Psd } from 'ag-psd';
import type { FileLayerData } from '../engine/paint-engine';
import type { StoredNode } from './document-db';
import { blendFromPsd, blendToPsd } from '../engine/psd-blend';
import { adjustmentFromPsd, adjustmentToPsd, fillFromPsd, fillToPsd } from './psd-map';
import { psdToStyles, stylesToPsd } from './psd-effects';
import { globalLightOf } from '../engine/styles/layer-styles';

/**
 * PSD export — map happypaint's serialized layer tree (`FileLayerData[]` from
 * `serializeLayersForFile()`) onto an ag-psd document and write a `.psd` Blob.
 * Carries layers/groups, opacity, visibility, blend modes, clipping and masks.
 * ag-psd wants pixels (canvas), so the stored PNG Blobs are decoded first.
 */

export const PSD_MIME = 'image/vnd.adobe.photoshop';
export const PSD_EXT = '.psd';

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')?.drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

async function toPsdLayer(n: FileLayerData, doc: { width: number; height: number }): Promise<PsdLayer> {
  const common: PsdLayer = {
    name: n.name,
    hidden: !n.visible,
    opacity: n.opacity ?? 1, // ag-psd opacity is 0..1
    blendMode: blendToPsd(n.blendMode) as PsdLayer['blendMode'],
  };
  // Layer styles go out as live Photoshop effects, on groups as on layers;
  // Fill Opacity is a layer property beside them (storage/psd-effects.ts).
  const effects = stylesToPsd(n.styles);
  if (effects) common.effects = effects;
  if (n.styles && n.styles.fillOpacity < 1) common.fillOpacity = n.styles.fillOpacity;
  if (n.children) {
    const children: PsdLayer[] = [];
    for (const c of n.children) children.push(await toPsdLayer(c, doc));
    return { ...common, opened: true, children };
  }
  const layer: PsdLayer = { ...common, clipping: !!n.clipped };
  if (n.png && n.bbox) {
    layer.canvas = await blobToCanvas(n.png);
    layer.left = n.bbox.x;
    layer.top = n.bbox.y;
    layer.right = n.bbox.x + n.bbox.width;
    layer.bottom = n.bbox.y + n.bbox.height;
  } else {
    // Empty layer — a zero-size transparent layer keeps the stack faithful.
    layer.left = 0;
    layer.top = 0;
    layer.right = 0;
    layer.bottom = 0;
  }
  // Adjustment and fill layers go out LIVE where Photoshop has the same kind
  // (v0.193.0, storage/psd-map.ts); others stay as before (an empty layer for
  // an adjustment, pixels for a pattern fill).
  if (n.adjustmentKind) {
    const fill = fillToPsd(n.adjustmentKind, n.adjustmentParams ?? {}, doc);
    if (fill) layer.vectorFill = fill;
    else {
      const adj = adjustmentToPsd(n.adjustmentKind, n.adjustmentParams ?? {});
      if (adj) layer.adjustment = adj;
    }
  }
  if (n.maskPng) {
    // A disabled mask stays disabled (it used to be written as active).
    layer.mask = { canvas: await blobToCanvas(n.maskPng), left: 0, top: 0, defaultColor: 255, disabled: n.maskEnabled === false };
  }
  return layer;
}

/** Build a `.psd` Blob from the serialized layer tree (+ optional flattened preview). */
export async function serializeToPsd(
  meta: { width: number; height: number },
  nodes: FileLayerData[],
  composite?: HTMLCanvasElement | null,
): Promise<Blob> {
  const children: PsdLayer[] = [];
  for (const n of nodes) children.push(await toPsdLayer(n, meta));
  const psd: Psd = { width: meta.width, height: meta.height, children };
  // The effects that "Use Global Light" share one light; Photoshop keeps it
  // on the document (storage/psd-effects.ts).
  const styles: FileLayerData['styles'][] = [];
  const collect = (ns: FileLayerData[]) => ns.forEach((n) => { styles.push(n.styles); if (n.children) collect(n.children); });
  collect(nodes);
  const light = globalLightOf(styles);
  psd.imageResources = { globalAngle: light.angle, globalAltitude: light.altitude };
  // A flattened canvas helps apps that show the merged preview before parsing layers.
  if (composite) psd.canvas = composite;
  // Lazy-load ag-psd so its ~270KB only loads when someone actually uses PSD.
  const { writePsd } = await import('ag-psd');
  const buffer = writePsd(psd);
  return new Blob([buffer], { type: PSD_MIME });
}

// ── Import ────────────────────────────────────────────────────────────────

function canvasToBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'),
  );
}

/**
 * Place ag-psd straight-alpha `PixelData` at (left, top) on a full-document
 * canvas → PNG Blob. We read PSDs with `useImageData` and `putImageData` here
 * (not `drawImage` of a layer canvas) because routing layer pixels through a
 * canvas premultiplies alpha and corrupts transparent/opaque areas — ag-psd's
 * documented gotcha (it's why the Background came out black). `fill` paints the
 * area outside the data rect (used for a mask's default colour).
 */
async function pixelDataToBlob(
  pd: { data: ArrayLike<number> & { buffer?: ArrayBufferLike }; width: number; height: number },
  left: number,
  top: number,
  w: number,
  h: number,
  fill?: string,
): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
  }
  const bytes = new Uint8ClampedArray(pd.width * pd.height * 4);
  bytes.set(pd.data as ArrayLike<number>);
  ctx.putImageData(new ImageData(bytes, pd.width, pd.height), left, top);
  return canvasToBlob(c);
}

/** Layers ag-psd renders to pixels but we can't keep editable → flag for a notice. */
function isFlattenedKind(layer: PsdLayer): boolean {
  const l = layer as PsdLayer & { text?: unknown; adjustment?: unknown; placedLayer?: unknown };
  return !!(l.text || l.adjustment || l.placedLayer);
}

export interface ImportedPsd {
  name: string;
  width: number;
  height: number;
  dpi?: number;
  layers: StoredNode[];
  /** True if any text / adjustment / smart-object layer was rasterized. */
  flattened: boolean;
}

/** Parse a `.psd` ArrayBuffer into our stored layer tree (full-canvas PNGs). */
export async function psdToStored(buffer: ArrayBuffer, fallbackName: string): Promise<ImportedPsd> {
  const { readPsd } = await import('ag-psd');
  // useImageData → straight-alpha pixels (avoids canvas premultiply corrupting
  // layers, e.g. the Background coming out black).
  const psd = readPsd(buffer, { useImageData: true, skipThumbnail: true });
  const w = psd.width;
  const h = psd.height;
  let flattened = false;

  // Effects with "Use Global Light" take the document's light (v0.196.5).
  const res = psd.imageResources as { globalAngle?: number; globalAltitude?: number } | undefined;
  const light = { angle: res?.globalAngle ?? 120, altitude: res?.globalAltitude ?? 30 };

  const walk = async (layer: PsdLayer): Promise<StoredNode | null> => {
    const id = crypto.randomUUID();
    const styles = psdToStyles(layer.effects, layer.fillOpacity, { width: w, height: h }, light);
    const common = {
      id,
      name: layer.name ?? 'Layer',
      visible: !layer.hidden,
      opacity: layer.opacity ?? 1, // ag-psd opacity is already 0..1
      blendMode: blendFromPsd(layer.blendMode),
      ...(styles ? { styles } : {}),
    };
    if (layer.children) {
      const children: StoredNode[] = [];
      for (const c of layer.children) {
        const node = await walk(c);
        if (node) children.push(node);
      }
      return { ...common, children };
    }
    const node: StoredNode = { ...common, clipped: !!layer.clipping };
    // Adjustment and fill layers whose kind we have come in LIVE (v0.193.0).
    // A fill WITH a vector mask is a shape layer: as a plain fill it would
    // cover the whole canvas, so those keep their rendered pixels.
    const live =
      layer.vectorFill && !layer.vectorStroke && !layer.vectorMask
        ? fillFromPsd(layer.vectorFill, { width: w, height: h })
        : layer.adjustment
          ? adjustmentFromPsd(layer.adjustment)
          : null;
    if (live) {
      node.adjustmentKind = live.kind;
      node.adjustmentParams = live.params;
    } else if (isFlattenedKind(layer)) {
      flattened = true;
    }
    const img = layer.imageData;
    // An empty layer (no pixels) is kept for structure; a live layer is a recipe.
    if (!live && img && img.width > 0 && img.height > 0) {
      node.png = await pixelDataToBlob(img, layer.left ?? 0, layer.top ?? 0, w, h);
    }
    // The mask is read for EVERY layer, pixels or not: an adjustment or fill
    // layer usually has no pixels of its own, and returning before this line
    // dropped every one of their masks (fixed v0.193.0). A disabled mask comes
    // in disabled rather than not at all.
    const mask = layer.mask;
    if (mask?.imageData) {
      const def = mask.defaultColor === 0 ? '#000000' : '#ffffff';
      node.maskPng = await pixelDataToBlob(mask.imageData, mask.left ?? 0, mask.top ?? 0, w, h, def);
      if (mask.disabled) node.maskEnabled = false;
    }
    return node;
  };

  const layers: StoredNode[] = [];
  for (const c of psd.children ?? []) {
    const node = await walk(c);
    if (node) layers.push(node);
  }
  const dpi = (psd.imageResources as { resolutionInfo?: { horizontalResolution?: number } } | undefined)
    ?.resolutionInfo?.horizontalResolution;
  return { name: fallbackName, width: w, height: h, dpi, layers, flattened };
}
