import { createStore } from 'solid-js/store';
import { MAX_HOLD } from '../engine/animation-meta';
import { isRest, motionAt, type MotionAt } from '../engine/anim/motion';
import {
  addLayer,
  deleteLayer,
  documentState,
  duplicateLayer,
  findLayerMeta,
  groupLayer,
  groupLayers,
  type LayerMeta,
  moveLayer,
  moveNodeTo,
  setActiveLayer,
  setLayerProps,
  setNodeAnimMeta,
} from './document-store';
import { shapeMovesIn } from './shape-motion';
import type { StoredAnimation } from '../storage/document-db';
import {
  columnCount,
  isTracksDoc,
  sheetAtColumn,
  sheetsAtColumn,
  type Track,
  trackOfLayer,
  tracksOf,
} from './animation-tracks';

/**
 * animation-store — Animation Assist runtime state (docs/animation-spec.md).
 * Frames are DERIVED from the document's top-level layers (bottom of the
 * stack = frame 1); nothing here owns pixels. Playback/onion are pushed to
 * the engine as a present-only preview by the canvas component.
 */

export type LoopMode = 'loop' | 'pingpong' | 'once';

export interface AnimationSettings {
  fps: number;
  loop: LoopMode;
  onionEnabled: boolean;
  onionBefore: number;
  onionAfter: number;
  onionOpacity: number;
  /** Tint the ghosts vs show them in their own colours (Callipeg's colour/image). */
  onionTint: boolean;
  onionColorBefore: string;
  onionColorAfter: string;
  /** Draw the ghosts over the current frame instead of under it. */
  onionFront: boolean;
  /** Hide the ghosts while dragging the ruler. */
  onionHideWhileScrubbing: boolean;
  /** Muted neighbours by signed distance (−2 = two frames back). */
  onionMuted: number[];
}

/** A named point on the ruler — a key pose, a beat, a section boundary. */
export interface Marker {
  slot: number;
  name: string;
  color: string;
}

/** Colours new markers cycle through (Procreate-ish, readable on both themes). */
export const MARKER_COLORS = ['#e5484d', '#f5a524', '#30a46c', '#3b82f6', '#a855f7'];

/** Procreate's onion colours: previous red, next green. */
export const ONION_BEFORE = '#ff2626';
export const ONION_AFTER = '#1ad940';

/** Neighbours the onion reaches in each direction (Callipeg's limit). */
export const ONION_MAX = 8;

export const DEFAULT_ANIMATION: AnimationSettings = {
  fps: 12,
  loop: 'loop',
  onionEnabled: true,
  onionBefore: 1,
  onionAfter: 1,
  onionOpacity: 0.35,
  onionTint: true,
  onionColorBefore: ONION_BEFORE,
  onionColorAfter: ONION_AFTER,
  onionFront: false,
  onionHideWhileScrubbing: false,
  onionMuted: [],
};

const [state, setState] = createStore<{
  enabled: boolean;
  playing: boolean;
  /** Current timeline slot (holds expand a frame into several slots). */
  slot: number;
  /** Ping-pong direction. */
  dir: 1 | -1;
  settings: AnimationSettings;
  /** True once animation was ever enabled for this document (persist settings). */
  everEnabled: boolean;
  /** Frame ids picked for a batch retime; empty ⇒ ops act on the current frame. */
  selected: string[];
  /** True while the timing ops bar is open (a tap then selects, not navigates).
   *  Lives here rather than in the bar because BOTH surfaces drive it — the
   *  flipbook strip and the track grid select the same set of ids. */
  selectMode: boolean;
  /** Named points on the ruler (key poses, beats), sorted by slot. */
  markers: Marker[];
  /** True while the ruler is being dragged (onion can hide during a scrub). */
  scrubbing: boolean;
  /** Per-frame display offsets for the onion ghosts ("out of pegs"). */
  outOfPegs: Record<string, Peg>;
  /** Canvas drags nudge the ghost instead of painting. */
  pegMode: boolean;
  /** The frame whose ghost a drag moves (a frame id). */
  pegTarget: string | null;
  /** Motion (A1): canvas drags move the track and key X / Y at the playhead. */
  motionDrag: boolean;
  /** Motion pivot (v0.275.0): a press on the canvas puts it there. */
  pivotMode: boolean;
  /** Motion route (v0.274.0): canvas drags draw it, or edit its points. */
  routeMode: 'draw' | 'edit' | null;
  /** Play range: null ⇒ the whole timeline. */
  markIn: number | null;
  markOut: number | null;
}>({
  enabled: false,
  playing: false,
  slot: 0,
  dir: 1,
  settings: { ...DEFAULT_ANIMATION },
  everEnabled: false,
  selected: [],
  selectMode: false,
  markers: [],
  scrubbing: false,
  outOfPegs: {},
  pegMode: false,
  pegTarget: null,
  motionDrag: false,
  pivotMode: false,
  routeMode: null,
  markIn: null,
  markOut: null,
});

export const animationState = state;

export interface FrameInfo {
  id: string;
  hold: number;
  /** First timeline slot this frame occupies. */
  firstSlot: number;
}

/**
 * True when this document is an exposure sheet rather than a flipbook —
 * derived from the layers (any top-level track group), never stored, so the
 * answer can't drift from the data (docs/animation-tracks-spec.md).
 */
export function inTracksMode(): boolean {
  return isTracksDoc(documentState.layers);
}

/** The track the active layer sits in (tracks mode only). */
export function activeTrack(): Track | null {
  const id = documentState.activeLayerId;
  return id ? trackOfLayer(documentState.layers, id) : null;
}

/**
 * Frames: top-level nodes bottom-first, roles and HIDDEN nodes excluded — a
 * hidden frame leaves the timeline (playback, export, onion, slot count) the
 * way Procreate's Animation Assist drops it, instead of playing as a blank
 * slot (round 46). In tracks mode this is
 * the ACTIVE TRACK's sheets instead — the strip shows the row you're working
 * on, which keeps every Tier-1 control meaningful until the grid lands (P2).
 */
export function frames(): FrameInfo[] {
  if (inTracksMode()) {
    const t = activeTrack();
    if (!t) return [];
    return t.sheets.map((s) => ({ id: s.id, hold: s.hold, firstSlot: s.start }));
  }
  const out: FrameInfo[] = [];
  let slot = 0;
  for (const n of documentState.layers) {
    if (n.animRole || !n.visible) continue;
    const hold = Math.max(1, Math.round(n.holdFrames ?? 1));
    out.push({ id: n.id, hold, firstSlot: slot });
    slot += hold;
  }
  return out;
}

/**
 * What the compositor should show at the current column. In tracks mode every
 * track draws (each picking its own sheet); in flipbook mode it's the single
 * current frame plus the background/foreground roles.
 */
export function previewForColumn(column: number = state.slot): {
  soloIds: string[];
  alwaysIds: string[];
  sheets: Record<string, string>;
  motion: Record<string, MotionAt>;
  /** Shapes that move inside their vector layer, by `shapeMotionId`: only of
   *  layers on show, since each such layer is drawn again for it. */
  shapes: Record<string, MotionAt>;
} {
  const motion = motionForColumn(column);
  const shapesOf = (shown: readonly LayerMeta[]) => shapeMovesIn(shown, column, { width: documentState.docWidth || 1, height: documentState.docHeight || 1 });
  if (!inTracksMode()) {
    const f = frameAtSlot(column);
    const soloIds = f ? [f.id] : [];
    const alwaysIds = roleIds();
    const shown = documentState.layers.filter((n) => soloIds.includes(n.id) || alwaysIds.includes(n.id));
    return { soloIds, alwaysIds, sheets: {}, motion, shapes: shapesOf(shown) };
  }
  const at = sheetsAtColumn(tracksOf(documentState.layers), column);
  const sheets: Record<string, string> = {};
  for (const { trackId, sheetId } of at) if (trackId !== sheetId) sheets[trackId] = sheetId;
  const shown = at.flatMap((s) => findLayerMeta(s.sheetId) ?? []);
  return { soloIds: at.map((s) => s.trackId), alwaysIds: [], sheets, motion, shapes: shapesOf(shown) };
}

/**
 * Keyframed motion (A1) of every node at a column: a track, a flipbook frame
 * or a role, and any layer or group inside one, which moves within its parent.
 * Nodes with no keys, or at rest there, are left out so they draw in place at
 * no cost. An adjustment layer has no picture to move.
 */
export function motionForColumn(column: number = state.slot): Record<string, MotionAt> {
  const out: Record<string, MotionAt> = {};
  const doc = { width: documentState.docWidth || 1, height: documentState.docHeight || 1 };
  const walk = (nodes: readonly LayerMeta[]) => {
    for (const n of nodes) {
      const at = n.adjustmentKind ? null : motionAt(n.animMotion, column, doc);
      if (at && !isRest(at)) out[n.id] = at;
      if (n.children) walk(n.children);
    }
  };
  walk(documentState.layers);
  return out;
}

/** Ids of role nodes (drawn in every frame). */
export function roleIds(): string[] {
  return documentState.layers.filter((n) => n.animRole).map((n) => n.id);
}

/** Total timeline slots: columns in tracks mode, frames×holds in flipbook. */
export function totalSlots(): number {
  if (inTracksMode()) return columnCount(tracksOf(documentState.layers));
  return frames().reduce((s, f) => s + f.hold, 0);
}

/**
 * The holds that make the timeline `slots` long, and the length they reach
 * (a drawing can be held only so long). Whatever shows on the last frame is
 * held on: every track's drawing that ends there, or the flipbook's last frame.
 */
export function holdsToReach(slots: number): { holds: { id: string; hold: number }[]; slots: number } {
  const end = totalSlots();
  const last = inTracksMode()
    ? tracksOf(documentState.layers).flatMap((t) => t.sheets).filter((s) => s.start + s.hold === end)
    : frames().slice(-1);
  if (slots <= end || !last.length) return { holds: [], slots: end };
  const by = Math.min(slots - end, ...last.map((s) => Math.max(0, MAX_HOLD - s.hold)));
  return by > 0 ? { holds: last.map((s) => ({ id: s.id, hold: s.hold + by })), slots: end + by } : { holds: [], slots: end };
}

/**
 * The frame at a timeline slot, or null with no frames. In tracks mode the
 * sheet is looked up by column and a gap really is nothing — the active track
 * may simply have no drawing there.
 */
export function frameAtSlot(slot: number): FrameInfo | null {
  const fs = frames();
  if (fs.length === 0) return null;
  if (inTracksMode()) {
    return fs.find((f) => slot >= f.firstSlot && slot < f.firstSlot + f.hold) ?? null;
  }
  const total = fs.reduce((s, f) => s + f.hold, 0);
  const t = Math.max(0, Math.min(total - 1, slot));
  for (const f of fs) if (t < f.firstSlot + f.hold) return f;
  return fs[fs.length - 1];
}

export function currentFrame(): FrameInfo | null {
  return frameAtSlot(state.slot);
}

/** The frame a layer belongs to (itself, or the group frame containing it). */
function frameOfLayer(layerId: string): FrameInfo | null {
  for (const f of frames()) {
    const node = documentState.layers.find((n) => n.id === f.id);
    if (node && findLayerMeta(layerId, [node])) return f;
  }
  return null;
}

/** True when the layer lives in a background/foreground role node. */
function inRoleNode(layerId: string): boolean {
  return documentState.layers.some((n) => n.animRole && findLayerMeta(layerId, [n]));
}

/**
 * Point the active layer at the frame under the playhead, so you always paint
 * on the frame you're looking at — including while playback runs (Callipeg's
 * draw-during-play). A sublayer selection inside a group frame is kept: only
 * *leaving* that frame moves the selection.
 */
export function syncActiveToPlayhead(): void {
  if (!state.enabled) return;
  // Tracks: select this column's sheet ON THE TRACK YOU'RE ON. Moving the
  // playhead is a move through time, never a move to another row.
  if (inTracksMode()) {
    const t = activeTrack();
    if (!t || t.kind === 'static') return;
    const sheet = t.sheets.find((s) => state.slot >= s.start && state.slot < s.start + s.hold);
    // A layer picked inside this drawing stays picked: only leaving it moves on.
    const active = documentState.activeLayerId;
    const drawing = sheet && findLayerMeta(sheet.id);
    if (drawing && !(active && findLayerMeta(active, [drawing]))) setActiveLayer(sheet.id);
    return;
  }
  const f = currentFrame();
  if (!f) return;
  const active = documentState.activeLayerId;
  if (active && frameOfLayer(active)?.id === f.id) return;
  // Background/foreground layers aren't frames — they show under or over all of
  // them, so scrubbing must not steal the selection while you paint on one.
  if (active && inRoleNode(active)) return;
  setActiveLayer(f.id);
}

/**
 * The inverse: selecting a frame's layer elsewhere (the Layers panel) moves
 * the playhead to it. Without this you'd be painting on a layer the solo
 * preview isn't showing. Stays put while the frame is already under the
 * playhead, so a hold doesn't snap back to its first slot.
 */
export function syncPlayheadToActive(): void {
  if (!state.enabled) return;
  const active = documentState.activeLayerId;
  if (!active) return;
  const f = frameOfLayer(active);
  if (!f || f.id === currentFrame()?.id) return;
  setSlot(f.firstSlot);
}

/**
 * Pure playback step over the slots `lo..hi` (the mark-in/out range, or the
 * whole timeline). Returns the new slot, direction, and whether playback
 * finished ('once').
 */
export function stepSlot(
  slot: number,
  lo: number,
  hi: number,
  mode: LoopMode,
  dir: 1 | -1,
): { slot: number; dir: 1 | -1; done: boolean } {
  if (hi <= lo) return { slot: lo, dir, done: mode === 'once' };
  const at = Math.max(lo, Math.min(hi, slot));
  const next = at + dir;
  if (mode === 'loop') {
    const span = hi - lo + 1;
    return { slot: lo + (((next - lo) % span) + span) % span, dir, done: false };
  }
  if (mode === 'pingpong') {
    if (next > hi) return { slot: hi - 1, dir: -1, done: false };
    if (next < lo) return { slot: lo + 1, dir: 1, done: false };
    return { slot: next, dir, done: false };
  }
  // once
  if (next > hi) return { slot: hi, dir, done: true };
  return { slot: next, dir, done: false };
}

export function setAnimationEnabled(on?: boolean): void {
  const next = on ?? !state.enabled;
  setState('enabled', next);
  if (next) setState('everEnabled', true);
  if (!next) {
    setState('playing', false);
    setState('selected', []);
    setState('selectMode', false);
    setState({ motionDrag: false, pivotMode: false, routeMode: null });
  }
  setState('slot', Math.min(state.slot, Math.max(0, totalSlots() - 1)));
}

export function setPlaying(on?: boolean): void {
  setState('playing', on ?? !state.playing);
  if (!state.playing) return;
  const { lo, hi } = playRange();
  // Starting outside the marked range (or at the end of a play-once) begins at
  // the in-point rather than playing nothing.
  if (state.slot < lo || state.slot > hi || (state.settings.loop === 'once' && state.slot >= hi)) {
    setState('slot', lo);
    setState('dir', 1);
    syncActiveToPlayhead();
  }
}

export function setSlot(slot: number): void {
  setState('slot', Math.max(0, Math.min(Math.max(0, totalSlots() - 1), Math.round(slot))));
  syncActiveToPlayhead();
}

/** Advance one playback tick; stops on 'once' completion. */
export function tick(): void {
  const { lo, hi } = playRange();
  const r = stepSlot(state.slot, lo, hi, state.settings.loop, state.dir);
  setState('slot', r.slot);
  setState('dir', r.dir);
  if (r.done) setState('playing', false);
  syncActiveToPlayhead();
}

/** Step `delta` FRAMES (not slots) from the current one, clamped at the ends. */
export function gotoFrame(delta: number): void {
  const fs = frames();
  if (fs.length === 0) return;
  const at = fs.findIndex((f) => f.id === currentFrame()?.id);
  const next = Math.max(0, Math.min(fs.length - 1, (at < 0 ? 0 : at) + delta));
  setSlot(fs[next].firstSlot);
}

export function firstFrame(): void {
  setSlot(0);
}

export function lastFrame(): void {
  const fs = frames();
  if (fs.length > 0) setSlot(fs[fs.length - 1].firstSlot);
}

/**
 * Run `make` and return the node it added (a group before its contents), or
 * null. Never read the active layer for this: any selection change fires the
 * playhead sync, which can move it to the drawing under the playhead before
 * the call returns. "+ Track" then carried THAT drawing off into the new track
 * (v0.272.3).
 */
function nodeAddedBy(make: () => void): string | null {
  const before = new Set<string>();
  const note = (nodes: LayerMeta[]): void => {
    for (const n of nodes) {
      before.add(n.id);
      note(n.children ?? []);
    }
  };
  note(documentState.layers);
  make();
  const find = (nodes: LayerMeta[]): string | null => {
    for (const n of nodes) if (!before.has(n.id)) return n.id;
    for (const n of nodes) {
      const inside = find(n.children ?? []);
      if (inside) return inside;
    }
    return null;
  };
  return find(documentState.layers);
}

/**
 * Add an empty frame right after the current one and move the playhead onto
 * it (Callipeg's +: the new sheet lands next to the one you're on, not at the
 * end of the animation). The engine inserts above the active layer, so
 * selecting the current frame first puts the new frame after it.
 */
export function addFrameAfterCurrent(): void {
  const f = currentFrame();
  if (f) setActiveLayer(f.id);
  const added = nodeAddedBy(addLayer);
  const landed = added ? frameOfLayer(added) : null;
  if (landed) setSlot(landed.firstSlot);
}

/**
 * Turn a flipbook into an exposure sheet: wrap the frames into one track, so
 * they become that track's sheets. The timeline is unchanged by construction —
 * the sheets keep their holds and pack in the same order — you simply now have
 * a row you can add more rows beside. Background/foreground layers stay
 * top-level and become static tracks.
 *
 * Returns null on success, or why it couldn't.
 */
export function convertToTracks(): string | null {
  if (inTracksMode()) return 'Already using tracks';
  const fs = frames();
  if (fs.length < 2) return 'Needs at least two frames';
  const isGroupFrame = (id: string) => documentState.layers.find((n) => n.id === id)?.kind === 'group';
  if (fs.some((f) => isGroupFrame(f.id))) return 'Group frames can’t be converted yet';
  const trackId = nodeAddedBy(() => groupLayers(fs.map((f) => f.id)));
  if (!trackId) return 'Could not create the track';
  setNodeAnimMeta(trackId, { animTrack: true });
  setLayerProps(trackId, { name: nextTrackName() });
  setSlot(state.slot);
  return null;
}

/**
 * "Track N" for a new track, N one past the highest already used — a group
 * made by Convert / + Track used to keep its "Group N" name (round 46). Never
 * reuses a number, so a new row on top always reads as the newest.
 */
function nextTrackName(): string {
  let max = 0;
  for (const n of documentState.layers) {
    const m = /^Track (\d+)$/.exec(n.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `Track ${max + 1}`;
}

/**
 * The flipbook's "+ Track": turn the frames into a track and add an empty one
 * above it, ready to draw on — the rough-under-clean setup in one tap. Round
 * 46 (Sumedh) asked for multiple animation layers because Convert to tracks…
 * sat out of sight in a frame's ⋮ menu. Returns null on success.
 */
export function startTracks(): string | null {
  const why = convertToTracks();
  if (why) return why;
  return addTrack();
}

/**
 * Add an empty track above the current one and move onto it — the row you add
 * when the line needs its own timing over the colour. Returns null on success.
 */
export function addTrack(): string | null {
  if (!inTracksMode()) return 'Convert to tracks first';
  const top = documentState.layers[documentState.layers.length - 1];
  if (top) setActiveLayer(top.id);
  const sheetId = nodeAddedBy(addLayer);
  if (!sheetId) return 'Could not add the track';
  // Selecting a track makes the playhead sync jump to one of its SHEETS, so
  // the new layer can land inside that track instead of beside it. Hoist it to
  // the top level explicitly rather than trusting where the selection was.
  if (trackOfLayer(documentState.layers, sheetId)?.id !== sheetId) {
    moveNodeTo(sheetId, null, documentState.layers.length);
  }
  const trackId = nodeAddedBy(() => groupLayer(sheetId));
  if (!trackId) return 'Could not add the track';
  setNodeAnimMeta(trackId, { animTrack: true });
  setLayerProps(trackId, { name: nextTrackName() });
  setActiveLayer(sheetId);
  return null;
}

/**
 * Slide a sheet along its row to `column`, which is how you open a gap or hold
 * a drawing back in time. Clamped so sheets can't overlap or swap places —
 * reordering is what dragging in the LAYER panel is for; here the row's order
 * is fixed and only its timing moves.
 */
export function moveSheet(sheetId: string, column: number): void {
  if (!inTracksMode()) return;
  const t = trackOfLayer(documentState.layers, sheetId);
  if (!t || t.kind === 'static') return;
  const at = t.sheets.findIndex((s) => s.id === sheetId);
  if (at < 0) return;
  const me = t.sheets[at];
  const prev = t.sheets[at - 1];
  const next = t.sheets[at + 1];
  const lo = prev ? prev.start + prev.hold : 0;
  const hi = next ? next.start - me.hold : Number.MAX_SAFE_INTEGER;
  const start = Math.max(lo, Math.min(hi, Math.round(column)));
  if (start === me.start) return;
  setNodeAnimMeta(sheetId, { animStart: start });
  setSlot(state.slot);
}

/**
 * Add an empty drawing to the active track at `column` — the gap you tap when
 * the line needs a new sheet three frames after the last one. Refuses to land
 * on top of an existing sheet: a column already showing a drawing is not a gap,
 * and silently shoving the neighbours along is exactly what an exposure sheet
 * is meant to stop doing. Returns null on success, or why it couldn't.
 */
export function addSheetAtColumn(column: number = state.slot): string | null {
  if (!inTracksMode()) return 'Convert to tracks first';
  const t = activeTrack();
  if (!t || t.kind === 'static') return 'Pick a track first';
  const col = Math.max(0, Math.round(column));
  if (sheetAtColumn(t, col)) return 'There’s already a drawing here';
  // Where it belongs in the row: after every sheet that starts before it. The
  // sheets after it are all pinned (an unpinned sheet packs against its
  // predecessor, so it can never sit after a gap), which is why inserting here
  // can't shift anything else in time.
  const index = t.sheets.filter((s) => s.start < col).length;
  const id = nodeAddedBy(addLayer);
  if (!id) return 'Could not add the drawing';
  // Place it explicitly rather than trusting where addLayer landed: selecting
  // a layer fires the playhead sync, which is free to move the selection out
  // from under us between the two calls (the v0.163.0 trap).
  moveNodeTo(id, t.id, index);
  setNodeAnimMeta(id, { animStart: col, holdFrames: 1 });
  setActiveLayer(id);
  setSlot(col);
  return null;
}

/** Tracks that hold drawings (static rows aren't rows you can delete/reorder). */
function sheetTracks(): Track[] {
  return tracksOf(documentState.layers).filter((t) => t.kind === 'sheets');
}

/**
 * Delete a whole track — the row and every drawing on it. The last remaining
 * track is kept: a tracks document with no tracks would silently become a
 * flipbook again, which is not what deleting a row means.
 */
export function deleteTrack(trackId: string): string | null {
  if (!inTracksMode()) return 'Not a tracks document';
  if (sheetTracks().length <= 1) return 'The last track is always kept';
  if (!documentState.layers.some((n) => n.id === trackId)) return 'No such track';
  deleteLayer(trackId);
  afterStructureChange();
  return null;
}

/**
 * Move a track one row up (+1, toward the front) or down. Rows ARE the
 * compositing order — this is what puts the line track over the colour — so
 * reordering here is a document-order change, not a timeline one; the columns
 * are untouched.
 */
export function moveTrack(trackId: string, delta: 1 | -1): string | null {
  if (!inTracksMode()) return 'Not a tracks document';
  const at = documentState.layers.findIndex((n) => n.id === trackId);
  if (at < 0) return 'No such track';
  if (at + delta < 0 || at + delta >= documentState.layers.length) return 'Already at the end';
  moveLayer(trackId, delta);
  return null;
}

// ── Markers + play range ────────────────────────────────────────────────────
// Markers live on the RULER, not on the frames: retiming or reordering sheets
// leaves them where they are (Callipeg's rule), because they mark moments in
// the shot — a key pose, a beat — not particular drawings.

/** Slots playback covers: the marked range, clamped, else the whole timeline. */
export function playRange(): { lo: number; hi: number } {
  const last = Math.max(0, totalSlots() - 1);
  const clamp = (n: number) => Math.max(0, Math.min(last, Math.round(n)));
  const a = state.markIn == null ? 0 : clamp(state.markIn);
  const b = state.markOut == null ? last : clamp(state.markOut);
  return a <= b ? { lo: a, hi: b } : { lo: b, hi: a };
}

/** True when a play range narrower than the whole timeline is set. */
export function hasMarkRange(): boolean {
  return state.markIn != null || state.markOut != null;
}

export function setMarkIn(slot: number | null = state.slot): void {
  setState('markIn', slot == null ? null : Math.max(0, Math.round(slot)));
}

export function setMarkOut(slot: number | null = state.slot): void {
  setState('markOut', slot == null ? null : Math.max(0, Math.round(slot)));
}

export function clearMarkRange(): void {
  setState({ markIn: null, markOut: null });
}

/** Drop a marker on the playhead; a slot already marked is left alone. */
export function addMarkerAtPlayhead(): void {
  const slot = state.slot;
  if (state.markers.some((m) => m.slot === slot)) return;
  const marker: Marker = {
    slot,
    name: `M${state.markers.length + 1}`,
    color: MARKER_COLORS[state.markers.length % MARKER_COLORS.length],
  };
  setState('markers', [...state.markers, marker].sort((a, b) => a.slot - b.slot));
}

export function removeMarker(slot: number): void {
  setState('markers', state.markers.filter((m) => m.slot !== slot));
}

export function renameMarker(slot: number, name: string): void {
  setState('markers', (ms) => ms.map((m) => (m.slot === slot ? { ...m, name } : m)));
}

export function setMarkerColor(slot: number, color: string): void {
  setState('markers', (ms) => ms.map((m) => (m.slot === slot ? { ...m, color } : m)));
}

/** Jump to the next (+1) or previous (−1) marker; stays put at the ends. */
export function gotoMarker(delta: number): void {
  const ms = state.markers;
  if (ms.length === 0) return;
  const next =
    delta > 0 ? ms.find((m) => m.slot > state.slot) : [...ms].reverse().find((m) => m.slot < state.slot);
  if (next) setSlot(next.slot);
}

// ── Frame selection + batch retiming ────────────────────────────────────────
// Callipeg's timeline works on a *range* of sheets: pick several, then set
// their duration, split them, or drop in-betweens between them. Ops with an
// empty selection fall back to the frame under the playhead, so every button
// does something sensible without selecting first.

/** Frames the timing ops act on: the selection, else the current frame. */
export function selectedFrameIds(): string[] {
  const live = frames();
  const picked = live.filter((f) => state.selected.includes(f.id)).map((f) => f.id);
  if (picked.length > 0) return picked;
  const f = currentFrame();
  return f ? [f.id] : [];
}

export function isFrameSelected(id: string): boolean {
  return state.selected.includes(id);
}

export function toggleFrameSelected(id: string): void {
  setState('selected', (sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));
}

/** Select every frame between the current one and `id` (inclusive). */
export function selectFrameRange(id: string): void {
  const fs = frames();
  const from = fs.findIndex((f) => f.id === currentFrame()?.id);
  const to = fs.findIndex((f) => f.id === id);
  if (from < 0 || to < 0) return;
  const [lo, hi] = from <= to ? [from, to] : [to, from];
  setState('selected', fs.slice(lo, hi + 1).map((f) => f.id));
}

export function selectAllFrames(): void {
  setState('selected', frames().map((f) => f.id));
}

export function invertFrameSelection(): void {
  const sel = state.selected;
  setState('selected', frames().filter((f) => !sel.includes(f.id)).map((f) => f.id));
}

export function clearFrameSelection(): void {
  setState('selected', []);
}

/** Open/close the timing ops bar. Leaving it always drops the selection. */
export function setSelectMode(on: boolean): void {
  setState('selectMode', on);
  if (!on) setState('selected', []);
}

/**
 * A tap on a frame or a grid cell: pick it, extend the range, or toggle it into
 * the batch. Shared by both timeline surfaces so shift/ctrl mean the same thing
 * in the strip and in the exposure sheet. Returns true when it selected rather
 * than navigated, so the caller can skip its own "go there" behaviour.
 */
export function tapFrame(id: string, mods: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): boolean {
  if (mods.shiftKey) {
    setSelectMode(true);
    selectFrameRange(id);
    return true;
  }
  if (mods.ctrlKey || mods.metaKey || state.selectMode) {
    setSelectMode(true);
    toggleFrameSelected(id);
    return true;
  }
  return false;
}

/** Drop ids that no longer exist and pull the playhead back in range. */
function afterStructureChange(): void {
  const live = new Set(frames().map((f) => f.id));
  setState('selected', (sel) => sel.filter((id) => live.has(id)));
  setSlot(Math.min(state.slot, Math.max(0, totalSlots() - 1)));
}

/** Hold every selected frame for `hold` timeline slots. */
export function setFramesDuration(hold: number): number {
  const ids = selectedFrameIds();
  for (const id of ids) setNodeAnimMeta(id, { holdFrames: hold });
  afterStructureChange();
  return ids.length;
}

/**
 * Cut each selected frame into sheets of `duration` slots, keeping its content
 * and its total timing (the last piece takes the remainder). Group frames are
 * skipped — the engine doesn't duplicate groups. Returns how many were split.
 */
export function splitFrames(duration: number): number {
  const step = Math.max(1, Math.round(duration));
  let done = 0;
  for (const id of selectedFrameIds()) {
    const f = frames().find((x) => x.id === id);
    const node = documentState.layers.find((n) => n.id === id);
    if (!f || !node || node.kind === 'group') continue;
    const pieces = Math.ceil(f.hold / step);
    if (pieces < 2) continue;
    const ids = [id];
    for (let i = 1; i < pieces; i++) {
      const copy = nodeAddedBy(() => duplicateLayer(id));
      if (!copy) break;
      ids.push(copy);
    }
    // Each copy lands directly above the source, so creation order is the
    // reverse of timeline order — sort before handing out the durations, or
    // the remainder ends up in the middle of the run.
    const order = new Map(frames().map((f, i) => [f.id, i]));
    ids.sort((x, y) => (order.get(x) ?? 0) - (order.get(y) ?? 0));
    for (let i = 0; i < ids.length; i++) {
      const last = i === ids.length - 1;
      setNodeAnimMeta(ids[i], { holdFrames: last ? f.hold - step * (ids.length - 1) : step });
    }
    done++;
  }
  afterStructureChange();
  return done;
}

/** Add an empty frame after each selected frame (the in-between you draw into). */
export function addInbetweens(): number {
  const ids = selectedFrameIds();
  for (const id of ids) {
    setActiveLayer(id);
    addLayer();
  }
  afterStructureChange();
  return ids.length;
}

/** Duplicate each selected frame, content and all. Groups are skipped. */
export function duplicateFrames(): number {
  let done = 0;
  for (const id of selectedFrameIds()) {
    const node = documentState.layers.find((n) => n.id === id);
    if (!node || node.kind === 'group') continue;
    duplicateLayer(id);
    done++;
  }
  afterStructureChange();
  return done;
}

/** Delete the selected frames, always leaving at least one behind. */
export function deleteFrames(): number {
  let done = 0;
  for (const id of selectedFrameIds()) {
    if (frames().length <= 1) break;
    deleteLayer(id);
    done++;
  }
  afterStructureChange();
  return done;
}

export function setAnimSettings(patch: Partial<AnimationSettings>): void {
  const next = { ...state.settings, ...patch };
  next.fps = Math.max(1, Math.min(60, Math.round(next.fps)));
  next.onionBefore = Math.max(0, Math.min(ONION_MAX, Math.round(next.onionBefore)));
  next.onionAfter = Math.max(0, Math.min(ONION_MAX, Math.round(next.onionAfter)));
  next.onionOpacity = Math.max(0.05, Math.min(1, next.onionOpacity));
  setState('settings', next);
}

/** Onion skins on/off, keeping the before/after counts for when they come back. */
export function toggleOnion(on?: boolean): void {
  setAnimSettings({ onionEnabled: on ?? !state.settings.onionEnabled });
}

/** Mute/unmute one neighbour by signed distance (−1 = the frame before). */
export function toggleOnionNeighbour(distance: number): void {
  const muted = state.settings.onionMuted;
  setAnimSettings({
    onionMuted: muted.includes(distance) ? muted.filter((d) => d !== distance) : [...muted, distance],
  });
}

export function isOnionNeighbourMuted(distance: number): boolean {
  return state.settings.onionMuted.includes(distance);
}

/** The ruler sets this while it's being dragged. */
export function setScrubbing(on: boolean): void {
  setState('scrubbing', on);
}

/** '#rrggbb' → normalised rgb, or null when it isn't a hex colour. */
function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export interface OnionGhost {
  /** The node the ghost pass draws: a frame, or a TRACK in tracks mode. */
  id: string;
  opacity: number;
  tint: [number, number, number] | null;
  /** Out-of-pegs offset for this ghost (display only), or null. */
  peg: Peg | null;
  /** Tracks: the sheet `id` should show for this ghost. */
  sheet?: string;
}

// ── Out of pegs ─────────────────────────────────────────────────────────────
// Callipeg's best idea: move an onion skin around WITHOUT moving the drawing,
// the way you slide the paper under your hand to keep a head turn on model.
// Purely a display offset — it never touches pixels, history or layer order.

export interface Peg {
  /** Offset in document px. */
  dx: number;
  dy: number;
  /** Rotation in radians about the document centre. */
  rot: number;
  scale: number;
}

const NO_PEG: Peg = { dx: 0, dy: 0, rot: 0, scale: 1 };

/** The peg on a frame, or null when it sits where it was drawn. */
export function pegFor(id: string): Peg | null {
  return state.outOfPegs[id] ?? null;
}

export function hasPegs(): boolean {
  return Object.keys(state.outOfPegs).length > 0;
}

/** Nudge/rotate/scale one frame's ghost. Absolute values, not deltas. */
export function setPeg(id: string, patch: Partial<Peg>): void {
  const next = { ...(state.outOfPegs[id] ?? NO_PEG), ...patch };
  next.scale = Math.max(0.1, Math.min(4, next.scale));
  setState('outOfPegs', id, next);
}

// Setting a store path to an object MERGES it, so a peg has to be removed by
// writing undefined at its key — returning a copy without it leaves it behind.
export function resetPeg(id: string): void {
  setState('outOfPegs', id, undefined as unknown as Peg);
}

export function resetAllPegs(): void {
  for (const id of Object.keys(state.outOfPegs)) resetPeg(id);
}

/** Which frame the canvas drag nudges while out-of-pegs mode is on. */
export function setPegTarget(id: string | null): void {
  setState('pegTarget', id);
}

export function setPegMode(on: boolean): void {
  setState('pegMode', on);
  if (!on) setState('pegTarget', null);
  if (on) setState({ motionDrag: false, pivotMode: false, routeMode: null });
}

/** Motion (A1): canvas drags move the track you are on instead of painting.
 *  Exclusive with out of pegs, which also claims canvas drags. */
export function setMotionDrag(on: boolean): void {
  if (on) setPegMode(false);
  setState({ motionDrag: on, ...(on ? { pivotMode: false, routeMode: null } : {}) });
}

/** Motion pivot: a press or drag on the canvas puts the pivot there. */
export function setPivotMode(on: boolean): void {
  if (on) setPegMode(false);
  setState({ pivotMode: on, ...(on ? { motionDrag: false, routeMode: null } : {}) });
}

/** Any Motion mode that claims canvas presses. */
export function motionOnCanvas(): boolean {
  return state.motionDrag || state.pivotMode || !!state.routeMode;
}

/** Motion route: canvas drags draw the line the track follows, or move its
 *  points. Exclusive with the other modes that claim canvas drags. */
export function setRouteMode(mode: 'draw' | 'edit' | null): void {
  if (mode) setPegMode(false);
  setState({ routeMode: mode, ...(mode ? { motionDrag: false, pivotMode: false } : {}) });
}

/**
 * The ghost frames to composite around the current one: nearest first, opacity
 * falling off with distance, previous and next tinted their own colour. Empty
 * while playing (you're watching the animation, not drawing against it) and
 * while scrubbing if that option is on.
 */
export function onionGhosts(): OnionGhost[] {
  const st = state.settings;
  if (!state.enabled || !st.onionEnabled || state.playing) return [];
  if (st.onionHideWhileScrubbing && state.scrubbing) return [];
  const frame = currentFrame();
  if (!frame) return [];
  const fs = frames();
  const at = fs.findIndex((f) => f.id === frame.id);
  if (at < 0) return [];
  const before = hexToRgb(st.onionColorBefore) ?? hexToRgb(ONION_BEFORE)!;
  const after = hexToRgb(st.onionColorAfter) ?? hexToRgb(ONION_AFTER)!;
  const out: OnionGhost[] = [];
  // In tracks mode the ghosts are the ACTIVE TRACK's neighbouring sheets, and
  // the pass draws that track showing a different sheet — you onion the row
  // you're drawing on while the other rows sit still.
  const trackId = inTracksMode() ? activeTrack()?.id : null;
  const add = (d: number) => {
    if (st.onionMuted.includes(d)) return;
    const f = fs[at + d];
    if (!f) return;
    out.push({
      id: trackId ?? f.id,
      opacity: st.onionOpacity / Math.abs(d),
      tint: st.onionTint ? (d < 0 ? before : after) : null,
      peg: state.outOfPegs[f.id] ? { ...state.outOfPegs[f.id] } : null,
      sheet: trackId ? f.id : undefined,
    });
  };
  for (let d = 1; d <= st.onionBefore; d++) add(-d);
  for (let d = 1; d <= st.onionAfter; d++) add(d);
  return out;
}

/** Seed from a loaded document's meta (or reset for a fresh/legacy doc). */
export function seedAnimation(meta: StoredAnimation | undefined): void {
  setState({
    everEnabled: meta != null,
    enabled: meta?.enabled ?? false,
    playing: false,
    slot: 0,
    dir: 1,
    selected: [],
    selectMode: false,
    scrubbing: false,
    pegMode: false,
    pegTarget: null,
    motionDrag: false,
    pivotMode: false,
    routeMode: null,
    outOfPegs: meta?.outOfPegs
      ? Object.fromEntries(Object.entries(meta.outOfPegs).map(([k, v]) => [k, { ...v }]))
      : {},
    markers: meta?.markers ? [...meta.markers].sort((a, b) => a.slot - b.slot) : [],
    markIn: meta?.markIn ?? null,
    markOut: meta?.markOut ?? null,
    settings: meta
      ? {
          fps: meta.fps,
          loop: meta.loop,
          // Documents saved before the on/off switch existed load with onion on.
          onionEnabled: meta.onionEnabled ?? true,
          onionBefore: meta.onionBefore,
          onionAfter: meta.onionAfter,
          onionOpacity: meta.onionOpacity,
          onionTint: meta.onionTint,
          // Onion II fields; documents saved before them get the defaults.
          onionColorBefore: meta.onionColorBefore ?? ONION_BEFORE,
          onionColorAfter: meta.onionColorAfter ?? ONION_AFTER,
          onionFront: meta.onionFront ?? false,
          onionHideWhileScrubbing: meta.onionHideWhileScrubbing ?? false,
          onionMuted: meta.onionMuted ? [...meta.onionMuted] : [],
        }
      : { ...DEFAULT_ANIMATION },
  });
}

/**
 * Snapshot for the autosaved document meta (undefined until first enabled).
 * Every array and object here must be PLAIN: IndexedDB structured-clones the
 * payload and a Solid store proxy is not cloneable, so handing one over fails
 * the save (silently, until you reload and the work is gone).
 */
export function animationMetaForSave(): StoredAnimation | undefined {
  if (!state.everEnabled) return undefined;
  return {
    enabled: state.enabled,
    ...state.settings,
    onionMuted: [...state.settings.onionMuted],
    markers: state.markers.map((m) => ({ ...m })),
    outOfPegs: Object.fromEntries(Object.entries(state.outOfPegs).map(([k, v]) => [k, { ...v }])),
    markIn: state.markIn,
    markOut: state.markOut,
  };
}


// ── Export frame source (P4) ─────────────────────────────────────────────────
// The canvas registers a renderer that composites one frame (solo node + role
// layers, no ghosts) to a canvas; the store maps timeline slots → frame ids.

export interface ColumnPreview {
  soloIds: string[];
  alwaysIds: string[];
  sheets: Record<string, string>;
  /** Keyframed motion at this column (absent ⇒ nothing moves). */
  motion?: Record<string, MotionAt>;
  /** The same for shapes of vector layers, by `shapeMotionId`. */
  shapes?: Record<string, MotionAt>;
}

let frameRenderer: ((p: ColumnPreview) => HTMLCanvasElement | null) | null = null;

export function registerFrameRenderer(fn: ((p: ColumnPreview) => HTMLCanvasElement | null) | null): void {
  frameRenderer = fn;
}

export interface AnimFrameSource {
  width: number;
  height: number;
  totalSlots: number;
  frameForSlot(slot: number): HTMLCanvasElement | null;
}

/**
 * Build an export frame source from the current document + registered renderer.
 * With `rangeOnly`, it exports just the mark-in/out stretch — what you marked
 * to review is what you hand over — otherwise the whole timeline.
 */
export function buildFrameSource(width: number, height: number, rangeOnly = false): AnimFrameSource {
  const { lo, hi } = rangeOnly && hasMarkRange() ? playRange() : { lo: 0, hi: Math.max(0, totalSlots() - 1) };
  return {
    width,
    height,
    totalSlots: totalSlots() === 0 ? 0 : hi - lo + 1,
    frameForSlot(slot) {
      // Same per-column preview the canvas uses, so a tracks document exports
      // every track at that column rather than one frame.
      const p = previewForColumn(lo + slot);
      return p.soloIds.length > 0 && frameRenderer ? frameRenderer(p) : null;
    },
  };
}
