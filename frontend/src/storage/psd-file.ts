import type { Layer as PsdLayer, Psd } from 'ag-psd';
import type { FileLayerData } from '../engine/paint-engine';
import type { StoredNode } from './document-db';
import { blendFromPsd, blendToPsd } from '../engine/psd-blend';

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

async function toPsdLayer(n: FileLayerData): Promise<PsdLayer> {
  const common = {
    name: n.name,
    hidden: !n.visible,
    opacity: n.opacity ?? 1, // ag-psd opacity is 0..1
    blendMode: blendToPsd(n.blendMode) as PsdLayer['blendMode'],
  };
  if (n.children) {
    const children: PsdLayer[] = [];
    for (const c of n.children) children.push(await toPsdLayer(c));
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
  if (n.maskPng) {
    layer.mask = { canvas: await blobToCanvas(n.maskPng), left: 0, top: 0, defaultColor: 255 };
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
  for (const n of nodes) children.push(await toPsdLayer(n));
  const psd: Psd = { width: meta.width, height: meta.height, children };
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

  const walk = async (layer: PsdLayer): Promise<StoredNode | null> => {
    const id = crypto.randomUUID();
    const common = {
      id,
      name: layer.name ?? 'Layer',
      visible: !layer.hidden,
      opacity: layer.opacity ?? 1, // ag-psd opacity is already 0..1
      blendMode: blendFromPsd(layer.blendMode),
    };
    if (layer.children) {
      const children: StoredNode[] = [];
      for (const c of layer.children) {
        const node = await walk(c);
        if (node) children.push(node);
      }
      return { ...common, children };
    }
    if (isFlattenedKind(layer)) flattened = true;
    const node: StoredNode = { ...common, clipped: !!layer.clipping };
    const img = layer.imageData;
    if (img && img.width > 0 && img.height > 0) {
      node.png = await pixelDataToBlob(img, layer.left ?? 0, layer.top ?? 0, w, h);
    } else {
      return node; // empty layer (no pixels) — kept for structure
    }
    const mask = layer.mask;
    if (mask?.imageData && !mask.disabled) {
      const def = mask.defaultColor === 0 ? '#000000' : '#ffffff';
      node.maskPng = await pixelDataToBlob(mask.imageData, mask.left ?? 0, mask.top ?? 0, w, h, def);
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
