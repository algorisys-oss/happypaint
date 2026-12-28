import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type Affine, type PathSpec } from '../stroke/bezier-path';
import { DEFAULT_REPEAT, expandRepeat, releaseRepeat, repeatCopies, repeatOf, settleRepeats, withRepeatFrame, type RepeatOptions } from './repeat';
import type { VectorNode } from './vector-tree';

const sq = (id: string, x: number, y: number, s = 10, rgb: [number, number, number] = [1, 0, 0]): PathSpec =>
  withRepeatFrame({
    id,
    subpaths: [{ closed: true, anchors: [[0, 0], [s, 0], [s, s], [0, s]].map(([a, b]) => ({ x: a + x, y: b + y, kind: 'corner' as const })) }],
    fill: { color: rgb, opacity: 1 },
  });
const centre = (p: PathSpec) => {
  const xs = p.subpaths.flatMap((s) => s.anchors.map((a) => a.x));
  const ys = p.subpaths.flatMap((s) => s.anchors.map((a) => a.y));
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2].map((v) => Math.round(v * 1000) / 1000);
};
const opts = (o: Partial<RepeatOptions>): RepeatOptions => ({ ...DEFAULT_REPEAT, ...o });
const group = (o: Partial<RepeatOptions>, ids: string[], gid = 'g'): VectorNode[] => [
  { kind: 'group', group: { id: gid, name: 'Repeat 1', repeat: opts(o) }, children: ids.map((id) => ({ kind: 'shape' as const, id })) },
];

describe('repeatOf', () => {
  test('cleans what a file holds', () => {
    expect(repeatOf(undefined)).toBeNull();
    expect(repeatOf({ id: 'g', name: 'G' })).toBeNull();
    const r = repeatOf({ id: 'g', name: 'G', repeat: { kind: 'weird', count: 900, cols: 40, rows: 40, radius: Number.NaN } as unknown as RepeatOptions })!;
    expect(r.kind).toBe('radial');
    expect(r.count).toBe(64);
    expect(r.cols).toBe(32);
    expect(r.cols * r.rows).toBeLessThanOrEqual(256);
    expect(r.radius).toBe(DEFAULT_REPEAT.radius);
  });
  test('a 1×1 grid is at least two instances', () => {
    const r = repeatOf({ id: 'g', name: 'G', repeat: opts({ kind: 'grid', cols: 1, rows: 1 }) })!;
    expect(r.cols * r.rows).toBe(2);
  });
});

describe('layouts', () => {
  test('radial: copies turn round a centre below the shape, the original on top', () => {
    const c = repeatCopies([sq('a', 0, 0)], opts({ kind: 'radial', count: 4, radius: 50 }));
    expect(c.length).toBe(3);
    // Centre (5, 55): a quarter turn puts the square's centre at (55, 55),
    // half at (5, 105), three quarters at (-45, 55).
    expect(c.map((i) => centre(i[0]))).toEqual([[55, 55], [5, 105], [-45, 55]]);
  });
  test('grid: rows of copies a box and a gap apart', () => {
    const c = repeatCopies([sq('a', 0, 0)], opts({ kind: 'grid', cols: 2, rows: 2, gapX: 5, gapY: 8 }));
    expect(c.map((i) => centre(i[0]))).toEqual([[20, 5], [5, 23], [20, 23]]);
  });
  test('mirror: one reflected copy, the axis past the right edge', () => {
    const c = repeatCopies([sq('a', 0, 0)], opts({ kind: 'mirror', offset: 10 }));
    expect(c.length).toBe(1);
    // Axis x = 20: the box 0..10 lands at 30..40.
    expect(centre(c[0][0])).toEqual([35, 5]);
  });
  test('mirror tilted 90°: the axis lies flat through the middle', () => {
    const c = repeatCopies([sq('a', 0, 0, 10)], opts({ kind: 'mirror', offset: 0, angle: 90 }));
    // A horizontal axis through y = 5 maps the square onto itself.
    expect(centre(c[0][0])).toEqual([5, 5]);
  });
  test('several sources: one box for all, each copy keeps its own paint', () => {
    const c = repeatCopies([sq('a', 0, 0, 10, [1, 0, 0]), sq('b', 20, 0, 10, [0, 0, 1])], opts({ kind: 'grid', cols: 2, rows: 1, gapX: 10 }));
    // The box is 0..30 wide: one step is 40.
    expect(c[0].map(centre)).toEqual([[45, 5], [65, 5]]);
    expect(c[0].map((p) => p.fill?.color)).toEqual([[1, 0, 0], [0, 0, 1]]);
  });
  test('a copy has no id, no repeat frame, no blend step and no connector', () => {
    const src = { ...sq('a', 0, 0), blendStep: { blend: 'x' }, labelFor: 'q' } as PathSpec;
    const c = repeatCopies([src], opts({ kind: 'mirror' }))[0][0];
    expect(c.id).toBeUndefined();
    expect(c.blendStep).toBeUndefined();
    expect(c.labelFor).toBeUndefined();
    expect(c.effects?.some((e) => e.kind === 'repeat')).toBeFalsy();
  });
});

describe('settleRepeats', () => {
  const made = () => settleRepeats(group({ kind: 'radial', count: 4, radius: 50 }, ['a']), [sq('a', 0, 0)]);

  test('makes the copies after the sources, marked', () => {
    const r = made();
    expect(r.paths.length).toBe(4);
    expect(r.paths[0].id).toBe('a');
    expect(r.paths.slice(1).every((p) => p.repeatCopy?.repeat === 'g')).toBe(true);
    const g = r.tree![0];
    expect(g.kind === 'group' && g.children.length).toBe(4);
  });
  test('settling again changes nothing (the same objects)', () => {
    const r = made();
    const again = settleRepeats(r.tree, r.paths);
    expect(again.paths).toBe(r.paths);
    expect(again.tree).toBe(r.tree);
  });
  test('moving the whole repeat moves it as one, the copies where they were moved to', () => {
    const r = made();
    const m: Affine = { a: 1, b: 0, c: 0, d: 1, e: 30, f: -12 };
    const moved = r.paths.map((p) => affinePathSpec(p, m));
    const s = settleRepeats(r.tree, moved);
    expect(s.paths.length).toBe(4);
    expect(s.paths.map(centre)).toEqual(moved.map(centre));
  });
  test('turning and stretching the whole repeat: still exact', () => {
    const r = made();
    const t = 0.7;
    const m: Affine = { a: 2 * Math.cos(t), b: 2 * Math.sin(t), c: -Math.sin(t), d: Math.cos(t), e: 13, f: 4 };
    const moved = r.paths.map((p) => affinePathSpec(p, m));
    const s = settleRepeats(r.tree, moved);
    s.paths.forEach((p, i) => p.subpaths[0].anchors.forEach((a, k) => {
      expect(a.x).toBeCloseTo(moved[i].subpaths[0].anchors[k].x, 6);
      expect(a.y).toBeCloseTo(moved[i].subpaths[0].anchors[k].y, 6);
    }));
  });
  test('editing a source: its copies follow', () => {
    const r = made();
    const edited = r.paths.map((p, i) => (i === 0 ? { ...p, fill: { color: [0, 1, 0] as [number, number, number], opacity: 1 } } : p));
    const s = settleRepeats(r.tree, edited);
    expect(s.paths.slice(1).every((p) => p.fill?.color[1] === 1)).toBe(true);
  });
  test('new options: a new number of copies', () => {
    const r = made();
    const tree = group({ kind: 'radial', count: 6, radius: 50 }, ['a']);
    const s = settleRepeats([{ ...tree[0], children: (r.tree![0] as { children: VectorNode[] }).children } as VectorNode], r.paths);
    expect(s.paths.length).toBe(6);
  });
  test('ungrouped elsewhere: the copies stay as plain shapes', () => {
    const r = made();
    const flat: VectorNode[] = r.paths.map((p) => ({ kind: 'shape', id: p.id! }));
    const s = settleRepeats(flat, r.paths);
    expect(s.paths.length).toBe(4);
    expect(s.paths.some((p) => p.repeatCopy)).toBe(false);
  });
  test('a repeat inside a repeat: the outer one copies the inner copies too', () => {
    const inner: VectorNode = { kind: 'group', group: { id: 'in', name: 'In', repeat: opts({ kind: 'grid', cols: 2, rows: 1, gapX: 0 }) }, children: [{ kind: 'shape', id: 'a' }] };
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'out', name: 'Out', repeat: opts({ kind: 'mirror', offset: 0 }) }, children: [inner] }];
    const s = settleRepeats(tree, [sq('a', 0, 0)]);
    // The inner grid: a and its copy (0..20); the mirror at x = 20 copies both.
    expect(s.paths.length).toBe(4);
    expect(s.paths.map(centre)).toEqual([[5, 5], [15, 5], [35, 5], [25, 5]]);
    const again = settleRepeats(s.tree, s.paths);
    expect(again.paths).toBe(s.paths);
  });
});

describe('release and expand', () => {
  const r = settleRepeats(group({ kind: 'grid', cols: 3, rows: 1 }, ['a']), [sq('a', 0, 0)]);
  test('release: the copies go, the source stays grouped, plain', () => {
    const x = releaseRepeat(r.tree!, r.paths, 'g');
    expect(x.paths.length).toBe(1);
    expect(x.paths[0].effects?.some((e) => e.kind === 'repeat')).toBeFalsy();
    const g = x.tree[0];
    expect(g.kind === 'group' && !g.group.repeat).toBe(true);
    expect(settleRepeats(x.tree, x.paths).paths.length).toBe(1);
  });
  test('expand: the copies are plain shapes', () => {
    const x = expandRepeat(r.tree!, r.paths, 'g');
    expect(x.paths.length).toBe(3);
    expect(x.paths.some((p) => p.repeatCopy || p.effects?.some((e) => e.kind === 'repeat'))).toBe(false);
    expect(settleRepeats(x.tree, x.paths).paths.length).toBe(3);
  });
});
