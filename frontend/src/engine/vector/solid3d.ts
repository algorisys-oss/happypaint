/**
 * solid3d — 3D Extrude and Revolve (vector Phase 3 part 9, v0.271.0;
 * Illustrator's Effect › 3D › Extrude & Bevel and Revolve, classic vector
 * render).
 *
 * A solid is a group (`VectorGroupInfo.solid3d`) whose own shapes are the
 * profile. The faces of the solid are real shapes in the same group, marked
 * `solidFace`, so everything that draws, exports or hit-tests a shape takes
 * them with no change; an older version of the app opens them as plain
 * shapes where they were (and draws the flat profile too). The profile
 * itself is not drawn (`clipInfo` lists it in `profileIds`), but stays the
 * editable source: `settleSolids` makes the faces again from it after every
 * change, in the same undo step, so edit the profile, move it, or change
 * the options, and the solid follows.
 *
 * File format (approved 2026-12-27 for all of Phase 3, additive): the group
 * field `solid3d` and the shape mark `solidFace`. Absent = no solid, so every
 * saved drawing looks as before.
 *
 * Geometry (orthographic, so a flat face is an affine image of the plane it
 * lies in and caps keep their exact curves):
 *
 *   profile point (x, y) → 3D (x − cx, y − cy, z), y down, z toward you
 *   extrude  each closed outline: a front cap at z = +depth/2 and a back cap
 *            at −depth/2 (the profile through an affine map), and a side
 *            quad per flattened edge; an open line makes a ribbon
 *   revolve  every outline turned round an upright axis `offset` px left of
 *            the profile's box, `sweep` degrees in `segments`-per-turn
 *            steps; caps at both ends of a partial sweep
 *   view     R = Rz·Ry·Rx (degrees rx, ry, rz) about the pivot (the box
 *            centre; the axis for revolve), then drop z
 *
 * Faces of a closed outline that face away are dropped; the rest are shaded
 * from the profile's colour — ambient + light·max(0, n·L), plus a highlight
 * with Plastic — and stacked back to front by depth (painter's order). Each
 * face carries a hairline stroke of its own colour so neighbours meet with
 * no seam showing through.
 *
 * Pure: specs and trees in, specs and trees out.
 */
import { affinePathSpec, flattenSubpath, type Affine, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { geometryOf } from './live-corners';
import { groupItems, type VectorGroupInfo, type VectorNode } from './vector-tree';

export type SolidKind = 'extrude' | 'revolve';
export type SolidShading = 'diffuse' | 'plastic';

export interface SolidOptions {
  kind: SolidKind;
  /** Extrude: how deep, document px (1–2000). */
  depth: number;
  /** Revolve: degrees turned (1–360). */
  sweep: number;
  /** Revolve: the axis sits this far left of the profile's box (px, 0–2000). */
  offset: number;
  /** Revolve: steps per full turn (8–96). */
  segments: number;
  /** The view: turns about x, y and z, degrees. */
  rx: number;
  ry: number;
  rz: number;
  /** The light: direction on the page (degrees, 0 = from the right, −90 =
   *  from above), height above the page (degrees), and strength (0–1). */
  lightAz: number;
  lightEl: number;
  light: number;
  /** Light everywhere, so the far side is not black (0–1). */
  ambient: number;
  shading: SolidShading;
}

/** On a face: the solid it belongs to. */
export interface SolidFaceMark {
  group: string;
}

export const DEFAULT_SOLID: SolidOptions = {
  kind: 'extrude',
  depth: 50,
  sweep: 360,
  offset: 0,
  segments: 24,
  rx: -18,
  ry: -26,
  rz: 8,
  lightAz: -135,
  lightEl: 40,
  light: 0.8,
  ambient: 0.35,
  shading: 'plastic',
};

/** Most faces a solid makes; past it the outlines are flattened coarser and
 *  a revolve takes fewer steps. */
export const MAX_FACES = 1500;

const clamp = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** The group's solid options, coerced (stored data comes off disk); null
 *  when the group is not a solid. */
export function solidOf(group: VectorGroupInfo | undefined): SolidOptions | null {
  const s = group?.solid3d;
  if (!s || typeof s !== 'object') return null;
  const d = DEFAULT_SOLID;
  return {
    kind: s.kind === 'revolve' ? 'revolve' : 'extrude',
    depth: clamp(s.depth, 1, 2000, d.depth),
    sweep: clamp(s.sweep, 1, 360, d.sweep),
    offset: clamp(s.offset, 0, 2000, d.offset),
    segments: Math.round(clamp(s.segments, 8, 96, d.segments)),
    rx: clamp(s.rx, -360, 360, d.rx),
    ry: clamp(s.ry, -360, 360, d.ry),
    rz: clamp(s.rz, -360, 360, d.rz),
    lightAz: clamp(s.lightAz, -360, 360, d.lightAz),
    lightEl: clamp(s.lightEl, -90, 90, d.lightEl),
    light: clamp(s.light, 0, 1, d.light),
    ambient: clamp(s.ambient, 0, 1, d.ambient),
    shading: s.shading === 'diffuse' ? 'diffuse' : 'plastic',
  };
}

type V3 = [number, number, number];
type M3 = [number, number, number, number, number, number, number, number, number]; // row-major

const rad = (deg: number) => (deg * Math.PI) / 180;

/** R = Rz·Ry·Rx (row-major). */
export function viewMatrix(rx: number, ry: number, rz: number): M3 {
  const [a, b, c] = [rad(rx), rad(ry), rad(rz)];
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  // Rx
  const X: M3 = [1, 0, 0, 0, ca, -sa, 0, sa, ca];
  const Y: M3 = [cb, 0, sb, 0, 1, 0, -sb, 0, cb];
  const Z: M3 = [cc, -sc, 0, sc, cc, 0, 0, 0, 1];
  return mul(Z, mul(Y, X));
}

function mul(A: M3, B: M3): M3 {
  const o = new Array(9).fill(0) as M3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  return o;
}

const app = (R: M3, v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The light's direction (toward the light), in view space. */
export function lightDir(o: Pick<SolidOptions, 'lightAz' | 'lightEl'>): V3 {
  const az = rad(o.lightAz);
  const el = rad(o.lightEl);
  return norm([Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]);
}

/** A face colour: the base lit from `n` (view space, unit, toward you). */
export function shade(base: [number, number, number], n: V3, o: SolidOptions): [number, number, number] {
  const L = lightDir(o);
  const k = o.ambient + o.light * Math.max(0, dot(n, L));
  let c = base.map((v) => Math.min(1, v * k)) as [number, number, number];
  if (o.shading === 'plastic') {
    const H = norm([L[0], L[1], L[2] + 1]);
    const s = o.light * 0.6 * Math.pow(Math.max(0, dot(n, H)), 24);
    c = c.map((v) => v + s * (1 - v)) as [number, number, number];
  }
  return c.map((v) => Math.round(v * 1000) / 1000) as [number, number, number];
}

/** A face before painting: its outline on the page, depth and normal. */
interface RawFace {
  /** A polygon on the page, or a cap (the profile through `cap`). */
  poly?: Pt[];
  cap?: { spec: PathSpec; map: Affine };
  depth: number;
  normal: V3;
  base: [number, number, number];
  opacity: number;
}

/** Is (x, y) inside the shape's filled area (its fill rule)? */
function insideShape(rings: readonly Pt[][], p: Pt, evenOdd: boolean): boolean {
  let wind = 0;
  let cross = 0;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[j];
      const b = r[i];
      if ((a.y > p.y) !== (b.y > p.y)) {
        const x = a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
        if (x > p.x) {
          cross++;
          wind += b.y > a.y ? 1 : -1;
        }
      }
    }
  }
  return evenOdd ? cross % 2 === 1 : wind !== 0;
}

/** Outlines flattened to polylines (closed ones without the repeated end). */
function outlines(spec: PathSpec, step: number): { pts: Pt[]; closed: boolean }[] {
  const out: { pts: Pt[]; closed: boolean }[] = [];
  for (const sub of geometryOf(spec)) {
    const pts = flattenSubpath(sub, step);
    if (sub.closed && pts.length > 2) {
      const a = pts[0];
      const z = pts[pts.length - 1];
      if (Math.hypot(a.x - z.x, a.y - z.y) < 1e-6) pts.pop();
    }
    if (pts.length >= 2) out.push({ pts, closed: sub.closed && pts.length >= 3 });
  }
  return out;
}

/** The profile's box over every source. */
function boxOf(specs: readonly PathSpec[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of specs) for (const sub of geometryOf(s)) for (const p of flattenSubpath(sub, 8)) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** What paints a source: its fill colour, else its stroke's. */
function paintOf(spec: PathSpec): { color: [number, number, number]; opacity: number; filled: boolean } | null {
  if (spec.fill) return { color: [...spec.fill.color] as [number, number, number], opacity: spec.fill.opacity, filled: true };
  if (spec.stroke) return { color: [...spec.stroke.color] as [number, number, number], opacity: spec.stroke.opacity, filled: false };
  return null;
}

/**
 * The solid's faces, back to front, as plain shapes (no ids, no marks).
 * Sources with no paint make nothing.
 */
export function solidFaces(sources: readonly PathSpec[], o: SolidOptions): PathSpec[] {
  const box = boxOf(sources);
  if (!box) return [];
  const R = viewMatrix(o.rx, o.ry, o.rz);
  const axisX = box.x - o.offset;
  const piv: Pt = o.kind === 'revolve' ? { x: axisX, y: box.y + box.h / 2 } : { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const proj = (v: V3): { p: Pt; z: number } => {
    const r = app(R, v);
    return { p: { x: piv.x + r[0], y: piv.y + r[1] }, z: r[2] };
  };
  // Flattening: coarser while the count would pass MAX_FACES.
  const turnSteps = (k: number) => Math.max(2, Math.ceil((o.segments * o.sweep) / 360 / k));
  let step = o.kind === 'revolve' ? 6 : 3;
  let slow = 1;
  const count = () => {
    let edges = 0;
    for (const s of sources) for (const ol of outlines(s, step)) edges += ol.closed ? ol.pts.length : ol.pts.length - 1;
    return o.kind === 'extrude' ? edges : edges * turnSteps(slow);
  };
  for (let guard = 0; guard < 8 && count() > MAX_FACES; guard++) {
    step *= 1.6;
    if (o.kind === 'revolve') slow *= 1.25;
  }
  const raw: RawFace[] = [];
  const toward = (n: V3): V3 => (n[2] < 0 ? [-n[0], -n[1], -n[2]] : n);

  for (const src of sources) {
    const paint = paintOf(src);
    if (!paint) continue;
    const ols = outlines(src, step);
    const rings = ols.filter((q) => q.closed).map((q) => q.pts);
    const evenOdd = src.fillRule === 'evenodd';
    // The outward direction (on the profile) of each edge: away from the fill.
    const outward = (a: Pt, b: Pt): Pt => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const n = { x: dy / l, y: -dx / l };
      const m = { x: (a.x + b.x) / 2 + n.x * 0.5, y: (a.y + b.y) / 2 + n.y * 0.5 };
      return insideShape(rings, m, evenOdd) ? { x: -n.x, y: -n.y } : n;
    };
    // A plain copy of the source as a cap: fill only, no effects or strokes.
    const capSpec: PathSpec = { subpaths: geometryOf(src), ...(src.fillRule ? { fillRule: src.fillRule } : {}), fill: { color: paint.color, opacity: paint.opacity } };

    if (o.kind === 'extrude') {
      const h = o.depth / 2;
      if (paint.filled && rings.length) {
        for (const side of [1, -1]) {
          const n = app(R, [0, 0, side]);
          if (n[2] <= 1e-6) continue; // faces away
          // (x, y) → page: piv + R·(x − cx, y − cy, side·h), linear in x, y.
          const map: Affine = {
            a: R[0],
            b: R[3],
            c: R[1],
            d: R[4],
            e: piv.x - R[0] * piv.x - R[1] * piv.y + R[2] * side * h,
            f: piv.y - R[3] * piv.x - R[4] * piv.y + R[5] * side * h,
          };
          raw.push({ cap: { spec: capSpec, map }, depth: proj([0, 0, side * h]).z, normal: n, base: paint.color, opacity: paint.opacity });
        }
      }
      for (const ol of ols) {
        const P = ol.pts;
        const segs = ol.closed ? P.length : P.length - 1;
        for (let i = 0; i < segs; i++) {
          const a = P[i];
          const b = P[(i + 1) % P.length];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) continue;
          const q = [proj([a.x - piv.x, a.y - piv.y, h]), proj([b.x - piv.x, b.y - piv.y, h]), proj([b.x - piv.x, b.y - piv.y, -h]), proj([a.x - piv.x, a.y - piv.y, -h])];
          let n: V3;
          if (ol.closed && paint.filled) {
            const w = outward(a, b);
            n = app(R, [w.x, w.y, 0]);
            if (n[2] <= 1e-6) continue;
          } else n = toward(norm(app(R, [b.y - a.y, -(b.x - a.x), 0])));
          raw.push({ poly: q.map((v) => v.p), depth: q.reduce((t, v) => t + v.z, 0) / 4, normal: norm(n), base: paint.color, opacity: paint.opacity });
        }
      }
    } else {
      const sweep = rad(o.sweep);
      const N = turnSteps(slow);
      const full = o.sweep >= 360;
      const at = (p: Pt, t: number): V3 => {
        const r = p.x - axisX;
        return [r * Math.cos(t), p.y - piv.y, r * Math.sin(t)];
      };
      for (const ol of ols) {
        const P = ol.pts;
        const segs = ol.closed ? P.length : P.length - 1;
        for (let i = 0; i < segs; i++) {
          const a = P[i];
          const b = P[(i + 1) % P.length];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) continue;
          const w = ol.closed && paint.filled ? outward(a, b) : null;
          for (let j = 0; j < N; j++) {
            const t0 = (sweep * j) / N;
            const t1 = (sweep * (j + 1)) / N;
            const q = [proj(at(a, t0)), proj(at(b, t0)), proj(at(b, t1)), proj(at(a, t1))];
            const tm = (t0 + t1) / 2;
            let n: V3;
            if (w) {
              n = norm(app(R, [w.x * Math.cos(tm), w.y, w.x * Math.sin(tm)]));
              if (n[2] <= 1e-6) continue;
            } else {
              // The surface normal from the quad itself, turned toward you.
              const e1: V3 = [q[1].p.x - q[0].p.x, q[1].p.y - q[0].p.y, q[1].z - q[0].z];
              const e2: V3 = [q[3].p.x - q[0].p.x, q[3].p.y - q[0].p.y, q[3].z - q[0].z];
              n = toward(norm(cross(e1, e2)));
            }
            // Skip a quad squashed to nothing (at the axis).
            const area = Math.abs((q[2].p.x - q[0].p.x) * (q[3].p.y - q[1].p.y) - (q[3].p.x - q[1].p.x) * (q[2].p.y - q[0].p.y));
            if (area < 1e-6) continue;
            raw.push({ poly: q.map((v) => v.p), depth: q.reduce((t, v) => t + v.z, 0) / 4, normal: n, base: paint.color, opacity: paint.opacity });
          }
        }
      }
      if (!full && paint.filled && rings.length) {
        for (const [t, side] of [[0, -1], [sweep, 1]] as const) {
          // The plane at angle t; its outward normal turns with it.
          const n = app(R, [-Math.sin(t) * side, 0, Math.cos(t) * side]);
          if (n[2] <= 1e-6) continue;
          const c = Math.cos(t);
          const s = Math.sin(t);
          // (x, y) → (axisX − px + (x − axisX)·c, y − py, (x − axisX)·s) → R → page.
          const lx = (x: number) => [c * x, s * x] as const;
          const ex: V3 = [lx(1)[0], 0, lx(1)[1]];
          const ey: V3 = [0, 1, 0];
          const e0: V3 = [-axisX * c, -piv.y, -axisX * s];
          const rx = app(R, ex);
          const ry = app(R, ey);
          const r0 = app(R, e0);
          const map: Affine = { a: rx[0], b: rx[1], c: ry[0], d: ry[1], e: piv.x + r0[0], f: piv.y + r0[1] };
          const cz = proj(at({ x: box.x + box.w / 2, y: piv.y }, t)).z;
          raw.push({ cap: { spec: capSpec, map }, depth: cz, normal: norm(n), base: paint.color, opacity: paint.opacity });
        }
      }
    }
  }
  raw.sort((p, q) => p.depth - q.depth);
  const out: PathSpec[] = [];
  for (const f of raw) {
    const color = shade(f.base, f.normal, o);
    const stroke = { kind: 'plain' as const, brushId: '', size: 0.8, join: 'round' as const, color, opacity: f.opacity };
    if (f.cap) {
      const capped = affinePathSpec(f.cap.spec, f.cap.map);
      out.push({ ...capped, fill: { color, opacity: f.opacity }, stroke });
      continue;
    }
    const P = f.poly!;
    const sub: Subpath = { closed: true, anchors: P.map((p) => ({ x: round(p.x), y: round(p.y), kind: 'corner' as const })) };
    out.push({ subpaths: [sub], fill: { color, opacity: f.opacity }, stroke });
  }
  return out;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

// ── Groups ────────────────────────────────────────────────────────────────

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

/** The profile shapes of a solid group (everything but its faces). */
export function profileIdsOf(n: Extract<VectorNode, { kind: 'group' }>, byId: ReadonlyMap<string, PathSpec>): string[] {
  return idsUnder(n).filter((id) => {
    const p = byId.get(id);
    return !!p && !p.solidFace;
  });
}

/** Per solid: the key (profile + options) its faces were last made from. */
const settled = new Map<string, { key: string; ids: string }>();

/**
 * Make every solid's faces again from its profile (see the module comment);
 * a face whose solid is gone is dropped. Returns the same tree and list when
 * nothing changed.
 */
export function settleSolids(tree: VectorNode[] | undefined, paths: PathSpec[]): { tree: VectorNode[] | undefined; paths: PathSpec[] } {
  const same = { tree, paths };
  const groups = new Map<string, SolidOptions>();
  const walk = (ns: readonly VectorNode[]) => {
    for (const n of ns)
      if (n.kind === 'group') {
        const o = solidOf(n.group);
        if (o) groups.set(n.group.id, o);
        walk(n.children);
      }
  };
  if (tree) walk(tree);
  const stray = paths.some((p) => p.solidFace && !groups.has(p.solidFace.group));
  if (!groups.size && !stray) return same;
  const byId = new Map<string, PathSpec>();
  for (const p of paths) if (p.id) byId.set(p.id, p);
  const made = new Map<string, PathSpec>();
  const gone = new Set<string>();

  const rebuild = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.map((n): VectorNode => {
      if (n.kind === 'shape') return n;
      const inner = { kind: 'group' as const, group: n.group, children: rebuild(n.children) };
      const o = groups.get(n.group.id);
      if (!o) return inner;
      const sources = profileIdsOf(inner, byId).map((id) => byId.get(id)!);
      const oldFaces = idsUnder(inner).filter((id) => byId.get(id)?.solidFace?.group === n.group.id);
      const key = JSON.stringify([o, sources.map((s) => [geometryOf(s), s.fill?.color, s.fill?.opacity, s.stroke?.color, s.stroke?.opacity, s.fillRule])]);
      const memo = settled.get(n.group.id);
      if (memo && memo.key === key && memo.ids === oldFaces.join(',')) return inner;
      const faces = solidFaces(sources, o).map((f, k): PathSpec => ({ ...f, id: `${n.group.id}~f${k}`, solidFace: { group: n.group.id } }));
      for (const id of oldFaces) gone.add(id);
      for (const f of faces) {
        gone.delete(f.id!);
        const was = byId.get(f.id!);
        made.set(f.id!, was && sameJson(was, f) ? was : f);
      }
      settled.delete(n.group.id);
      settled.set(n.group.id, { key, ids: faces.map((f) => f.id!).join(',') });
      if (settled.size > 256) settled.delete(settled.keys().next().value!);
      // Faces first (behind the profile, which is not drawn), in painter's order.
      const strip = (cs: readonly VectorNode[]): VectorNode[] =>
        cs.flatMap((c): VectorNode[] => {
          if (c.kind === 'shape') return byId.get(c.id)?.solidFace?.group === n.group.id ? [] : [c];
          const kids = strip(c.children);
          return kids.length ? [{ kind: 'group', group: c.group, children: kids }] : [];
        });
      return { kind: 'group', group: n.group, children: [...faces.map((f): VectorNode => ({ kind: 'shape', id: f.id! })), ...strip(inner.children)] };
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
  // A face whose solid is gone: dropped (it was only a picture of the solid).
  const kept = nextPaths.filter((p) => !p.solidFace || groups.has(p.solidFace.group));
  const changed = kept.length !== paths.length || kept.some((p, i) => p !== paths[i]) || !sameJson(nextTree, tree);
  return changed ? { tree: nextTree && dropIds(nextTree, new Set(nextPaths.filter((p) => !kept.includes(p)).map((p) => p.id!))), paths: kept } : same;
}

function dropIds(tree: VectorNode[], ids: ReadonlySet<string>): VectorNode[] {
  if (!ids.size) return tree;
  const drop = (ns: readonly VectorNode[]): VectorNode[] =>
    ns.flatMap((c): VectorNode[] => (c.kind === 'shape' ? (ids.has(c.id) ? [] : [c]) : [{ kind: 'group', group: c.group, children: drop(c.children) }]));
  return drop(tree);
}

/** Make the shapes with these ids a solid. Null when there are none. */
export function makeSolid(
  tree: readonly VectorNode[],
  ids: ReadonlySet<string>,
  name: string,
  options: Partial<SolidOptions> = {},
): { tree: VectorNode[]; groupId: string } | null {
  if (!ids.size) return null;
  return groupItems(tree, ids, { name, solid3d: { ...DEFAULT_SOLID, ...options } });
}

const stripGroup = (tree: readonly VectorNode[], groupId: string): VectorNode[] =>
  tree.map(function strip(n: VectorNode): VectorNode {
    if (n.kind === 'shape') return n;
    const group = n.group.id === groupId ? (({ solid3d: _s, ...g }) => (void _s, g))(n.group) : n.group;
    return { kind: 'group', group, children: n.children.map(strip) };
  });

/** Release: the faces go, the profile shows again as a plain group. */
export function releaseSolid(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const ids = new Set(paths.filter((p) => p.solidFace?.group === groupId).map((p) => p.id!));
  return { tree: dropIds(stripGroup(tree, groupId), ids), paths: paths.filter((p) => !p.id || !ids.has(p.id)) };
}

/** Expand: the faces become plain shapes and the profile goes (it was only
 *  the source); the group is a plain group. */
export function expandSolid(tree: readonly VectorNode[], paths: readonly PathSpec[], groupId: string): { tree: VectorNode[]; paths: PathSpec[] } {
  const g = findGroup(tree, groupId);
  const byId = new Map(paths.filter((p) => p.id).map((p) => [p.id!, p]));
  const profile = new Set(g ? profileIdsOf(g, byId) : []);
  return {
    tree: dropIds(stripGroup(tree, groupId), profile),
    paths: paths
      .filter((p) => !p.id || !profile.has(p.id))
      .map((p) => {
        if (p.solidFace?.group !== groupId) return p;
        const { solidFace: _m, ...plain } = p;
        void _m;
        return plain;
      }),
  };
}

function findGroup(tree: readonly VectorNode[], id: string): Extract<VectorNode, { kind: 'group' }> | null {
  for (const n of tree) {
    if (n.kind !== 'group') continue;
    if (n.group.id === id) return n;
    const g = findGroup(n.children, id);
    if (g) return g;
  }
  return null;
}

/** Number of faces a solid has. */
export function solidFaceCount(paths: readonly PathSpec[], groupId: string): number {
  return paths.filter((p) => p.solidFace?.group === groupId).length;
}

/** A trackball drag: the view turned by a drag of (dx, dy) page px. */
export function dragView(o: Pick<SolidOptions, 'rx' | 'ry' | 'rz'>, dx: number, dy: number): { rx: number; ry: number; rz: number } {
  const wrap = (v: number) => Math.round((((v + 180) % 360 + 360) % 360 - 180) * 10) / 10;
  return { rx: wrap(o.rx - dy * 0.5), ry: wrap(o.ry + dx * 0.5), rz: o.rz };
}
