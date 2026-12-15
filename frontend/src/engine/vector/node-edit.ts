import {
  constrainHandleVec,
  deleteAnchor,
  insertAnchorAtSegment,
  moveAnchor,
  setHandle,
  toggleAnchorKind,
  closestSegment,
  type PathAnchor,
  type PathSpec,
  type Pt,
  type Subpath,
} from '../stroke/bezier-path';
import type { NodeHit } from './hit-test';
import { JOIN_SNAP, mergeAnchors, reverseSubpath, unlinkSymbol, type JoinResult } from './join';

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

// ── Several points at once (v0.243.0, parity phase 2) ──────────────────────
// Point editing selects anchors: click, Shift+click, or drag a box around
// them. The functions below act on such a selection. Pure, O(anchors).

/** One anchor of a shape: which subpath, which anchor. */
export interface AnchorRef {
  subIdx: number;
  anchorIdx: number;
}

const refKey = (r: AnchorRef) => `${r.subIdx}:${r.anchorIdx}`;

/** The anchors of `spec` inside the box from `a` to `b` (any two corners). */
export function anchorsInRect(spec: PathSpec, a: Pt, b: Pt): AnchorRef[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const out: AnchorRef[] = [];
  spec.subpaths.forEach((sp, subIdx) =>
    sp.anchors.forEach((p, anchorIdx) => {
      if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) out.push({ subIdx, anchorIdx });
    }),
  );
  return out;
}

/** `refs` toggled in or out of `current` (Shift+click), or replacing it. */
export function nextAnchorSelection(current: readonly AnchorRef[], refs: readonly AnchorRef[], toggle: boolean): AnchorRef[] {
  if (!toggle) return refs.slice();
  const have = new Set(current.map(refKey));
  const flip = new Set(refs.map(refKey));
  return [...current.filter((r) => !flip.has(refKey(r))), ...refs.filter((r) => !have.has(refKey(r)))];
}

/** The selected anchors moved by (dx, dy), handles and all, from `base`. */
export function moveAnchors(base: PathSpec, refs: readonly AnchorRef[], dx: number, dy: number): PathSpec {
  const pick = new Set(refs.map(refKey));
  return {
    ...base,
    subpaths: base.subpaths.map((sp, si) => ({
      ...sp,
      anchors: sp.anchors.map((p, ai) => (pick.has(`${si}:${ai}`) ? { ...p, x: p.x + dx, y: p.y + dy } : p)),
    })),
  };
}

/**
 * The selected anchors removed, the outline kept continuous around them (the
 * Pen's delete, applied to many; Inkscape's Delete). A subpath left with
 * fewer than two anchors goes; null when nothing of the shape is left.
 */
export function deleteAnchors(spec: PathSpec, refs: readonly AnchorRef[]): PathSpec | null {
  const pick = new Set(refs.map(refKey));
  const subpaths: Subpath[] = [];
  spec.subpaths.forEach((sp, si) => {
    const anchors = sp.anchors.filter((_, ai) => !pick.has(`${si}:${ai}`));
    if (anchors.length === sp.anchors.length) subpaths.push(sp);
    else if (anchors.length >= 2) subpaths.push({ ...sp, anchors });
  });
  return subpaths.length ? { ...spec, subpaths } : null;
}

export type AverageAxis = 'horizontal' | 'vertical' | 'both';

/**
 * Average (Illustrator's Object ▸ Path ▸ Average): the selected anchors moved
 * to their mean position — `horizontal` lines them up on one level (mean y),
 * `vertical` on one upright (mean x), `both` stacks them on one point. Handles
 * travel with their anchors.
 */
export function averageAnchors(spec: PathSpec, refs: readonly AnchorRef[], axis: AverageAxis): PathSpec {
  const pts = refs.map((r) => spec.subpaths[r.subIdx]?.anchors[r.anchorIdx]).filter((p): p is NonNullable<typeof p> => !!p);
  if (pts.length < 2) return spec;
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const pick = new Set(refs.map(refKey));
  return {
    ...spec,
    subpaths: spec.subpaths.map((sp, si) => ({
      ...sp,
      anchors: sp.anchors.map((p, ai) =>
        pick.has(`${si}:${ai}`) ? { ...p, x: axis === 'horizontal' ? p.x : mx, y: axis === 'vertical' ? p.y : my } : p,
      ),
    })),
  };
}

/**
 * Join two selected end points (Illustrator's Join on a point selection).
 * Both ends of one open subpath: it closes. Ends of two open subpaths: they
 * become one subpath, connected end to end (one reversed if need be). Ends
 * that touch (JOIN_SNAP) merge into one anchor; otherwise a straight segment
 * bridges them.
 */
export function joinAnchors(spec: PathSpec, a: AnchorRef, b: AnchorRef): JoinResult {
  const sa = spec.subpaths[a.subIdx];
  const sb = spec.subpaths[b.subIdx];
  const isEnd = (sp: Subpath | undefined, i: number) => !!sp && !sp.closed && sp.anchors.length >= 2 && (i === 0 || i === sp.anchors.length - 1);
  if (!isEnd(sa, a.anchorIdx) || !isEnd(sb, b.anchorIdx) || (a.subIdx === b.subIdx && a.anchorIdx === b.anchorIdx)) {
    return { ok: false, reason: 'Join needs two end points of open paths' };
  }
  const near = (p: PathAnchor, q: PathAnchor) => Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_SNAP;
  if (a.subIdx === b.subIdx) {
    const A = sa.anchors.map((p) => ({ ...p }));
    if (A.length > 2 && near(A[0], A[A.length - 1])) {
      const last = A.pop()!;
      A[0] = mergeAnchors(last, A[0]);
    }
    return { ok: true, spec: { ...unlinkSymbol(spec), subpaths: spec.subpaths.map((s, i) => (i === a.subIdx ? { closed: true, anchors: A } : s)) } };
  }
  // Orient: a's subpath ends at a, b's subpath starts at b.
  const A = (a.anchorIdx === 0 ? reverseSubpath(sa) : sa).anchors.map((p) => ({ ...p }));
  const B = (b.anchorIdx === 0 ? sb : reverseSubpath(sb)).anchors.map((p) => ({ ...p }));
  const anchors = near(A[A.length - 1], B[0])
    ? [...A.slice(0, -1), mergeAnchors(A[A.length - 1], B[0]), ...B.slice(1)]
    : [...A, ...B];
  const lo = Math.min(a.subIdx, b.subIdx);
  const hi = Math.max(a.subIdx, b.subIdx);
  const subpaths = spec.subpaths.flatMap((s, i) => (i === lo ? [{ closed: false, anchors }] : i === hi ? [] : [s]));
  return { ok: true, spec: { ...unlinkSymbol(spec), subpaths } };
}
