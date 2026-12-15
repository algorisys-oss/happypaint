import type { PathAnchor, PathSpec, Subpath } from '../stroke/bezier-path';

/**
 * join — Join for vector shapes (Path ▾ ▸ Join, v0.242.0;
 * docs/pro-vector-roadmap.md, parity phase 1). Illustrator's Object ▸ Path ▸
 * Join, at the object level:
 *
 * - one open path selected → it closes (a straight segment from its last
 *   point to its first; ends that already touch become one anchor);
 * - two open paths selected → they become one path, connected at their
 *   nearest ends (one of them reversed if need be). Ends that touch merge.
 *   The result takes the style of the front shape, as Illustrator does.
 *
 * Anything else (closed shapes, more than two, compound shapes) is refused
 * with a reason rather than guessed at. Pure; O(anchors).
 */

/** Ends closer than this (doc px) are the same point and merge. */
export const JOIN_SNAP = 0.5;

export type JoinResult = { ok: true; spec: PathSpec } | { ok: false; reason: string };

/** The subpath run backwards: anchors reversed, in- and out-handles swapped. */
export function reverseSubpath(sp: Subpath): Subpath {
  return {
    closed: sp.closed,
    anchors: sp.anchors
      .slice()
      .reverse()
      .map((a) => {
        const r: PathAnchor = { x: a.x, y: a.y, kind: a.kind };
        if (a.outX !== undefined) {
          r.inX = a.outX;
          r.inY = a.outY;
        }
        if (a.inX !== undefined) {
          r.outX = a.inX;
          r.outY = a.inY;
        }
        return r;
      }),
  };
}

const copy = (a: PathAnchor): PathAnchor => ({ ...a });
const near = (a: PathAnchor, b: PathAnchor) => Math.hypot(a.x - b.x, a.y - b.y) <= JOIN_SNAP;

/** `a` then `b` as one anchor: a's in-handle, b's out-handle. */
export function mergeAnchors(a: PathAnchor, b: PathAnchor): PathAnchor {
  const m: PathAnchor = { x: a.x, y: a.y, kind: 'corner' };
  if (a.inX !== undefined) {
    m.inX = a.inX;
    m.inY = a.inY;
  }
  if (b.outX !== undefined) {
    m.outX = b.outX;
    m.outY = b.outY;
  }
  return m;
}

/** The shape outside any symbol instance: its geometry is new. The id (a
 *  type-on-path link) stays, so text on the front path keeps following it. */
export function unlinkSymbol(spec: PathSpec): PathSpec {
  const { symbol: _link, ...rest } = spec;
  void _link;
  return rest;
}

/** The one open subpath of a shape, or null. */
function soleOpen(spec: PathSpec): Subpath | null {
  return spec.subpaths.length === 1 && !spec.subpaths[0].closed && spec.subpaths[0].anchors.length >= 2 ? spec.subpaths[0] : null;
}

/** Close an open shape. */
export function closeSpec(spec: PathSpec): JoinResult {
  const sp = soleOpen(spec);
  if (!sp) return { ok: false, reason: 'Join needs one or two open paths' };
  const A = sp.anchors.map(copy);
  if (A.length > 2 && near(A[0], A[A.length - 1])) {
    const last = A.pop()!;
    A[0] = mergeAnchors(last, A[0]);
  }
  return { ok: true, spec: { ...unlinkSymbol(spec), subpaths: [{ closed: true, anchors: A }] } };
}

/**
 * Join two open shapes into one. `back` is behind `front` in the stack; the
 * result keeps `front`'s style, id and flags, outside any symbol instance.
 */
export function joinSpecs(back: PathSpec, front: PathSpec): JoinResult {
  const a = soleOpen(back);
  const b = soleOpen(front);
  if (!a || !b) return { ok: false, reason: 'Join needs one or two open paths' };
  // Nearest pair of ends: a's end-or-start to b's start-or-end. Orient both so
  // the walk goes a → (gap) → b.
  const aS = a.anchors[0], aE = a.anchors[a.anchors.length - 1];
  const bS = b.anchors[0], bE = b.anchors[b.anchors.length - 1];
  const d = (p: PathAnchor, q: PathAnchor) => Math.hypot(p.x - q.x, p.y - q.y);
  const options: [number, boolean, boolean][] = [
    [d(aE, bS), false, false],
    [d(aE, bE), false, true],
    [d(aS, bS), true, false],
    [d(aS, bE), true, true],
  ];
  options.sort((x, y) => x[0] - y[0]);
  const [, revA, revB] = options[0];
  const A = (revA ? reverseSubpath(a) : a).anchors.map(copy);
  const B = (revB ? reverseSubpath(b) : b).anchors.map(copy);
  let anchors: PathAnchor[];
  if (near(A[A.length - 1], B[0])) anchors = [...A.slice(0, -1), mergeAnchors(A[A.length - 1], B[0]), ...B.slice(1)];
  else anchors = [...A, ...B];
  return { ok: true, spec: { ...unlinkSymbol(front), subpaths: [{ closed: false, anchors }] } };
}
