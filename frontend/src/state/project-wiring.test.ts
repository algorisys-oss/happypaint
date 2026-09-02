import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Multi-page books, at the level source can be checked without a browser
 * (docs/manga-spec.md P5b).
 *
 * Every rule pinned here is one that broke in the browser while P5b was being
 * built, and none of them is visible to the type checker: a page silently
 * un-booking itself on the first stroke, a book file written from a page whose
 * save was still in flight, and a page saved under the next page's name. Unit
 * tests cannot reach any of it — IndexedDB, a GPU engine and a router are all
 * involved — but the *shape of the code* that fixes each one can be held still.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, '..', rel), 'utf8');

const DB = read('storage/document-db.ts');
const CANVAS = read('components/canvas/paint-canvas.tsx');
const PAGE_BAR = read('components/page-bar/page-bar.tsx');
const EDITOR = read('routes/editor.tsx');

describe('the book hint survives every save path', () => {
  test('putDocument carries projectId forward when the writer omits it', () => {
    // The autosave builds its meta from the canvas's props, which know nothing
    // about books. Without this the first stroke on a page un-books it: the
    // page bar vanishes and the project quietly loses a page, with no error.
    expect(DB).toMatch(/if \(meta\.projectId === undefined\)/);
    expect(DB).toMatch(/projectId: prev\.projectId/);
  });

  test('an explicit null still clears the hint', () => {
    // "Omitted" and "cleared" must stay distinguishable, or a page can never be
    // taken out of a book.
    expect(DB).toMatch(/meta\.projectId === null/);
  });

  test('the canvas does NOT name projectId itself', () => {
    // The fix belongs at the storage layer precisely so no save path has to
    // remember it — including save paths that do not exist yet.
    expect(CANVAS).not.toContain('projectId');
  });
});

describe('a page is written before it is left', () => {
  test('the page turn flushes saves before navigating', () => {
    const go = PAGE_BAR.slice(PAGE_BAR.indexOf('const go ='), PAGE_BAR.indexOf('const step'));
    expect(go).toContain('await flushSaves()');
    expect(go.indexOf('await flushSaves()')).toBeLessThan(go.indexOf('navigate('));
  });

  test('saving a book flushes first — it reads every page from storage', () => {
    const fn = EDITOR.slice(EDITOR.indexOf('const saveBook'), EDITOR.indexOf('const saveHappyPaint'));
    expect(fn).toContain('await flushSaves()');
    expect(fn.indexOf('await flushSaves()')).toBeLessThan(fn.indexOf('exportBook('));
  });

  test('a book occupies ONE tab — pages replace, never open', () => {
    // Opening a tab per page would evict every other open document after six
    // page turns, and shuffle the strip under the pointer on every one.
    expect(PAGE_BAR).toContain('turnDocumentTab(');
    expect(PAGE_BAR).not.toContain('openDocumentTab(');
  });
});

describe('a save names its own document', () => {
  test('the canvas saves under a name captured while the store still described it', () => {
    // The store switches to the incoming document while the outgoing canvas is
    // still tearing down, so reading it there stamped the page you left with
    // the name of the page you opened.
    expect(CANVAS).toMatch(/let ownName = documentState\.documentName/);
    expect(CANVAS).toMatch(/if \(documentState\.documentId === engine\.documentId\) ownName = n/);
  });

  test('no save path reads the live name directly any more', () => {
    const saves = [...CANVAS.matchAll(/name: documentState\.documentName,/g)];
    expect(saves).toHaveLength(0);
  });
});

describe('the page bar does not hide under the tool dock', () => {
  test('it publishes its height for top-anchored overlays', () => {
    // The floating dock is absolutely positioned from the top of the stage; a
    // second strip of layout above the stage has to push its origin down or the
    // dock lands on the Previous-page button, which is exactly what it did.
    expect(PAGE_BAR).toContain('--page-bar-h');
    expect(read('styles/global.css')).toMatch(/var\(--page-bar-h, 0px\)/);
  });
});
