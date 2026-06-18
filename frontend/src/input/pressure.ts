/**
 * pressure — device-adaptive pressure normalization (the input boundary).
 *
 * Brush dynamics consume a single normalized 0..1 pressure value; capability
 * detection happens here, once, so tools never branch on device type:
 *  - pen (Apple Pencil, Wacom, Surface, …): real hardware pressure.
 *  - mouse / touch (no hardware pressure — browsers report a constant):
 *    synthesize pressure from stroke velocity so lines still taper.
 */

export type PressureProvider = (
  x: number,
  y: number,
  timeStamp: number,
  rawPressure: number,
) => number;

export function createPressureProvider(pointerType: string): PressureProvider {
  if (pointerType === 'pen') {
    // Hardware pressure through a response curve. gamma < 1 lifts the light end
    // so fast light handwriting (0.02–0.15 raw) doesn't render sub-pixel. We sit
    // at 0.7 (gentler than the original 0.6): closer to Procreate's near-linear
    // pen curve, so the thin→thick taper keeps its dynamic range instead of the
    // low end bunching up into an already-thick line. The 15% radius floor in
    // the brush engine (radiusFor) keeps the very lightest touch visible, so we
    // can afford less lift here. 0.08 → ~0.18, full pressure stays at 1.
    return (_x, _y, _t, raw) => Math.pow(clamp(raw, 0.02, 1), 0.7);
  }

  // Velocity-synthesized pressure: slow = firm, fast = light, smoothed so the
  // taper is gradual rather than jittery.
  let last: { x: number; y: number; t: number } | null = null;
  let ema = 0.7;
  return (x, y, timeStamp, _raw) => {
    if (!last) {
      last = { x, y, t: timeStamp };
      return ema;
    }
    const dt = Math.max(1, timeStamp - last.t);
    const speed = Math.hypot(x - last.x, y - last.y) / dt; // CSS px per ms
    last = { x, y, t: timeStamp };
    const target = clamp(1 - speed * 0.18, 0.25, 1);
    ema += (target - ema) * 0.25;
    return ema;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
