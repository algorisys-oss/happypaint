/**
 * live-paint — Live Paint (vector Phase 3 part 7, v0.269.0; Illustrator's
 * Live Paint): colour the areas that lines enclose, as if every area were a
 * shape, while the lines stay ordinary, editable lines.
 *
 * A Live Paint group is a group (`VectorGroupInfo.livePaint`) whose own
 * shapes are the lines. Every coloured area is a real shape in the group,
 * behind the lines, marked `livePaintFace`, so everything that draws,
 * exports or hit-tests a shape takes it with no change; an older version of
 * the app opens it as a plain filled shape where it was. `settleLivePaint`
 * makes the areas again from the lines after every change, in the same undo
 * step (as `settleRepeats` does), so the colour follows a line you move.
 *
 * File format (approved 2026-12-27 for all of Phase 3, additive): the group
 * field `livePaint` and the shape mark `livePaintFace`. Absent = no Live
 * Paint, so every saved drawing looks as before.
 *
 * **The areas.** The lines' centrelines make a planar map
 * (`planar-faces.ts`): split where they cross, open ends bridged to a line
 * within `gap` px (Illustrator's Gap Detection), loose ends pruned, and the
 * faces traced. A coloured area reaches 0.5 px past the middle of the lines
 * round it (a sweep of its outline), so no paper shows between the colour
 * and the ink.
 *
 * **Keeping the colour.** An area remembers nothing but its shape. When the
 * lines change, each new area takes the paint of the old coloured area that
 * holds its inner point (the point deepest inside it), the smallest one if
 * several do. So an area a new line splits keeps its colour on both sides,
 * two areas joined by deleting the line between them take one colour, and a
 * group moved whole keeps every colour. An area no old one holds is
 * uncoloured.
 *
 * Pure: specs and trees in, specs and trees out (with a cache of the last
 * areas per group, keyed by the lines, so a change to anything else costs
 * nothing).
 */
import type { PathFillStyle, PathSpec, Pt } from '../stroke/bezier-path';
import { geometryOf } from './live-corners';
import { sweep } from './offset';
import { area, clipMultiPolys, multiPolyToSubpaths, pointInRegion, specArea, subpathPoints, type MultiPoly, type Ring } from './pathfinder';
import { planarFaces } from './planar-faces';
import { groupItems, newVectorId, type VectorGroupInfo, type VectorNode } from './vector-tree';

export interface LivePaintOptions {
  /** Line ends closer than this (document px) still close an area (0–20). */
  gap: number;
}

export const DEFAULT_LIVE_PAINT: LivePaintOptions = { gap: 2 };
export const LIVE_GAP_MAX = 20;

/** The mark on a coloured area: the Live Paint group it belongs to. */
export interface LivePaintFaceMark {
  group: string;
}

/** Areas smaller than this (px²) are float noise or a sliver, not an area. */
const MIN_FACE_AREA = 2;

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** The Live Paint options a group carries, cleaned (null when it is none). */
export function livePaintOf(group: VectorGroupInfo | undefined): LivePaintOptions | null {
  const o = group?.livePaint;
  if (!o || typeof o !== 'object') return null;
  return { gap: Math.max(0, Math.min(LIVE_GAP_MAX, fin(o.gap) ? o.gap : DEFAULT_LIVE_PAINT.gap)) };
}


/** One enclosed area: its region (one polygon, with any holes), its box,
 *  and the point deepest inside it (worked out the first time it is read). */
export interface LiveFace {
  region: MultiPoly;
  box: { x0: number; y0: number; x1: number; y1: number };
  readonly inner: Pt;
}

/** Drop points that stray under `tol` from the line through their neighbours (Douglas–Peucker). */
function simplifyPts(pts: readonly Pt[], tol: number): Pt[] {
  if (pts.length < 3) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const p = pts[a];
    const q = pts[b];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let best = tol;
    for (let i = a + 1; i < b; i++) {
      const r = pts[i];
      const d = len < 1e-9 ? Math.hypot(r.x - p.x, r.y - p.y) : Math.abs(dx * (p.y - r.y) - dy * (p.x - r.x)) / len;
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** The lines of some shapes as polylines (every subpath, open or closed). */
function polylines(specs: readonly PathSpec[]): { pts: Pt[]; closed: boolean }[] {
  const out: { pts: Pt[]; closed: boolean }[] = [];
  for (const s of specs) {
    if (s.hidden) continue;
    for (const sub of geometryOf(s)) {
      const { pts, closed } = subpathPoints(sub);
      if (!pts.length) continue;
      if (closed && pts.length > 2) {
        // Simplify as a loop: split at the far point so both halves keep an end.
        let far = 0;
        let d = -1;
        for (let i = 1; i < pts.length; i++) {
          const e = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
          if (e > d) {
            d = e;
            far = i;
          }
        }
        const a = simplifyPts(pts.slice(0, far + 1), 0.15);
        const b = simplifyPts([...pts.slice(far), pts[0]], 0.15);
        out.push({ pts: [...a, ...b.slice(1, -1)], closed: true });
      } else out.push({ pts: simplifyPts(pts, 0.15), closed });
    }
  }
  return out;
}

const ringBox = (ring: Ring) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
};

/** Distance from (x, y) to the nearest edge of the region. */
function edgeDistance(region: MultiPoly, x: number, y: number): number {
  let best = Infinity;
  for (const poly of region)
    for (const ring of poly)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[j];
        const [bx, by] = ring[i];
        const dx = bx - ax;
        const dy = by - ay;
        const l2 = dx * dx + dy * dy;
        const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
        if (d < best) best = d;
      }
  return best;
}

/**
 * The point deepest inside a region (near enough: the best of a 9 × 9 grid
 * over its box, then of a finer grid round that). Null for a region so thin
 * no grid point lands in it.
 */
export function innerPoint(region: MultiPoly): Pt | null {
  const outer = region[0]?.[0];
  if (!outer?.length) return null;
  const b = ringBox(outer);
  let best: Pt | null = null;
  let bestD = -1;
  const scan = (x0: number, y0: number, w: number, h: number, n: number) => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = x0 + ((i + 0.5) / n) * w;
        const y = y0 + ((j + 0.5) / n) * h;
        if (!pointInRegion(region, x, y)) continue;
        const d = edgeDistance(region, x, y);
        if (d > bestD) {
          bestD = d;
          best = { x, y };
        }
      }
  };
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  scan(b.x0, b.y0, w, h, 9);
  if (!best) scan(b.x0, b.y0, w, h, 33);
  if (!best) return null;
  const c: Pt = best;
  scan(c.x - w / 9, c.y - h / 9, (2 * w) / 9, (2 * h) / 9, 7);
  return best;
}

/** The last areas worked out for some lines, so an unchanged set costs nothing. */
const faceCache = new Map<string, LiveFace[] | null>();
const FACE_CACHE_MAX = 32;

const linesKey = (lines: readonly PathSpec[], gap: number): string =>
  JSON.stringify([gap, lines.filter((s) => !s.hidden).map((s) => [s.subpaths, s.effects ?? null])]);

/**
 * The areas the lines enclose (see the module comment), or null when the
 * clipping could not be computed. Cached on the lines' geometry and the gap.
 */
export function liveFaces(lines: readonly PathSpec[], gap: number): LiveFace[] | null {
  const key = linesKey(lines, gap);
  if (faceCache.has(key)) return faceCache.get(key)!;
  const faces = computeFaces(lines, gap);
  if (faceCache.size >= FACE_CACHE_MAX) faceCache.delete(faceCache.keys().next().value!);
  faceCache.set(key, faces);
  return faces;
}

function computeFaces(lines: readonly PathSpec[], gap: number): LiveFace[] | null {
  const ls = polylines(lines);
  if (!ls.length) return [];
  const faces: LiveFace[] = [];
  for (const f of planarFaces(ls, gap, MIN_FACE_AREA)) {
    const region: MultiPoly = [f.rings];
    const outer = f.rings[0];
    let inner: Pt | null = null;
    faces.push({
      region,
      box: ringBox(outer),
      get inner() {
        // Thin enough that no grid point lands in it: its vertices' mean.
        inner ??= innerPoint(region) ?? { x: outer.reduce((a, p) => a + p[0], 0) / outer.length, y: outer.reduce((a, p) => a + p[1], 0) / outer.length };
        return inner;
      },
    });
  }
  return faces;
}

/** The area holding (x, y), or null. */
export function faceAt(faces: readonly LiveFace[], x: number, y: number): LiveFace | null {
  for (const f of faces) if (x >= f.box.x0 && x <= f.box.x1 && y >= f.box.y0 && y <= f.box.y1 && pointInRegion(f.region, x, y)) return f;
  return null;
}

/** How far an area reaches past the middle of the lines round it (px). */
const FACE_OVERLAP = 0.5;

/** An area grown under its lines (see the module comment), or the area itself when that fails. */
export function grownFace(face: LiveFace, gap: number): MultiPoly | null {
  void gap;
  const rings = face.region[0];
  const s = sweep(
    rings.map((ring) => ({ pts: ring.map(([x, y]) => ({ x, y })), closed: true })),
    FACE_OVERLAP,
  );
  if (!s) return face.region;
  const u = clipMultiPolys('union', [face.region, s]);
  return u.failed ? face.region : u.result.filter((p) => p[0]?.length >= 3);
}

/** The paint an area shape carries: what a new area copies from the one it came from. */
type FacePaint = Pick<PathSpec, 'fill' | 'opacity' | 'blend'>;

const paintOf = (s: PathSpec): FacePaint => {
  const out: FacePaint = {};
  if (s.fill) out.fill = JSON.parse(JSON.stringify(s.fill)) as PathFillStyle;
  if (s.opacity !== undefined) out.opacity = s.opacity;
  if (s.blend !== undefined) out.blend = s.blend;
  return out;
};

function faceSpec(id: string, group: string, face: LiveFace, gap: number, paint: FacePaint): PathSpec | null {
  const grown = grownFace(face, gap);
  if (!grown?.length) return null;
  const subpaths = multiPolyToSubpaths(grown);
  if (!subpaths.length) return null;
  return { id, subpaths, ...paint, livePaintFace: { group } };
}

/** The old coloured area holding `p` (the smallest, if several do), or null. */
function holder(old: readonly { spec: PathSpec; region: MultiPoly; size: number }[], p: Pt) {
  let best: (typeof old)[number] | null = null;
  for (const o of old) if (pointInRegion(o.region, p.x, p.y) && (!best || o.size < best.size)) best = o;
  return best;
}

/** Every shape id under a group, at any depth. */
function idsUnder(n: Extract<VectorNode, { kind: 'group' }>): string[] {
  const out: string[] = [];
  const walk = (ns: readonly VectorNode[]) => {
    for (const c of ns) {
      if (c.kind === 'shape') out.push(c.id);
      else walk(c.children);
    }
  };
  walk(n.children);
  return out;
}

/** A group's lines and its coloured areas. */
function partsOf(n: Extract<VectorNode, { kind: 'group' }>, byId: ReadonlyMap<string, PathSpec>) {
  const lines: PathSpec[] = [];
  const faces: PathSpec[] = [];
  for (const id of idsUnder(n)) {
    const p = byId.get(id);
    if (!p) continue;
    if (p.livePaintFace) {
      if (p.livePaintFace.group === n.group.id) faces.push(p);
    } else lines.push(p);
  }
  return { lines, faces };
}

/** Group children without this group's areas (at any depth), areas first. */
function withFaces(n: Extract<VectorNode, { kind: 'group' }>, faceIds: readonly string[], isFace: (id: string) => boolean): VectorNode {
  const strip = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.flatMap((c): VectorNode[] => {
      if (c.kind === 'shape') return isFace(c.id) ? [] : [c];
      const kids = strip(c.children);
      return kids.length ? [{ kind: 'group', group: c.group, children: kids }] : [];
    });
  return { kind: 'group', group: n.group, children: [...faceIds.map((id): VectorNode => ({ kind: 'shape', id })), ...strip(n.children)] };
}

/** The ids, in order, of a tree's shapes. */
function treeIds(tree: readonly VectorNode[]): string[] {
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

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Per group: the lines its areas were last made from, and the outlines made
 * for them. A group whose lines are the same and whose every area is one of
 * those outlines is settled already (recolouring an area costs nothing).
 */
const settled = new Map<string, { lines: string; made: Set<string> }>();

const geomKey = (f: PathSpec) => JSON.stringify(f.subpaths);

function noteMade(group: string, lines: string, faces: readonly PathSpec[], reset: boolean): void {
  let e = settled.get(group);
  if (!e || reset || e.lines !== lines) {
    e = { lines, made: new Set() };
    settled.delete(group);
    settled.set(group, e);
    if (settled.size > 256) settled.delete(settled.keys().next().value!);
  }
  for (const f of faces) e.made.add(geomKey(f));
}

const isSettled = (group: string, lines: string, faces: readonly PathSpec[]): boolean => {
  const e = settled.get(group);
  return !!e && e.lines === lines && faces.every((f) => e.made.has(geomKey(f)));
};

/**
 * Make every Live Paint group's areas again from its lines (see the module
 * comment); an area whose group is gone becomes a plain shape. Returns the
 * same tree and list when nothing changed.
 */
export function settleLivePaint(
  tree: VectorNode[] | undefined,
  paths: PathSpec[],
): { tree: VectorNode[] | undefined; paths: PathSpec[] } {
  const same = { tree, paths };
  const groups = new Map<string, LivePaintOptions>();
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns)
      if (n.kind === 'group') {
        const o = livePaintOf(n.group);
        if (o) groups.set(n.group.id, o);
        walk(n.children);
      }
  };
  if (tree) walk(tree);
  const stray = paths.some((p) => p.livePaintFace && !groups.has(p.livePaintFace.group));
  if (!groups.size && !stray) return same;
  const byId = new Map<string, PathSpec>();
  for (const p of paths) if (p.id) byId.set(p.id, p);
  const made = new Map<string, PathSpec>();
  const gone = new Set<string>();
  let changed = false;

  const rebuild = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n): VectorNode => {
      if (n.kind === 'shape') return n;
      const inner: VectorNode = { kind: 'group', group: n.group, children: rebuild(n.children) };
      const o = groups.get(n.group.id);
      if (!o || inner.kind !== 'group') return inner;
      const { lines, faces: old } = partsOf(inner, byId);
      const lk = linesKey(lines, o.gap);
      if (isSettled(n.group.id, lk, old)) return inner;
      const faces = old.length ? liveFaces(lines, o.gap) : [];
      if (!faces) return inner; // could not compute: keep what is there
      const olds = old.map((spec) => {
        const region = specArea(spec);
        const b = region.flatMap((poly) => poly[0] ?? []).reduce((m, [x, y]) => ({ x0: Math.min(m.x0, x), y0: Math.min(m.y0, y), x1: Math.max(m.x1, x), y1: Math.max(m.y1, y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
        return { spec, region, size: area(region), b };
      });
      // Only an area overlapping an old coloured one can take its colour.
      const overlaps = (f: LiveFace) => olds.some((o) => f.box.x0 <= o.b.x1 && f.box.x1 >= o.b.x0 && f.box.y0 <= o.b.y1 && f.box.y1 >= o.b.y0);
      const claimed = new Map<string, number>();
      const next: PathSpec[] = [];
      for (const f of faces) {
        const h = overlaps(f) ? holder(olds, f.inner) : null;
        if (!h) continue;
        const k = claimed.get(h.spec.id!) ?? 0;
        claimed.set(h.spec.id!, k + 1);
        let id = k === 0 ? h.spec.id! : `${h.spec.id!}~${k}`;
        while (k > 0 && (byId.has(id) || made.has(id))) id = `${id}~`;
        const spec = faceSpec(id, n.group.id, f, o.gap, paintOf(h.spec));
        if (spec) next.push(spec);
      }
      for (const s of old) gone.add(s.id!);
      for (const s of next) {
        gone.delete(s.id!);
        const was = byId.get(s.id!);
        made.set(s.id!, was && sameJson(was, s) ? was : s);
      }
      const result = withFaces(inner, next.map((s) => s.id!), (id) => byId.get(id)?.livePaintFace?.group === n.group.id || made.has(id));
      noteMade(n.group.id, lk, next, true);
      return result;
    });

  const nextTree = tree ? rebuild(tree) : tree;
  const nextPaths: PathSpec[] = [];
  const seen = new Set<string>();
  for (const id of nextTree ? treeIds(nextTree) : []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const m = made.get(id);
    if (m) {
      nextPaths.push(m);
      continue;
    }
    if (gone.has(id)) continue;
    const p = byId.get(id);
    if (p) nextPaths.push(p);
  }
  for (const p of paths) if (!p.id || !seen.has(p.id)) if (!gone.has(p.id ?? '')) nextPaths.push(p);
  // An area whose group is gone: a plain shape where it was.
  for (let i = 0; i < nextPaths.length; i++) {
    const p = nextPaths[i];
    if (p.livePaintFace && !groups.has(p.livePaintFace.group)) {
      const { livePaintFace: _m, ...plain } = p;
      void _m;
      nextPaths[i] = plain;
    }
  }
  changed = nextPaths.length !== paths.length || nextPaths.some((p, i) => p !== paths[i]) || !sameJson(nextTree, tree);
  return changed ? { tree: nextTree, paths: nextPaths } : same;
}

/** A group node by id, or null. */
function findGroup(tree: readonly VectorNode[], id: string): Extract<VectorNode, { kind: 'group' }> | null {
  for (const n of tree) {
    if (n.kind !== 'group') continue;
    if (n.group.id === id) return n;
    const g = findGroup(n.children, id);
    if (g) return g;
  }
  return null;
}

/**
 * The Live Paint group with an area at (x, y), innermost first, and that
 * area; null when no Live Paint group has one there.
 */
export function livePaintAt(
  tree: readonly VectorNode[] | undefined,
  paths: readonly PathSpec[],
  x: number,
  y: number,
): { group: string; face: LiveFace } | null {
  if (!tree) return null;
  const byId = new Map<string, PathSpec>();
  for (const p of paths) if (p.id) byId.set(p.id, p);
  const visit = (ns: readonly VectorNode[]): { group: string; face: LiveFace } | null => {
    for (let i = ns.length - 1; i >= 0; i--) {
      const n = ns[i];
      if (n.kind !== 'group' || n.group.hidden) continue;
      const deeper = visit(n.children);
      if (deeper) return deeper;
      const o = livePaintOf(n.group);
      if (!o) continue;
      const faces = liveFaces(partsOf(n, byId).lines, o.gap);
      const f = faces && faceAt(faces, x, y);
      if (f) return { group: n.group.id, face: f };
    }
    return null;
  };
  return visit(tree);
}

/**
 * Colour the area of group `groupId` at (x, y) with `paint` (its fill, and
 * opacity / blend when given), or take the colour out of it (`paint` null).
 * Returns the new tree and list, or null when there is no area there or
 * nothing would change.
 */
export function paintLiveFace(
  tree: readonly VectorNode[],
  paths: readonly PathSpec[],
  groupId: string,
  x: number,
  y: number,
  paint: { fill: PathFillStyle; opacity?: number } | null,
  fresh: () => string = newVectorId,
): { tree: VectorNode[]; paths: PathSpec[] } | null {
  const n = findGroup(tree, groupId);
  const o = livePaintOf(n?.group);
  if (!n || !o) return null;
  const byId = new Map<string, PathSpec>();
  for (const p of paths) if (p.id) byId.set(p.id, p);
  const { lines, faces: old } = partsOf(n, byId);
  const faces = liveFaces(lines, o.gap);
  const f = faces && faceAt(faces, x, y);
  if (!f) return null;
  const h = holder(
    old.map((spec) => {
      const region = specArea(spec);
      return { spec, region, size: area(region) };
    }),
    f.inner,
  );
  const replaceIn = (ns: readonly VectorNode[], fn: (g: Extract<VectorNode, { kind: 'group' }>) => VectorNode): VectorNode[] =>
    ns.map((c) => (c.kind !== 'group' ? c : c.group.id === groupId ? fn(c) : { kind: 'group', group: c.group, children: replaceIn(c.children, fn) }));
  if (!paint) {
    if (!h) return null;
    const id = h.spec.id!;
    const drop = (ns: readonly VectorNode[]): VectorNode[] =>
      ns.flatMap((c): VectorNode[] => (c.kind === 'shape' ? (c.id === id ? [] : [c]) : [{ kind: 'group', group: c.group, children: drop(c.children) }]));
    return { tree: drop(tree), paths: paths.filter((p) => p.id !== id) };
  }
  const look: FacePaint = { fill: JSON.parse(JSON.stringify(paint.fill)) as PathFillStyle };
  if (paint.opacity !== undefined && paint.opacity < 1) look.opacity = paint.opacity;
  if (h) {
    const was = h.spec;
    const nextSpec: PathSpec = { ...was, fill: look.fill };
    if (look.opacity !== undefined) nextSpec.opacity = look.opacity;
    else delete nextSpec.opacity;
    if (sameJson(nextSpec, was)) return null;
    return { tree: [...tree], paths: paths.map((p) => (p === was ? nextSpec : p)) };
  }
  let id = fresh();
  while (byId.has(id)) id = fresh();
  const spec = faceSpec(id, groupId, f, o.gap, look);
  if (!spec) return null;
  const lk = linesKey(lines, o.gap);
  if (isSettled(groupId, lk, old)) noteMade(groupId, lk, [spec], false);
  const nextTree = replaceIn(tree, (g) => ({ kind: 'group', group: g.group, children: [{ kind: 'shape', id }, ...g.children] }));
  // The list in tree order: the new area goes before the group's first shape.
  const first = idsUnder(n)[0];
  const at = first ? paths.findIndex((p) => p.id === first) : -1;
  const nextPaths = [...paths];
  nextPaths.splice(at < 0 ? nextPaths.length : at, 0, spec);
  return { tree: nextTree, paths: nextPaths };
}

/**
 * Make the shapes with these ids a Live Paint group (Illustrator's Object ›
 * Live Paint › Make). Areas made from shapes that were themselves areas of
 * another group stay areas of nothing (they become lines). Null when there
 * are no shapes.
 */
export function makeLivePaint(
  tree: readonly VectorNode[],
  ids: ReadonlySet<string>,
  name: string,
  options: Partial<LivePaintOptions> = {},
): { tree: VectorNode[]; groupId: string } | null {
  if (!ids.size) return null;
  return groupItems(tree, ids, { name, livePaint: { ...DEFAULT_LIVE_PAINT, ...options } });
}

const stripGroup = (tree: readonly VectorNode[], groupId: string): VectorNode[] =>
  tree.map(function strip(n: VectorNode): VectorNode {
    if (n.kind === 'shape') return n;
    const group = n.group.id === groupId ? (({ livePaint: _l, ...g }) => (void _l, g))(n.group) : n.group;
    return { kind: 'group', group, children: n.children.map(strip) };
  });

/** Expand: the areas become plain filled shapes and the group a plain group. */
export function expandLivePaint(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  return {
    tree: stripGroup(tree, groupId),
    paths: paths.map((p) => {
      if (p.livePaintFace?.group !== groupId) return p;
      const { livePaintFace: _m, ...plain } = p;
      void _m;
      return plain;
    }),
  };
}

/** Release: the colour goes, the lines stay grouped as a plain group. */
export function releaseLivePaint(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const ids = new Set(paths.filter((p) => p.livePaintFace?.group === groupId).map((p) => p.id!));
  const drop = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.flatMap((c): VectorNode[] => (c.kind === 'shape' ? (ids.has(c.id) ? [] : [c]) : [{ kind: 'group', group: c.group, children: drop(c.children) }]));
  return { tree: drop(stripGroup(tree, groupId)), paths: paths.filter((p) => !p.id || !ids.has(p.id)) };
}

/** Number of coloured areas a group has (for the Properties panel). */
export function livePaintFaceCount(paths: readonly PathSpec[], groupId: string): number {
  return paths.filter((p) => p.livePaintFace?.group === groupId).length;
}
