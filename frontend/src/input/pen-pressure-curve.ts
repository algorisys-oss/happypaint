/**
 * pen-pressure-curve — the app-wide pen pressure response (Settings ▸ Brush ▸
 * Pen pressure), applied once at the input boundary before any brush sees the
 * value. Each brush's own `pressureCurve` still shapes the result after this.
 *
 * Two numbers, Krita/Clip Studio style:
 *  - `full`: the raw pen pressure that already counts as full pressure. A pen
 *    that reports only ~0.4 under a normal hand (common with XP-Pen and other
 *    budget tablets through Windows Ink) sets this to ~0.4, so the artist no
 *    longer has to bear down to get a full-width line.
 *  - `gamma`: the exponent on the rescaled value. < 1 soft, > 1 firm.
 *
 * The default (`gamma` 0.7, `full` 1) is exactly the fixed curve every pen had
 * before the setting existed (round 40, 2026-11-26).
 */

export interface PenPressureCurve {
  gamma: number;
  full: number;
}

export const PEN_GAMMA_MIN = 1 / 3;
export const PEN_GAMMA_MAX = 3;
export const PEN_FULL_MIN = 0.2;
export const DEFAULT_PEN_CURVE: PenPressureCurve = { gamma: 0.7, full: 1 };

/** Lightest output: keeps a feather-light touch from rendering sub-pixel. */
const RAW_FLOOR = 0.02;

/** Raw pen pressure (0..1) → normalized pressure (0..1) through the curve. */
export function applyPenCurve(raw: number, c: PenPressureCurve): number {
  const r = Number.isFinite(raw) ? raw : 0;
  return Math.pow(clamp(r / c.full, RAW_FLOOR, 1), c.gamma);
}

/** A stored value → a usable curve (defaults for anything missing or broken). */
export function coercePenCurve(v: unknown): PenPressureCurve {
  const o = (v && typeof v === 'object' ? v : {}) as { gamma?: unknown; full?: unknown };
  const g = Number(o.gamma);
  const f = Number(o.full);
  return {
    gamma: typeof o.gamma === 'number' && Number.isFinite(g) ? clamp(g, PEN_GAMMA_MIN, PEN_GAMMA_MAX) : DEFAULT_PEN_CURVE.gamma,
    full: typeof o.full === 'number' && Number.isFinite(f) ? clamp(f, PEN_FULL_MIN, 1) : DEFAULT_PEN_CURVE.full,
  };
}

/** Raw samples the calibration pad needs before it can suggest a curve. */
export const MIN_CALIBRATION_SAMPLES = 60;

/**
 * Raw pen samples drawn "at your normal pressure" → a curve fitted to them:
 * the 95th percentile becomes full pressure (the occasional hard press still
 * saturates; one spike does not set the scale), and the exponent puts the
 * median — the artist's typical pressure — at 0.5 output. Zero samples (hover,
 * lift) are dropped. Null until there are enough samples.
 */
export function calibratePenCurve(samples: readonly number[]): PenPressureCurve | null {
  const s = samples.filter((v) => Number.isFinite(v) && v > 0.005).sort((a, b) => a - b);
  if (s.length < MIN_CALIBRATION_SAMPLES) return null;
  const at = (q: number) => s[Math.floor(q * (s.length - 1))];
  const full = clamp(at(0.95), PEN_FULL_MIN, 1);
  const median = clamp(at(0.5) / full, RAW_FLOOR, 0.999);
  const gamma = clamp(Math.log(0.5) / Math.log(median), PEN_GAMMA_MIN, PEN_GAMMA_MAX);
  return { gamma: round2(gamma), full: round2(full) };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
