import { createSignal } from 'solid-js';
import { cloneStyles, globalLightOf, hasStyles, type EffectKind, type GlobalLight, type LayerStyles } from '../engine/styles/layer-styles';
import { documentState, findLayerMeta, setLayerStyles, type LayerMeta } from './document-store';
import { flashNotice } from './ui-store';

/**
 * Layer Style dialog state (round 26) — which layer's Blending Options are
 * open and which page is showing — plus the style clipboard, which is how a
 * Photoshop user puts one outline on eight expression-sheet layers.
 */

/** A page of the dialog; Contour and Texture are Bevel's indented sub-pages. */
export type StylePage = 'styles' | 'blending' | EffectKind | 'bevel-contour' | 'bevel-texture';

const [open, setOpen] = createSignal<{ layerId: string; page: StylePage } | null>(null);
export const layerStyleOpen = open;

/** Can this node carry styles? Pixel, text and path layers, and groups — not
 *  adjustment or fill layers, which have no pixels of their own. */
export function canStyle(meta: { kind: string; adjustmentKind?: unknown } | null | undefined): boolean {
  return !!meta && (meta.kind === 'group' || (meta.kind === 'layer' && !meta.adjustmentKind));
}

/** Open the dialog on a layer or group. */
export function openLayerStyle(layerId: string, page: StylePage = 'blending'): void {
  if (!canStyle(findLayerMeta(layerId))) return;
  setOpen({ layerId, page });
}

export function closeLayerStyle(): void {
  setOpen(null);
}

/** The document's Global Light, read off its linked effects (layers and groups). */
export function documentGlobalLight(): GlobalLight {
  const all: (LayerStyles | undefined)[] = [];
  const walk = (ns: LayerMeta[]) => ns.forEach((n) => { all.push(n.styles); if (n.children) walk(n.children); });
  walk(documentState.layers);
  return globalLightOf(all);
}

const [clip, setClip] = createSignal<LayerStyles | null>(null);
export const styleClipboard = clip;

export function copyLayerStyle(layerId: string): void {
  const styles = findLayerMeta(layerId)?.styles;
  if (!hasStyles(styles)) return;
  setClip(cloneStyles(styles)!);
  flashNotice('Layer style copied');
}

/** Paste onto a layer, replacing its own styles (Photoshop's rule). */
export function pasteLayerStyle(layerId: string): void {
  const c = clip();
  if (!c || !canStyle(findLayerMeta(layerId))) return;
  setLayerStyles(layerId, cloneStyles(c));
}
