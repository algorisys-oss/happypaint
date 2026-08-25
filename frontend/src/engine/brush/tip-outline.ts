/**
 * tip-outline — trace a brush tip's coverage mask into an SVG outline so the
 * hover cursor can show the shape the brush actually stamps, instead of the
 * same circle for every brush (Photoshop's "Normal Brush Tip" cursor).
 *
 * Photoshop draws the contour at roughly half coverage — "the area that will
 * receive the most visible effect" — so that's the threshold here too.
 *
 * Only `kind: 'image'` tips need this: the procedural auto tips (circle / gauss
 * / square) already have an exact outline the cursor draws in CSS.
 *
 * The trace walks cell boundaries (each mask texel is a unit square), links the
 * boundary edges into closed loops, and simplifies them. Coordinates come out
 * normalized to the mask's 0..1 box, so the cursor can scale the path to any
 * brush size.
 */

import { getTip } from './brush-tips';

export interface Pt {
  x: number;
  y: number;
}

/**
 * Boundary loops of the region `data >= threshold`, in mask-cell coordinates
 * (0..size). Each loop is closed implicitly — the first point is not repeated.
 * Outer loops wind clockwise in screen space (y down), holes counter-clockwise.
 */
export function traceMaskContours(data: Uint8Array, size: number, threshold: number): Pt[][] {
  const inside = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < size && y < size && data[y * size + x] >= threshold;

  // Directed unit edges keyed by their start vertex, oriented so the covered
  // side is on the left. A vertex has as many outgoing as incoming edges, so
  // popping them greedily always decomposes into closed loops.
  const stride = size + 1;
  const out = new Map<number, number[]>(); // start vertex → end vertices
  const push = (sx: number, sy: number, ex: number, ey: number): void => {
    const k = sy * stride + sx;
    const list = out.get(k);
    if (list) list.push(ey * stride + ex);
    else out.set(k, [ey * stride + ex]);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) push(x, y, x + 1, y);
      if (!inside(x + 1, y)) push(x + 1, y, x + 1, y + 1);
      if (!inside(x, y + 1)) push(x + 1, y + 1, x, y + 1);
      if (!inside(x - 1, y)) push(x, y + 1, x, y);
    }
  }

  const loops: Pt[][] = [];
  for (const startKey of [...out.keys()]) {
    for (;;) {
      const first = out.get(startKey);
      if (!first || first.length === 0) break;
      const loop: Pt[] = [];
      let cur = startKey;
      // Cap the walk at the total edge count so a malformed mask can never spin.
      for (let guard = 0; guard <= size * size * 4 + 4; guard++) {
        const nexts = out.get(cur);
        if (!nexts || nexts.length === 0) break;
        const next = nexts.pop()!;
        loop.push({ x: cur % stride, y: (cur / stride) | 0 });
        cur = next;
        if (cur === startKey) break;
      }
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

/** Signed area of a closed loop (positive = clockwise in screen space). */
export function loopArea(loop: Pt[]): number {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    const q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Perpendicular distance from `p` to the segment ab. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Ramer–Douglas–Peucker on an open polyline. */
function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  let far = 0;
  let maxD = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) {
      maxD = d;
      far = i;
    }
  }
  if (maxD <= eps) return [pts[0], pts[pts.length - 1]];
  const left = rdp(pts.slice(0, far + 1), eps);
  const right = rdp(pts.slice(far), eps);
  return [...left.slice(0, -1), ...right];
}

/**
 * Drop the staircase from a traced loop: RDP anchored at the loop's start point
 * (the closing point is dropped again on the way out).
 */
export function simplifyLoop(loop: Pt[], eps: number): Pt[] {
  if (loop.length < 4) return loop;
  const open = rdp([...loop, loop[0]], eps);
  const closed = open.slice(0, -1);
  return closed.length >= 3 ? closed : loop;
}

/** Threshold + simplification tuning, shared with the tests. */
export const OUTLINE_COVERAGE = 0.5; // Photoshop's half-coverage contour
export const OUTLINE_EPSILON = 0.9; // mask px — kills the staircase, keeps the shape
export const OUTLINE_MIN_AREA = 4; // mask px² — specks smaller than this vanish anyway
export const OUTLINE_MAX_POINTS = 1500; // past this the cursor is noise, not a shape

/**
 * Trace a coverage mask into SVG path data in a 0..1 box (`size` maps to 1).
 * Returns null when the mask is empty or the outline is too noisy to read.
 */
export function maskOutlinePath(data: Uint8Array, size: number): string | null {
  let max = 0;
  for (let i = 0; i < data.length; i++) if (data[i] > max) max = data[i];
  if (max === 0) return null;
  const threshold = Math.max(1, Math.round(max * OUTLINE_COVERAGE));

  const loops = traceMaskContours(data, size, threshold)
    .filter((l) => Math.abs(loopArea(l)) >= OUTLINE_MIN_AREA)
    .map((l) => simplifyLoop(l, OUTLINE_EPSILON));
  if (!loops.length) return null;

  let total = 0;
  for (const l of loops) total += l.length;
  if (total > OUTLINE_MAX_POINTS) return null;

  const n = (v: number): string => (v / size).toFixed(4);
  const parts: string[] = [];
  for (const loop of loops) {
    parts.push(`M${n(loop[0].x)} ${n(loop[0].y)}`);
    for (let i = 1; i < loop.length; i++) parts.push(`L${n(loop[i].x)} ${n(loop[i].y)}`);
    parts.push('Z');
  }
  return parts.join('');
}

const cache = new Map<string, string | null>();

/**
 * SVG path data (0..1 box) outlining the tip `tipId` stamps, or null when the
 * cursor should keep its plain geometric ring — an auto (procedural) tip, an
 * empty mask, or an outline too busy to be a useful cursor. Memoised per tip.
 */
export function tipOutlinePath(tipId: string): string | null {
  const hit = cache.get(tipId);
  if (hit !== undefined) return hit;
  let path: string | null = null;
  try {
    const tip = getTip(tipId);
    if (tip.kind === 'image') {
      const mask = tip.generate();
      path = maskOutlinePath(mask.data, mask.size);
    }
  } catch {
    path = null; // a tip that can't be generated just keeps the ring
  }
  cache.set(tipId, path);
  return path;
}
