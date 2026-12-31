import { beforeEach, describe, expect, test } from 'bun:test';
import type { AnimMotion } from '../engine/anim/motion';
import type { LayerMeta } from '../engine/paint-engine';
import { drawRoute } from './animation-route';
import {
  copySelectedKeys, keyRows, motionLevels, motionTarget, pasteKeysAtPlayhead, selectAllKeys, selectedKeyCount, setMotionPart, setValueAtPlayhead, targetIsPart,
} from './animation-motion';
import { activeTrack, motionForColumn, seedAnimation, setAnimationEnabled, setSlot, syncActiveToPlayhead } from './animation-store';
import { type DocumentHandler, documentState, findLayerMeta, registerDocumentHandler, setLayersMeta } from './document-store';

/** Motion on a part of a track (A1 slice 6), on a faked engine. */

let current: LayerMeta[] = [];
const show = (layers: LayerMeta[], active: string) => {
  current = layers;
  setLayersMeta(structuredClone(layers), active);
};
const put = (id: string, motion: AnimMotion | null | undefined) => {
  const next = structuredClone(current);
  findLayerMeta(id, next)!.animMotion = motion ? JSON.parse(JSON.stringify(motion)) : undefined;
  show(next, documentState.activeLayerId!);
};
const layer = (id: string, extra: Partial<LayerMeta> = {}) => ({ id, kind: 'layer', name: id, visible: true, ...extra }) as unknown as LayerMeta;
const group = (id: string, children: LayerMeta[], extra: Partial<LayerMeta> = {}) => layer(id, { kind: 'group', children, ...extra } as Partial<LayerMeta>);
const motionOf = (id: string): AnimMotion | undefined => { const m = findLayerMeta(id)?.animMotion; return m && JSON.parse(JSON.stringify(m)); };
const K = (t: number, v: number) => ({ t, v });

/** Two tracks: a figure (torso, arm of two layers) drawn twice, and a cloud. */
const scene = () => [
  group('cloud', [layer('puff', { holdFrames: 12 })], { animTrack: true }),
  group('walk', [
    group('figure', [layer('torso'), group('arm', [layer('bar'), layer('tint', { adjustmentKind: 'invert' } as Partial<LayerMeta>)])], { holdFrames: 8 }),
    layer('other', { holdFrames: 4 }),
  ], { animTrack: true }),
];

beforeEach(() => {
  registerDocumentHandler({
    commitMotionEdit: (edits) => edits.forEach((e) => put(e.id, e.after)),
    commitNodeMotion: (id, _before, after) => put(id, after),
    setNodeMotion: (id, m) => put(id, m),
    setActiveLayer: (id: string) => show(current, id),
    layerContentBounds: () => [{ id: 'bar', bounds: { x: 100, y: 200, width: 40, height: 20 } }],
  } as Partial<DocumentHandler> as DocumentHandler);
  seedAnimation(undefined);
  setMotionPart('whole');
  show(scene(), 'bar');
  setAnimationEnabled(true);
  setSlot(0);
});

describe('what moves', () => {
  test('the track, then every group down to the active layer', () => {
    expect(motionLevels().map((n) => n.id)).toEqual(['walk', 'figure', 'arm', 'bar']);
    expect([motionTarget()!.id, targetIsPart()]).toEqual(['walk', false]);
    setMotionPart('arm');
    expect([motionTarget()!.id, targetIsPart()]).toEqual(['arm', true]);
  });

  test('a layer deep in a drawing is on its track', () => {
    expect(activeTrack()!.id).toBe('walk');
  });

  test('an adjustment layer cannot move', () => {
    show(scene(), 'tint');
    expect(motionLevels().map((n) => n.id)).toEqual(['walk', 'figure', 'arm']);
    show([layer('fx', { adjustmentKind: 'invert', animMotion: { x: [K(0, 9)] } } as Partial<LayerMeta>)], 'fx');
    expect(motionForColumn(0)).toEqual({});
  });

  test('scrubbing keeps a layer inside the drawing, and leaves with it', () => {
    setSlot(5); syncActiveToPlayhead();
    expect(documentState.activeLayerId).toBe('bar');
    setSlot(9); syncActiveToPlayhead();
    expect(documentState.activeLayerId).toBe('other');
  });
});

describe('keys on a part', () => {
  test('go on the part, which turns about its own middle', () => {
    setMotionPart('arm');
    setValueAtPlayhead('rot', 30);
    expect(motionOf('arm')).toEqual({ rot: [{ ...K(0, 30), ease: 'linear' }], pivot: [120, 210] });
    expect(motionOf('walk')).toBeUndefined();
    expect(Object.keys(motionForColumn(0))).toEqual(['arm']);
  });

  test('a whole track keeps the canvas centre', () => {
    setValueAtPlayhead('rot', 30);
    expect(motionOf('walk')).toEqual({ rot: [{ ...K(0, 30), ease: 'linear' }] });
  });

  test('a route is timed over the drawing it is on', () => {
    setMotionPart('arm');
    drawRoute(Array.from({ length: 30 }, (_, i) => ({ x: i * 10, y: 40 })), 2, 10);
    expect(motionOf('arm')!.along!.map((k) => [k.t, k.v])).toEqual([[0, 0], [7, 100]]);
  });
});

describe('rows', () => {
  test('a part has one when it has keys or is the target, under its track', () => {
    expect(keyRows().map((r) => r.node.id)).toEqual(['walk', 'cloud']);
    put('torso', { x: [K(1, 5)] });
    setMotionPart('arm');
    expect(keyRows().map((r) => [r.node.id, r.part])).toEqual([['walk', false], ['arm', true], ['torso', true], ['cloud', false]]);
  });

  test('two tracks paste onto tracks, never onto a part between them', () => {
    put('walk', { x: [K(0, 1)] }); put('cloud', { x: [K(0, 2)] }); put('arm', { rot: [K(0, 3)] });
    selectAllKeys(true);
    expect(selectedKeyCount()).toBe(3);
    // Copy the two tracks alone.
    put('arm', undefined);
    selectAllKeys(true);
    copySelectedKeys();
    put('arm', { rot: [K(0, 3)] });
    setSlot(3);
    expect(pasteKeysAtPlayhead()).toMatchObject({ pasted: 2, tracks: 2, tracksLeft: 0 });
    expect(motionOf('arm')).toEqual({ rot: [K(0, 3)] });
    expect([motionOf('walk')!.x!.length, motionOf('cloud')!.x!.length]).toEqual([2, 2]);
  });
});
