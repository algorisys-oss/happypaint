import { describe, expect, it } from 'bun:test';
import { affinePathSpec, flattenSubpath, pathSpecsBounds, type PathSpec, type Subpath } from '../stroke/bezier-path';
import { allCorners, bakeCorners, centreDistance, cornerInfo, geometryOf, hasLiveCorners, radiusAtDistance, setCornerRadius } from './live-corners';
import { specHit } from './hit-test';
import { simplifySpec } from './simplify';
import { locateOnSpec } from './cut';
import { expectWithinBudget } from '../../../test-support/timing-budget';

const square = (r?: number): PathSpec => ({
  subpaths: [{
    closed: true,
    anchors: [
      { x: 0, y: 0, kind: 'corner', ...(r ? { radius: r } : {}) },
      { x: 100, y: 0, kind: 'corner' },
      { x: 100, y: 100, kind: 'corner' },
      { x: 0, y: 100, kind: 'corner' },
    ],
  }],
  fill: { color: [1, 0, 0], opacity: 1 },
});

describe('geometryOf', () => {
  it('no radius: the same array, no work', () => {
    const s = square();
    expect(geometryOf(s)).toBe(s.subpaths);
    expect(hasLiveCorners(s)).toBe(false);
  });
  it('a radius rounds that corner only, onto the true circle', () => {
    const g = geometryOf(square(20))[0];
    expect(g.anchors.length).toBe(5); // one corner became two points
    // The arc stays within 0.1 px of the circle of radius 20 about (20, 20).
    const pts = flattenSubpath(g, 1).filter((p) => p.x < 20 && p.y < 20);
    expect(pts.length).toBeGreaterThan(3);
    for (const p of pts) expect(Math.abs(Math.hypot(p.x - 20, p.y - 20) - 20)).toBeLessThan(0.1);
    // The other corners are untouched.
    expect(g.anchors.some((a) => a.x === 100 && a.y === 100)).toBe(true);
  });
  it('the stored points stay sharp', () => {
    const s = square(20);
    expect(s.subpaths[0].anchors[0]).toEqual({ x: 0, y: 0, kind: 'corner', radius: 20 });
  });
  it('a radius larger than the sides clamps (the square becomes round, not crossed)', () => {
    const s = setCornerRadius(square(), allCorners(square()), 500);
    const pts = flattenSubpath(geometryOf(s)[0], 1);
    for (const p of pts) expect(Math.abs(Math.hypot(p.x - 50, p.y - 50) - 50)).toBeLessThan(0.6);
  });
});

describe('what reads it', () => {
  it('hit-testing follows the rounded outline', () => {
    expect(specHit(square(), { x: 2, y: 2 }, 0)).toBe(true);
    expect(specHit(square(40), { x: 2, y: 2 }, 0)).toBe(false);
  });
  it('bounds and transforms: radius scales with the shape', () => {
    const big = affinePathSpec(square(20), { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 });
    expect(big.subpaths[0].anchors[0].radius).toBeCloseTo(40, 9);
    expect(pathSpecsBounds([square(20)])).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });
  it('Simplify bakes first: the result follows the rounded outline, with no radius left', () => {
    const out = simplifySpec(square(20), 0.5);
    expect(hasLiveCorners(out)).toBe(false);
    // (It may fit side + arc + side as one curve: 3 points is right.)
    const pts = flattenSubpath(geometryOf(square(20))[0], 1);
    for (const p of pts) expect(locateOnSpec(out, p, 1e9)!.dist).toBeLessThan(0.5);
  });
  it('bakeCorners makes the rounding real', () => {
    const b = bakeCorners(square(20));
    expect(hasLiveCorners(b)).toBe(false);
    expect(b.subpaths[0].anchors.length).toBe(5);
  });
});

describe('corner widget maths', () => {
  it('a square corner points inward along the diagonal, 90°', () => {
    const c = cornerInfo(square().subpaths[0], 0)!;
    expect(c.alpha).toBeCloseTo(Math.PI / 2, 9);
    expect(c.inward.x).toBeCloseTo(Math.SQRT1_2, 9);
    expect(c.inward.y).toBeCloseTo(Math.SQRT1_2, 9);
  });
  it('centre distance and radius invert each other', () => {
    const a = Math.PI / 2;
    expect(centreDistance(20, a)).toBeCloseTo(20 * Math.SQRT2, 9);
    expect(radiusAtDistance(centreDistance(37, a), a)).toBeCloseTo(37, 9);
  });
  it('no widget on an open path end, a smooth point, or a straight run', () => {
    const open: Subpath = { closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 10, y: 0, kind: 'corner' }, { x: 20, y: 0, kind: 'corner' }, { x: 20, y: 10, kind: 'corner' }] };
    expect(cornerInfo(open, 0)).toBeNull();
    expect(cornerInfo(open, 1)).toBeNull(); // straight through
    expect(cornerInfo(open, 2)).not.toBeNull();
    expect(cornerInfo({ closed: true, anchors: [{ x: 0, y: 0, kind: 'smooth', inX: -5, inY: 0, outX: 5, outY: 0 }, { x: 10, y: 10, kind: 'corner' }, { x: 0, y: 10, kind: 'corner' }] }, 0)).toBeNull();
  });
});

describe('setCornerRadius', () => {
  it('sets chosen corners, 0 removes, unchanged returns the same object', () => {
    const s = square();
    const one = setCornerRadius(s, [{ subIdx: 0, anchorIdx: 2 }], 15);
    expect(one.subpaths[0].anchors[2].radius).toBe(15);
    expect(one.subpaths[0].anchors[0].radius).toBeUndefined();
    expect(setCornerRadius(one, [{ subIdx: 0, anchorIdx: 2 }], 15)).toBe(one);
    expect(setCornerRadius(one, [{ subIdx: 0, anchorIdx: 2 }], 0).subpaths[0].anchors[2]).toEqual({ x: 100, y: 100, kind: 'corner' });
  });
  it('allCorners lists the four corners of a square', () => {
    expect(allCorners(square()).length).toBe(4);
  });
  it('geometryOf on 2 000 shapes with rounded corners stays cheap', () => {
    const specs = Array.from({ length: 2000 }, (_, i) => setCornerRadius(square(), allCorners(square()), 5 + (i % 10)));
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      for (const s of specs) geometryOf(s);
      best = Math.min(best, performance.now() - t0);
    }
    expectWithinBudget('live corners', best, 60);
  });
});
