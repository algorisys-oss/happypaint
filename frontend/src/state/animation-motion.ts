/**
 * animation-motion — the keyframe operations behind the Motion panel
 * (animation A1, slice 1; docs/animation-pro-plan.md §A1).
 *
 * What moves is the track you are on (in a flipbook, the frame or role), or,
 * since v0.275.0, a part of it: any layer or group inside, which moves within
 * what holds it; since v0.276.0 also a shape, or a group of shapes, selected on
 * a vector layer. Every operation reads that node's `animMotion`, builds the new one with the pure
 * helpers in engine/anim/motion.ts, and commits it as ONE undo step. Times are
 * timeline slots, the playhead's unit.
 */

import { createSignal } from 'solid-js';
import type { Ease } from '../engine/anim/keyframes';
import {
  cloneMotion,
  copiedKeys,
  hasMotion,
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
  type MotionAt,
  type MotionProp,
} from '../engine/anim/motion';
import { beforeMotion, chainScale, motionChain, pathToNode, throughMotion, type Pt } from '../engine/anim/motion-tree';
import { animationState, holdsToReach, inTracksMode, previewForColumn, setSlot, totalSlots } from './animation-store';
import {
  commitMotionEdit,
  commitNodeMotion,
  documentState,
  findLayerMeta,
  layerContentBounds,
  setNodeMotion,
  type LayerMeta,
} from './document-store';
import { motionNode, nodesBelow, selectedShapeCount, selectedShapeLevels, shapeCentre, shapeNodes, type MotionNode } from './shape-motion';
import { vectorSelectionActions } from './vector-selection-store';

// ── What moves: the whole track, or a part of it ──
// 'whole' is the track you are on. A part is a layer or group on the way down
// to the layer you are on, and on to the shapes selected on it; when you pick
// another layer or shape, that one is the part.
const [part, setPart] = createSignal<string | null>(null);

/** What can move here, outermost first: the track, then the groups down to the
 *  active layer, that layer, and down to the shapes selected on it. An
 *  adjustment layer has no picture to move. */
export function motionLevels(): MotionNode[] {
  const id = documentState.activeLayerId;
  const path = id ? pathToNode<LayerMeta>(documentState.layers, id) : [];
  const last = path[path.length - 1];
  return [...path.filter((n, i) => i === 0 || !n.adjustmentKind), ...(last?.paths ? selectedShapeLevels(last) : [])];
}

/** Several shapes are selected that no one group holds: nothing can move them
 *  as one until they are grouped. */
export function looseShapesSelected(): boolean {
  const layer = documentState.activeLayerId ? findLayerMeta(documentState.activeLayerId) : null;
  return !!layer?.paths && selectedShapeCount(layer) > 1 && !selectedShapeLevels(layer).length;
}

/** Move the whole track ('whole'), or the part with this id. */
export function setMotionPart(id: 'whole' | string): void {
  setPart(id === 'whole' ? null : id);
}

/** Group the loose shapes and make the group what moves. */
export function groupLooseShapes(): void {
  vectorSelectionActions()?.group();
  const made = motionLevels().at(-1);
  if (made?.shape) setMotionPart(made.id);
}

/** The node the Motion panel edits, or null. */
export function motionTarget(): MotionNode | null {
  const levels = motionLevels();
  if (part() === null || levels.length < 2) return levels[0] ?? null;
  return levels.find((n, i) => i > 0 && n.id === part()) ?? levels[levels.length - 1];
}

/** True when the target is inside a track rather than the track itself. */
export function targetIsPart(): boolean {
  const t = motionTarget();
  return !!t && !documentState.layers.some((n) => n.id === t.id);
}

/**
 * The space the target's X, Y and route are in, at the playhead: its parent's,
 * which may be moving. `to` takes a canvas point into it, `from` brings one
 * back. With `own`, the space the target itself is drawn in (its pivot's).
 */
export function targetSpace(own = false): { to(p: Pt): Pt; from(p: Pt): Pt; scale: number } {
  const node = motionTarget();
  const chain = node ? movesOn(node, own) : [];
  return { to: (p) => beforeMotion(chain, p), from: (p) => throughMotion(chain, p), scale: chainScale(chain) };
}

/** Every move that shows `node` where it is at the playhead, outermost first;
 *  without its own unless `own`. */
export function movesOn(node: MotionNode, own = true): MotionAt[] {
  const { motion, shapes, soloIds, alwaysIds } = previewForColumn();
  const now = { ...motion, ...shapes };
  // As the engine's pen: a flipbook frame that is not on show carries nothing.
  for (const n of documentState.layers) if (!soloIds.includes(n.id) && !alwaysIds.includes(n.id)) delete now[n.id];
  // A shape is moved by its own groups first, then by its layer and all around it.
  const layerId = node.shape?.layerId;
  const layer = layerId ? findLayerMeta(layerId) : null;
  return [
    ...motionChain(documentState.layers, layerId ?? node.id, (id) => now[id], !!layerId || own),
    ...(layer ? motionChain(shapeNodes(layer), node.id, (id) => now[id], own) : []),
  ];
}

/**
 * A part turns about the middle of what is drawn on it unless told otherwise:
 * the canvas centre, a track's default, would swing an arm around the page.
 * `live` is the motion a drag under way already gave it.
 */
function pinned(m: AnimMotion | undefined, live?: AnimMotion): AnimMotion | undefined {
  if (!m || m.pivot || !hasMotion(m) || !targetIsPart()) return m;
  const pivot = live?.pivot ?? drawingCentre();
  return pivot ? { ...m, pivot: [pivot[0], pivot[1]] } : m;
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
  commitNodeMotion(node.id, cloneMotion(node.animMotion), pinned(next), label);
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
  const next = pinned(withKey(before, prop, animationState.slot, value), node.animMotion);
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

/** Set the point rotation and scale turn about (document px, as drawn). A drag
 *  shows it `live`, then records one step back to `before`. */
export function setPivot(x: number, y: number, opts: { live?: boolean; before?: AnimMotion | undefined } = {}): void {
  const node = motionTarget();
  if (!node || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const before = cloneMotion('before' in opts ? opts.before : node.animMotion);
  const next: AnimMotion = { ...cloneMotion(before), pivot: [Math.round(x), Math.round(y)] };
  if (opts.live) setNodeMotion(node.id, next);
  else commitNodeMotion(node.id, before, next, 'Motion pivot');
}

/** Where the pivot is, as drawn: the canvas centre until it is set. */
export function targetPivot(): [number, number] {
  const p = targetMotion()?.pivot;
  // To a tenth of a pixel: a shape that was sized takes its pivot along.
  return p ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] : [Math.round(documentState.docWidth / 2), Math.round(documentState.docHeight / 2)];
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
  const next = pinned(withKey(withKey(before, 'x', t, Math.round(x)), 'y', t, Math.round(y)), node.animMotion);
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
  if (node?.shape) return shapeCentre(node);
  const boxes = node ? layerContentBounds(paintLayerIds(node as LayerMeta)).map((b) => b.bounds) : [];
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
  const node = nodeOf(id);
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

const nodeOf = (id: string | undefined): MotionNode | undefined => (id ? motionNode(id) : undefined);

/** A timeline row that can hold keys: a track, or a part of the one above. */
export interface KeyRow {
  node: MotionNode;
  part: boolean;
}

/**
 * The rows of the exposure sheet, as shown: the front track first, and under
 * each the parts of it that have keys, or that you are moving now.
 */
export function keyRows(): KeyRow[] {
  const target = motionTarget()?.id;
  // A vector layer's shapes are looked at only when one of them has a row.
  const below = (n: MotionNode): MotionNode[] =>
    n.shape || n.children || (n as LayerMeta).shapeMotion || motionTarget()?.shape?.layerId === n.id ? nodesBelow(n) : [];
  const partsOf = (n: MotionNode): KeyRow[] =>
    [...below(n)].reverse().flatMap((c) => [
      ...(keyTimes(c.animMotion).length || c.id === target ? [{ node: c, part: true }] : []),
      ...partsOf(c),
    ]);
  return [...documentState.layers].reverse().flatMap((n) => [{ node: n, part: false }, ...partsOf(n)]);
}

const rowNodes = (): MotionNode[] => keyRows().map((r) => r.node);

/** The selected key times on node `id` (default: the Motion panel's target). */
export function selectedKeyTimes(id: string | undefined = motionTarget()?.id): number[] {
  const times = id === undefined ? undefined : keySel()[id];
  return times?.length ? keyTimes(nodeOf(id)?.animMotion).filter((t) => times.includes(t)) : [];
}

/** Every node with selected keys, bottom row first. */
export function keySelection(): { node: MotionNode; times: number[] }[] {
  const nodes = inTracksMode() ? rowNodes().reverse() : [motionTarget()];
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
  const nodes = everyTrack && inTracksMode() ? rowNodes() : target ? [target] : [];
  setKeySel(Object.fromEntries(nodes.map((n) => [n.id, keyTimes(n.animMotion)])));
}

/** How many tracks have keys (the panel offers All tracks from two up). */
export function keyedTrackCount(): number {
  return inTracksMode() ? rowNodes().filter((n) => keyTimes(n.animMotion).length > 0).length : 0;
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
 * other track they fill the rows from there down, in the order they had:
 * tracks when you are on a track, parts when you are on a part.
 */
function pasteTargets(): { node: MotionNode; motion: AnimMotion }[] {
  const clip = keyClip();
  const target = motionTarget();
  if (!target) return [];
  if (clip.length > 1 && clip.some((p) => p.id === target.id)) {
    return clip.flatMap((p) => {
      const node = nodeOf(p.id);
      return node ? [{ node, motion: p.motion }] : [];
    });
  }
  const rows = keyRows().filter((r) => r.part === targetIsPart()).map((r) => r.node);
  const at = rows.findIndex((n) => n.id === target.id);
  // The clip runs bottom row first, the rows top first.
  return [...clip].reverse().flatMap((p, i) => {
    const node = rows[at + i];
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
