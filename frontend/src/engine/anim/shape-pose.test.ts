import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { geometryBox } from '../vector/selection-transform';
import { fadeRuns } from '../vector/vector-paths';
import type { VectorNode } from '../vector/vector-tree';
import { motionAt, type AnimMotion, type MotionAt } from './motion';
import { throughMotion } from './motion-tree';
import { carryGroupPivots, motionMap, poseShapes, sanitizeShapeMotions, shapeMotionId, shapeMotionOf, splitShapeId, withShapeMotion, type PoseCache } from './shape-pose';

const rect = (id: string, x: number, y: number, w = 10, h = 10, extra: Partial<PathSpec> = {}): PathSpec => ({
  id,
  subpaths: [{ closed: true, anchors: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([ax, ay]) => ({ x: ax, y: ay, kind: 'corner' as const })) }],
  fill: { color: [1, 0, 0], opacity: 1 },
  ...extra,
});
const mv = (p: Partial<MotionAt>): MotionAt => ({ dx: 0, dy: 0, rot: 0, scale: 1, opacity: 1, px: 0, py: 0, ...p });
const shape = (id: string): VectorNode => ({ kind: 'shape', id });
const box = (p: PathSpec) => { const b = geometryBox([p])!; return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 1000) / 1000); };
const at = (o: Record<string, MotionAt>) => (id: string) => o[id];

describe('posing shapes', () => {
  test('the map puts a point where the motion does', () => {
    const m = mv({ dx: 7, dy: -3, rot: 0.8, scale: 1.7, px: 40, py: 12 });
    const a = motionMap(m);
    const p = throughMotion([m], { x: 13, y: 99 });
    expect(a.a * 13 + a.c * 99 + a.e).toBeCloseTo(p.x, 9);
    expect(a.b * 13 + a.d * 99 + a.f).toBeCloseTo(p.y, 9);
  });

  test('only what moves is a new object, and the saved shapes are not touched', () => {
    const paths = [rect('a', 0, 0), rect('b', 50, 0)];
    const kept = JSON.stringify(paths);
    const out = poseShapes(paths, undefined, at({ b: mv({ dx: 5 }) }));
    expect(out.paths[0]).toBe(paths[0]);
    expect(box(out.paths[1])).toEqual([55, 0, 10, 10]);
    expect(JSON.stringify(paths)).toBe(kept);
    expect(poseShapes(paths, undefined, at({})).paths).toBe(paths);
  });

  test('a shape moves inside its group, and the group carries it', () => {
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'g', name: 'Arm' }, children: [shape('a'), shape('b')] }];
    // b slides 10 right in the group, which turns a quarter about the origin.
    const out = poseShapes([rect('a', 10, 0), rect('b', 10, 0)], tree, at({ g: mv({ rot: Math.PI / 2 }), b: mv({ dx: 10 }) }));
    expect(box(out.paths[0])).toEqual([-10, 10, 10, 10]);
    expect(box(out.paths[1])).toEqual([-10, 20, 10, 10]);
  });

  test('a shape fades by itself; a brush stroke takes it on the stroke', () => {
    const brush = { color: [0, 0, 0], opacity: 0.8, size: 4 } as unknown as PathSpec['stroke'];
    const half = mv({ opacity: 0.5 });
    const out = poseShapes([rect('a', 0, 0, 10, 10, { opacity: 0.5 }), rect('b', 0, 0, 10, 10, { stroke: brush })], undefined, at({ a: half, b: half }));
    expect(out.paths[0].opacity).toBeCloseTo(0.25);
    expect(out.paths[1].stroke!.opacity).toBeCloseTo(0.4);
    expect(out.paths[1].fill!.opacity).toBeCloseTo(0.5);
    expect(out.fades).toBeUndefined();
  });

  test('a group fades as one: its shapes keep their opacity, and the fades nest', () => {
    const tree: VectorNode[] = [
      { kind: 'group', group: { id: 'g', name: '' }, children: [shape('a'), { kind: 'group', group: { id: 'h', name: '' }, children: [shape('b')] }] },
      shape('c'),
    ];
    const paths = [rect('a', 0, 0), rect('b', 5, 0), rect('c', 9, 0)];
    const out = poseShapes(paths, tree, at({ g: mv({ opacity: 0.5, dx: 3 }), h: mv({ opacity: 0.2 }) }));
    expect(out.paths.map((p) => p.opacity)).toEqual([undefined, undefined, undefined]);
    expect(box(out.paths[0])).toEqual([3, 0, 10, 10]);
    expect([...out.fades!]).toEqual([['a', [{ id: 'g', opacity: 0.5 }]], ['b', [{ id: 'g', opacity: 0.5 }, { id: 'h', opacity: 0.2 }]]]);
    expect(fadeRuns(out.paths, out.fades!, 0).map((r) => [r.fade?.id, r.specs.length])).toEqual([['g', 2], [undefined, 1]]);
    expect(fadeRuns(out.paths.slice(0, 2), out.fades!, 1).map((r) => r.fade?.id)).toEqual([undefined, 'h']);
  });

  test('an unchanged pose keeps its object, so nothing is redrawn for it', () => {
    const paths = [rect('a', 0, 0), rect('b', 50, 0)];
    const cache: PoseCache = new Map();
    const one = poseShapes(paths, undefined, at({ a: mv({ dx: 5 }), b: mv({ dx: 1 }) }), cache).paths;
    const two = poseShapes(paths, undefined, at({ a: mv({ dx: 5 }), b: mv({ dx: 2 }) }), cache).paths;
    expect(two[0]).toBe(one[0]);
    expect(two[1]).not.toBe(one[1]);
  });

  test('a repeat is made again from a source that moves, and moves as one', () => {
    const repeat = { kind: 'grid', cols: 2, rows: 1, gapX: 20, gapY: 0 } as unknown as NonNullable<Extract<VectorNode, { kind: 'group' }>['group']['repeat']>;
    const src = rect('a', 0, 0);
    const copy = rect('c', 100, 0, 10, 10, { repeatCopy: { src: 'a', i: 1 } as unknown as PathSpec['repeatCopy'] });
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'g', name: '', repeat }, children: [shape('a'), shape('c')] }];
    // The whole group moved: the copy goes exactly as far, without a remake.
    const whole = poseShapes([src, copy], tree, at({ g: mv({ dx: 7 }) })).paths;
    expect(whole.map(box)).toEqual([[7, 0, 10, 10], [107, 0, 10, 10]]);
  });
});

describe('motion kept on shapes', () => {
  const motion: AnimMotion = { x: [{ t: 0, v: 0 }, { t: 5, v: 50 }], pivot: [5, 5] };
  const tree: VectorNode[] = [{ kind: 'group', group: { id: 'g', name: 'Arm' }, children: [shape('a')] }];

  test('ids name a layer and a shape in it', () => {
    expect(splitShapeId(shapeMotionId('L1', 's9'))).toEqual({ layerId: 'L1', id: 's9' });
    expect(splitShapeId('L1')).toBeNull();
  });

  test('set, read and clear it on a shape and on a group', () => {
    const from = { paths: [rect('a', 0, 0), rect('b', 0, 0)], tree };
    const s = withShapeMotion(from, 'a', motion);
    expect(shapeMotionOf(s.paths, s.tree, 'a')).toEqual({ motion });
    expect(s.paths[1]).toBe(from.paths[1]);
    expect('motion' in withShapeMotion(s, 'a', undefined).paths[0]).toBe(false);
    const g = withShapeMotion(from, 'g', motion);
    expect(shapeMotionOf(g.paths, g.tree, 'g')).toEqual({ motion });
    expect(shapeMotionOf(from.paths, from.tree, 'g')).toEqual({ motion: undefined });
    expect(shapeMotionOf(from.paths, from.tree, 'nope')).toBeNull();
  });

  test('a moved shape takes its pivot along, and keeps its keys', () => {
    const p = affinePathSpec(rect('a', 0, 0, 10, 10, { motion }), { a: 2, b: 0, c: 0, d: 2, e: 100, f: 0 });
    expect(p.motion).toEqual({ ...motion, pivot: [110, 10] });
  });

  test('so does a group whose shapes all move; not when one of them does', () => {
    const t2: VectorNode[] = [{ kind: 'group', group: { id: 'g', name: '', motion }, children: [shape('a'), shape('b')] }];
    const was = [rect('a', 0, 0), rect('b', 20, 0)];
    const all = carryGroupPivots(t2, was, [rect('a', 100, 0), rect('b', 120, 0)])!;
    expect(shapeMotionOf([], all, 'g')!.motion!.pivot).toEqual([105, 5]);
    expect(carryGroupPivots(t2, was, [rect('a', 100, 0), was[1]])).toBe(t2);
  });

  test('a bad stored motion is dropped or cleaned, and unmoved shapes are left alone', () => {
    const ok = rect('b', 0, 0);
    const r = sanitizeShapeMotions({ paths: [rect('a', 0, 0, 1, 1, { motion: { x: [{ t: 'no', v: 1 }] } as never }), ok], tree });
    expect('motion' in r.paths[0]).toBe(false);
    expect(r.paths[1]).toBe(ok);
    expect(motionAt(r.paths[0].motion, 0, { width: 1, height: 1 })).toBeNull();
  });
});
