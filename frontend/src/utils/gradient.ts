/**
 * gradient — the Gradient tool's model: a SHAPE plus colour STOPS (round 25,
 * v0.188.0). Pure: the engine takes resolved stops, the UI holds the choice.
 *
 * Shape decides how a pixel's position becomes t∈0..1 (Photoshop's five:
 * Linear, Radial, Angle, Reflected, Diamond); the stops decide how t becomes a
 * colour. A stop can be a fixed colour or follow the Foreground / Background
 * swatch — Photoshop's "User Color" vs "Foreground/Background Color" stops —
 * which is how the two stock presets, Foreground to Transparent and Foreground
 * to Background (the tool's only options from v0.173.3 to v0.187.x), stay live
 * as you change colour.
 *
 * Each stop carries its own opacity. Photoshop keeps opacity on a separate
 * track; one opacity per stop covers the same ground with a single bar.
 *
 * `shapeT` is the CPU twin of the shader's `t` (compositor
 * GRADIENT_FRAGMENT_SRC): the shader is the one that paints, this exists so
 * the maths is testable and the two stay in step.
 */

import { hexToRgb01, type Rgb } from '../engine/color/color';

export type GradientShape = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';

/** Photoshop's order. The index is the shader's `u_shape`. */
export const GRADIENT_SHAPES: readonly GradientShape[] = ['linear', 'radial', 'angle', 'reflected', 'diamond'];

export const GRADIENT_SHAPE_LABELS: Record<GradientShape, string> = {
  linear: 'Linear',
  radial: 'Radial',
  angle: 'Angle',
  reflected: 'Reflected',
  diamond: 'Diamond',
};

/** Where a stop takes its colour from. */
export type StopSource = 'fg' | 'bg' | 'fixed';

/** An editable stop. `color` is used only when `source` is 'fixed', but is
 *  always kept so switching a stop back to Fixed restores its last colour. */
export interface ColorStop {
  pos: number;
  source: StopSource;
  color: Rgb;
  opacity: number;
  /** Midpoint of the segment from this stop to the next one (by position):
   *  where the colour is exactly halfway, as a fraction of the segment.
   *  Absent = 0.5 = linear. Photoshop's diamond between two stops. */
  mid?: number;
}

/** A stop with its colour looked up — what the engine paints and records. */
export interface ResolvedStop {
  pos: number;
  color: Rgb;
  opacity: number;
  /** As on ColorStop. */
  mid?: number;
}

/** Midpoints are kept off the ends: 0 or 1 would be a hard step. */
export const MID_MIN = 0.05;
export const MID_MAX = 0.95;
const clampMid = (m: number) => (m < MID_MIN ? MID_MIN : m > MID_MAX ? MID_MAX : m);

/**
 * Bend a segment's linear fraction f so it reaches 0.5 at the midpoint m:
 * linear from 0 to ½ over [0, m], then from ½ to 1 over [m, 1] (GIMP's
 * "linear" segment). Ends stay pinned and it is monotonic, so a midpoint only
 * slides where the change happens; m = 0.5 is the identity. A power curve
 * (f^(ln ½ / ln m)) also hits ½ at m but is not mirror-symmetric, so Reverse
 * would no longer paint the exact mirror image; this one is:
 * bend(1 − f, 1 − m) = 1 − bend(f, m).
 */
export function bendFraction(f: number, mid: number | undefined): number {
  if (mid === undefined || mid === 0.5 || f <= 0 || f >= 1) return f;
  const m = clampMid(mid);
  return f <= m ? (0.5 * f) / m : 0.5 + (0.5 * (f - m)) / (1 - m);
}

export interface GradientPreset {
  id: string;
  name: string;
  stops: ColorStop[];
}

/** Photoshop's two stock presets. Fixed: not deletable, not renamable. */
export const BUILTIN_PRESETS: readonly GradientPreset[] = [
  {
    id: 'fg-transparent',
    name: 'Foreground to Transparent',
    stops: [
      { pos: 0, source: 'fg', color: [0, 0, 0], opacity: 1 },
      { pos: 1, source: 'fg', color: [0, 0, 0], opacity: 0 },
    ],
  },
  {
    id: 'fg-bg',
    name: 'Foreground to Background',
    stops: [
      { pos: 0, source: 'fg', color: [0, 0, 0], opacity: 1 },
      { pos: 1, source: 'bg', color: [1, 1, 1], opacity: 1 },
    ],
  },
];

/** Texels in the lookup texture the shader samples. */
export const LUT_SIZE = 1024;

export interface GradientPoint {
  x: number;
  y: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Look up each stop's colour and sort by position (clamped into 0..1). */
export function resolveStops(stops: readonly ColorStop[], foregroundHex: string, backgroundHex: string): ResolvedStop[] {
  const fg = hexToRgb01(foregroundHex);
  const bg = hexToRgb01(backgroundHex);
  return stops
    .map((s) => {
      const r: ResolvedStop = {
        pos: clamp01(s.pos),
        color: (s.source === 'fg' ? fg : s.source === 'bg' ? bg : s.color).slice() as Rgb,
        opacity: clamp01(s.opacity),
      };
      if (s.mid !== undefined) r.mid = clampMid(s.mid);
      return r;
    })
    .sort((a, b) => a.pos - b.pos);
}

/**
 * The stops a recording made before v0.188.0 meant: `{color, color2}`, where a
 * null `color2` was the fade-to-transparent preset.
 */
export function legacyStops(color: Rgb, color2: Rgb | null): ResolvedStop[] {
  return [
    { pos: 0, color: color.slice() as Rgb, opacity: 1 },
    { pos: 1, color: (color2 ?? color).slice() as Rgb, opacity: color2 ? 1 : 0 },
  ];
}

/**
 * Mirror every stop (t → 1 − t). Photoshop's Reverse. A midpoint belongs to the
 * segment AFTER its stop, so after mirroring it moves to the stop that now
 * starts that segment (the old next stop) and becomes 1 − mid. Returns the
 * stops sorted by their new position.
 */
export function reverseStops<T extends { pos: number; mid?: number }>(stops: readonly T[]): T[] {
  const sorted = [...stops].sort((a, b) => a.pos - b.pos);
  const out: T[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const { mid: _drop, ...rest } = sorted[i];
    const r = { ...rest, pos: 1 - sorted[i].pos } as T;
    const prevMid = i > 0 ? sorted[i - 1].mid : undefined;
    if (prevMid !== undefined) r.mid = 1 - prevMid;
    out.push(r);
  }
  return out;
}

/** Straight (not premultiplied) RGBA at t, linear between sorted stops. */
export function sampleStops(sorted: readonly ResolvedStop[], t: number): [number, number, number, number] {
  if (sorted.length === 0) return [0, 0, 0, 0];
  const at = (s: ResolvedStop): [number, number, number, number] => [s.color[0], s.color[1], s.color[2], s.opacity];
  if (t <= sorted[0].pos) return at(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (t >= last.pos) return at(last);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.pos && t <= b.pos) {
      const f = bendFraction(b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos), a.mid);
      return [
        a.color[0] + (b.color[0] - a.color[0]) * f,
        a.color[1] + (b.color[1] - a.color[1]) * f,
        a.color[2] + (b.color[2] - a.color[2]) * f,
        a.opacity + (b.opacity - a.opacity) * f,
      ];
    }
  }
  return at(last);
}

/**
 * t for a pixel at `p`, for a drag from `a` to `b`. Mirrors the shader line for
 * line. The drag length is floored so a zero-length drag stays finite.
 */
export function shapeT(shape: GradientShape, p: GradientPoint, a: GradientPoint, b: GradientPoint): number {
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = Math.max(abx * abx + aby * aby, 1e-4);
  const along = (dx * abx + dy * aby) / len2; // projection, in drag lengths
  const across = (dx * aby - dy * abx) / len2; // perpendicular, in drag lengths
  switch (shape) {
    case 'radial':
      return clamp01(Math.hypot(dx, dy) / Math.sqrt(len2));
    case 'reflected':
      return clamp01(Math.abs(along));
    case 'diamond':
      return clamp01(Math.abs(along) + Math.abs(across));
    case 'angle': {
      // Counter-clockwise on screen (y-down) from the drag direction. The start
      // point has no angle; the shader pins it to 0 (GLSL atan(0, 0) is undefined).
      if (dx * dx + dy * dy < 1e-8) return 0;
      const turn = (Math.atan2(aby, abx) - Math.atan2(dy, dx)) / (2 * Math.PI);
      return turn - Math.floor(turn);
    }
    default:
      return clamp01(along);
  }
}

/**
 * The lookup texture: LUT_SIZE straight-RGBA texels, texel i at t = i/(N−1).
 * `transfer` maps each colour first (the engine linearises for scene-linear
 * documents); doing it per stop, before interpolating, matches the old shader,
 * which mixed the two already-linearised colours. Sorts its own input: the
 * engine is public API (replay, future fill layers) and must not trust order.
 */
export function gradientLut(stops: readonly ResolvedStop[], transfer?: (c: Rgb) => Rgb): Float32Array {
  const sorted = stops
    .map((s) => (transfer ? { ...s, color: transfer(s.color) } : s))
    .sort((a, b) => a.pos - b.pos);
  const out = new Float32Array(LUT_SIZE * 4);
  for (let i = 0; i < LUT_SIZE; i++) {
    out.set(sampleStops(sorted, i / (LUT_SIZE - 1)), i * 4);
  }
  return out;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validate stops read back from storage. Null when unusable (< 2 stops). */
export function sanitizeStops(raw: unknown): ColorStop[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const out: ColorStop[] = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object') return null;
    const { pos, source, color, opacity, mid } = s as Record<string, unknown>;
    if (!isNum(pos) || !isNum(opacity)) return null;
    if (source !== 'fg' && source !== 'bg' && source !== 'fixed') return null;
    if (!Array.isArray(color) || color.length !== 3 || !color.every(isNum)) return null;
    const stop: ColorStop = { pos, source, color: [color[0], color[1], color[2]], opacity };
    if (isNum(mid)) stop.mid = mid; // optional; a junk midpoint just reads as linear
    out.push(stop);
  }
  return out;
}
