/**
 * route-tool — the motion route on the canvas (animation A1, slice 5): draw it
 * with one stroke, then drag its points, handles or the whole line. One press
 * at a time, from paint-canvas's sink, so finger, pen and mouse all work and a
 * second finger still zooms (it cancels the press).
 */

import { cloneMotion, motionValue, type AnimMotion } from '../../engine/anim/motion';
import { cloneRoute, routeFrames, routeWalker, type MotionRoute } from '../../engine/anim/route';
import { flattenSubpath, type Pt } from '../../engine/stroke/bezier-path';
import { motionTarget, targetMotion } from '../../state/animation-motion';
import {
  addRoutePoint, commitRoute, draggedRoute, drawRoute, hitRoute, previewRoute, routePoint, routeShown, setPickedPoint, targetRoute,
  type RouteHit,
} from '../../state/animation-route';
import { animationState } from '../../state/animation-store';
import { flashNotice } from '../../state/ui-store';

/** How near a press must land, and how far a tap may wander, CSS px. */
const REACH = { mouse: 10, pen: 14, touch: 24 };
const SLOP = { mouse: 3, pen: 5, touch: 8 };
/** A drawn line is fitted to within this, and closes into a loop when its ends
 *  come this near, CSS px. */
const FIT = 2.5;
const CLOSE = 16;
const MAX_MARKS = 240;
const LINE = '#2f8cff';
const HERE = '#ff8a1f';

export interface RouteTool {
  /** True when the press is the route's. */
  begin(e: PointerEvent): boolean;
  extend(e: PointerEvent): boolean;
  end(): boolean;
  cancel(): void;
  draw(ctx: CanvasRenderingContext2D, toScreen: (p: Pt) => Pt): void;
}

export function createRouteTool(deps: { toDoc(x: number, y: number): Pt; scale(): number; redraw(): void }): RouteTool {
  let line: Pt[] | null = null;
  let press:
    | { hit: RouteHit | null; from: Pt; sx: number; sy: number; slop: number; moved: boolean; before: AnimMotion | undefined; base: MotionRoute; to: MotionRoute }
    | null = null;
  const kindOf = (e: PointerEvent): keyof typeof REACH => (e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse');

  const finishDrawing = (pts: Pt[]) => {
    const k = 1 / deps.scale();
    const r = drawRoute(pts, FIT * k, CLOSE * k);
    if (!r) return flashNotice('Drag to draw the route: one stroke, from where it starts to where it ends');
    if (r.still) return flashNotice('This frame shows for one frame only, so it cannot be seen moving. Hold it longer, then key Along.', 6000);
    if (r.grewTo) return flashNotice(`Route set · the drawing is now held for ${r.grewTo} frames, to give it time to travel`, 5000);
    flashNotice(r.offset ? 'Route set · this track’s X and Y keys still shift it off the route' : 'Route set · press Play to see it move', r.offset ? 5000 : undefined);
  };

  return {
    begin(e) {
      const mode = animationState.enabled ? animationState.routeMode : null;
      if (!mode || !motionTarget()) return false;
      const at = deps.toDoc(e.clientX, e.clientY);
      const route = targetRoute();
      if (mode === 'draw' || !route) {
        line = [at];
      } else {
        const kind = kindOf(e);
        const base = cloneRoute(route);
        press = {
          hit: hitRoute(at, REACH[kind] / deps.scale()), from: at, sx: e.clientX, sy: e.clientY, slop: SLOP[kind],
          moved: false, before: cloneMotion(targetMotion()), base, to: base,
        };
        if (press.hit?.kind === 'point') setPickedPoint(press.hit.i);
      }
      deps.redraw();
      return true;
    },
    extend(e) {
      if (line) {
        line.push(deps.toDoc(e.clientX, e.clientY));
      } else if (press) {
        if (!press.moved && Math.hypot(e.clientX - press.sx, e.clientY - press.sy) < press.slop) return true;
        press.moved = true;
        if (!press.hit) return true;
        const at = deps.toDoc(e.clientX, e.clientY);
        press.to = draggedRoute(press.base, press.hit, at.x - press.from.x, at.y - press.from.y);
        previewRoute(press.before, press.to);
      } else return false;
      deps.redraw();
      return true;
    },
    end() {
      if (line) {
        const pts = line;
        line = null;
        finishDrawing(pts);
      } else if (press) {
        const p = press;
        press = null;
        if (p.moved && p.hit) commitRoute(p.before, p.to, p.hit.kind === 'line' ? 'Move route' : 'Edit route');
        else if (!p.moved && p.hit?.kind === 'line') addRoutePoint(p.hit.seg, p.hit.t);
        else if (!p.moved && !p.hit) setPickedPoint(null);
      } else return false;
      deps.redraw();
      return true;
    },
    cancel() {
      if (press?.moved) previewRoute(press.before, press.base);
      line = null;
      press = null;
    },
    draw(ctx, toScreen) {
      if (!animationState.enabled || !routeShown() || animationState.playing) return;
      const m = targetMotion();
      const route = m?.route;
      const mode = animationState.routeMode;
      const trace = (pts: readonly Pt[], closed: boolean) => {
        ctx.beginPath();
        pts.forEach((p, i) => {
          const s = toScreen(p);
          if (i) ctx.lineTo(s.x, s.y);
          else ctx.moveTo(s.x, s.y);
        });
        if (closed) ctx.closePath();
        // White under blue: seen on any artwork.
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = LINE;
        ctx.lineWidth = 2;
        ctx.stroke();
      };
      const dot = (p: Pt, r: number, fill: string, edge: string, width = 1.5) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = edge;
        ctx.lineWidth = width;
        ctx.stroke();
      };
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash([]);
      if (route && m) {
        ctx.globalAlpha = mode === 'draw' ? 0.35 : 1;
        trace(flattenSubpath({ anchors: route.anchors, closed: !!route.closed }, 4 / deps.scale()), !!route.closed);
        const walk = routeWalker(route);
        // One mark per frame: close together is slow, far apart is fast.
        for (const t of routeFrames(m.along, MAX_MARKS)) {
          const p = walk(motionValue(m, 'along', t) / 100);
          if (p) dot(toScreen(p), 2, '#fff', LINE, 1);
        }
        // Which way it runs: an arrow a third of the way along.
        const a = walk(1 / 3);
        const b = walk(1 / 3 + 0.002);
        if (a && b) {
          const sa = toScreen(a);
          const sb = toScreen(b);
          ctx.save();
          ctx.translate(sa.x, sa.y);
          ctx.rotate(Math.atan2(sb.y - sa.y, sb.x - sa.x));
          ctx.beginPath();
          ctx.moveTo(9, 0);
          ctx.lineTo(-6, -7);
          ctx.lineTo(-6, 7);
          ctx.closePath();
          ctx.fillStyle = LINE;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        // Where it is now, under the points so it never hides one.
        const here = walk(motionValue(m, 'along', animationState.slot) / 100);
        if (here) dot(toScreen(here), 9, HERE, '#fff', 2);
        const picked = routePoint();
        if (mode === 'edit') {
          const pa = picked === null ? null : route.anchors[picked];
          if (pa) {
            const s = toScreen(pa);
            for (const [hx, hy] of [[pa.inX, pa.inY], [pa.outX, pa.outY]]) {
              if (!hx && !hy) continue;
              const h = toScreen({ x: pa.x + (hx ?? 0), y: pa.y + (hy ?? 0) });
              ctx.beginPath();
              ctx.moveTo(s.x, s.y);
              ctx.lineTo(h.x, h.y);
              ctx.strokeStyle = LINE;
              ctx.lineWidth = 1;
              ctx.stroke();
              dot(h, 5, '#fff', LINE);
            }
          }
          route.anchors.forEach((q, i) => {
            const s = toScreen(q);
            ctx.fillStyle = i === picked ? LINE : '#fff';
            ctx.strokeStyle = LINE;
            ctx.lineWidth = 1.5;
            ctx.fillRect(s.x - 5, s.y - 5, 10, 10);
            ctx.strokeRect(s.x - 5, s.y - 5, 10, 10);
          });
        } else dot(toScreen(route.anchors[0]), 5, '#fff', LINE, 2);
        ctx.globalAlpha = 1;
      }
      if (line) trace(line, false);
      ctx.restore();
    },
  };
}
