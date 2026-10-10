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
const PROJECT_STORE = read('state/project-store.ts');

describe('the book hint survives every save path', () => {
  test('putDocument carries projectId forward when the writer omits it', () => {
    // The autosave builds its meta from the canvas's props, which know nothing
    // about books. Without this the first stroke on a page un-books it: the
    // page bar vanishes and the project quietly loses a page, with no error.
    expect(DB).toMatch(/meta\.projectId === undefined && prev\?\.projectId/);
    expect(DB).toMatch(/projectId: prev\.projectId/);
  });

  test("a PSD-born document's file shell rides the same rule", () => {
    // Autosave knows nothing about PSD either; losing the shell would make the
    // next PSD export drop the file's mode, depth and resources.
    expect(DB).toMatch(/meta\.psd === undefined && prev\?\.psd/);
    expect(DB).toMatch(/meta\.psd === null/);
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

/**
 * Reordering pages by dragging, and the spread grouping the strip shows
 * (v0.176.1). Both are pure-model rules underneath — `movePage` and `spreads`
 * are already tested in project.test.ts — so what is pinned here is the wiring
 * that would silently misuse them.
 */
describe('drag to reorder pages', () => {
  test('a drag reorders in memory and persists once, on release', () => {
    // Persisting per crossing would be a storage write for every page you slide
    // past, recording orders nobody asked to keep.
    expect(PROJECT_STORE).toContain('export function reorderPageLive');
    const live = PROJECT_STORE.slice(
      PROJECT_STORE.indexOf('export function reorderPageLive'),
      PROJECT_STORE.length,
    ).slice(0, 400);
    expect(live).not.toContain('persist(');
    expect(PAGE_BAR).toContain('reorderPageLive(');
    expect(PAGE_BAR).toContain('void persist()');
  });

  test('the drop index is computed against the list WITHOUT the dragged page', () => {
    // What `movePage` documents it wants. Measured against the original list,
    // every rightward move lands one short.
    expect(PAGE_BAR).toMatch(/pageIds\.filter\(\(x\) => x !== fromId\)\.indexOf\(over\)/);
  });

  test('a tap still turns the page; only a real drag reorders', () => {
    expect(PAGE_BAR).toMatch(/Math\.abs\(e\.clientX - startX\) <= 6/);
    expect(PAGE_BAR).toMatch(/if \(!wasDragging\) void go\(id\)/);
  });

  test('the page buttons claim the touch gesture', () => {
    // Without this a touch drag scrolls the strip instead of reordering, which
    // is the one gesture the numbers exist for.
    expect(read('components/page-bar/page-bar.css')).toMatch(
      /\.page-bar__page \{[^}]*touch-action: none/,
    );
  });
});

describe('the strip shows the book\'s spreads', () => {
  test('grouping comes from the model, not from counting by twos', () => {
    // `startsOn: 'right'` makes page one stand alone, so pairs start at page 2 —
    // an every-other-page rule would group the whole book off by one.
    expect(PAGE_BAR).toContain('spreadIndexOf(');
    expect(PAGE_BAR).not.toMatch(/i\(\) % 2/);
  });

  test('both settings that change the pairing are reachable', () => {
    expect(PAGE_BAR).toContain('setReadingDirection(');
    expect(PAGE_BAR).toContain('setStartsOn(');
  });

  test('the first page never gets a spread gap', () => {
    // It always starts a spread; a gap before it would just be a stray indent.
    expect(PAGE_BAR).toMatch(/i\(\) > 0 && spreadStarts\(\)\.has\(id\)/);
  });
});
