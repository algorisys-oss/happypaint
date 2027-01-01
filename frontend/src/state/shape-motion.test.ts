import { beforeEach, describe, expect, test } from 'bun:test';
import { affinePathSpec, type Affine, type PathSpec } from '../engine/stroke/bezier-path';
import type { AnimMotion, MotionAt } from '../engine/anim/motion';
import { throughMotion } from '../engine/anim/motion-tree';
import { movedAbout, shapeMotions, withShapeMotion } from '../engine/anim/shape-pose';
import type { VectorNode } from '../engine/vector/vector-tree';
import type { LayerMeta } from '../engine/paint-engine';
import { heldMap } from '../components/canvas/shape-pose-view';
import {
  copySelectedKeys, keyRows, looseShapesSelected, motionLevels, motionTarget, movesOn, pasteKeysAtPlayhead, selectAllKeys, setMotionPart, setValueAtPlayhead, targetIsPart, targetPivot, targetSpace,
} from './animation-motion';
import { previewForColumn, seedAnimation, setAnimationEnabled, setSlot } from './animation-store';
import { type DocumentHandler, documentState, findLayerMeta, registerDocumentHandler, setLayersMeta } from './document-store';
import { motionNode, pickShapeNode } from './shape-motion';
import { clearVectorSelection, setVectorSelection, vectorSelection } from './vector-selection-store';

/** Motion on shapes of a vector layer (A1 slice 7), on a faked engine. */

const rect = (id: string, x: number, y: number, extra: Partial<PathSpec> = {}): PathSpec => ({
  id,
  subpaths: [{ closed: true, anchors: [[x, y], [x + 20, y], [x + 20, y + 10], [x, y + 10]].map(([ax, ay]) => ({ x: ax, y: ay, kind: 'corner' as const })) }],
  fill: { color: [0, 0, 0], opacity: 1 },
  ...extra,
});
const sh = (id: string): VectorNode => ({ kind: 'shape', id });

let current: LayerMeta[] = [];
const show = (layers: LayerMeta[], active: string) => {
  current = layers;
  setLayersMeta(structuredClone(layers), active);
};
const put = (id: string, motion: AnimMotion | null | undefined) => {
  const next = structuredClone(current);
  const [layerId, sid] = id.split('/');
  const l = findLayerMeta(layerId, next)!;
  const m = motion ? (JSON.parse(JSON.stringify(motion)) as AnimMotion) : undefined;
  if (sid) {
    const r = withShapeMotion({ paths: l.paths!, tree: l.vectorTree }, sid, m);
    Object.assign(l, { paths: r.paths, vectorTree: r.tree, shapeMotion: shapeMotions(r.paths, r.tree) });
  } else l.animMotion = m;
  show(next, documentState.activeLayerId!);
};
const layer = (id: string, extra: Partial<LayerMeta> = {}) => ({ id, kind: 'layer', name: id, visible: true, ...extra }) as unknown as LayerMeta;

/** A track of one vector layer, a car: a body, and a group of two wheels. */
const scene = () => [
  layer('drive', {
    kind: 'group',
    animTrack: true,
    children: [layer('car', {
      holdFrames: 10,
      paths: [rect('body', 0, 0), rect('w1', 100, 100), rect('w2', 200, 100)],
      vectorTree: [sh('body'), { kind: 'group', group: { id: 'wheels', name: 'Wheels' }, children: [sh('w1'), sh('w2')] }],
    })],
  } as Partial<LayerMeta>),
];

beforeEach(() => {
  registerDocumentHandler({
    commitMotionEdit: (edits) => edits.forEach((e) => put(e.id, e.after)),
    commitNodeMotion: (id, _before, after) => put(id, after),
    setNodeMotion: (id, m) => put(id, m),
    setActiveLayer: (id: string) => show(current, id),
    layerContentBounds: () => [],
  } as Partial<DocumentHandler> as DocumentHandler);
  seedAnimation(undefined);
  setMotionPart('whole');
  clearVectorSelection();
  show(scene(), 'car');
  setAnimationEnabled(true);
  setSlot(0);
});

describe('a shape as what moves', () => {
  test('the way down goes on to the selected shape', () => {
    expect(motionLevels().map((n) => n.id)).toEqual(['drive', 'car']);
    setVectorSelection('car', [1]);
    expect(motionLevels().map((n) => [n.id, n.name])).toEqual([['drive', 'drive'], ['car', 'car'], ['car/wheels', 'Wheels'], ['car/w1', 'Path 2']]);
    setVectorSelection('car', [1, 2]);
    expect(motionLevels().at(-1)!.id).toBe('car/wheels');
    expect(looseShapesSelected()).toBe(false);
    setVectorSelection('car', [0, 1]);
    expect(motionLevels().at(-1)!.id).toBe('car');
    expect(looseShapesSelected()).toBe(true);
  });

  test('keys go on the shape, with the pivot at its middle', () => {
    setVectorSelection('car', [1]);
    setMotionPart('car/w1');
    setSlot(4);
    setValueAtPlayhead('rot', 90);
    expect(findLayerMeta('car')!.paths![1].motion!.rot!.map((k) => [k.t, k.v])).toEqual([[4, 90]]);
    expect([targetPivot(), targetIsPart(), motionTarget()!.name]).toEqual([[110, 105], true, 'Path 2']);
    expect(Object.keys(previewForColumn(4).shapes)).toEqual(['car/w1']);
    setValueAtPlayhead('rot', 0);
    // At rest it costs nothing: the layer draws as it is.
    expect(previewForColumn(4).shapes).toEqual({});
  });

  test('each has a timeline row, and picking the row selects it', () => {
    setVectorSelection('car', [1, 2]);
    setMotionPart('car/wheels');
    setValueAtPlayhead('x', 30);
    setVectorSelection('car', [0]);
    setMotionPart('car/body');
    expect(keyRows().map((r) => r.node.id)).toEqual(['drive', 'car/wheels', 'car/body']);
    pickShapeNode(motionNode('car/wheels')!);
    expect(vectorSelection()!.indices).toEqual([1, 2]);
  });

  test('copied keys paste onto another shape', () => {
    setVectorSelection('car', [1]);
    setMotionPart('car/w1');
    setValueAtPlayhead('rot', 45);
    selectAllKeys();
    expect(copySelectedKeys()).toBe(1);
    setVectorSelection('car', [0]);
    expect(motionTarget()!.id).toBe('car/body');
    setSlot(2);
    expect(pasteKeysAtPlayhead().pasted).toBe(1);
    expect(motionNode('car/body')!.animMotion!.rot![0]).toMatchObject({ t: 2, v: 45 });
  });

  test('the track, the group and the shape all carry a point on it', () => {
    put('drive', { x: [{ t: 0, v: 1000 }] });
    put('car/wheels', { y: [{ t: 0, v: 50 }] });
    setVectorSelection('car', [1]);
    setMotionPart('car/w1');
    setValueAtPlayhead('x', 7);
    expect(movesOn(motionTarget()!).map((m) => [m.dx, m.dy])).toEqual([[1000, 0], [0, 50], [7, 0]]);
    // Its X and Y are measured inside the group that carries it.
    expect(targetSpace().to({ x: 1110, y: 155 })).toEqual({ x: 110, y: 105 });
  });
});

describe('an edit of a shape that shows turned', () => {
  test('the picture follows the pen although the pivot goes along', () => {
    const motion: AnimMotion = { rot: [{ t: 0, v: 50 }], pivot: [110, 105] };
    const m: MotionAt = { dx: 20, dy: 5, rot: 0.9, scale: 1.5, opacity: 1, px: 110, py: 105 };
    const spec = rect('w1', 100, 100, { motion });
    for (const map of [
      { a: 1, b: 0, c: 0, d: 1, e: 12, f: -4 },
      { a: 2, b: 0, c: 0, d: 0.5, e: -100, f: 50 },
      { a: 0, b: 1, c: -1, d: 0, e: 200, f: -10 },
    ] as Affine[]) {
      const done = affinePathSpec(spec, heldMap(map, m));
      const now = movedAbout(m, done.motion)!;
      const plain = affinePathSpec(spec, map);
      done.subpaths[0].anchors.forEach((a, i) => {
        const shown = throughMotion([now], a);
        const want = throughMotion([m], plain.subpaths[0].anchors[i]);
        expect(shown.x).toBeCloseTo(want.x, 6);
        expect(shown.y).toBeCloseTo(want.y, 6);
      });
    }
  });
});
