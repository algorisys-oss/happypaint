/**
 * curve — the maths of the Motion panel's curve editor (animation A1, slice 4).
 *
 * A property's keys draw a graph of value over time. Each span between two
 * keys has an ease; a bezier ease has two control points, in the span's own
 * box: x 0..1 across its frames, y 0..1 from the first value to the second
 * (outside 0..1 = past them). Every edit returns a new motion.
 *
 * Pure: no GL, no store.
 */

import { bezierParam, easeValue, evaluateTrack, NAMED_BEZIERS, setKey, type Ease, type Key } from './keyframes';
import { cloneMotion, keyWithEase, MOTION_PROPS, type AnimMotion, type MotionProp } from './motion';

export type Bez = [number, number, number, number];

/** Control points that draw a straight line. */
const LINEAR: Bez = [1 / 3, 1 / 3, 2 / 3, 2 / 3];

/** The span's control points, or null when it has none to show (Hold, and the
 *  bounces, which no single curve draws). */
export function controlsOf(k: Pick<Key, 'ease' | 'bez'>): Bez | null {
  switch (k.ease) {
    case undefined:
    case 'linear':
      return [...LINEAR];
    case 'ease':
    case 'easeIn':
    case 'easeOut':
      return [...NAMED_BEZIERS[k.ease]];
    case 'bezier':
      return k.bez ? [...k.bez] : [...LINEAR];
    default:
      return null;
  }
}

export interface EasePreset {
  id: string;
  label: string;
  ease: Ease;
  bez?: Bez;
}

const bz = (id: string, label: string, ...bez: Bez): EasePreset => ({ id, label, ease: 'bezier', bez });

/** The ease library: the usual Penner families as curves, plus the two that
 *  swing several times. In = starts slow, Out = ends slow. */
export const EASE_PRESETS: readonly EasePreset[] = [
  { id: 'linear', label: 'Linear', ease: 'linear' },
  { id: 'hold', label: 'Hold', ease: 'hold' },
  { id: 'ease', label: 'Ease in and out', ease: 'ease' },
  { id: 'easeIn', label: 'Ease in', ease: 'easeIn' },
  { id: 'easeOut', label: 'Ease out', ease: 'easeOut' },
  bz('sineIn', 'Sine in', 0.12, 0, 0.39, 0),
  bz('sineOut', 'Sine out', 0.61, 1, 0.88, 1),
  bz('sineInOut', 'Sine in and out', 0.37, 0, 0.63, 1),
  bz('cubicIn', 'Cubic in', 0.32, 0, 0.67, 0),
  bz('cubicOut', 'Cubic out', 0.33, 1, 0.68, 1),
  bz('cubicInOut', 'Cubic in and out', 0.65, 0, 0.35, 1),
  bz('quintIn', 'Quint in', 0.64, 0, 0.78, 0),
  bz('quintOut', 'Quint out', 0.22, 1, 0.36, 1),
  bz('quintInOut', 'Quint in and out', 0.83, 0, 0.17, 1),
  bz('expoIn', 'Expo in', 0.7, 0, 0.84, 0),
  bz('expoOut', 'Expo out', 0.16, 1, 0.3, 1),
  bz('expoInOut', 'Expo in and out', 0.87, 0, 0.13, 1),
  bz('backIn', 'Back in (winds up)', 0.36, 0, 0.66, -0.56),
  bz('backOut', 'Back out (overshoots)', 0.34, 1.56, 0.64, 1),
  bz('backInOut', 'Back in and out', 0.68, -0.6, 0.32, 1.6),
  { id: 'bounceOut', label: 'Bounce out (lands)', ease: 'bounceOut' },
  { id: 'bounceIn', label: 'Bounce in', ease: 'bounceIn' },
  { id: 'elasticOut', label: 'Elastic out (springs)', ease: 'elasticOut' },
  { id: 'elasticIn', label: 'Elastic in', ease: 'elasticIn' },
];

/** What to call a key's ease: a preset's name, or Custom curve. */
export function easeLabel(k: Pick<Key, 'ease' | 'bez'>): string {
  const ease = k.ease ?? 'linear';
  const hit = EASE_PRESETS.find(
    (p) => p.ease === ease && (ease !== 'bezier' || (!!k.bez && p.bez!.every((v, i) => Math.abs(v - k.bez![i]) < 1e-6))),
  );
  return hit?.label ?? 'Custom curve';
}

/** An SVG path of an ease in a w × h box (y up), for a preset's picture. The
 *  middle half of the height is 0..1, so overshoot stays inside. */
export function easePath(e: Pick<Key, 'ease' | 'bez'>, w: number, h: number, steps = 32): string {
  const y = (v: number) => h * (0.78 - 0.56 * v);
  if (e.ease === 'hold') return `M0 ${y(0)}H${w}V${y(1)}`;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    d += `${i ? 'L' : 'M'}${(u * w).toFixed(2)} ${y(easeValue(e.ease, u, e.bez)).toFixed(2)}`;
  }
  return d;
}

/** The span around time t on a key list: the last key at or before t (else
 *  the first), and the one after it. */
export function spanAt(keys: readonly Key[] | undefined, t: number): { key: Key; next: Key | undefined; prev: Key | undefined } | null {
  if (!keys?.length) return null;
  let i = 0;
  for (let j = 0; j < keys.length; j++) if (keys[j].t <= t) i = j;
  return { key: keys[i], next: keys[i + 1], prev: keys[i - 1] };
}

/** Set the ease of the keys at t on the given properties (those with no key
 *  there are left alone). */
export function withSpanEase(m: AnimMotion | undefined, props: readonly MotionProp[], t: number, ease: Ease, bez?: Bez): AnimMotion | undefined {
  const out = cloneMotion(m);
  if (!out) return out;
  for (const p of MOTION_PROPS) {
    if (props.includes(p) && out[p]) out[p] = out[p].map((k) => (k.t === t ? keyWithEase(k, ease, bez) : k));
  }
  return out;
}

/**
 * Move one property's key: to a whole frame strictly between its neighbours
 * (and inside 0..last), with a new value. Returns the motion and where it went.
 */
export function withPropKeyMoved(m: AnimMotion | undefined, prop: MotionProp, from: number, to: number, v: number, last: number): { motion: AnimMotion | undefined; t: number } {
  const out = cloneMotion(m);
  const ks = out?.[prop];
  const i = ks?.findIndex((k) => k.t === from) ?? -1;
  if (!out || !ks || i < 0) return { motion: out, t: from };
  const lo = i > 0 ? ks[i - 1].t + 1 : 0;
  const hi = i < ks.length - 1 ? ks[i + 1].t - 1 : Math.max(from, last);
  const t = Math.max(lo, Math.min(hi, Math.round(to)));
  ks[i] = { ...ks[i], t, v: Number.isFinite(v) ? v : ks[i].v };
  return { motion: out, t };
}

/**
 * Add a key ON the curve at t, so the motion does not change: the span's
 * bezier is cut in two there (de Casteljau). A Hold stays a hold on both
 * sides; a bounce cannot be cut and goes straight from the new key.
 */
export function withKeyOnCurve(m: AnimMotion | undefined, prop: MotionProp, t: number): AnimMotion | undefined {
  const out = cloneMotion(m);
  const ks = out?.[prop];
  if (!out || !ks?.length || ks.some((k) => k.t === t)) return out;
  const v = evaluateTrack(ks, t)!;
  const { key: a, next: b } = spanAt(ks, t)!;
  if (!b || t < a.t) {
    out[prop] = setKey(ks, { t, v });
    return out;
  }
  if (a.ease === 'hold') {
    out[prop] = setKey(ks, { t, v, ease: 'hold' });
    return out;
  }
  const c = controlsOf(a);
  if (!c || !a.ease || a.ease === 'linear') {
    out[prop] = setKey(ks, { t, v });
    return out;
  }
  const u = (t - a.t) / (b.t - a.t);
  const s = bezierParam(c[0], c[2], u);
  const mix = (p: number, q: number) => p + (q - p) * s;
  const cut = (p1: number, p2: number) => {
    const ab = mix(0, p1);
    const bc = mix(p1, p2);
    const cd = mix(p2, 1);
    const abc = mix(ab, bc);
    const bcd = mix(bc, cd);
    return { left: [ab, abc], at: mix(abc, bcd), right: [bcd, cd] };
  };
  const x = cut(Math.min(1, Math.max(0, c[0])), Math.min(1, Math.max(0, c[2])));
  const y = cut(c[1], c[3]);
  // Each half in its own box. A half that rises by nothing has no box to
  // measure in; it runs flat either way.
  const part = (v0: number, from: number, size: number) => (Math.abs(size) < 1e-9 ? 0 : (v0 - from) / size);
  const left: Bez = [part(x.left[0], 0, x.at), part(y.left[0], 0, y.at), part(x.left[1], 0, x.at), part(y.left[1], 0, y.at)];
  const right: Bez = [part(x.right[0], x.at, 1 - x.at), part(y.right[0], y.at, 1 - y.at), part(x.right[1], x.at, 1 - x.at), part(y.right[1], y.at, 1 - y.at)];
  out[prop] = setKey(
    ks.map((k) => (k.t === a.t ? keyWithEase(k, 'bezier', left) : k)),
    { t, v, ease: 'bezier', bez: right },
  );
  return out;
}

/**
 * Smooth: make the curve pass through the key at t without a corner. The slope
 * is the one from the key before to the key after; at a peak, a dip or an end
 * it is flat, so the value never runs past the key.
 */
export function withSmoothKey(m: AnimMotion | undefined, prop: MotionProp, t: number): AnimMotion | undefined {
  const out = cloneMotion(m);
  const ks = out?.[prop];
  const i = ks?.findIndex((k) => k.t === t) ?? -1;
  if (!out || !ks || i < 0) return out;
  const k = ks[i];
  const prev = ks[i - 1];
  const next = ks[i + 1];
  const turns = !prev || !next || (k.v - prev.v) * (next.v - k.v) <= 0;
  const slope = turns ? 0 : (next.v - prev.v) / (next.t - prev.t);
  // A handle a third of the way along its span, on the tangent line.
  const rise = (a: Key, b: Key) => (b.v === a.v ? 0 : (slope * ((b.t - a.t) / 3)) / (b.v - a.v));
  if (prev) {
    const c = controlsOf(prev) ?? LINEAR;
    ks[i - 1] = keyWithEase(prev, 'bezier', [c[0], c[1], 2 / 3, 1 - rise(prev, k)]);
  }
  if (next) {
    const c = controlsOf(k) ?? LINEAR;
    ks[i] = keyWithEase(k, 'bezier', [1 / 3, rise(k, next), c[2], c[3]]);
  }
  return out;
}

/** Round tick steps (1, 2, 5 × 10ⁿ) so about `want` of them cover `span`. */
export function tickStep(span: number, want: number, whole = false): number {
  const raw = Math.max(span / Math.max(1, want), whole ? 1 : 1e-6);
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = [1, 2, 5, 10].find((k) => k * p >= raw - 1e-12)!;
  return n * p;
}

/** Lowest and highest value of a key list's curve between two times. */
export function valueRange(keys: readonly Key[], from: number, to: number, steps = 160): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  const see = (v: number | undefined) => {
    if (v === undefined) return;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  };
  for (let i = 0; i <= steps; i++) see(evaluateTrack(keys, from + ((to - from) * i) / steps));
  for (const k of keys) if (k.t >= from && k.t <= to) see(k.v);
  return lo > hi ? [0, 0] : [lo, hi];
}
