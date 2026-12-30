import type { AnimMotion } from './anim/motion';
import { gpuProfile } from './renderer/gpu-profile';
import { attachSurfaces, colorSurface, maskSurface, sparseLayers } from './layer-surface';
import type { VectorMaskSpec } from './vector-mask';
import type { BlendIf, Knockout } from './look-meta';
import type { AdjustmentKind, AdjustmentParams } from './adjustments/adjustment-renderer';
import { createFramebuffer, createTexture } from './renderer/gl-utils';
import { assertAllocated } from './memory-budget';
import type { TextSpec } from './text/text-renderer';
import type { PathSpec } from './stroke/bezier-path';
import type { PanelSpec } from './panel/panel-meta';
import type { LayerOverflow } from './layer-overflow';
import type { PsdLayerRaw } from './psd-meta';
import type { LayerStyles } from './styles/layer-styles';

/**
 * Layer — a single paintable bitmap, stored as a GPU texture with a
 * framebuffer for painting into it. Pixel data lives only on the GPU;
 * the UI sees just this metadata object.
 */

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'linear-burn'
  | 'divide'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  // Photoshop's remaining modes (v0.200.1, for PSD files): contrast group,
  // subtract, the whole-colour darker/lighter picks and dissolve's dither.
  | 'vivid-light'
  | 'linear-light'
  | 'pin-light'
  | 'hard-mix'
  | 'subtract'
  | 'darker-color'
  | 'lighter-color'
  | 'dissolve'
  // Groups only: the children composite straight onto what is below instead
  // of into an isolated group image (Photoshop's default for a new group).
  // Anywhere else it reads as Normal.
  | 'pass-through'
  // Subtractive pigment glaze (Kubelka-Munk) — overlaps mix like transparent
  // paint (yellow over blue = green), not RGB multiply. Brush-only: deliberately
  // omitted from the layer-panel BLEND_MODES list. See engine/color/pigment.ts.
  | 'pigment';

/**
 * Layer colour label (Photoshop's set). Purely organisational — it tints the
 * row in the Layers panel and never touches a pixel. Absent = no label.
 */
export type LayerColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet' | 'gray';

export const LAYER_COLORS: readonly LayerColor[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'violet',
  'gray',
];

/** One entry in a layer's smart-filter stack (see `Layer.filters`). */
export interface SmartFilter {
  id: string;
  kind: AdjustmentKind;
  params: AdjustmentParams;
  /** Absent/true = on. */
  enabled?: boolean;
}

/**
 * Adjustment kinds that can be a smart filter. The Render generators and Line
 * Art make new content onto a layer of their own rather than filtering the
 * one they run on, so they aren't offered (and are skipped if a file has one).
 */
const NOT_SMART: ReadonlySet<AdjustmentKind> = new Set<AdjustmentKind>([
  'clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lightning', 'lens-flare', 'line-art',
  // Fill layers are layers, not filters.
  'gradient-fill', 'solid-fill', 'pattern-fill',
]);
export function isSmartFilterKind(kind: AdjustmentKind): boolean {
  return !NOT_SMART.has(kind);
}

/** The filters that actually run: enabled ones, in order. */
export function activeFilters(layer: { filters?: SmartFilter[] }): SmartFilter[] {
  return (layer.filters ?? []).filter((f) => f.enabled !== false);
}

export interface Layer {
  /** Imported from a PSD: the original record, for a faithful export (psd-meta.ts). */
  psd?: PsdLayerRaw;
  /** Animation Assist: extra timeline slots this frame holds (default 1). */
  holdFrames?: number;
  /** Exposure-sheet fields (docs/animation-tracks-spec.md): a group with
   *  `animTrack` is a TRACK whose children are its sheets; `animStart` pins a
   *  sheet to a column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  /** Animation Assist: drawn under/over EVERY frame instead of being one. */
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1). */
  animMotion?: AnimMotion;
  kind: 'layer';
  id: string;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  blendMode: BlendMode;
  /** Clipping mask: clip to the nearest non-clipped layer below (same container). */
  clipped: boolean;
  /** Locked: pixel edits (paint/erase/smudge/fill/transform/clear) are blocked. */
  locked: boolean;
  /** Organisational colour label; absent = none. Never affects rendering. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  /** Alpha (transparency) lock: paint recolours only existing pixels; the
   * layer's own alpha/silhouette never changes ("preserve alpha"). */
  alphaLock: boolean;
  /** Metallic paint (v0.136.1): 0/undefined = off, 1 = full — the compositor
   *  shades the layer with flake glints + colour-tinted specular. */
  metallic?: number;
  /** Inherit alpha: the layer is masked by the composited alpha of the layers
   * below it in its container (group, else the document) — like a clipping mask
   * but to the whole stack below, not just the one layer under it. */
  inheritAlpha: boolean;
  /**
   * Pixels that lie OUTSIDE the canvas (round 22): a move or transform that
   * pushes art past the edge parks the off-canvas part here instead of
   * deleting it, and moving the layer back (or growing the canvas) brings it
   * back. Immutable, CPU-side; see `layer-overflow.ts`. Absent/null = none.
   * Plain paint layers only (text/path layers are vector and keep their own).
   */
  overflow?: LayerOverflow | null;
  /**
   * Present & non-empty ⇒ a text (vector/object) layer: its content is defined
   * by these editable text objects, re-rasterized into the texture. Painting is
   * disabled until it's converted to a paint layer (the specs are dropped).
   */
  texts?: TextSpec[];
  /**
   * Present & non-empty ⇒ a **vector path (object) layer**: its content is one or
   * more editable bezier `PathSpec`s, rasterized (stroked/filled) into the texture
   * for compositing. Like text, painting is disabled until converted to a paint
   * layer, and pixel-only ops auto-rasterize (drop the specs). Parallels `texts`.
   */
  paths?: PathSpec[];
  /** Groups over `paths` (v0.233.0, vector/vector-tree.ts); absent = all top-level. */
  vectorTree?: import('./vector/vector-tree').VectorNode[];
  /**
   * Present ⇒ a non-destructive **adjustment layer**: it owns no pixels of its
   * own; at composite time it runs `adjustmentKind` (with `adjustmentParams`)
   * over the composite of the layers below it. With `clipped`/`inheritAlpha`
   * the effect is scoped to the layer(s) beneath. Painting is disabled (like a
   * text layer). The `texture`/`framebuffer` are still allocated (unused) so the
   * layer plumbing stays uniform.
   */
  adjustmentKind?: AdjustmentKind;
  adjustmentParams?: AdjustmentParams;
  /**
   * Smart filters (round 21): a live, editable filter stack run over this
   * layer's own pixels at composite time, before its mask. The pixels stay as
   * painted — hide, edit, reorder or delete a filter and the layer is exactly
   * what it was. Painting stays allowed; the stack re-runs after each edit.
   * Bake to make the result the pixels.
   */
  filters?: SmartFilter[];
  /**
   * Layer styles (round 26; Photoshop's Blending Options): stroke, shadows,
   * glows, overlays and Fill opacity, derived from the layer's alpha at
   * composite time (engine/styles/). A recipe, never pixels: Bake makes them
   * pixels, merge-down bakes them.
   */
  styles?: LayerStyles;
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /**
   * Non-destructive layer mask: a full-size RGBA texture (initialised opaque
   * white = fully visible) whose red channel multiplies the layer's coverage at
   * composite time. Painted black to hide / white to reveal, without touching the
   * layer's own pixels. Absent ⇒ no mask. `maskActive` ⇒ painting/erasing targets
   * the mask instead of the layer colour.
   */
  maskTexture?: WebGLTexture;
  maskFramebuffer?: WebGLFramebuffer;
  maskActive: boolean;
  /** Mask effect on/off without deleting it (undefined/true = on). */
  maskEnabled?: boolean;
  /**
   * Display-only supersampled render of a text layer (crisp when the canvas is
   * zoomed past 100%). `displayScale` is the factor it was rendered at; the
   * compositor samples this instead of `texture` when present. Not part of the
   * data model (history/export/paint all use `texture`).
   */
  displayTexture?: WebGLTexture;
  displayScale?: number;
  /** Region display (v0.229.0): this object layer rasterized for the
   *  compositor's region stage — the visible doc rect at screen resolution.
   *  `key` names the rect, scale and content it was drawn for. */
  regionDisplay?: { tex: WebGLTexture; key: string; w: number; h: number };
}

/** True ⇒ a text/object layer (has at least one text object). */
export function isTextLayer(node: LayerNode): boolean {
  return node.kind === 'layer' && !!node.texts && node.texts.length > 0;
}

/** True ⇒ a vector path (object) layer (has at least one path object). */
export function isPathLayer(node: LayerNode): boolean {
  // A vector layer is one with a paths list — even an empty one: a new vector
  // layer starts empty, and deleting its last shape keeps it a vector layer
  // (v0.219.0; before, "path layer" meant at least one path).
  return node.kind === 'layer' && Array.isArray((node as Layer).paths);
}

/** True ⇒ a non-destructive adjustment layer (composites a filter over layers below).
 *  Returns a plain boolean (not a type predicate) so it doesn't narrow callers
 *  that already hold a `Layer` to `never` in the false branch. */
export function isAdjustmentLayer(node: LayerNode): boolean {
  return node.kind === 'layer' && !!(node as Layer).adjustmentKind;
}

/** A group of layers. Nestable: a group's children may themselves be groups
 *  (v0.179.0) — `children` is `LayerNode[]`, so every walk over the tree has to
 *  recurse rather than assume one level. */
export interface LayerGroup {
  /** Imported from a PSD: the original group record (psd-meta.ts). */
  psd?: PsdLayerRaw;
  /** Animation Assist: extra timeline slots this frame holds (default 1). */
  holdFrames?: number;
  /** Exposure-sheet fields (docs/animation-tracks-spec.md): a group with
   *  `animTrack` is a TRACK whose children are its sheets; `animStart` pins a
   *  sheet to a column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  /** Animation Assist: drawn under/over EVERY frame instead of being one. */
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1). */
  animMotion?: AnimMotion;
  kind: 'group';
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  /** Bottom-to-top. */
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from `outline` and never stored — only the recipe travels. */
  panel?: PanelSpec;
  /** Organisational colour label; absent = none. Never affects rendering. */
  colorLabel?: LayerColor;
  /** Layer styles on the group's composite (v0.196.4), as on a layer. */
  styles?: LayerStyles;
  /**
   * Panel-only: the group's children are hidden in the Layers panel. Pure view
   * state — the compositor never reads it — but it is persisted with the
   * document, because a stack worth collapsing is one you want still collapsed
   * when you reopen the file.
   */
  collapsed?: boolean;
  children: LayerNode[];
}

export type LayerNode = Layer | LayerGroup;

export function isGroup(node: LayerNode): node is LayerGroup {
  return node.kind === 'group';
}

/**
 * A manga panel's own border layer (v0.256.4): the panel group's direct child
 * flagged `panelBorder`. Null for a group that is not a panel or has none.
 */
export function panelBorderChild(group: LayerGroup): Layer | null {
  if (!group.panel) return null;
  for (const c of group.children) if (!isGroup(c) && c.panelBorder) return c;
  return null;
}

let groupNameCounter = 0;

export function createGroup(name?: string, id?: string): LayerGroup {
  return {
    kind: 'group',
    // `id` is injectable so recording replay can reuse the recorded id.
    id: id ?? crypto.randomUUID(),
    name: name ?? `Group ${++groupNameCounter}`,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    children: [],
  };
}

/** Premultiplied RGBA, each channel 0..1. */
export type Rgba = [number, number, number, number];

export function createLayer(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  name: string,
  fill?: Rgba,
  id?: string,
): Layer {
  // A transparent layer with compact storage on starts with no texture: an
  // empty tiled surface (v0.252.4). Through v0.252.3 every new layer took a
  // canvas-sized texture at once (66 MB at A4 300 dpi 16-bit) and gave it
  // back only after 10 s idle; on a 3 GB iPad, adding layers ran out of
  // memory. The texture is made when something first draws into the layer.
  const transparent = !fill || (fill[0] === 0 && fill[1] === 0 && fill[2] === 0 && fill[3] === 0);
  const lazy = transparent && sparseLayers.enabled;
  let texture: WebGLTexture | undefined;
  let framebuffer: WebGLFramebuffer | undefined;
  if (lazy && gpuProfile.holdMemory) {
    // iPhone/iPad (v0.253.5, renderer/gpu-profile.ts): no probe. There a GPU
    // that runs out does not fail an allocation politely — iOS kills the GPU
    // process — so the probe caught nothing, and its page-size allocate-and-
    // free on every new or loaded layer was the churn that process dies of.
  } else if (lazy) {
    // Keep review F15's promise: a layer the GPU has no room for fails here,
    // before it is inserted, with a message. Allocate one, check it, free it
    // at once: the layer itself stays empty, so adding layers does not pile
    // up textures.
    const probe = createTexture(gl, width, height);
    const probeFbo = createFramebuffer(gl, probe);
    try {
      assertAllocated(gl, probeFbo, 'another layer at this canvas size');
    } finally {
      gl.deleteFramebuffer(probeFbo);
      gl.deleteTexture(probe);
    }
  } else {
    texture = createTexture(gl, width, height);
    framebuffer = createFramebuffer(gl, texture);
    // A canvas-sized texture the driver could not give us (review F15): fail
    // here, before the caller inserts the layer, so the drawing is unchanged.
    try {
      assertAllocated(gl, framebuffer, 'another layer at this canvas size');
    } catch (err) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      throw err;
    }

    // Initialize pixels — either the fill color or fully transparent.
    const [r, g, b, a] = fill ?? [0, 0, 0, 0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  const layer = {
    kind: 'layer',
    // `id` is injectable so recording replay can reuse the recorded id.
    id: id ?? crypto.randomUUID(),
    name,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    clipped: false,
    locked: false,
    alphaLock: false,
    inheritAlpha: false,
    maskActive: false,
  } as Omit<Layer, 'texture' | 'framebuffer'> as Layer;
  // `texture`/`framebuffer` and the mask pair are accessors over the layer's
  // surfaces, which may hold the pixels as tiles (layer-surface.ts).
  attachSurfaces(gl, layer, texture, framebuffer, lazy ? { width, height } : undefined);
  return layer;
}

export function destroyLayer(gl: WebGL2RenderingContext, layer: Layer): void {
  if (layer.displayTexture) gl.deleteTexture(layer.displayTexture);
  if (layer.regionDisplay) gl.deleteTexture(layer.regionDisplay.tex);
  const color = colorSurface(layer);
  const mask = maskSurface(layer);
  if (color && mask) {
    // Frees tiles too, without making a tiled layer dense just to delete it.
    color.destroy();
    mask.destroy();
    return;
  }
  gl.deleteFramebuffer(layer.framebuffer);
  gl.deleteTexture(layer.texture);
  if (layer.maskFramebuffer) gl.deleteFramebuffer(layer.maskFramebuffer);
  if (layer.maskTexture) gl.deleteTexture(layer.maskTexture);
}
