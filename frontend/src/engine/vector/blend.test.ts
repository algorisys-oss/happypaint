import { describe, expect, test } from 'bun:test';
import type { PathSpec, Subpath } from '../stroke/bezier-path';
import { affinePathSpec } from '../stroke/bezier-path';
import { blendOf, blendSteps, expandBlend, lerpShape, matchSubpaths, releaseBlend, settleBlends, stepCount, DEFAULT_BLEND, type BlendOptions } from './blend';
import type { VectorNode } from './vector-tree';

const poly = (pts: [number, number][], closed = true): Subpath => ({ closed, anchors: pts.map(([x, y]) => ({ x, y, kind: 'corner' as const })) });
const square = (x: number, y: number, s: number, id?: string, color: [number, number, number] = [1, 0, 0]): PathSpec => ({
  ...(id ? { id } : {}),
  subpaths: [poly([[x, y], [x + s, y], [x + s, y + s], [x, y + s]])],
  fill: { color, opacity: 1 },
});
const tri = (x: number, y: number, s: number, id?: string): PathSpec => ({
  ...(id ? { id } : {}),
  subpaths: [poly([[x, y + s], [x + s / 2, y], [x + s, y + s]])],
  fill: { color: [0, 0, 1], opacity: 1 },
});
const centre = (s: PathSpec) => {
  const xs = s.subpaths.flatMap((p) => p.anchors.map((a) => a.x));
  const ys = s.subpaths.flatMap((p) => p.anchors.map((a) => a.y));
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};
const opts = (o: Partial<BlendOptions> = {}): BlendOptions => ({ ...DEFAULT_BLEND, ...o });
const blendTree = (ids: string[], o: Partial<BlendOptions> = {}): VectorNode[] => [
  { kind: 'group', group: { id: 'B', name: 'Blend', blend: opts(o) }, children: ids.map((id) => ({ kind: 'shape', id })) },
];

describe('blend (v0.262.0)', () => {
  test('options are cleaned: steps kept in range, a bad spacing is steps', () => {
    expect(blendOf({ id: 'g', name: 'g' })).toBeNull();
    const o = blendOf({ id: 'g', name: 'g', blend: { spacing: 'nope' as never, steps: 9999, distance: -3 } });
    expect(o).toEqual({ spacing: 'steps', steps: 256, distance: 0.5 });
  });

  test('a square and a triangle match: as many points, starts lined up', () => {
    const [a, b] = matchSubpaths(square(0, 0, 100).subpaths[0], tri(0, 0, 100).subpaths[0]);
    expect(a.anchors.length).toBe(b.anchors.length);
    expect(a.anchors.length).toBe(4);
    // Opposite windings are turned the same way: the triangle above is
    // clockwise on screen like the square, so no step crosses itself.
    const area = (s: Subpath) => s.anchors.reduce((acc, p, i) => { const q = s.anchors[(i + 1) % s.anchors.length]; return acc + p.x * q.y - q.x * p.y; }, 0);
    expect(Math.sign(area(a))).toBe(Math.sign(area(b)));
  });

  test('a reversed square is matched to the same winding', () => {
    const fwd = square(0, 0, 100).subpaths[0];
    const back: Subpath = { closed: true, anchors: [...fwd.anchors].reverse() };
    const [, b] = matchSubpaths(fwd, back);
    // After matching, each point of b sits on the same corner as a's.
    b.anchors.forEach((p, i) => {
      expect(p.x).toBeCloseTo(fwd.anchors[i].x);
      expect(p.y).toBeCloseTo(fwd.anchors[i].y);
    });
  });

  test('halfway: position, colour and stroke width are in between', () => {
    const A: PathSpec = { ...square(0, 0, 100), stroke: { kind: 'plain', brushId: 'x', size: 2, color: [0, 0, 0], opacity: 1 } };
    const B: PathSpec = { ...square(200, 0, 100, undefined, [0, 0, 1]), stroke: { kind: 'plain', brushId: 'x', size: 10, color: [1, 1, 1], opacity: 1 } };
    const m = lerpShape(A, B, 0.5);
    expect(centre(m).x).toBeCloseTo(150);
    expect(m.fill!.color).toEqual([0.5, 0, 0.5]);
    expect(m.stroke!.size).toBeCloseTo(6);
    expect(m.stroke!.color).toEqual([0.5, 0.5, 0.5]);
  });

  test('a shape with no fill blends as the other gone clear', () => {
    const A = square(0, 0, 100);
    const { fill: _f, ...B } = square(200, 0, 100);
    void _f;
    const m = lerpShape(A, B as PathSpec, 0.25);
    expect(m.fill!.opacity).toBeCloseTo(0.75);
  });

  test('steps: n shapes evenly between the ends', () => {
    const [steps] = blendSteps([square(0, 0, 100, 'a'), square(400, 0, 100, 'b')], opts({ steps: 3 }));
    expect(steps.map((s) => centre(s).x)).toEqual([150, 250, 350]);
  });

  test('distance and smooth colour work out their counts', () => {
    const A = square(0, 0, 10);
    const B = square(100, 0, 10, undefined, [0, 0, 1]);
    expect(stepCount(opts({ spacing: 'distance', distance: 20 }), A, B, 100)).toBe(4);
    // Red to blue: the largest channel change is 255 levels → ~128 steps,
    // but no more than one every 2 px of 100 px.
    expect(stepCount(opts({ spacing: 'smooth' }), A, B, 100)).toBe(50);
    expect(stepCount(opts({ spacing: 'smooth' }), A, B, 1000)).toBe(128);
  });

  test('a spine: steps follow it; ends off its ends bend it along', () => {
    const spine: PathSpec = { subpaths: [poly([[50, 50], [250, 250], [450, 50]], false)] };
    const [steps] = blendSteps([square(0, 0, 100, 'a'), square(400, 0, 100, 'b')], opts({ steps: 1 }), spine);
    // Halfway along the spine is its corner, (250, 250).
    expect(centre(steps[0]).x).toBeCloseTo(250, 0);
    expect(centre(steps[0]).y).toBeCloseTo(250, 0);
  });

  test('settle: steps go between the ends in the tree and the list', () => {
    const paths = [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')];
    const r = settleBlends(blendTree(['a', 'b'], { steps: 2 }), paths);
    expect(r.paths.map((p) => p.id)).toEqual(['a', 'B~b0~0', 'B~b0~1', 'b']);
    expect(r.paths[1].blendStep).toEqual({ blend: 'B' });
    const g = r.tree![0] as VectorNode & { kind: 'group' };
    expect(g.children.map((c) => (c.kind === 'shape' ? c.id : '?'))).toEqual(['a', 'B~b0~0', 'B~b0~1', 'b']);
  });

  test('settle again with nothing changed returns the same objects', () => {
    const r = settleBlends(blendTree(['a', 'b'], { steps: 2 }), [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')]);
    const r2 = settleBlends(r.tree, r.paths);
    expect(r2.paths).toBe(r.paths);
    expect(r2.tree).toBe(r.tree);
  });

  test('moving an end moves its steps', () => {
    const r = settleBlends(blendTree(['a', 'b'], { steps: 1 }), [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')]);
    const moved = r.paths.map((p) => (p.id === 'b' ? square(400, 200, 100, 'b') : p));
    const r2 = settleBlends(r.tree, moved);
    const step = r2.paths.find((p) => p.blendStep)!;
    expect(centre(step)).toEqual({ x: 250, y: 150 });
  });

  test('more steps, then fewer: the old ones go', () => {
    const r = settleBlends(blendTree(['a', 'b'], { steps: 4 }), [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')]);
    const fewer = (r.tree![0] as VectorNode & { kind: 'group' });
    const t2: VectorNode[] = [{ ...fewer, group: { ...fewer.group, blend: opts({ steps: 1 }) } }];
    const r2 = settleBlends(t2, r.paths);
    expect(r2.paths.filter((p) => p.blendStep).length).toBe(1);
    expect(r2.paths.length).toBe(3);
  });

  test('three ends: a chain, steps in each gap', () => {
    const r = settleBlends(blendTree(['a', 'b', 'c'], { steps: 1 }), [square(0, 0, 100, 'a'), square(200, 0, 100, 'b'), square(400, 0, 100, 'c')]);
    expect(r.paths.map((p) => p.id)).toEqual(['a', 'B~b0~0', 'b', 'B~b1~0', 'c']);
  });

  test('an end deleted: the blend stops being one, its steps go', () => {
    const r = settleBlends(blendTree(['a', 'b'], { steps: 2 }), [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')]);
    const r2 = settleBlends(r.tree, r.paths.filter((p) => p.id !== 'b'));
    expect(r2.paths.map((p) => p.id)).toEqual(['a']);
    expect((r2.tree![0] as VectorNode & { kind: 'group' }).group.blend).toBeUndefined();
  });

  test('expand keeps the steps as plain shapes; release removes them', () => {
    const r = settleBlends(blendTree(['a', 'b'], { steps: 2 }), [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')]);
    const e = expandBlend(r.tree!, r.paths, 'B');
    expect(e.paths.length).toBe(4);
    expect(e.paths.some((p) => p.blendStep)).toBe(false);
    expect(settleBlends(e.tree, e.paths).paths.length).toBe(4); // no longer a blend
    const rel = releaseBlend(r.tree!, r.paths, 'B');
    expect(rel.paths.map((p) => p.id)).toEqual(['a', 'b']);
  });

  test('steps carry no links or ids of the ends', () => {
    const A: PathSpec = { ...square(0, 0, 100, 'a'), locked: true, labelFor: 'x' };
    const m = lerpShape(A, square(400, 0, 100, 'b'), 0.2);
    expect(m.id).toBeUndefined();
    expect(m.locked).toBeUndefined();
    expect(m.labelFor).toBeUndefined();
  });
});

describe('blend preview (v0.262.0)', () => {
  test('keepCounts: a drag keeps the number of steps; the commit changes it', () => {
    const r = settleBlends(blendTree(['a', 'b'], { spacing: 'distance', distance: 100 }), [square(0, 0, 100, 'a'), square(400, 0, 100, 'b')]);
    const n0 = r.paths.filter((p) => p.blendStep).length;
    expect(n0).toBe(3);
    const far = r.paths.map((p) => (p.id === 'b' ? square(800, 0, 100, 'b') : p));
    expect(settleBlends(r.tree, far, { keepCounts: true }).paths.filter((p) => p.blendStep).length).toBe(3);
    expect(settleBlends(r.tree, far).paths.filter((p) => p.blendStep).length).toBe(7);
  });
});

describe('blend spine (v0.262.0)', () => {
  test('a shape named as the spine is no end; once not, it is one', () => {
    const spine: PathSpec = { id: 's', subpaths: [poly([[50, 50], [250, 250], [450, 50]], false)] };
    const paths = [square(0, 0, 100, 'a'), square(400, 0, 100, 'b'), spine];
    const withSpine = settleBlends(blendTree(['a', 'b', 's'], { steps: 1, spine: 's' }), paths);
    expect(withSpine.paths.filter((p) => p.blendStep).length).toBe(1);
    expect(withSpine.paths.map((p) => p.id)).toEqual(['a', 'B~b0~0', 'b', 's']);
    // Without the spine option the path counts as a third end — why
    // Straight removes it.
    const plain = settleBlends(blendTree(['a', 'b', 's'], { steps: 1 }), paths);
    expect(plain.paths.filter((p) => p.blendStep).length).toBe(2);
  });
});

describe('moving a whole blend (v0.263.1)', () => {
  test('its steps stay steps: no new ends, the same count', () => {
    const sq = (id: string, x: number): PathSpec => ({ id, subpaths: [{ closed: true, anchors: [[0, 0], [10, 0], [10, 10], [0, 10]].map(([a, b]) => ({ x: a + x, y: b, kind: 'corner' as const })) }], fill: { color: [1, 0, 0], opacity: 1 } });
    const tree: VectorNode[] = [{ kind: 'group', group: { id: 'g', name: 'B', blend: { ...DEFAULT_BLEND, steps: 3 } }, children: [{ kind: 'shape', id: 'a' }, { kind: 'shape', id: 'b' }] }];
    const s = settleBlends(tree, [sq('a', 0), sq('b', 100)]);
    expect(s.paths.length).toBe(5);
    const moved = s.paths.map((p) => affinePathSpec(p, { a: 1, b: 0, c: 0, d: 1, e: 5, f: 7 }));
    expect(moved.filter((p) => p.blendStep).length).toBe(3);
    const t = settleBlends(s.tree, moved);
    expect(t.paths.length).toBe(5);
    expect(t.paths[2].subpaths[0].anchors[0]).toEqual({ x: 55, y: 7, kind: 'corner' });
  });
});
