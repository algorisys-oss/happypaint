/**
 * Per-dab amounts for the live wet brushes (v0.195.2): how much water and
 * pigment a dab carries, how full the brush still is, and how hard a drying
 * brush bites into the paper tooth. Pure maths, so it's unit-tested here and
 * the GPU side only consumes the numbers.
 *
 * Model (after the Watercolor Playground's reservoir, MIT): a stroke starts
 * fully loaded and empties exponentially with the distance travelled, down to
 * a floor (a brush never paints nothing). Water runs out first; then it turns
 * into a dry brush that only touches the paper's ridges, and pressing harder
 * reaches into the valleys.
 */

/** Travel (in brush diameters) per unit of `0.5 + water` before the brush is
 *  down to ~1/e of its load. Watercolor Live (water 1.0) → 30 diameters, so
 *  an ordinary wash stroke stays full and only long strokes run dry. */
const RESERVOIR_DIAMETERS = 20;
/** A brush never runs completely dry. */
const RESERVOIR_FLOOR = 0.25;
/**
 * Water a dab sets the paper to (it's deposited with MAX blending, so this is
 * a level, not an increment). A mid-pressure Watercolor Live stroke lands near
 * the ~2.4 it used to reach by additive pile-up (~13 overlapping dabs × 0.26,
 * saturating at the 2.5 clamp), so washes spread as before, while a light
 * touch now really is wetter or drier than a firm one.
 */
const WATER_LEVEL = 3.0;

export interface WetFluid {
  water: number;
  pigment: number;
  rewet?: number;
  oil?: boolean;
}

/** How full the brush still is (FLOOR..1) after `travel` px of stroke. */
export function wetReservoir(travel: number, size: number, water: number): number {
  const tau = Math.max(1, size) * RESERVOIR_DIAMETERS * (0.5 + Math.max(0, water));
  return RESERVOIR_FLOOR + (1 - RESERVOIR_FLOOR) * Math.exp(-Math.max(0, travel) / tau);
}

/** Dry-brush strength 0..1: off while the brush holds over 0.55 of its load,
 *  full at 0.35 (Watercolor Live: ~31 → ~60 diameters). The shader slides the
 *  paper threshold in with it, so the skip grows from nothing. */
export function dryBrush(reservoir: number): number {
  return Math.min(1, Math.max(0, (0.55 - reservoir) / 0.2));
}

/** Paper height a drying dab must reach (0..1, high = ridge; the paper
 *  tiles' median is ~0.5). Pressing harder lowers it, so firm strokes reach
 *  into the valleys, but even full pressure leaves the deepest third bare
 *  (the Playground's 0.74 − 0.45p sank below most of our tooth at the
 *  ~0.95 pressure a mouse synthesizes, and the skip vanished). */
export function dryGrainThreshold(pressure: number, water: number): number {
  const p = Math.max(0, Math.min(1, pressure));
  return 0.8 - 0.3 * p - 0.05 * Math.min(1, Math.max(0, water));
}

/** Water level, pigment load and re-wet lift for one dab. Oil keeps its
 *  tuned behaviour: a full brush for the whole stroke. */
export function wetDabAmounts(
  fluid: WetFluid,
  pressure: number,
  reservoir: number,
): { water: number; pigment: number; rewet: number } {
  const p = Math.max(0, Math.min(1, pressure));
  const r = fluid.oil ? 1 : reservoir;
  // Water stays full while the brush is at least 3/4 loaded, then runs out
  // (gone at 0.45) well before the pigment does: the dry-brush tail has to be
  // nearly dry, or water diffuses into the skipped valleys and carries the
  // pigment in.
  const wet = Math.min(1, Math.max(0, (r - 0.45) / 0.3));
  return {
    // Light touch = watery wash, firm = more pigment.
    water: Math.min(2.5, fluid.water * (0.45 + 0.55 * p) * WATER_LEVEL * wet),
    // Diffusion spreads this mass over ~3x the stroke area, so deposits must
    // be concentrated or every wash dries pale (per-dab amounts are tuned
    // against the dense 6%-of-size dab spacing).
    pigment: fluid.pigment * (0.3 + 0.7 * p) * 0.55 * r,
    // Firm pressure dissolves dried paint faster, like scrubbing with water.
    rewet: (fluid.rewet ?? 0) * (0.35 + 0.65 * p) * 0.08,
  };
}

/** The brush's tip orientation knobs, as the dry stamp reads them. */
export interface WetTipForm {
  /** Dynamics rotation source; absent = pen-tilt azimuth (the dry default). */
  source?: 'angle' | 'twist' | 'none' | string;
  /** Fixed offset added to the source (radians). */
  offset?: number;
  /** Static tip angle (radians, y-down; see tipAngleRadOf). */
  angle: number;
  /** Pen-tilt strength; 0 = tilt never turns the tip. */
  tiltStrength: number;
}

/**
 * A live dab's tip rotation (radians), matching the dry stamp's
 * `BrushEngine.orientation`: the rotation source (stroke direction, barrel
 * twist, pen-tilt azimuth, or none) plus its offset and the static tip angle.
 * Random jitter/spin are left out — the sim is deterministic per recorded
 * stroke, and a live wash has no use for a scattered nib.
 */
export function wetDabRotation(
  form: WetTipForm,
  dirAngle: number,
  p: { twist?: number; tiltX?: number; tiltY?: number },
): number {
  let rot = 0;
  if (form.source === 'angle') rot = dirAngle;
  else if (form.source === 'twist') rot = ((((p.twist ?? 0) % 360) + 360) % 360) / 360 * Math.PI * 2;
  else if (form.source !== 'none') {
    const tx = p.tiltX ?? 0;
    const ty = p.tiltY ?? 0;
    if (form.tiltStrength > 0 && Math.hypot(tx, ty) >= 1e-4) rot = Math.atan2(ty, tx);
  }
  if (form.offset) rot += form.offset;
  return rot + form.angle;
}
