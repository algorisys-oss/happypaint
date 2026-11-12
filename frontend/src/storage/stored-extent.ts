/**
 * How far a stored document's tiles actually reach — the rescue for drawings
 * saved with the wrong size (artist report, 2026-09-29: "opening my artwork
 * cropped it").
 *
 * Up to v0.185.0 a drawing's last save could record ANOTHER drawing's width
 * and height (see `PaintEngine.width`), while its tiles still held the whole
 * picture. The editor rebuilds the canvas at the recorded size and drops every
 * tile past it, so the art came back cropped — and the next save made that
 * permanent. A tile key is `(tx << 16) | ty`, independent of the width, so
 * the lost tiles are still addressable: measure how far they reach and open
 * the canvas big enough to hold them.
 */
import { TILE_SIZE } from '../engine/history/tile-grid';
import { floatTileSize } from './tile-float';

type TileRef = { key: number; png: Blob; fmt?: string };
interface NodeWithTiles {
  tiles?: TileRef[];
  maskTiles?: TileRef[];
  children?: NodeWithTiles[];
}

/** A PNG's pixel size, from its IHDR chunk (bytes 16–23), without decoding it.
 *  Null when the blob isn't a PNG. */
export async function pngSize(png: Blob): Promise<{ width: number; height: number } | null> {
  const head = new Uint8Array(await png.slice(0, 24).arrayBuffer());
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (head.length < 24 || sig.some((b, i) => head[i] !== b)) return null;
  const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

/**
 * The right and bottom edge (doc px) of the furthest stored tile across every
 * layer and mask, groups included; 0×0 for a document with no tiles. Only the
 * tiles on the furthest column/row are read (for their exact edge size), so
 * this costs a few header reads, not a decode.
 */
export async function storedTileExtent(nodes: NodeWithTiles[]): Promise<{ width: number; height: number }> {
  const all: TileRef[] = [];
  const walk = (list: NodeWithTiles[]) => {
    for (const n of list) {
      if (n.tiles) all.push(...n.tiles);
      if (n.maskTiles) all.push(...n.maskTiles);
      if (n.children) walk(n.children);
    }
  };
  walk(nodes);
  if (!all.length) return { width: 0, height: 0 };
  const maxTx = Math.max(...all.map((t) => t.key >>> 16));
  const maxTy = Math.max(...all.map((t) => t.key & 0xffff));
  const edge = all.filter((t) => t.key >>> 16 === maxTx || (t.key & 0xffff) === maxTy);
  // All at once: each header read of a tile stored in IndexedDB is a round trip
  // to the storage process, and one at a time a 30-layer 2048² drawing's 450
  // edge tiles held its open for over 20 s (2026-10-10).
  const sizes = await Promise.all(edge.map((t) => (t.fmt ? floatTileSize(t.png) : pngSize(t.png)).catch(() => null)));
  let width = 0;
  let height = 0;
  edge.forEach((t, i) => {
    const tx = t.key >>> 16;
    const ty = t.key & 0xffff;
    // An unreadable header: assume a full tile rather than under-size the canvas.
    const w = sizes[i]?.width ?? TILE_SIZE;
    const h = sizes[i]?.height ?? TILE_SIZE;
    if (tx === maxTx) width = Math.max(width, tx * TILE_SIZE + w);
    if (ty === maxTy) height = Math.max(height, ty * TILE_SIZE + h);
  });
  return { width, height };
}
