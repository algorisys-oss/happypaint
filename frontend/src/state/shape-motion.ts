/**
 * shape-motion — the shapes and groups of shapes of a vector layer as things
 * the Motion panel can move (animation A1, slice 7). Each is a node below its
 * layer, with an id of its own (`shapeMotionId`), so everything that reads or
 * edits a node's motion works on it unchanged.
 */

import { unwrap } from 'solid-js/store';
import { isRest, motionAt, type AnimMotion, type MotionAt } from '../engine/anim/motion';
import { isMadeShape, shapeMotionId, splitShapeId } from '../engine/anim/shape-pose';
import { geometryBox } from '../engine/vector/selection-transform';
import { shapeLabel } from '../engine/vector/shape-label';
import { flattenIds, treeOf, type VectorNode } from '../engine/vector/vector-tree';
import { documentState, findLayerMeta, setActiveLayer, type LayerMeta } from './document-store';
import { liveVectorSelection, setVectorSelection } from './vector-selection-store';

/** Something that can move: a layer or group of the drawing (every LayerMeta
 *  is one), or a shape or group of shapes in a vector layer. */
export interface MotionNode {
  id: string;
  name: string;
  animMotion?: AnimMotion;
  children?: MotionNode[];
  clipped?: boolean;
  kind?: string;
  adjustmentKind?: unknown;
  /** Set on shapes: their layer, and the ids of the shapes this stands for. */
  shape?: { layerId: string; ids: string[] };
}

/** The shapes and groups of a vector layer as nodes, bottom first. Shapes
 *  made by a blend, repeat, Live Paint group or solid have no motion. */
export function shapeNodes(layer: LayerMeta): MotionNode[] {
  const paths = layer.paths;
  if (!paths?.length) return [];
  const place = new Map(paths.map((p, i) => [p.id ?? '', i]));
  const node = (n: VectorNode): MotionNode[] => {
    if (n.kind === 'group') {
      return [{
        id: shapeMotionId(layer.id, n.group.id),
        name: n.group.name,
        animMotion: layer.shapeMotion?.[n.group.id],
        children: n.children.flatMap(node),
        shape: { layerId: layer.id, ids: flattenIds(n.children) },
      }];
    }
    const i = place.get(n.id);
    if (i === undefined || isMadeShape(paths[i])) return [];
    return [{
      id: shapeMotionId(layer.id, n.id),
      name: `${shapeLabel(paths[i])} ${i + 1}`,
      animMotion: layer.shapeMotion?.[n.id],
      shape: { layerId: layer.id, ids: [n.id] },
    }];
  };
  return treeOf(layer.vectorTree, paths).flatMap(node);
}

/** What is below a node: layers of a group, or shapes of a vector layer. */
export function nodesBelow(n: MotionNode): MotionNode[] {
  if (n.children) return n.children;
  return n.shape || n.kind !== 'layer' ? [] : shapeNodes(n as LayerMeta);
}

const find = (ns: readonly MotionNode[], id: string): MotionNode | undefined => {
  for (const n of ns) {
    const hit = n.id === id ? n : n.children && find(n.children, id);
    if (hit) return hit;
  }
  return undefined;
};

/** The node with this id: a layer, a group, a shape or a group of shapes. */
export function motionNode(id: string): MotionNode | undefined {
  const at = splitShapeId(id);
  if (!at) return findLayerMeta(id) ?? undefined;
  const layer = findLayerMeta(at.layerId);
  return layer ? find(shapeNodes(layer), id) : undefined;
}

/** How many shapes of `layer` are selected on the canvas. */
export const selectedShapeCount = (layer: LayerMeta): number => liveVectorSelection(layer.id, layer.paths?.length ?? 0).length;

/** The way down to the shapes selected on `layer`: every group that holds them
 *  all, then the shape when it is one. Empty when no one thing holds them. */
export function selectedShapeLevels(layer: LayerMeta): MotionNode[] {
  return shapeLevels(layer, liveVectorSelection(layer.id, layer.paths?.length ?? 0));
}

/** The same for any shapes of the layer, by index. */
export function shapeLevels(layer: LayerMeta, indices: readonly number[]): MotionNode[] {
  const ids = indices.map((i) => layer.paths?.[i]?.id ?? '');
  if (!ids.length) return [];
  const out: MotionNode[] = [];
  let level = shapeNodes(layer);
  for (;;) {
    const next = level.find((n) => ids.every((id) => n.shape!.ids.includes(id)));
    if (!next) return out;
    out.push(next);
    level = next.children ?? [];
  }
}

/** Select what a shape node stands for, on its layer. */
export function pickShapeNode(node: MotionNode): void {
  if (!node.shape) return;
  const { layerId, ids } = node.shape;
  if (documentState.activeLayerId !== layerId) setActiveLayer(layerId);
  const paths = findLayerMeta(layerId)?.paths ?? [];
  setVectorSelection(layerId, paths.flatMap((p, i) => (ids.includes(p.id ?? '') ? [i] : [])));
}

/** The centre of a shape node's outlines where they were drawn, or null. */
export function shapeCentre(node: MotionNode): [number, number] | null {
  const paths = node.shape && findLayerMeta(node.shape.layerId)?.paths;
  const box = paths ? geometryBox(unwrap(paths).filter((p) => node.shape!.ids.includes(p.id ?? ''))) : null;
  return box && [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
}

/** The move of each shape and group of shapes in these nodes at a column.
 *  Those at rest are left out, so their layer draws as it always did. */
export function shapeMovesIn(nodes: readonly LayerMeta[], column: number, doc: { width: number; height: number }, out: Record<string, MotionAt> = {}): Record<string, MotionAt> {
  for (const n of nodes) {
    for (const [id, m] of Object.entries(n.shapeMotion ?? {})) {
      const at = motionAt(m, column, doc);
      if (at && !isRest(at)) out[shapeMotionId(n.id, id)] = at;
    }
    if (n.children) shapeMovesIn(n.children, column, doc, out);
  }
  return out;
}
