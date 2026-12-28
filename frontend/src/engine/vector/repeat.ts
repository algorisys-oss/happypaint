/**
 * repeat — Repeat (vector Phase 3 part 4, v0.264.0; Illustrator's
 * Object › Repeat): copies of shapes laid out live, radial, in a grid or
 * mirrored.
 *
 * A repeat is a group (`VectorGroupInfo.repeat`) whose own shapes are the
 * sources. The copies are real shapes in the same group, marked
 * `repeatCopy`, so everything that draws, exports or hit-tests a shape takes
 * them with no change; an older version of the app opens them as plain
 * shapes where they were. `settleRepeats` makes them again from the sources
 * after every change, in the same undo step (as `settleBlends` does), so a
 * repeat stays live: edit a source, change the options, and the copies
 * follow.
 *
 * File format (approved 2026-12-27 for all of Phase 3, additive): the group
 * field `repeat`, the shape mark `repeatCopy`, and one effect kind on each
 * source (`{ kind: 'repeat', frame }`). Absent = no repeat, so every saved
 * drawing looks as before.
 *
 * The layout lives in the repeat's own space; each source carries the map
 * from that space to the page (`frame`, an effect, so moving, turning or
 * resizing the source composes into it, as Puppet Warp's pins do). A copy is
 * the source through F·T·F⁻¹, T the instance's map in repeat space:
 *
 *   radial  T_k = rotation by k·360°/count about c, c straight below the
 *           sources' box centre by `radius` (the original sits at the top
 *           of the circle, Illustrator's default);
 *   grid    T_ij = translation by (i·(w + gapX), j·(h + gapY)), w × h the
 *           sources' box;
 *   mirror  one copy reflected across a line `offset` past the box's right
 *           edge, through its middle, tilted by `angle` degrees.
 *
 * So the whole repeat moves exactly with its sources, and copies keep each
 * source's paint, effects and opacity. Within an instance the copies keep
 * the sources' stacking; instance after instance goes on top.
 *
 * Pure: specs and trees in, specs and trees out.
 */
import { affinePathSpec, composeAffine, flattenSubpath, type Affine, type PathSpec, type Pt } from '../stroke/bezier-path';
import { geometryOf } from './live-corners';
import type { VectorGroupInfo, VectorNode } from './vector-tree';

export type RepeatKind = 'radial' | 'grid' | 'mirror';

export interface RepeatOptions {
  kind: RepeatKind;
  /** Radial: instances round the circle, the original included (2–64). */
  count: number;
  /** Radial: repeat-space px from the sources' box centre to the circle's centre. */
  radius: number;
  /** Grid: columns and rows (1–32 each, at least 2 instances, at most 256). */
  cols: number;
  rows: number;
  /** Grid: repeat-space px between neighbouring instances' boxes. */
  gapX: number;
  gapY: number;
  /** Mirror: the axis, this far past the sources' box right edge. */
  offset: number;
  /** Mirror: the axis' tilt from upright, degrees. */
  angle: number;
}

/** On a source: the map from repeat space to the page. */
export interface RepeatEffect {
  kind: 'repeat';
  frame: Affine;
}

/** On a copy: the repeat group it belongs to. */
export interface RepeatCopyMark {
  repeat: string;
}

export const MAX_RADIAL = 64;
export const MAX_GRID_SIDE = 32;
export const MAX_INSTANCES = 256;

export const DEFAULT_REPEAT: RepeatOptions = { kind: 'radial', count: 8, radius: 100, cols: 3, rows: 3, gapX: 20, gapY: 20, offset: 20, angle: 0 };

const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const int = (v: unknown, lo: number, hi: number, dflt: number) => Math.max(lo, Math.min(hi, Math.round(fin(v) ? v : dflt)));
const num = (v: unknown, lo: number, hi: number, dflt: number) => Math.max(lo, Math.min(hi, fin(v) ? v : dflt));

/** The repeat options a group carries, cleaned (null when it is no repeat). */
export function repeatOf(group: VectorGroupInfo | undefined): RepeatOptions | null {
  const r = group?.repeat;
  if (!r || typeof r !== 'object') return null;
  const kind: RepeatKind = r.kind === 'grid' || r.kind === 'mirror' ? r.kind : 'radial';
  const cols = int(r.cols, 1, MAX_GRID_SIDE, DEFAULT_REPEAT.cols);
  let rows = int(r.rows, 1, MAX_GRID_SIDE, DEFAULT_REPEAT.rows);
  while (cols * rows > MAX_INSTANCES) rows--;
  return {
    kind,
    count: int(r.count, 2, MAX_RADIAL, DEFAULT_REPEAT.count),
    radius: num(r.radius, 0, 1e6, DEFAULT_REPEAT.radius),
    cols,
    rows: cols * rows < 2 ? 2 : rows,
    gapX: num(r.gapX, -1e6, 1e6, DEFAULT_REPEAT.gapX),
    gapY: num(r.gapY, -1e6, 1e6, DEFAULT_REPEAT.gapY),
    offset: num(r.offset, -1e6, 1e6, DEFAULT_REPEAT.offset),
    angle: num(r.angle, -360, 360, DEFAULT_REPEAT.angle),
  };
}

export const isRepeatCopy = (s: PathSpec | undefined): boolean => !!s?.repeatCopy;

function validFrame(f: Affine | undefined): f is Affine {
  return !!f && [f.a, f.b, f.c, f.d, f.e, f.f].every(fin) && Math.abs(f.a * f.d - f.b * f.c) > 1e-9;
}

/** A source's repeat frame, if it has one. */
export function repeatFrameOf(spec: PathSpec): Affine | null {
  for (const e of spec.effects ?? []) if (e.kind === 'repeat' && validFrame(e.frame)) return e.frame;
  return null;
}

/** The shape without its repeat frame (the same object when it has none). */
export function withoutRepeatFrame(spec: PathSpec): PathSpec {
  if (!spec.effects?.some((e) => e.kind === 'repeat')) return spec;
  const rest = spec.effects.filter((e) => e.kind !== 'repeat');
  const { effects: _e, ...out } = spec;
  void _e;
  return rest.length ? { ...out, effects: rest } : out;
}

/** The shape as a source in the page's own space (frame = identity). */
export function withRepeatFrame(spec: PathSpec, frame: Affine = IDENTITY): PathSpec {
  const rest = (spec.effects ?? []).filter((e) => e.kind !== 'repeat');
  return { ...spec, effects: [...rest, { kind: 'repeat', frame: { ...frame } }] };
}

function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The sources' outline box in repeat space (`inv` maps the page there). */
export function sourceBox(sources: readonly PathSpec[], inv: Affine): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of sources) {
    const local = affinePathSpec(withoutRepeatFrame(s), inv);
    for (const sub of geometryOf(local)) {
      for (const p of flattenSubpath(sub, 2)) {
        if (p.x < x0) x0 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.x > x1) x1 = p.x;
        if (p.y > y1) y1 = p.y;
      }
    }
  }
  return x1 >= x0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

const rotation = (a: number, c: Pt): Affine => {
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { a: cos, b: sin, c: -sin, d: cos, e: c.x - cos * c.x + sin * c.y, f: c.y - sin * c.x - cos * c.y };
};
/** Reflection across the line through `p` at angle φ from the x-axis. */
const reflection = (phi: number, p: Pt): Affine => {
  const c = Math.cos(2 * phi);
  const s = Math.sin(2 * phi);
  return { a: c, b: s, c: s, d: -c, e: p.x - c * p.x - s * p.y, f: p.y - s * p.x + c * p.y };
};

/** Where the radial repeat turns about, in repeat space. */
export function radialCentre(o: RepeatOptions, box: Box): Pt {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 + o.radius };
}

/** The mirror axis in repeat space: a point on it and its direction. */
export function mirrorAxis(o: RepeatOptions, box: Box): { p: Pt; phi: number } {
  return { p: { x: box.x + box.width + o.offset, y: box.y + box.height / 2 }, phi: Math.PI / 2 + (o.angle * Math.PI) / 180 };
}

/** Each copy's map in repeat space, in stacking order (the original, the
 *  identity, is not in the list). */
export function instanceMaps(o: RepeatOptions, box: Box): Affine[] {
  if (o.kind === 'radial') {
    const c = radialCentre(o, box);
    const out: Affine[] = [];
    for (let k = 1; k < o.count; k++) out.push(rotation((k / o.count) * Math.PI * 2, c));
    return out;
  }
  if (o.kind === 'grid') {
    const out: Affine[] = [];
    for (let j = 0; j < o.rows; j++)
      for (let i = 0; i < o.cols; i++) if (i || j) out.push({ ...IDENTITY, e: i * (box.width + o.gapX), f: j * (box.height + o.gapY) });
    return out;
  }
  const ax = mirrorAxis(o, box);
  return [reflection(ax.phi, ax.p)];
}

/** The copies of `sources` for one repeat: per instance, one per source. */
export function repeatCopies(sources: readonly PathSpec[], o: RepeatOptions): PathSpec[][] {
  if (!sources.length) return [];
  const ref = sources.map(repeatFrameOf).find((f): f is Affine => !!f) ?? IDENTITY;
  const box = sourceBox(sources, invert(ref));
  if (!box) return [];
  return instanceMaps(o, box).map((t) =>
    sources.map((s) => {
      const f = repeatFrameOf(s) ?? ref;
      const m = composeAffine(f, composeAffine(t, invert(f)));
      // A copy is no blend step, and no connector: those would be made or
      // routed again by their own passes, back onto the originals.
      const { id: _id, blendStep: _b, connector: _c, labelFor: _l, glue: _g, ...copy } = withoutRepeatFrame(affinePathSpec(s, m));
      void _id, _b, _c, _l, _g;
      return copy as PathSpec;
    }),
  );
}

const copyId = (groupId: string, k: number, j: number) => `${groupId}~r${k}~${j}`;

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Make every repeat's copies again from its sources (see the module
 * comment). A repeat group's children become its own items (shapes and
 * groups), then the copies, instance by instance. A repeat inside a repeat is
 * settled first, so the outer one copies the inner one's copies too. Copies
 * whose group is no longer a repeat (ungrouped elsewhere) stay as plain
 * shapes. Returns the same objects when nothing changed.
 */
export function settleRepeats(tree: readonly VectorNode[] | undefined, paths: readonly PathSpec[]): { tree: VectorNode[] | undefined; paths: PathSpec[] } {
  const same = { tree: tree as VectorNode[] | undefined, paths: paths as PathSpec[] };
  if (!tree?.length) return same;
  const repeats = new Set<string>();
  const findRepeats = (ns: readonly VectorNode[]) => {
    for (const n of ns) if (n.kind === 'group') {
      if (repeatOf(n.group)) repeats.add(n.group.id);
      findRepeats(n.children);
    }
  };
  findRepeats(tree);
  if (!repeats.size && !paths.some((p) => p.repeatCopy)) return same;
  const byId = new Map<string, PathSpec>();
  for (const p of paths) if (p.id) byId.set(p.id, p);
  const made = new Map<string, PathSpec>();

  const shapesIn = (ns: readonly VectorNode[], out: PathSpec[] = []): PathSpec[] => {
    for (const n of ns) {
      if (n.kind === 'shape') {
        const p = made.get(n.id) ?? byId.get(n.id);
        if (p) out.push(p);
      } else shapesIn(n.children, out);
    }
    return out;
  };
  const rebuild = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n) => {
      if (n.kind === 'shape') return n;
      const o = repeatOf(n.group);
      // Inner repeats first: this one copies what they made.
      const own = rebuild(n.children.filter((c) => !(c.kind === 'shape' && byId.get(c.id)?.repeatCopy?.repeat === n.group.id)));
      if (!o) return { kind: 'group', group: n.group, children: own };
      const sources = shapesIn(own);
      const kids: VectorNode[] = [...own];
      repeatCopies(sources, o).forEach((inst, k) =>
        inst.forEach((c, j) => {
          const id = copyId(n.group.id, k + 1, j);
          made.set(id, { ...c, id, repeatCopy: { repeat: n.group.id } });
          kids.push({ kind: 'shape', id });
        }),
      );
      return { kind: 'group', group: n.group, children: kids };
    });
  const nextTree = rebuild(tree);
  const ids: string[] = [];
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns) {
      if (n.kind === 'shape') ids.push(n.id);
      else walk(n.children);
    }
  };
  walk(nextTree);
  const nextPaths: PathSpec[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const m = made.get(id);
    if (m) {
      const old = byId.get(id);
      nextPaths.push(old && sameJson(old, m) ? old : m);
      continue;
    }
    const p = byId.get(id);
    if (!p) continue;
    if (p.repeatCopy && !repeats.has(p.repeatCopy.repeat)) {
      // Its repeat is gone (ungrouped): a plain shape where it was.
      const { repeatCopy: _r, ...plain } = p;
      void _r;
      nextPaths.push(plain);
      continue;
    }
    if (p.repeatCopy) continue; // an old copy this pass did not make
    nextPaths.push(p);
  }
  for (const p of paths) if (!p.id || !seen.has(p.id)) if (!p.repeatCopy) nextPaths.push(p);
  const changed = nextPaths.length !== paths.length || nextPaths.some((p, i) => p !== paths[i]) || !sameJson(nextTree, tree);
  return changed ? { tree: nextTree, paths: nextPaths } : same;
}

const stripGroup = (tree: readonly VectorNode[], groupId: string): VectorNode[] =>
  tree.map(function strip(n: VectorNode): VectorNode {
    if (n.kind === 'shape') return n;
    const group = n.group.id === groupId ? (({ repeat: _r, ...g }) => (void _r, g))(n.group) : n.group;
    return { kind: 'group', group, children: n.children.map(strip) };
  });

const idsUnder = (tree: readonly VectorNode[], groupId: string): Set<string> => {
  const out = new Set<string>();
  const walk = (ns: readonly VectorNode[], inside: boolean) => {
    for (const n of ns) {
      if (n.kind === 'shape') {
        if (inside) out.add(n.id);
      } else walk(n.children, inside || n.group.id === groupId);
    }
  };
  walk(tree, false);
  return out;
};

/** Expand: the copies become plain shapes and the group a plain group. */
export function expandRepeat(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const under = idsUnder(tree, groupId);
  const nextPaths = paths.map((p) => {
    if (!p.id || !under.has(p.id)) return p;
    if (p.repeatCopy?.repeat === groupId) {
      const { repeatCopy: _r, ...plain } = p;
      void _r;
      return plain as PathSpec;
    }
    return withoutRepeatFrame(p);
  });
  return { tree: stripGroup(tree, groupId), paths: nextPaths };
}

/** Release: the copies go; the sources stay, still grouped, as plain shapes. */
export function releaseRepeat(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const under = idsUnder(tree, groupId);
  const nextPaths = paths.filter((p) => p.repeatCopy?.repeat !== groupId).map((p) => (p.id && under.has(p.id) ? withoutRepeatFrame(p) : p));
  return { tree: stripGroup(tree, groupId), paths: nextPaths };
}
