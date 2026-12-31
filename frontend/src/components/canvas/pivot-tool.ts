/**
 * pivot-tool — put the motion pivot on the canvas (animation A1, slice 6): a
 * press or a drag places it, so a shoulder is where an arm turns. One press at
 * a time from paint-canvas's sink, like the route tool.
 */

import { cloneMotion, type AnimMotion } from '../../engine/anim/motion';
import type { Pt } from '../../engine/anim/motion-tree';
import { motionTarget, restoreMotion, setPivot, targetMotion, targetPivot, targetSpace } from '../../state/animation-motion';
import { animationState } from '../../state/animation-store';
import type { RouteTool } from './route-tool';

const HERE = '#ff8a1f';

export function createPivotTool(deps: { toDoc(x: number, y: number): Pt; redraw(): void }): RouteTool {
  /** `space` is fixed for the whole press: the pivot being moved is part of it. */
  let press: { space: ReturnType<typeof targetSpace>; before: AnimMotion | undefined; at: Pt } | null = null;
  const place = (e: PointerEvent) => {
    press!.at = deps.toDoc(e.clientX, e.clientY);
    const p = press!.space.to(press!.at);
    setPivot(p.x, p.y, { live: true, before: press!.before });
    deps.redraw();
  };
  return {
    begin(e) {
      if (!animationState.enabled || !animationState.pivotMode || !motionTarget()) return false;
      press = { space: targetSpace(true), before: cloneMotion(targetMotion()), at: { x: 0, y: 0 } };
      place(e);
      return true;
    },
    extend(e) {
      if (!press) return false;
      place(e);
      return true;
    },
    end() {
      if (!press) return false;
      const { space, at, before } = press;
      press = null;
      const p = space.to(at);
      setPivot(p.x, p.y, { before });
      deps.redraw();
      return true;
    },
    cancel() {
      if (press) restoreMotion(press.before);
      press = null;
    },
    draw(ctx, toScreen) {
      if (!animationState.enabled || !animationState.pivotMode || animationState.playing || !motionTarget()) return;
      const [x, y] = targetPivot();
      const c = toScreen(press ? press.at : targetSpace(true).from({ x, y }));
      ctx.save();
      ctx.setLineDash([]);
      for (const [colour, width] of [['#fff', 4], [HERE, 2]] as const) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, 9, 0, Math.PI * 2);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          ctx.moveTo(c.x + dx * 4, c.y + dy * 4);
          ctx.lineTo(c.x + dx * 16, c.y + dy * 16);
        }
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}
