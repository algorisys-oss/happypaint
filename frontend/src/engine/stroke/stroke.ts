/**
 * stroke — resamples raw input points into evenly spaced stamp positions.
 * Pointer events arrive at irregular distances; brush stamps must land at a
 * fixed spacing along the path or strokes look clumpy at slow speeds and
 * gappy at fast ones. Pressure is interpolated between input points.
 */

export interface StampPoint {
  x: number;
  y: number;
  /** Normalized 0..1. */
  pressure: number;
  /**
   * Pen tilt as a normalized vector in the page plane, each component in
   * [-1,1] (raw tiltX/tiltY ÷ 90°). Magnitude 0 = upright or no pen (mouse /
   * finger); 1 = laid almost flat. Direction is the lean azimuth. Optional so
   * non-pen point sources (smudge, fills) need not supply it.
   */
  tiltX?: number;
  tiltY?: number;
  /**
   * Pen barrel rotation (twist) in **degrees**, 0..360. Reported by pens with a
   * rotation sensor (Apple Pencil Pro, Wacom Art Pen) via `PointerEvent.twist`
   * or iOS `Touch.rotationAngle`. Optional — devices without the sensor (and
   * non-pen sources) omit it, leaving it 0. Drives stamp rotation when a brush's
   * rotation source is 'twist'.
   */
  twist?: number;
  /** Event timestamp (ms); used to derive stroke speed. */
  t?: number;
}

/** Shortest-arc interpolation between two angles in degrees (handles 350°→10°
 *  the short way through 0° rather than the long way through 180°). */
function lerpAngleDeg(a: number, b: number, t: number): number {
  let d = ((b - a) % 360 + 540) % 360 - 180; // signed delta in (-180, 180]
  return ((a + d * t) % 360 + 360) % 360;
}

/** Defensive cap: a single input segment never emits more than this. Room
 *  for the longest line any canvas holds (a 16384² diagonal, 23170 px) at the
 *  0.5 px spacing floor. It was 4096, which cut a straight path segment at
 *  2048 px: big manga panels lost the far end of each long edge (2026-12-18). */
const MAX_STAMPS_PER_SEGMENT = 65536;

export interface StrokeSampler {
  /** Feed the next input point; returns stamps to draw (possibly none). */
  add(p: StampPoint): StampPoint[];
}

/**
 * `spacingFor` returns the desired gap (doc px) *to the next* stamp given the
 * stamp just placed. Returning a per-point spacing (rather than a fixed value)
 * lets spacing track the per-dab radius — as pressure shrinks the dab, the gap
 * shrinks too, keeping dab density constant on tapered strokes (Krita's
 * `effectiveSpacing` / MyPaint's `dabs_per_actual_radius`). Fixed spacing left
 * the thin end of a stroke gappy.
 *
 * `dir` is the unit travel direction of the segment the stamp sits on (absent
 * for the stroke's first stamp), so an anisotropic dab — a flat nib — can space
 * by its width along the motion rather than its diameter.
 */
export function createStrokeSampler(
  spacingFor: (p: StampPoint, dir?: { x: number; y: number }) => number,
): StrokeSampler {
  let prev: StampPoint | null = null;
  /** Distance still to travel before the next stamp fires (carries between segments). */
  let distToNext = 0;

  return {
    add(p: StampPoint): StampPoint[] {
      if (!prev) {
        prev = p;
        distToNext = Math.max(0.5, spacingFor(p));
        return [p]; // a stroke always starts with a stamp (dot on tap)
      }
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      const dist = Math.hypot(dx, dy);
      if (dist === 0) return [];

      const out: StampPoint[] = [];
      const dir = { x: dx / dist, y: dy / dist };
      const ptx = prev.tiltX ?? 0;
      const pty = prev.tiltY ?? 0;
      const tiltDx = (p.tiltX ?? 0) - ptx;
      const tiltDy = (p.tiltY ?? 0) - pty;
      const pTwist = prev.twist ?? 0;
      const twist = p.twist ?? 0;
      const pt = prev.t ?? 0;
      const tDelta = (p.t ?? 0) - pt;

      let acc = 0; // distance along this segment already consumed
      let remaining = dist;
      while (remaining >= distToNext && out.length < MAX_STAMPS_PER_SEGMENT) {
        acc += distToNext;
        remaining -= distToNext;
        const t = acc / dist;
        const s: StampPoint = {
          x: prev.x + dx * t,
          y: prev.y + dy * t,
          pressure: prev.pressure + (p.pressure - prev.pressure) * t,
          tiltX: ptx + tiltDx * t,
          tiltY: pty + tiltDy * t,
          twist: lerpAngleDeg(pTwist, twist, t),
          t: pt + tDelta * t,
        };
        out.push(s);
        distToNext = Math.max(0.5, spacingFor(s, dir)); // recompute from the new dab size
      }
      // Carry the leftover: the next dab is that much closer. The 0.5 px floor
      // belongs on the spacing (above), not here — floored, a move shorter
      // than 0.5 px never ran the distance down, so a slow stroke zoomed in
      // (0.1 doc px per move at 542%) drew nothing past its first dab
      // (round 38). The loop leaves remaining < distToNext unless the stamp
      // cap cut it short; then start the spacing afresh.
      distToNext = remaining < distToNext ? distToNext - remaining : Math.max(0.5, spacingFor(p, dir));
      prev = p;
      return out;
    },
  };
}
