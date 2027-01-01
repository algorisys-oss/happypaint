/**
 * shape-pose — keyframed motion of the shapes and groups of a vector layer
 * (animation A1, slice 7). A shape (`PathSpec.motion`) or a group of shapes
 * (`VectorGroupInfo.motion`) moves inside what holds it: a wheel turns on the
 * car's group, which drives inside its layer.
 *
 * `poseShapes` gives the layer's shapes as they stand at one moment, as new
 * specs: the outlines move, so they stay sharp at any size, and the saved
 * shapes are never touched. Pure data and maths.
 */

import { affinePathSpec, composeAffine, type Affine, type PathSpec } from '../stroke/bezier-path';
import { blendOf, settleBlends } from '../vector/blend';
import { settleConnectors } from '../vector/connectors';
import { livePaintOf, settleLivePaint } from '../vector/live-paint';
import { repeatOf, settleRepeats } from '../vector/repeat';
import { solidOf, settleSolids } from '../vector/solid3d';
import { geometryBox } from '../vector/selection-transform';
import { flattenIds, treeOf, type VectorGroupInfo, type VectorNode } from '../vector/vector-tree';
import { cloneMotion, sanitizeMotion, type AnimMotion, type MotionAt } from './motion';

/** The id a shape or group has among everything that can move. Shape ids are
 *  unique only inside their layer (a duplicated layer keeps them). */
export const shapeMotionId = (layerId: string, id: string): string => `${layerId}/${id}`;

/** The layer and the shape or group in it, or null for a layer's own id. */
export function splitShapeId(id: string): { layerId: string; id: string } | null {
  const i = id.indexOf('/');
  return i > 0 ? { layerId: id.slice(0, i), id: id.slice(i + 1) } : null;
}

/** The move as a map of document space. */
export function motionMap(m: MotionAt): Affine {
  const c = Math.cos(m.rot) * m.scale;
  const s = Math.sin(m.rot) * m.scale;
  return { a: c, b: s, c: -s, d: c, e: m.px + m.dx - c * m.px + s * m.py, f: m.py + m.dy - s * m.px - c * m.py };
}

/** `m` about the pivot `motion` has now: in a drag the shape takes its pivot
 *  along before the moves are worked out again. */
export function movedAbout(m: MotionAt | undefined, motion: AnimMotion | undefined): MotionAt | undefined {
  if (!m || !motion?.pivot || motion.route) return m;
  const [px, py] = motion.pivot;
  return px === m.px && py === m.py ? m : { ...m, px, py };
}

/** A shape another one makes (a blend's step, a repeat's copy, …): it follows
 *  what it is made from and never moves on its own. */
export function isMadeShape(p: PathSpec): boolean {
  return !!(p.blendStep || p.repeatCopy || p.livePaintFace || p.solidFace || p.labelFor);
}

/** A group that makes shapes from its own. */
const makesShapes = (g: VectorGroupInfo): boolean => !!(blendOf(g) || repeatOf(g) || livePaintOf(g) || solidOf(g));

/** The same shape, moved by `map` and faded by `opacity`. */
function movedSpec(p: PathSpec, map: Affine, opacity: number): PathSpec {
  const out = affinePathSpec(p, map);
  if (opacity >= 1) return out;
  // A stroke drawn with a brush does not read the shape's own opacity.
  if (out.stroke && out.stroke.kind !== 'plain') {
    out.stroke = { ...out.stroke, opacity: out.stroke.opacity * opacity };
    if (out.fill) out.fill = { ...out.fill, opacity: out.fill.opacity * opacity };
  } else out.opacity = (out.opacity ?? 1) * opacity;
  return out;
}

/** A group that fades as one picture (v0.276.1). */
export interface GroupFade {
  id: string;
  opacity: number;
}

export interface PosedShapes {
  paths: PathSpec[];
  tree: VectorNode[] | undefined;
  /** By shape id, the fading groups around it, outermost first. They are not in
   *  the shapes' own opacity: each group is drawn whole, then faded. */
  fades?: Map<string, GroupFade[]>;
}

/** Shapes posed before, so one whose pose is unchanged keeps its object (and
 *  the engine redraws only what moved). Give each layer its own. */
export type PoseCache = Map<string, { src: PathSpec; key: string; out: PathSpec }>;

/**
 * The layer's shapes at one moment. `at(id)` is the move of a shape or group
 * now, if any. Things that follow shapes follow the moved ones: connectors
 * stay attached, and a blend, repeat, Live Paint group or solid is made again
 * when one of its own shapes moves inside it.
 */
export function poseShapes(
  paths: readonly PathSpec[],
  tree: readonly VectorNode[] | undefined,
  at: (id: string) => MotionAt | undefined,
  cache: PoseCache = new Map(),
): PosedShapes {
  let from: PosedShapes = { paths: paths as PathSpec[], tree: tree as VectorNode[] | undefined };
  // 1. Moves inside a group that makes shapes come first: it is made again
  //    from them, and then moves as one.
  const inner = posePass(from, at, 'inner', cache);
  if (inner !== from.paths) {
    const b = settleBlends(from.tree, inner, { keepCounts: true });
    const r = settleRepeats(b.tree, b.paths);
    const l = settleLivePaint(r.tree, r.paths);
    from = settleSolids(l.tree, l.paths);
  }
  // 2. Everything else.
  const fades = new Map<string, GroupFade[]>();
  const posed = posePass(from, at, 'outer', cache, fades);
  if (posed === from.paths) return from;
  return { tree: from.tree, paths: settleConnectors(from.paths, posed), ...(fades.size ? { fades } : {}) };
}

function posePass(from: PosedShapes, at: (id: string) => MotionAt | undefined, pass: 'inner' | 'outer', cache: PoseCache, fades?: Map<string, GroupFade[]>): PathSpec[] {
  const moves = new Map<string, MotionAt[]>();
  const walk = (ns: readonly VectorNode[], chain: MotionAt[], inMaker: boolean, faded: GroupFade[]) => {
    for (const n of ns) {
      const id = n.kind === 'shape' ? n.id : n.group.id;
      // Whatever sits inside a maker moves in the first pass, the maker itself
      // and everything around it in the second.
      const m = inMaker === (pass === 'inner') ? at(id) : undefined;
      // A group fades whole. (Inside a maker each shape takes it: the shapes
      // made from them are made with it.)
      const whole = !!m && !!fades && n.kind === 'group' && m.opacity < 1;
      const next = m ? [...chain, whole ? { ...m, opacity: 1 } : m] : chain;
      const within = whole ? [...faded, { id, opacity: m!.opacity }] : faded;
      if (n.kind === 'shape') {
        if (next.length) moves.set(id, next);
        if (within.length) fades!.set(id, within);
      } else walk(n.children, next, inMaker || makesShapes(n.group), within);
    }
  };
  walk(treeOf(from.tree, from.paths), [], false, []);
  if (!moves.size) return from.paths;
  return from.paths.map((p) => {
    const chain = p.id ? moves.get(p.id) : undefined;
    if (!chain || (pass === 'inner' && isMadeShape(p))) return p;
    const key = JSON.stringify(chain);
    const slot = `${pass} ${p.id}`;
    const had = cache.get(slot);
    if (had && had.src === p && had.key === key) return had.out;
    const map = chain.reduce<Affine>((acc, m) => composeAffine(acc, motionMap(m)), { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    const out = movedSpec(p, map, chain.reduce((o, m) => o * m.opacity, 1));
    cache.set(slot, { src: p, key, out });
    return out;
  });
}

// ── The motion kept on shapes and groups ──

const mapGroups = (ns: readonly VectorNode[], fn: (g: VectorGroupInfo) => VectorGroupInfo): VectorNode[] =>
  ns.map((n) => (n.kind === 'shape' ? n : { kind: 'group', group: fn(n.group), children: mapGroups(n.children, fn) }));

/** `target` with `motion` in place of what it had (undefined: none). */
function put<T extends { motion?: AnimMotion }>(target: T, motion: AnimMotion | undefined): T {
  const { motion: _was, ...rest } = target;
  return (motion ? { ...rest, motion } : rest) as T;
}

/** The motion of shape or group `id`; null when the layer has no such one. */
export function shapeMotionOf(paths: readonly PathSpec[], tree: readonly VectorNode[] | undefined, id: string): { motion: AnimMotion | undefined } | null {
  const p = paths.find((x) => x.id === id);
  if (p) return { motion: p.motion };
  const find = (ns: readonly VectorNode[]): VectorGroupInfo | null => {
    for (const n of ns) {
      if (n.kind !== 'group') continue;
      const hit = n.group.id === id ? n.group : find(n.children);
      if (hit) return hit;
    }
    return null;
  };
  const g = find(tree ?? []);
  return g ? { motion: g.motion } : null;
}

/** Every motion the layer's shapes and groups have, by id; undefined when none. */
export function shapeMotions(paths: readonly PathSpec[], tree: readonly VectorNode[] | undefined): Record<string, AnimMotion> | undefined {
  const out: Record<string, AnimMotion> = {};
  const add = (id: string | undefined, m: AnimMotion | undefined) => {
    const own = id && m ? cloneMotion(m) : undefined;
    if (own) out[id!] = own;
  };
  for (const p of paths) if (p.motion && !isMadeShape(p)) add(p.id, p.motion);
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) if (n.kind === 'group') {
      add(n.group.id, n.group.motion);
      walk(n.children);
    }
  };
  walk(tree ?? []);
  return Object.keys(out).length ? out : undefined;
}

/** The layer with a new motion on shape or group `id` (same parts kept). */
export function withShapeMotion(from: PosedShapes, id: string, motion: AnimMotion | null | undefined): PosedShapes {
  const m = cloneMotion(motion);
  if (from.paths.some((p) => p.id === id)) return { tree: from.tree, paths: from.paths.map((p) => (p.id === id ? put(p, m) : p)) };
  return { paths: from.paths, tree: from.tree && mapGroups(from.tree, (g) => (g.id === id ? put(g, m) : g)) };
}

/** Read stored motions defensively, as a layer's own is (`sanitizeMotion`). */
export function sanitizeShapeMotions(from: PosedShapes): PosedShapes {
  const clean = <T extends { motion?: AnimMotion }>(x: T): T => ('motion' in x ? put(x, sanitizeMotion(x.motion)) : x);
  return { paths: from.paths.map(clean), tree: from.tree && mapGroups(from.tree, clean) };
}

/**
 * A group's pivot goes with its shapes when all of them are moved or sized
 * together, as a single shape's does in `affinePathSpec`: an arm put somewhere
 * else still turns at its shoulder. Returns `tree` itself when nothing changed.
 */
export function carryGroupPivots(tree: VectorNode[] | undefined, before: readonly PathSpec[] | undefined, after: readonly PathSpec[]): VectorNode[] | undefined {
  if (!tree?.length || !before) return tree;
  let was: Map<string, PathSpec> | null = null;
  let now: Map<string, PathSpec> | null = null;
  let changed = false;
  const walk = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n) => {
      if (n.kind === 'shape') return n;
      const children = walk(n.children);
      const pivot = n.group.motion?.pivot;
      if (!pivot || n.group.motion!.route) return { ...n, children };
      was ??= new Map(before.map((p) => [p.id ?? '', p]));
      now ??= new Map(after.map((p) => [p.id ?? '', p]));
      const ids = flattenIds(n.children);
      const a = ids.map((id) => was!.get(id));
      const b = ids.map((id) => now!.get(id));
      if (!a.every((p, i) => p && b[i] && JSON.stringify(p.subpaths) !== JSON.stringify(b[i]!.subpaths))) return { ...n, children };
      const box = geometryBox(a as PathSpec[]);
      const to = geometryBox(b as PathSpec[]);
      if (!box || !to) return { ...n, children };
      const along = (v: number, o: number, size: number, o2: number, size2: number) => (size > 1e-6 ? o2 + ((v - o) * size2) / size : v + o2 - o);
      const next: [number, number] = [along(pivot[0], box.x, box.width, to.x, to.width), along(pivot[1], box.y, box.height, to.y, to.height)];
      changed = true;
      return { kind: 'group' as const, group: { ...n.group, motion: { ...n.group.motion!, pivot: next } }, children };
    });
  const next = walk(tree);
  return changed ? next : tree;
}
