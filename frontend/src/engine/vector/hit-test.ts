import { hasWidths, widthStrokeHit } from './stroke-width';
import { geometryOf } from './live-corners';
import { hasAppearance, paintsOf } from './appearance';
import { flattenSubpath, type PathSpec, type Pt } from '../stroke/bezier-path';

/**
 * hit-test — which vector object is under a point (the Select Shape tool;
 * docs/pro-vector-roadmap.md). Illustrator's rule: a filled shape is hit
 * anywhere inside its fill; any shape is hit along its outline, within half
 * its stroke width plus `slack` (a few screen pixels, so a hairline can still
 * be clicked). Objects later in the list are drawn on top, so they win. Pure.
 */

/** Distance from `p` to the segment a–b. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Point-in-polygon across several contours, by the shape's fill rule:
 *  even-odd counts crossings, non-zero sums their directions (winding). */
function insideContours(p: Pt, contours: Pt[][], rule: 'nonzero' | 'evenodd'): boolean {
  let crossings = 0;
  let winding = 0;
  for (const c of contours) {
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
      const a = c[i];
      const b = c[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        crossings++;
        winding += b.y > a.y ? 1 : -1;
      }
    }
  }
  return rule === 'nonzero' ? winding !== 0 : crossings % 2 === 1;
}

/** Does `spec` cover `p`? (Any of its appearance stack's paints counts.) */
export function specHit(spec: PathSpec, p: Pt, slack: number): boolean {
  if (hasAppearance(spec)) return paintsOf(spec).some((part) => paintHit(part, p, slack));
  return paintHit(spec, p, slack);
}

/** Does one fill-and-stroke cover `p`? */
function paintHit(spec: PathSpec, p: Pt, slack: number): boolean {
  const polys = geometryOf(spec).map((s) => ({ closed: s.closed, pts: flattenSubpath(s, 2) }));
  if (spec.fill && spec.fill.opacity > 0) {
    const contours = polys.filter((q) => q.closed && q.pts.length >= 3).map((q) => q.pts);
    if (contours.length && insideContours(p, contours, spec.fillRule ?? 'evenodd')) return true;
  }
  if (hasWidths(spec.stroke)) return widthStrokeHit(spec, p, slack);
  const reach = (spec.stroke ? spec.stroke.size / 2 : 0) + slack;
  for (const q of polys) {
    const pts = q.closed && q.pts.length > 1 ? [...q.pts, q.pts[0]] : q.pts;
    for (let i = 1; i < pts.length; i++) if (segDist(p, pts[i - 1], pts[i]) <= reach) return true;
    if (pts.length === 1 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= reach) return true;
  }
  return false;
}

/** The topmost object under `p`, or -1. */
export function hitTestSpecs(specs: readonly PathSpec[], p: Pt, slack: number): number {
  for (let i = specs.length - 1; i >= 0; i--) if (specHit(specs[i], p, slack)) return i;
  return -1;
}

/** Click selection, Illustrator's way: a plain click selects just the hit
 *  object (or nothing); Shift toggles it in or out of the selection. */
export function nextSelection(current: readonly number[], hit: number, shift: boolean): number[] {
  if (hit < 0) return shift ? [...current] : [];
  if (!shift) return current.includes(hit) ? [...current] : [hit];
  return current.includes(hit) ? current.filter((i) => i !== hit) : [...current, hit].sort((a, b) => a - b);
}

/** A point of one object under the pointer, for node editing. */
export interface NodeHit {
  subIdx: number;
  anchorIdx: number;
  /** The anchor itself, or the tip of its in / out handle. */
  target: 'anchor' | 'in' | 'out';
}

/**
 * Which anchor or handle tip of `spec` is within `r` of `p` (Select Shape's
 * point editing). Handle tips are tried before anchors, as the Pen does: a
 * handle pulled back onto its anchor can still be dragged out again. The
 * nearest one wins within each kind.
 */
export function nodeAt(spec: PathSpec, p: Pt, r: number): NodeHit | null {
  for (const target of ['out', 'in', 'anchor'] as const) {
    let best: NodeHit | null = null;
    let bestD = r;
    spec.subpaths.forEach((sub, subIdx) => {
      sub.anchors.forEach((a, anchorIdx) => {
        let x = a.x;
        let y = a.y;
        if (target !== 'anchor') {
          const hx = target === 'out' ? a.outX : a.inX;
          const hy = target === 'out' ? a.outY : a.inY;
          if (hx === undefined) return;
          x += hx;
          y += hy ?? 0;
        }
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) {
          bestD = d;
          best = { subIdx, anchorIdx, target };
        }
      });
    });
    if (best) return best;
  }
  return null;
}
