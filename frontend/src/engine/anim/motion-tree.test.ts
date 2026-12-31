import { describe, expect, it } from 'bun:test';
import type { MotionAt } from './motion';
import { beforeMotion, chainScale, motionChain, pathToNode, throughMotion, type TreeNode } from './motion-tree';

const mo = (m: Partial<MotionAt>): MotionAt => ({ dx: 0, dy: 0, rot: 0, scale: 1, opacity: 1, px: 0, py: 0, ...m });
const near = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

const tree: TreeNode[] = [
  { id: 'bg' },
  { id: 'body', children: [{ id: 'torso' }, { id: 'arm', children: [{ id: 'hand' }, { id: 'glove', clipped: true }, { id: 'shade', clipped: true }] }] },
];
const moves: Record<string, MotionAt> = {
  body: mo({ dx: 100 }),
  arm: mo({ rot: Math.PI / 2, px: 10, py: 0 }),
  hand: mo({ scale: 2, px: 20, py: 0 }),
  glove: mo({ dx: 1 }),
  shade: mo({ dy: 5 }),
};
const at = (id: string) => moves[id];

describe('motion on nested nodes', () => {
  it('finds the way down to a node', () => {
    expect(pathToNode(tree, 'hand').map((n) => n.id)).toEqual(['body', 'arm', 'hand']);
    expect(pathToNode(tree, 'nope')).toEqual([]);
  });

  it('collects the moves outermost first', () => {
    expect(motionChain(tree, 'hand', at)).toEqual([moves.body, moves.arm, moves.hand]);
    expect(motionChain(tree, 'hand', at, false)).toEqual([moves.body, moves.arm]);
    expect(motionChain(tree, 'bg', at)).toEqual([]);
  });

  it('carries a clipped layer with its base, not with its clipped neighbours', () => {
    expect(motionChain(tree, 'shade', at)).toEqual([moves.body, moves.arm, moves.hand, moves.shade]);
    expect(motionChain(tree, 'shade', at, false)).toEqual([moves.body, moves.arm, moves.hand]);
  });

  it('turns the arm about its joint, then walks the body', () => {
    // (30, 0) is 20 right of the joint: a quarter turn puts it 20 below.
    near(throughMotion([moves.body, moves.arm], { x: 30, y: 0 }), 110, 20);
  });

  it('goes back exactly', () => {
    const chain = [mo({ dx: 7, rot: 0.4, scale: 1.5, px: 3, py: 9 }), mo({ dy: -4, rot: -1.1, scale: 0.6, px: 50, py: 2 })];
    near(beforeMotion(chain, throughMotion(chain, { x: 12, y: 34 })), 12, 34);
    expect(chainScale(chain)).toBeCloseTo(0.9, 9);
    near(beforeMotion([], { x: 1, y: 2 }), 1, 2);
  });
});
