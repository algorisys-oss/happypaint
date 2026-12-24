/**
 * merge-vectors — Merge Down of one vector layer onto another, keeping the
 * shapes (user request 2026-12-24; Illustrator merges layers the same way).
 *
 * Before this, Merge Down always rasterized: the layer below became pixels and
 * every shape on both layers stopped being editable. When both layers draw
 * plainly (see `canMergeAsVectors`), the merged layer is the lower layer's
 * shapes with the upper layer's on top of them, in their own order, groups
 * and clipping masks included — so it looks exactly as the two layers did.
 *
 * Ids: a shape or group id must be unique on its layer (connectors, labels and
 * type on a path find shapes by id). A layer duplicated and then merged back
 * into its original carries the same ids twice, so the upper layer's
 * colliding ids get fresh ones, and every reference inside the upper layer
 * (connector ends, label owners) follows the new id. `idMap` lets the caller
 * re-point type-on-path text on other layers too.
 *
 * Pure: no GL, no DOM. The engine does the layer surgery and the undo entry.
 */
import type { PathSpec } from '../stroke/bezier-path';
import { ensureShapeIds, newVectorId, treeOf, type VectorNode } from './vector-tree';

/** The layer fields that decide whether the merge can keep the shapes. */
export interface MergeLook {
  kind: string;
  visible: boolean;
  opacity: number;
  blendMode: string;
  clipped: boolean;
  paths?: readonly PathSpec[];
  texts?: readonly unknown[];
  adjustmentKind?: unknown;
  blendIf?: unknown;
  vectorMask?: unknown;
  knockout?: unknown;
  metallic?: number;
  inheritAlpha?: boolean;
  overflow?: unknown;
  filters?: readonly unknown[];
  styles?: unknown;
  maskTexture?: unknown;
}

/**
 * True when the merge can keep both layers as shapes and still look exactly
 * as they did: both are vector layers, and each draws plainly — visible, full
 * opacity, Normal, not clipped, no mask, Blend If, knockout, metallic, inherit
 * alpha, off-canvas pixels, smart filters or styles. Anything else changes how
 * the upper layer's shapes would look once they sit on the lower layer, so the
 * merge stays a raster one (and says so).
 */
export function canMergeAsVectors(upper: MergeLook, lower: MergeLook): boolean {
  const plain = (l: MergeLook) =>
    l.kind === 'layer'
    && Array.isArray(l.paths)
    && !l.texts?.length
    && !l.adjustmentKind
    && l.visible
    && l.opacity >= 1
    && l.blendMode === 'normal'
    && !l.clipped
    && !l.maskTexture
    && !l.blendIf
    && !l.vectorMask
    && !l.knockout
    && !l.metallic
    && !l.inheritAlpha
    && !l.overflow
    && !l.filters?.length
    && !l.styles;
  return plain(upper) && plain(lower);
}

export interface MergedVectors {
  paths: PathSpec[];
  tree: VectorNode[];
  /** Upper-layer shape ids that were renamed (old → new). */
  idMap: Map<string, string>;
}

/** The lower layer's shapes, then the upper layer's on top of them. */
export function mergeVectorSpecs(
  lower: { paths?: readonly PathSpec[]; vectorTree?: readonly VectorNode[] },
  upper: { paths?: readonly PathSpec[]; vectorTree?: readonly VectorNode[] },
  fresh: () => string = newVectorId,
): MergedVectors {
  const lowerPaths = ensureShapeIds(structuredClone([...(lower.paths ?? [])]), fresh);
  const upperPaths = ensureShapeIds(structuredClone([...(upper.paths ?? [])]), fresh);
  const lowerTree = structuredClone(treeOf(lower.vectorTree as VectorNode[] | undefined, lowerPaths));
  const upperTree = structuredClone(treeOf(upper.vectorTree as VectorNode[] | undefined, upperPaths));

  const taken = new Set<string>();
  const collect = (nodes: readonly VectorNode[]) => {
    for (const n of nodes) {
      if (n.kind === 'shape') taken.add(n.id);
      else {
        taken.add(n.group.id);
        collect(n.children);
      }
    }
  };
  collect(lowerTree);
  for (const p of lowerPaths) if (p.id) taken.add(p.id);

  const unique = () => {
    let id = fresh();
    while (taken.has(id)) id = fresh();
    taken.add(id);
    return id;
  };
  const idMap = new Map<string, string>();
  for (const p of upperPaths) if (p.id && taken.has(p.id)) idMap.set(p.id, unique());
  for (const p of upperPaths) if (p.id && !idMap.has(p.id)) taken.add(p.id);
  const groupMap = new Map<string, string>();
  const remapTree = (nodes: VectorNode[]): VectorNode[] =>
    nodes.map((n) => {
      if (n.kind === 'shape') return { kind: 'shape', id: idMap.get(n.id) ?? n.id };
      const gid = taken.has(n.group.id) ? (groupMap.get(n.group.id) ?? unique()) : n.group.id;
      if (gid !== n.group.id) groupMap.set(n.group.id, gid);
      else taken.add(gid);
      return { kind: 'group', group: { ...n.group, id: gid }, children: remapTree(n.children) };
    });
  const mappedTree = remapTree(upperTree);

  const re = (id: string) => idMap.get(id) ?? id;
  const mappedPaths = upperPaths.map((p) => {
    const out: PathSpec = { ...p };
    if (p.id) out.id = re(p.id);
    if (p.labelFor) out.labelFor = re(p.labelFor);
    if (p.connector) {
      out.connector = { ...p.connector };
      if (p.connector.from) out.connector.from = { ...p.connector.from, id: re(p.connector.from.id) };
      if (p.connector.to) out.connector.to = { ...p.connector.to, id: re(p.connector.to.id) };
    }
    return out;
  });

  return { paths: [...lowerPaths, ...mappedPaths], tree: [...lowerTree, ...mappedTree], idMap };
}

/** What a Merge Down will do, for the notice (`mergeNotice`). */
export interface MergePlan {
  /** Both layers' shapes are kept (`canMergeAsVectors`). */
  vectors: boolean;
  /** The object layers that become pixels, upper first. */
  rasterizes: ('text' | 'vector')[];
  /** The upper layer is an adjustment, baked into the layer below. */
  bakes: boolean;
}

/** The notice after a Merge Down, or null when there is nothing to say. */
export function mergeNotice(plan: MergePlan): string | null {
  if (plan.vectors) return 'Merged: the shapes stay editable';
  if (plan.bakes) return 'Adjustment baked into the layer below';
  const kinds = [...new Set(plan.rasterizes)];
  if (!kinds.length) return null;
  const names = kinds.map((k) => (k === 'text' ? 'Text' : 'Vector'));
  return kinds.length === 1
    ? `${names[0]} layer rasterized on merge`
    : `${names[0]} and ${names[1].toLowerCase()} layers rasterized on merge`;
}
