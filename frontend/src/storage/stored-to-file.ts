import type { FileLayerData } from '../engine/paint-engine';
import { cloneMotion } from '../engine/anim/motion';
import type { StoredNode } from './document-db';

/**
 * stored-to-file — turn a document's IndexedDB nodes into the shape
 * `encodeHappyPaint` writes, WITHOUT loading it into an engine.
 *
 * Saving a book means encoding every page, and only one page is open in a GPU
 * engine at a time — so the other pages have to be written straight from
 * storage (docs/manga-spec.md P5).
 *
 * The two node types are the same 27 fields; `FileLayerData` adds only `bbox`.
 * That near-identity is exactly why this lives in one place with a test pinning
 * it: a hand-written copy that silently drops a field is the single bug this
 * repo has shipped most often (`texts` lost from five carriers, `holdFrames`
 * from `.happypaint` at five points, `paths` for the whole life of the Pen
 * tool). Adding a field to either type and not here now fails a test.
 */

/**
 * A stored tile's hash is optional; the file format's is not — and
 * `encodeHappyPaint` DEDUPS BY IT, reusing one chunk for every tile sharing a
 * hash. So an absent hash must never become a shared sentinel like `''`: two
 * different tiles would collapse into one and the page would come back with
 * another tile's pixels in it.
 *
 * A per-tile identity (`layer:key`) is unique within the document, so a
 * hash-less tile simply does not dedup — correct, at the cost of a few bytes,
 * and only for documents old enough to lack hashes at all.
 */
function withHash(
  t: { key: number; hash?: string; png: Blob; fmt?: 'f16' | 'f32' },
  scope: string,
): { key: number; hash: string; png: Blob; fmt?: 'f16' | 'f32' } {
  const out = { key: t.key, hash: t.hash ?? `${scope}:${t.key}`, png: t.png };
  return t.fmt ? { ...out, fmt: t.fmt } : out;
}

/**
 * Convert one stored node, recursing into groups.
 *
 * `docWidth`/`docHeight` are needed only for the legacy full-canvas `png` that
 * documents written before v0.134.4 carry: the file format's `png` is *cropped*
 * to its `bbox`, and a full-canvas image is that same thing with a full-canvas
 * bbox. Tiled nodes (everything written since) pass straight through.
 */
export function storedNodeToFile(
  node: StoredNode,
  docWidth: number,
  docHeight: number,
): FileLayerData {
  const out: FileLayerData = {
    id: node.id,
    name: node.name,
    visible: node.visible,
    opacity: node.opacity,
    blendMode: node.blendMode,
  };
  // Optional scalars and flags: copied only when present, so a file does not
  // gain keys the document never had.
  if (node.clipped !== undefined) out.clipped = node.clipped;
  if (node.locked !== undefined) out.locked = node.locked;
  if (node.alphaLock !== undefined) out.alphaLock = node.alphaLock;
  if (node.metallic !== undefined) out.metallic = node.metallic;
  if (node.inheritAlpha !== undefined) out.inheritAlpha = node.inheritAlpha;
  if (node.holdFrames !== undefined) out.holdFrames = node.holdFrames;
  if (node.animTrack !== undefined) out.animTrack = node.animTrack;
  if (node.animStart !== undefined) out.animStart = node.animStart;
  if (node.animRole !== undefined) out.animRole = node.animRole;
  if (node.animMotion !== undefined) out.animMotion = cloneMotion(node.animMotion);
  if (node.maskEnabled !== undefined) out.maskEnabled = node.maskEnabled;
  if (node.colorLabel !== undefined) out.colorLabel = node.colorLabel;
  if (node.collapsed !== undefined) out.collapsed = node.collapsed;
  // Mask density / feather and Blend If (engine/look-meta.ts).
  if (node.maskDensity !== undefined) out.maskDensity = node.maskDensity;
  if (node.maskFeather !== undefined) out.maskFeather = node.maskFeather;
  if (node.blendIf !== undefined) out.blendIf = node.blendIf;
  if (node.vectorMask !== undefined) out.vectorMask = node.vectorMask;
  if (node.knockout !== undefined) out.knockout = node.knockout;
  if (node.panelBorder !== undefined) out.panelBorder = node.panelBorder;
  // A PSD-born layer's original record (engine/psd-meta.ts).
  if (node.psd !== undefined) out.psd = node.psd;

  // Pixels.
  if (node.tiles) out.tiles = node.tiles.map((t) => withHash(t, node.id));
  else if (node.png) {
    out.png = node.png;
    out.bbox = { x: 0, y: 0, width: docWidth, height: docHeight };
  }
  if (node.maskTiles) out.maskTiles = node.maskTiles.map((t) => withHash(t, `${node.id}:mask`));
  else if (node.maskPng) out.maskPng = node.maskPng;
  if (node.heightTiles) out.heightTiles = node.heightTiles.map((t) => withHash(t, `${node.id}:height`));
  else if (node.heightPng) out.heightPng = node.heightPng;
  if (node.overflow) out.overflow = node.overflow;

  // Object layers and recipes.
  if (node.texts) out.texts = node.texts;
  if (node.text) out.text = node.text;
  if (node.paths) out.paths = node.paths;
  if (node.vectorTree) out.vectorTree = node.vectorTree;
  if (node.adjustmentKind) out.adjustmentKind = node.adjustmentKind;
  if (node.adjustmentParams) out.adjustmentParams = node.adjustmentParams;
  if (node.filters?.length) out.filters = node.filters;
  if (node.styles) out.styles = node.styles;
  if (node.panel) out.panel = node.panel;

  if (node.children) out.children = node.children.map((c) => storedNodeToFile(c, docWidth, docHeight));
  return out;
}
