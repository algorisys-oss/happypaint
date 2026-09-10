/**
 * thumb-fit — size a layer thumbnail so it keeps the document's aspect ratio.
 *
 * Layer/frame thumbnails are drawn by stretching the whole layer texture over
 * the thumbnail framebuffer (`compositor.drawTextureOnto`), so the requested
 * size *is* the aspect ratio. Asking for a fixed landscape box squashed every
 * portrait document — reported by an artist working on a portrait canvas
 * (v0.178.0). Fit the document inside the box instead, and every layer in a
 * document gets the same size, so panel rows stay aligned.
 */

export interface ThumbSize {
  width: number;
  height: number;
}

/**
 * Largest size with the document's aspect ratio that fits inside
 * `boxW × boxH`. Falls back to the full box when the document size is
 * unknown (0 before a document is open).
 */
export function fitThumb(boxW: number, boxH: number, docW: number, docH: number): ThumbSize {
  if (!(docW > 0) || !(docH > 0)) return { width: boxW, height: boxH };
  const scale = Math.min(boxW / docW, boxH / docH);
  return {
    width: Math.max(1, Math.min(boxW, Math.round(docW * scale))),
    height: Math.max(1, Math.min(boxH, Math.round(docH * scale))),
  };
}
