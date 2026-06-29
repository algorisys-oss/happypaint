/**
 * pressure — device-adaptive pressure normalization (the input boundary).
 *
 * Brush dynamics consume a single normalized 0..1 pressure value; capability
 * detection happens here, once, so tools never branch on device type:
 *  - pen WITH real hardware pressure (Apple Pencil, Wacom, Surface, …): the raw
 *    value through a response curve.
 *  - pen WITHOUT pressure hardware, plus mouse / touch: the browser reports a
 *    constant — the Pointer Events spec mandates a flat 0.5 for a pen whose
 *    hardware has no pressure — so we synthesize pressure from stroke velocity
 *    (slow = firm, fast = light) and lines still taper (decision #5).
 *
 * A fresh provider is created per stroke (`createPressureProvider`, called from
 * paint-canvas on pointerdown), so the pen flat-pressure detector below resets
 * each stroke.
 */

export type PressureProvider = (
  x: number,
  y: number,
  timeStamp: number,
  rawPressure: number,
) => number;

/**
 * Velocity → pressure: slow = firm, fast = light, EMA-smoothed so the taper is
 * gradual rather than jittery. Shared by the mouse/touch path and the
 * no-pressure-pen fallback.
 */
function createVelocitySynth(): (x: number, y: number, t: number) => number {
  let last: { x: number; y: number; t: number } | null = null;
  let ema = 0.7;
  return (x, y, t) => {
    if (!last) {
      last = { x, y, t };
      return ema;
    }
    const dt = Math.max(1, t - last.t);
    const speed = Math.hypot(x - last.x, y - last.y) / dt; // CSS px per ms
    last = { x, y, t };
    const target = clamp(1 - speed * 0.18, 0.25, 1);
    ema += (target - ema) * 0.25;
    return ema;
  };
}

/**
 * Hardware pen pressure through a response curve. gamma < 1 lifts the light end
 * so fast light handwriting (0.02–0.15 raw) doesn't render sub-pixel. We sit at
 * 0.7 (gentler than the original 0.6): closer to Procreate's near-linear pen
 * curve, so the thin→thick taper keeps its dynamic range instead of the low end
 * bunching up into an already-thick line. The 15% radius floor in the brush
 * engine (radiusFor) keeps the very lightest touch visible. 0.08 → ~0.18, full
 * pressure stays at 1.
 */
function hardwarePressure(raw: number): number {
  return Math.pow(clamp(raw, 0.02, 1), 0.7);
}

/**
 * Raw pen pressure within this of 0.5 is treated as the spec's "no pressure
 * hardware" sentinel rather than a genuine mid-range press. A real pen starts
 * light and rises (so it leaves 0.5 within a sample or two and locks to
 * hardware); a no-pressure pen sits on 0.5 for the whole stroke.
 */
const FLAT_EPS = 0.02;

export function createPressureProvider(pointerType: string): PressureProvider {
  const velocity = createVelocitySynth();

  if (pointerType !== 'pen') {
    // Mouse / touch never carry hardware pressure — always synthesize.
    return (x, y, t) => velocity(x, y, t);
  }

  // Pen: trust hardware pressure, but fall back to velocity synthesis when the
  // device reports a flat 0.5 (a stylus/driver with no pressure). Decided per
  // stroke; the first sample seeds it, and any later off-0.5 value upgrades a
  // provisional "flat" verdict to hardware.
  let mode: 'unknown' | 'hardware' | 'flat' = 'unknown';
  return (x, y, t, raw) => {
    const near05 = Math.abs(raw - 0.5) < FLAT_EPS;
    if (mode === 'unknown') mode = near05 ? 'flat' : 'hardware';
    else if (mode === 'flat' && !near05) mode = 'hardware'; // real pressure appeared
    return mode === 'hardware' ? hardwarePressure(raw) : velocity(x, y, t);
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
