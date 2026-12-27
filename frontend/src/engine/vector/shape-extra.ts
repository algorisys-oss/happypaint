import type { PathAnchor, Subpath } from '../stroke/bezier-path';
import type { Pt } from '../stroke/quick-shape';
import { ANGLE_STEP } from '../stroke/quick-shape';
import { KAPPA } from './shape-paths';

/**
 * shape-extra — the vector-only Shape kinds of the vector toolbox (Phase 1b,
 * v0.259.1): Arc, Spiral and Rectangular Grid, as in Illustrator's Line
 * Segment group. Each is built straight from a drag as editable path
 * geometry; none has a paint-layer form (a paint layer offers a vector layer
 * instead, as it does for the Pencil).
 *
 * - Arc: a quarter ellipse from the press to the cursor, bulging away from
 *   the corner (press.x, cursor.y), so it curves like a ( or a ⌒ depending on
 *   the drag's direction. One cubic with κ·radius handles (shape-paths.ts).
 *   Shift makes it a quarter circle.
 * - Spiral: centred on the press, its outer end under the cursor, winding
 *   inwards clockwise in quarter turns; each quarter's radius is `decay` of
 *   the one before. Shift turns it in 45° steps.
 * - Grid: a rectangle (corner to corner, Alt from the centre, Shift square)
 *   split into columns and rows: one object whose subpaths are the frame and
 *   the inner lines, so it moves, restyles and point-edits as one.
 *
 * Pure geometry on document-space points.
 */

export type ExtraKind = 'arc' | 'spiral' | 'grid';

export const isExtraKind = (k: string): k is ExtraKind => k === 'arc' || k === 'spiral' || k === 'grid';

export const MIN_SPIRAL_SEGMENTS = 2;
export const MAX_SPIRAL_SEGMENTS = 40;
export const DEFAULT_SPIRAL_SEGMENTS = 10;
/** Decay: each quarter turn's radius as a fraction of the previous one. */
export const MIN_SPIRAL_DECAY = 0.05;
export const MAX_SPIRAL_DECAY = 0.95;
export const DEFAULT_SPIRAL_DECAY = 0.8;
export const MIN_GRID_DIV = 1;
export const MAX_GRID_DIV = 50;
export const DEFAULT_GRID_DIV = 5;

const MIN_DRAG = 2; // doc px: below this the drag is a tap

function clampInt(n: number, lo: number, hi: number, dflt: number): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;
}
export const clampSpiralSegments = (n: number) => clampInt(n, MIN_SPIRAL_SEGMENTS, MAX_SPIRAL_SEGMENTS, DEFAULT_SPIRAL_SEGMENTS);
export const clampGridDiv = (n: number) => clampInt(n, MIN_GRID_DIV, MAX_GRID_DIV, DEFAULT_GRID_DIV);
export function clampSpiralDecay(n: number): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(MIN_SPIRAL_DECAY, Math.min(MAX_SPIRAL_DECAY, v)) : DEFAULT_SPIRAL_DECAY;
}

export interface ExtraDragOpts {
  constrain: boolean;
  fromCenter: boolean;
  spiralSegments?: number;
  spiralDecay?: number;
  gridCols?: number;
  gridRows?: number;
}

const corner = (x: number, y: number): PathAnchor => ({ x, y, kind: 'corner' });

function arc(a: Pt, b: Pt, constrain: boolean): Subpath {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (constrain) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * s;
    dy = (dy < 0 ? -1 : 1) * s;
  }
  // Centre (a.x, a.y + dy): the press is one end of the quarter (tangent
  // horizontal there), the cursor the other (tangent vertical).
  const end = { x: a.x + dx, y: a.y + dy };
  return {
    closed: false,
    anchors: [
      { x: a.x, y: a.y, kind: 'corner', outX: KAPPA * dx, outY: 0 },
      { x: end.x, y: end.y, kind: 'corner', inX: 0, inY: -KAPPA * dy },
    ],
  };
}

function spiral(c: Pt, b: Pt, o: ExtraDragOpts): Subpath {
  const R = Math.hypot(b.x - c.x, b.y - c.y);
  let rot = Math.atan2(b.y - c.y, b.x - c.x);
  if (o.constrain) rot = Math.round(rot / ANGLE_STEP) * ANGLE_STEP;
  const n = clampSpiralSegments(o.spiralSegments ?? DEFAULT_SPIRAL_SEGMENTS);
  const decay = clampSpiralDecay(o.spiralDecay ?? DEFAULT_SPIRAL_DECAY);
  const anchors: PathAnchor[] = [];
  for (let i = 0; i <= n; i++) {
    const r = R * decay ** i;
    const t = rot + (i * Math.PI) / 2; // y down: +90° is a clockwise quarter
    // Tangent of the turn (direction of travel), sized for this radius.
    const tx = -Math.sin(t);
    const ty = Math.cos(t);
    const h = KAPPA * r;
    const a: PathAnchor = { x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t), kind: 'smooth' };
    if (i > 0) {
      a.inX = -tx * h;
      a.inY = -ty * h;
    }
    if (i < n) {
      a.outX = tx * h;
      a.outY = ty * h;
    }
    anchors.push(a);
  }
  anchors[0].kind = 'corner';
  anchors[n].kind = 'corner';
  return { closed: false, anchors };
}

function grid(a: Pt, b: Pt, o: ExtraDragOpts): Subpath[] {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (o.constrain) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * s;
    dy = (dy < 0 ? -1 : 1) * s;
  }
  const x0 = o.fromCenter ? a.x - dx : a.x;
  const y0 = o.fromCenter ? a.y - dy : a.y;
  const x1 = a.x + dx;
  const y1 = a.y + dy;
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  const cols = clampGridDiv(o.gridCols ?? DEFAULT_GRID_DIV);
  const rows = clampGridDiv(o.gridRows ?? DEFAULT_GRID_DIV);
  const out: Subpath[] = [
    { closed: true, anchors: [corner(left, top), corner(right, top), corner(right, bottom), corner(left, bottom)] },
  ];
  for (let i = 1; i < cols; i++) {
    const x = left + ((right - left) * i) / cols;
    out.push({ closed: false, anchors: [corner(x, top), corner(x, bottom)] });
  }
  for (let j = 1; j < rows; j++) {
    const y = top + ((bottom - top) * j) / rows;
    out.push({ closed: false, anchors: [corner(left, y), corner(right, y)] });
  }
  return out;
}

/**
 * The subpaths for a drag from `a` (press) to `b` (cursor), or null when the
 * drag is too short to mean anything (or a side of an arc or grid is flat).
 */
export function extraShapePaths(kind: ExtraKind, a: Pt, b: Pt, o: ExtraDragOpts): Subpath[] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < MIN_DRAG) return null;
  if (kind === 'spiral') return [spiral(a, b, o)];
  if (!o.constrain && (Math.abs(dx) < 1 || Math.abs(dy) < 1)) return null;
  return kind === 'arc' ? [arc(a, b, o.constrain)] : grid(a, b, o);
}
