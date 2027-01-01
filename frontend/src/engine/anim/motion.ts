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
 * Pure data and maths, no imports beyond the key and route maths: testable without a
 * GL context, and plain JSON for every serializer.
 */

import { EASE_NAMES, evaluateTrack, removeKey, setKey, type Ease, type Key } from './keyframes';
import { cloneRoute, routeAt, sanitizeRoute, type MotionRoute } from './route';

export type MotionProp =
  | 'x' | 'y' | 'rot' | 'scale' | 'opacity'
  /** How far along its route the node is, percent (v0.274.0). */
  | 'along';

/** Every keyable property, in the order the panel lists them. */
export const MOTION_PROPS: readonly MotionProp[] = ['x', 'y', 'rot', 'scale', 'opacity', 'along'];

/** The value of a property with no keys: where the drawing sits as drawn. */
export const MOTION_REST: Record<MotionProp, number> = { x: 0, y: 0, rot: 0, scale: 100, opacity: 100, along: 0 };

export interface AnimMotion {
  x?: Key[];
  y?: Key[];
  rot?: Key[];
  scale?: Key[];
  opacity?: Key[];
  along?: Key[];
  /** The line the pivot follows, drawn on the canvas (v0.274.0). X and Y are
   *  then an offset from it. */
  route?: MotionRoute;
  /** The point rotation and scale turn about, in document px (absent ⇒ the
   *  canvas centre). */
  pivot?: [number, number];
}

/** One node's motion before and after an edit. */
export interface MotionEdit {
  id: string;
  before: AnimMotion | null | undefined;
  after: AnimMotion | null | undefined;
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

/** The values this motion can key: Along only means something on a route. */
export function motionProps(m: AnimMotion | undefined | null): MotionProp[] {
  return MOTION_PROPS.filter((p) => p !== 'along' || !!m?.route);
}

/** True when the node has a route, or at least one key on any property. */
export function hasMotion(m: AnimMotion | undefined | null): boolean {
  return !!m && (!!m.route || MOTION_PROPS.some((p) => (m[p]?.length ?? 0) > 0));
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
  const px = pivot && Number.isFinite(pivot[0]) ? pivot[0] : doc.width / 2;
  const py = pivot && Number.isFinite(pivot[1]) ? pivot[1] : doc.height / 2;
  const on = m!.route ? routeAt(m!.route, motionValue(m, 'along', t) / 100) : null;
  return {
    dx: motionValue(m, 'x', t) + (on ? on.x - px : 0),
    dy: motionValue(m, 'y', t) + (on ? on.y - py : 0),
    rot: (rot * Math.PI) / 180 + (on && m!.route!.orient ? on.angle : 0),
    scale: Math.max(0.001, motionValue(m, 'scale', t) / 100),
    opacity: clamp(motionValue(m, 'opacity', t) / 100, 0, 1),
    px,
    py,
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
  if (m.route) out.route = cloneRoute(m.route);
  if (m.pivot) out.pivot = [m.pivot[0], m.pivot[1]];
  return hasMotion(out) || out.pivot ? out : undefined;
}

/**
 * The motion after the canvas was cropped or the image sized: what was at
 * (x, y) is now at (x·sx + dx, y·sy + dy). The pivot, the route and the moves
 * go with the picture. `doc` is the old canvas: a motion without a pivot turns
 * about its centre, and must go on turning about that same point.
 */
export function reframeMotion(m: AnimMotion | undefined | null, sx: number, sy: number, dx: number, dy: number, doc: { width: number; height: number }): AnimMotion | undefined {
  const out = cloneMotion(m);
  if (!out) return undefined;
  const [px, py] = out.pivot ?? [doc.width / 2, doc.height / 2];
  if (out.pivot || dx || dy) out.pivot = [px * sx + dx, py * sy + dy];
  for (const a of out.route?.anchors ?? []) {
    a.x = a.x * sx + dx;
    a.y = a.y * sy + dy;
    if (a.inX !== undefined) a.inX *= sx;
    if (a.outX !== undefined) a.outX *= sx;
    if (a.inY !== undefined) a.inY *= sy;
    if (a.outY !== undefined) a.outY *= sy;
  }
  for (const k of out.x ?? []) k.v *= sx;
  for (const k of out.y ?? []) k.v *= sy;
  return out;
}

/**
 * Read a stored motion defensively (files can be hand-edited or come from a
 * newer app): keep finite keys of known properties, known eases, four-number
 * handles. Returns undefined when nothing usable is left.
 */
export function sanitizeMotion(raw: unknown): AnimMotion | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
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
      if (typeof ease === 'string' && (EASE_NAMES as readonly string[]).includes(ease)) key.ease = ease as Ease;
      if (Array.isArray(bez) && bez.length === 4 && bez.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        key.bez = [bez[0], bez[1], bez[2], bez[3]];
      }
      keys.push(key);
    }
    if (keys.length) out[p] = keys.sort((a, b) => a.t - b.t);
  }
  const route = sanitizeRoute(r.route);
  if (route) out.route = route;
  else delete out.along;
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
  for (const p of motionProps(m)) {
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

/** A key with another ease; handles stay only on a bezier. */
export function keyWithEase(k: Key, ease: Ease, bez?: Key['bez']): Key {
  const out: Key = { ...k, ease };
  if (ease === 'bezier' && (bez ?? k.bez)) out.bez = [...(bez ?? k.bez)!] as Key['bez'];
  else delete out.bez;
  return out;
}

/** Set the ease of every key at t (the span that starts there). */
export function withEaseAt(m: AnimMotion | undefined | null, t: number, ease: Ease): AnimMotion | undefined {
  const out = cloneMotion(m);
  if (!out) return out;
  for (const p of MOTION_PROPS) {
    const ks = out[p];
    if (!ks) continue;
    out[p] = ks.map((k) => (k.t === t ? keyWithEase(k, ease) : k));
  }
  return out;
}

/** The ease shared by the keys at t, 'mixed' when they differ, or null. */
export function easeAt(m: AnimMotion | undefined | null, t: number): Ease | 'mixed' | null {
  let found: Ease | null = null;
  let bez = '';
  for (const p of MOTION_PROPS) {
    const k = keyAt(m, p, t);
    if (!k) continue;
    const e = k.ease ?? 'linear';
    const b = e === 'bezier' ? String(k.bez) : '';
    if (found && (found !== e || b !== bez)) return 'mixed';
    found = e;
    bez = b;
  }
  return found;
}

/**
 * Retime several keys at once: `map` gives each moving time its new time. All
 * of them lift first and land together, so a group can shift onto its own old
 * places. A key that was not moving and sits where one lands is replaced, for
 * the properties that land there only.
 */
export function withKeysRetimed(m: AnimMotion | undefined | null, map: ReadonlyMap<number, number>): AnimMotion | undefined {
  const out = cloneMotion(m);
  if (!out) return out;
  for (const p of MOTION_PROPS) {
    const ks = out[p];
    if (!ks) continue;
    const landed = ks.filter((k) => map.has(k.t)).map((k) => ({ ...k, t: map.get(k.t)! }));
    if (!landed.length) continue;
    out[p] = mergeKeys(ks.filter((k) => !map.has(k.t)), landed);
  }
  return out;
}

/** Whole keys of `over` replace those of `under` at the same time. */
function mergeKeys(under: Key[], over: Key[]): Key[] {
  const taken = new Set(over.map((k) => k.t));
  return [...under.filter((k) => !taken.has(k.t)), ...over].sort((a, b) => a.t - b.t);
}

/** Move every key at time `from` to `to` (a key already at `to` is replaced). */
export function withKeysMoved(m: AnimMotion | undefined | null, from: number, to: number): AnimMotion | undefined {
  return withKeysRetimed(m, new Map(from === to ? [] : [[from, to]]));
}

/** A new motion with every key at any of `times` removed. */
export function withoutKeysAt(m: AnimMotion | undefined | null, times: readonly number[]): AnimMotion | undefined {
  return times.reduce<AnimMotion | undefined>((acc, t) => withoutPoseKey(acc, t), cloneMotion(m));
}

/**
 * Scale a run of keys in time: the first stays, the last lands `span` frames
 * after it, the rest keep their proportions on whole frames. Keys never merge:
 * each stays at least one frame after the one before, so `span` is at least
 * the number of gaps.
 */
export function stretchedTimes(times: readonly number[], span: number): Map<number, number> {
  const ts = [...new Set(times)].sort((a, b) => a - b);
  const map = new Map<number, number>();
  if (ts.length < 2) return map;
  const first = ts[0];
  const old = ts[ts.length - 1] - first;
  const gaps = ts.length - 1;
  const want = Math.max(gaps, Math.round(span));
  let prev = first - 1;
  ts.forEach((t, i) => {
    const ideal = first + Math.round(((t - first) * want) / old);
    // Leave one frame for every key still to come.
    prev = Math.max(prev + 1, Math.min(ideal, first + want - (gaps - i)));
    map.set(t, prev);
  });
  return map;
}

/** The keys at `times`, with time counted from `origin` (default: the first of
 *  them; several tracks copied together share one). A clipboard: no pivot,
 *  since that belongs to the track. Undefined when none match. */
export function copiedKeys(m: AnimMotion | undefined | null, times: readonly number[], origin?: number): AnimMotion | undefined {
  const at = keyTimes(m).filter((t) => times.includes(t));
  if (!at.length) return undefined;
  const from = origin ?? at[0];
  const out = cloneMotion(m)!;
  delete out.pivot;
  for (const p of MOTION_PROPS) {
    const ks = (out[p] ?? []).filter((k) => at.includes(k.t)).map((k) => ({ ...k, t: k.t - from }));
    if (ks.length) out[p] = ks;
    else delete out[p];
  }
  // Along keys mean nothing without the line they run on.
  if (!out.along) delete out.route;
  return out;
}

/** Paste copied keys with the first at `at`. Keys that would land after
 *  `last`, the timeline's final frame, are left out. */
export function withKeysPasted(m: AnimMotion | undefined | null, clip: AnimMotion, at: number, last: number): AnimMotion | undefined {
  const out = cloneMotion(m) ?? {};
  const c = cloneMotion(clip) ?? {};
  // A track with a route of its own keeps it, and takes the timing.
  if (c.route && !out.route) out.route = c.route;
  for (const p of MOTION_PROPS) {
    const ks = (c[p] ?? []).map((k) => ({ ...k, t: k.t + at })).filter((k) => k.t <= last);
    if (ks.length) out[p] = mergeKeys(out[p] ?? [], ks);
  }
  return hasMotion(out) || out.pivot ? out : undefined;
}
