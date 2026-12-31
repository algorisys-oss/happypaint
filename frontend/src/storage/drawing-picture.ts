import { releaseGlOf } from '../engine/renderer/gl-contexts';
import { PaintEngine, type InitialNode } from '../engine/paint-engine';
import type { ColorSpace } from '../engine/renderer/gl-utils';
import { fontMissing, layerTexts, loadTextFonts, registerDrawingFonts, renameLayerFonts } from '../state/drawing-fonts';
import { embedDpi } from '../utils/image-dpi';
import { embedIcc } from '../utils/image-icc';
import { registerStoredBrushAssets } from './brush-assets';
import { decodeStoredNode } from './decode-stored-node';
import { DEFAULT_DPI, type StoredDocData, type StoredDocMeta } from './document-db';

/**
 * drawing-picture — the full-size picture a `.happypaint` file carries (review
 * R4; docs/file-format-spec.md §4 "Picture"): exactly what File ▸ Export PNG
 * makes at 100 % — paper tooth and relief included — with the drawing's DPI
 * and colour profile embedded.
 */

/** PNG of an already-composited canvas, with DPI (pHYs) and profile (iCCP). */
export async function pictureFromCanvas(canvas: HTMLCanvasElement, dpi: number | undefined, colorSpace: ColorSpace | undefined): Promise<Blob | null> {
  const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return png ? embedIcc(await embedDpi(png, dpi ?? DEFAULT_DPI), colorSpace ?? 'srgb') : null;
}

/** The picture of a live engine's drawing, once its pattern fills have decoded. */
export async function pictureFromEngine(engine: PaintEngine, dpi: number | undefined, colorSpace: ColorSpace | undefined): Promise<Blob | null> {
  await engine.patternsReady(); // a pattern fill still decoding would be missing from it
  const surface = engine.compositeToCanvas({ surface: true });
  return surface ? pictureFromCanvas(surface, dpi, colorSpace) : null;
}

/**
 * The picture of a STORED drawing, rendered in a hidden engine that is
 * disposed before this returns — for book pages, which are saved straight
 * from storage (storage/export-book.ts). Loads the page the way the editor
 * does (its brush tips, grains and fonts first, then its layers), so the
 * picture is the one the editor would show.
 *
 * Null when the page can't be rendered whole: a part of a layer failed to
 * decode (the editor would show it blank), or the GPU refused. A book page
 * then simply has no picture — never a wrong one.
 */
export async function renderStoredPicture(stored: { meta: StoredDocMeta; data: StoredDocData }): Promise<Blob | null> {
  const { meta, data } = stored;
  await registerStoredBrushAssets(meta.brushAssets);
  const renames = await registerDrawingFonts(meta.brushAssets, meta.fontLinks);
  let damaged = false;
  const decoded: (InitialNode | null)[] = [];
  // One layer at a time: a book can be long, and this runs beside the open page.
  for (const n of data.layers) decoded.push(await decodeStoredNode(n, meta.width, meta.height, undefined, () => { damaged = true; }));
  if (damaged) return null;
  const layers = renameLayerFonts(decoded.filter((n): n is InitialNode => !!n), renames);
  await loadTextFonts(layerTexts(layers));

  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  let engine: PaintEngine | null = null;
  try {
    engine = new PaintEngine(canvas, {
      offscreen: true,
      documentId: meta.id,
      docWidth: meta.width,
      docHeight: meta.height,
      colorDepth: meta.depth,
      colorSpace: meta.colorSpace,
      dpi: meta.dpi,
      paper: meta.paper,
      wetModel: meta.wetModel,
      pigmentModel: meta.pigmentModel,
      addModel: meta.addModel,
      initialLayers: layers,
      fontMissing,
    });
    engine.loadSymbols(meta.symbols);
    return await pictureFromEngine(engine, meta.dpi, meta.colorSpace);
  } catch (err) {
    console.warn('[picture] could not render page', meta.id, err);
    return null;
  } finally {
    if (engine) engine.dispose();
    else releaseGlOf(canvas); // the constructor threw after making its context
  }
}
