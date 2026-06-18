/**
 * coords — THE single owner of screen ⇄ document coordinate conversion.
 *
 * Spaces:
 *   screen   — CSS pixels, origin at the canvas element's top-left.
 *   document — document pixels, origin at the document's top-left.
 *
 * The viewport transform maps document → screen:
 *   screen = viewCenter + offset + Rotate(rotation) · scale · (doc − docCenter)
 *
 * i.e. at scale 1, rotation 0, offset (0,0) the document is centered in the
 * view. All hit-testing and painting happen in document space.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface ViewportState {
  /** Zoom factor; 1 = 100%. */
  scale: number;
  /** Canvas rotation in radians. */
  rotation: number;
  /** Translation of the document center away from the view center, CSS px. */
  offsetX: number;
  offsetY: number;
}

export function documentToScreen(
  p: Point,
  vp: ViewportState,
  view: Size,
  doc: Size,
): Point {
  const dx = (p.x - doc.width / 2) * vp.scale;
  const dy = (p.y - doc.height / 2) * vp.scale;
  const cos = Math.cos(vp.rotation);
  const sin = Math.sin(vp.rotation);
  return {
    x: view.width / 2 + vp.offsetX + cos * dx - sin * dy,
    y: view.height / 2 + vp.offsetY + sin * dx + cos * dy,
  };
}

export function screenToDocument(
  p: Point,
  vp: ViewportState,
  view: Size,
  doc: Size,
): Point {
  const qx = p.x - view.width / 2 - vp.offsetX;
  const qy = p.y - view.height / 2 - vp.offsetY;
  const cos = Math.cos(-vp.rotation);
  const sin = Math.sin(-vp.rotation);
  return {
    x: doc.width / 2 + (cos * qx - sin * qy) / vp.scale,
    y: doc.height / 2 + (sin * qx + cos * qy) / vp.scale,
  };
}
