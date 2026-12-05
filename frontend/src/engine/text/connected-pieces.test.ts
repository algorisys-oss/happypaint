import { describe, expect, test } from 'bun:test';
import type { Subpath } from '../stroke/bezier-path';
import { connectedPieces } from './text-outlines';

/**
 * Traced Create Outlines splits each colour into connected pieces (v0.241.8):
 * an outer contour with its holes. Pinned: an "o" (ring + hole) is one piece,
 * an "i" (stem + dot) is two, an island inside a hole is its own piece, and
 * pieces come left to right.
 */
const box = (x: number, y: number, w: number, h: number): Subpath => ({
  closed: true,
  anchors: [
    { x, y, kind: 'corner' },
    { x: x + w, y, kind: 'corner' },
    { x: x + w, y: y + h, kind: 'corner' },
    { x, y: y + h, kind: 'corner' },
  ],
});

describe('connectedPieces', () => {
  test('a letter with a hole is one piece', () => {
    const o = [box(0, 0, 10, 10), box(3, 3, 4, 4)];
    const out = connectedPieces(o);
    expect(out.length).toBe(1);
    expect(out[0].length).toBe(2);
  });

  test('separate contours are separate pieces, left to right', () => {
    const out = connectedPieces([box(30, 0, 5, 5), box(0, 0, 5, 20), box(0, 25, 5, 5)]);
    expect(out.length).toBe(3);
    expect(out.map((p) => p[0].anchors[0].x)).toEqual([0, 0, 30]);
  });

  test('an island inside a hole is its own piece; the hole stays with its outer', () => {
    const out = connectedPieces([box(0, 0, 30, 30), box(5, 5, 20, 20), box(12, 12, 6, 6)]);
    expect(out.length).toBe(2);
    const sizes = out.map((p) => p.length).sort();
    expect(sizes).toEqual([1, 2]);
  });
});
