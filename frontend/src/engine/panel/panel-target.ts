/**
 * panel-target — which layer a stroke should land on when it starts inside a
 * manga panel (v0.267.2).
 *
 * Each panel is a group whose frame clips its layers. Before this, a stroke
 * always went to the layer picked in the Layers panel, so drawing in panel 3
 * after panel 1 meant a trip to the Layers panel first; a stroke made without
 * it was clipped away by panel 1's frame and left no mark. Now a stroke that
 * starts inside another panel draws in that panel: on the layer last drawn on
 * there, else its top paint layer.
 *
 * It only moves between panels. A stroke in a gutter, or while the picked
 * layer sits outside every panel (speed lines over the whole page, say),
 * stays on the picked layer. Pure: layer metadata in, a layer id out.
 */
import type { PanelSpec } from './panel-meta';
import { insetPolygon, pointInPolygon } from './panel-geometry';

type Pt = { x: number; y: number };

/** The fields of a layer row this reads (a subset of the engine's LayerMeta). */
export interface PanelTargetNode {
  id: string;
  kind: 'layer' | 'group';
  visible: boolean;
  locked: boolean;
  panel?: PanelSpec;
  panelBorder?: true;
  texts?: unknown[];
  paths?: unknown[];
  vectorTree?: unknown[];
  adjustmentKind?: unknown;
  children?: PanelTargetNode[];
}

/** A plain paint layer a brush can draw on. */
export function isPaintableLayer(n: PanelTargetNode): boolean {
  return (
    n.kind === 'layer' &&
    n.visible &&
    !n.locked &&
    !n.panelBorder &&
    !n.texts?.length &&
    !n.paths &&
    !n.vectorTree &&
    n.adjustmentKind === undefined
  );
}

/** The panel's drawn area: its frame pulled in by half the gutter, the edge
 *  its clip mask cuts at (`panelMaskCoverage`). */
function panelArea(p: PanelSpec): Pt[] {
  const g = p.gutter ?? 0;
  return g > 0 ? insetPolygon(p.outline, g / 2) : p.outline;
}

/**
 * The innermost visible panel group under `pt`, or null. Topmost wins where
 * panels overlap (a later sibling is above an earlier one). A hidden or
 * locked group hides or locks its panels too.
 */
export function panelAt(layers: readonly PanelTargetNode[], pt: Pt): PanelTargetNode | null {
  let hit: PanelTargetNode | null = null;
  const walk = (nodes: readonly PanelTargetNode[]): void => {
    for (const n of nodes) {
      if (n.kind !== 'group' || !n.visible || n.locked) continue;
      if (n.panel && n.panel.outline.length >= 3 && pointInPolygon(pt, panelArea(n.panel))) hit = n;
      walk(n.children ?? []);
    }
  };
  walk(layers);
  return hit;
}

/** The panel group that holds layer `id` (innermost), or null. */
export function panelOf(layers: readonly PanelTargetNode[], id: string): PanelTargetNode | null {
  const walk = (nodes: readonly PanelTargetNode[], panel: PanelTargetNode | null): PanelTargetNode | null | undefined => {
    for (const n of nodes) {
      const here = n.kind === 'group' && n.panel ? n : panel;
      if (n.id === id) return here; // a panel group is in its own panel
      const found = walk(n.children ?? [], here);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return walk(layers, null) ?? null;
}

/** Every layer inside `group`, bottom → top. */
function layersIn(group: PanelTargetNode): PanelTargetNode[] {
  const out: PanelTargetNode[] = [];
  const walk = (nodes: readonly PanelTargetNode[]): void => {
    for (const n of nodes) {
      if (n.kind === 'group') {
        if (n.visible && !n.locked) walk(n.children ?? []);
      } else out.push(n);
    }
  };
  walk(group.children ?? []);
  return out;
}

/**
 * The layer a stroke starting at `pt` should draw on, or null to keep the
 * active one. `lastUsed` maps a panel group's id to the layer last drawn on in
 * it (kept by the caller).
 *
 * - `pt` outside every panel (a gutter, the margin): null.
 * - Active layer outside every panel: null, the artist picked a page layer.
 * - Active layer already in the panel under `pt` and paintable: null.
 * - Otherwise that panel's last-used layer if it is still there and
 *   paintable, else its top paintable layer; null if it has none (the usual
 *   "locked" / "pick a layer" notices then apply).
 */
export function panelStrokeTarget(
  layers: readonly PanelTargetNode[],
  activeId: string | null,
  pt: Pt,
  lastUsed: ReadonlyMap<string, string>,
): string | null {
  if (!activeId) return null;
  const target = panelAt(layers, pt);
  if (!target) return null;
  const from = panelOf(layers, activeId);
  if (!from) return null;
  const inside = layersIn(target);
  const active = inside.find((n) => n.id === activeId);
  if (active && isPaintableLayer(active)) return null;
  const last = lastUsed.get(target.id);
  const remembered = last ? inside.find((n) => n.id === last) : undefined;
  if (remembered && isPaintableLayer(remembered)) return remembered.id;
  for (let i = inside.length - 1; i >= 0; i--) if (isPaintableLayer(inside[i])) return inside[i].id;
  return null;
}
