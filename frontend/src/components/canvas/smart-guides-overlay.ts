import type { SnapHint } from '../../engine/vector/smart-snap';

/**
 * smart-guides-overlay — what a vector drag lined up with (v0.230.0): thin
 * magenta segments from the target to the thing being snapped, a small ×
 * at each matched point, and a ring on an anchor that was snapped onto.
 *
 * Document-space hint, mapped through `toScreen` (so it turns with a rotated
 * view); the context is in CSS px. Full-length guides (±Infinity) are cut
 * to the document.
 */

const COLOUR = '#ff3ea5';

export function drawSmartHint(
  ctx: CanvasRenderingContext2D,
  hint: SnapHint,
  toScreen: (p: { x: number; y: number }) => { x: number; y: number },
  doc: { width: number; height: number },
): void {
  if (!hint.lines.length && !hint.points.length && !hint.ring && !hint.gaps?.length && !hint.segs?.length) return;
  ctx.save();
  ctx.strokeStyle = COLOUR;
  ctx.fillStyle = COLOUR;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  // Rotation: the edge the turned shape came parallel to (v0.241.10).
  for (const s of hint.segs ?? []) {
    const a = toScreen(s.a);
    const b = toScreen(s.b);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  for (const l of hint.lines) {
    const span = l.axis === 'x' ? doc.height : doc.width;
    const from = Number.isFinite(l.from) ? l.from : 0;
    const to = Number.isFinite(l.to) ? l.to : span;
    const a = toScreen(l.axis === 'x' ? { x: l.at, y: from } : { x: from, y: l.at });
    const b = toScreen(l.axis === 'x' ? { x: l.at, y: to } : { x: to, y: l.at });
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  const X = 3;
  for (const p of hint.points) {
    const s = toScreen(p);
    ctx.moveTo(s.x - X, s.y - X);
    ctx.lineTo(s.x + X, s.y + X);
    ctx.moveTo(s.x - X, s.y + X);
    ctx.lineTo(s.x + X, s.y - X);
  }
  ctx.stroke();
  // Equal spacing: each matching gap as a bar with end ticks.
  if (hint.gaps?.length) {
    ctx.beginPath();
    const T = 4;
    for (const g of hint.gaps) {
      const a = toScreen(g.axis === 'x' ? { x: g.from, y: g.at } : { x: g.at, y: g.from });
      const b = toScreen(g.axis === 'x' ? { x: g.to, y: g.at } : { x: g.at, y: g.to });
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      // Ticks across the bar at both ends (perpendicular on screen).
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * T;
      const ny = (dx / len) * T;
      for (const p of [a, b]) {
        ctx.moveTo(p.x - nx, p.y - ny);
        ctx.lineTo(p.x + nx, p.y + ny);
      }
    }
    ctx.stroke();
  }
  if (hint.ring) {
    const s = toScreen(hint.ring);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
