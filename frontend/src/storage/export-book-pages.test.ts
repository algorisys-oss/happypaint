import { describe, expect, test } from 'bun:test';
import { comicInfo, exportBookPages, pageNumberName, safeName } from './export-book-pages';
import { readZip } from './brush-import/zip';
import type { StoredDocData, StoredDocMeta, StoredProject } from './document-db';

const project = (ids: string[], rtl = false): StoredProject =>
  ({ id: 'b', name: 'My: Chapter', pageIds: ids, layout: 'pages', readingDirection: rtl ? 'rtl' : 'ltr', startsOn: 'right', createdAt: 0, updatedAt: 0 }) as unknown as StoredProject;
const page = (id: string): { meta: StoredDocMeta; data: StoredDocData } =>
  ({ meta: { id, name: id, width: 600, height: 300, dpi: 300 }, data: { layers: [] } }) as unknown as { meta: StoredDocMeta; data: StoredDocData };
const store = (ids: string[], missing: string[] = [], rtl = false) => ({
  getProject: async () => project(ids, rtl),
  getDocument: async (id: string) => (missing.includes(id) ? null : page(id)),
});
// A "PNG" that just carries the page id, so order can be checked.
const render = async (p: { meta: StoredDocMeta }) => new Blob([new TextEncoder().encode(`png:${p.meta.id}`)]);

describe('book pages export', () => {
  test('page numbers sort and names are file-safe', () => {
    expect(pageNumberName(0, 9)).toBe('001');
    expect(pageNumberName(41, 1200)).toBe('0042');
    expect(safeName('My: Chapter/1')).toBe('My_ Chapter_1');
    expect(safeName('  ')).toBe('book');
  });

  test('ComicInfo marks manga right to left and escapes the title', () => {
    expect(comicInfo('A & B', 3, true)).toContain('<Manga>YesAndRightToLeft</Manga>');
    expect(comicInfo('A & B', 3, false)).toContain('<Title>A &amp; B</Title>');
  });

  test('CBZ: pages in reading order, numbered, with ComicInfo; a missing page is skipped without a gap', async () => {
    const out = (await exportBookPages('b', 'cbz', render, { store: store(['p1', 'p2', 'p3'], ['p2'], true) }))!;
    expect(out.name).toBe('My_ Chapter.cbz');
    expect(out.pages).toBe(2);
    expect(out.skipped).toBe(1);
    const files = readZip(new Uint8Array(await out.blob.arrayBuffer()));
    expect(files.map((f) => f.name)).toEqual(['001.png', '002.png', 'ComicInfo.xml']);
    expect(new TextDecoder().decode(await files[1].data())).toBe('png:p3');
    expect(new TextDecoder().decode(await files[2].data())).toContain('YesAndRightToLeft');
  });

  test('PNG ZIP: book-named pages', async () => {
    const out = (await exportBookPages('b', 'png', render, { store: store(['p1', 'p2']) }))!;
    const files = readZip(new Uint8Array(await out.blob.arrayBuffer()));
    expect(files.map((f) => f.name)).toEqual(['My_ Chapter-001.png', 'My_ Chapter-002.png']);
    expect(out.name).toBe('My_ Chapter-pages.zip');
  });

  test('PDF: one page per book page, sized from the DPI, in order', async () => {
    const decode = async () => ({ rgba: new Uint8ClampedArray(600 * 300 * 4).fill(255), width: 600, height: 300 });
    const seen: number[] = [];
    const out = (await exportBookPages('b', 'pdf', render, { store: store(['p1', 'p2', 'p3']), decode, progress: (i) => seen.push(i) }))!;
    const text = new TextDecoder('latin1').decode(new Uint8Array(await out.blob.arrayBuffer()));
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 3');
    // 600 px at 300 DPI = 2 in = 144 pt.
    expect(text).toContain('/MediaBox [0 0 144 72]');
    expect(seen).toEqual([0, 1, 2]);
    expect(out.name).toBe('My_ Chapter.pdf');
  });

  test('nothing to export: no file', async () => {
    expect(await exportBookPages('b', 'pdf', render, { store: store(['p1'], ['p1']) })).toBeNull();
    expect(await exportBookPages('b', 'cbz', render, { store: store([]) })).toBeNull();
  });
});
