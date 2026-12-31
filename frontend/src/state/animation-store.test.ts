import { beforeEach, describe, expect, test } from 'bun:test';
import { MAX_HOLD } from '../engine/animation-meta';
import type { LayerMeta } from '../engine/paint-engine';
import {
  addFrameAfterCurrent,
  addInbetweens,
  addMarkerAtPlayhead,
  animationMetaForSave,
  buildFrameSource,
  animationState,
  clearFrameSelection,
  clearMarkRange,
  currentFrame,
  deleteFrames,
  duplicateFrames,
  firstFrame,
  frames,
  gotoFrame,
  gotoMarker,
  invertFrameSelection,
  hasPegs,
  activeTrack,
  addSheetAtColumn,
  addTrack,
  deleteTrack,
  moveTrack,
  setSelectMode,
  tapFrame,
  convertToTracks,
  startTracks,
  inTracksMode,
  moveSheet,
  lastFrame,
  onionGhosts,
  pegFor,
  playRange,
  previewForColumn,
  roleIds,
  resetAllPegs,
  resetPeg,
  registerFrameRenderer,
  removeMarker,
  renameMarker,
  seedAnimation,
  selectAllFrames,
  selectedFrameIds,
  selectFrameRange,
  setAnimationEnabled,
  setAnimSettings,
  setFramesDuration,
  setMarkerColor,
  setMarkIn,
  setMarkOut,
  setPeg,
  setPlaying,
  setScrubbing,
  setSlot,
  splitFrames,
  toggleOnionNeighbour,
  stepSlot,
  syncActiveToPlayhead,
  tick,
  toggleFrameSelected,
  toggleOnion,
  totalSlots,
} from './animation-store';
import { type Track, tracksOf } from './animation-tracks';
import { unwrap } from 'solid-js/store';
import {
  type DocumentHandler,
  documentState,
  registerDocumentHandler,
  setLayersMeta,
} from './document-store';

/**
 * Animation Assist store — the timeline maths and the playhead⇄active-layer
 * coupling that lets you draw on the frame you're looking at (Callipeg's
 * "draw during playback"). The engine is faked: only setActiveLayer/addLayer
 * are exercised, since nothing here touches pixels.
 *
 * Run with `bun run test` (from `frontend/`), NOT bare `bun test`: the script
 * passes `--conditions browser` so solid-js/store resolves to the build the app
 * ships. Bun's default (SSR) build's `reconcile` never shrinks an array's
 * length, which leaves holes in `documentState.layers` and fails these tests
 * for reasons that don't exist in the browser.
 */

const layer = (id: string, extra: Partial<LayerMeta> = {}): LayerMeta =>
  ({
    id,
    name: id,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    kind: 'layer',
    clipped: false,
    locked: false,
    alphaLock: false,
    inheritAlpha: false,
    hasMask: false,
    maskActive: false,
    maskEnabled: true,
    ...extra,
  }) as LayerMeta;

const group = (id: string, children: LayerMeta[], extra: Partial<LayerMeta> = {}): LayerMeta =>
  layer(id, { kind: 'group', children, ...extra });

let added = 0;
/** The plain (non-proxied) layer list the fake engine owns — reconcile must
 *  never be handed the store's own array back. */
let current: LayerMeta[] = [];
let nextId = 0;

/** Load a layer stack the way the engine reports it. */
function setLayers(list: LayerMeta[], active: string | null): void {
  current = list;
  setLayersMeta(list, active);
}

/** Push the fake engine's stack to the store (fresh array, like the engine). */
function emit(active: string | null): void {
  current = current.map((n) => ({ ...n }));
  setLayersMeta(current, active);
}

const indexOfTop = (id: string): number => current.findIndex((n) => n.id === id);

/** Find a node at either level, with the array it lives in — the engine's
 *  findNode recurses, and a SHEET is a child of its track. */
function findNodeIn(
  id: string,
): { node: LayerMeta; container: LayerMeta[]; index: number } | null {
  const at = indexOfTop(id);
  if (at >= 0) return { node: current[at], container: current, index: at };
  for (const n of current) {
    const kids = n.children as LayerMeta[] | undefined;
    const i = kids?.findIndex((c) => c.id === id) ?? -1;
    if (i >= 0) return { node: kids![i], container: kids!, index: i };
  }
  return null;
}

/**
 * Engine stand-in with the layer ops the timing tools drive. It mirrors the
 * real engine's placement rules: addLayer and duplicateLayer both insert
 * directly ABOVE the source and make the new node active.
 */
/** Set: the layer the playhead sync selects as soon as a layer is added. */
let fakeSync: string | null = null;

function fakeEngine(): void {
  fakeSync = null;
  added = 0;
  nextId = 0;
  const handler = {
    setActiveLayer: (id: string) => setLayersMeta(current, id),
    // The real addLayer inserts into the ACTIVE layer's own container — so with
    // a sheet selected the new layer lands inside that track, not beside it.
    // A top-level-only fake would hide exactly the placement bugs tracks have.
    addLayer: () => {
      added++;
      const loc = findNodeIn(documentState.activeLayerId ?? '');
      const node = layer(`new${++nextId}`);
      if (loc) loc.container.splice(loc.index + 1, 0, node);
      else current.push(node);
      emit(node.id);
      if (fakeSync) emit(fakeSync);
    },
    duplicateLayer: (id: string) => {
      const at = indexOfTop(id);
      if (at < 0 || current[at].kind === 'group') return; // engine refuses groups
      const copy = { ...current[at], id: `copy${++nextId}`, name: `${current[at].name} copy` };
      current.splice(at + 1, 0, copy);
      emit(copy.id);
    },
    deleteLayer: (id: string) => {
      const at = indexOfTop(id);
      if (at < 0) return;
      current.splice(at, 1);
      emit(current[Math.min(at, current.length - 1)]?.id ?? null);
    },
    setLayerProps: (id: string, props: { name?: string }) => {
      const node = current.find((n) => n.id === id);
      if (node && props.name !== undefined) node.name = props.name;
      emit(documentState.activeLayerId);
    },
    groupLayer: (id: string) => {
      const at = indexOfTop(id);
      if (at < 0) return;
      const node = current[at];
      current.splice(at, 1);
      const g = layer(`grp${++nextId}`, { kind: 'group', children: [node] });
      current.splice(at, 0, g);
      emit(g.id);
    },
    // Mirrors applyMoveTo: same-container moves compensate for the removal
    // shifting later indices down, and a group can only live at the top level.
    moveNodeTo: (id: string, parentId: string | null, index: number) => {
      const loc = findNodeIn(id);
      if (!loc) return;
      if (loc.node.kind === 'group' && parentId !== null) return; // no nested groups
      const dest = parentId === null ? current : findNodeIn(parentId)?.node.children;
      if (!dest) return;
      let target = index;
      if (loc.container === dest && loc.index < index) target -= 1;
      if (loc.container === dest && target === loc.index) return; // identity move
      loc.container.splice(loc.index, 1);
      dest.splice(Math.max(0, Math.min(target, dest.length)), 0, loc.node);
      emit(loc.node.id);
    },
    // Mirrors applyMove for a GROUP: a plain swap with its neighbour, and a
    // no-op at the edge (a top-level node has no parent to escape into).
    moveLayer: (id: string, delta: 1 | -1) => {
      const at = indexOfTop(id);
      if (at < 0) return;
      const to = at + delta;
      if (to < 0 || to >= current.length) return;
      const [node] = current.splice(at, 1);
      current.splice(to, 0, node);
      emit(documentState.activeLayerId);
    },
    groupLayers: (ids: string[]) => {
      const picks = current.filter((n) => ids.includes(n.id) && n.kind !== 'group');
      if (picks.length < 2) return;
      const topIndex = Math.max(...picks.map((n) => indexOfTop(n.id)));
      const below = picks.filter((n) => indexOfTop(n.id) < topIndex).length;
      current = current.filter((n) => !ids.includes(n.id));
      const g = layer(`grp${++nextId}`, { kind: 'group', children: picks });
      current.splice(topIndex - below, 0, g);
      emit(g.id);
    },
    setNodeAnimMeta: (
      id: string,
      meta: {
        holdFrames?: number | null;
        animRole?: 'background' | 'foreground' | null;
        animTrack?: boolean | null;
        animStart?: number | null;
      },
    ) => {
      // The engine's findNode recurses, and a SHEET is a child of its track —
      // a top-level-only fake would silently drop every sheet retime.
      const node =
        current.find((n) => n.id === id) ??
        current.flatMap((n) => n.children ?? []).find((c) => c.id === id);
      if (!node) return;
      if (meta.holdFrames !== undefined) {
        node.holdFrames = meta.holdFrames == null ? undefined : Math.max(1, Math.min(MAX_HOLD, Math.round(meta.holdFrames)));
      }
      if (meta.animRole !== undefined) node.animRole = meta.animRole ?? undefined;
      if (meta.animTrack !== undefined) node.animTrack = meta.animTrack ?? undefined;
      if (meta.animStart !== undefined) node.animStart = meta.animStart ?? undefined;
      emit(documentState.activeLayerId);
    },
  } as unknown as DocumentHandler;
  registerDocumentHandler(handler);
}

/** Frame ids with their holds, bottom-first — the shape assertions read. */
const frameShape = (): [string, number][] => frames().map((f) => [f.id, f.hold]);

/** Every row of the exposure sheet, bottom-first (static rows included). */
const tracksOfDoc = (): Track[] => tracksOf(documentState.layers);

/** Three one-frame layers, bottom-first: a=frame 1, b=frame 2, c=frame 3. */
function threeFrames(active = 'a'): void {
  setLayers([layer('a'), layer('b'), layer('c')], active);
}

beforeEach(() => {
  fakeEngine();
  seedAnimation(undefined);
  threeFrames();
  setAnimationEnabled(true);
});

describe('frame indexing', () => {
  test('frames are top-level layers bottom-first, roles excluded', () => {
    setLayers([layer('bg', { animRole: 'background' }), layer('a'), layer('b')], 'a');
    expect(frames().map((f) => f.id)).toEqual(['a', 'b']);
  });

  test('holds expand a frame into several slots', () => {
    setLayers([layer('a', { holdFrames: 3 }), layer('b')], 'a');
    expect(totalSlots()).toBe(4);
    expect(frames()[1].firstSlot).toBe(3);
  });

  // Round 46 (Sumedh): a hidden frame played as a blank slot. Hiding a frame
  // takes it out of the timeline, as Procreate's Animation Assist does.
  test('a hidden frame is skipped, not played as a blank', () => {
    setLayers([layer('a'), layer('b', { visible: false, holdFrames: 2 }), layer('c')], 'a');
    expect(frames().map((f) => f.id)).toEqual(['a', 'c']);
    expect(totalSlots()).toBe(2);
    expect(previewForColumn(1).soloIds).toEqual(['c']);
  });

  test('a hidden background role stays a role, not a frame', () => {
    setLayers([layer('bg', { animRole: 'background', visible: false }), layer('a')], 'a');
    expect(frames().map((f) => f.id)).toEqual(['a']);
    expect(roleIds()).toEqual(['bg']);
  });

  test('a hidden sheet in tracks mode keeps its columns (a gap, not a skip)', () => {
    setLayers(
      [group('line', [layer('l1'), layer('l2', { visible: false }), layer('l3')], { animTrack: true })],
      'l1',
    );
    expect(totalSlots()).toBe(3);
    expect(previewForColumn(2).sheets).toEqual({ line: 'l3' });
  });
});

describe('stepSlot', () => {
  test('loop wraps to the start of the range', () => {
    expect(stepSlot(2, 0, 2, 'loop', 1)).toEqual({ slot: 0, dir: 1, done: false });
    expect(stepSlot(4, 2, 4, 'loop', 1)).toEqual({ slot: 2, dir: 1, done: false });
  });

  test('ping-pong turns around at both ends of the range', () => {
    expect(stepSlot(2, 0, 2, 'pingpong', 1)).toEqual({ slot: 1, dir: -1, done: false });
    expect(stepSlot(0, 0, 2, 'pingpong', -1)).toEqual({ slot: 1, dir: 1, done: false });
    expect(stepSlot(4, 2, 4, 'pingpong', 1)).toEqual({ slot: 3, dir: -1, done: false });
  });

  test('once stops on the last slot of the range', () => {
    expect(stepSlot(2, 0, 2, 'once', 1)).toEqual({ slot: 2, dir: 1, done: true });
  });

  test('a single-slot range has nowhere to go', () => {
    expect(stepSlot(3, 3, 3, 'loop', 1)).toEqual({ slot: 3, dir: 1, done: false });
  });
});

describe('playhead ⇄ active layer', () => {
  test('scrubbing selects the frame under the playhead', () => {
    setSlot(2);
    expect(documentState.activeLayerId).toBe('c');
  });

  test('playback advances the active layer with the playhead', () => {
    tick();
    expect(animationState.slot).toBe(1);
    expect(documentState.activeLayerId).toBe('b');
  });

  test('a hold keeps the same frame selected across its slots', () => {
    setLayers([layer('a', { holdFrames: 2 }), layer('b')], 'a');
    setSlot(1);
    expect(documentState.activeLayerId).toBe('a');
    setSlot(2);
    expect(documentState.activeLayerId).toBe('b');
  });

  test('a sublayer selection inside a group frame is kept', () => {
    setLayers([group('g1', [layer('ink1'), layer('col1')]), group('g2', [layer('ink2')])], 'col1');
    setSlot(0);
    expect(documentState.activeLayerId).toBe('col1');
  });

  test('moving to another frame leaves the old frame’s sublayer', () => {
    setLayers([group('g1', [layer('ink1')]), group('g2', [layer('ink2')])], 'ink1');
    setSlot(1);
    expect(documentState.activeLayerId).toBe('g2');
  });

  test('painting on a background role layer survives a scrub', () => {
    setLayers([layer('bg', { animRole: 'background' }), layer('a'), layer('b')], 'bg');
    setSlot(1);
    expect(documentState.activeLayerId).toBe('bg');
  });

  test('does nothing while animation mode is off', () => {
    setAnimationEnabled(false);
    threeFrames('a');
    setSlot(2);
    expect(documentState.activeLayerId).toBe('a');
  });

  test('survives an empty document', () => {
    setLayers([], null);
    expect(() => syncActiveToPlayhead()).not.toThrow();
  });
});

describe('transport helpers', () => {
  test('gotoFrame steps and clamps at both ends', () => {
    gotoFrame(1);
    expect(currentFrame()?.id).toBe('b');
    gotoFrame(-5);
    expect(currentFrame()?.id).toBe('a');
    gotoFrame(9);
    expect(currentFrame()?.id).toBe('c');
  });

  test('gotoFrame steps by frame, not by slot, across a hold', () => {
    setLayers([layer('a', { holdFrames: 4 }), layer('b')], 'a');
    setSlot(0);
    gotoFrame(1);
    expect(currentFrame()?.id).toBe('b');
    expect(animationState.slot).toBe(4);
  });

  test('first/last jump to the ends', () => {
    lastFrame();
    expect(currentFrame()?.id).toBe('c');
    firstFrame();
    expect(animationState.slot).toBe(0);
  });

  test('addFrameAfterCurrent inserts after the current frame and moves onto it', () => {
    setSlot(1);
    addFrameAfterCurrent();
    expect(added).toBe(1);
    expect(frames().map((f) => f.id)).toEqual(['a', 'b', 'new1', 'c']);
    expect(currentFrame()?.id).toBe('new1');
    expect(documentState.activeLayerId).toBe('new1');
  });
});

describe('frame selection', () => {
  test('with nothing selected the ops act on the current frame', () => {
    setSlot(1);
    expect(selectedFrameIds()).toEqual(['b']);
  });

  test('toggling adds and removes frames', () => {
    toggleFrameSelected('a');
    toggleFrameSelected('c');
    expect(selectedFrameIds()).toEqual(['a', 'c']);
    toggleFrameSelected('a');
    expect(selectedFrameIds()).toEqual(['c']);
  });

  test('selecting a range covers everything between, in document order', () => {
    setSlot(0);
    selectFrameRange('c');
    expect(selectedFrameIds()).toEqual(['a', 'b', 'c']);
  });

  test('select all / invert / clear', () => {
    selectAllFrames();
    expect(selectedFrameIds()).toEqual(['a', 'b', 'c']);
    toggleFrameSelected('b');
    invertFrameSelection();
    expect(selectedFrameIds()).toEqual(['b']);
    clearFrameSelection();
    setSlot(0);
    expect(selectedFrameIds()).toEqual(['a']);
  });

  test('deleted frames drop out of the selection', () => {
    selectAllFrames();
    deleteFrames();
    expect(frames().length).toBe(1);
    expect(selectedFrameIds().length).toBe(1);
  });

  test('leaving animation mode clears the selection', () => {
    selectAllFrames();
    setAnimationEnabled(false);
    expect(animationState.selected).toEqual([]);
  });
});

describe('timing ops', () => {
  test('set duration applies to every selected frame', () => {
    toggleFrameSelected('a');
    toggleFrameSelected('c');
    setFramesDuration(4);
    expect(frameShape()).toEqual([
      ['a', 4],
      ['b', 1],
      ['c', 4],
    ]);
  });

  test('split cuts a held frame into sheets of the chosen duration', () => {
    setLayers([layer('a', { holdFrames: 8 }), layer('b')], 'a');
    toggleFrameSelected('a');
    expect(splitFrames(2)).toBe(1);
    expect(frames().length).toBe(5); // 4 pieces + b
    expect(frames().slice(0, 4).map((f) => f.hold)).toEqual([2, 2, 2, 2]);
    expect(totalSlots()).toBe(9); // timing preserved: 8 + b's 1
  });

  test('split puts the leftover on the last piece', () => {
    setLayers([layer('a', { holdFrames: 5 })], 'a');
    toggleFrameSelected('a');
    splitFrames(2);
    expect(frames().map((f) => f.hold)).toEqual([2, 2, 1]);
  });

  test('split leaves a frame that is already short enough alone', () => {
    setLayers([layer('a', { holdFrames: 2 })], 'a');
    toggleFrameSelected('a');
    expect(splitFrames(2)).toBe(0);
    expect(frames().length).toBe(1);
  });

  test('split skips group frames the engine cannot duplicate', () => {
    setLayers([group('g', [layer('ink')], { holdFrames: 4 })], 'g');
    toggleFrameSelected('g');
    expect(splitFrames(2)).toBe(0);
    expect(frames().length).toBe(1);
  });

  test('in-betweens insert one empty frame after each selected frame', () => {
    toggleFrameSelected('a');
    toggleFrameSelected('c');
    expect(addInbetweens()).toBe(2);
    expect(frames().map((f) => f.id)).toEqual(['a', 'new1', 'b', 'c', 'new2']);
  });

  test('duplicate copies each selected frame with its content', () => {
    toggleFrameSelected('b');
    expect(duplicateFrames()).toBe(1);
    expect(frames().map((f) => f.id)).toEqual(['a', 'b', 'copy1', 'c']);
  });

  test('delete removes the selection but never the last frame', () => {
    toggleFrameSelected('a');
    toggleFrameSelected('b');
    expect(deleteFrames()).toBe(2);
    expect(frames().map((f) => f.id)).toEqual(['c']);
    toggleFrameSelected('c');
    expect(deleteFrames()).toBe(0);
    expect(frames().length).toBe(1);
  });

  test('the playhead stays on a real slot after frames are removed', () => {
    setSlot(2);
    toggleFrameSelected('b');
    toggleFrameSelected('c');
    deleteFrames();
    expect(animationState.slot).toBeLessThan(totalSlots());
    expect(currentFrame()?.id).toBe('a');
  });
});

describe('markers', () => {
  test('a marker lands on the playhead and reads back sorted', () => {
    setSlot(2);
    addMarkerAtPlayhead();
    setSlot(0);
    addMarkerAtPlayhead();
    expect(animationState.markers.map((m) => m.slot)).toEqual([0, 2]);
  });

  test('a second marker on the same slot is not added twice', () => {
    addMarkerAtPlayhead();
    addMarkerAtPlayhead();
    expect(animationState.markers.length).toBe(1);
  });

  test('rename, recolour and remove', () => {
    addMarkerAtPlayhead();
    renameMarker(0, 'key pose');
    setMarkerColor(0, '#ff0000');
    expect(animationState.markers[0]).toMatchObject({ name: 'key pose', color: '#ff0000' });
    removeMarker(0);
    expect(animationState.markers).toEqual([]);
  });

  test('flipping marker to marker moves the playhead and stops at the ends', () => {
    setLayers([layer('a'), layer('b'), layer('c'), layer('d')], 'a');
    setSlot(0);
    addMarkerAtPlayhead();
    setSlot(2);
    addMarkerAtPlayhead();
    setSlot(1);
    gotoMarker(1);
    expect(animationState.slot).toBe(2);
    gotoMarker(1);
    expect(animationState.slot).toBe(2); // already on the last one
    gotoMarker(-1);
    expect(animationState.slot).toBe(0);
  });

  test('markers survive a save/load round trip', () => {
    addMarkerAtPlayhead();
    renameMarker(0, 'start');
    setMarkIn(0);
    setMarkOut(2);
    const saved = animationMetaForSave();
    seedAnimation(saved);
    expect(animationState.markers).toEqual([{ slot: 0, name: 'start', color: expect.any(String) }]);
    expect(animationState.markIn).toBe(0);
    expect(animationState.markOut).toBe(2);
  });
});

describe('play range (mark in / out)', () => {
  test('with no range set, playback covers the whole timeline', () => {
    expect(playRange()).toEqual({ lo: 0, hi: 2 });
  });

  test('in and out clamp to the timeline and sort themselves', () => {
    setMarkIn(2);
    setMarkOut(1);
    expect(playRange()).toEqual({ lo: 1, hi: 2 });
    setMarkOut(99);
    expect(playRange().hi).toBe(2);
  });

  test('loop playback wraps inside the range', () => {
    setMarkIn(1);
    setMarkOut(2);
    setSlot(2);
    tick();
    expect(animationState.slot).toBe(1);
  });

  test('play from outside the range jumps into it', () => {
    setMarkIn(1);
    setMarkOut(2);
    setSlot(0);
    setPlaying(true);
    expect(animationState.slot).toBe(1);
  });

  test('once stops at the out point, not the end of the timeline', () => {
    setAnimSettings({ loop: 'once' });
    setMarkIn(0);
    setMarkOut(1);
    setSlot(1);
    tick();
    expect(animationState.slot).toBe(1);
    expect(animationState.playing).toBe(false);
  });

  test('clearing the range restores the full timeline', () => {
    setMarkIn(1);
    setMarkOut(1);
    clearMarkRange();
    expect(playRange()).toEqual({ lo: 0, hi: 2 });
  });
});

describe('onion skins', () => {
  beforeEach(() => {
    setLayers([layer('a'), layer('b'), layer('c'), layer('d'), layer('e')], 'a');
    setSlot(2); // frame c, with two neighbours each side
  });

  test('ghosts are the neighbours, nearest first, fading with distance', () => {
    setAnimSettings({ onionBefore: 2, onionAfter: 2, onionOpacity: 0.4 });
    const g = onionGhosts();
    expect(g.map((x) => x.id)).toEqual(['b', 'a', 'd', 'e']);
    expect(g[0].opacity).toBeCloseTo(0.4);
    expect(g[1].opacity).toBeCloseTo(0.2);
  });

  test('a hidden frame is no onion neighbour', () => {
    setLayers([layer('a'), layer('b', { visible: false }), layer('c'), layer('d')], 'a');
    setSlot(1); // frame c
    setAnimSettings({ onionBefore: 1, onionAfter: 1 });
    expect(onionGhosts().map((x) => x.id)).toEqual(['a', 'd']);
  });

  test('previous frames tint one colour, next frames the other', () => {
    setAnimSettings({ onionBefore: 1, onionAfter: 1, onionColorBefore: '#ff0000', onionColorAfter: '#00ff00' });
    const [before, after] = onionGhosts();
    expect(before.tint).toEqual([1, 0, 0]);
    expect(after.tint).toEqual([0, 1, 0]);
  });

  test('tint off shows the drawings in their own colours', () => {
    setAnimSettings({ onionTint: false });
    expect(onionGhosts().every((g) => g.tint === null)).toBe(true);
  });

  test('switching onion off drops every ghost', () => {
    toggleOnion(false);
    expect(onionGhosts()).toEqual([]);
  });

  test('a muted neighbour is skipped, the others keep their distance fade', () => {
    setAnimSettings({ onionBefore: 2, onionAfter: 2, onionOpacity: 0.4 });
    toggleOnionNeighbour(-1);
    const g = onionGhosts();
    expect(g.map((x) => x.id)).toEqual(['a', 'd', 'e']);
    expect(g[0].opacity).toBeCloseTo(0.2); // still the distance-2 fade
    toggleOnionNeighbour(-1);
    expect(onionGhosts().length).toBe(4);
  });

  test('ghosts stop at the ends of the timeline', () => {
    setSlot(0);
    setAnimSettings({ onionBefore: 3, onionAfter: 1 });
    expect(onionGhosts().map((g) => g.id)).toEqual(['b']);
  });

  test('up to eight neighbours each way', () => {
    setAnimSettings({ onionBefore: 8, onionAfter: 8 });
    expect(animationState.settings.onionBefore).toBe(8);
    setAnimSettings({ onionBefore: 99 });
    expect(animationState.settings.onionBefore).toBe(8);
  });

  test('scrubbing hides the ghosts only when that setting is on', () => {
    setScrubbing(true);
    expect(onionGhosts().length).toBeGreaterThan(0);
    setAnimSettings({ onionHideWhileScrubbing: true });
    expect(onionGhosts()).toEqual([]);
    setScrubbing(false);
    expect(onionGhosts().length).toBeGreaterThan(0);
  });

  test('playback hides the ghosts', () => {
    setPlaying(true);
    expect(onionGhosts()).toEqual([]);
  });
});

describe('tracks mode', () => {
  /** Two tracks: colour on 4s under line on 2s, plus a static background. */
  function twoTracks(active = 'l1'): void {
    setLayers(
      [
        layer('bg'),
        group('colour', [layer('c1', { holdFrames: 4 })], { animTrack: true }),
        group('line', [layer('l1', { holdFrames: 2 }), layer('l2', { holdFrames: 2 })], { animTrack: true }),
      ],
      active,
    );
  }

  test('the timeline is as long as the longest track', () => {
    twoTracks();
    expect(inTracksMode()).toBe(true);
    expect(totalSlots()).toBe(4);
  });

  test('a flipbook document stays in flipbook mode', () => {
    threeFrames();
    expect(inTracksMode()).toBe(false);
    expect(totalSlots()).toBe(3);
  });

  test('the preview solos every track and picks each one’s sheet', () => {
    twoTracks();
    setSlot(2);
    const p = previewForColumn();
    expect(p.soloIds.sort()).toEqual(['bg', 'colour', 'line']);
    expect(p.sheets).toEqual({ colour: 'c1', line: 'l2' });
  });

  test('a track with a gap contributes no sheet at that column', () => {
    setLayers(
      [group('line', [layer('l1'), layer('l2', { animStart: 3 })], { animTrack: true })],
      'l1',
    );
    setSlot(1);
    expect(previewForColumn().sheets).toEqual({});
    setSlot(3);
    expect(previewForColumn().sheets).toEqual({ line: 'l2' });
  });

  test('the playhead selects the active track’s sheet, staying on that track', () => {
    twoTracks('l1');
    setSlot(2);
    expect(documentState.activeLayerId).toBe('l2');
    // Working on the colour track: scrubbing keeps you there, it doesn't
    // jump you back to the line track.
    setLayersMeta(current, 'c1');
    setSlot(0);
    expect(documentState.activeLayerId).toBe('c1');
  });

  test('converting a flipbook keeps the timeline identical, one track deep', () => {
    setLayers([layer('a'), layer('b', { holdFrames: 2 }), layer('c')], 'a');
    const before = totalSlots();
    expect(convertToTracks()).toBeNull();
    expect(inTracksMode()).toBe(true);
    expect(totalSlots()).toBe(before);
    expect(frames().map((f) => [f.id, f.hold, f.firstSlot])).toEqual([
      ['a', 1, 0],
      ['b', 2, 1],
      ['c', 1, 3],
    ]);
  });

  test('a background layer stays out of the track and becomes a static one', () => {
    setLayers([layer('bg', { animRole: 'background' }), layer('a'), layer('b')], 'a');
    expect(convertToTracks()).toBeNull();
    expect(documentState.layers.map((n) => n.id)).toEqual(['bg', 'grp1']);
    expect(previewForColumn(0).soloIds).toContain('bg');
  });

  test('converting refuses when there is nothing to convert', () => {
    setLayers([layer('a')], 'a');
    expect(convertToTracks()).toBe('Needs at least two frames');
    twoTracks();
    expect(convertToTracks()).toBe('Already using tracks');
  });

  test('onion ghosts the active track’s neighbouring sheets, not other rows', () => {
    twoTracks('l1');
    setSlot(2); // line is on sheet l2, colour still on c1
    const g = onionGhosts();
    // The pass draws the LINE track showing its other sheet — a ghost keyed by
    // a sheet id would never match a top-level node and would silently vanish.
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ id: 'line', sheet: 'l1' });
  });

  test('adding a track puts an empty row above and moves you onto it', () => {
    twoTracks('l1');
    const before = documentState.layers.length;
    expect(addTrack()).toBeNull();
    expect(documentState.layers.length).toBe(before + 1);
    // You're on the new track, and it holds one blank sheet to draw on.
    const t = activeTrack()!;
    expect(t.kind).toBe('sheets');
    expect(t.sheets).toHaveLength(1);
    expect(['colour', 'line']).not.toContain(t.id);
  });

  // The canvas syncs the selection to the playhead whenever layers change, so
  // by the time addLayer returns the active layer can be the drawing under it.
  test('a selection that jumps back to the playhead never moves that drawing (v0.272.3)', () => {
    setLayers([group('t', [layer('held', { holdFrames: 19 }), layer('b')], { animTrack: true, name: 'Track 1' })], 'held');
    const kids = (id: string) => documentState.layers.find((n) => n.id === id)!.children!.map((c) => c.id);
    fakeSync = 'held';
    expect(addTrack()).toBeNull();
    expect(kids('t')).toEqual(['held', 'b']);
    expect(documentState.layers).toHaveLength(2);
    expect(documentState.layers[1].children).toHaveLength(1);
    setLayers([group('t', [layer('held', { holdFrames: 3 })], { animTrack: true })], 'held');
    expect(addSheetAtColumn(5)).toBeNull();
    expect(tracksOfDoc()[0].sheets.map((s) => [s.id, s.start, s.hold])[0]).toEqual(['held', 0, 3]);
    expect(tracksOfDoc()[0].sheets[1].start).toBe(5);
  });

  test('+ Track from a flipbook makes the frames one track and opens a new one above', () => {
    setLayers([layer('a'), layer('b')], 'a');
    expect(startTracks()).toBeNull();
    expect(inTracksMode()).toBe(true);
    const ts = tracksOf(documentState.layers);
    expect(ts).toHaveLength(2);
    expect(ts[0].sheets.map((x) => x.id)).toEqual(['a', 'b']);
    // You're on the new, empty top track, ready to draw the clean pass.
    expect(activeTrack()!.id).toBe(ts[1].id);
    expect(ts[1].sheets).toHaveLength(1);
  });

  test('tracks are named Track 1, Track 2… not Group N', () => {
    setLayers([layer('a'), layer('b')], 'a');
    expect(startTracks()).toBeNull();
    expect(addTrack()).toBeNull();
    const names = tracksOf(documentState.layers).map((t) => documentState.layers.find((n) => n.id === t.id)!.name);
    expect(names).toEqual(['Track 1', 'Track 2', 'Track 3']);
  });

  test('a new track counts on from the highest number, never reusing one', () => {
    // Track 1 was deleted; the next track is 3, not a second "1" below a 2.
    setLayers([group('t', [layer('a')], { animTrack: true, name: 'Track 2' })], 'a');
    expect(addTrack()).toBeNull();
    expect(documentState.layers[documentState.layers.length - 1].name).toBe('Track 3');
  });

  test('+ Track says why when the flipbook cannot convert', () => {
    setLayers([layer('a')], 'a');
    expect(startTracks()).toBe('Needs at least two frames');
    expect(inTracksMode()).toBe(false);
  });

  test('a sheet can be moved along its row, opening a gap behind it', () => {
    setLayers([group('line', [layer('l1'), layer('l2')], { animTrack: true })], 'l1');
    moveSheet('l2', 4);
    expect(activeTrack()!.sheets).toEqual([
      { id: 'l1', start: 0, hold: 1 },
      { id: 'l2', start: 4, hold: 1 },
    ]);
    expect(totalSlots()).toBe(5);
    setSlot(2);
    expect(previewForColumn().sheets).toEqual({}); // the gap really is empty
  });

  test('moving a sheet cannot make it overlap or cross its neighbours', () => {
    setLayers(
      [group('line', [layer('a', { holdFrames: 2 }), layer('b'), layer('c')], { animTrack: true })],
      'b',
    );
    moveSheet('b', 0); // would land on top of 'a'
    expect(activeTrack()!.sheets[1].start).toBe(2);
    moveSheet('b', 99); // would jump past 'c'
    expect(activeTrack()!.sheets[1].start).toBe(2);
  });

  test('the first sheet can slide right, and back to the start', () => {
    setLayers([group('line', [layer('a'), layer('b', { animStart: 6 })], { animTrack: true })], 'a');
    moveSheet('a', 3);
    expect(activeTrack()!.sheets[0].start).toBe(3);
    moveSheet('a', -5);
    expect(activeTrack()!.sheets[0].start).toBe(0);
  });

  test('moving a sheet in a flipbook does nothing (there are no rows to move within)', () => {
    threeFrames();
    moveSheet('b', 4);
    expect(frames().map((f) => f.firstSlot)).toEqual([0, 1, 2]);
  });

  test('the strip shows the active track’s sheets', () => {
    twoTracks('l1');
    expect(frames().map((f) => f.id)).toEqual(['l1', 'l2']);
    setLayersMeta(current, 'c1');
    expect(frames().map((f) => f.id)).toEqual(['c1']);
  });

  // ── Adding drawings to a row (P3) ────────────────────────────────────────

  test('a drawing can be added into a gap on the active track', () => {
    setLayers([group('line', [layer('l1'), layer('l2', { animStart: 4 })], { animTrack: true })], 'l1');
    expect(addSheetAtColumn(2)).toBeNull();
    expect(activeTrack()!.sheets.map((s) => [s.id, s.start])).toEqual([
      ['l1', 0],
      ['new1', 2],
      ['l2', 4],
    ]);
  });

  test('the new drawing becomes the one you’re on, at that column', () => {
    setLayers([group('line', [layer('l1'), layer('l2', { animStart: 4 })], { animTrack: true })], 'l1');
    addSheetAtColumn(2);
    expect(documentState.activeLayerId).toBe('new1');
    expect(animationState.slot).toBe(2);
  });

  test('a column that already shows a drawing is not a gap', () => {
    setLayers([group('line', [layer('l1', { holdFrames: 3 })], { animTrack: true })], 'l1');
    expect(addSheetAtColumn(1)).toBe('There’s already a drawing here');
    expect(activeTrack()!.sheets).toHaveLength(1);
  });

  test('adding past the end extends the timeline without touching what’s there', () => {
    setLayers([group('line', [layer('l1', { holdFrames: 2 })], { animTrack: true })], 'l1');
    expect(totalSlots()).toBe(2);
    expect(addSheetAtColumn(5)).toBeNull();
    expect(totalSlots()).toBe(6);
    expect(activeTrack()!.sheets[0]).toMatchObject({ id: 'l1', start: 0, hold: 2 });
  });

  test('adding a drawing needs a track, not a static row', () => {
    setLayers([layer('bg'), group('line', [layer('l1')], { animTrack: true })], 'bg');
    expect(addSheetAtColumn(3)).toBe('Pick a track first');
    setLayers([layer('a'), layer('b')], 'a');
    expect(addSheetAtColumn(3)).toBe('Convert to tracks first');
  });

  // ── Deleting and reordering rows (P3) ────────────────────────────────────

  test('deleting a track takes the row and its drawings with it', () => {
    twoTracks('l1');
    expect(deleteTrack('line')).toBeNull();
    expect(tracksOfDoc().map((t) => t.id)).toEqual(['bg', 'colour']);
    // The colour track was on 4s, so the timeline keeps its length.
    expect(totalSlots()).toBe(4);
  });

  test('the last track is kept — an empty exposure sheet is just a flipbook', () => {
    setLayers([layer('bg'), group('line', [layer('l1')], { animTrack: true })], 'l1');
    expect(deleteTrack('line')).toBe('The last track is always kept');
    expect(inTracksMode()).toBe(true);
  });

  test('moving a track changes the row order — which is the compositing order', () => {
    twoTracks('l1');
    expect(tracksOfDoc().map((t) => t.id)).toEqual(['bg', 'colour', 'line']);
    expect(moveTrack('colour', 1)).toBeNull();
    expect(tracksOfDoc().map((t) => t.id)).toEqual(['bg', 'line', 'colour']);
    // Reordering rows is a document-order change, never a timing one.
    expect(totalSlots()).toBe(4);
  });

  test('a track at the end of the stack stays there', () => {
    twoTracks('l1');
    expect(moveTrack('line', 1)).toBe('Already at the end');
    expect(tracksOfDoc().map((t) => t.id)).toEqual(['bg', 'colour', 'line']);
  });

  test('the preview follows the new row order', () => {
    twoTracks('l1');
    moveTrack('colour', 1);
    // soloIds are bottom-first, so 'colour' now draws last = in front.
    expect(previewForColumn(0).soloIds).toEqual(['bg', 'line', 'colour']);
  });

  // ── Selecting cells for the retiming ops (P3) ────────────────────────────

  test('a modifier-tap on a cell selects it instead of navigating', () => {
    twoTracks('l1');
    expect(tapFrame('l2', { ctrlKey: true })).toBe(true);
    expect(animationState.selectMode).toBe(true);
    expect(selectedFrameIds()).toEqual(['l2']);
  });

  test('a plain tap navigates and leaves the batch alone', () => {
    twoTracks('l1');
    expect(tapFrame('l2', {})).toBe(false);
    expect(animationState.selectMode).toBe(false);
  });

  test('once select mode is on, a plain tap keeps selecting', () => {
    twoTracks('l1');
    setSelectMode(true);
    expect(tapFrame('l1', {})).toBe(true);
    expect(tapFrame('l2', {})).toBe(true);
    expect(selectedFrameIds().sort()).toEqual(['l1', 'l2']);
  });

  test('leaving select mode drops the batch', () => {
    twoTracks('l1');
    tapFrame('l1', { ctrlKey: true });
    setSelectMode(false);
    expect(animationState.selected).toEqual([]);
  });

  test('the retiming ops act on the selected cells of the active track', () => {
    twoTracks('l1');
    tapFrame('l1', { ctrlKey: true });
    expect(setFramesDuration(5)).toBe(1);
    expect(activeTrack()!.sheets.map((s) => [s.id, s.hold])).toEqual([
      ['l1', 5],
      ['l2', 2],
    ]);
  });
});

describe('export frame source', () => {
  /** The rendered "frame" is just the preview it was asked for. */
  const soloOf = (cv: HTMLCanvasElement | null): string | undefined =>
    (cv as unknown as { soloIds: string[] } | null)?.soloIds[0];

  beforeEach(() => {
    setLayers([layer('a'), layer('b', { holdFrames: 2 }), layer('c')], 'a');
    registerFrameRenderer((p) => p as unknown as HTMLCanvasElement);
  });

  test('exports every slot, holds included', () => {
    const src = buildFrameSource(100, 50);
    expect(src.totalSlots).toBe(4);
    expect(soloOf(src.frameForSlot(2))).toBe('b');
  });

  test('range-only export starts at the in point and stops at the out point', () => {
    setMarkIn(1);
    setMarkOut(2);
    const src = buildFrameSource(100, 50, true);
    expect(src.totalSlots).toBe(2);
    expect(soloOf(src.frameForSlot(0))).toBe('b');
    expect(soloOf(src.frameForSlot(1))).toBe('b');
  });

  test('a tracks document exports every track at each column', () => {
    setLayers(
      [
        layer('bg'),
        group('colour', [layer('c1', { holdFrames: 4 })], { animTrack: true }),
        group('line', [layer('l1', { holdFrames: 2 }), layer('l2', { holdFrames: 2 })], { animTrack: true }),
      ],
      'l1',
    );
    const src = buildFrameSource(100, 50);
    expect(src.totalSlots).toBe(4);
    const at3 = src.frameForSlot(3) as unknown as { soloIds: string[]; sheets: Record<string, string> };
    expect(at3.soloIds.sort()).toEqual(['bg', 'colour', 'line']);
    expect(at3.sheets).toEqual({ colour: 'c1', line: 'l2' });
  });

  test('a hidden frame is left out of the export', () => {
    setLayers([layer('a'), layer('b', { visible: false, holdFrames: 2 }), layer('c')], 'a');
    const src = buildFrameSource(100, 50);
    expect(src.totalSlots).toBe(2);
    expect(soloOf(src.frameForSlot(1))).toBe('c');
  });

  test('range-only falls back to everything when no range is marked', () => {
    clearMarkRange();
    expect(buildFrameSource(100, 50, true).totalSlots).toBe(4);
  });
});

describe('out of pegs', () => {
  beforeEach(() => {
    setLayers([layer('a'), layer('b'), layer('c')], 'a');
    setSlot(1); // frame b, with a ghost each side
  });

  test('a frame with no peg reports none', () => {
    expect(pegFor('a')).toBeNull();
    expect(hasPegs()).toBe(false);
  });

  test('nudging a ghost accumulates and keeps the other fields', () => {
    setPeg('a', { dx: 10, dy: -4 });
    setPeg('a', { rot: 0.5 });
    expect(pegFor('a')).toEqual({ dx: 10, dy: -4, rot: 0.5, scale: 1 });
    expect(hasPegs()).toBe(true);
  });

  test('scale is clamped to something usable', () => {
    setPeg('a', { scale: 99 });
    expect(pegFor('a')!.scale).toBeLessThanOrEqual(4);
    setPeg('a', { scale: 0 });
    expect(pegFor('a')!.scale).toBeGreaterThan(0);
  });

  test('the ghosts carry their pegs to the compositor', () => {
    setPeg('a', { dx: 12 });
    const g = onionGhosts();
    expect(g.find((x) => x.id === 'a')!.peg).toMatchObject({ dx: 12 });
    expect(g.find((x) => x.id === 'c')!.peg).toBeNull();
  });

  test('reset clears one peg, reset-all clears the lot', () => {
    setPeg('a', { dx: 5 });
    setPeg('c', { dy: 5 });
    resetPeg('a');
    expect(pegFor('a')).toBeNull();
    expect(hasPegs()).toBe(true);
    resetAllPegs();
    expect(hasPegs()).toBe(false);
  });

  test('a peg moves the ghost only — the drawing itself never moves', () => {
    setPeg('a', { dx: 40, dy: 40 });
    // Frames, holds and the layer stack are all untouched: out of pegs is a
    // display offset, exactly like sliding the paper under your hand.
    expect(frames().map((f) => f.id)).toEqual(['a', 'b', 'c']);
    expect(documentState.layers.every((n) => !('dx' in n))).toBe(true);
  });

  test('pegs survive a save/load round trip as plain data', () => {
    setPeg('a', { dx: 7, rot: 0.2 });
    const saved = animationMetaForSave()!;
    expect(unwrap(saved.outOfPegs!)).toBe(saved.outOfPegs);
    expect(() => structuredClone(saved)).not.toThrow();
    seedAnimation(saved);
    expect(pegFor('a')).toMatchObject({ dx: 7, rot: 0.2 });
  });
});

describe('onion settings', () => {
  test('toggleOnion flips enabled without losing the before/after counts', () => {
    setAnimSettings({ onionBefore: 3, onionAfter: 2 });
    toggleOnion();
    expect(animationState.settings.onionEnabled).toBe(false);
    toggleOnion();
    expect(animationState.settings.onionEnabled).toBe(true);
    expect(animationState.settings.onionBefore).toBe(3);
    expect(animationState.settings.onionAfter).toBe(2);
  });

  test('documents saved before onionEnabled existed load with onion on', () => {
    seedAnimation({
      enabled: true,
      fps: 12,
      loop: 'loop',
      onionBefore: 1,
      onionAfter: 1,
      onionOpacity: 0.35,
      onionTint: true,
    });
    expect(animationState.settings.onionEnabled).toBe(true);
  });

  test('the saved meta carries onionEnabled', () => {
    toggleOnion();
    expect(animationMetaForSave()?.onionEnabled).toBe(false);
  });

  /**
   * IndexedDB structured-clones whatever it's handed, and a Solid store proxy
   * is not cloneable — a proxied array in the payload fails every autosave
   * with DataCloneError (same shape as the v0.138.4 brush-curve bug).
   */
  test('the saved meta is plain data, not store proxies', () => {
    toggleOnionNeighbour(-1);
    addMarkerAtPlayhead();
    const saved = animationMetaForSave()!;
    expect(unwrap(saved.onionMuted!)).toBe(saved.onionMuted);
    expect(unwrap(saved.markers!)).toBe(saved.markers);
    expect(() => structuredClone(saved)).not.toThrow();
  });
});
