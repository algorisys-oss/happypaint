/**
 * Angle dial maths, kept apart from the component so the convention is tested.
 * The brush Angle is degrees counter-clockwise from "pointing right", 0..360
 * (Photoshop's convention, the same as the Angle slider).
 */

/** Snap step for Shift-drag, and the Shift+[ / ] keyboard step. */
export const DIAL_SNAP_DEG = 15;

/**
 * The angle a pointer at (dx, dy) from the dial's centre points at. Screen y
 * grows downward, hence the negated dy. Null at the dead centre.
 */
export function dialAngleDeg(dx: number, dy: number, snap = false): number | null {
  if (dx === 0 && dy === 0) return null;
  const deg = (Math.atan2(-dy, dx) * 180) / Math.PI;
  const step = snap ? DIAL_SNAP_DEG : 1;
  return ((Math.round(deg / step) * step) % 360 + 360) % 360;
}
