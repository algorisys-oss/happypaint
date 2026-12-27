import type { PathAnchor, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { segmentControls } from '../stroke/bezier-path';
import { roundSubpathCorners } from './round-corners';
import { roughenOf, roughenSubpaths, withoutRoughen } from './effects';
import { envelopeOf, envelopeSubpaths, withoutEnvelope } from './envelope';
import { puppetOf, puppetSubpaths, withoutPuppet } from './puppet';

/**
 * live-corners — a corner radius kept on the point (v0.247.0; vector parity
 * phase 4, docs/pro-vector-roadmap.md). Illustrator's live corners.
 *
 * The stored points stay sharp; `PathAnchor.radius` says how far to round
 * that corner. Everything that draws, exports, measures or hit-tests a shape
 * reads `geometryOf(spec)`, the outline with those corners rounded
 * (`roundSubpathCorners`, the same circular fillet Round Corners makes).
 * Point editing keeps working on the sharp points, so a corner can be moved
 * and stays round. Operations that rebuild the outline (Cut, Simplify,
 * Pathfinder, Offset) first make the rounding real with `bakeCorners`.
 *
 * File format (approved 2026-12-16): the optional `radius` is additive; a
 * point without one is sharp, as before, so existing drawings render the
 * same. An older build ignores the field and shows those corners sharp.
 */

export const MAX_CORNER_RADIUS = 10000;

const hasRadius = (sp: Subpath) => sp.anchors.some((a) => (a.radius ?? 0) > 0);

/** Whether any point of the shape has a live corner. */
export const hasLiveCorners = (spec: PathSpec): boolean => spec.subpaths.some(hasRadius);

/** One subpath with its live corners rounded; the same object if it has none. */
export function liveSubpath(sp: Subpath): Subpath {
  if (!hasRadius(sp)) return sp;
  return roundSubpathCorners(sp, (i) => sp.anchors[i].radius ?? 0);
}

/**
 * The outline as drawn: the subpaths with every live corner rounded. The
 * same array when there are none (most shapes), so this costs one scan.
 */
export function geometryOf(spec: PathSpec): Subpath[] {
  const base = hasLiveCorners(spec) ? cornered(spec.subpaths) : spec.subpaths;
  // Roughen (v0.251.0) works on the rounded outline.
  const r = roughenOf(spec);
  const rough = r ? roughenSubpaths(base, r) : base;
  // An envelope (v0.261.0) bends the outline as drawn, roughen included.
  const env = envelopeOf(spec);
  const bent = env ? envelopeSubpaths(rough, env) : rough;
  // Puppet Warp (v0.263.0) goes last: its pins sit on the shape as drawn.
  const pup = puppetOf(spec);
  return pup ? puppetSubpaths(bent, pup) : bent;
}

const corneredCache = new WeakMap<readonly Subpath[], Subpath[]>();
/** The rounded outline, kept per subpaths array so Roughen's cache (keyed by
 *  that array) holds across calls. */
function cornered(subs: readonly Subpath[]): Subpath[] {
  let out = corneredCache.get(subs);
  if (!out) corneredCache.set(subs, (out = subs.map(liveSubpath)));
  return out;
}

/** The shape with its live corners (and any Roughen, v0.251.0, envelope,
 *  v0.261.0, or Puppet Warp, v0.263.0) made real points: no radii, roughen,
 *  envelope or warp left, so nothing is applied twice. */
export function bakeCorners(spec: PathSpec): PathSpec {
  if (!hasLiveCorners(spec) && !roughenOf(spec) && !envelopeOf(spec) && !puppetOf(spec)) return spec;
  return { ...withoutPuppet(withoutEnvelope(withoutRoughen(spec))), subpaths: geometryOf(spec) };
}

/** A copy of an anchor without its radius. */
export function withoutRadius(a: PathAnchor): PathAnchor {
  if (a.radius === undefined) return a;
  const { radius: _r, ...rest } = a;
  return rest;
}

/** Clean a stored radius: a finite positive number, or nothing. */
export function cleanRadius(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, MAX_CORNER_RADIUS) : undefined;
}

/** Where a corner points and how sharp it is, for its on-canvas widget. */
export interface CornerInfo {
  /** Unit vector from the point into the corner (halfway between its sides). */
  inward: Pt;
  /** Interior angle between the two sides, radians (π = straight). */
  alpha: number;
}

const unit = (p: Pt): Pt => {
  const l = Math.hypot(p.x, p.y);
  return l > 1e-12 ? { x: p.x / l, y: p.y / l } : { x: 0, y: 0 };
};

/**
 * Point `i` of `sp` as a corner that can be rounded: its sides' directions
 * leaving the point. Null for an open path's ends, a smooth point, or a
 * turn under 1° (nothing to round).
 */
export function cornerInfo(sp: Subpath, i: number): CornerInfo | null {
  const A = sp.anchors;
  const n = A.length;
  if (n < 3 && !(sp.closed && n >= 2)) return null;
  if (!sp.closed && (i === 0 || i === n - 1)) return null;
  if (A[i].kind === 'smooth') return null;
  const prev = A[(i - 1 + n) % n];
  const next = A[(i + 1) % n];
  // Leaving the point along each side: toward the nearest control point
  // that is not on it (a straight side's handles sit on its ends).
  const [b0, b1, b2, b3] = segmentControls(prev, A[i]);
  const [f0, f1, f2, f3] = segmentControls(A[i], next);
  const toward = (from: Pt, cands: Pt[]): Pt | null => {
    for (const q of cands) if (Math.hypot(q.x - from.x, q.y - from.y) > 1e-9) return unit({ x: q.x - from.x, y: q.y - from.y });
    return null;
  };
  const back = toward(b3, [b2, b1, b0]);
  const fwd = toward(f0, [f1, f2, f3]);
  if (!back || !fwd) return null;
  const cos = Math.max(-1, Math.min(1, back.x * fwd.x + back.y * fwd.y));
  const alpha = Math.acos(cos);
  if (alpha > Math.PI - Math.PI / 180) return null;
  const mid = unit({ x: back.x + fwd.x, y: back.y + fwd.y });
  return { inward: mid, alpha };
}

/** How far into the corner the centre of a radius-r fillet sits. */
export const centreDistance = (r: number, alpha: number): number => r / Math.sin(alpha / 2);
/** The radius whose fillet centre sits `d` into the corner. */
export const radiusAtDistance = (d: number, alpha: number): number => Math.max(0, d * Math.sin(alpha / 2));

/** The spec with point (sub, i) given radius `r` (0 removes it). */
export function setCornerRadius(spec: PathSpec, refs: readonly { subIdx: number; anchorIdx: number }[], r: number): PathSpec {
  const radius = cleanRadius(r);
  const bySub = new Map<number, Set<number>>();
  for (const ref of refs) {
    let set = bySub.get(ref.subIdx);
    if (!set) bySub.set(ref.subIdx, (set = new Set()));
    set.add(ref.anchorIdx);
  }
  let changed = false;
  const subpaths = spec.subpaths.map((sp, si) => {
    const set = bySub.get(si);
    if (!set) return sp;
    const anchors = sp.anchors.map((a, ai) => {
      if (!set.has(ai) || !cornerInfo(sp, ai)) return a;
      if ((a.radius ?? undefined) === radius) return a;
      changed = true;
      return radius === undefined ? withoutRadius(a) : { ...a, radius };
    });
    return anchors.some((a, k) => a !== sp.anchors[k]) ? { ...sp, anchors } : sp;
  });
  return changed ? { ...spec, subpaths } : spec;
}

/** Every roundable corner of the spec, as refs. */
export function allCorners(spec: PathSpec): { subIdx: number; anchorIdx: number }[] {
  const out: { subIdx: number; anchorIdx: number }[] = [];
  spec.subpaths.forEach((sp, si) => sp.anchors.forEach((_, ai) => {
    if (cornerInfo(sp, ai)) out.push({ subIdx: si, anchorIdx: ai });
  }));
  return out;
}
