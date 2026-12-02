import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { nodeAt } from './hit-test';
import { convertNode, deleteNode, dragNode, insertNode } from './node-edit';

/**
 * Point editing of one vector object (Select Shape). What these pin: handle
 * tips are found before anchors and the nearest wins; dragging an anchor
 * carries its handles; a smooth handle swings its partner unless Alt breaks
 * it; Shift snaps a handle to 45°; delete keeps two points; insert lands on
 * the outline and keeps the shape; the input spec is never changed.
 */

const square = (): PathSpec => ({
  subpaths: [
    {
      closed: true,
      anchors: [
        { x: 0, y: 0, kind: 'corner' },
        { x: 100, y: 0, kind: 'smooth', inX: -20, inY: 0, outX: 20, outY: 0 },
        { x: 100, y: 100, kind: 'corner' },
        { x: 0, y: 100, kind: 'corner' },
      ],
    },
  ],
  stroke: { kind: 'plain', size: 2, color: [0, 0, 0], opacity: 1 } as PathSpec['stroke'],
});

describe('nodeAt', () => {
  test('handle tips before anchors; nearest within each kind; null when far', () => {
    const s = square();
    expect(nodeAt(s, { x: 120, y: 1 }, 6)).toEqual({ subIdx: 0, anchorIdx: 1, target: 'out' });
    expect(nodeAt(s, { x: 81, y: 0 }, 6)).toEqual({ subIdx: 0, anchorIdx: 1, target: 'in' });
    expect(nodeAt(s, { x: 99, y: 98 }, 6)).toEqual({ subIdx: 0, anchorIdx: 2, target: 'anchor' });
    expect(nodeAt(s, { x: 50, y: 50 }, 6)).toBeNull();
  });
});

describe('dragNode', () => {
  test('an anchor carries its handles; the base is untouched', () => {
    const s = square();
    const next = dragNode(s, { subIdx: 0, anchorIdx: 1, target: 'anchor' }, { x: 110, y: 10 });
    const a = next.subpaths[0].anchors[1];
    expect([a.x, a.y, a.outX, a.inX]).toEqual([110, 10, 20, -20]);
    expect(s.subpaths[0].anchors[1].x).toBe(100);
  });

  test('a smooth handle swings its partner; Alt breaks it into a corner', () => {
    const s = square();
    const hit = { subIdx: 0, anchorIdx: 1, target: 'out' as const };
    const smooth = dragNode(s, hit, { x: 100, y: 30 }).subpaths[0].anchors[1];
    expect([smooth.outX, smooth.outY, smooth.inX, smooth.inY]).toEqual([0, 30, -0, -30]);
    const broken = dragNode(s, hit, { x: 100, y: 30 }, { breakSmooth: true }).subpaths[0].anchors[1];
    expect(broken.kind).toBe('corner');
    expect([broken.outX, broken.outY, broken.inX, broken.inY]).toEqual([0, 30, -20, 0]);
  });

  test('Shift snaps a handle to 45°', () => {
    const a = dragNode(square(), { subIdx: 0, anchorIdx: 1, target: 'out' }, { x: 130, y: 28 }, { constrain: true }).subpaths[0].anchors[1];
    expect(Math.abs(a.outX!)).toBeCloseTo(Math.abs(a.outY!), 9);
  });
});

describe('delete, convert, insert', () => {
  test('delete keeps at least two anchors', () => {
    let s = square();
    s = deleteNode(s, 0, 0);
    s = deleteNode(s, 0, 0);
    expect(s.subpaths[0].anchors.length).toBe(2);
    expect(deleteNode(s, 0, 0)).toBe(s);
  });

  test('convert toggles corner and smooth', () => {
    const s = convertNode(square(), 0, 2);
    expect(s.subpaths[0].anchors[2].kind).toBe('smooth');
    expect(convertNode(s, 0, 2).subpaths[0].anchors[2].kind).toBe('corner');
  });

  test('insert lands on the outline, and only near it', () => {
    const s = insertNode(square(), { x: 2, y: 50 }, 5)!;
    expect(s.subpaths[0].anchors.length).toBe(5);
    const added = s.subpaths[0].anchors.find((a) => a.x === 0 && Math.abs(a.y - 50) < 5);
    expect(added).toBeTruthy();
    expect(insertNode(square(), { x: 50, y: 50 }, 5)).toBeNull();
  });
});
