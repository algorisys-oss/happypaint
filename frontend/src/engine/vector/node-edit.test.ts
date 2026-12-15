import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { nodeAt } from './hit-test';
import { anchorsInRect, averageAnchors, convertNode, deleteAnchors, deleteNode, dragNode, insertNode, joinAnchors, moveAnchors, nextAnchorSelection } from './node-edit';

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

describe('several points (v0.243.0)', () => {
  const pt = (x: number, y: number) => ({ x, y, kind: 'corner' as const });
  const open = (...xs: [number, number][]) => ({ closed: false, anchors: xs.map(([x, y]) => pt(x, y)) });
  const twoLines = (): PathSpec => ({ ...square(), subpaths: [open([0, 0], [50, 0]), open([60, 10], [100, 10])] });

  test('anchorsInRect: the anchors in the box, whichever corners are given', () => {
    expect(anchorsInRect(square(), { x: 120, y: -10 }, { x: 50, y: 110 })).toEqual([{ subIdx: 0, anchorIdx: 1 }, { subIdx: 0, anchorIdx: 2 }]);
  });
  test('nextAnchorSelection: replace, or Shift-toggle', () => {
    const a = { subIdx: 0, anchorIdx: 0 };
    const b = { subIdx: 0, anchorIdx: 1 };
    expect(nextAnchorSelection([a], [b], false)).toEqual([b]);
    expect(nextAnchorSelection([a], [b], true)).toEqual([a, b]);
    expect(nextAnchorSelection([a, b], [a], true)).toEqual([b]);
  });
  test('moveAnchors moves only the picked ones, handles with them', () => {
    const base = square();
    const m = moveAnchors(base, [{ subIdx: 0, anchorIdx: 1 }, { subIdx: 0, anchorIdx: 2 }], 5, -5);
    expect(m.subpaths[0].anchors.map((a) => [a.x, a.y])).toEqual([[0, 0], [105, -5], [105, 95], [0, 100]]);
    expect(m.subpaths[0].anchors[1].outX).toBe(20);
    expect(base.subpaths[0].anchors[1].x).toBe(100);
  });
  test('deleteAnchors keeps the outline going; drops a subpath under two points; null when all gone', () => {
    const d = deleteAnchors(square(), [{ subIdx: 0, anchorIdx: 1 }])!;
    expect(d.subpaths[0].anchors.map((a) => [a.x, a.y])).toEqual([[0, 0], [100, 100], [0, 100]]);
    const t = deleteAnchors(twoLines(), [{ subIdx: 1, anchorIdx: 0 }])!;
    expect(t.subpaths).toHaveLength(1);
    expect(deleteAnchors(twoLines(), [0, 1].flatMap((s) => [0, 1].map((a) => ({ subIdx: s, anchorIdx: a }))))).toBeNull();
  });
  test('averageAnchors: horizontal lines up y, vertical x, both stacks', () => {
    const refs = [{ subIdx: 0, anchorIdx: 0 }, { subIdx: 0, anchorIdx: 2 }];
    const at = (s: PathSpec) => [0, 2].map((i) => [s.subpaths[0].anchors[i].x, s.subpaths[0].anchors[i].y]);
    expect(at(averageAnchors(square(), refs, 'horizontal'))).toEqual([[0, 50], [100, 50]]);
    expect(at(averageAnchors(square(), refs, 'vertical'))).toEqual([[50, 0], [50, 100]]);
    expect(at(averageAnchors(square(), refs, 'both'))).toEqual([[50, 50], [50, 50]]);
    expect(averageAnchors(square(), refs.slice(0, 1), 'both')).toEqual(square());
  });
  test('joinAnchors: two subpaths end to end, reversing as needed', () => {
    // b's end (100,10) to a's start (0,0): a reversed, b reversed → one path.
    const r = joinAnchors(twoLines(), { subIdx: 1, anchorIdx: 0 }, { subIdx: 0, anchorIdx: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.subpaths).toHaveLength(1);
    expect(r.spec.subpaths[0].anchors.map((a) => [a.x, a.y])).toEqual([[100, 10], [60, 10], [50, 0], [0, 0]]);
  });
  test('joinAnchors: touching ends merge; both ends of one path close it', () => {
    const touching: PathSpec = { ...square(), subpaths: [open([0, 0], [50, 0]), open([50.2, 0], [100, 30])] };
    const r = joinAnchors(touching, { subIdx: 0, anchorIdx: 1 }, { subIdx: 1, anchorIdx: 0 });
    expect(r.ok && r.spec.subpaths[0].anchors.length).toBe(3);
    const c = joinAnchors({ ...square(), subpaths: [open([0, 0], [50, 0], [50, 50])] }, { subIdx: 0, anchorIdx: 0 }, { subIdx: 0, anchorIdx: 2 });
    expect(c.ok && c.spec.subpaths[0].closed).toBe(true);
  });
  test('joinAnchors refuses a middle point or a closed path', () => {
    expect(joinAnchors(square(), { subIdx: 0, anchorIdx: 0 }, { subIdx: 0, anchorIdx: 1 }).ok).toBe(false);
    const three: PathSpec = { ...square(), subpaths: [open([0, 0], [50, 0], [80, 0]), open([0, 9], [9, 9])] };
    expect(joinAnchors(three, { subIdx: 0, anchorIdx: 1 }, { subIdx: 1, anchorIdx: 0 }).ok).toBe(false);
  });
});

describe('insertNode on a straight segment (v0.243.0)', () => {
  test('the point lands where the click is', () => {
    const sq = square();
    // The bottom edge (100,100) → (0,100) is straight; click a third along.
    const out = insertNode(sq, { x: 70, y: 100.5 }, 4)!;
    const added = out.subpaths[0].anchors.find((a) => a.y === 100 && a.x > 1 && a.x < 99)!;
    expect(added.x).toBeCloseTo(70, 3);
  });
});
