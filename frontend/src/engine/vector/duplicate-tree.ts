/**
 * duplicate-tree — the groups for a copy of some of a layer's shapes
 * (v0.264.0). Duplicating or pasting shapes used to add them with no tree,
 * so each copy joined the group of the shape next to it in the list: a
 * duplicated blend became more ends of the same blend, a duplicated repeat
 * more sources of the same repeat.
 *
 * Now a group whose every shape is copied comes along as a new group (new
 * id, the same name, clipping, blend or repeat options), and a shape copied
 * without the rest of its group goes in at the top. Made shapes follow the
 * same rule: inside a group copied whole, a blend step or repeat copy is
 * marked for the new group (its settle pass makes it again); copied on its
 * own it becomes a plain shape, and a repeat source copied out of its
 * repeat loses its frame.
 *
 * Pure: the layer's tree and the copies in, new copies and a tree out.
 */
import type { PathSpec } from '../stroke/bezier-path';
import { newVectorId, type VectorGroupInfo, type VectorNode } from './vector-tree';

/**
 * `copies` are copies of shapes on the layer whose tree is `tree`, still
 * carrying the originals' ids. Returns them with fresh ids and the tree to
 * add with them (on top of the layer's own), in the same order as the tree.
 * Copies whose id the tree does not know (another layer, another drawing)
 * go in at the top as they are, with fresh ids and no marks.
 */
export function duplicateTree(
  tree: readonly VectorNode[] | undefined,
  copies: readonly PathSpec[],
  fresh: () => string = newVectorId,
): { specs: PathSpec[]; tree: VectorNode[] } {
  const byOld = new Map<string, PathSpec>();
  const loose: PathSpec[] = [];
  for (const c of copies) {
    if (c.id && !byOld.has(c.id)) byOld.set(c.id, c);
    else loose.push(c);
  }
  const idMap = new Map<string, string>();
  const newId = (old: string) => {
    let id = idMap.get(old);
    if (!id) idMap.set(old, (id = fresh()));
    return id;
  };
  const groupMap = new Map<string, string>();
  const allIn = (n: VectorNode): boolean => (n.kind === 'shape' ? byOld.has(n.id) : n.children.every(allIn));
  const anyIn = (n: VectorNode): boolean => (n.kind === 'shape' ? byOld.has(n.id) : n.children.some(anyIn));
  // Pass 1: which groups come along whole (new ids for them first, so a
  // made shape's mark can name its new group).
  const collect = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (n.kind !== 'group') continue;
      if (n.children.length && allIn(n)) groupMap.set(n.group.id, fresh());
      collect(n.children);
    }
  };
  collect(tree ?? []);
  const outSpecs: PathSpec[] = [];
  const place = (old: string): VectorNode => {
    const src = byOld.get(old)!;
    const id = newId(old);
    outSpecs.push(remark({ ...src, id }, groupMap));
    return { kind: 'shape', id };
  };
  const build = (ns: readonly VectorNode[]): VectorNode[] => {
    const out: VectorNode[] = [];
    for (const n of ns) {
      if (n.kind === 'shape') {
        if (byOld.has(n.id)) out.push(place(n.id));
        continue;
      }
      if (!anyIn(n)) continue;
      const gid = groupMap.get(n.group.id);
      const kids = build(n.children);
      if (gid) out.push({ kind: 'group', group: copyGroup(n.group, gid, idMap), children: kids });
      else out.push(...kids);
    }
    return out;
  };
  const outTree = build(tree ?? []);
  // Copies the tree does not hold (no tree, or from elsewhere): at the top.
  for (const [old, src] of byOld) {
    if (idMap.has(old)) continue;
    const id = newId(old);
    outSpecs.push(remark({ ...src, id }, groupMap));
    outTree.push({ kind: 'shape', id });
  }
  for (const src of loose) {
    const id = fresh();
    outSpecs.push(remark({ ...src, id }, groupMap));
    outTree.push({ kind: 'shape', id });
  }
  return { specs: dropStrayFrames(outSpecs, outTree), tree: outTree };
}

/** A made shape's mark for its new group, or none outside it. */
function remark(spec: PathSpec, groupMap: ReadonlyMap<string, string>): PathSpec {
  let out = spec;
  if (out.blendStep) {
    const g = groupMap.get(out.blendStep.blend);
    const { blendStep: _b, ...rest } = out;
    void _b;
    out = g ? { ...rest, blendStep: { blend: g } } : rest;
  }
  if (out.repeatCopy) {
    const g = groupMap.get(out.repeatCopy.repeat);
    const { repeatCopy: _r, ...rest } = out;
    void _r;
    out = g ? { ...rest, repeatCopy: { repeat: g } } : rest;
  }
  if (out.livePaintFace) {
    const g = groupMap.get(out.livePaintFace.group);
    const { livePaintFace: _l, ...rest } = out;
    void _l;
    out = g ? { ...rest, livePaintFace: { group: g } } : rest;
  }
  if (out.solidFace) {
    const g = groupMap.get(out.solidFace.group);
    const { solidFace: _s, ...rest } = out;
    void _s;
    out = g ? { ...rest, solidFace: { group: g } } : rest;
  }
  return out;
}

/** A copy of a group's info under a new id; a blend's spine names the copied spine. */
function copyGroup(g: VectorGroupInfo, id: string, idMap: ReadonlyMap<string, string>): VectorGroupInfo {
  const out: VectorGroupInfo = JSON.parse(JSON.stringify(g));
  out.id = id;
  if (out.blend?.spine) {
    const s = idMap.get(out.blend.spine);
    if (s) out.blend.spine = s;
    else delete out.blend.spine;
  }
  return out;
}

/** A repeat source copied without its repeat keeps a frame no repeat
 *  reads: drop it. */
function dropStrayFrames(specs: readonly PathSpec[], tree: readonly VectorNode[]): PathSpec[] {
  const inRepeat = new Set<string>();
  const walk = (ns: readonly VectorNode[], rep: boolean) => {
    for (const n of ns) {
      if (n.kind === 'shape') {
        if (rep) inRepeat.add(n.id);
      } else walk(n.children, rep || !!n.group.repeat);
    }
  };
  walk(tree, false);
  return specs.map((s) => {
    if (!s.id || inRepeat.has(s.id) || !s.effects?.some((e) => e.kind === 'repeat')) return s;
    const rest = s.effects.filter((e) => e.kind !== 'repeat');
    const { effects: _e, ...out } = s;
    void _e;
    return rest.length ? { ...out, effects: rest } : out;
  });
}
