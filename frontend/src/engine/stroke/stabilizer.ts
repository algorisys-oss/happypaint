import type { StampPoint } from './stroke';

/**
 * stabilizer — an opt-in **pulled-string** (a.k.a. "lazy brush") input
 * stabilizer for clean inking, separate from and stacked on top of the
 * always-on EMA `smoothing`. The brush trails the cursor on a string of fixed
 * length: while the cursor stays within that radius the brush doesn't move at
 * all, and once the cursor pulls beyond it the brush is dragged along, always
 * staying exactly `len` behind. The result is the deliberate, weighted feel
 * Krita/CSP/Procreate inkers rely on for confident curves.
 *
 * Off by default (strength 0 → caller skips it entirely). Strength maps to the
 * string length; longer string = heavier, smoother, laggier line.
 *
 * Pressure/tilt always adopt the latest raw sample (even while the brush is
 * parked inside the leash) so dynamics keep responding to how hard you press.
 */

export interface Stabilizer {
  /** Feed a raw input point; returns stabilized points to draw (0 or 1). */
  next(p: StampPoint): StampPoint[];
  /**
   * Pointer lifted: "draw the string out" to the final cursor position so the
   * line ends where the pen actually lifted instead of stopping `len` px short.
   * Returns the catch-up point (the sampler interpolates the gap into dabs).
   */
  finish(): StampPoint[];
}

/** Max string length in document px, at full strength. */
const MAX_STRING_PX = 120;

export function createStabilizer(strength: number): Stabilizer {
  const s = Math.min(1, Math.max(0, strength));
  const len = s * MAX_STRING_PX;
  // `anchor` is the brush's current (trailing) position; `last` the latest raw
  // cursor sample. Both null until the first point primes them.
  let anchor: StampPoint | null = null;
  let last: StampPoint | null = null;

  return {
    next(p: StampPoint): StampPoint[] {
      last = p;
      if (!anchor) {
        anchor = { ...p };
        return [anchor];
      }
      const dx = p.x - anchor.x;
      const dy = p.y - anchor.y;
      const d = Math.hypot(dx, dy);
      if (d <= len || d === 0) {
        // Inside the leash: the brush stays put, but track the live
        // pressure/tilt so dynamics still respond to a press-in-place.
        anchor = { ...anchor, pressure: p.pressure, tiltX: p.tiltX, tiltY: p.tiltY, t: p.t };
        return [];
      }
      // Drag the anchor toward the cursor, keeping it `len` px behind.
      const move = (d - len) / d;
      anchor = {
        x: anchor.x + dx * move,
        y: anchor.y + dy * move,
        pressure: p.pressure,
        tiltX: p.tiltX,
        tiltY: p.tiltY,
        t: p.t,
      };
      return [anchor];
    },

    finish(): StampPoint[] {
      if (!anchor || !last) return [];
      // Nothing left to draw if the brush already sits on the cursor.
      if (last.x === anchor.x && last.y === anchor.y) return [];
      const end: StampPoint = { ...last };
      anchor = end;
      return [end];
    },
  };
}
