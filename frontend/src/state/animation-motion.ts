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

import { createSignal } from 'solid-js';
import type { Ease } from '../engine/anim/keyframes';
import {
  cloneMotion,
  copiedKeys,
  keyAt,
  keyTimes,
  motionValue,
  stretchedTimes,
  withEaseAt,
  withKey,
  withKeysMoved,
  withKeysPasted,
  withKeysRetimed,
  withoutKey,
  withoutKeysAt,
  withoutPoseKey,
  withPoseKey,
  type AnimMotion,
  type MotionProp,
} from '../engine/anim/motion';
import { activeTrack, animationState, holdsToReach, inTracksMode, setSlot, totalSlots } from './animation-store';
import {
  commitMotionEdit,
  commitNodeMotion,
  documentState,
  findLayerMeta,
  layerContentBounds,
  setNodeMotion,
  type LayerMeta,
} from './document-store';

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

/**
 * Key X and Y together at the playhead (a canvas drag moves both at once).
 * `live` updates the picture with no undo step; the final call records one
 * step back to `before`, the motion when the drag began.
 */
export function setPositionAtPlayhead(
  x: number,
  y: number,
  opts: { live?: boolean; before?: AnimMotion | undefined } = {},
): void {
  const node = motionTarget();
  if (!node || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const before = 'before' in opts ? opts.before : node.animMotion;
  const t = animationState.slot;
  const next = withKey(withKey(before, 'x', t, Math.round(x)), 'y', t, Math.round(y));
  if (opts.live) setNodeMotion(node.id, next);
  else commitNodeMotion(node.id, cloneMotion(before), next, 'Move track');
}

/** Put the motion back as it was (a cancelled drag), with no undo step. */
export function restoreMotion(before: AnimMotion | undefined): void {
  const node = motionTarget();
  if (node) setNodeMotion(node.id, before);
}

/** Every paint layer inside a node (the node itself when it is one). */
function paintLayerIds(n: LayerMeta): string[] {
  if (n.kind === 'group') return (n.children ?? []).flatMap(paintLayerIds);
  return [n.id];
}

/**
 * The centre of everything drawn on the target (every drawing of a track, so
 * it does not jump from one drawing to the next), or null when it is empty.
 */
export function drawingCentre(): [number, number] | null {
  const node = motionTarget();
  const boxes = node ? layerContentBounds(paintLayerIds(node)).map((b) => b.bounds) : [];
  if (boxes.length === 0) return null;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)];
}

/** Pivot at the centre of what is drawn; false when nothing is yet. */
export function pivotAtDrawing(): boolean {
  const c = drawingCentre();
  if (c) setPivot(c[0], c[1]);
  return !!c;
}

/**
 * Retime: move every key of node `id` at slot `from` to slot `to` (a key
 * already there is replaced), as one undo step. Returns false when nothing
 * moved. `to` is kept inside the timeline.
 */
export function moveKeysOn(id: string, from: number, to: number): boolean {
  const node = documentState.layers.find((n) => n.id === id);
  if (!node) return false;
  const dest = Math.max(0, Math.min(Math.max(0, totalSlots() - 1), Math.round(to)));
  if (dest === from || !keyTimes(node.animMotion).includes(from)) return false;
  commitNodeMotion(id, cloneMotion(node.animMotion), withKeysMoved(node.animMotion, from, dest), 'Move keyframe');
  return true;
}

/** Nudge the keys at the playhead one frame earlier or later; the playhead
 *  follows them (the touch way to retime — a diamond is too small a target). */
export function nudgeKeysAtPlayhead(delta: -1 | 1): void {
  const node = motionTarget();
  const t = animationState.slot;
  if (!node || !moveKeysOn(node.id, t, t + delta)) return;
  setSlot(t + delta);
}

// ── Selecting keys (slice 3; several tracks since v0.272.3) ──
// The selection is a list of times per node: a time stands for every property
// keyed there, as the timeline's diamonds do. In an exposure sheet it can span
// tracks, whose rows all show it. A flipbook's ruler shows one frame's keys, so
// there it stays on one node and nothing out of sight is ever edited. It is UI
// state, not history: times whose key has gone (an undo, a delete) are ignored
// when read.

/** One copied track: the node it came from, and its keys counted from the
 *  first key of the whole copy. */
interface KeyClipPart {
  id: string;
  motion: AnimMotion;
}

const [selectingKeys, setSelecting] = createSignal(false);
const [keySel, setKeySel] = createSignal<Record<string, number[]>>({});
const [keyClip, setKeyClip] = createSignal<KeyClipPart[]>([]);

/** Select-keys mode: taps on diamonds select, a drag along a row box-selects. */
export { selectingKeys };
export function setSelectingKeys(on: boolean): void {
  setSelecting(on);
  if (!on) setKeySel({});
}

const nodeOf = (id: string | undefined): LayerMeta | undefined => documentState.layers.find((n) => n.id === id);

/** The selected key times on node `id` (default: the Motion panel's target). */
export function selectedKeyTimes(id: string | undefined = motionTarget()?.id): number[] {
  const times = id === undefined ? undefined : keySel()[id];
  return times?.length ? keyTimes(nodeOf(id)?.animMotion).filter((t) => times.includes(t)) : [];
}

/** Every node with selected keys, bottom track first. */
export function keySelection(): { node: LayerMeta; times: number[] }[] {
  const nodes = inTracksMode() ? documentState.layers : [motionTarget()];
  return nodes.flatMap((node) => {
    const times = node ? selectedKeyTimes(node.id) : [];
    return node && times.length ? [{ node, times }] : [];
  });
}

/** The frames that hold a selected key on any track, ascending. */
export function selectedFrames(): number[] {
  return [...new Set(keySelection().flatMap((s) => s.times))].sort((a, b) => a - b);
}

/** How many keys (diamonds) are selected, over every track. */
export function selectedKeyCount(): number {
  return keySelection().reduce((n, s) => n + s.times.length, 0);
}

export function toggleKeySelected(id: string, t: number): void {
  const cur = selectedKeyTimes(id);
  const others = inTracksMode() ? keySel() : {};
  setKeySel({ ...others, [id]: cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t] });
}

/** Select the keys of the nodes `ids` from slot `a` to `b`, in place of (or,
 *  with `add`, beside) what is selected. */
export function selectKeysBetween(ids: readonly string[], a: number, b: number, add = false): void {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const next: Record<string, number[]> = add ? { ...keySel() } : {};
  for (const id of ids) {
    const inside = keyTimes(nodeOf(id)?.animMotion).filter((t) => t >= lo && t <= hi);
    next[id] = add ? [...new Set([...selectedKeyTimes(id), ...inside])] : inside;
  }
  setKeySel(next);
}

/** Every key of the target, or of every track. */
export function selectAllKeys(everyTrack = false): void {
  const target = motionTarget();
  const nodes = everyTrack && inTracksMode() ? documentState.layers : target ? [target] : [];
  setKeySel(Object.fromEntries(nodes.map((n) => [n.id, keyTimes(n.animMotion)])));
}

/** How many tracks have keys (the panel offers All tracks from two up). */
export function keyedTrackCount(): number {
  return inTracksMode() ? documentState.layers.filter((n) => keyTimes(n.animMotion).length > 0).length : 0;
}

export function clearKeySelection(): void {
  setKeySel({});
}

/** `delta` held to what keeps every one of `times` inside the timeline. */
export function clampKeyShift(times: readonly number[], delta: number): number {
  if (!times.length) return 0;
  const last = Math.max(0, totalSlots() - 1);
  const lo = -Math.min(...times);
  // Keys can sit past the end after frames were removed; never push them back.
  const hi = Math.max(0, last - Math.max(...times));
  return Math.max(lo, Math.min(hi, Math.round(delta)));
}

/** Retime the selected keys of every track through one time map, so tracks
 *  stay in step with each other. */
function retimeSelection(map: ReadonlyMap<number, number>, label: string): boolean {
  const sel = keySelection();
  if (![...map].some(([from, to]) => from !== to)) return false;
  // Only a track's own selected times: another track's selected frame can be
  // a frame where this one holds a key that is staying put.
  const own = (times: number[]) => new Map(times.map((t) => [t, map.get(t) ?? t]));
  commitMotionEdit(
    sel.map(({ node, times }) => ({ id: node.id, before: node.animMotion, after: withKeysRetimed(node.animMotion, own(times)) })),
    label,
  );
  setKeySel(Object.fromEntries(sel.map(({ node, times }) => [node.id, [...own(times).values()]])));
  return true;
}

/** Move the selected keys together, as one undo step. */
export function shiftSelectedKeys(delta: number): boolean {
  const times = selectedFrames();
  const d = clampKeyShift(times, delta);
  return retimeSelection(new Map(times.map((t) => [t, t + d])), 'Move keyframes');
}

/** Frames from the first selected key to the last, over every track. */
export function selectedKeySpan(): number {
  const ts = selectedFrames();
  return ts.length ? ts[ts.length - 1] - ts[0] : 0;
}

/** Scale the selected keys in time so the last lands `span` frames after the
 *  first, held inside the timeline. */
export function stretchSelectedKeys(span: number): boolean {
  const times = selectedFrames();
  if (times.length < 2 || !Number.isFinite(span)) return false;
  const room = Math.max(selectedKeySpan(), totalSlots() - 1 - times[0]);
  return retimeSelection(stretchedTimes(times, Math.min(span, room)), 'Stretch keyframes');
}

/** Delete the selected keys; returns how many went. */
export function deleteSelectedKeys(label = 'Delete keyframes'): number {
  const sel = keySelection();
  const n = selectedKeyCount();
  if (!n) return 0;
  commitMotionEdit(
    sel.map(({ node, times }) => ({ id: node.id, before: node.animMotion, after: withoutKeysAt(node.animMotion, times) })),
    label,
  );
  setKeySel({});
  return n;
}

/** Copy the selected keys, several tracks keeping their timing to each other;
 *  returns how many. */
export function copySelectedKeys(): number {
  const first = selectedFrames()[0];
  const parts = keySelection().flatMap(({ node, times }) => {
    const motion = copiedKeys(node.animMotion, times, first);
    return motion ? [{ id: node.id, motion }] : [];
  });
  if (!parts.length) return 0;
  setKeyClip(parts);
  return copiedKeyCount();
}

export function copiedKeyCount(): number {
  return keyClip().reduce((n, p) => n + keyTimes(p.motion).length, 0);
}

/**
 * Where each copied track lands. One track goes to the track you are on.
 * Several go back to their own tracks when you are on one of them; from any
 * other track they fill the rows from there down, in the order they had.
 */
function pasteTargets(): { node: LayerMeta; motion: AnimMotion }[] {
  const clip = keyClip();
  const target = motionTarget();
  if (!target) return [];
  if (clip.length > 1 && clip.some((p) => p.id === target.id)) {
    return clip.flatMap((p) => {
      const node = nodeOf(p.id);
      return node ? [{ node, motion: p.motion }] : [];
    });
  }
  const at = documentState.layers.findIndex((n) => n.id === target.id);
  // Layers run bottom-first and the rows top-first, so "down" is a lower index.
  return [...clip].reverse().flatMap((p, i) => {
    const node = documentState.layers[at - i];
    return node ? [{ node, motion: p.motion }] : [];
  });
}

export interface PasteResult {
  pasted: number;
  tracks: number;
  /** Copied tracks with no track to land on. */
  tracksLeft: number;
  /** Keys past the longest hold a drawing can have. */
  keysLeft: number;
  /** The timeline's new length when the paste lengthened it. */
  grewTo: number | null;
}

/**
 * Paste the copied keys with the first at the playhead, and select them. Keys
 * past the last frame lengthen the timeline: whatever shows on the last frame
 * is held longer, in the same undo step.
 */
export function pasteKeysAtPlayhead(): PasteResult {
  const to = pasteTargets();
  const at = animationState.slot;
  if (!to.length) return { pasted: 0, tracks: 0, tracksLeft: 0, keysLeft: 0, grewTo: null };
  const landing = to.map(({ node, motion }) => ({ node, motion, times: keyTimes(motion).map((t) => t + at) }));
  const was = totalSlots();
  const { holds, slots } = holdsToReach(Math.max(...landing.flatMap((l) => l.times)) + 1);
  const last = Math.max(at, slots - 1);
  commitMotionEdit(
    landing.map(({ node, motion }) => ({ id: node.id, before: node.animMotion, after: withKeysPasted(node.animMotion, motion, at, last) })),
    'Paste keyframes',
    holds,
  );
  const landed = landing.map((l) => [l.node.id, l.times.filter((t) => t <= last)] as const);
  setKeySel(Object.fromEntries(landed));
  const pasted = landed.reduce((n, [, ts]) => n + ts.length, 0);
  return {
    pasted,
    tracks: to.length,
    tracksLeft: keyClip().length - to.length,
    keysLeft: landing.reduce((n, l) => n + l.times.length, 0) - pasted,
    grewTo: slots > was ? slots : null,
  };
}
