/**
 * motion-tree — motion on nodes inside other nodes (animation A1, slice 6): an
 * arm that swings on a body that walks. A node moves in its parent's space, so
 * a point on it is shown through its own move and then every move around it.
 *
 * Pure data and maths. The compositor gets the same result by drawing moved
 * pictures into moved pictures (Compositor.drawMovedUnit); this is for the
 * pen and the canvas tools, which have to go the other way.
 */

import type { MotionAt } from './motion';

export interface Pt {
  x: number;
  y: number;
}

/** What this needs of a node; the engine's and the store's both fit. */
export interface TreeNode {
  id: string;
  children?: TreeNode[];
  clipped?: boolean;
}

/** The nodes from the top level down to `id`, or [] when it is not there. */
export function pathToNode<T extends { id: string; children?: T[] }>(nodes: readonly T[], id: string): T[] {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const below = n.children ? pathToNode(n.children, id) : [];
    if (below.length) return [n, ...below];
  }
  return [];
}

/** The layer or group that `nodes[i]` is clipped to: it carries it along. */
function clipBase(nodes: readonly TreeNode[], i: number): TreeNode | null {
  if (nodes[i].children || !nodes[i].clipped) return null;
  for (let k = i - 1; k >= 0; k--) if (nodes[k].children || !nodes[k].clipped) return nodes[k];
  return null;
}

/**
 * Every move that acts on node `id` now, outermost first. With `own` false its
 * own move is left out: that is the space its X, Y and route are drawn in.
 */
export function motionChain(
  nodes: readonly TreeNode[],
  id: string,
  at: (id: string) => MotionAt | undefined,
  own = true,
): MotionAt[] {
  const out: MotionAt[] = [];
  let level: readonly TreeNode[] = nodes;
  for (const n of pathToNode<TreeNode>(nodes as TreeNode[], id)) {
    const base = clipBase(level, level.indexOf(n));
    for (const m of [base, n.id === id && !own ? null : n]) {
      const mo = m && at(m.id);
      if (mo) out.push(mo);
    }
    level = n.children ?? [];
  }
  return out;
}

/** Where a point drawn at p shows on the canvas. */
export function throughMotion(chain: readonly MotionAt[], p: Pt): Pt {
  let { x, y } = p;
  for (let i = chain.length - 1; i >= 0; i--) {
    const m = chain[i];
    const c = Math.cos(m.rot) * m.scale;
    const s = Math.sin(m.rot) * m.scale;
    const qx = x - m.px;
    const qy = y - m.py;
    x = c * qx - s * qy + m.px + m.dx;
    y = s * qx + c * qy + m.py + m.dy;
  }
  return { x, y };
}

/** The point that shows at p on the canvas, as it was drawn. */
export function beforeMotion(chain: readonly MotionAt[], p: Pt): Pt {
  let { x, y } = p;
  for (const m of chain) {
    const c = Math.cos(-m.rot) / m.scale;
    const s = Math.sin(-m.rot) / m.scale;
    const qx = x - m.px - m.dx;
    const qy = y - m.py - m.dy;
    x = c * qx - s * qy + m.px;
    y = s * qx + c * qy + m.py;
  }
  return { x, y };
}

/** How much larger the chain shows things. */
export function chainScale(chain: readonly MotionAt[]): number {
  return chain.reduce((k, m) => k * m.scale, 1);
}
