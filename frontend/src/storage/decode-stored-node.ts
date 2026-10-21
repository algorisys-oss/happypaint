import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import { lookMetaOf } from '../engine/look-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import type { InitialNode } from '../engine/paint-engine';
import { psdMetaOf } from '../engine/psd-meta';
import { decodeHeightField } from '../engine/wet/height-codec';
import { blobToBitmap } from './decode-image';
import type { StoredNode } from './document-db';
import { tilesToBitmap } from './tile-pixels';

/**
 * decode-stored-node — turn one stored (IndexedDB) layer-tree node back into
 * the engine's `InitialNode`, decoding its pixels, mask, relief and off-canvas
 * chunk. Used when a drawing opens; `.happypaint` imports land here too, since
 * they are converted to stored form first.
 */

/** The image decoders, injectable so tests can run without a DOM. */
export interface NodeDecoders {
  tilesToBitmap: typeof tilesToBitmap;
  blobToBitmap: typeof blobToBitmap;
  decodeHeightField: typeof decodeHeightField;
}

const browserDecoders: NodeDecoders = { tilesToBitmap, blobToBitmap, decodeHeightField };

export async function decodeStoredNode(
  n: StoredNode,
  width: number,
  height: number,
  decoders: NodeDecoders = browserDecoders,
): Promise<InitialNode | null> {
  const common = {
    // Keep the stored id: `InitialNode.id` is "preserved on load when
    // present", and without it every layer is minted a fresh UUID on open,
    // so the workspace's remembered `activeLayerId` can never match again.
    id: n.id,
    name: n.name,
    visible: n.visible,
    opacity: n.opacity,
    blendMode: n.blendMode,
    clipped: n.clipped ?? false,
    locked: n.locked ?? false,
    alphaLock: n.alphaLock ?? false,
    metallic: n.metallic,
    inheritAlpha: n.inheritAlpha ?? false,
    ...animMetaOf(n),
    ...panelMetaOf(n),
    ...labelMetaOf(n), ...lookMetaOf(n), ...psdMetaOf(n),
    // Back-compat: old docs stored a single `text`; lift into `texts`.
    texts: n.texts ?? (n.text ? [n.text] : undefined),
    paths: n.paths,
    adjustmentKind: n.adjustmentKind,
    adjustmentParams: n.adjustmentParams,
    filters: n.filters,
    styles: n.styles,
    maskEnabled: n.maskEnabled,
  };
  if (n.children) {
    const children: InitialNode[] = [];
    for (const c of n.children) {
      const decoded = await decodeStoredNode(c, width, height, decoders);
      if (decoded) children.push(decoded);
    }
    return { ...common, children };
  }
  try {
    const maskBitmap = n.maskTiles
      ? ((await decoders.tilesToBitmap(n.maskTiles, width, height).catch(() => null)) ?? undefined)
      : n.maskPng
        ? await decoders.blobToBitmap(n.maskPng).catch(() => undefined)
        : undefined;
    const maskTilePrime = n.maskTiles?.filter(
      (t): t is { key: number; hash: string; png: Blob } => !!t.hash,
    );
    // Adjustment and fill layers carry no pixels — rebuild from the recipe,
    // but keep their mask: the serializer writes it like any layer's.
    if (n.adjustmentKind) return { ...common, maskBitmap, maskTilePrime };
    // Impasto relief (v0.143.0+): decode the packed height PNG so thick-paint
    // lighting is rebuilt into the HeightRenderer on load.
    const heightField = n.heightPng
      ? ((await decoders.decodeHeightField(n.heightPng, width, height)) ?? undefined)
      : undefined;
    // Off-canvas pixels (round 22). A bad chunk loses only them, not the layer.
    const overflow = n.overflow
      ? await decoders.blobToBitmap(n.overflow.png)
          .then((bitmap) => ({ rect: n.overflow!.rect, bitmap, png: n.overflow!.png }))
          .catch(() => undefined)
      : undefined;
    // Tiled form (v0.134.4+): compose the stored tiles into one bitmap and
    // prime the engine's save cache so the first autosave re-encodes nothing.
    if (n.tiles) {
      const bitmap = (await decoders.tilesToBitmap(n.tiles, width, height)) ?? undefined;
      const tilePrime = n.tiles.filter((t): t is { key: number; hash: string; png: Blob } => !!t.hash);
      return { ...common, bitmap, maskBitmap, tilePrime, maskTilePrime, heightField, overflow };
    }
    if (!n.png) return null;
    const bitmap = await decoders.blobToBitmap(n.png);
    return { ...common, bitmap, maskBitmap, heightField, overflow };
  } catch {
    // Corrupt layer blob — skip it rather than refusing to open the doc.
    return null;
  }
}
