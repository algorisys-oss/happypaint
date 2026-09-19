import type { AdjustmentKind, AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';
import { filterGuides, filterHandles } from '../../engine/adjustments/filter-handles';
import { documentToScreen, type Size, type ViewportState } from '../../utils/coords';

const ACCENT = 'rgba(60, 140, 250, 0.95)';

/**
 * Draw a filter's on-canvas handles and guides (Blur Gallery, Light Rays,
 * Lens Flare, the centred distortions) onto the overlay, in screen space. The
 * geometry lives in `engine/adjustments/filter-handles.ts`; this only maps it
 * through the viewport, so it stays right under rotation and zoom.
 *
 * Lines are stroked twice — dark then light — so they read on any artwork.
 */
export function drawFilterHandles(
  ctx: CanvasRenderingContext2D,
  kind: AdjustmentKind,
  params: AdjustmentParams,
  vp: ViewportState,
  view: Size,
  doc: Size,
): void {
  const toS = (p: { x: number; y: number }) => documentToScreen(p, vp, view, doc);
  ctx.save();
  for (const g of filterGuides(kind, params, doc)) {
    if (g.type === 'label') {
      const s = toS(g);
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillStyle = '#fff';
      ctx.strokeText(g.text, s.x + 11, s.y - 9);
      ctx.fillText(g.text, s.x + 11, s.y - 9);
      continue;
    }
    const pts = g.pts.map(toS);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (g.closed) ctx.closePath();
    ctx.setLineDash(g.dashed ? [6, 4] : []);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.stroke();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (const h of filterHandles(kind, params, doc, 1 / vp.scale)) {
    const s = toS(h);
    ctx.beginPath();
    if (h.id === 'center') {
      // A target: ring plus crosshair, so it reads as "the point" not "a knob".
      ctx.arc(s.x, s.y, 9, 0, Math.PI * 2);
      ctx.moveTo(s.x - 14, s.y);
      ctx.lineTo(s.x + 14, s.y);
      ctx.moveTo(s.x, s.y - 14);
      ctx.lineTo(s.x, s.y + 14);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      continue;
    }
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = h.id.startsWith('pin:') ? ACCENT : '#fff';
    ctx.strokeStyle = h.id.startsWith('pin:') ? '#fff' : ACCENT;
    ctx.lineWidth = 1.75;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
