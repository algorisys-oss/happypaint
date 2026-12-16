import { describe, expect, test } from 'bun:test';
import { eachMatrix, isIdentity, transformEach, TRANSFORM_EACH_DEFAULTS, type TransformEachOptions } from './transform-each';
import { pathSpecsBounds, type PathSpec } from '../stroke/bezier-path';

const box = (x: number, y: number, w: number, h: number): PathSpec => ({
  subpaths: [
    {
      closed: true,
      anchors: [
        { x, y, kind: 'corner' },
        { x: x + w, y, kind: 'corner' },
        { x: x + w, y: y + h, kind: 'corner' },
        { x, y: y + h, kind: 'corner' },
      ],
    },
  ],
  fill: { color: [1, 0, 0], opacity: 1 },
});
const opts = (o: Partial<TransformEachOptions>): TransformEachOptions => ({ ...TRANSFORM_EACH_DEFAULTS, ...o });
const bounds = (s: PathSpec) => pathSpecsBounds([s])!;

describe('transformEach', () => {
  test('each shape scales about its own centre, not the selection’s', () => {
    const specs = [box(0, 0, 100, 100), box(300, 0, 100, 100)];
    const out = transformEach(specs, [[0], [1]], opts({ scaleX: 50, scaleY: 50 }));
    expect(bounds(out.get(0)!)).toEqual({ x: 25, y: 25, width: 50, height: 50 });
    expect(bounds(out.get(1)!)).toEqual({ x: 325, y: 25, width: 50, height: 50 });
  });

  test('a group moves as one: scaled about the group’s centre', () => {
    const specs = [box(0, 0, 100, 100), box(200, 0, 100, 100)];
    const out = transformEach(specs, [[0, 1]], opts({ scaleX: 50, scaleY: 50 }));
    // Group box 0..300 × 0..100, centre (150, 50).
    expect(bounds(out.get(0)!)).toEqual({ x: 75, y: 25, width: 50, height: 50 });
    expect(bounds(out.get(1)!)).toEqual({ x: 175, y: 25, width: 50, height: 50 });
  });

  test('the reference point stays put (top-left)', () => {
    const out = transformEach([box(10, 20, 100, 50)], [[0]], opts({ scaleX: 200, scaleY: 200, fx: 0, fy: 0 }));
    expect(bounds(out.get(0)!)).toEqual({ x: 10, y: 20, width: 200, height: 100 });
  });

  test('move, rotate 90° (clockwise on screen) and reflect', () => {
    const moved = transformEach([box(0, 0, 100, 50)], [[0]], opts({ moveX: 30, moveY: -10 }));
    expect(bounds(moved.get(0)!)).toEqual({ x: 30, y: -10, width: 100, height: 50 });
    const turned = bounds(transformEach([box(0, 0, 100, 50)], [[0]], opts({ angle: 90 })).get(0)!);
    expect(turned.width).toBeCloseTo(50, 9);
    expect(turned.height).toBeCloseTo(100, 9);
    expect(turned.x + turned.width / 2).toBeCloseTo(50, 9);
    // Clockwise: the top-left corner (0,0) goes to the right of the centre's top.
    const m = eachMatrix(opts({ angle: 90 }), 0, 0);
    expect(m.a * 1 + m.c * 0 + m.e).toBeCloseTo(0, 9);
    expect(m.b * 1 + m.d * 0 + m.f).toBeCloseTo(1, 9); // (1,0) → (0,1): x axis turns down
    const flipped = transformEach([box(0, 0, 100, 50)], [[0]], opts({ reflectX: true }));
    const a = flipped.get(0)!.subpaths[0].anchors;
    expect(a[0].x).toBeCloseTo(100, 9);
    expect(a[1].x).toBeCloseTo(0, 9);
  });

  test('Random: each object its own amount between none and the value', () => {
    const specs = [box(0, 0, 100, 100), box(300, 0, 100, 100)];
    const amounts = [0, 0.5];
    let k = 0;
    const out = transformEach(specs, [[0], [1]], opts({ moveX: 40, angle: 0, random: true }), () => amounts[k++]);
    expect(bounds(out.get(0)!).x).toBe(0);
    expect(bounds(out.get(1)!).x).toBe(320);
  });

  test('strokes scale with the shape; isIdentity', () => {
    const s = { ...box(0, 0, 100, 100), stroke: { kind: 'plain' as const, brushId: '', size: 4, color: [0, 0, 0] as [number, number, number], opacity: 1 } };
    const out = transformEach([s], [[0]], opts({ scaleX: 200, scaleY: 200 }));
    expect(out.get(0)!.stroke!.size).toBeCloseTo(8, 9);
    expect(isIdentity(TRANSFORM_EACH_DEFAULTS)).toBe(true);
    expect(isIdentity(opts({ reflectY: true }))).toBe(false);
  });
});
