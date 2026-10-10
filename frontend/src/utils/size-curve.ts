/**
 * size-curve — the side Size slider's mapping, Procreate-style: quadratic, so
 * the small sizes most painting happens at get most of the travel. With a
 * 1000px ceiling, half the slider covers 1–250px and 10px sits near 10% up,
 * where the old linear slider put everything under 100px in its bottom tenth.
 */

const POWER = 2;

/** Slider position (0 = bottom, 1 = top) → brush size in px, ≥ 1. */
export function sizeFromSlider(t: number, max: number): number {
  const c = Math.min(1, Math.max(0, t));
  return Math.max(1, 1 + (max - 1) * c ** POWER);
}

/** Brush size → slider position, the inverse of `sizeFromSlider`. */
export function sliderFromSize(size: number, max: number): number {
  if (max <= 1) return 0;
  const c = (Math.min(max, Math.max(1, size)) - 1) / (max - 1);
  return c ** (1 / POWER);
}
