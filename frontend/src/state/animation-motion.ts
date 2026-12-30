/**
 * animation-motion — the keyframe operations behind the Motion panel
 * (animation A1, slice 1; docs/animation-pro-plan.md §A1).
 *
 * What moves is a TOP-LEVEL node: in an exposure sheet the track you are on,
 * in a flipbook the frame (or background / foreground role) you are on. Every
 * operation reads that node's `animMotion`, builds the new one with the pure
 * helpers in engine/anim/motion.ts, and commits it as ONE undo step. Times are
 * timeline slots, the playhead's unit.
 */

import type { Ease } from '../engine/anim/keyframes';
import {
  cloneMotion,
  keyAt,
  keyTimes,
  motionValue,
  withEaseAt,
  withKey,
  withoutKey,
  withoutPoseKey,
  withPoseKey,
  type AnimMotion,
  type MotionProp,
} from '../engine/anim/motion';
import { activeTrack, animationState, inTracksMode, setSlot } from './animation-store';
import { commitNodeMotion, documentState, findLayerMeta, setNodeMotion, type LayerMeta } from './document-store';

/** The top-level node the Motion panel edits, or null. */
export function motionTarget(): LayerMeta | null {
  const layers = documentState.layers;
  if (inTracksMode()) {
    const t = activeTrack();
    return t ? (layers.find((n) => n.id === t.id) ?? null) : null;
  }
  const id = documentState.activeLayerId;
  if (!id) return null;
  return layers.find((n) => n.id === id || (n.kind === 'group' && !!findLayerMeta(id, [n]))) ?? null;
}

export function targetMotion(): AnimMotion | undefined {
  return motionTarget()?.animMotion;
}

/** The property's value at the playhead, in the units the panel shows. */
export function valueAtPlayhead(prop: MotionProp): number {
  return motionValue(targetMotion(), prop, animationState.slot);
}

export function hasKeyAtPlayhead(prop?: MotionProp): boolean {
  const m = targetMotion();
  const t = animationState.slot;
  return prop ? !!keyAt(m, prop, t) : keyTimes(m).includes(t);
}

function commit(next: AnimMotion | undefined, label: string): void {
  const node = motionTarget();
  if (!node) return;
  commitNodeMotion(node.id, cloneMotion(node.animMotion), next, label);
}

/**
 * Typing or dragging a value keys that property at the playhead (the
 * Procreate Dreams / After Effects stopwatch-on rule): a property's first
 * edit creates its first key, so a single key holds it there for the whole
 * timeline until a second key gives it somewhere to go.
 *
 * `live` updates the picture with no undo step (a slider mid-drag); the
 * final call without it records one step from `before`.
 */
export function setValueAtPlayhead(
  prop: MotionProp,
  value: number,
  /** `before`: the motion when the drag began (undefined = it had none). */
  opts: { live?: boolean; before?: AnimMotion | undefined } = {},
): void {
  const node = motionTarget();
  if (!node || !Number.isFinite(value)) return;
  const before = 'before' in opts ? opts.before : node.animMotion;
  const next = withKey(before, prop, animationState.slot, value);
  if (opts.live) setNodeMotion(node.id, next);
  else commitNodeMotion(node.id, cloneMotion(before), next, 'Keyframe');
}

/** The diamond next to one property: add a key at its current value, or
 *  remove the key that is there. */
export function togglePropKey(prop: MotionProp): void {
  const m = targetMotion();
  const t = animationState.slot;
  commit(keyAt(m, prop, t) ? withoutKey(m, prop, t) : withKey(m, prop, t, motionValue(m, prop, t)), 'Keyframe');
}

/** The main key button: pin every property at the playhead, or remove all
 *  the keys there. */
export function togglePoseKey(): void {
  const m = targetMotion();
  const t = animationState.slot;
  commit(keyTimes(m).includes(t) ? withoutPoseKey(m, t) : withPoseKey(m, t), 'Keyframe');
}

/** How the motion leaves the keys at the playhead. */
export function setEaseAtPlayhead(ease: Ease): void {
  const m = targetMotion();
  if (!keyTimes(m).includes(animationState.slot)) return;
  commit(withEaseAt(m, animationState.slot, ease), 'Keyframe ease');
}

/** Jump the playhead to the previous / next key of the target. */
export function gotoKey(delta: -1 | 1): void {
  const ts = keyTimes(targetMotion());
  const t = animationState.slot;
  const next = delta > 0 ? ts.find((k) => k > t) : [...ts].reverse().find((k) => k < t);
  if (next !== undefined) setSlot(next);
}

/** Remove every key (the drawing goes back to where it was drawn). */
export function clearMotion(): void {
  if (!targetMotion()) return;
  const pivot = targetMotion()?.pivot;
  commit(pivot ? { pivot } : undefined, 'Clear motion');
}

/** Set the point rotation and scale turn about (document px). */
export function setPivot(x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const m = cloneMotion(targetMotion()) ?? {};
  m.pivot = [Math.round(x), Math.round(y)];
  commit(m, 'Motion pivot');
}
