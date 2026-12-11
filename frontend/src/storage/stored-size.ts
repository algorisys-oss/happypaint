import type { StoredDocData, StoredDocMeta, StoredNode } from './document-db';

/**
 * stored-size — how many bytes a stored drawing's blobs take (review F25).
 *
 * The logical payload: every blob the record holds — layer tiles (8-bit or
 * float), masks, relief, off-canvas pixels, PSD layer records, the reference
 * image, the PSD file shell and the thumbnail — legacy whole-layer PNGs too.
 * A blob that appears twice (deduplicated tiles share one) is counted once.
 * Metadata JSON is small and not counted. It used to count only the legacy
 * `png` field, so a tiled drawing reported roughly its thumbnail's size.
 */
export function storedBlobBytes(meta: Pick<StoredDocMeta, 'thumbnail' | 'psd'>, data: Pick<StoredDocData, 'layers' | 'reference'>): number {
  const seen = new Set<Blob>();
  let bytes = 0;
  const add = (b: Blob | null | undefined) => {
    if (!b || seen.has(b)) return;
    seen.add(b);
    bytes += b.size;
  };
  const addTiles = (tiles: Array<{ png: Blob }> | undefined) => tiles?.forEach((t) => add(t.png));
  const walk = (nodes: StoredNode[]) => {
    for (const n of nodes) {
      add(n.png);
      addTiles(n.tiles);
      add(n.maskPng);
      addTiles(n.maskTiles);
      add(n.heightPng);
      addTiles(n.heightTiles);
      add(n.overflow?.png);
      addTiles(n.overflow?.tiles);
      add(n.psd?.raw);
      if (n.children) walk(n.children);
    }
  };
  add(meta.thumbnail);
  add(meta.psd?.shell);
  add(data.reference?.png);
  walk(data.layers);
  return bytes;
}
