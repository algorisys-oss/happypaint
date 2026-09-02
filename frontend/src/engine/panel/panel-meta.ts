/**
 * panel-meta — the panel fields that ride on a layer GROUP, in ONE place
 * (docs/manga-spec.md P6).
 *
 * A structural copy of `engine/animation-meta.ts`, and written before any
 * serializer was touched rather than after, because P6 is the phase that pays
 * the registration tax and this repo has a documented history of losing exactly
 * this: a field added to some group branches and not others, with no error
 * anywhere. `.happypaint` dropped `holdFrames`/`animRole`/`animTrack` at five
 * separate points, and `paths` was missing from five carriers for the whole
 * life of the Pen tool.
 *
 * So the field list lives here, the carriers spread it, and the test beside
 * this pins that the list and the copier agree. Adding a panel field is one
 * edit. No runtime imports — it stays testable without a GL context.
 *
 * **The mask is deliberately NOT here.** A panel's clip mask is *derived* from
 * its outline and rebuilt on change, resize and context restore, so it is never
 * serialized — which keeps group-mask persistence, history and UI out of scope
 * entirely. Only the recipe travels.
 */

/** One vertex of a panel outline, in document px. */
export interface PanelPoint {
  x: number;
  y: number;
}

export interface PanelSpec {
  /**
   * The frame, as a closed polygon in document space. A polygon rather than a
   * rect so irregular and angled panels are in the model on day one — a manga
   * page is full of them — with no migration when the Pen handles come.
   */
  outline: PanelPoint[];
  /** Gutter width in doc px: the outline is inset by half of it on each side. */
  gutter?: number;
  /** Border stroke width in doc px; 0/absent = no drawn border. */
  border?: number;
  /** Border colour (hex); absent = black. */
  borderColor?: string;
}

/** The panel fields a node can carry — the shape every carrier sees. */
export interface PanelNodeMeta {
  panel?: PanelSpec;
}

/** Every panel field, in serialization order — the list to extend. */
export const PANEL_META_FIELDS = ['panel'] as const;

/**
 * Pick the panel metadata off a node for a serializer to spread. Absent stays
 * absent, so a document with no panels is byte-identical to before.
 *
 * By REFERENCE, like `animMetaOf` — correct for a writer that JSON-encodes
 * immediately. Use `clonePanelMeta` when the copy outlives the call.
 */
export function panelMetaOf(node: Partial<PanelNodeMeta>): PanelNodeMeta {
  const out: PanelNodeMeta = {};
  if (node.panel !== undefined) out.panel = node.panel;
  return out;
}

/**
 * Deep copy, for a duplicate or an undo snapshot. `outline` is an array of
 * objects, so — exactly as with `texts`/`paths` — a shallow pick looks like a
 * copy and shares its points.
 */
export function clonePanelMeta(node: Partial<PanelNodeMeta>): PanelNodeMeta {
  const out: PanelNodeMeta = {};
  if (node.panel !== undefined) {
    out.panel = { ...node.panel, outline: node.panel.outline.map((p) => ({ ...p })) };
  }
  return out;
}
