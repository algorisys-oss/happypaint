import { describe, expect, test } from 'bun:test';
import type { PathSpec, Subpath } from '../stroke/bezier-path';
import { hitTestSpecs, nextSelection, specHit } from './hit-test';

/**
 * Picking vector objects (the Select Shape tool). What these pin: a fill is
 * hit inside, an unfilled shape only on its outline, a hole is not inside,
 * the stroke width widens the outline, the topmost object wins, and Shift
 * toggles while a plain click replaces.
 */

const rect = (x0: number, y0: number, x1: number, y1: number): Subpath => ({
  closed: true,
  anchors: [
    { x: x0, y: y0, kind: 'corner' },
    { x: x1, y: y0, kind: 'corner' },
    { x: x1, y: y1, kind: 'corner' },
    { x: x0, y: y1, kind: 'corner' },
  ],
});
const stroke = (size: number) => ({ kind: 'plain' as const, brushId: 'x', size, color: [0, 0, 0] as [number, number, number], opacity: 1 });
const fill = { color: [1, 0, 0] as [number, number, number], opacity: 1 };

describe('specHit', () => {
  test('a filled shape is hit inside; an unfilled one only near its outline', () => {
    const filled: PathSpec = { subpaths: [rect(0, 0, 100, 100)], fill };
    const outline: PathSpec = { subpaths: [rect(0, 0, 100, 100)], stroke: stroke(2) };
    expect(specHit(filled, { x: 50, y: 50 }, 3)).toBe(true);
    expect(specHit(outline, { x: 50, y: 50 }, 3)).toBe(false);
    expect(specHit(outline, { x: 100, y: 50 }, 3)).toBe(true);
    expect(specHit(outline, { x: 104, y: 50 }, 3)).toBe(true); // 1 (half width) + 3 slack
    expect(specHit(outline, { x: 105, y: 50 }, 3)).toBe(false);
  });

  test('the closing side counts, and a hole is not inside', () => {
    const outline: PathSpec = { subpaths: [rect(0, 0, 100, 100)], stroke: stroke(2) };
    expect(specHit(outline, { x: 0, y: 50 }, 1)).toBe(true); // the last → first side
    const donut: PathSpec = { subpaths: [rect(0, 0, 100, 100), rect(40, 40, 60, 60)], fill };
    expect(specHit(donut, { x: 20, y: 20 }, 0)).toBe(true);
    expect(specHit(donut, { x: 50, y: 50 }, 0)).toBe(false);
  });

  test('an open path is a line, not an area, even with a fill', () => {
    const line: PathSpec = { subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }] }], fill, stroke: stroke(10) };
    expect(specHit(line, { x: 50, y: 4 }, 0)).toBe(true);
    expect(specHit(line, { x: 50, y: 40 }, 0)).toBe(false);
  });
});

describe('hitTestSpecs', () => {
  test('the topmost (last) object wins; a miss is -1', () => {
    const a: PathSpec = { subpaths: [rect(0, 0, 100, 100)], fill };
    const b: PathSpec = { subpaths: [rect(50, 50, 150, 150)], fill };
    expect(hitTestSpecs([a, b], { x: 75, y: 75 }, 0)).toBe(1);
    expect(hitTestSpecs([a, b], { x: 25, y: 25 }, 0)).toBe(0);
    expect(hitTestSpecs([a, b], { x: 300, y: 300 }, 0)).toBe(-1);
  });
});

describe('nextSelection', () => {
  test('a click replaces; Shift toggles; a click on nothing clears, Shift on nothing keeps', () => {
    expect(nextSelection([0, 2], 1, false)).toEqual([1]);
    expect(nextSelection([0, 2], 2, false)).toEqual([0, 2]); // pressing a selected one keeps the set (to drag it)
    expect(nextSelection([0, 2], 1, true)).toEqual([0, 1, 2]);
    expect(nextSelection([0, 2], 2, true)).toEqual([0]);
    expect(nextSelection([0, 2], -1, false)).toEqual([]);
    expect(nextSelection([0, 2], -1, true)).toEqual([0, 2]);
  });
});

describe('fill rule', () => {
  // Two squares, the inner one wound the same way as the outer: even-odd
  // makes it a hole, non-zero fills it (overlapping glyph contours rely on that).
  const sq = (x0: number, y0: number, x1: number, y1: number): PathSpec['subpaths'][number] => ({
    closed: true,
    anchors: [
      { x: x0, y: y0, kind: 'corner' },
      { x: x1, y: y0, kind: 'corner' },
      { x: x1, y: y1, kind: 'corner' },
      { x: x0, y: y1, kind: 'corner' },
    ],
  });
  const f = { color: [0, 0, 0] as [number, number, number], opacity: 1 };
  test('absent = even-odd: the same-direction inner square is a hole', () => {
    expect(specHit({ subpaths: [sq(0, 0, 100, 100), sq(40, 40, 60, 60)], fill: f }, { x: 50, y: 50 }, 0)).toBe(false);
  });
  test('non-zero fills it; an opposite-wound inner square is still a hole', () => {
    expect(specHit({ subpaths: [sq(0, 0, 100, 100), sq(40, 40, 60, 60)], fill: f, fillRule: 'nonzero' }, { x: 50, y: 50 }, 0)).toBe(true);
    const reversed = { ...sq(40, 40, 60, 60) };
    reversed.anchors = [...reversed.anchors].reverse();
    expect(specHit({ subpaths: [sq(0, 0, 100, 100), reversed], fill: f, fillRule: 'nonzero' }, { x: 50, y: 50 }, 0)).toBe(false);
  });
});
