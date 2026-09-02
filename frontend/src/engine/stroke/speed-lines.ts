/**
 * speed-lines — the manga effect lines (docs/manga-spec.md P4), as pure
 * geometry.
 *
 * Two families, which look different but are one idea — a fan of straight
 * segments across a region:
 *
 *  - **Focus lines** (集中線) radiate from a point, for impact and attention.
 *    The detail that makes them read is the *inner radius*: real focus lines
 *    stop short of their centre, leaving the subject clear. Converging them all
 *    the way to a point produces a black blob and loses the effect entirely.
 *  - **Speed lines** (流線) run parallel across the frame, for motion.
 *
 * They emit `Subpath`s — two anchors each, no handles — which the caller wraps
 * in a `PathSpec` and strokes through the real brush engine, so a burst drawn
 * with the G-pen inherits its taper and nib. That is why this module produces
 * geometry and nothing else: no GL, no brush, no document, so it is exhaustively
 * testable headlessly.
 *
 * Everything is **deterministic from a seed**, because a recording replays these
 * and a re-roll that produced different lines would not match its command log
 * (the same reason the glitch shader carries a fixed seed).
 */

import type { PathAnchor, Subpath } from './bezier-path';

export interface Pt {
  x: number;
  y: number;
}

/** Deterministic PRNG (mulberry32) — small, fast, and stable across engines. */
function rng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const anchor = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });
const segment = (a: Pt, b: Pt): Subpath => ({ anchors: [anchor(a.x, a.y), anchor(b.x, b.y)], closed: false });

export interface FocusLinesOptions {
  center: Pt;
  /** How many lines around the sweep. */
  count: number;
  /** Lines START here, so the subject inside stays clear. */
  innerRadius: number;
  /** …and end here. */
  outerRadius: number;
  /** 0..1 — how much each line's inner end varies, so they don't form a ring. */
  jitter?: number;
  /** 0..1 — angular scatter, so they don't look mechanically spaced. */
  angleJitter?: number;
  /** Radians; where the fan starts. */
  startAngle?: number;
  /** Radians; how far it sweeps. Default a full turn. */
  sweep?: number;
  seed?: number;
}

/**
 * Focus lines radiating from `center`. Each is a straight segment from the
 * inner radius out to the outer one, so the centre reads as a clear space with
 * energy pointing at it.
 */
export function focusLines(o: FocusLinesOptions): Subpath[] {
  const count = Math.max(0, Math.floor(o.count));
  if (count === 0 || !(o.outerRadius > 0)) return [];
  const inner = Math.max(0, Math.min(o.innerRadius, o.outerRadius));
  const jitter = Math.max(0, Math.min(1, o.jitter ?? 0));
  const angleJitter = Math.max(0, Math.min(1, o.angleJitter ?? 0));
  const sweep = o.sweep ?? Math.PI * 2;
  const start = o.startAngle ?? 0;
  const rand = rng(o.seed ?? 1);
  const step = sweep / count;

  const out: Subpath[] = [];
  for (let i = 0; i < count; i++) {
    // Scatter within this line's own slot, so lines never cross or bunch.
    const a = start + step * (i + (rand() - 0.5) * angleJitter);
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Vary where the line begins, not where it ends: ragged inner ends read as
    // hand-drawn, while a ragged outer edge just looks unfinished.
    const r0 = inner + (o.outerRadius - inner) * jitter * rand();
    if (r0 >= o.outerRadius) continue;
    out.push(
      segment(
        { x: o.center.x + c * r0, y: o.center.y + s * r0 },
        { x: o.center.x + c * o.outerRadius, y: o.center.y + s * o.outerRadius },
      ),
    );
  }
  return out;
}

export interface SpeedLinesOptions {
  /** Radians; the direction the lines run. */
  angle: number;
  count: number;
  /** The region to cover — normally the document. */
  width: number;
  height: number;
  /** 0..1 — how much each line is shortened from a full crossing. */
  jitter?: number;
  /** 0..1 — how much each line's offset wanders within its lane. */
  spacingJitter?: number;
  seed?: number;
}

/**
 * Parallel speed lines crossing the whole region at `angle`.
 *
 * The lines are laid out along the perpendicular axis and each one spans the
 * region's full extent along the line direction, so the fan covers the page at
 * **any** angle rather than only axis-aligned ones — the projection of the
 * corners onto each axis is what makes that work.
 */
export function speedLines(o: SpeedLinesOptions): Subpath[] {
  const count = Math.max(0, Math.floor(o.count));
  if (count === 0 || !(o.width > 0) || !(o.height > 0)) return [];
  const jitter = Math.max(0, Math.min(1, o.jitter ?? 0));
  const spacingJitter = Math.max(0, Math.min(1, o.spacingJitter ?? 0));
  const rand = rng(o.seed ?? 1);

  const dir = { x: Math.cos(o.angle), y: Math.sin(o.angle) };
  const perp = { x: -dir.y, y: dir.x };
  const cx = o.width / 2;
  const cy = o.height / 2;
  // Half-extent of the region along each axis: the corner projection.
  const halfAlong = (Math.abs(dir.x) * o.width + Math.abs(dir.y) * o.height) / 2;
  const halfAcross = (Math.abs(perp.x) * o.width + Math.abs(perp.y) * o.height) / 2;

  const out: Subpath[] = [];
  const lane = (halfAcross * 2) / count;
  for (let i = 0; i < count; i++) {
    const t = -halfAcross + lane * (i + 0.5 + (rand() - 0.5) * spacingJitter);
    const mx = cx + perp.x * t;
    const my = cy + perp.y * t;
    // Shorten from one end so the fan has a ragged edge rather than a hard bar.
    const shrink = halfAlong * jitter * rand();
    out.push(
      segment(
        { x: mx - dir.x * (halfAlong - shrink), y: my - dir.y * (halfAlong - shrink) },
        { x: mx + dir.x * halfAlong, y: my + dir.y * halfAlong },
      ),
    );
  }
  return out;
}
