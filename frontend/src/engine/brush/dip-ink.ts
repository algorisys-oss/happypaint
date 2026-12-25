/**
 * Dip-ink mode (v0.256.0): an ink nib that has to be dipped. The nib holds a
 * load of ink (`level`, 1 = just dipped); every dab uses some, more for a wide
 * (hard-pressed) mark than for a hairline. As the load runs low the line pales,
 * and near empty it breaks up into a faint dry scratch — it never stops
 * completely, the way a real dry nib still scratches a trace.
 *
 * Pure functions: the brush engine calls them per dab; the UI owns the level
 * between strokes (state/dip-ink-store.ts). The level a stroke starts with
 * rides in `BrushSettings.dipInk`, so a re-stroke (QuickShape, Shift-line)
 * and a recorded replay start from the same ink.
 */

export interface DipInk {
  /** How much one dip holds, in full-width strokes (see INK_STROKE_PX). */
  perDip: number;
  /** Ink on the nib when the stroke starts, 0..1. */
  level: number;
}

/** A "full-width stroke": this many document px drawn at the brush's full
 *  size empties one stroke's worth of ink. */
export const INK_STROKE_PX = 1000;
export const PER_DIP_MIN = 1;
export const PER_DIP_MAX = 20;
/** Medium: about two to three full-width strokes per dip (user pick). */
export const PER_DIP_DEFAULT = 2.5;

/** Below this level the line starts to pale. */
export const INK_PALE_FROM = 0.4;
/** Below this level the line breaks up into a dry scratch. */
export const INK_DRY_FROM = 0.15;
/** The faintest an empty nib draws (flow factor). */
export const INK_FLOOR = 0.35;

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Length (doc px) of one step of the dry-streak noise: the gaps and specks
 *  of a dry nib come in runs about this long, not dab by dab. */
export const DRY_STREAK_PX = 7;

/**
 * Smooth 1-D value noise along the stroke (0..1), drawn lazily from the
 * stroke's seeded RNG as the stroke moves forward — so a replayed stroke
 * scratches the same way. Used only while the nib is dry.
 */
export class DryStreak {
  private readonly rnd: () => number;
  private base = 0;
  private a: number;
  private b: number;
  constructor(rnd: () => number) {
    this.rnd = rnd;
    this.a = rnd();
    this.b = rnd();
  }
  at(dist: number): number {
    const cell = Math.floor(Math.max(0, dist) / DRY_STREAK_PX);
    // Forward only (a stroke's distance never shrinks); cap the catch-up.
    let steps = Math.min(64, cell - this.base);
    while (steps-- > 0) {
      this.a = this.b;
      this.b = this.rnd();
      this.base++;
    }
    if (cell > this.base) this.base = cell;
    const t = smooth(Math.max(0, dist) / DRY_STREAK_PX - this.base);
    return this.a + (this.b - this.a) * t;
  }
}

/**
 * Per-dab flow and size factors for the ink left on the nib. `streak` is the
 * dry-streak noise at this dab (0..1); it matters only once the nib is dry,
 * where it gates the line into runs of faint specks and gaps.
 */
export function inkFactors(level: number, streak: number): { flow: number; size: number } {
  const l = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 1));
  if (l >= INK_PALE_FROM) return { flow: 1, size: 1 };
  let flow = INK_FLOOR + (1 - INK_FLOOR) * smooth(l / INK_PALE_FROM);
  let size = 1;
  if (l < INK_DRY_FROM) {
    const dry = 1 - l / INK_DRY_FROM; // 0 at the start of dry, 1 when empty
    // Broken line: where the streak noise is under the gate the nib barely
    // touches; the gate rises as the nib empties, so the gaps grow longer.
    const gate = 0.75 * dry - 0.1;
    const touch = smooth((streak - gate) / 0.15 + 0.5);
    flow *= 0.05 + 0.95 * touch;
    // The last ink draws a narrower mark, evenly (no dab-by-dab wobble).
    size = 1 - 0.35 * dry;
  }
  return { flow: Math.max(0.02, flow), size };
}

/**
 * Ink a dab uses: the distance it covers × how wide it is compared with the
 * brush at full size, over one dip's worth of full-width strokes. A press
 * that widens the nib uses ink faster; a hairline sips it (floored so even a
 * hairline empties the nib eventually).
 */
export function inkUse(dist: number, radius: number, brushSize: number, perDip: number): number {
  if (!(dist > 0)) return 0;
  const full = Math.max(0.5, brushSize / 2);
  const width = Math.min(1.5, Math.max(0.15, radius / full));
  const per = Math.min(PER_DIP_MAX, Math.max(PER_DIP_MIN, Number.isFinite(perDip) ? perDip : PER_DIP_DEFAULT));
  return (dist * width) / (per * INK_STROKE_PX);
}

/** Clamp a saved or typed "ink per dip" value. */
export function coercePerDip(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : PER_DIP_DEFAULT;
  return Math.min(PER_DIP_MAX, Math.max(PER_DIP_MIN, n));
}
