import type { PathAnchor, PathSpec } from '../stroke/bezier-path';
import type { PatternDef } from './pattern-fill';

/**
 * The built-in fill patterns (v0.266.0). Each is black artwork inside its
 * cell, drawn in tints of the fill colour, so a pattern takes the colour the
 * fill has. A fill that uses one keeps its own copy, so changing a preset
 * here later never changes a saved drawing.
 */

type Sub = PathSpec['subpaths'][number];
const K = 0.5523; // a quarter circle as a cubic

const fillOf = (subpaths: Sub[], fillRule?: 'nonzero' | 'evenodd'): PathSpec => ({
  subpaths,
  fill: { color: [0, 0, 0], opacity: 1 },
  ...(fillRule ? { fillRule } : {}),
});

const lineOf = (subpaths: Sub[], size: number): PathSpec => ({
  subpaths,
  stroke: { kind: 'plain', color: [0, 0, 0], opacity: 1, size, cap: 'butt', join: 'miter' } as PathSpec['stroke'],
});

const poly = (pts: [number, number][], closed = true): Sub => ({ closed, anchors: pts.map(([x, y]) => ({ x, y, kind: 'corner' as const })) });
const rect = (x: number, y: number, w: number, h: number): Sub => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);

function circle(cx: number, cy: number, r: number): Sub {
  const a = (x: number, y: number, inX: number, inY: number, outX: number, outY: number): PathAnchor => ({ x, y, kind: 'smooth', inX, inY, outX, outY });
  return {
    closed: true,
    anchors: [
      a(cx + r, cy, 0, -r * K, 0, r * K),
      a(cx, cy + r, r * K, 0, -r * K, 0),
      a(cx - r, cy, 0, r * K, 0, -r * K),
      a(cx, cy - r, -r * K, 0, r * K, 0),
    ],
  };
}

/** A wave of period 40 in a 40 × 14 cell, running a quarter period past
 *  each side, so the clip leaves exactly the periodic curve (no seam where
 *  tiles meet). */
const peak = (x: number, y: number): PathAnchor => ({ x, y, kind: 'smooth', inX: -4, inY: 0, outX: 4, outY: 0 });
const cross = (x: number, down: boolean): PathAnchor => ({ x, y: 7, kind: 'smooth', inX: -3, inY: down ? 2 : -2, outX: 3, outY: down ? -2 : 2 });
const wave: Sub = { closed: false, anchors: [peak(-10, 11), cross(0, true), peak(10, 3), cross(20, false), peak(30, 11), cross(40, true), peak(50, 3)] };

// Shapes whose rectangles overlap (Grid, Bricks) fill non-zero: even-odd,
// the default, would leave a hole where two lines cross.
export const PATTERN_PRESETS: readonly PatternDef[] = [
  { id: 'builtin:dots', name: 'Dots', w: 16, h: 16, colorize: 'tint', shapes: [fillOf([circle(8, 8, 3)])] },
  // Two dots per cell, one in the middle: a half-drop grid.
  { id: 'builtin:polka', name: 'Polka dots', w: 24, h: 24, colorize: 'tint', shapes: [fillOf([circle(6, 6, 4), circle(18, 18, 4)])] },
  { id: 'builtin:stripes', name: 'Stripes', w: 12, h: 12, colorize: 'tint', shapes: [fillOf([rect(0, 0, 6, 12)])] },
  { id: 'builtin:checks', name: 'Checks', w: 20, h: 20, colorize: 'tint', shapes: [fillOf([rect(0, 0, 10, 10), rect(10, 10, 10, 10)])] },
  { id: 'builtin:grid', name: 'Grid', w: 20, h: 20, colorize: 'tint', shapes: [fillOf([rect(0, 0, 20, 1.5), rect(0, 0, 1.5, 20)], 'nonzero')] },
  {
    id: 'builtin:crosshatch',
    name: 'Crosshatch',
    w: 12,
    h: 12,
    colorize: 'tint',
    // Each diagonal runs past the cell's corners, so the clip leaves no gap
    // where tiles meet.
    shapes: [lineOf([poly([[-2, -2], [14, 14]], false), poly([[-2, 14], [14, -2]], false), poly([[-2, 10], [2, 14]], false), poly([[10, -2], [14, 2]], false), poly([[-2, 2], [2, -2]], false), poly([[10, 14], [14, 10]], false)], 1.2)],
  },
  { id: 'builtin:waves', name: 'Waves', w: 40, h: 14, colorize: 'tint', shapes: [lineOf([wave], 2)] },
  {
    id: 'builtin:bricks',
    name: 'Bricks',
    w: 40,
    h: 20,
    colorize: 'tint',
    // Mortar lines: the row joints, and the head joints offset by half a
    // brick on the second row.
    shapes: [fillOf([rect(0, 0, 40, 1.5), rect(0, 10, 40, 1.5), rect(0, 0, 1.5, 10), rect(20, 10, 1.5, 10)], 'nonzero')],
  },
];

export function patternPreset(id: string): PatternDef | undefined {
  return PATTERN_PRESETS.find((p) => p.id === id);
}
