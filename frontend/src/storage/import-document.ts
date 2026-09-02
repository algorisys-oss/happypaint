/**
 * import-document — turn a decoded/loaded `.happypaint` Blob into a fresh
 * IndexedDB document. Shared by the gallery's "Open file", the editor, and the
 * cloud-storage dialog so they all import identically.
 */

import { animMetaOf } from '../engine/animation-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import type { StoredNode } from './document-db';
import { putDocument } from './document-db';
import { decodeHappyPaint } from './happypaint-file';
import type { DecodedNode } from './happypaint-file';
import { blobToBitmap } from './decode-image';

/** Rebuild full-canvas StoredNodes from a decoded file's bbox-cropped layers. */
export async function decodedToStored(
  nodes: DecodedNode[],
  width: number,
  height: number,
): Promise<StoredNode[]> {
  const out: StoredNode[] = [];
  for (const n of nodes) {
    if (n.children) {
      out.push({
        id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
        blendMode: n.blendMode, ...animMetaOf(n), ...panelMetaOf(n),
        children: await decodedToStored(n.children, width, height),
      });
      continue;
    }
    const node: StoredNode = {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, metallic: n.metallic, inheritAlpha: n.inheritAlpha, texts: n.texts, paths: n.paths,
      ...animMetaOf(n),
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams,
      maskEnabled: n.maskEnabled,
    };
    if (n.tiles) {
      // v7 tiled layer: the tiles ARE the store form — straight pass-through,
      // no decode/re-encode (and the open path primes the save cache from them).
      node.tiles = n.tiles;
    } else if (n.png && n.bbox) {
      const bmp = await blobToBitmap(n.png);
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      c.getContext('2d')?.drawImage(bmp, n.bbox.x, n.bbox.y);
      bmp.close?.();
      node.png = await new Promise<Blob>((res, rej) =>
        c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'),
      );
    }
    // Masks: v8 tiled form passes straight through; older full-canvas PNG too.
    if (n.maskTiles) node.maskTiles = n.maskTiles;
    else if (n.maskPng) node.maskPng = n.maskPng;
    // Impasto relief (v9+): the height PNG is the store form — pass it through.
    if (n.heightPng) node.heightPng = n.heightPng;
    out.push(node);
  }
  return out;
}

/**
 * Decode a `.happypaint` Blob and persist it under a fresh id (so re-importing
 * never clobbers an existing document). Returns the new document id.
 */
export async function importHappyPaintBlob(blob: Blob, fallbackName = 'Imported'): Promise<string> {
  const decoded = await decodeHappyPaint(blob);
  const id = crypto.randomUUID();
  const layers = await decodedToStored(decoded.nodes, decoded.width, decoded.height);
  await putDocument(
    {
      id,
      name: decoded.meta.name || fallbackName,
      width: decoded.width,
      height: decoded.height,
      dpi: decoded.meta.dpi,
      depth: decoded.meta.depth,
      // colorSpace was silently dropped on import before v0.135.1 (P3 docs
      // re-imported as sRGB); carry it and the paper across.
      colorSpace: decoded.meta.colorSpace,
      paper: decoded.meta.paper,
      animation: decoded.meta.animation,
      guides: decoded.meta.guides,
      updatedAt: Date.now(),
      thumbnail: decoded.thumbnail,
    },
    { id, layers },
  );
  return id;
}
