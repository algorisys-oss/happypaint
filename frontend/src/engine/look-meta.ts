/**
 * look-meta — fields that change how a layer SHOWS without touching its
 * pixels, in ONE place (PSD parity phase 3e; Photoshop's Properties ▸ Masks
 * and Layer Style ▸ Blending Options):
 *
 * - `maskDensity` — how strongly the layer mask hides, 0..1 (absent = 1).
 * - `maskFeather` — a non-destructive blur of the mask, in document px.
 * - `blendIf` — "Blend If": per-pixel visibility from this layer's tones and
 *   the tones under it.
 * - `vectorMask` — bezier paths hiding everything outside them.
 * - `knockout` — Photoshop's Knockout: the layer's shape punches through the
 *   layers under it (to below its group, or to the Background).
 * - `panelBorder` — this path layer is its manga panel's frame line
 *   (v0.256.4): drawn under the panel's art and never clipped by the frame.
 *
 * Same structural pattern as `label-meta.ts`: every carrier that spreads
 * `labelMetaOf` on a layer spreads `lookMetaOf` too (`look-carriers.test.ts`
 * pins it), because a field added to only some carriers is lost silently.
 * Its one import (vector-mask) has no GL either: testable as is.
 */

import { cloneVectorMask, type VectorMaskSpec } from './vector-mask';

/** One Blend If slider pair set: black low, black high, white low, white high (0..255). */
export type BlendRange = [number, number, number, number];
/** Blend If: [gray, red, green, blue]; `src` = This Layer, `dst` = Underlying Layer. */
export type BlendIf = { src: BlendRange; dst: BlendRange }[];

export const FULL_RANGE: BlendRange = [0, 0, 255, 255];
export const isFullRange = (r: BlendRange): boolean => r[0] === 0 && r[1] === 0 && r[2] === 255 && r[3] === 255;
/** True when Blend If lets every pixel through (the same as having none). */
export const blendIfIsOff = (b: BlendIf | undefined | null): boolean =>
  !b || b.every((r) => isFullRange(r.src) && isFullRange(r.dst));

export interface LookNodeMeta {
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  /** Photoshop's vector mask: paths that hide outside them (engine/vector-mask.ts). */
  vectorMask?: VectorMaskSpec;
  /** Photoshop's Knockout (Blending Options): the layer's shape reveals what
   *  is under its group ('shallow') or the Background ('deep'). */
  knockout?: Knockout;
  /**
   * Manga panels (v0.256.4): this path layer, a child of a panel group, is
   * that panel's border. The compositor draws it UNDER the group's clipped
   * art and outside the clip, so the frame's outer half is not cut away. Its
   * paths are derived from the group's `panel` spec: the engine redraws them.
   */
  panelBorder?: true;
}

export type Knockout = 'shallow' | 'deep';

export const LOOK_META_FIELDS = ['maskDensity', 'maskFeather', 'blendIf', 'vectorMask', 'knockout', 'panelBorder'] as const;

/**
 * Pick the look fields off a node for a carrier to spread. Absent stays
 * absent (an untouched document serializes byte-identically to before), and
 * `blendIf` is deep-copied so a duplicate or an undo snapshot never shares
 * arrays with the live layer.
 */
export function lookMetaOf(node: Partial<LookNodeMeta>): LookNodeMeta {
  const out: LookNodeMeta = {};
  if (node.maskDensity !== undefined && node.maskDensity < 1) out.maskDensity = node.maskDensity;
  if (node.maskFeather !== undefined && node.maskFeather > 0) out.maskFeather = node.maskFeather;
  if (node.blendIf && !blendIfIsOff(node.blendIf)) {
    out.blendIf = node.blendIf.map((r) => ({ src: [...r.src] as BlendRange, dst: [...r.dst] as BlendRange }));
  }
  if (node.vectorMask) out.vectorMask = cloneVectorMask(node.vectorMask);
  if (node.knockout) out.knockout = node.knockout;
  if (node.panelBorder) out.panelBorder = true;
  return out;
}
