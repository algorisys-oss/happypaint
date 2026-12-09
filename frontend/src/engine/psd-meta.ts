/**
 * psd-meta — what a layer imported from a PSD carries so it can go back to
 * Photoshop unchanged (docs/psd-parity-spec.md, phase 2).
 *
 * `raw` is the layer's original record — channels still compressed as in the
 * file, every tagged block, mask data, blending ranges — serialized as a
 * one-layer layer-info structure (`storage/psd/layer-raw.ts`). Export writes it
 * back when the layer's pixels still match `pixelSig` (taken right after the
 * layer was uploaded), so text, smart objects, vector data, 16-bit samples and
 * CMYK inks survive a round trip; otherwise the layer is re-encoded and the
 * blocks that describe its old content are dropped.
 *
 * Rides both node kinds (a group's record has blocks too) through every
 * carrier that spreads `labelMetaOf` — the same structural pattern, for the
 * same reason (a field missing from one carrier is lost silently).
 */

export interface PsdLayerRaw {
  /** The original layer record (see layer-raw.ts). */
  raw: Blob;
  /** Hash of the layer's pixels as first loaded; absent until the engine took it. */
  pixelSig?: string;
  /** Hash of the layer's mask as first loaded. */
  maskSig?: string;
  /** What our mappers made of its styles / adjustment / fill at import. */
  mappedSig?: string;
  /**
   * Stored compactly (v0.241.24, storage/psd/slim.ts): 8-bit channels may be
   * ZIP with prediction, which export turns back into RLE. Files that carry
   * one list `psd-compact` in `requires`.
   */
  compact?: true;
  /**
   * The record's colour + alpha data was dropped because the layer's own
   * pixels hold it exactly; export rebuilds it from them (slim.ts).
   */
  slim?: true;
}

export interface PsdNodeMeta {
  psd?: PsdLayerRaw;
}

/**
 * What our mappers made of a node's styles / adjustment / fill. Taken when the
 * layer is first loaded; export regenerates those blocks only when it changed
 * since, so effects we don't model (a pattern overlay, say) are never dropped
 * from a layer the artist didn't touch.
 */
export function mappedSigOf(n: { styles?: unknown; adjustmentKind?: unknown; adjustmentParams?: unknown }): string {
  return JSON.stringify([n.styles ?? null, n.adjustmentKind ?? null, n.adjustmentKind ? (n.adjustmentParams ?? null) : null]);
}

/** The PSD carrier for a serializer to spread (absent stays absent). The Blob
 *  is immutable, so sharing it between a node and its copy is safe. */
export function psdMetaOf(node: Partial<PsdNodeMeta>): PsdNodeMeta {
  return node.psd ? { psd: { ...node.psd } } : {};
}
