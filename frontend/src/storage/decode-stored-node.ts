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

/** Which part of a layer could not be decoded. */
export type DamagedPart = 'pixels' | 'mask' | 'relief' | 'off-canvas';

/**
 * Reported once per layer and part that would not decode. The layer itself is
 * always kept — dropping it is what made a bad tile delete a whole layer,
 * permanently, on the next save (review F03, 2026-11-11).
 */
export type OnDecodeDamage = (d: { id: string; name: string; part: DamagedPart }) => void;

export async function decodeStoredNode(
  n: StoredNode,
  width: number,
  height: number,
  decoders: NodeDecoders = browserDecoders,
  onDamage?: OnDecodeDamage,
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
      const decoded = await decodeStoredNode(c, width, height, decoders, onDamage);
      if (decoded) children.push(decoded);
    }
    return { ...common, children };
  }
  try {
    return await decodeLeaf(n, width, height, decoders, common, onDamage);
  } catch {
    // Something the per-part guards didn't foresee. Still keep the layer.
    onDamage?.({ id: n.id, name: n.name, part: 'pixels' });
    return common;
  }
}

async function decodeLeaf(
  n: StoredNode,
  width: number,
  height: number,
  decoders: NodeDecoders,
  common: InitialNode,
  onDamage?: OnDecodeDamage,
): Promise<InitialNode | null> {
  const reported = new Set<DamagedPart>();
  const damaged = (part: DamagedPart) => {
    if (reported.has(part)) return;
    reported.add(part);
    onDamage?.({ id: n.id, name: n.name, part });
  };
  const maskBitmap = n.maskTiles
    ? ((await decoders.tilesToBitmap(n.maskTiles, width, height, () => damaged('mask')).catch(() => {
        damaged('mask');
        return null;
      })) ?? undefined)
    : n.maskPng
      ? await decoders.blobToBitmap(n.maskPng).catch(() => {
          damaged('mask');
          return undefined;
        })
      : undefined;
  const maskTilePrime = n.maskTiles?.filter(
    (t): t is { key: number; hash: string; png: Blob } => !!t.hash,
  );
  // Adjustment and fill layers carry no pixels — rebuild from the recipe,
  // but keep their mask: the serializer writes it like any layer's.
  if (n.adjustmentKind) return { ...common, maskBitmap, maskTilePrime };
  // Impasto relief (v0.143.0+): decode the packed height PNG so thick-paint
  // lighting is rebuilt into the HeightRenderer on load.
  let heightField: Float32Array | undefined;
  if (n.heightPng) {
    heightField = (await decoders.decodeHeightField(n.heightPng, width, height).catch(() => null)) ?? undefined;
    if (!heightField) damaged('relief');
  }
  // Off-canvas pixels (round 22). A bad chunk loses only them, not the layer.
  const overflow = n.overflow
    ? await decoders.blobToBitmap(n.overflow.png)
        .then((bitmap) => ({ rect: n.overflow!.rect, bitmap, png: n.overflow!.png }))
        .catch(() => {
          damaged('off-canvas');
          return undefined;
        })
    : undefined;
  // Tiled form (v0.134.4+): compose the stored tiles into one bitmap and
  // prime the engine's save cache so the first autosave re-encodes nothing.
  if (n.tiles) {
    const bitmap =
      (await decoders.tilesToBitmap(n.tiles, width, height, () => damaged('pixels')).catch(() => {
        damaged('pixels');
        return null;
      })) ?? undefined;
    const tilePrime = n.tiles.filter((t): t is { key: number; hash: string; png: Blob } => !!t.hash);
    return { ...common, bitmap, maskBitmap, tilePrime, maskTilePrime, heightField, overflow };
  }
  if (!n.png) return null;
  // A whole-layer PNG (older storage) that won't decode: keep the layer, empty,
  // so its name, mask, text and place in the stack survive.
  const bitmap = await decoders.blobToBitmap(n.png).catch(() => {
    damaged('pixels');
    return undefined;
  });
  return { ...common, bitmap, maskBitmap, heightField, overflow };
}
