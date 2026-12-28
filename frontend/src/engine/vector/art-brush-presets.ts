import type { PathAnchor, PathSpec } from '../stroke/bezier-path';
import type { StrokeArt } from './art-brush';

/**
 * The built-in art, scatter and pattern brushes (v0.265.0). Each is plain
 * artwork in brush space (x 0..w along the path, y −h/2..h/2 across); a
 * stroke that uses one keeps its own copy, so changing a preset here later
 * never changes a saved drawing.
 */

type Rgb = [number, number, number];
const K = 0.5523; // a quarter circle as a cubic

const fillOf = (subpaths: PathSpec['subpaths'], color: Rgb = [0, 0, 0], fillRule?: 'nonzero' | 'evenodd'): PathSpec => ({
  subpaths,
  fill: { color, opacity: 1 },
  ...(fillRule ? { fillRule } : {}),
});

const poly = (pts: [number, number][]): PathSpec['subpaths'][number] => ({ closed: true, anchors: pts.map(([x, y]) => ({ x, y, kind: 'corner' as const })) });

function ellipse(cx: number, cy: number, rx: number, ry: number): PathSpec['subpaths'][number] {
  const a = (x: number, y: number, inX: number, inY: number, outX: number, outY: number): PathAnchor => ({ x, y, kind: 'smooth', inX, inY, outX, outY });
  return {
    closed: true,
    anchors: [
      a(cx + rx, cy, 0, -ry * K, 0, ry * K),
      a(cx, cy + ry, rx * K, 0, -rx * K, 0),
      a(cx - rx, cy, 0, ry * K, 0, -ry * K),
      a(cx, cy - ry, -rx * K, 0, rx * K, 0),
    ],
  };
}

/** A pointed leaf / lens from (x0, y) to (x1, y), `h` across. */
function lens(x0: number, x1: number, h: number): PathSpec['subpaths'][number] {
  const m = (x0 + x1) / 2;
  const d = (x1 - x0) * 0.3;
  return {
    closed: true,
    anchors: [
      { x: x0, y: 0, kind: 'corner' },
      { x: m, y: -h / 2, kind: 'smooth', inX: -d, inY: 0, outX: d, outY: 0 },
      { x: x1, y: 0, kind: 'corner' },
      { x: m, y: h / 2, kind: 'smooth', inX: d, inY: 0, outX: -d, outY: 0 },
    ],
  };
}

export const ART_BRUSH_PRESETS: readonly StrokeArt[] = [
  { id: 'builtin:taper', name: 'Taper', kind: 'art', w: 100, h: 10, colorize: 'tint', shapes: [fillOf([lens(0, 100, 10)])] },
  {
    id: 'builtin:comet',
    name: 'Comet',
    kind: 'art',
    w: 100,
    h: 10,
    colorize: 'tint',
    shapes: [fillOf([{ closed: true, anchors: [
      { x: 0, y: -5, kind: 'smooth', inX: 0, inY: 2.8, outX: 30, outY: 0 },
      { x: 100, y: 0, kind: 'corner' },
      { x: 0, y: 5, kind: 'smooth', inX: 30, inY: 0, outX: 0, outY: -2.8 },
    ] }])],
  },
  { id: 'builtin:dots', name: 'Dots', kind: 'scatter', w: 10, h: 10, spacing: 1.6, colorize: 'tint', shapes: [fillOf([ellipse(5, 0, 5, 5)])] },
  {
    id: 'builtin:leaves',
    name: 'Leaves',
    kind: 'scatter',
    w: 20,
    h: 10,
    spacing: 1.2,
    turn: 35,
    sizeJitter: 0.3,
    colorize: 'tint',
    shapes: [fillOf([lens(0, 20, 10)])],
  },
  {
    id: 'builtin:confetti',
    name: 'Confetti',
    kind: 'scatter',
    w: 10,
    h: 10,
    spacing: 1.5,
    scatter: 1.5,
    sizeJitter: 0.5,
    turn: 180,
    shapes: [fillOf([ellipse(3, -2, 3, 3)], [0.93, 0.3, 0.36]), fillOf([poly([[5, 0], [10, 0], [10, 5], [5, 5]])], [0.2, 0.6, 0.95]), fillOf([poly([[0, 2], [4, 5], [0, 5]])], [0.98, 0.78, 0.2])],
  },
  {
    id: 'builtin:chain',
    name: 'Chain',
    kind: 'pattern',
    w: 20,
    h: 10,
    colorize: 'tint',
    shapes: [fillOf([ellipse(10, 0, 10, 5), ellipse(10, 0, 7, 2.6)], [0, 0, 0], 'evenodd')],
  },
  { id: 'builtin:zigzag', name: 'Zigzag', kind: 'pattern', w: 10, h: 10, colorize: 'tint', shapes: [fillOf([poly([[0, 3], [5, -5], [10, 3], [10, 5], [5, -1.5], [0, 5]])])] },
  { id: 'builtin:stitch', name: 'Stitch', kind: 'pattern', w: 16, h: 4, colorize: 'tint', shapes: [fillOf([poly([[2, -2], [12, -2], [12, 2], [2, 2]])])] },
];

/** A built-in brush by id. */
export function artPreset(id: string): StrokeArt | undefined {
  return ART_BRUSH_PRESETS.find((p) => p.id === id);
}
