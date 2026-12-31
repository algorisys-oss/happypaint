/**
 * motion-curves — what the Motion panel's curve editor does to the track you
 * are on (animation A1, slice 4). The maths is engine/anim/curve.ts; here each
 * edit becomes one undo step. The key being edited is the property's last key
 * at or before the playhead, so stepping or scrubbing picks it: nothing extra
 * to select, by finger or by keyboard.
 */

import { createSignal } from 'solid-js';
import type { Ease, Key } from '../engine/anim/keyframes';
import { spanAt, withKeyOnCurve, withPropKeyMoved, withSmoothKey, withSpanEase, type Bez, type EasePreset } from '../engine/anim/curve';
import { cloneMotion, keyAt, MOTION_PROPS, withKey, withoutKey, type AnimMotion, type MotionProp } from '../engine/anim/motion';
import { motionTarget, targetMotion } from './animation-motion';
import { animationState, setSlot, totalSlots } from './animation-store';
import { commitNodeMotion, setNodeMotion } from './document-store';

const [curvesOpen, setCurvesOpen] = createSignal(false);
const [curveProp, setCurveProp] = createSignal<MotionProp>('x');
/** Eases go to every property keyed at that frame, not just the one shown. */
const [easeAll, setEaseAll] = createSignal(false);
export { curveProp, curvesOpen, easeAll, setCurveProp, setCurvesOpen, setEaseAll };

/** The property shown: the picked one, or the first keyed one when the picked
 *  one has no keys on this track. */
export function shownProp(): MotionProp {
  const m = targetMotion();
  return m?.[curveProp()]?.length ? curveProp() : (MOTION_PROPS.find((p) => m?.[p]?.length) ?? curveProp());
}

export function curveKeys(): Key[] {
  return targetMotion()?.[shownProp()] ?? [];
}

/** The span at the playhead: its key and the ones either side. */
export function curveSpan() {
  return spanAt(curveKeys(), animationState.slot);
}

/** Values stay in the range the property can have, at the panel's precision. */
export function tidyValue(prop: MotionProp, v: number): number {
  if (prop === 'x' || prop === 'y') return Math.round(v);
  const r = Math.round(v * 10) / 10;
  if (prop === 'opacity') return Math.min(100, Math.max(0, r));
  return prop === 'scale' ? Math.max(1, r) : r;
}

/** Show an edit with no undo step (a drag under way). */
export function previewCurve(next: AnimMotion | undefined): void {
  const node = motionTarget();
  if (node) setNodeMotion(node.id, next);
}

/** Record the edit as one undo step back to `before`. */
export function commitCurve(before: AnimMotion | undefined, next: AnimMotion | undefined, label: string): void {
  const node = motionTarget();
  if (!node || JSON.stringify(before) === JSON.stringify(next)) return;
  commitNodeMotion(node.id, before, next, label);
}

const edit = (label: string, f: (m: AnimMotion | undefined) => AnimMotion | undefined) => {
  const before = cloneMotion(targetMotion());
  commitCurve(before, f(before), label);
};

const easedProps = (): MotionProp[] => (easeAll() ? [...MOTION_PROPS] : [shownProp()]);

/** `m` with the ease of the key at t changed, on the properties it is for. */
export function easedMotion(m: AnimMotion | undefined, t: number, ease: Ease, bez?: Bez): AnimMotion | undefined {
  return withSpanEase(m, easedProps(), t, ease, bez);
}

export function applyPreset(p: Pick<EasePreset, 'ease' | 'bez'>): void {
  const s = curveSpan();
  if (s) edit('Keyframe ease', (m) => easedMotion(m, s.key.t, p.ease, p.bez));
}

/** The key's frame and value, typed. The playhead goes with it. */
export function setCurveKey(at: { t?: number; v?: number }): void {
  const s = curveSpan();
  if (!s) return;
  const prop = shownProp();
  const before = cloneMotion(targetMotion());
  const v = at.v !== undefined && Number.isFinite(at.v) ? tidyValue(prop, at.v) : s.key.v;
  const to = at.t !== undefined && Number.isFinite(at.t) ? at.t : s.key.t;
  const r = withPropKeyMoved(before, prop, s.key.t, to, v, totalSlots() - 1);
  commitCurve(before, r.motion, 'Move keyframe');
  setSlot(r.t);
}

/** Add a key on the curve at the playhead (the motion stays as it is), or
 *  remove the one that is there. */
export function toggleCurveKey(): void {
  const prop = shownProp();
  const t = animationState.slot;
  const m = targetMotion();
  if (keyAt(m, prop, t)) edit('Keyframe', (b) => withoutKey(b, prop, t));
  else if (m?.[prop]?.length) edit('Keyframe', (b) => withKeyOnCurve(b, prop, t));
  else edit('Keyframe', (b) => withKey(b, prop, t, prop === 'scale' || prop === 'opacity' ? 100 : 0));
}

export function smoothCurveKey(): void {
  const s = curveSpan();
  if (s) edit('Smooth keyframe', (m) => withSmoothKey(m, shownProp(), s.key.t));
}

/** The previous / next key of the shown property. */
export function stepCurveKey(delta: -1 | 1): void {
  const t = animationState.slot;
  const ks = curveKeys();
  const to = delta > 0 ? ks.find((k) => k.t > t) : [...ks].reverse().find((k) => k.t < t);
  if (to) setSlot(to.t);
}

// ── My eases: curves saved for later, on this device ──

const STORE = 'happypaint-motion-eases';
const MAX_SAVED = 40;

function readSaved(): EasePreset[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((r) => {
      const o = r as { id?: unknown; label?: unknown; bez?: unknown };
      const fine = typeof o?.id === 'string' && typeof o.label === 'string' && Array.isArray(o.bez) && o.bez.length === 4 && o.bez.every((n) => Number.isFinite(n));
      return fine ? [{ id: o.id as string, label: o.label as string, ease: 'bezier' as const, bez: o.bez as Bez }] : [];
    });
  } catch {
    return [];
  }
}

const [savedEases, setSavedEases] = createSignal<EasePreset[]>(readSaved());
export { savedEases };

function store(list: EasePreset[]): boolean {
  setSavedEases(list);
  try {
    localStorage.setItem(STORE, JSON.stringify(list.map(({ id, label, bez }) => ({ id, label, bez }))));
    return true;
  } catch {
    return false; // private mode or full: kept until the page closes
  }
}

/** Save a curve under a name; returns false when it could not be stored. */
export function saveEase(label: string, bez: Bez): boolean {
  const name = label.trim() || `My ease ${savedEases().length + 1}`;
  return store([...savedEases().filter((e) => e.label !== name), { id: crypto.randomUUID(), label: name, ease: 'bezier' as const, bez }].slice(-MAX_SAVED));
}

export function deleteEase(id: string): void {
  store(savedEases().filter((e) => e.id !== id));
}
