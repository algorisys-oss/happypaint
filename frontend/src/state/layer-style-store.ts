import { createSignal } from 'solid-js';
import { cloneStyles, hasStyles, type EffectKind, type LayerStyles } from '../engine/styles/layer-styles';
import { findLayerMeta, setLayerStyles } from './document-store';
import { flashNotice } from './ui-store';

/**
 * Layer Style dialog state (round 26) — which layer's Blending Options are
 * open and which page is showing — plus the style clipboard, which is how a
 * Photoshop user puts one outline on eight expression-sheet layers.
 */

/** A page of the dialog; Contour and Texture are Bevel's indented sub-pages. */
export type StylePage = 'blending' | EffectKind | 'bevel-contour' | 'bevel-texture';

const [open, setOpen] = createSignal<{ layerId: string; page: StylePage } | null>(null);
export const layerStyleOpen = open;

/** Open the dialog on a layer (only pixel, text and path layers carry styles). */
export function openLayerStyle(layerId: string, page: StylePage = 'blending'): void {
  const meta = findLayerMeta(layerId);
  if (!meta || meta.kind !== 'layer' || meta.adjustmentKind) return;
  setOpen({ layerId, page });
}

export function closeLayerStyle(): void {
  setOpen(null);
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
  const meta = findLayerMeta(layerId);
  if (!c || !meta || meta.kind !== 'layer' || meta.adjustmentKind) return;
  setLayerStyles(layerId, cloneStyles(c));
}
