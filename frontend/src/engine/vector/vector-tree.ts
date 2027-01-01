import type { PathSpec } from '../stroke/bezier-path';

/**
 * vector-tree — the structure of a vector layer: groups (nested to any depth,
 * a group can be a clipping mask) over its shapes (v0.233.0,
 * docs/vector-groups-spec.md).
 *
 * The tree is the saved structure and the stacking order. The shapes' data
 * stays in `Layer.paths`, always kept in the tree's depth-first order (first
 * = bottom), so everything that draws, hit-tests or edits a shape by its
 * place in that list keeps working: the list *is* the tree flattened.
 *
 * `reconcileTree` is the one rule that keeps the two in step after any change
 * to the list: every shape gets a unique id; shapes no longer in the list
 * leave the tree (and so do groups left empty); a new shape joins the tree
 * next to its neighbour in the list; and the list is re-sorted into tree
 * order. A layer without a tree (every drawing before v0.233.0) is all
 * top-level shapes.
 */

export interface VectorGroupInfo {
  id: string;
  name: string;
  /** A clipping mask: the group's first (bottom) item is the clip path. */
  clip?: boolean;
  hidden?: boolean;
  locked?: boolean;
  /** A blend (v0.262.0, engine/vector/blend.ts): its shapes are the ends and
   *  the steps made between them. Absent = a plain group. */
  blend?: import('./blend').BlendOptions;
  /** A repeat (v0.264.0, engine/vector/repeat.ts): its own shapes are the
   *  sources, the copies laid out from them. Absent = a plain group. */
  repeat?: import('./repeat').RepeatOptions;
  /** A Live Paint group (v0.269.0, engine/vector/live-paint.ts): its own
   *  shapes are the lines, its `livePaintFace` shapes the coloured areas
   *  between them. Absent = a plain group. */
  livePaint?: import('./live-paint').LivePaintOptions;
  /** A 3D solid (v0.271.0, engine/vector/solid3d.ts): its own shapes are the
   *  profile (not drawn), its `solidFace` shapes the shaded faces. Absent =
   *  a plain group. */
  solid3d?: import('./solid3d').SolidOptions;
  /** Keyframed motion of the whole group (v0.276.0, engine/anim/
   *  shape-pose.ts). Absent = it does not move. */
  motion?: import('../anim/motion').AnimMotion;
}

export type VectorNode =
  | { kind: 'shape'; id: string }
  | { kind: 'group'; group: VectorGroupInfo; children: VectorNode[] };

let counter = 0;
/** A short unique id (shapes and groups). */
export function newVectorId(): string {
  counter = (counter + 1) % 1e6;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Give every shape a unique id (keeping the first of any duplicate). Returns
 *  the same array when nothing changed. */
export function ensureShapeIds(paths: readonly PathSpec[], fresh: () => string = newVectorId): PathSpec[] {
  const seen = new Set<string>();
  let changed = false;
  const out = paths.map((p) => {
    if (p.id && !seen.has(p.id)) {
      seen.add(p.id);
      return p;
    }
    changed = true;
    let id = fresh();
    while (seen.has(id)) id = fresh();
    seen.add(id);
    return { ...p, id };
  });
  return changed ? out : (paths as PathSpec[]);
}

/** Shape ids in depth-first order (bottom first). */
export function flattenIds(tree: readonly VectorNode[]): string[] {
  const out: string[] = [];
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (n.kind === 'shape') out.push(n.id);
      else walk(n.children);
    }
  };
  walk(tree);
  return out;
}

const cloneNode = (n: VectorNode): VectorNode =>
  n.kind === 'shape' ? { kind: 'shape', id: n.id } : { kind: 'group', group: { ...n.group }, children: n.children.map(cloneNode) };

export function cloneTree(tree: readonly VectorNode[]): VectorNode[] {
  return tree.map(cloneNode);
}

/** True when the tree has any group (otherwise it adds nothing to save). */
export function hasGroups(tree: readonly VectorNode[] | undefined): boolean {
  return !!tree?.some((n) => n.kind === 'group');
}

/**
 * Bring `tree` and `paths` into step (see the module comment). Returns the
 * tree and the list in tree order. A tree that ends up with no groups is
 * returned as `undefined`: a plain list needs no structure stored.
 */
export function reconcileTree(
  tree: readonly VectorNode[] | undefined,
  pathsIn: readonly PathSpec[],
): { tree: VectorNode[] | undefined; paths: PathSpec[] } {
  const paths = ensureShapeIds(pathsIn);
  if (!tree?.length || !hasGroups(tree)) return { tree: undefined, paths: [...paths] };
  const present = new Set(paths.map((p) => p.id!));
  // 1. Drop shapes no longer there, then groups left empty; keep one copy of
  //    any id that appears twice.
  const placed = new Set<string>();
  const prune = (ns: readonly VectorNode[]): VectorNode[] => {
    const out: VectorNode[] = [];
    for (const n of ns) {
      if (n.kind === 'shape') {
        if (present.has(n.id) && !placed.has(n.id)) {
          placed.add(n.id);
          out.push({ kind: 'shape', id: n.id });
        }
      } else {
        const children = prune(n.children);
        if (children.length) out.push({ kind: 'group', group: { ...n.group }, children });
      }
    }
    return out;
  };
  const next = prune(tree);
  // 2. New shapes join beside their neighbour in the list: after the one
  //    below them, else before the one above them, else on top.
  const where = new Map<string, { list: VectorNode[]; node: VectorNode }>();
  const index = (ns: VectorNode[]) => {
    for (const n of ns) {
      if (n.kind === 'shape') where.set(n.id, { list: ns, node: n });
      else index(n.children);
    }
  };
  index(next);
  paths.forEach((p, i) => {
    const id = p.id!;
    if (where.has(id)) return;
    const node: VectorNode = { kind: 'shape', id };
    let below: string | undefined;
    for (let k = i - 1; k >= 0 && !below; k--) if (where.has(paths[k].id!)) below = paths[k].id!;
    if (below) {
      const at = where.get(below)!;
      at.list.splice(at.list.indexOf(at.node) + 1, 0, node);
      where.set(id, { list: at.list, node });
      return;
    }
    let above: string | undefined;
    for (let k = i + 1; k < paths.length && !above; k++) if (where.has(paths[k].id!)) above = paths[k].id!;
    if (above) {
      const at = where.get(above)!;
      at.list.splice(at.list.indexOf(at.node), 0, node);
      where.set(id, { list: at.list, node });
      return;
    }
    next.push(node);
    where.set(id, { list: next, node });
  });
  // 3. The list in tree order.
  const byId = new Map(paths.map((p) => [p.id!, p]));
  const ordered = flattenIds(next).map((id) => byId.get(id)!);
  return { tree: hasGroups(next) ? next : undefined, paths: ordered };
}

/** The tree to work on: the stored one, or the list as top-level shapes. */
export function treeOf(tree: readonly VectorNode[] | undefined, paths: readonly PathSpec[]): VectorNode[] {
  return tree?.length ? cloneTree(tree) : paths.filter((p) => p.id).map((p) => ({ kind: 'shape', id: p.id! }));
}

/** The top-level node index holding each shape id. */
function topIndexOf(tree: readonly VectorNode[]): Map<string, number> {
  const out = new Map<string, number>();
  tree.forEach((n, i) => {
    for (const id of n.kind === 'shape' ? [n.id] : flattenIds(n.children)) out.set(id, i);
  });
  return out;
}

/**
 * Indices (into `paths`) grown to whole top-level groups: clicking any shape
 * of a group selects the group, as in Illustrator.
 */
export function expandToGroups(tree: readonly VectorNode[] | undefined, paths: readonly PathSpec[], indices: readonly number[]): number[] {
  if (!hasGroups(tree)) return [...indices];
  const top = topIndexOf(tree!);
  const want = new Set<number>();
  for (const i of indices) {
    const t = top.get(paths[i]?.id ?? '');
    if (t !== undefined) want.add(t);
  }
  const out: number[] = [];
  paths.forEach((p, i) => {
    const t = top.get(p.id ?? '');
    if ((t !== undefined && want.has(t)) || (t === undefined && indices.includes(i))) out.push(i);
  });
  return out;
}

/** Top-level node positions the selected shapes belong to, in order. */
function selectedTops(tree: readonly VectorNode[], ids: ReadonlySet<string>): number[] {
  const top = topIndexOf(tree);
  return [...new Set([...ids].map((id) => top.get(id)).filter((t): t is number => t !== undefined))].sort((a, b) => a - b);
}

/**
 * Group the top-level items holding `ids` (whole groups stay whole) into a
 * new group at the place of the topmost one, keeping their order. Null when
 * fewer than one item would be grouped.
 */
export function groupItems(tree: readonly VectorNode[], ids: ReadonlySet<string>, info: Omit<VectorGroupInfo, 'id'> & { id?: string }): { tree: VectorNode[]; groupId: string } | null {
  const tops = selectedTops(tree, ids);
  if (!tops.length) return null;
  const id = info.id ?? newVectorId();
  const members = tops.map((t) => cloneNode(tree[t]));
  const group: VectorNode = { kind: 'group', group: { ...info, id }, children: members };
  const out: VectorNode[] = [];
  const last = tops[tops.length - 1];
  tree.forEach((n, i) => {
    if (i === last) out.push(group);
    else if (!tops.includes(i)) out.push(cloneNode(n));
  });
  return { tree: out, groupId: id };
}

/** Ungroup the top-level groups holding `ids`: their children take their
 *  place. Null when none of them is a group. */
export function ungroupItems(tree: readonly VectorNode[], ids: ReadonlySet<string>): VectorNode[] | null {
  const tops = new Set(selectedTops(tree, ids));
  if (![...tops].some((t) => tree[t].kind === 'group')) return null;
  const out: VectorNode[] = [];
  tree.forEach((n, i) => {
    if (tops.has(i) && n.kind === 'group') out.push(...n.children.map(cloneNode));
    else out.push(cloneNode(n));
  });
  return out;
}

/** Restack the top-level items holding `ids` (whole groups move as one). */
export function arrangeItems(tree: readonly VectorNode[], ids: ReadonlySet<string>, dir: 'front' | 'forward' | 'backward' | 'back'): VectorNode[] | null {
  const tops = selectedTops(tree, ids);
  if (!tops.length) return null;
  const sel = new Set(tops);
  const items = tree.map(cloneNode);
  let order = items.map((_, i) => i);
  if (dir === 'front') order = [...order.filter((i) => !sel.has(i)), ...tops];
  else if (dir === 'back') order = [...tops, ...order.filter((i) => !sel.has(i))];
  else if (dir === 'forward') {
    for (let k = order.length - 2; k >= 0; k--) {
      if (sel.has(order[k]) && !sel.has(order[k + 1])) [order[k], order[k + 1]] = [order[k + 1], order[k]];
    }
  } else {
    for (let k = 1; k < order.length; k++) {
      if (sel.has(order[k]) && !sel.has(order[k - 1])) [order[k], order[k - 1]] = [order[k - 1], order[k]];
    }
  }
  if (order.every((v, i) => v === i)) return null;
  return order.map((i) => items[i]);
}

/** The tree with one group's info changed (rename, …); null when absent. */
export function patchGroup(tree: readonly VectorNode[], groupId: string, patch: Partial<Omit<VectorGroupInfo, 'id'>>): VectorNode[] | null {
  let found = false;
  const walk = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n) => {
      if (n.kind === 'shape') return { kind: 'shape', id: n.id };
      if (n.group.id === groupId) found = true;
      return { kind: 'group', group: n.group.id === groupId ? { ...n.group, ...patch } : { ...n.group }, children: walk(n.children) };
    });
  const out = walk(tree);
  return found ? out : null;
}

/** Shapes inside a locked group: the canvas does not select them. */
export function lockedShapeIds(tree: readonly VectorNode[] | undefined): Set<string> {
  const out = new Set<string>();
  const walk = (ns: readonly VectorNode[], locked: boolean) => {
    for (const n of ns) {
      if (n.kind === 'shape') {
        if (locked) out.add(n.id);
      } else walk(n.children, locked || !!n.group.locked);
    }
  };
  walk(tree ?? [], false);
  return out;
}

/** The groups in the tree (depth-first), with their depth. */
export function listGroups(tree: readonly VectorNode[] | undefined): { group: VectorGroupInfo; depth: number; ids: string[] }[] {
  const out: { group: VectorGroupInfo; depth: number; ids: string[] }[] = [];
  const walk = (ns: readonly VectorNode[], depth: number) => {
    for (const n of ns) {
      if (n.kind === 'group') {
        out.push({ group: n.group, depth, ids: flattenIds(n.children) });
        walk(n.children, depth + 1);
      }
    }
  };
  walk(tree ?? [], 0);
  return out;
}

// ── Clipping masks (v0.235.0) ───────────────────────────────────────────────

/**
 * What clips what: in a clip group the topmost item is the clip path (it is
 * not drawn) and every other shape inside is drawn only inside it. Nested
 * clip groups clip again: `chainOf` lists a shape's clip paths, outermost
 * first. A clip group whose topmost item is not a shape clips nothing.
 */
export interface ClipInfo {
  clipIds: Set<string>;
  chainOf: Map<string, string[]>;
  /** Shapes in a hidden group (v0.239.4): not drawn, not exported. */
  hiddenIds: Set<string>;
  /** A 3D solid's profile (v0.271.0): not drawn (its faces show it), still
   *  edited and selected. */
  profileIds?: Set<string>;
}

export function clipInfo(tree: readonly VectorNode[] | undefined): ClipInfo | null {
  if (!tree?.length) return null;
  const clipIds = new Set<string>();
  const chainOf = new Map<string, string[]>();
  const hiddenIds = new Set<string>();
  const profileIds = new Set<string>();
  let any = false;
  const walk = (ns: readonly VectorNode[], chain: string[]) => {
    for (const n of ns) {
      if (n.kind === 'shape') {
        if (chain.length) chainOf.set(n.id, chain);
        continue;
      }
      if (n.group.hidden) {
        any = true;
        for (const id of flattenIds(n.children)) hiddenIds.add(id);
        continue;
      }
      if (n.group.solid3d) {
        any = true;
        for (const id of flattenIds(n.children)) if (!id.startsWith(`${n.group.id}~f`)) profileIds.add(id);
      }
      const top = n.children[n.children.length - 1];
      if (n.group.clip && top?.kind === 'shape') {
        any = true;
        clipIds.add(top.id);
        if (chain.length) chainOf.set(top.id, chain); // an inner clip path is clipped by the outer ones
        walk(n.children.slice(0, -1), [...chain, top.id]);
      } else walk(n.children, chain);
    }
  };
  walk(tree, []);
  return any ? { clipIds, chainOf, hiddenIds, ...(profileIds.size ? { profileIds } : {}) } : null;
}

/** Group the selection as a clipping mask: its topmost item must be a shape
 *  (the clip path). Null with fewer than two items or a group on top. */
export function makeClipGroup(tree: readonly VectorNode[], ids: ReadonlySet<string>, name: string): { tree: VectorNode[]; groupId: string } | null {
  const tops = selectedTops(tree, ids);
  if (tops.length < 2 || tree[tops[tops.length - 1]].kind !== 'shape') return null;
  return groupItems(tree, ids, { name, clip: true });
}

/** Release the clipping masks holding `ids`: the clip groups are ungrouped
 *  (the clip path shows its own paint again). Null when there are none. */
export function releaseClipGroups(tree: readonly VectorNode[], ids: ReadonlySet<string>): VectorNode[] | null {
  const tops = new Set(selectedTops(tree, ids));
  if (![...tops].some((t) => { const n = tree[t]; return n.kind === 'group' && n.group.clip; })) return null;
  const out: VectorNode[] = [];
  tree.forEach((n, i) => {
    if (tops.has(i) && n.kind === 'group' && n.group.clip) out.push(...n.children.map(cloneNode));
    else out.push(cloneNode(n));
  });
  return out;
}

// ── Isolation mode (v0.238.0): working inside one group ─────────────────────

/** The items a scope holds: a group's children, or the top level. Null when
 *  the scope group is gone. */
export function scopeItems(tree: readonly VectorNode[], scope?: string | null): readonly VectorNode[] | null {
  if (!scope) return tree;
  let found: readonly VectorNode[] | null = null;
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (found) return;
      if (n.kind === 'group') {
        if (n.group.id === scope) found = n.children;
        else walk(n.children);
      }
    }
  };
  walk(tree);
  return found;
}

/** The tree with the scope's items replaced by `fn(items)`; null when `fn`
 *  returns null or the scope is gone. No scope: the top level. */
export function mapScope(tree: readonly VectorNode[], scope: string | null | undefined, fn: (items: readonly VectorNode[]) => VectorNode[] | null): VectorNode[] | null {
  if (!scope) return fn(tree);
  let changed: VectorNode[] | null = null;
  const walk = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n) => {
      if (n.kind === 'shape') return { kind: 'shape', id: n.id };
      if (n.group.id === scope) {
        const next = fn(n.children);
        if (next) changed = next;
        return { kind: 'group', group: { ...n.group }, children: next ?? n.children.map(cloneNode) };
      }
      return { kind: 'group', group: { ...n.group }, children: walk(n.children) };
    });
  const out = walk(tree);
  return changed ? out : null;
}

/** Indices grown to whole items of the scope (whole groups inside it);
 *  shapes outside the scope are dropped. */
export function expandToUnits(tree: readonly VectorNode[] | undefined, paths: readonly PathSpec[], indices: readonly number[], scope?: string | null): number[] {
  if (!scope) return expandToGroups(tree, paths, indices);
  const items = tree ? scopeItems(tree, scope) : null;
  if (!items) return expandToGroups(tree, paths, indices);
  const unitOf = new Map<string, number>();
  items.forEach((n, k) => {
    for (const id of n.kind === 'shape' ? [n.id] : flattenIds(n.children)) unitOf.set(id, k);
  });
  const want = new Set(indices.map((i) => unitOf.get(paths[i]?.id ?? '')).filter((u): u is number => u !== undefined));
  return paths.flatMap((p, i) => (want.has(unitOf.get(p.id ?? '') ?? -1) ? [i] : []));
}

/**
 * The selected shapes split into the objects that transform as one (Transform
 * Each, v0.252.0): a whole group of the scope, a symbol instance's parts, or a
 * single shape. Index lists in order; each object listed once.
 */
export function unitsOf(tree: readonly VectorNode[] | undefined, paths: readonly PathSpec[], indices: readonly number[], scope?: string | null): number[][] {
  const items = tree ? scopeItems(tree, scope) : null;
  const unitOf = new Map<string, number>();
  items?.forEach((n, k) => {
    if (n.kind === 'group') for (const id of flattenIds(n.children)) unitOf.set(id, k);
  });
  const byKey = new Map<string, number[]>();
  for (const i of [...new Set(indices)].sort((a, b) => a - b)) {
    const p = paths[i];
    if (!p) continue;
    const g = unitOf.get(p.id ?? '');
    const key = g !== undefined ? `g${g}` : p.symbol ? `s${p.symbol.instance}` : `i${i}`;
    const list = byKey.get(key);
    if (list) list.push(i);
    else byKey.set(key, [i]);
  }
  return [...byKey.values()];
}

/** The group, among the scope's items, holding shape `id` — what a
 *  double-click enters. Null when the shape is an item of its own. */
export function unitGroupOf(tree: readonly VectorNode[] | undefined, id: string, scope?: string | null): VectorGroupInfo | null {
  const items = tree ? scopeItems(tree, scope) : null;
  for (const n of items ?? []) if (n.kind === 'group' && flattenIds(n.children).includes(id)) return n.group;
  return null;
}

/** Is shape `id` inside group `scope` (at any depth)? */
export function inScope(tree: readonly VectorNode[] | undefined, id: string, scope: string): boolean {
  const items = tree ? scopeItems(tree, scope) : null;
  return !!items && flattenIds(items).includes(id);
}

// ── Reordering from the Layers panel (v0.239.6) ─────────────────────────────

/** A node's key: a shape's id, or a group's id. */
const keyOf = (n: VectorNode): string => (n.kind === 'shape' ? n.id : n.group.id);

/**
 * Move the node `key` next to the node `target`: 'above' / 'below' it in
 * the stacking order (as the panel lists, top first), or 'inside' it (a
 * group: on top of its items). Null when either is missing, they are the
 * same, or a group would go inside itself.
 */
export function moveNode(tree: readonly VectorNode[], key: string, target: string, where: 'above' | 'below' | 'inside'): VectorNode[] | null {
  if (key === target) return null;
  const out = cloneTree(tree);
  let moving: VectorNode | null = null;
  const take = (ns: VectorNode[]): boolean => {
    const i = ns.findIndex((n) => keyOf(n) === key);
    if (i >= 0) {
      moving = ns.splice(i, 1)[0];
      return true;
    }
    return ns.some((n) => n.kind === 'group' && take(n.children));
  };
  if (!take(out) || !moving) return null;
  // A group cannot go inside itself.
  const m = moving as VectorNode;
  if (m.kind === 'group' && (flattenIds(m.children).includes(target) || listGroups(m.children).some((g) => g.group.id === target))) return null;
  const put = (ns: VectorNode[]): boolean => {
    const i = ns.findIndex((n) => keyOf(n) === target);
    if (i >= 0) {
      const t = ns[i];
      if (where === 'inside') {
        if (t.kind !== 'group') return false;
        t.children.push(m);
      } else ns.splice(where === 'above' ? i + 1 : i, 0, m); // bottom first: above = after
      return true;
    }
    return ns.some((n) => n.kind === 'group' && put(n.children));
  };
  return put(out) ? out : null;
}

/**
 * Group Select (vector toolbox, v0.259.1): the indexes of the smallest group
 * that holds every shape of `indices` and more besides — the next step out
 * from the selection. Null when no group holds more (the top level).
 */
export function groupAbove(tree: readonly VectorNode[] | undefined, paths: readonly PathSpec[], indices: readonly number[]): number[] | null {
  if (!tree?.length || !indices.length) return null;
  const want = new Set(indices.map((i) => paths[i]?.id).filter((id): id is string => !!id));
  if (!want.size) return null;
  let best: Set<string> | null = null;
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (n.kind !== 'group') continue;
      const ids = new Set(flattenIds(n.children));
      if (ids.size > want.size && [...want].every((id) => ids.has(id)) && (!best || ids.size < best.size)) best = ids;
      walk(n.children);
    }
  };
  walk(tree);
  const found = best as Set<string> | null;
  return found ? paths.flatMap((p, i) => (found.has(p.id ?? '') ? [i] : [])) : null;
}
