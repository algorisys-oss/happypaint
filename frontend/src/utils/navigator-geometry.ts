import { screenToDocument, type Point, type Size, type ViewportState } from './coords';

/**
 * navigator-geometry — the maths of the Navigator panel (Krita's Overview
 * docker; docs/pro-workspace-spec.md, phase 3). Pure: no DOM, no stores.
 *
 * The panel draws the whole document small, plus the part the canvas view
 * shows as an outline. The outline is the view's four corners taken back into
 * document space, so a rotated view shows as a rotated quad. Dragging on the
 * thumbnail centres the view on the point under the pointer.
 */

/** The thumbnail's size when the document is fitted into `box` (aspect kept,
 *  never larger than the document, at least 1×1). */
export function fitThumbnail(doc: Size, box: Size): Size & { scale: number } {
  if (doc.width <= 0 || doc.height <= 0 || box.width <= 0 || box.height <= 0) {
    return { width: 1, height: 1, scale: 0 };
  }
  const scale = Math.min(box.width / doc.width, box.height / doc.height, 1);
  return {
    width: Math.max(1, Math.round(doc.width * scale)),
    height: Math.max(1, Math.round(doc.height * scale)),
    scale,
  };
}

/** The canvas view's corners in document pixels, clockwise from top-left. */
export function viewQuad(vp: ViewportState, view: Size, doc: Size): Point[] {
  const corners: Point[] = [
    { x: 0, y: 0 },
    { x: view.width, y: 0 },
    { x: view.width, y: view.height },
    { x: 0, y: view.height },
  ];
  return corners.map((c) => screenToDocument(c, vp, view, doc));
}

/**
 * The viewport offset that puts document point `p` at the centre of the view,
 * at the current zoom and rotation. From coords.ts, the view centre shows
 * `p` when `offset + R·scale·(p − docCentre) = 0`.
 */
export function offsetCentring(p: Point, vp: ViewportState, doc: Size): { offsetX: number; offsetY: number } {
  const dx = (p.x - doc.width / 2) * vp.scale * (vp.flipX ? -1 : 1);
  const dy = (p.y - doc.height / 2) * vp.scale * (vp.flipY ? -1 : 1);
  const cos = Math.cos(vp.rotation);
  const sin = Math.sin(vp.rotation);
  // `|| 0` turns a -0 into 0 (a centred document has no offset).
  return { offsetX: -(cos * dx - sin * dy) || 0, offsetY: -(sin * dx + cos * dy) || 0 };
}
