import { flattenSubpath, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { unlinked } from './symbols';

/**
 * compound — Illustrator's compound paths (v0.234.0). A compound path is one
 * shape with several subpaths and a fill rule: a donut, an outlined "o".
 *
 * - `makeCompound`: the selected shapes' subpaths, in stacking order, in one
 *   shape styled like the topmost one (its id, so it keeps that shape's place
 *   and group), filled even-odd so overlaps become holes — what Illustrator's
 *   Make Compound Path shows for shapes drawn the same way round.
 * - `releaseCompound`: one shape per outer contour, each with the holes
 *   directly inside it (nesting decides: a contour inside an odd number of
 *   others is a hole of the innermost one around it); open subpaths become
 *   shapes of their own.
 */

/** One shape from `specs` (bottom first). Null with fewer than two. */
export function makeCompound(specs: readonly PathSpec[]): PathSpec | null {
  if (specs.length < 2) return null;
  const top = specs[specs.length - 1];
  const { fillRule: _rule, ...style } = unlinked(JSON.parse(JSON.stringify(top)) as PathSpec);
  void _rule;
  return {
    ...style,
    ...(top.id ? { id: top.id } : {}),
    subpaths: specs.flatMap((s) => s.subpaths.map((sp) => ({ closed: sp.closed, anchors: sp.anchors.map((a) => ({ ...a })) }))),
  };
}

function inside(p: Pt, poly: readonly Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** A point of a contour to test containment with: any vertex will do, since
 *  the contours of one shape do not cross each other. */
const probe = (poly: readonly Pt[]): Pt => poly[0];

/** The shape split into its outer contours with their holes. Null when there
 *  is only one piece. The first piece keeps the shape's id. */
export function releaseCompound(spec: PathSpec): PathSpec[] | null {
  if (spec.subpaths.length < 2) return null;
  const { subpaths: _s, id: _id, symbol: _sym, ...style } = JSON.parse(JSON.stringify(spec)) as PathSpec;
  void _s;
  void _id;
  void _sym;
  const closed = spec.subpaths.map((s, i) => ({ s, i, poly: s.closed && s.anchors.length >= 3 ? flattenSubpath(s, 2) : null }));
  // Who contains whom (closed contours only).
  const parents = closed.map((c) =>
    c.poly ? closed.filter((o) => o !== c && o.poly && inside(probe(c.poly!), o.poly!)).map((o) => o.i) : [],
  );
  const depth = parents.map((p) => p.length);
  const pieces: Subpath[][] = [];
  const pieceOf = new Map<number, number>();
  closed.forEach((c, k) => {
    if (!c.poly || depth[k] % 2 === 0) {
      pieceOf.set(c.i, pieces.length);
      pieces.push([c.s]);
    }
  });
  closed.forEach((c, k) => {
    if (!c.poly || depth[k] % 2 === 0) return;
    // A hole belongs to the innermost outer contour around it (depth − 1).
    const owner = parents[k].find((p) => depth[p] === depth[k] - 1);
    if (owner !== undefined && pieceOf.has(owner)) pieces[pieceOf.get(owner)!].push(c.s);
    else {
      pieceOf.set(c.i, pieces.length);
      pieces.push([c.s]);
    }
  });
  if (pieces.length < 2) return null;
  return pieces.map((subs, k) => ({
    ...JSON.parse(JSON.stringify(style)),
    ...(k === 0 && spec.id ? { id: spec.id } : {}),
    subpaths: subs.map((s) => ({ closed: s.closed, anchors: s.anchors.map((a) => ({ ...a })) })),
  }));
}
