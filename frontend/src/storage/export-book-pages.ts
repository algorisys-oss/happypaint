import { DEFAULT_DPI, getProject, getDocument, type StoredDocData, type StoredDocMeta, type StoredProject } from './document-db';
import { writeZip } from './brush-import/zip';
import { assemblePdf, encodePdfPage, type EncodedPdfPage } from '../utils/pdf-writer';

/**
 * export-book-pages — a book's pages as something any reader opens: one PDF,
 * a comic archive (CBZ) or a ZIP of numbered PNGs. The `.happypaint-book`
 * (export-book.ts) keeps the layers; this keeps only the pictures.
 *
 * Pages are rendered ONE AT A TIME from storage by the caller's `render`
 * (storage/drawing-picture.ts `renderStoredPicture`, a hidden engine disposed
 * after each page), and each page's pixels are dropped as soon as they are
 * compressed. A 40-page A4 chapter at 600 DPI is ~5.5 GB of RGBA; only one
 * page of it is ever in memory.
 *
 * Kept free of the engine so it can be tested with a fake `render`.
 */

export type BookPagesFormat = 'pdf' | 'cbz' | 'png';

export interface BookPagesResult {
  blob: Blob;
  /** File name, extension included. */
  name: string;
  pages: number;
  /** Pages that could not be found or rendered, left out. */
  skipped: number;
}

/** `001`, `002`… wide enough for the page count, so readers sort them right. */
export function pageNumberName(i: number, total: number): string {
  return String(i + 1).padStart(Math.max(3, String(total).length), '0');
}

/** File-name-safe text. */
export function safeName(s: string, fallback = 'book'): string {
  const t = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return t || fallback;
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);

/** ComicInfo.xml (the de facto CBZ metadata): title, page count, and manga's
 *  right-to-left reading so readers turn pages the right way. */
export function comicInfo(title: string, pages: number, rtl: boolean): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <Title>${xml(title)}</Title>
  <PageCount>${pages}</PageCount>
  <Manga>${rtl ? 'YesAndRightToLeft' : 'No'}</Manga>
  <Notes>Made with HappyPaint</Notes>
</ComicInfo>
`;
}

/** A PNG as RGBA flattened onto white (a PDF page is paper). */
async function pngToWhiteRgba(png: Blob): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const bmp = await createImageBitmap(png);
  try {
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0);
    return { rgba: ctx.getImageData(0, 0, bmp.width, bmp.height).data, width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}

export async function exportBookPages(
  projectId: string,
  format: BookPagesFormat,
  render: (page: { meta: StoredDocMeta; data: StoredDocData }) => Promise<Blob | null>,
  opts: {
    progress?: (i: number, of: number) => void;
    /** Decode for PDF pages; replaceable in tests (no canvas in bun). */
    decode?: (png: Blob) => Promise<{ rgba: Uint8ClampedArray; width: number; height: number }>;
    /** Storage; replaceable in tests. */
    store?: {
      getProject: (id: string) => Promise<StoredProject | null>;
      getDocument: (id: string) => Promise<{ meta: StoredDocMeta; data: StoredDocData } | null>;
    };
  } = {},
): Promise<BookPagesResult | null> {
  const { progress, decode = pngToWhiteRgba, store = { getProject, getDocument } } = opts;
  const project = await store.getProject(projectId);
  if (!project || !project.pageIds.length) return null;
  const total = project.pageIds.length;
  const title = project.name || 'Book';
  const base = safeName(title);
  let skipped = 0;
  const files: { name: string; data: Uint8Array }[] = [];
  const pdfPages: EncodedPdfPage[] = [];
  let bytes = 0;

  for (let i = 0; i < total; i++) {
    progress?.(i, total);
    const stored = await store.getDocument(project.pageIds[i]);
    const png = stored ? await render(stored) : null;
    if (!stored || !png) {
      skipped++;
      continue;
    }
    if (format === 'pdf') {
      const px = await decode(png);
      const dpi = stored.meta.dpi || DEFAULT_DPI;
      const page = await encodePdfPage({ ...px, widthPt: (px.width / dpi) * 72, heightPt: (px.height / dpi) * 72 });
      pdfPages.push(page);
      bytes += page.data.length;
    } else {
      const data = new Uint8Array(await png.arrayBuffer());
      // Numbered in the order written, so a skipped page leaves no gap.
      files.push({ name: `${format === 'png' ? `${base}-` : ''}${pageNumberName(files.length, total)}.png`, data });
      bytes += data.length;
    }
    // A ZIP without zip64 (and a PDF with 10-digit offsets) stops at 4 GB.
    if (bytes > 4_000_000_000) throw new BookTooLargeError();
  }

  const n = format === 'pdf' ? pdfPages.length : files.length;
  if (!n) return null;
  if (format === 'pdf') {
    const pdf = assemblePdf(pdfPages, title);
    return { blob: new Blob([pdf as BlobPart], { type: 'application/pdf' }), name: `${base}.pdf`, pages: n, skipped };
  }
  if (format === 'cbz') files.push({ name: 'ComicInfo.xml', data: new TextEncoder().encode(comicInfo(title, n, project.readingDirection === 'rtl')) });
  const zip = writeZip(files);
  return {
    blob: new Blob([zip], { type: format === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/zip' }),
    name: `${base}${format === 'cbz' ? '.cbz' : '-pages.zip'}`,
    pages: n,
    skipped,
  };
}

export class BookTooLargeError extends Error {
  constructor() {
    super('The book is over 4 GB as pictures');
  }
}
