import { putDocument, saveProject, setDocumentProject, type StoredProject } from './document-db';

/**
 * project-pages — creating the documents a book is made of
 * (docs/manga-spec.md P5).
 *
 * One place, because a page is created from three different directions (new
 * book, add page, insert after) and every one of them has to produce a document
 * matching the book's spec exactly. A page that quietly differs in depth or
 * colour space composites differently from its neighbours with nothing on
 * screen to say why — the same registration tax `panel-meta.ts` and
 * `object-specs.ts` exist to pay.
 */

/** Create one page document from a book's spec and stamp it with the book id. */
export async function createProjectPage(
  project: Pick<StoredProject, 'id' | 'pageSpec'>,
  pageNumber: number,
): Promise<string> {
  const id = crypto.randomUUID();
  const spec = project.pageSpec;
  await putDocument(
    {
      id,
      name: `Page ${pageNumber}`,
      width: spec.width,
      height: spec.height,
      dpi: spec.dpi,
      depth: spec.depth,
      colorSpace: spec.colorSpace,
      paper: spec.paper,
      wetModel: spec.wetModel,
      pigmentModel: spec.pigmentModel,
      addModel: spec.addModel,
      background: spec.background,
      projectId: project.id,
      updatedAt: Date.now(),
      thumbnail: null,
    },
    { id, layers: [] },
  );
  return id;
}

/**
 * Create a book with its first page, and return both.
 *
 * The page is created before the project is written, so a book never exists
 * with a `pageIds` entry pointing at a document that was never stored — an
 * empty book is recoverable, a book referencing a ghost page is not.
 */
export async function createBook(
  name: string,
  pageSpec: StoredProject['pageSpec'],
  opts: {
    layout?: StoredProject['layout'];
    readingDirection?: StoredProject['readingDirection'];
    startsOn?: StoredProject['startsOn'];
  } = {},
): Promise<{ project: StoredProject; firstPageId: string }> {
  const id = crypto.randomUUID();
  const firstPageId = await createProjectPage({ id, pageSpec }, 1);
  const project: StoredProject = {
    id,
    name,
    layout: opts.layout ?? 'pages',
    pageIds: [firstPageId],
    pageSpec,
    readingDirection: opts.readingDirection ?? 'ltr',
    startsOn: opts.startsOn ?? 'right',
    updatedAt: Date.now(),
  };
  await saveProject(project);
  await setDocumentProject(firstPageId, id);
  return { project, firstPageId };
}
