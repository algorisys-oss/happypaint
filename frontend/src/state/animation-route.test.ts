import { beforeEach, describe, expect, test } from 'bun:test';
import type { AnimMotion } from '../engine/anim/motion';
import type { LayerMeta } from '../engine/paint-engine';
import { animationState, seedAnimation, setAnimationEnabled, setMotionDrag, setPegMode, setRouteMode, setSlot } from './animation-store';
import { canDeletePoint, draggedRoute, drawRoute, hitRoute, removeRoute, reverseRoute, routePoint, setPickedPoint, targetRoute } from './animation-route';
import { targetMotion as live } from './animation-motion';
import { type DocumentHandler, documentState, registerDocumentHandler, setLayersMeta } from './document-store';

/** Drawing and editing a motion route (A1 slice 5), on a faked engine. */

let current: LayerMeta[] = [];
const show = (layers: LayerMeta[], active: string) => {
  current = layers;
  setLayersMeta(structuredClone(layers), active);
};
const put = (id: string, motion: AnimMotion | null | undefined, holds: readonly { id: string; hold: number }[] = []) => {
  const next = structuredClone(current);
  next.find((n) => n.id === id)!.animMotion = motion ? JSON.parse(JSON.stringify(motion)) : undefined;
  for (const h of holds) next.find((n) => n.id === h.id)!.holdFrames = h.hold;
  show(next, documentState.activeLayerId!);
};
const frame = (id: string, hold = 1, extra: Partial<LayerMeta> = {}) => ({ id, kind: 'layer', name: id, visible: true, holdFrames: hold, ...extra }) as unknown as LayerMeta;
/** A plain copy: toMatchObject does not see into the store's proxies. */
const targetMotion = (): AnimMotion | undefined => { const m = live(); return m && JSON.parse(JSON.stringify(m)); };
const LINE = Array.from({ length: 30 }, (_, i) => ({ x: i * 10, y: 40 }));

beforeEach(() => {
  registerDocumentHandler({
    commitMotionEdit: (edits, _label, holds) => edits.forEach((e) => put(e.id, e.after, holds)),
    commitNodeMotion: (id, _before, after) => put(id, after),
    layerContentBounds: () => [{ id: 'a', bounds: { x: 100, y: 200, width: 40, height: 20 } }],
  } as Partial<DocumentHandler> as DocumentHandler);
  seedAnimation(undefined);
  setPickedPoint(null);
});

describe('drawing a route', () => {
  test('a flipbook frame is timed over its own hold', () => {
    show([frame('a', 3), frame('b', 6), frame('c', 2)], 'b');
    setAnimationEnabled(true);
    setSlot(4);
    expect(drawRoute(LINE, 2, 10)).toEqual({ grewTo: null, still: false, offset: false });
    expect(targetMotion()!.along!.map((k) => [k.t, k.v])).toEqual([[3, 0], [8, 100]]);
    expect(targetMotion()!.pivot).toEqual([120, 210]);
    expect(animationState.routeMode).toBe('edit');
  });

  test('one that shows for a single frame says so, and nothing else is held longer', () => {
    show([frame('a'), frame('b')], 'a');
    setAnimationEnabled(true);
    expect(drawRoute(LINE, 2, 10)).toMatchObject({ still: true, grewTo: null });
    expect(documentState.layers.map((l) => l.holdFrames)).toEqual([1, 1]);
  });

  test('a lone frame is held on for 24', () => {
    show([frame('a')], 'a');
    setAnimationEnabled(true);
    expect(drawRoute(LINE, 2, 10)).toMatchObject({ grewTo: 24, still: false });
    expect(targetMotion()!.along!.at(-1)!.t).toBe(23);
  });

  test('a pivot that was set stays, and X keys are pointed out', () => {
    show([frame('a', 9, { animMotion: { pivot: [5, 6], x: [{ t: 0, v: 3 }] } })], 'a');
    setAnimationEnabled(true);
    expect(drawRoute(LINE, 2, 10)!.offset).toBe(true);
    expect(targetMotion()).toMatchObject({ pivot: [5, 6], x: [{ t: 0, v: 3 }] });
  });

  test('a tap is not a route', () => {
    show([frame('a', 9)], 'a');
    setAnimationEnabled(true);
    expect(drawRoute([{ x: 5, y: 5 }, { x: 5.5, y: 5 }], 2, 10)).toBeNull();
    expect(targetMotion()).toBeUndefined();
  });
});

describe('editing a route', () => {
  const smooth = { x: 50, y: 50, inX: -20, inY: 0, outX: 10, outY: 0, kind: 'smooth' as const };
  const route = { anchors: [{ x: 0, y: 0, kind: 'corner' as const }, smooth, { x: 100, y: 0, kind: 'corner' as const }] };
  beforeEach(() => {
    show([frame('a', 9, { animMotion: { route, along: [{ t: 0, v: 0 }], y: [{ t: 0, v: 1 }] } })], 'a');
    setAnimationEnabled(true);
  });

  test('a smooth point keeps its handles in line, each its own length', () => {
    const r = draggedRoute(route, { kind: 'out', i: 1 }, -10, 30); // out → (0, 30)
    expect(r.anchors[1]).toMatchObject({ outX: 0, outY: 30, inY: -20 });
    expect(r.anchors[1].inX).toBeCloseTo(0, 9);
    expect(route.anchors[1]).toEqual(smooth); // untouched
  });

  test('what a press takes: points first, handles only of the picked one, then the line', () => {
    expect(hitRoute({ x: 52, y: 50 }, 6)).toEqual({ kind: 'point', i: 1 });
    expect(hitRoute({ x: 31, y: 50 }, 4)?.kind).not.toBe('in');
    setPickedPoint(1);
    expect(hitRoute({ x: 31, y: 50 }, 4)).toEqual({ kind: 'in', i: 1 });
    expect(hitRoute({ x: 50, y: -80 }, 10)).toBeNull();
    expect(hitRoute({ x: 82, y: 25 }, 14)?.kind).toBe('line');
  });

  test('Reverse keeps the same point picked; a route keeps two points', () => {
    setPickedPoint(0);
    reverseRoute();
    expect(routePoint()).toBe(2);
    expect(canDeletePoint()).toBe(true);
    put('a', { route: { anchors: route.anchors.slice(0, 2) } });
    expect(routePoint()).toBeNull(); // it went with an undo
    setPickedPoint(0);
    expect(canDeletePoint()).toBe(false);
  });

  test('Remove takes the route and Along, and leaves the rest', () => {
    setRouteMode('edit');
    removeRoute();
    expect(targetRoute()).toBeUndefined();
    expect(targetMotion()).toMatchObject({ y: [{ t: 0, v: 1 }] });
    expect(targetMotion()!.along).toBeUndefined();
    expect(animationState.routeMode).toBeNull();
  });

  test('one canvas mode at a time', () => {
    setMotionDrag(true);
    setRouteMode('draw');
    expect(animationState.motionDrag).toBe(false);
    setPegMode(true);
    expect(animationState.routeMode).toBeNull();
    setRouteMode('edit');
    expect(animationState.pegMode).toBe(false);
    setMotionDrag(true);
    expect(animationState.routeMode).toBeNull();
  });
});
