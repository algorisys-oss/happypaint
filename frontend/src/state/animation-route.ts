/**
 * animation-route — drawing and editing the line a track follows (animation
 * A1, slice 5). The maths is engine/anim/route.ts; here each edit becomes one
 * undo step on the Motion panel's target. Which point is picked is UI state.
 */

import { createSignal } from 'solid-js';
import { cloneMotion, type AnimMotion } from '../engine/anim/motion';
import { splitShapeId } from '../engine/anim/shape-pose';
import { cloneRoute, reversedRoute, type MotionRoute } from '../engine/anim/route';
import {
  closestSegment, deleteAnchor, insertAnchorAtSegment, moveAnchor, toggleAnchorKind, type PathAnchor, type Pt,
} from '../engine/stroke/bezier-path';
import { fitFreehand } from '../engine/vector/pencil';
import { drawingCentre, motionTarget, targetMotion } from './animation-motion';
import { animationState, frames, holdsToReach, inTracksMode, setPivotMode, setRouteMode, totalSlots } from './animation-store';
import { commitMotionEdit, commitNodeMotion, findLayerMeta, setNodeMotion } from './document-store';

/** The route shows on the canvas while the Motion panel is open. */
const [routeShown, setRouteShown] = createSignal(false);
const [pickedPoint, setPickedPoint] = createSignal<number | null>(null);
export { routeShown, setPickedPoint, setRouteShown };

export function targetRoute(): MotionRoute | undefined {
  return targetMotion()?.route;
}

/** The picked point, while it still exists (an undo can take it away). */
export function routePoint(): number | null {
  const i = pickedPoint();
  return i !== null && i < (targetRoute()?.anchors.length ?? 0) ? i : null;
}

/** Room to move in, when the timeline holds a single frame. */
const FIRST_LENGTH = 24;

/** The frames a new route is timed over: all of the time its node shows, which
 *  for a part is the time of the drawing it is on. */
function shownSpan(nodeId: string, slots: number): [number, number] {
  // A shape shows as long as its layer does.
  const id = splitShapeId(nodeId)?.layerId ?? nodeId;
  const f = frames().find((x) => x.id === id || !!findLayerMeta(id, [findLayerMeta(x.id)!]));
  // A lone flipbook frame is held on, so it spans the whole timeline.
  if (f && (inTracksMode() || frames().length > 1)) return [f.firstSlot, Math.min(slots, f.firstSlot + f.hold) - 1];
  return [0, Math.max(0, slots - 1)];
}

export interface DrawnRoute {
  /** The timeline's new length, when a single frame had to be held on. */
  grewTo: number | null;
  /** The node shows for one frame only, so it cannot be seen moving. */
  still: boolean;
  /** Keys on X or Y that now add to the route. */
  offset: boolean;
}

/**
 * Make a drawn line the target's route; null when it was only a tap. The first
 * route is timed over all the frames the target shows, and what is drawn is
 * centred on the line; drawing it again keeps the timing.
 */
export function drawRoute(points: readonly Pt[], tolerance: number, closeWithin: number): DrawnRoute | null {
  const node = motionTarget();
  const fit = node && fitFreehand(points, tolerance, { closeDist: closeWithin });
  if (!node || !fit || fit.anchors.length < 2) return null;
  const before = cloneMotion(node.animMotion);
  const next: AnimMotion = cloneMotion(before) ?? {};
  const orient = before?.route?.orient;
  next.route = tidy({ anchors: fit.anchors, ...(fit.closed ? { closed: true } : {}), ...(orient ? { orient } : {}) });
  if (!next.pivot) {
    const c = drawingCentre();
    if (c) next.pivot = c;
  }
  let grow: ReturnType<typeof holdsToReach> = { holds: [], slots: totalSlots() };
  let still = false;
  if (!next.along?.length) {
    if (grow.slots < 2) grow = holdsToReach(FIRST_LENGTH);
    const [a, b] = shownSpan(node.id, grow.slots);
    still = a === b;
    next.along = still ? [{ t: a, v: 0, ease: 'linear' }] : [{ t: a, v: 0, ease: 'linear' }, { t: b, v: 100, ease: 'linear' }];
  }
  commitMotionEdit([{ id: node.id, before, after: next }], 'Draw route', grow.holds);
  setPickedPoint(null);
  setRouteMode('edit');
  return { grewTo: grow.holds.length ? grow.slots : null, still, offset: !!(next.x?.length || next.y?.length) };
}

/** Hundredths of a pixel are plenty, and keep the file small. */
function tidy(r: MotionRoute): MotionRoute {
  const out = cloneRoute(r);
  for (const a of out.anchors) {
    for (const f of ['x', 'y', 'inX', 'inY', 'outX', 'outY'] as const) {
      const v = a[f];
      if (v !== undefined) a[f] = Math.round(v * 100) / 100;
    }
  }
  return out;
}

const withRoute = (m: AnimMotion | undefined, route: MotionRoute): AnimMotion => ({ ...cloneMotion(m), route: tidy(route) });

/** Show an edited route with no undo step (a drag under way). */
export function previewRoute(before: AnimMotion | undefined, route: MotionRoute): void {
  const node = motionTarget();
  if (node) setNodeMotion(node.id, withRoute(before, route));
}

/** Record an edit as one undo step back to `before`. */
export function commitRoute(before: AnimMotion | undefined, route: MotionRoute, label = 'Edit route'): void {
  const node = motionTarget();
  if (node) commitNodeMotion(node.id, before, withRoute(before, route), label);
}

const edit = (label: string, f: (r: MotionRoute) => MotionRoute) => {
  const before = cloneMotion(targetMotion());
  if (before?.route) commitRoute(before, f(cloneRoute(before.route)), label);
};

const asSubpath = (r: MotionRoute) => ({ anchors: r.anchors, closed: !!r.closed });

export function reverseRoute(): void {
  const i = routePoint();
  const r = targetRoute();
  if (!r) return;
  const n = r.anchors.length;
  edit('Reverse route', reversedRoute);
  if (i !== null) setPickedPoint(r.closed ? (n - i) % n : n - 1 - i);
}

export function toggleRouteClosed(): void {
  edit('Route loop', (r) => {
    if (r.closed) delete r.closed;
    else r.closed = true;
    return r;
  });
}

export function toggleRouteOrient(): void {
  edit('Face along route', (r) => {
    if (r.orient) delete r.orient;
    else r.orient = true;
    return r;
  });
}

/** Take the route away with its timing; other keys stay. */
export function removeRoute(): void {
  const before = cloneMotion(targetMotion());
  const node = motionTarget();
  if (!node || !before?.route) return;
  const next = cloneMotion(before)!;
  delete next.route;
  delete next.along;
  commitNodeMotion(node.id, before, cloneMotion(next), 'Remove route');
  setPickedPoint(null);
  setRouteMode(null);
}

/** A route keeps two points at least. */
export function canDeletePoint(): boolean {
  return routePoint() !== null && (targetRoute()?.anchors.length ?? 0) > 2;
}

export function deleteRoutePoint(): boolean {
  const i = routePoint();
  if (i === null || !canDeletePoint()) return false;
  edit('Delete route point', (r) => ({ ...r, anchors: deleteAnchor(asSubpath(r), i).anchors }));
  setPickedPoint(null);
  return true;
}

export function toggleRoutePointKind(): void {
  const i = routePoint();
  if (i !== null) edit('Route point', (r) => ({ ...r, anchors: toggleAnchorKind(r.anchors, i) }));
}

// ── Taking hold of it on the canvas ──

export type RouteHit = { kind: 'in' | 'out' | 'point'; i: number } | { kind: 'line'; seg: number; t: number };

/** What is under a press: a handle of the picked point, a point, or the line. */
export function hitRoute(p: Pt, reach: number): RouteHit | null {
  const r = targetRoute();
  if (!r) return null;
  let best: { hit: RouteHit; d: number } | null = null;
  const see = (hit: RouteHit, x: number, y: number) => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= reach && (!best || d < best.d)) best = { hit, d };
  };
  r.anchors.forEach((a, i) => see({ kind: 'point', i }, a.x, a.y));
  const i = routePoint();
  if (i !== null) {
    const a = r.anchors[i];
    if (a.inX || a.inY) see({ kind: 'in', i }, a.x + (a.inX ?? 0), a.y + (a.inY ?? 0));
    if (a.outX || a.outY) see({ kind: 'out', i }, a.x + (a.outX ?? 0), a.y + (a.outY ?? 0));
  }
  if (best) return (best as { hit: RouteHit }).hit;
  const on = closestSegment(asSubpath(cloneRoute(r)), p.x, p.y, reach);
  return on && { kind: 'line', seg: on.seg, t: on.t };
}

/** The route with what was taken hold of moved by (dx, dy). The line itself
 *  moves the whole route. */
export function draggedRoute(r: MotionRoute, hit: RouteHit, dx: number, dy: number): MotionRoute {
  if (hit.kind === 'line') return { ...r, anchors: r.anchors.map((a) => ({ ...a, x: a.x + dx, y: a.y + dy })) };
  const a = r.anchors[hit.i];
  if (!a) return r;
  if (hit.kind === 'point') return { ...r, anchors: moveAnchor(r.anchors, hit.i, a.x + dx, a.y + dy) };
  const [hx, hy, ox, oy] = hit.kind === 'in' ? (['inX', 'inY', 'outX', 'outY'] as const) : (['outX', 'outY', 'inX', 'inY'] as const);
  const next: PathAnchor = { ...a, [hx]: (a[hx] ?? 0) + dx, [hy]: (a[hy] ?? 0) + dy };
  // A smooth point stays smooth: the other handle turns with this one and
  // keeps its own length.
  const len = Math.hypot(next[hx]!, next[hy]!);
  const other = Math.hypot(a[ox] ?? 0, a[oy] ?? 0);
  if (a.kind === 'smooth' && len > 1e-6 && other > 0) {
    next[ox] = (-next[hx]! / len) * other;
    next[oy] = (-next[hy]! / len) * other;
  }
  return { ...r, anchors: r.anchors.map((q, i) => (i === hit.i ? next : q)) };
}

/** Add a point on the line, which keeps its shape, and pick it. */
export function addRoutePoint(seg: number, t: number): void {
  edit('Add route point', (r) => ({ ...r, anchors: insertAnchorAtSegment(asSubpath(r), seg, t).anchors }));
  setPickedPoint(seg + 1);
}

/** Esc and Delete while a route is on the canvas, and Esc from the pivot;
 *  false when not ours. */
export function handleRouteKey(e: KeyboardEvent): boolean {
  if (!animationState.enabled || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (animationState.pivotMode && e.key === 'Escape') {
    setPivotMode(false);
    return true;
  }
  if (!animationState.routeMode) return false;
  if (e.key === 'Escape') {
    if (animationState.routeMode === 'draw' && targetRoute()) setRouteMode('edit');
    else if (animationState.routeMode === 'edit' && routePoint() !== null) setPickedPoint(null);
    else setRouteMode(null);
    return true;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    // Never on to "clear the layer": the canvas belongs to the route now.
    deleteRoutePoint();
    return true;
  }
  return false;
}
