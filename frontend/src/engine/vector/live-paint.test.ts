import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { pointInRegion, specArea } from './pathfinder';
import { expandLivePaint, liveFaces, livePaintAt, makeLivePaint, paintLiveFace, releaseLivePaint, settleLivePaint } from './live-paint';
import type { VectorNode } from './vector-tree';

const line = (id: string, pts: [number, number][], closed = false): PathSpec => ({
  id,
  subpaths: [{ closed, anchors: pts.map(([x, y]) => ({ x, y, kind: 'corner' as const })) }],
  stroke: { kind: 'plain', size: 3, color: [0, 0, 0], opacity: 1 },
});
const box = (id: string, x: number, y: number, w: number, h: number) => line(id, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
const RED = { color: [1, 0, 0] as [number, number, number], opacity: 1 };
const BLUE = { color: [0, 0, 1] as [number, number, number], opacity: 1 };

/** A square 0..100 split by a line at x = mid, as a Live Paint group. */
function setup(mid = 50) {
  const paths = [box('sq', 0, 0, 100, 100), line('mid', [[mid, -10], [mid, 110]])];
  const tree0: VectorNode[] = paths.map((p) => ({ kind: 'shape', id: p.id! }));
  const m = makeLivePaint(tree0, new Set(['sq', 'mid']), 'Live Paint 1', { gap: 2 })!;
  return { tree: m.tree, paths, group: m.groupId };
}
const fillAt = (paths: readonly PathSpec[], x: number, y: number) =>
  paths.find((p) => p.livePaintFace && pointInRegion(specArea(p), x, y))?.fill?.color ?? null;

describe('live paint areas', () => {
  test('a closed outline is one area; a line across makes two; the outside is none', () => {
    expect(liveFaces([box('a', 0, 0, 100, 100)], 0)!.length).toBe(1);
    const two = liveFaces([box('a', 0, 0, 100, 100), line('m', [[50, -10], [50, 110]])], 0)!;
    expect(two.length).toBe(2);
    expect(two.every((f) => f.inner.x > 0 && f.inner.x < 100 && Math.abs(f.inner.x - 50) > 10)).toBe(true);
  });

  test('open lines that cross enclose an area (a triangle of three lines)', () => {
    const t = [line('a', [[-10, 0], [110, 0]]), line('b', [[-5, -10], [55, 100]]), line('c', [[105, -10], [45, 100]])];
    const f = liveFaces(t, 0)!;
    expect(f.length).toBe(1);
    expect(pointInRegion(f[0].region, 50, 30)).toBe(true);
  });

  test('a gap smaller than Gap closes the area; a bigger one does not', () => {
    // A square outline left open by 3 px at one corner.
    const open = line('o', [[3, 0], [100, 0], [100, 100], [0, 100], [0, 3]]);
    expect(liveFaces([open], 0)!.length).toBe(0);
    expect(liveFaces([open], 6)!.length).toBe(1);
  });
});

describe('live paint colour', () => {
  test('the bucket colours the area under it, behind the lines, and a second tap recolours it', () => {
    const s = setup();
    const r = paintLiveFace(s.tree, s.paths, s.group, 25, 50, { fill: RED }, () => 'f1')!;
    expect(r.paths.length).toBe(3);
    expect(r.paths[0].livePaintFace?.group).toBe(s.group); // behind the lines
    expect(fillAt(r.paths, 25, 50)).toEqual([1, 0, 0]);
    expect(fillAt(r.paths, 75, 50)).toBeNull();
    // The area reaches under the lines round it, not past them.
    expect(pointInRegion(specArea(r.paths[0]), 50.3, 50)).toBe(true);
    expect(pointInRegion(specArea(r.paths[0]), 53, 50)).toBe(false);
    const g = r.tree[0] as Extract<VectorNode, { kind: 'group' }>;
    expect(g.children[0]).toEqual({ kind: 'shape', id: 'f1' });
    const again = paintLiveFace(r.tree, r.paths, s.group, 25, 50, { fill: BLUE })!;
    expect(again.paths.length).toBe(3);
    expect(fillAt(again.paths, 25, 50)).toEqual([0, 0, 1]);
    expect(paintLiveFace(again.tree, again.paths, s.group, 25, 50, { fill: BLUE })).toBeNull();
    const cleared = paintLiveFace(again.tree, again.paths, s.group, 25, 50, null)!;
    expect(cleared.paths.length).toBe(2);
    expect(paintLiveFace(s.tree, s.paths, s.group, 200, 50, { fill: RED })).toBeNull(); // outside
  });

  test('moving a line moves the colour with it', () => {
    const s = setup();
    const r = paintLiveFace(s.tree, s.paths, s.group, 25, 50, { fill: RED })!;
    const moved = r.paths.map((p) => (p.id === 'mid' ? affinePathSpec(p, { a: 1, b: 0, c: 0, d: 1, e: 20, f: 0 }) : p));
    const st = settleLivePaint(r.tree, moved);
    expect(fillAt(st.paths, 65, 50)).toEqual([1, 0, 0]);
    expect(fillAt(st.paths, 85, 50)).toBeNull();
    expect(settleLivePaint(st.tree, st.paths).paths).toBe(st.paths); // settled: no change
  });

  test('a new line splitting a coloured area keeps the colour on both sides', () => {
    const s = setup();
    const r = paintLiveFace(s.tree, s.paths, s.group, 25, 50, { fill: RED })!;
    const cut = line('cut', [[-10, 50], [60, 50]]);
    const g = r.tree[0] as Extract<VectorNode, { kind: 'group' }>;
    const tree: VectorNode[] = [{ kind: 'group', group: g.group, children: [...g.children, { kind: 'shape', id: 'cut' }] }];
    const st = settleLivePaint(tree, [...r.paths, cut]);
    expect(fillAt(st.paths, 25, 25)).toEqual([1, 0, 0]);
    expect(fillAt(st.paths, 25, 75)).toEqual([1, 0, 0]);
    expect(st.paths.filter((p) => p.livePaintFace).length).toBe(2);
    expect(new Set(st.paths.map((p) => p.id)).size).toBe(st.paths.length);
  });

  test('deleting the line between two areas joins them in one colour', () => {
    const s = setup();
    let r = paintLiveFace(s.tree, s.paths, s.group, 25, 50, { fill: RED })!;
    r = paintLiveFace(r.tree, r.paths, s.group, 75, 50, { fill: BLUE })!;
    const g = r.tree[0] as Extract<VectorNode, { kind: 'group' }>;
    const tree: VectorNode[] = [{ kind: 'group', group: g.group, children: g.children.filter((c) => c.kind !== 'shape' || c.id !== 'mid') }];
    const st = settleLivePaint(tree, r.paths.filter((p) => p.id !== 'mid'));
    const faces = st.paths.filter((p) => p.livePaintFace);
    expect(faces.length).toBe(1);
    expect(pointInRegion(specArea(faces[0]), 25, 50) && pointInRegion(specArea(faces[0]), 75, 50)).toBe(true);
  });

  test('moving the whole group keeps every colour', () => {
    const s = setup();
    const r = paintLiveFace(s.tree, s.paths, s.group, 25, 50, { fill: RED })!;
    const moved = r.paths.map((p) => affinePathSpec(p, { a: 1, b: 0, c: 0, d: 1, e: 300, f: 40 }));
    const st = settleLivePaint(r.tree, moved);
    expect(fillAt(st.paths, 325, 90)).toEqual([1, 0, 0]);
    expect(st.paths.find((p) => p.livePaintFace)?.livePaintFace?.group).toBe(s.group);
  });

  test('livePaintAt finds the group and area under a point', () => {
    const s = setup();
    expect(livePaintAt(s.tree, s.paths, 75, 50)?.group).toBe(s.group);
    expect(livePaintAt(s.tree, s.paths, 150, 50)).toBeNull();
  });

  test('Expand makes the areas plain shapes; Release takes them out; a stray area turns plain', () => {
    const s = setup();
    const r = paintLiveFace(s.tree, s.paths, s.group, 25, 50, { fill: RED })!;
    const ex = expandLivePaint(r.tree, r.paths, s.group);
    expect(ex.paths.length).toBe(3);
    expect(ex.paths.some((p) => p.livePaintFace)).toBe(false);
    expect((ex.tree[0] as Extract<VectorNode, { kind: 'group' }>).group.livePaint).toBeUndefined();
    const rel = releaseLivePaint(r.tree, r.paths, s.group);
    expect(rel.paths.length).toBe(2);
    expect((rel.tree[0] as Extract<VectorNode, { kind: 'group' }>).children.length).toBe(2);
    // The group's Live Paint gone some other way (ungrouped): the area stays as a plain shape.
    const flat: VectorNode[] = r.paths.map((p) => ({ kind: 'shape', id: p.id! }));
    const st = settleLivePaint(flat, r.paths);
    expect(st.paths.length).toBe(3);
    expect(st.paths.some((p) => p.livePaintFace)).toBe(false);
  });
});
