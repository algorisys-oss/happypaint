import {
  constrainHandleVec,
  deleteAnchor,
  insertAnchorAtSegment,
  moveAnchor,
  setHandle,
  toggleAnchorKind,
  closestSegment,
  type PathSpec,
  type Pt,
  type Subpath,
} from '../stroke/bezier-path';
import type { NodeHit } from './hit-test';

/**
 * node-edit — reshaping one vector object point by point (Select Shape's
 * point editing; docs/pro-vector-roadmap.md). The same operations the Pen
 * uses on a path layer (`stroke/bezier-path.ts`), applied to a whole spec.
 * Pure: every function returns a new spec and leaves its input alone.
 */

const withSub = (spec: PathSpec, subIdx: number, sub: Subpath): PathSpec => ({
  ...spec,
  subpaths: spec.subpaths.map((s, i) => (i === subIdx ? sub : s)),
});

/**
 * The spec with the point `hit` dragged to `p`, from `base` (the spec as it
 * was at press). An anchor carries its handles. A handle on a smooth anchor
 * swings its partner too, unless `breakSmooth` (Alt, as in Illustrator), which
 * makes the anchor a corner and moves this handle alone. `constrain` (Shift)
 * snaps a handle to 45°.
 */
export function dragNode(
  base: PathSpec,
  hit: NodeHit,
  p: Pt,
  opts: { constrain?: boolean; breakSmooth?: boolean } = {},
): PathSpec {
  const sub = base.subpaths[hit.subIdx];
  const a = sub?.anchors[hit.anchorIdx];
  if (!a) return base;
  if (hit.target === 'anchor') {
    return withSub(base, hit.subIdx, { ...sub, anchors: moveAnchor(sub.anchors, hit.anchorIdx, p.x, p.y) });
  }
  let hx = p.x - a.x;
  let hy = p.y - a.y;
  if (opts.constrain) ({ x: hx, y: hy } = constrainHandleVec(hx, hy));
  let anchors = sub.anchors;
  if (opts.breakSmooth && a.kind === 'smooth') {
    anchors = anchors.map((q, i) => (i === hit.anchorIdx ? { ...q, kind: 'corner' as const } : q));
  }
  return withSub(base, hit.subIdx, { ...sub, anchors: setHandle(anchors, hit.anchorIdx, hit.target, hx, hy) });
}

/** Delete an anchor (a subpath keeps at least two); the same spec if refused. */
export function deleteNode(spec: PathSpec, subIdx: number, anchorIdx: number): PathSpec {
  const sub = spec.subpaths[subIdx];
  if (!sub) return spec;
  const next = deleteAnchor(sub, anchorIdx);
  return next === sub ? spec : withSub(spec, subIdx, next);
}

/** Corner ⇄ smooth. */
export function convertNode(spec: PathSpec, subIdx: number, anchorIdx: number): PathSpec {
  const sub = spec.subpaths[subIdx];
  if (!sub?.anchors[anchorIdx]) return spec;
  return withSub(spec, subIdx, { ...sub, anchors: toggleAnchorKind(sub.anchors, anchorIdx) });
}

/**
 * Add an anchor on the outline nearest `p`, within `tol`, keeping the curve's
 * shape (de Casteljau split); null when `p` is off the outline.
 */
export function insertNode(spec: PathSpec, p: Pt, tol: number): PathSpec | null {
  let best: { si: number; seg: number; t: number; dist: number } | null = null;
  spec.subpaths.forEach((sub, si) => {
    const hit = closestSegment(sub, p.x, p.y, tol);
    if (hit && (!best || hit.dist < best.dist)) best = { si, ...hit };
  });
  if (!best) return null;
  const { si, seg, t } = best as { si: number; seg: number; t: number };
  return withSub(spec, si, insertAnchorAtSegment(spec.subpaths[si], seg, t));
}
