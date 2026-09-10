/**
 * label-meta — the ORGANISATIONAL fields that ride on a layer node, in ONE
 * place: the colour label, and a group's collapsed state.
 *
 * A structural copy of `engine/animation-meta.ts` and `engine/panel/panel-meta.ts`,
 * written before any serializer was touched. Same reasoning as those two: every
 * carrier walks the tree in a group branch and a layer branch, and a field added
 * to only some of them is lost with no error anywhere — `.happypaint` dropped
 * `holdFrames`/`animRole`/`animTrack` at five separate points, and `paths` was
 * missing from five carriers for the whole life of the Pen tool.
 *
 * Unlike panels (groups only), these ride BOTH node kinds — a colour label is
 * for any row — so every branch that spreads `animMetaOf` spreads this too, and
 * `label-carriers.test.ts` pins it. No runtime imports: testable without GL.
 *
 * Neither field touches a pixel. They exist so a stack of eighty layers can be
 * navigated, which is a rendering-free problem.
 */

import type { LayerColor } from './layer';

/** The organisational fields a node can carry — the shape every carrier sees. */
export interface LabelNodeMeta {
  /** Colour label; absent = none. Tints the panel row, nothing else. */
  colorLabel?: LayerColor;
  /**
   * Groups only: children hidden in the Layers panel. Persisted despite being
   * view state — a stack worth collapsing is one you want still collapsed when
   * you reopen the file (Photoshop and Krita both store it).
   */
  collapsed?: boolean;
}

/** Every organisational field, in serialization order — the list to extend. */
export const LABEL_META_FIELDS = ['colorLabel', 'collapsed'] as const;

/**
 * Pick the organisational metadata off a node for a serializer to spread.
 * Absent stays absent, so a document that never labelled or collapsed anything
 * serializes byte-identically to before.
 *
 * Both fields are primitives, so — unlike `panelMetaOf` — there is no deep-copy
 * counterpart to get wrong: this is safe for a duplicate and an undo snapshot
 * as well as for a writer that JSON-encodes immediately.
 */
export function labelMetaOf(node: Partial<LabelNodeMeta>): LabelNodeMeta {
  const out: LabelNodeMeta = {};
  if (node.colorLabel !== undefined) out.colorLabel = node.colorLabel;
  if (node.collapsed !== undefined) out.collapsed = node.collapsed;
  return out;
}
