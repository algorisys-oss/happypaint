import { getDocument, getProject, type StoredDocData, type StoredDocMeta, type StoredProject } from './document-db';
import { encodeHappyPaint } from './happypaint-file';
import { encodeBook, pageFileName } from './happypaint-book';
import { storedNodeToFile } from './stored-to-file';

/**
 * export-book — pack an open book into one `.happypaint-book`
 * (docs/manga-spec.md P5).
 *
 * Every page is encoded **straight from storage**, not from an engine: only one
 * page is resident in GPU memory at a time, and building an engine per page to
 * save a chapter would cost seconds per page and gigabytes of texture. The
 * stored tiles are already exactly what the file format writes.
 *
 * A missing page is skipped rather than fatal — a book whose page was deleted
 * in another tab should still save the pages that remain, and the manifest then
 * describes what the file actually contains.
 */
export async function exportBook(
  projectId: string,
  appVersion: string,
  /**
   * Each page's full-size picture (R4), or omitted for none. Pages are not in
   * an engine here, so the caller renders them (storage/drawing-picture.ts
   * `renderStoredPicture`); kept out of this module so it stays engine-free.
   */
  picture?: (page: { meta: StoredDocMeta; data: StoredDocData }, index: number, of: number) => Promise<Blob | null>,
): Promise<{ blob: Blob; name: string; pages: number; missing: number } | null> {
  const project = await getProject(projectId);
  if (!project) return null;

  const blobs: Blob[] = [];
  const entries: { file: string; name: string }[] = [];
  let missing = 0;

  for (let i = 0; i < project.pageIds.length; i++) {
    const stored = await getDocument(project.pageIds[i]);
    if (!stored) {
      missing++;
      continue;
    }
    const { meta, data } = stored;
    const nodes = data.layers.map((n) => storedNodeToFile(n, meta.width, meta.height));
    const page = await encodeHappyPaint(
      {
        id: meta.id,
        name: meta.name,
        width: meta.width,
        height: meta.height,
        dpi: meta.dpi,
        depth: meta.depth,
        colorSpace: meta.colorSpace,
        paper: meta.paper,
        wetModel: meta.wetModel,
        pigmentModel: meta.pigmentModel,
        addModel: meta.addModel,
        animation: meta.animation,
        guides: meta.guides,
        savedSelections: meta.savedSelections,
        artboards: meta.artboards,
        symbols: meta.symbols,
        swatches: meta.swatches,
        artBrushes: meta.artBrushes,
        fillPatterns: meta.fillPatterns,
        brushAssets: meta.brushAssets,
        fontLinks: meta.fontLinks,
        embedFonts: meta.embedFonts,
        psd: meta.psd ?? undefined,
        createdWith: meta.createdWith ?? undefined,
        updatedAt: meta.updatedAt,
      },
      nodes,
      meta.thumbnail,
      appVersion,
      picture ? await picture(stored, i, project.pageIds.length) : null,
    );
    // The index is the position IN THE FILE, so skipping a missing page leaves
    // no gap in the numbering of what was actually written.
    entries.push({ file: pageFileName(entries.length, meta.name), name: meta.name });
    blobs.push(page);
  }

  const blob = await encodeBook(
    {
      name: project.name,
      layout: project.layout,
      readingDirection: project.readingDirection,
      startsOn: project.startsOn,
      pages: entries,
      appVersion,
    },
    blobs,
  );
  return { blob, name: `${project.name || 'book'}.happypaint-book`, pages: blobs.length, missing };
}

export type { StoredProject };
