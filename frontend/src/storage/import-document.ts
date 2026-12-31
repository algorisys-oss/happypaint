/**
 * import-document — turn a decoded/loaded `.happypaint` Blob into a fresh
 * IndexedDB document. Shared by the gallery's "Open file", the editor, and the
 * cloud-storage dialog so they all import identically.
 */

import { lookMetaOf } from '../engine/look-meta';
import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import { psdMetaOf } from '../engine/psd-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import type { StoredNode } from './document-db';
import { deleteDocument, getDocument, putDocument, saveProject, setDocumentProject } from './document-db';
import { decodeBook } from './happypaint-book';
import { decodeHappyPaint } from './happypaint-file';
import { FileFormatError } from './container-guard';
import { APP_VERSION, isNewerVersion } from '../utils/app-version';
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
        blendMode: n.blendMode, ...animMetaOf(n), ...panelMetaOf(n), ...labelMetaOf(n), ...psdMetaOf(n), styles: n.styles,
        children: await decodedToStored(n.children, width, height),
      });
      continue;
    }
    const node: StoredNode = {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, metallic: n.metallic, inheritAlpha: n.inheritAlpha, texts: n.texts, paths: n.paths, vectorTree: n.vectorTree,
      ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n), ...psdMetaOf(n),
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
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
    if (n.heightTiles) node.heightTiles = n.heightTiles;
    else if (n.heightPng) node.heightPng = n.heightPng;
    // Off-canvas pixels (round 22): the rect + PNG is the store form too.
    if (n.overflow) node.overflow = n.overflow;
    out.push(node);
  }
  return out;
}

/**
 * A file saved by a newer happypaint is not imported (R2): decoding it here
 * already dropped whatever that version added, and the drawing would carry
 * on without it. Updating first keeps it whole.
 */
export function refuseNewerFile(writtenBy: string | undefined, running: string = APP_VERSION): void {
  if (isNewerVersion(writtenBy, running)) {
    throw new FileFormatError(
      `This file was saved by a newer version of happypaint (v${writtenBy}); this is v${running}. Update happypaint to open it.`,
    );
  }
}

/**
 * Decode a `.happypaint` Blob and persist it under a fresh id (so re-importing
 * never clobbers an existing document). Returns the new document id.
 */
export async function importHappyPaintBlob(blob: Blob, fallbackName = 'Imported'): Promise<string> {
  const decoded = await decodeHappyPaint(blob);
  refuseNewerFile(decoded.meta.writtenBy);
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
      wetModel: decoded.meta.wetModel,
      pigmentModel: decoded.meta.pigmentModel,
      addModel: decoded.meta.addModel,
      animation: decoded.meta.animation,
      guides: decoded.meta.guides,
      savedSelections: decoded.meta.savedSelections,
      artboards: decoded.meta.artboards,
      symbols: decoded.meta.symbols,
      swatches: decoded.meta.swatches,
      artBrushes: decoded.meta.artBrushes,
      fillPatterns: decoded.meta.fillPatterns,
      ...(decoded.meta.brushAssets?.length ? { brushAssets: decoded.meta.brushAssets } : {}),
      ...(decoded.meta.fontLinks?.length ? { fontLinks: decoded.meta.fontLinks } : {}),
      ...(decoded.meta.embedFonts === false ? { embedFonts: false as const } : {}),
      ...(decoded.meta.psd ? { psd: decoded.meta.psd } : {}),
      // The file's creating version; an import is not a creation, so unknown
      // stays unknown (null) rather than being stamped with this version.
      createdWith: decoded.meta.createdWith ?? null,
      updatedAt: Date.now(),
      thumbnail: decoded.thumbnail,
    },
    { id, layers },
  );
  return id;
}

/**
 * Import a `.happypaint-book`: every page becomes an ordinary document under a
 * fresh id, and a project is created that orders them
 * (docs/manga-spec.md P5).
 *
 * Fresh ids throughout, for the same reason a single import gets one — opening
 * the same book twice must give you two books, not silently overwrite the pages
 * of the first. Returns the new project and its first page so the caller can
 * navigate straight into it.
 */
export async function importBookBlob(
  blob: Blob,
  fallbackName = 'Imported book',
): Promise<{ projectId: string; firstPageId: string }> {
  const { manifest, pages } = await decodeBook(blob);
  const ids: string[] = [];
  try {
    for (let i = 0; i < pages.length; i++) {
      ids.push(await importHappyPaintBlob(pages[i], manifest.pages[i]?.name || `Page ${i + 1}`));
    }
  } catch (err) {
    // A page that won't import (a newer version's, a damaged one) leaves no
    // half a book behind in the gallery.
    for (const id of ids) await deleteDocument(id).catch(() => {});
    throw err;
  }
  const projectId = crypto.randomUUID();
  // The page spec follows page one: every page in a book shares it, and reading
  // it back off the imported document avoids trusting a manifest field that
  // could disagree with the pixels actually stored.
  const first = ids[0] ? await getDocument(ids[0]) : null;
  await saveProject({
    id: projectId,
    name: manifest.name || fallbackName,
    layout: manifest.layout ?? 'pages',
    pageIds: ids,
    pageSpec: {
      width: first?.meta.width ?? 1600,
      height: first?.meta.height ?? 1200,
      dpi: first?.meta.dpi,
      depth: first?.meta.depth,
      colorSpace: first?.meta.colorSpace,
      paper: first?.meta.paper,
      wetModel: first?.meta.wetModel,
      pigmentModel: first?.meta.pigmentModel,
      addModel: first?.meta.addModel,
    },
    readingDirection: manifest.readingDirection,
    startsOn: manifest.startsOn,
    updatedAt: Date.now(),
  });
  for (const id of ids) await setDocumentProject(id, projectId);
  return { projectId, firstPageId: ids[0] ?? '' };
}
