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
  /**
   * Mirror canvas (v0.240.5): the document mirrored about its own centre,
   * before scale and rotation — screen = C + offset + R·s·F·(p − c), with
   * F = diag(±1, ±1). View only: the pixels never change. The store's toggles
   * also negate the rotation and that axis's offset, which turns the
   * document-space mirror into an exact mirror of the screen about the view
   * centre (diag(−1,1)·R(θ) = R(−θ)·diag(−1,1)).
   */
  flipX?: boolean;
  flipY?: boolean;
}

/** The mirror factors of a view: −1 on a flipped axis, else 1. */
export function flipSigns(vp: ViewportState): { fx: number; fy: number } {
  return { fx: vp.flipX ? -1 : 1, fy: vp.flipY ? -1 : 1 };
}

/** A document-space angle seen through the mirror (screen-anchored angles —
 *  pen tilt, a nib fixed to the screen — mirrored into the document). */
export function mirrorAngle(theta: number, vp: ViewportState): number {
  const { fx, fy } = flipSigns(vp);
  if (fx < 0 && fy < 0) return theta + Math.PI;
  if (fx < 0) return Math.PI - theta;
  if (fy < 0) return -theta;
  return theta;
}

export function documentToScreen(
  p: Point,
  vp: ViewportState,
  view: Size,
  doc: Size,
): Point {
  const { fx, fy } = flipSigns(vp);
  const dx = (p.x - doc.width / 2) * vp.scale * fx;
  const dy = (p.y - doc.height / 2) * vp.scale * fy;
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
  const { fx, fy } = flipSigns(vp);
  return {
    x: doc.width / 2 + (fx * (cos * qx - sin * qy)) / vp.scale,
    y: doc.height / 2 + (fy * (sin * qx + cos * qy)) / vp.scale,
  };
}
