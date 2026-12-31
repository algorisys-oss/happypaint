/**
 * keyframes — the motion core of animation phase A1
 * (docs/animation-pro-plan.md §A1).
 *
 * A TRACK is a list of keys for one numeric property (x, rotation, opacity…).
 * The value at time t is a pure function of the keys and t: no state, no
 * cache, so playback, scrubbing, export and undo always agree.
 *
 * Time is in timeline slots (the same unit as the playhead). It may be
 * fractional, which later lets export render in-betweens at a higher frame
 * rate than the timeline.
 *
 * The ease of a key shapes the span that STARTS at it (Flash, After Effects
 * and Synfig all read it that way): a `hold` key keeps its value until the
 * next key. Pure maths, no imports: testable without a GL context.
 */

export type Ease =
  | 'hold' | 'linear' | 'ease' | 'easeIn' | 'easeOut' | 'bezier'
  /** Several swings in one span, which no single curve can draw (v0.273.0). */
  | 'bounceIn' | 'bounceOut' | 'elasticIn' | 'elasticOut';

/** Every ease a key may carry (files are checked against it). */
export const EASE_NAMES: readonly Ease[] = [
  'hold', 'linear', 'ease', 'easeIn', 'easeOut', 'bezier', 'bounceIn', 'bounceOut', 'elasticIn', 'elasticOut',
];

export interface Key {
  /** Time in timeline slots. */
  t: number;
  v: number;
  /** How the value travels from this key to the next (absent ⇒ linear). */
  ease?: Ease;
  /** `bezier` only: the CSS-style control points [x1, y1, x2, y2]. */
  bez?: [number, number, number, number];
}

export interface TrackOptions {
  /** Degrees: travel the short way round (350° → 10° is +20°). */
  angle?: boolean;
}

/** The named eases as CSS cubic-bezier control points. */
export const NAMED_BEZIERS: Record<'ease' | 'easeIn' | 'easeOut', [number, number, number, number]> = {
  ease: [0.42, 0, 0.58, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
};

/**
 * y of a CSS cubic-bezier(x1, y1, x2, y2) at progress x. y may leave 0..1,
 * which is how overshoot is drawn.
 */
export function cubicBezierEase(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const s = bezierParam(x1, x2, x);
  return 3 * y1 * s * (1 - s) ** 2 + 3 * y2 * s * s * (1 - s) + s ** 3;
}

/**
 * The curve parameter s where a CSS cubic-bezier reaches progress x. Solves
 * x(s) = x with Newton steps, falling back to bisection where the slope is
 * flat. Handles that would make time run backwards are clamped to 0..1.
 */
export function bezierParam(x1: number, x2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Half of a steep curve can need a handle a little outside its own span, and
  // still run forwards all the way (its slope's Bernstein terms say so).
  const forwards = x1 >= 0 && x2 <= 1 && x2 - x1 >= -Math.sqrt(x1 * (1 - x2)) - 1e-9;
  const ax1 = forwards ? x1 : Math.min(1, Math.max(0, x1));
  const ax2 = forwards ? x2 : Math.min(1, Math.max(0, x2));
  const bx = (s: number) => 3 * ax1 * s * (1 - s) ** 2 + 3 * ax2 * s * s * (1 - s) + s ** 3;
  const dbx = (s: number) => 3 * ax1 * (1 - s) ** 2 + 6 * (ax2 - ax1) * s * (1 - s) + 3 * (1 - ax2) * s * s;
  let s = x;
  for (let i = 0; i < 8; i++) {
    const err = bx(s) - x;
    if (Math.abs(err) < 1e-7) break;
    const d = dbx(s);
    if (Math.abs(d) < 1e-6) break;
    s -= err / d;
  }
  if (!(s >= 0 && s <= 1) || Math.abs(bx(s) - x) > 1e-6) {
    let lo = 0;
    let hi = 1;
    s = x;
    for (let i = 0; i < 40; i++) {
      if (bx(s) < x) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
  }
  return s;
}

/** Eased progress 0..1 (or beyond, for overshoot) at linear progress u. */
export function easeValue(ease: Ease | undefined, u: number, bez?: Key['bez']): number {
  switch (ease) {
    case 'hold':
      return u >= 1 ? 1 : 0;
    case 'ease':
    case 'easeIn':
    case 'easeOut': {
      const p = NAMED_BEZIERS[ease];
      return cubicBezierEase(p[0], p[1], p[2], p[3], u);
    }
    case 'bezier':
      return bez ? cubicBezierEase(bez[0], bez[1], bez[2], bez[3], u) : u;
    case 'bounceOut':
      return bounceOut(u);
    case 'bounceIn':
      return 1 - bounceOut(1 - u);
    case 'elasticOut':
      return elasticOut(u);
    case 'elasticIn':
      return 1 - elasticOut(1 - u);
    default:
      return u;
  }
}

/** Penner's bounce: a ball landing on the value, four contacts. */
function bounceOut(u: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < 1 / d) return n * u * u;
  if (u < 2 / d) return n * (u - 1.5 / d) ** 2 + 0.75;
  if (u < 2.5 / d) return n * (u - 2.25 / d) ** 2 + 0.9375;
  return n * (u - 2.625 / d) ** 2 + 0.984375;
}

/** Penner's elastic: a spring that overshoots and settles on the value. */
function elasticOut(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return 2 ** (-10 * u) * Math.sin(((u * 10 - 0.75) * 2 * Math.PI) / 3) + 1;
}

const finite = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);

/** Keys in time order, dropping keys whose time is not a number. */
function ordered(keys: readonly Key[]): Key[] {
  const out = keys.filter((x) => Number.isFinite(x.t));
  let sorted = true;
  for (let i = 1; i < out.length; i++) if (out[i].t < out[i - 1].t) sorted = false;
  return sorted ? out : out.slice().sort((a, b) => a.t - b.t);
}

/**
 * The value of a track at time t, or undefined for a track with no keys (the
 * property is then not animated and keeps its static value).
 */
export function evaluateTrack(keys: readonly Key[], t: number, opts: TrackOptions = {}): number | undefined {
  const ks = ordered(keys);
  if (ks.length === 0) return undefined;
  const first = ks[0];
  if (ks.length === 1 || t <= first.t) return finite(first.v, 0);
  const last = ks[ks.length - 1];
  if (t >= last.t) return finite(last.v, finite(ks[ks.length - 2]?.v ?? 0, 0));
  // Binary search for the span [a, b] with a.t <= t < b.t.
  let lo = 0;
  let hi = ks.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ks[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = ks[lo];
  const b = ks[hi];
  const va = finite(a.v, 0);
  const vb = finite(b.v, va);
  if (t === a.t) return va;
  const span = b.t - a.t;
  const u = span > 0 ? (t - a.t) / span : 1;
  const e = easeValue(a.ease, u, a.bez);
  let delta = vb - va;
  if (opts.angle) delta = ((((delta + 180) % 360) + 360) % 360) - 180;
  return va + delta * e;
}

/**
 * A new key list with `key` set: it replaces a key at the same time (keeping
 * that key's ease and handles unless the new one gives its own), otherwise it
 * is inserted in time order. The input array is not changed, so history can
 * hold the old list.
 */
export function setKey(keys: readonly Key[], key: Key): Key[] {
  const out = keys.slice();
  const i = out.findIndex((x) => x.t === key.t);
  if (i >= 0) {
    const old = out[i];
    out[i] = {
      ...old,
      ...key,
      ease: key.ease ?? old.ease,
      ...(key.bez ?? old.bez ? { bez: key.bez ?? old.bez } : {}),
    };
    return out;
  }
  const at = out.findIndex((x) => x.t > key.t);
  const fresh: Key = { ...key, ease: key.ease ?? 'linear' };
  if (at < 0) out.push(fresh);
  else out.splice(at, 0, fresh);
  return out;
}

/** A new key list without the key at time t. */
export function removeKey(keys: readonly Key[], t: number): Key[] {
  return keys.filter((x) => x.t !== t);
}
