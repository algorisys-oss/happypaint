import { documentToScreen } from '../../utils/coords';
import type { Point, Size, ViewportState } from '../../utils/coords';
import type { DocTransform } from '../../engine/paint-engine';

/**
 * transform-overlay — draws the Move/Transform bounding box with corner scale
 * handles and a rotate handle on the 2D overlay, and computes the geometry the
 * canvas uses for hit-testing. Everything is computed in document space and
 * mapped to screen via the viewport, so the box tracks pan/zoom/rotate.
 *
 * The transform pivot is the document centre (matching the compositor), so the
 * point map is `p' = C + scale·R(rot)·(p − C) + (dx,dy)`.
 */

export interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

const HANDLE = 5; // half-size of a drawn handle (screen px)
/** Length of an edge (side) handle bar, in screen px; its thickness is HANDLE. */
const EDGE_BAR = 16;
/** Distance of the rotate handle above the box, in screen px. */
export const ROT_OFFSET_PX = 28;
/** Hit radius for grabbing a handle, in screen px. */
export const HANDLE_HIT_PX = 12;

export function applyDocTransform(p: Point, t: DocTransform, doc: Size): Point {
  const cx = doc.width / 2;
  const cy = doc.height / 2;
  const sx = t.scale;
  const sy = t.scaleY ?? t.scale;
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  // M = R(rot)·diag(sx,sy): a,b / e,f.
  const a = cos * sx;
  const b = -sin * sy;
  const e = sin * sx;
  const f = cos * sy;
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: cx + a * dx + b * dy + t.dx, y: cy + e * dx + f * dy + t.dy };
}

/** Untransformed bounds corners in order TL, TR, BR, BL. */
export function boundsCorners(b: RectLike): Point[] {
  return [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ];
}

/** Untransformed edge midpoints: top, right, bottom, left. */
export function boundsEdgeMids(b: RectLike): Point[] {
  return [
    { x: b.x + b.width / 2, y: b.y },
    { x: b.x + b.width, y: b.y + b.height / 2 },
    { x: b.x + b.width / 2, y: b.y + b.height },
    { x: b.x, y: b.y + b.height / 2 },
  ];
}

export interface TransformGeometry {
  /** Transformed corners (doc space), TL TR BR BL. */
  corners: Point[];
  /** Transformed edge midpoints (doc space), top right bottom left. */
  edges: Point[];
  center: Point;
  /** Rotate-handle position (doc space). */
  rotate: Point;
}

export function transformGeometry(
  b: RectLike,
  t: DocTransform,
  doc: Size,
  rotOffsetDoc: number,
): TransformGeometry {
  const corners = boundsCorners(b).map((p) => applyDocTransform(p, t, doc));
  const edges = boundsEdgeMids(b).map((p) => applyDocTransform(p, t, doc));
  const center = applyDocTransform({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, t, doc);
  const topMid = edges[0];
  let nx = topMid.x - center.x;
  let ny = topMid.y - center.y;
  const len = Math.hypot(nx, ny) || 1;
  nx /= len;
  ny /= len;
  return { corners, edges, center, rotate: { x: topMid.x + nx * rotOffsetDoc, y: topMid.y + ny * rotOffsetDoc } };
}

/** True if doc point `p` is inside the (convex) transformed quad. */
export function pointInQuad(p: Point, corners: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross !== 0) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

export function drawTransformBox(
  ctx: CanvasRenderingContext2D,
  b: RectLike,
  t: DocTransform,
  vp: ViewportState,
  view: Size,
  doc: Size,
  rotOffsetDoc: number,
): void {
  const g = transformGeometry(b, t, doc, rotOffsetDoc);
  drawHandleBox(ctx, g.corners, g.edges, g.rotate, vp, view, doc, { edges: true });
}

/**
 * Draw a transform box from precomputed document-space geometry: the outline
 * quad, a rotate stem + knob, and corner (and optionally edge) handles. Shared
 * by the Move tool's whole-layer box and the per-object text box (which passes
 * `edges: false` — scale + rotate only, no non-uniform stretch).
 */
export function drawHandleBox(
  ctx: CanvasRenderingContext2D,
  corners: Point[],
  edgeMids: Point[],
  rotatePoint: Point,
  vp: ViewportState,
  view: Size,
  doc: Size,
  opts: { edges: boolean } = { edges: true },
): void {
  const toS = (p: Point) => documentToScreen(p, vp, view, doc);
  const cs = corners.map(toS);
  const es = edgeMids.map(toS);
  const rot = toS(rotatePoint);
  // The rotate stem starts at the midpoint of the top edge (corners TL→TR).
  const topMid = { x: (cs[0].x + cs[1].x) / 2, y: (cs[0].y + cs[1].y) / 2 };

  ctx.save();
  ctx.strokeStyle = 'rgba(60, 140, 250, 0.95)';
  ctx.fillStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cs[0].x, cs[0].y);
  for (let i = 1; i < cs.length; i++) ctx.lineTo(cs[i].x, cs[i].y);
  ctx.closePath();
  ctx.stroke();
  // Rotate stem + knob.
  ctx.beginPath();
  ctx.moveTo(topMid.x, topMid.y);
  ctx.lineTo(rot.x, rot.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(rot.x, rot.y, HANDLE, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Edge handles, then corner handles on top. A full box of four is drawn as
  // bars lying along their edge — squares the size of the corner handles read
  // as part of the frame, and artists miss that the sides scale at all. A
  // single edge handle (the text box's wrap-width grip) stays a square.
  if (opts.edges) {
    for (let i = 0; i < es.length; i++) {
      const m = es[i];
      if (es.length !== 4) {
        ctx.beginPath();
        ctx.rect(m.x - HANDLE + 1, m.y - HANDLE + 1, (HANDLE - 1) * 2, (HANDLE - 1) * 2);
        ctx.fill();
        ctx.stroke();
        continue;
      }
      // Edge i runs between corners i and i+1 (top, right, bottom, left).
      const a = cs[i];
      const c = cs[(i + 1) % 4];
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(Math.atan2(c.y - a.y, c.x - a.x));
      ctx.beginPath();
      ctx.rect(-EDGE_BAR / 2, -HANDLE / 2, EDGE_BAR, HANDLE);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  for (const c of cs) {
    ctx.beginPath();
    ctx.rect(c.x - HANDLE, c.y - HANDLE, HANDLE * 2, HANDLE * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw the pending canvas bounds while the artboard is being resized by its
 * edges (v0.173.0). `rect` is in the ORIGINAL document's space, so it can sit
 * outside the old canvas on any side; the old bounds stay drawn as a faint
 * dashed frame so it's obvious which way the edge moved, and everything the
 * new canvas would cut off is shaded.
 */
export function drawCanvasResizeBox(
  ctx: CanvasRenderingContext2D,
  rect: RectLike,
  vp: ViewportState,
  view: Size,
  doc: Size,
): void {
  const toS = (p: Point) => documentToScreen(p, vp, view, doc);
  const pending = boundsCorners(rect).map(toS);
  const old = boundsCorners({ x: 0, y: 0, width: doc.width, height: doc.height }).map(toS);

  ctx.save();
  // Shade what the pending canvas would crop away: the old canvas, minus the
  // pending rect (even-odd, so the kept part stays clear).
  ctx.beginPath();
  ctx.moveTo(old[0].x, old[0].y);
  for (let i = 1; i < old.length; i++) ctx.lineTo(old[i].x, old[i].y);
  ctx.closePath();
  ctx.moveTo(pending[0].x, pending[0].y);
  for (let i = 1; i < pending.length; i++) ctx.lineTo(pending[i].x, pending[i].y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fill('evenodd');

  // The old bounds, dashed — the reference the drag is measured against.
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.moveTo(old[0].x, old[0].y);
  for (let i = 1; i < old.length; i++) ctx.lineTo(old[i].x, old[i].y);
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  // The pending bounds + its eight handles.
  ctx.strokeStyle = 'rgba(60, 140, 250, 0.95)';
  ctx.fillStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pending[0].x, pending[0].y);
  for (let i = 1; i < pending.length; i++) ctx.lineTo(pending[i].x, pending[i].y);
  ctx.closePath();
  ctx.stroke();
  for (const p of [...pending, ...boundsEdgeMids(rect).map(toS)]) {
    ctx.beginPath();
    ctx.rect(p.x - HANDLE, p.y - HANDLE, HANDLE * 2, HANDLE * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Live size readout, parked above the top-left corner (or below it when the
  // corner is near the top of the viewport).
  const label = `${Math.round(rect.width)} × ${Math.round(rect.height)} px`;
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(label).width + 12;
  const tl = pending[0];
  const y = tl.y > 26 ? tl.y - 14 : tl.y + 16;
  ctx.fillStyle = 'rgba(20, 20, 24, 0.85)';
  ctx.beginPath();
  ctx.rect(tl.x, y - 10, w, 20);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(label, tl.x + 6, y);
  ctx.restore();
}
