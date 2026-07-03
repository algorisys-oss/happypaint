/**
 * Procreate `.brush` / `.brushset` parser (Phase 1 of
 * docs/brush-import-spec.md). Both are zips: a `.brush` holds `Brush.archive`
 * (NSKeyedArchiver binary plist) + `Shape.png` (tip) + `Grain.png` (texture);
 * a `.brushset` is a zip of `.brush` folders (plus thumbnails/metadata we
 * ignore). Phase 1 extracts the shape, grain, and display name — parameter
 * mapping from the archive keys (`paintSize`, `plotSpacing`, …) is Phase 2.
 */

import { archiveRoot, derefArchive, parseBplist } from './bplist';
import { readZip } from './zip';

export interface ProcreateBrush {
  name: string;
  /** `Shape.png` bytes — white shape on black/transparent = paint. */
  shapePng?: Uint8Array;
  /** `Grain.png` bytes — grayscale texture. */
  grainPng?: Uint8Array;
  /** The archive's root object with UIDs resolved one level (Phase 2
   *  parameter mapping reads scalar fields like `paintSize` from this). */
  params?: Record<string, unknown>;
}

/** The archive's root dict with scalar UIDs resolved, or null. */
function archiveParams(archiveBytes: Uint8Array): Record<string, unknown> | null {
  try {
    const plist = parseBplist(archiveBytes);
    const root = archiveRoot(plist);
    if (!root) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(root)) out[k] = derefArchive(plist, v);
    return out;
  } catch {
    return null;
  }
}

/** Parse `.brush`/`.brushset` bytes into brushes (throws if not a zip). */
export async function parseProcreateFile(bytes: Uint8Array, filename: string): Promise<ProcreateBrush[]> {
  const entries = readZip(bytes);

  // Group entries by folder: a single .brush has its files at the root (key
  // ''); a .brushset has one folder per brush. QuickLook/ and loose metadata
  // never form a valid group (no Shape.png/Brush.archive), so they drop out.
  const groups = new Map<string, Map<string, () => Promise<Uint8Array>>>();
  for (const e of entries) {
    const slash = e.name.lastIndexOf('/');
    const dir = slash < 0 ? '' : e.name.slice(0, slash);
    const base = e.name.slice(slash + 1);
    if (!groups.has(dir)) groups.set(dir, new Map());
    groups.get(dir)!.set(base, e.data);
  }

  const fallbackName = filename.replace(/\.[a-z0-9]+$/i, '') || 'Imported brush';
  const brushes: ProcreateBrush[] = [];
  for (const [dir, files] of groups) {
    const shape = files.get('Shape.png');
    const archive = files.get('Brush.archive');
    if (!shape && !archive) continue; // thumbnails / signature / metadata folder
    const grain = files.get('Grain.png');

    let params: Record<string, unknown> | null = null;
    if (archive) {
      try {
        params = archiveParams(await archive());
      } catch {
        params = null;
      }
    }
    const name = typeof params?.['name'] === 'string' ? (params['name'] as string).trim() : '';
    // Folder names in brushsets are UUIDs — only use one that reads like a name.
    const dirLeaf = dir.split('/').pop() ?? '';
    const dirName = /^[0-9a-f-]{32,}$/i.test(dirLeaf) ? '' : dirLeaf.replace(/\.brush$/i, '');
    brushes.push({
      name: name || dirName || fallbackName,
      shapePng: shape ? await shape() : undefined,
      grainPng: grain ? await grain() : undefined,
      params: params ?? undefined,
    });
  }
  return brushes;
}
