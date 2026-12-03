/**
 * pressure-profile — the pen pressure along a freehand stroke, by arc length,
 * so a stroke that is re-drawn as an ideal shape keeps the hand's pressure.
 *
 * Used where a stroke is replaced by a cleaner one: QuickShape (hold to snap
 * to a line, ellipse, rectangle, polygon) and the Hard perspective line. Both
 * used to re-stroke at full pressure, so a light sketch line came out bold
 * (artist feedback round 45). The re-drawn path takes the pressure found at
 * the same *fraction* of the original stroke's length: a stroke pressed
 * lightly stays light, a taper at the end stays at the end.
 */

export interface PressureProfile {
  /** Cumulative arc length at each sample, from 0. */
  len: number[];
  /** Pressure (0..1, after the input pipeline's curve) at each sample. */
  p: number[];
  last: { x: number; y: number } | null;
}

export function newPressureProfile(): PressureProfile {
  return { len: [], p: [], last: null };
}

/** Add a sample (a point of the stroke as painted). */
export function addPressureSample(pr: PressureProfile, x: number, y: number, pressure: number): void {
  if (!Number.isFinite(pressure)) return;
  const d = pr.last ? Math.hypot(x - pr.last.x, y - pr.last.y) : 0;
  pr.len.push((pr.len.length ? pr.len[pr.len.length - 1] : 0) + d);
  pr.p.push(Math.max(0, Math.min(1, pressure)));
  pr.last = { x, y };
}

/** Pressure at fraction `f` (0..1) of the stroke's length; null if no samples. */
export function pressureAt(pr: PressureProfile, f: number): number | null {
  const n = pr.p.length;
  if (!n) return null;
  const total = pr.len[n - 1];
  if (n === 1 || total <= 0) return pr.p.reduce((a, b) => a + b, 0) / n;
  const s = Math.max(0, Math.min(1, f)) * total;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pr.len[mid] <= s) lo = mid;
    else hi = mid;
  }
  const span = pr.len[hi] - pr.len[lo];
  const t = span > 0 ? (s - pr.len[lo]) / span : 0;
  return pr.p[lo] + (pr.p[hi] - pr.p[lo]) * t;
}

/**
 * One pressure per point of `path`, from the profile at the same fraction of
 * length. `fallback` (full pressure) when the profile is empty — the Shape
 * tool, which has no freehand stroke to copy.
 */
export function pathPressures(path: readonly { x: number; y: number }[], pr: PressureProfile | null, fallback = 1): number[] {
  if (!pr || !pr.p.length || !path.length) return path.map(() => fallback);
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = cum[cum.length - 1];
  return path.map((_, i) => pressureAt(pr, total > 0 ? cum[i] / total : 0) ?? fallback);
}
