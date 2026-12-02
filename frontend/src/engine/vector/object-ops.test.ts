import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { arrangeObjects, objectsInRect, replaceObjects } from './object-ops';

/**
 * Arrange and marquee for the Select Shape tool. What these pin: front/back
 * move the selection as a block in its own order; forward/backward step past
 * one unselected neighbour and stop at the edge; the selection follows its
 * objects; a marquee picks what it touches, dragged either way.
 */

const L = ['a', 'b', 'c', 'd', 'e'];

describe('arrangeObjects', () => {
  test('front and back move the selection as a block, in order', () => {
    expect(arrangeObjects(L, [1, 3], 'front')).toEqual({ items: ['a', 'c', 'e', 'b', 'd'], selected: [3, 4] });
    expect(arrangeObjects(L, [1, 3], 'back')).toEqual({ items: ['b', 'd', 'a', 'c', 'e'], selected: [0, 1] });
  });

  test('forward / backward step past one neighbour', () => {
    expect(arrangeObjects(L, [1], 'forward')).toEqual({ items: ['a', 'c', 'b', 'd', 'e'], selected: [2] });
    expect(arrangeObjects(L, [1, 2], 'forward')).toEqual({ items: ['a', 'd', 'b', 'c', 'e'], selected: [2, 3] });
    expect(arrangeObjects(L, [3], 'backward')).toEqual({ items: ['a', 'b', 'd', 'c', 'e'], selected: [2] });
  });

  test('at the edge nothing moves; nothing selected is a no-op', () => {
    expect(arrangeObjects(L, [4], 'forward').items).toEqual(L);
    expect(arrangeObjects(L, [0], 'backward').items).toEqual(L);
    expect(arrangeObjects(L, [3, 4], 'forward')).toEqual({ items: L, selected: [3, 4] });
    expect(arrangeObjects(L, [], 'front')).toEqual({ items: L, selected: [] });
    expect(arrangeObjects(L, [9], 'front')).toEqual({ items: L, selected: [] });
  });
});

describe('objectsInRect', () => {
  const box = (x0: number, y0: number, x1: number, y1: number): PathSpec => ({
    subpaths: [{ closed: true, anchors: [{ x: x0, y: y0, kind: 'corner' }, { x: x1, y: y0, kind: 'corner' }, { x: x1, y: y1, kind: 'corner' }] }],
  });
  const specs = [box(0, 0, 10, 10), box(50, 50, 60, 60), box(100, 0, 110, 10)];

  test('picks what the marquee touches, dragged in any direction', () => {
    expect(objectsInRect(specs, { x: 5, y: 5 }, { x: 55, y: 55 })).toEqual([0, 1]);
    expect(objectsInRect(specs, { x: 55, y: 55 }, { x: 5, y: 5 })).toEqual([0, 1]);
    expect(objectsInRect(specs, { x: 20, y: 20 }, { x: 40, y: 40 })).toEqual([]);
    expect(objectsInRect(specs, { x: -10, y: -10 }, { x: 200, y: 200 })).toEqual([0, 1, 2]);
  });
});

describe('replaceObjects', () => {
  test('the new objects take the frontmost (or backmost) selected place; the rest keep order', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect(replaceObjects(items, [1, 3], ['X'], 'front')).toEqual({ items: ['a', 'c', 'X', 'e'], added: [2] });
    expect(replaceObjects(items, [1, 3], ['X'], 'back')).toEqual({ items: ['a', 'X', 'c', 'e'], added: [1] });
    expect(replaceObjects(items, [0, 4], ['X', 'Y'], 'front')).toEqual({ items: ['b', 'c', 'd', 'X', 'Y'], added: [3, 4] });
    expect(replaceObjects(items, [], ['X'], 'front').added).toEqual([]);
  });
});
