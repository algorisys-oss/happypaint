import type { PathAnchor, Subpath } from '../stroke/bezier-path';
import type { QuickShape } from '../stroke/quick-shape';

/**
 * shape-paths — a Shape-tool shape as an editable path (docs/pro-vector-
 * roadmap.md, vector layers). On a vector layer the Shape tool makes a path
 * object instead of painting pixels, so the shape stays editable with the Pen
 * and is drawn exactly (plain stroke) or with the brush.
 *
 * Rect and polygon are corner anchors. The ellipse is four cubic arcs, one per
 * quadrant, with handles of κ·radius, κ = 4(√2 − 1)/3 ≈ 0.5523: the standard
 * cubic approximation of a quarter circle, off by at most 0.027% of the radius.
 * Rotation turns the anchors about the centre and the handles (anchor-relative
 * vectors) by the same angle. Pure.
 */

/** Handle length of a quarter-circle cubic, as a fraction of the radius. */
export const KAPPA = (4 * (Math.SQRT2 - 1)) / 3;

const corner = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });

export function shapeToSubpath(shape: QuickShape): Subpath {
  if (shape.kind === 'line') {
    return { closed: false, anchors: [corner(shape.a.x, shape.a.y), corner(shape.b.x, shape.b.y)] };
  }
  if (shape.kind === 'polygon') {
    return { closed: true, anchors: shape.pts.map((p) => corner(p.x, p.y)) };
  }
  const cos = Math.cos(shape.rot);
  const sin = Math.sin(shape.rot);
  /** A point given relative to the centre, unrotated → document space. */
  const at = (dx: number, dy: number) => ({ x: shape.cx + cos * dx - sin * dy, y: shape.cy + sin * dx + cos * dy });
  /** A handle vector, unrotated → rotated. */
  const vec = (dx: number, dy: number) => ({ x: cos * dx - sin * dy, y: sin * dx + cos * dy });
  if (shape.kind === 'rect') {
    const { hw, hh } = shape;
    return {
      closed: true,
      anchors: [at(-hw, -hh), at(hw, -hh), at(hw, hh), at(-hw, hh)].map((p) => corner(p.x, p.y)),
    };
  }
  // Ellipse: anchors at 0°, 90°, 180°, 270° (y down, so 90° is the bottom),
  // drawn clockwise on screen; each handle is tangent, κ·radius long.
  const { rx, ry } = shape;
  const kx = KAPPA * rx;
  const ky = KAPPA * ry;
  const pts: [number, number, number, number][] = [
    // [anchor dx, dy, tangent dx, dy] — the out-handle; the in-handle mirrors it.
    [rx, 0, 0, ky],
    [0, ry, -kx, 0],
    [-rx, 0, 0, -ky],
    [0, -ry, kx, 0],
  ];
  return {
    closed: true,
    anchors: pts.map(([ax, ay, tx, ty]) => {
      const p = at(ax, ay);
      const o = vec(tx, ty);
      return { x: p.x, y: p.y, outX: o.x, outY: o.y, inX: -o.x, inY: -o.y, kind: 'smooth' as const };
    }),
  };
}
