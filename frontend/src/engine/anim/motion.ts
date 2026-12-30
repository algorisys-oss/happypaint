/**
 * motion — keyframed movement of a whole track (animation phase A1, slice 1;
 * docs/animation-pro-plan.md §A1).
 *
 * A node's `animMotion` holds one key list per property. Values are kept in
 * the units the artist types — document pixels for X / Y, degrees for
 * rotation, percent for scale and opacity — and converted only when the
 * compositor asks (`motionAt`). The picture moves; the pixels never do, so
 * removing every key restores the drawing exactly (the out-of-pegs rule,
 * docs/architecture.md §9.9).
 *
 * Pure data and maths, no imports beyond the key maths: testable without a
 * GL context, and plain JSON for every serializer.
 */

import { evaluateTrack, removeKey, setKey, type Ease, type Key } from './keyframes';

export type MotionProp = 'x' | 'y' | 'rot' | 'scale' | 'opacity';

/** Every keyable property, in the order the panel lists them. */
export const MOTION_PROPS: readonly MotionProp[] = ['x', 'y', 'rot', 'scale', 'opacity'];

/** The value of a property with no keys: where the drawing sits as drawn. */
export const MOTION_REST: Record<MotionProp, number> = { x: 0, y: 0, rot: 0, scale: 100, opacity: 100 };

export interface AnimMotion {
  x?: Key[];
  y?: Key[];
  rot?: Key[];
  scale?: Key[];
  opacity?: Key[];
  /** The point rotation and scale turn about, in document px (absent ⇒ the
   *  canvas centre). */
  pivot?: [number, number];
}

/** What the compositor needs at one moment: doc px, radians, factors. */
export interface MotionAt {
  dx: number;
  dy: number;
  rot: number;
  scale: number;
  opacity: number;
  /** Pivot in document px. */
  px: number;
  py: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** True when the node has at least one key on any property. */
export function hasMotion(m: AnimMotion | undefined | null): boolean {
  return !!m && MOTION_PROPS.some((p) => (m[p]?.length ?? 0) > 0);
}

/** The artist-unit value of one property at time t (its rest value when it
 *  has no keys). */
export function motionValue(m: AnimMotion | undefined | null, prop: MotionProp, t: number): number {
  const v = evaluateTrack(m?.[prop] ?? [], t);
  return v ?? MOTION_REST[prop];
}

/**
 * The transform at time t, or null when nothing is keyed (draw in place, at
 * no cost). Rotation is not wrapped: a 0° → 720° span spins twice, which is
 * what a key at 720 means. Scale stays positive and opacity in 0..1 even when
 * an overshooting ease leaves the keyed range.
 */
export function motionAt(m: AnimMotion | undefined | null, t: number, doc: { width: number; height: number }): MotionAt | null {
  if (!hasMotion(m)) return null;
  // Rotation interpolates on the plain number line, so 350 → 10 turns back
  // 340° and 0 → 720 spins twice: the number typed is the turn you get.
  const rot = motionValue(m, 'rot', t);
  const pivot = m!.pivot;
  return {
    dx: motionValue(m, 'x', t),
    dy: motionValue(m, 'y', t),
    rot: (rot * Math.PI) / 180,
    scale: Math.max(0.001, motionValue(m, 'scale', t) / 100),
    opacity: clamp(motionValue(m, 'opacity', t) / 100, 0, 1),
    px: pivot && Number.isFinite(pivot[0]) ? pivot[0] : doc.width / 2,
    py: pivot && Number.isFinite(pivot[1]) ? pivot[1] : doc.height / 2,
  };
}

/** True when this moment changes nothing (a fully rested track). */
export function isRest(a: MotionAt): boolean {
  return a.dx === 0 && a.dy === 0 && a.rot === 0 && a.scale === 1 && a.opacity === 1;
}

/** The key on `prop` exactly at time t, if any. */
export function keyAt(m: AnimMotion | undefined | null, prop: MotionProp, t: number): Key | undefined {
  return m?.[prop]?.find((k) => k.t === t);
}

/** Every time that holds a key on any property, ascending (timeline diamonds). */
export function keyTimes(m: AnimMotion | undefined | null): number[] {
  if (!m) return [];
  const s = new Set<number>();
  for (const p of MOTION_PROPS) for (const k of m[p] ?? []) if (Number.isFinite(k.t)) s.add(k.t);
  return [...s].sort((a, b) => a - b);
}

/** A deep copy: key arrays are shared between history entries and the store,
 *  so nobody may hold a live reference into another's motion. */
export function cloneMotion(m: AnimMotion | undefined | null): AnimMotion | undefined {
  if (!m) return undefined;
  const out: AnimMotion = {};
  for (const p of MOTION_PROPS) {
    const ks = m[p];
    if (ks && ks.length) out[p] = ks.map((k) => ({ ...k, ...(k.bez ? { bez: [...k.bez] as Key['bez'] } : {}) }));
  }
  if (m.pivot) out.pivot = [m.pivot[0], m.pivot[1]];
  return hasMotion(out) || out.pivot ? out : undefined;
}

/**
 * Read a stored motion defensively (files can be hand-edited or come from a
 * newer app): keep finite keys of known properties, known eases, four-number
 * handles. Returns undefined when nothing usable is left.
 */
export function sanitizeMotion(raw: unknown): AnimMotion | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const eases: readonly Ease[] = ['hold', 'linear', 'ease', 'easeIn', 'easeOut', 'bezier'];
  const out: AnimMotion = {};
  for (const p of MOTION_PROPS) {
    const list = r[p];
    if (!Array.isArray(list)) continue;
    const keys: Key[] = [];
    for (const k of list) {
      if (!k || typeof k !== 'object') continue;
      const { t, v, ease, bez } = k as Record<string, unknown>;
      if (typeof t !== 'number' || typeof v !== 'number' || !Number.isFinite(t) || !Number.isFinite(v)) continue;
      const key: Key = { t, v };
      if (typeof ease === 'string' && (eases as readonly string[]).includes(ease)) key.ease = ease as Ease;
      if (Array.isArray(bez) && bez.length === 4 && bez.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        key.bez = [bez[0], bez[1], bez[2], bez[3]];
      }
      keys.push(key);
    }
    if (keys.length) out[p] = keys.sort((a, b) => a.t - b.t);
  }
  const pv = r.pivot;
  if (Array.isArray(pv) && pv.length === 2 && pv.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    out.pivot = [pv[0], pv[1]];
  }
  return hasMotion(out) || out.pivot ? out : undefined;
}

/** A new motion with `prop` keyed to `v` at time t (replacing a key there). */
export function withKey(m: AnimMotion | undefined | null, prop: MotionProp, t: number, v: number, ease?: Ease): AnimMotion {
  const out = cloneMotion(m) ?? {};
  out[prop] = setKey(out[prop] ?? [], { t, v, ...(ease ? { ease } : {}) });
  return out;
}

/** A new motion without the key on `prop` at t (undefined when nothing remains). */
export function withoutKey(m: AnimMotion | undefined | null, prop: MotionProp, t: number): AnimMotion | undefined {
  const out = cloneMotion(m) ?? {};
  const left = removeKey(out[prop] ?? [], t);
  if (left.length) out[prop] = left;
  else delete out[prop];
  return hasMotion(out) || out.pivot ? out : undefined;
}

/**
 * "Add key": key every property at t to the value it has there now, so the
 * pose at t is pinned and later edits elsewhere cannot drift it. A property
 * that already has a key at t keeps it.
 */
export function withPoseKey(m: AnimMotion | undefined | null, t: number): AnimMotion {
  const out = cloneMotion(m) ?? {};
  for (const p of MOTION_PROPS) {
    if (keyAt(out, p, t)) continue;
    out[p] = setKey(out[p] ?? [], { t, v: motionValue(m, p, t) });
  }
  return out;
}

/** A new motion with every key at t removed (undefined when nothing remains). */
export function withoutPoseKey(m: AnimMotion | undefined | null, t: number): AnimMotion | undefined {
  const out = cloneMotion(m);
  if (!out) return undefined;
  for (const p of MOTION_PROPS) {
    const left = (out[p] ?? []).filter((k) => k.t !== t);
    if (left.length) out[p] = left;
    else delete out[p];
  }
  return hasMotion(out) || out.pivot ? out : undefined;
}

/** Set the ease of every key at t (the span that starts there). */
export function withEaseAt(m: AnimMotion | undefined | null, t: number, ease: Ease): AnimMotion | undefined {
  const out = cloneMotion(m);
  if (!out) return out;
  for (const p of MOTION_PROPS) {
    const ks = out[p];
    if (!ks) continue;
    out[p] = ks.map((k) => (k.t === t ? { ...k, ease } : k));
  }
  return out;
}

/** The ease shared by the keys at t, 'mixed' when they differ, or null. */
export function easeAt(m: AnimMotion | undefined | null, t: number): Ease | 'mixed' | null {
  let found: Ease | null = null;
  for (const p of MOTION_PROPS) {
    const k = keyAt(m, p, t);
    if (!k) continue;
    const e = k.ease ?? 'linear';
    if (found && found !== e) return 'mixed';
    found = e;
  }
  return found;
}

/** Move every key at time `from` to `to` (a key already at `to` is replaced). */
export function withKeysMoved(m: AnimMotion | undefined | null, from: number, to: number): AnimMotion | undefined {
  if (from === to) return cloneMotion(m);
  const out = cloneMotion(m);
  if (!out) return out;
  for (const p of MOTION_PROPS) {
    const ks = out[p];
    if (!ks) continue;
    const moving = ks.find((k) => k.t === from);
    if (!moving) continue;
    const rest = ks.filter((k) => k.t !== from && k.t !== to);
    out[p] = setKey(rest, { ...moving, t: to });
  }
  return out;
}
