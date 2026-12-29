/**
 * pdf-writer — a minimal PDF 1.4 writer: one page per image, each image
 * filling its page. Used by artboard export (one page per artboard).
 *
 * Each image is stored as 8-bit RGB, Flate-compressed (lossless). Pages are
 * opaque, as on paper, so callers flatten transparency onto white first.
 * The page size is in points (1/72 in): `widthPt = px / dpi × 72`.
 *
 * The file is built as byte chunks with the cross-reference table computed
 * from the real byte offsets, which is what a reader checks first.
 */

export interface PdfPage {
  /** RGBA pixels (alpha is ignored — flatten onto white first). */
  rgba: Uint8ClampedArray;
  /** Pixel size of the image. */
  width: number;
  height: number;
  /** Page size in points. */
  widthPt: number;
  heightPt: number;
}

/** zlib-wrapped deflate (what /FlateDecode expects). */
async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** RGBA → packed RGB. */
export function rgbaToRgb(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 3);
  for (let i = 0, o = 0, n = width * height * 4; i < n; i += 4, o += 3) {
    out[o] = rgba[i];
    out[o + 1] = rgba[i + 1];
    out[o + 2] = rgba[i + 2];
  }
  return out;
}

const num = (v: number): string => (Math.round(v * 1000) / 1000).toString();

/** A page whose image is already compressed: what a long book keeps in memory
 *  instead of every page's pixels (storage/export-book-pages.ts). */
export interface EncodedPdfPage {
  /** zlib-deflated packed RGB. */
  data: Uint8Array;
  width: number;
  height: number;
  widthPt: number;
  heightPt: number;
}

/** Compress one page's pixels now, so they can be dropped. */
export async function encodePdfPage(p: PdfPage): Promise<EncodedPdfPage> {
  return { data: await deflate(rgbaToRgb(p.rgba, p.width, p.height)), width: p.width, height: p.height, widthPt: p.widthPt, heightPt: p.heightPt };
}

/** Build the PDF. `title` goes in the document info. */
export async function buildPdf(pages: PdfPage[], title = 'happypaint'): Promise<Uint8Array> {
  if (!pages.length) throw new Error('A PDF needs at least one page');
  const encoded: EncodedPdfPage[] = [];
  for (const p of pages) encoded.push(await encodePdfPage(p));
  return assemblePdf(encoded, title);
}

/** Build the PDF from already-compressed pages. */
export function assemblePdf(pages: EncodedPdfPage[], title = 'happypaint'): Uint8Array {
  if (!pages.length) throw new Error('A PDF needs at least one page');
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = []; // offsets[objectNumber]
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    chunks.push(bytes);
    length += bytes.length;
  };
  const begin = (n: number) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
  };

  // Objects: 1 catalog, 2 pages, 3 info, then per page: page, contents, image.
  const pageObj = (i: number) => 4 + i * 3;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  begin(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  begin(3);
  const safeTitle = title.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');
  push(`<< /Title (${safeTitle}) /Producer (happypaint) >>\nendobj\n`);

  for (const [i, p] of pages.entries()) {
    const n = pageObj(i);
    const w = num(p.widthPt);
    const h = num(p.heightPt);
    begin(n);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /XObject << /Im${i} ${n + 2} 0 R >> >> >>\nendobj\n`);
    const content = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /Im${i} Do Q\n`);
    begin(n + 1);
    push(`<< /Length ${content.length} >>\nstream\n`);
    push(content);
    push('\nendstream\nendobj\n');
    const data = p.data;
    begin(n + 2);
    push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`);
    push(data);
    push('\nendstream\nendobj\n');
  }

  const count = 4 + pages.length * 3; // objects 0..count-1
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let k = 1; k < count; k++) push(`${String(offsets[k]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
