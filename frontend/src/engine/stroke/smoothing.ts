import type { StampPoint } from './stroke';

/**
 * smoothing — input stabilizer. An exponential moving average pulls the
 * brush toward the raw input point, smoothing hand jitter at the cost of a
 * little lag. strength 0 = off, 1 = very heavy.
 *
 * The follow factor is **time-based**, not per-event: it's derived from the
 * elapsed time between points (`1 - exp(-dt/tau)`, MyPaint's `slow_tracking`
 * model). A fixed per-event factor over-smooths on high-rate devices (120 Hz
 * pens, coalesced events) and under-smooths on slow ones; deriving it from dt
 * keeps the felt smoothing constant regardless of input frequency.
 */

export interface Smoother {
  next(p: StampPoint): StampPoint;
}

export function createSmoother(strength: number): Smoother {
  // Smoothing time constant (ms). strength 0 → 0 (no smoothing); 1 → ~60ms lag.
  const tau = Math.min(1, Math.max(0, strength)) * 60;
  let current: StampPoint | null = null;
  let lastT: number | null = null;

  return {
    next(p: StampPoint): StampPoint {
      if (!current) {
        current = { ...p };
        lastT = p.t ?? null;
        return current;
      }
      const t = p.t ?? null;
      let dt = t != null && lastT != null ? t - lastT : 16;
      if (dt <= 0) dt = 4; // coalesced points can share a timestamp
      lastT = t;

      const follow = tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
      const tiltFollow = Math.min(1, follow * 2);
      const ctx = current.tiltX ?? 0;
      const cty = current.tiltY ?? 0;
      current = {
        x: current.x + (p.x - current.x) * follow,
        y: current.y + (p.y - current.y) * follow,
        // Pressure follows faster than position; heavy pressure lag feels mushy.
        pressure: current.pressure + (p.pressure - current.pressure) * tiltFollow,
        // Tilt tracks at the pressure rate so the stamp angle isn't laggy.
        tiltX: ctx + ((p.tiltX ?? 0) - ctx) * tiltFollow,
        tiltY: cty + ((p.tiltY ?? 0) - cty) * tiltFollow,
        t: p.t, // timestamp passes through (no smoothing) for speed
      };
      return current;
    },
  };
}
