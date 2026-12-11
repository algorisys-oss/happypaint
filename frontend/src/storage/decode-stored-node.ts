import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import { lookMetaOf } from '../engine/look-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import type { InitialNode } from '../engine/paint-engine';
import { psdMetaOf } from '../engine/psd-meta';
import { decodeHeightField } from '../engine/wet/height-codec';
import { blobToBitmap } from './decode-image';
import type { StoredNode } from './document-db';
import { tilesToBitmap, tilesToTileBitmaps, tileUpload } from './tile-pixels';
import { decodeFloatTile } from './tile-float';
import { forEachPooled } from './tile-decode';
import { composeHeightTiles } from './height-tiles';
import { OVERFLOW_TILE, type StoredOverflow } from '../engine/layer-overflow';

/**
 * decode-stored-node — turn one stored (IndexedDB) layer-tree node back into
 * the engine's `InitialNode`, decoding its pixels, mask, relief and off-canvas
 * chunk. Used when a drawing opens; `.happypaint` imports land here too, since
 * they are converted to stored form first.
 */

/** The image decoders, injectable so tests can run without a DOM. */
export interface NodeDecoders {
  tilesToBitmap: typeof tilesToBitmap;
  /** Per-tile bitmaps instead of one full-canvas bitmap (v0.215.11). When
   *  absent (or switched off) the composed path is used. */
  tilesToTileBitmaps?: typeof tilesToTileBitmaps;
  blobToBitmap: typeof blobToBitmap;
  decodeHeightField: typeof decodeHeightField;
  decodeFloatTile: typeof decodeFloatTile;
}

const browserDecoders: NodeDecoders = { tilesToBitmap, tilesToTileBitmaps, blobToBitmap, decodeHeightField, decodeFloatTile };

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
    vectorTree: n.vectorTree,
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
  // Per tile when the decoder offers it: memory follows painted area, not
  // canvas size (v0.215.11). Pixels are identical to the composed path.
  const perTile = tileUpload.enabled ? decoders.tilesToTileBitmaps : undefined;
  const maskBitmapTiles =
    n.maskTiles && perTile
      ? await perTile(n.maskTiles, width, height, () => damaged('mask')).catch(() => {
          damaged('mask');
          return undefined;
        })
      : undefined;
  const maskBitmap = n.maskTiles
    ? perTile
      ? undefined
      : ((await decoders.tilesToBitmap(n.maskTiles, width, height, () => damaged('mask')).catch(() => {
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
  if (n.adjustmentKind) return { ...common, maskBitmap, maskBitmapTiles, maskTilePrime };
  // Impasto relief (v0.143.0+): decode the packed height PNG so thick-paint
  // lighting is rebuilt into the HeightRenderer on load.
  let heightField: Float32Array | undefined;
  if (n.heightTiles && n.heightTiles.length > 0) {
    // Tiled relief (v0.208.0+): one bad tile stays flat, the rest come back.
    let bad = false;
    heightField = await composeHeightTiles(n.heightTiles, width, height, decoders.decodeHeightField, () => (bad = true));
    if (bad) damaged('relief');
  } else if (n.heightPng) {
    heightField = (await decoders.decodeHeightField(n.heightPng, width, height).catch(() => null)) ?? undefined;
    if (!heightField) damaged('relief');
  }
  // Off-canvas pixels (round 22). A bad chunk loses only them, not the layer.
  const overflow = n.overflow ? await decodeOverflow(n.overflow, decoders, () => damaged('off-canvas')) : undefined;
  // Tiled form (v0.134.4+): compose the stored tiles into one bitmap and
  // prime the engine's save cache so the first autosave re-encodes nothing.
  if (n.tiles) {
    // 8-bit tiles compose into the bitmap; float tiles (review F07) are
    // decoded to their exact samples and uploaded over it. A layer may hold
    // both: an unchanged tile keeps the encoding it was saved in.
    const pngTiles = n.tiles.filter((t) => !t.fmt);
    const bitmapTiles =
      pngTiles.length > 0 && perTile
        ? await perTile(pngTiles, width, height, () => damaged('pixels')).catch(() => {
            damaged('pixels');
            return undefined;
          })
        : undefined;
    const bitmap =
      pngTiles.length === 0 || perTile
        ? undefined
        : ((await decoders.tilesToBitmap(pngTiles, width, height, () => damaged('pixels')).catch(() => {
            damaged('pixels');
            return null;
          })) ?? undefined);
    const floatTiles = await decodeFloatTiles(n.tiles.filter((t) => t.fmt), decoders, () => damaged('pixels'));
    const tilePrime = n.tiles.filter((t): t is { key: number; hash: string; png: Blob; fmt?: 'f16' | 'f32' } => !!t.hash);
    return { ...common, bitmap, bitmapTiles, floatTiles, maskBitmap, maskBitmapTiles, tilePrime, maskTilePrime, heightField, overflow };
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

/**
 * Decode float tiles through the bounded pool (review F13); one that won't
 * decode costs only itself. f16 tiles stay as half bits — half the memory
 * while the layer waits for its upload, and what a half texture takes.
 */
async function decodeFloatTiles(
  tiles: Array<{ key: number; png: Blob }>,
  decoders: NodeDecoders,
  onFailed: () => void,
): Promise<Array<{ key: number; pixels: Float32Array | Uint16Array }> | undefined> {
  if (tiles.length === 0) return undefined;
  const out: Array<{ key: number; pixels: Float32Array | Uint16Array }> = [];
  await forEachPooled(
    tiles,
    (t) => decoders.decodeFloatTile(t.png, { halves: true }),
    (t, r) => out.push({ key: t.key, pixels: r.pixels }),
    () => onFailed(),
  );
  return out.sort((a, b) => a.key - b.key);
}

/**
 * Decode stored off-canvas pixels. The tiled form (R7) decodes tile by tile;
 * a bad tile is blank and reported, the others come back. The single-image
 * form (files up to v0.241.28) is all or nothing. `stored` is handed on only
 * when every tile decoded, so the engine never re-saves a blanked tile's
 * original bytes as if they were still its pixels.
 */
async function decodeOverflow(
  ov: StoredOverflow,
  decoders: NodeDecoders,
  damaged: () => void,
): Promise<NonNullable<InitialNode['overflow']> | undefined> {
  const T = OVERFLOW_TILE;
  if (ov.tiles) {
    const tiles: NonNullable<NonNullable<InitialNode['overflow']>['tiles']> = [];
    let bad = false;
    const fmt = ov.fmt;
    await forEachPooled(
      ov.tiles,
      async (t) => {
        if (fmt) {
          const d = await decoders.decodeFloatTile(t.png);
          if (d.width !== T || d.height !== T) throw new Error('overflow tile size mismatch');
          return { x: t.x, y: t.y, pixels: d.pixels };
        }
        const bitmap = await decoders.blobToBitmap(t.png);
        if (bitmap.width !== T || bitmap.height !== T) throw new Error('overflow tile size mismatch');
        return { x: t.x, y: t.y, bitmap };
      },
      (_t, tile) => tiles.push(tile),
      () => (bad = true),
    );
    if (bad) damaged();
    if (!tiles.length) return undefined;
    return { rect: ov.rect, tiles, ...(bad ? {} : { stored: ov.tiles }), ...(ov.fmt ? { fmt: ov.fmt } : {}) };
  }
  if (!ov.png) return undefined;
  const png = ov.png;
  try {
    if (ov.fmt) {
      // Exact float samples (review F07).
      const t = await decoders.decodeFloatTile(png);
      if (t.width !== ov.rect.width || t.height !== ov.rect.height) throw new Error('overflow size mismatch');
      return { rect: ov.rect, pixels: t.pixels, fmt: ov.fmt };
    }
    return { rect: ov.rect, bitmap: await decoders.blobToBitmap(png) };
  } catch {
    damaged();
    return undefined;
  }
}
