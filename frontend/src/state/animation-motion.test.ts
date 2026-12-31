import { beforeEach, describe, expect, test } from 'bun:test';
import { MAX_HOLD } from '../engine/animation-meta';
import { keyTimes, withKey, type AnimMotion } from '../engine/anim/motion';
import type { LayerMeta } from '../engine/paint-engine';
import {
  clearKeySelection,
  copiedKeyCount,
  copySelectedKeys,
  deleteSelectedKeys,
  pasteKeysAtPlayhead,
  selectAllKeys,
  selectedFrames,
  selectedKeyCount,
  selectedKeyTimes,
  selectKeysBetween,
  shiftSelectedKeys,
  stretchSelectedKeys,
  toggleKeySelected,
} from './animation-motion';
import { holdsToReach, seedAnimation, setAnimationEnabled, setSlot, totalSlots } from './animation-store';
import { type DocumentHandler, documentState, registerDocumentHandler, setLayersMeta } from './document-store';

/**
 * Selecting motion keys over several tracks (v0.272.3): one selection, one
 * undo step, and a paste that makes room for itself. The engine is faked down
 * to the one call these make; its undo is checked in the browser suite.
 */

const keyed = (...times: number[]): AnimMotion | undefined =>
  times.reduce<AnimMotion | undefined>((m, t) => withKey(m, 'x', t, t * 10), undefined);

const track = (id: string, hold: number, motion?: AnimMotion, start = 0): LayerMeta =>
  ({
    id, kind: 'group', name: id, visible: true, animTrack: true, animMotion: motion,
    children: [{ id: `${id}1`, kind: 'layer', name: `${id}1`, visible: true, animStart: start, holdFrames: hold }],
  }) as unknown as LayerMeta;

let steps: string[] = [];
let current: LayerMeta[] = [];

function show(layers: LayerMeta[], active: string): void {
  current = layers;
  setLayersMeta(structuredClone(layers), active);
}

beforeEach(() => {
  steps = [];
  registerDocumentHandler({
    setActiveLayer: (id: string) => show(current, id),
    commitMotionEdit: (edits, label, holds = []) => {
      steps.push(label);
      const next = structuredClone(current);
      for (const e of edits) next.find((n) => n.id === e.id)!.animMotion = JSON.parse(JSON.stringify(e.after ?? null)) ?? undefined;
      for (const h of holds) for (const n of next) for (const c of n.children ?? []) if (c.id === h.id) c.holdFrames = h.hold;
      show(next, documentState.activeLayerId!);
    },
  } as Partial<DocumentHandler> as DocumentHandler);
  seedAnimation(undefined);
  show([track('low', 20, keyed(2, 6)), track('mid', 20, keyed(4, 8)), track('top', 10)], 'mid1');
  setAnimationEnabled(true);
  clearKeySelection();
  setSlot(0);
});

const times = (id: string) => keyTimes(documentState.layers.find((n) => n.id === id)!.animMotion);

describe('selecting keys on several tracks', () => {
  test('a box over two rows, then a toggle on one, is one selection', () => {
    selectKeysBetween(['mid', 'low'], 3, 7);
    expect([selectedKeyTimes('low'), selectedKeyTimes('mid')]).toEqual([[6], [4]]);
    toggleKeySelected('low', 2);
    expect(selectedKeyCount()).toBe(3);
    expect(selectedFrames()).toEqual([2, 4, 6]);
    selectKeysBetween(['mid'], 8, 8); // no Shift: replaces it all
    expect(selectedKeyCount()).toBe(1);
  });

  test('moving takes every track together, in one step, held by the outermost key', () => {
    selectAllKeys(true);
    expect(shiftSelectedKeys(-9)).toBe(true);
    expect([times('low'), times('mid')]).toEqual([[0, 4], [2, 6]]);
    expect(steps).toEqual(['Move keyframes']);
    expect(selectedFrames()).toEqual([0, 2, 4, 6]);
  });

  test('a key that is not selected stays, even on a frame selected on another track', () => {
    show([track('low', 20, keyed(4, 6)), track('mid', 20, keyed(4))], 'mid1');
    selectKeysBetween(['mid'], 4, 4);
    toggleKeySelected('low', 6);
    shiftSelectedKeys(3);
    expect([times('low'), times('mid')]).toEqual([[4, 9], [7]]);
  });

  test('stretching keeps the tracks in step', () => {
    selectAllKeys(true); // 2 4 6 8
    stretchSelectedKeys(12);
    expect([times('low'), times('mid')]).toEqual([[2, 10], [6, 14]]);
  });

  test('delete reaches every track', () => {
    selectAllKeys(true);
    expect(deleteSelectedKeys()).toBe(4);
    expect([times('low'), times('mid')]).toEqual([[], []]);
    expect(steps).toEqual(['Delete keyframes']);
  });
});

describe('pasting', () => {
  test('several tracks go back on their own, with their timing to each other', () => {
    selectAllKeys(true);
    expect(copySelectedKeys()).toBe(4);
    setSlot(12);
    expect(pasteKeysAtPlayhead()).toMatchObject({ pasted: 4, tracks: 2, tracksLeft: 0, keysLeft: 0, grewTo: null });
    expect([times('low'), times('mid')]).toEqual([[2, 6, 12, 16], [4, 8, 14, 18]]);
    expect(selectedKeyTimes('mid')).toEqual([14, 18]);
  });

  test('from another track they fill the rows from there down', () => {
    selectAllKeys(true);
    copySelectedKeys();
    show(current, 'top1');
    setSlot(0);
    pasteKeysAtPlayhead();
    // Copied top-first: mid, low. Rows from "top" down: top, mid.
    expect([times('top'), times('mid'), times('low')]).toEqual([[2, 6], [0, 4, 8], [2, 6]]);
  });

  test('a copied track with no row left to land on is counted', () => {
    show([track('a', 20, keyed(1)), track('b', 20, keyed(2)), track('c', 20)], 'b1');
    selectAllKeys(true);
    copySelectedKeys();
    show([track('z', 20)], 'z1');
    expect(pasteKeysAtPlayhead()).toMatchObject({ pasted: 1, tracks: 1, tracksLeft: 1 });
  });

  test('keys past the last frame lengthen what shows there, in the same step', () => {
    selectAllKeys(); // mid: 4, 8
    copySelectedKeys();
    setSlot(18);
    expect(totalSlots()).toBe(20);
    expect(pasteKeysAtPlayhead()).toMatchObject({ pasted: 2, keysLeft: 0, grewTo: 23 });
    expect(times('mid')).toEqual([4, 8, 18, 22]);
    expect(totalSlots()).toBe(23);
    // "top" ended at frame 10, so its drawing does not come back.
    expect(documentState.layers.map((n) => n.children![0].holdFrames)).toEqual([23, 23, 10]);
    expect(steps).toEqual(['Paste keyframes']);
  });

  test('what the longest hold cannot reach is left out and counted', () => {
    show([track('a', MAX_HOLD, keyed(0, 5))], 'a1');
    selectAllKeys();
    copySelectedKeys();
    setSlot(MAX_HOLD - 2);
    expect(pasteKeysAtPlayhead()).toMatchObject({ pasted: 1, keysLeft: 1, grewTo: null });
  });

  test('an empty selection keeps the last copy', () => {
    selectAllKeys();
    copySelectedKeys();
    clearKeySelection();
    expect(copySelectedKeys()).toBe(0);
    expect(copiedKeyCount()).toBe(2);
  });
});

test('holdsToReach: nothing to do inside the timeline', () => {
  expect(holdsToReach(20)).toEqual({ holds: [], slots: 20 });
});

test('a flipbook keeps the selection on the frame you are on', () => {
  const frame = (id: string, m?: AnimMotion) => ({ id, kind: 'layer', name: id, visible: true, holdFrames: 5, animMotion: m }) as unknown as LayerMeta;
  show([frame('a', keyed(1)), frame('b', keyed(6))], 'a');
  toggleKeySelected('a', 1);
  toggleKeySelected('b', 6);
  expect(selectedKeyTimes('a')).toEqual([]);
  show(current, 'b');
  expect(selectedFrames()).toEqual([6]);
});
