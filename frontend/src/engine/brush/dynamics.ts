/**
 * dynamics — Krita-style brush dynamics: sensors → response curves → parameters.
 *
 * Each per-stamp parameter (size, flow, …) can be driven by one or more
 * *sensors* (pressure, speed, tilt, drawing angle, distance, fade, random),
 * each passed through an editable *curve* that remaps the sensor's 0..1 value.
 * Bindings combine multiplicatively (Krita's default), yielding a 0..1
 * multiplier applied to the parameter's base value.
 *
 * The legacy scalar dynamics (sizePressure/flowPressure/pressureCurve/
 * tiltStrength) remain the default path in the brush engine; a brush only uses
 * this system for parameters it explicitly binds via `BrushDynamics`.
 */

export type SensorType =
  | 'pressure'
  | 'speed'
  | 'tilt'
  | 'twist'
  | 'angle'
  | 'distance'
  | 'fade'
  | 'random';

/** A response-curve control point; both axes are 0..1, x ascending. */
export interface CurvePoint {
  x: number;
  y: number;
}

/**
 * How a curve is interpolated between its control points. `linear` joins points
 * with straight segments (the original behaviour); `smooth` runs a monotone
 * cubic (Fritsch–Carlson) spline through them — smooth, passing through every
 * point and never overshooting [0,1]. For 2-point curves the two are identical.
 */
export type CurveInterp = 'linear' | 'smooth';

export interface SensorBinding {
  sensor: SensorType;
  /** Remaps the sensor's 0..1 value to a 0..1 output. */
  curve: CurvePoint[];
  /** Interpolation between control points (default `linear`). */
  interp?: CurveInterp;
  /**
   * Output range: the curve's 0..1 result maps onto [min, max] (default 0..1,
   * i.e. the curve value passes through unchanged). Lets a binding scale a
   * parameter between a floor and a ceiling without baking it into the curve —
   * Krita's per-sensor strength min/max.
   */
  min?: number;
  max?: number;
}

/**
 * How multiple bindings on one parameter combine. Krita's curve modes; default
 * `multiply` (each binding scales the result). `add`/`max`/`min` are useful when
 * sensors should reinforce rather than gate each other.
 */
export type CombineMode = 'multiply' | 'add' | 'max' | 'min';

/** How a stamp's rotation is chosen (rotation is an angle, not a 0..1 factor). */
export interface RotationDynamic {
  /** tilt = pen tilt azimuth (default), angle = stroke direction, twist = pen
   *  barrel rotation, none = 0. */
  source: 'tilt' | 'angle' | 'twist' | 'none';
  /** Random rotation added each stamp, 0..1 → ±jitter·π. */
  jitter?: number;
  /** Fixed rotation (radians) added to the resolved source angle — aligns an
   *  anisotropic tip whose marks sit off-axis (e.g. a bristle rake whose hairs
   *  run 90° from the tip's local X, so `offset = π/2` makes them streak *along*
   *  the stroke instead of across it). */
  offset?: number;
}

/** Per-dab colour dynamics: random HSV jitter (each 0..1: hue as a fraction of
 *  the wheel) plus a deterministic pressure→darken (Krita-style sensor colour). */
export interface ColorDynamic {
  hue?: number;
  sat?: number;
  val?: number;
  /** Pressure → darken (0..1): at full pressure the dab's value is scaled by
   *  `1 - pressureDarken`, so a harder press lays down a deeper colour. */
  pressureDarken?: number;
  /** Directional hue sweep along the stroke: adds `hueShift` (−1..1, a signed
   *  fraction of the colour wheel) × the driver to the dab's hue, so a single
   *  stroke gradates hue — e.g. a marigold petal running yellow→orange→red.
   *  Deterministic (not random), applied on top of any `hue` jitter. */
  hueShift?: number;
  /** Two-colour load: the dab colour blends from the brush's current colour
   *  (base) toward `toColor` (RGB 0..1) along the driver — a literal "yellow at
   *  the base, red at the tip" paint load. Applied before hue/sat/val jitter and
   *  {@link hueShift}. */
  toColor?: [number, number, number];
  /** What drives {@link hueShift} and {@link toColor}: stroke `fade` (0 at start
   *  → 1, the default) or pen `pressure`. */
  hueShiftSource?: 'fade' | 'pressure';
}

export interface BrushDynamics {
  size?: SensorBinding[];
  /** How `size` bindings combine (default multiply). */
  sizeCombine?: CombineMode;
  flow?: SensorBinding[];
  /** How `flow` bindings combine (default multiply). */
  flowCombine?: CombineMode;
  /** Edge hardness multiplier (0..1 × the base hardness, per dab). */
  hardness?: SensorBinding[];
  hardnessCombine?: CombineMode;
  /** Ellipse squash multiplier on the dab's aspect (1 = round, <1 = thinner). */
  ratio?: SensorBinding[];
  ratioCombine?: CombineMode;
  /** Added per-dab rotation: combined 0..1 × 2π turns, on top of `rotation`. */
  spin?: SensorBinding[];
  spinCombine?: CombineMode;
  rotation?: RotationDynamic;
  /** Random per-stamp position scatter, as a fraction of brush size. */
  scatter?: number;
  color?: ColorDynamic;
}

/** Per-stamp sampled stroke state the sensors read from. */
export interface DynamicsState {
  pressure: number;
  speed: number;
  tilt: number;
  /** Pen barrel rotation mapped to 0..1 (0 = 0°, 1 = 360°). 0 without a sensor. */
  twist: number;
  /** Stroke direction mapped to 0..1 (0 = −180°, 1 = +180°). */
  angle: number;
  /** Periodic 0..1 along the stroke. */
  distance: number;
  /** 0 at stroke start → 1 once past the fade length. */
  fade: number;
  random: number;
}

const LINEAR: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

/**
 * Monotone cubic (Fritsch–Carlson) tangents for a point set, memoized per
 * array. `evalCurve(..., 'smooth')` runs per stamp, so we cache the derived
 * tangents keyed on the points array; the curve editor emits a fresh array on
 * every edit, so identity-keyed caching stays correct without re-deriving.
 */
const tangentCache = new WeakMap<CurvePoint[], number[]>();

function monotoneTangents(pts: CurvePoint[]): number[] {
  const cached = tangentCache.get(pts);
  if (cached) return cached;
  const n = pts.length;
  const secant = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x || 1;
    secant[i] = (pts[i + 1].y - pts[i].y) / dx;
  }
  const m = new Array<number>(n);
  m[0] = secant[0];
  m[n - 1] = secant[n - 2];
  for (let i = 1; i < n - 1; i++) {
    // A flat segment on either side forces a flat tangent (avoids overshoot).
    m[i] = secant[i - 1] * secant[i] <= 0 ? 0 : (secant[i - 1] + secant[i]) / 2;
  }
  // Fritsch–Carlson monotonicity clamp: keep (α,β) inside the circle of radius 3.
  for (let i = 0; i < n - 1; i++) {
    const s = secant[i];
    if (s === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / s;
    const b = m[i + 1] / s;
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * s;
      m[i + 1] = t * b * s;
    }
  }
  tangentCache.set(pts, m);
  return m;
}

/**
 * Curve lookup, clamped flat beyond the end points. `linear` (default) joins
 * points with straight segments; `smooth` uses a monotone cubic spline.
 */
export function evalCurve(curve: CurvePoint[], x: number, interp: CurveInterp = 'linear'): number {
  const pts = curve.length >= 2 ? curve : LINEAR;
  if (x <= pts[0].x) return pts[0].y;
  const last = pts[pts.length - 1];
  if (x >= last.x) return last.y;
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i].x) {
      const a = pts[i - 1];
      const b = pts[i];
      const span = b.x - a.x || 1;
      const t = (x - a.x) / span;
      if (interp !== 'smooth') return a.y + (b.y - a.y) * t;
      // Hermite basis on [a,b] with the monotone tangents (scaled by span).
      const m = monotoneTangents(pts);
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      return h00 * a.y + h10 * span * m[i - 1] + h01 * b.y + h11 * span * m[i];
    }
  }
  return last.y;
}

export function sensorValue(sensor: SensorType, s: DynamicsState): number {
  switch (sensor) {
    case 'pressure':
      return s.pressure;
    case 'speed':
      return s.speed;
    case 'tilt':
      return s.tilt;
    case 'twist':
      return s.twist;
    case 'angle':
      return s.angle;
    case 'distance':
      return s.distance;
    case 'fade':
      return s.fade;
    case 'random':
      return s.random;
  }
}

/** Map one binding's curve output onto its [min,max] range (default 0..1). */
function bindingValue(b: SensorBinding, s: DynamicsState): number {
  const c = evalCurve(b.curve, sensorValue(b.sensor, s), b.interp);
  const lo = b.min ?? 0;
  const hi = b.max ?? 1;
  return lo + (hi - lo) * c;
}

/** Combined multiplier for a set of bindings (empty/undefined → 1). */
export function evalBindings(
  bindings: SensorBinding[] | undefined,
  s: DynamicsState,
  mode: CombineMode = 'multiply',
): number {
  if (!bindings || bindings.length === 0) return 1;
  if (bindings.length === 1) return bindingValue(bindings[0], s);
  switch (mode) {
    case 'add': {
      let v = 0;
      for (const b of bindings) v += bindingValue(b, s);
      return v;
    }
    case 'max': {
      let v = -Infinity;
      for (const b of bindings) v = Math.max(v, bindingValue(b, s));
      return v;
    }
    case 'min': {
      let v = Infinity;
      for (const b of bindings) v = Math.min(v, bindingValue(b, s));
      return v;
    }
    default: {
      let v = 1;
      for (const b of bindings) v *= bindingValue(b, s);
      return v;
    }
  }
}
