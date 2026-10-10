/**
 * layer-cache — where the compositor can stop redrawing during a stroke.
 *
 * The compositor draws the top-level nodes bottom to top into one stage. While
 * one layer is being painted (a stroke, or a Live wet session) nothing else
 * changes, so the stage as it stands just before that layer's unit can be kept
 * as a texture and copied back each frame, and the nodes above can often be
 * pre-flattened into one more. Without it every frame redrew every visible
 * layer: on a 2048² drawing on Iris Xe, 60 fps at 4 layers fell to ~3.5 at 50
 * (stress test, 2026-10-10).
 *
 * A "unit" is what compositeNodes() draws in one go: a group with the layers
 * clipped to it, a layer with its clip family, or a lone layer.
 */
import { blendIfIsOff } from './look-meta';
import { isAdjustmentLayer, isGroup, type Layer, type LayerNode } from './layer';
import type { LayerStyles } from './styles/layer-styles';

const isRider = (n: LayerNode | undefined): boolean => !!n && !isGroup(n) && !!(n as Layer).clipped;

function contains(node: LayerNode, id: string): boolean {
  if (node.id === id) return true;
  return isGroup(node) && node.children.some((c) => contains(c, id));
}

/**
 * The top-level unit holding `layerId`, as [start, end): everything before
 * `start` is "below", everything from `end` on is "above". Null when the layer
 * is not in the document.
 */
export function cacheSplit(nodes: LayerNode[], layerId: string): { start: number; end: number } | null {
  let start = nodes.findIndex((n) => contains(n, layerId));
  if (start < 0) return null;
  // A rider belongs to the unit of the base (or group) it is clipped to.
  while (start > 0 && isRider(nodes[start])) start--;
  let end = start + 1;
  // compositeNodes extends a unit over the riders after a group or an
  // unclipped base; a clipped orphan at the bottom stands alone.
  if (isGroup(nodes[start]) || !(nodes[start] as Layer).clipped) {
    while (end < nodes.length && isRider(nodes[end])) end++;
  }
  return { start, end };
}

/**
 * True when the units from `from` on can be composited into a transparent
 * texture and laid over the stage in one Normal draw. Premultiplied "over" is
 * associative, so this holds when no unit reads the pixels beneath it: every
 * visible unit composites Normal, with no adjustment layer, no inherit-alpha
 * base and no style that needs the backdrop. Blend modes inside a group or a
 * clip family are fine: they act within that unit's own texture.
 */
export function aboveFlattenable(
  nodes: LayerNode[],
  from: number,
  needsBackdrop: (styles: LayerStyles | undefined) => boolean,
): boolean {
  for (let i = from; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.visible || n.opacity <= 0) continue;
    if (isRider(n) && i > from) continue; // inside its base's family
    if (n.blendMode !== 'normal') return false;
    if (needsBackdrop(n.styles)) return false;
    if (!isGroup(n) && (isAdjustmentLayer(n) || n.inheritAlpha)) return false;
    // Blend If reads the tones under the layer (v0.202.0).
    if (!isGroup(n) && !blendIfIsOff(n.blendIf)) return false;
    // Knockout rewrites what is under the layer (v0.202.2).
    if (!isGroup(n) && n.knockout) return false;
  }
  return true;
}

/** True when any of `ids` is in nodes[from, to), at any depth. */
export function rangeHolds(nodes: LayerNode[], from: number, to: number, ids: Iterable<string>): boolean {
  for (const id of ids) {
    for (let i = from; i < to; i++) if (contains(nodes[i], id)) return true;
  }
  return false;
}
