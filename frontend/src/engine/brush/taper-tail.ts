/**
 * Exit-taper tail — the dabs a tapered stroke holds back until its end is known.
 *
 * With exit taper on, the last `exit` px of a stroke can't be drawn for good
 * while the pen is still moving: the taper ramps them down to a point at the
 * END, and the end keeps moving. The brush engine keeps them deferred and the
 * paint engine draws them live into a preview copy of the stroke, tapered
 * toward the current end, then for real on lift (artist round 32: Comic Inker's
 * ink stopped 26 px short of the nib). Both draws go through `tailFactor` and
 * `buildTail`, so what lands on lift is exactly what was last on screen.
 */
import { FLOATS_PER_INSTANCE } from './stamp-renderer';

export interface DeferredDab {
  /** Distance along the stroke at this dab (doc px). */
  cumDist: number;
  /** The dab's instance block (every symmetry copy) at its BASE radius. */
  data: Float32Array;
}

export interface Taper {
  entry: number;
  exit: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Radius factor for a deferred dab at `cumDist` when the stroke is `total` px
 * long: entry ramp × exit ramp. A degenerate stroke (a tap, no travel) has no
 * direction to taper along, so it is drawn full size — a dot still marks.
 */
export function tailFactor(taper: Taper, cumDist: number, total: number): number {
  if (total <= 1) return 1;
  const entry = taper.entry > 0 ? clamp01(cumDist / taper.entry) : 1;
  const exit = taper.exit > 0 ? clamp01((total - cumDist) / taper.exit) : 1;
  return entry * exit;
}

/**
 * Concatenate deferred dabs into one instance buffer, each scaled by its
 * factor, with the doc-space box they can touch (base radius, so a superset of
 * the tapered draw). The inputs are left as they were — the live tail rebuilds
 * from them on every move.
 */
export function buildTail(
  items: DeferredDab[],
  factorFor: (cumDist: number) => number,
): { data: Float32Array; count: number; bounds: Bounds | null } {
  let total = 0;
  for (const it of items) total += it.data.length;
  const data = new Float32Array(total);
  let bounds: Bounds | null = null;
  let o = 0;
  for (const it of items) {
    data.set(it.data, o);
    const f = factorFor(it.cumDist);
    for (let k = o; k < o + it.data.length; k += FLOATS_PER_INSTANCE) {
      // Same reach as the brush engine's per-dab bounds: radius / √aspect + 1.
      const r = data[k + 2] / Math.sqrt(data[k + 5] || 1) + 1;
      const x = data[k];
      const y = data[k + 1];
      if (!bounds) bounds = { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r };
      else {
        if (x - r < bounds.minX) bounds.minX = x - r;
        if (y - r < bounds.minY) bounds.minY = y - r;
        if (x + r > bounds.maxX) bounds.maxX = x + r;
        if (y + r > bounds.maxY) bounds.maxY = y + r;
      }
      if (f !== 1) data[k + 2] *= f;
    }
    o += it.data.length;
  }
  return { data, count: total / FLOATS_PER_INSTANCE, bounds };
}
