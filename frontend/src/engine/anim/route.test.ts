import { describe, expect, test } from 'bun:test';
import { cloneRoute, reversedRoute, routeAt, routeFrames, sanitizeRoute, type MotionRoute } from './route';
import { cloneMotion, copiedKeys, hasMotion, motionAt, motionProps, sanitizeMotion, withKey, withKeysPasted, withoutPoseKey, withPoseKey, type AnimMotion } from './motion';

const DOC = { width: 400, height: 200 };
const L: MotionRoute = { anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }, { x: 100, y: 100, kind: 'corner' }] };
/** A quarter-ish arc whose handles are very uneven, so its parameter is not its length. */
const BENT: MotionRoute = { anchors: [{ x: 0, y: 0, outX: 10, outY: 0, kind: 'corner' }, { x: 200, y: 100, inX: -180, inY: 0, kind: 'corner' }] };
const SQUARE: MotionRoute = { closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }, { x: 100, y: 100, kind: 'corner' }, { x: 0, y: 100, kind: 'corner' }] };

describe('motion route (A1 slice 5)', () => {
  test('a straight-line route is walked by length, not by point', () => {
    expect(routeAt(L, 0)).toMatchObject({ x: 0, y: 0 });
    expect(routeAt(L, 0.25)!.x).toBeCloseTo(50, 3);
    expect(routeAt(L, 0.75)!.y).toBeCloseTo(50, 3);
    expect(routeAt(L, 1)).toMatchObject({ x: 100, y: 100 });
  });

  test('equal steps along a bent curve are equal distances', () => {
    // Distance along the curve, in small chords: one long chord cuts the bend.
    const p = Array.from({ length: 1001 }, (_, i) => routeAt(BENT, i / 1000)!);
    const d = Array.from({ length: 20 }, (_, k) => {
      let sum = 0;
      for (let i = k * 50; i < (k + 1) * 50; i++) sum += Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y);
      return sum;
    });
    expect(Math.max(...d) / Math.min(...d)).toBeLessThan(1.005);
  });

  test('direction: along the line, also where a handle is missing', () => {
    expect(routeAt(L, 0.1)!.angle).toBeCloseTo(0, 6);
    expect(routeAt(L, 0)!.angle).toBeCloseTo(0, 6);
    expect(routeAt(L, 1)!.angle).toBeCloseTo(Math.PI / 2, 6);
    expect(routeAt(BENT, 1)!.angle).toBeCloseTo(0, 6);
  });

  test('past the ends: an open route runs on straight, a loop goes round', () => {
    expect(routeAt(L, 1.1)).toMatchObject({ x: 100 });
    expect(routeAt(L, 1.1)!.y).toBeCloseTo(120, 3);
    expect(routeAt(L, -0.1)!.x).toBeCloseTo(-20, 3);
    expect(routeAt(SQUARE, 1.125)!.x).toBeCloseTo(50, 3);
    expect(routeAt(SQUARE, -0.125)!.y).toBeCloseTo(50, 3);
    expect(routeAt(SQUARE, 1)).toMatchObject({ x: 0, y: 0 });
  });

  test('a route with no length stays on its point; none at all is null', () => {
    const p = { x: 7, y: 8, kind: 'corner' as const };
    expect(routeAt({ anchors: [p, { ...p }] }, 0.5)).toEqual({ x: 7, y: 8, angle: 0 });
    expect(routeAt({ anchors: [] }, 0.5)).toBeNull();
  });

  test('reversed: the same line from the other end', () => {
    const r = reversedRoute(BENT);
    for (const u of [0, 0.3, 0.8, 1]) {
      expect(routeAt(r, u)!.x).toBeCloseTo(routeAt(BENT, 1 - u)!.x, 1);
      expect(routeAt(r, u)!.y).toBeCloseTo(routeAt(BENT, 1 - u)!.y, 1);
    }
    // A loop keeps its first point first.
    expect(reversedRoute(SQUARE).anchors[0]).toMatchObject({ x: 0, y: 0 });
    expect(reversedRoute(SQUARE).anchors[1]).toMatchObject({ x: 0, y: 100 });
  });

  test('stored routes are read defensively', () => {
    expect(sanitizeRoute(null)).toBeUndefined();
    expect(sanitizeRoute({ anchors: [{ x: 1, y: 2 }] })).toBeUndefined();
    expect(sanitizeRoute({ anchors: [{ x: 1, y: 2 }, { x: NaN, y: 2 }, 'no', { x: 5, y: 6, outX: 'a', inX: 3, inY: 4, kind: 'smooth', junk: 1 }], closed: 'yes', orient: true })).toEqual({
      anchors: [{ x: 1, y: 2, kind: 'corner' }, { x: 5, y: 6, inX: 3, inY: 4, kind: 'smooth' }], orient: true,
    });
  });

  test('a clone shares nothing', () => {
    const c = cloneRoute(BENT);
    expect(c).toEqual(BENT);
    c.anchors[0].x = 99;
    expect(BENT.anchors[0].x).toBe(0);
  });

  test('one mark per frame between the first key and the last', () => {
    expect(routeFrames([{ t: 2, v: 0 }, { t: 6, v: 100 }], 500)).toEqual([2, 3, 4, 5, 6]);
    expect(routeFrames([{ t: 3, v: 0 }], 500)).toEqual([3]);
    expect(routeFrames(undefined, 500)).toEqual([0]);
    expect(routeFrames([{ t: 0, v: 0 }, { t: 1000, v: 100 }], 100).length).toBeLessThanOrEqual(102);
  });
});

describe('following a route', () => {
  const ride: AnimMotion = { pivot: [50, 50], route: L, along: [{ t: 0, v: 0 }, { t: 10, v: 100 }] };

  test('the pivot rides the route; X and Y are an offset from it', () => {
    expect(motionAt(ride, 0, DOC)).toMatchObject({ dx: -50, dy: -50, rot: 0, px: 50, py: 50 });
    expect(motionAt(ride, 10, DOC)).toMatchObject({ dx: 50, dy: 50 });
    expect(motionAt({ ...ride, x: [{ t: 0, v: 7 }] }, 10, DOC)!.dx).toBeCloseTo(57, 6);
  });

  test('facing the way it goes adds to the keyed rotation', () => {
    const m: AnimMotion = { ...ride, route: { ...L, orient: true }, rot: [{ t: 0, v: 90 }] };
    expect(motionAt(m, 10, DOC)!.rot).toBeCloseTo(Math.PI, 6);
    expect(motionAt(ride, 10, DOC)!.rot).toBe(0);
  });

  test('a route with no key yet waits at its start', () => {
    expect(hasMotion({ route: L })).toBe(true);
    expect(motionAt({ route: L, pivot: [0, 0] }, 5, DOC)).toMatchObject({ dx: 0, dy: 0 });
  });

  test('Along is a value only a track with a route has', () => {
    expect(motionProps(ride)).toContain('along');
    expect(motionProps({ x: [] })).not.toContain('along');
    expect(withPoseKey({ x: [{ t: 0, v: 1 }] }, 3).along).toBeUndefined();
    expect(withPoseKey(ride, 5).along).toHaveLength(3);
    // Every key gone: the route stays.
    expect(withoutPoseKey(withoutPoseKey(ride, 0), 10)).toEqual({ pivot: [50, 50], route: L });
  });

  test('clone and stored form keep the route; a broken one takes its keys along', () => {
    expect(cloneMotion(ride)).toEqual(ride);
    expect(cloneMotion(ride)!.route).not.toBe(ride.route);
    expect(sanitizeMotion(JSON.parse(JSON.stringify(ride)))).toEqual(ride);
    expect(sanitizeMotion({ ...ride, route: { anchors: [] } })).toEqual({ pivot: [50, 50] });
  });

  test('copied keys bring the route to a track without one, and leave another alone', () => {
    const clip = copiedKeys(ride, [0, 10])!;
    expect(withKeysPasted(undefined, clip, 0, 20)).toMatchObject({ route: L, along: [{ t: 0, v: 0 }, { t: 10, v: 100 }] });
    expect(withKeysPasted({ route: SQUARE }, clip, 0, 20)!.route).toEqual(SQUARE);
    // Keys of other values only: no route comes with them.
    const xOnly = copiedKeys({ ...withKey(ride, 'x', 4, 9) }, [4])!;
    expect(withKeysPasted(undefined, xOnly, 0, 20)!.route).toBeUndefined();
  });
});
