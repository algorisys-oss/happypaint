import { describe, expect, test } from 'bun:test';
import {
  addPage,
  EMPTY_PROJECT,
  movePage,
  pageNumber,
  pageStep,
  removePage,
  repairProject,
  spreadIndexOf,
  spreads,
  type ProjectState,
} from './project';

/**
 * The ordered-set-of-documents model shared by manga chapters and journal mode
 * (docs/manga-spec.md P5, docs/journal-mode-spec.md). Pure, so the rules that
 * are easy to get subtly wrong — reorder indices, spread pairing, reading
 * direction — are cheap to pin. Mirrors `tabs.test.ts` in spirit.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const book = (n: number, over: Partial<ProjectState> = {}): ProjectState => ({
  ...EMPTY_PROJECT,
  pageIds: Array.from({ length: n }, (_, i) => `p${i + 1}`),
  ...over,
});

describe('adding and removing pages', () => {
  test('append by default, insert at an index when given', () => {
    expect(addPage(book(2), 'x').pageIds).toEqual(['p1', 'p2', 'x']);
    expect(addPage(book(2), 'x', 0).pageIds).toEqual(['x', 'p1', 'p2']);
    expect(addPage(book(2), 'x', 1).pageIds).toEqual(['p1', 'x', 'p2']);
  });

  test('an index past either end clamps rather than throwing', () => {
    expect(addPage(book(2), 'x', 99).pageIds).toEqual(['p1', 'p2', 'x']);
    expect(addPage(book(2), 'x', -5).pageIds).toEqual(['x', 'p1', 'p2']);
  });

  test('a page cannot be added twice', () => {
    const b = book(2);
    expect(addPage(b, 'p1')).toBe(b); // same object — nothing changed
  });

  test('removing an unknown page is a no-op, not an error', () => {
    const b = book(2);
    expect(removePage(b, 'nope')).toBe(b);
    expect(removePage(b, 'p1').pageIds).toEqual(['p2']);
  });
});

/**
 * Reorder indices are measured against the list WITHOUT the page being moved,
 * because that is what a drag means. Against the original list every rightward
 * move lands one short — the classic off-by-one in reorder code.
 */
describe('reordering', () => {
  test('moving a page right lands where the drop indicator was', () => {
    expect(movePage(book(4), 'p1', 2).pageIds).toEqual(['p2', 'p3', 'p1', 'p4']);
  });

  test('moving a page left', () => {
    expect(movePage(book(4), 'p4', 0).pageIds).toEqual(['p4', 'p1', 'p2', 'p3']);
  });

  test('moving to the end', () => {
    expect(movePage(book(3), 'p1', 2).pageIds).toEqual(['p2', 'p3', 'p1']);
  });

  test('moving a page onto itself changes nothing', () => {
    expect(movePage(book(3), 'p2', 1).pageIds).toEqual(['p1', 'p2', 'p3']);
  });

  test('an unknown page is a no-op', () => {
    const b = book(3);
    expect(movePage(b, 'nope', 0)).toBe(b);
  });

  test('reordering never loses or duplicates a page', () => {
    let b = book(6);
    for (const [id, to] of [['p1', 5], ['p6', 0], ['p3', 2], ['p2', 4]] as [string, number][]) {
      b = movePage(b, id, to);
      expect([...b.pageIds].sort()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    }
  });
});

describe('page numbers and turning', () => {
  test('page numbers are 1-based, and null off the book', () => {
    expect(pageNumber(book(3), 'p1')).toBe(1);
    expect(pageNumber(book(3), 'p3')).toBe(3);
    expect(pageNumber(book(3), 'nope')).toBeNull();
  });

  test('turning moves one page in reading order', () => {
    expect(pageStep(book(3), 'p2', 1)).toBe('p3');
    expect(pageStep(book(3), 'p2', -1)).toBe('p1');
  });

  /** Wrapping from the last page to the first is disorienting in a book. */
  test('turning stops at both ends rather than wrapping', () => {
    expect(pageStep(book(3), 'p3', 1)).toBeNull();
    expect(pageStep(book(3), 'p1', -1)).toBeNull();
  });
});

describe('repair', () => {
  test('drops pages whose documents are gone, keeping order', () => {
    const b = repairProject(book(4), new Set(['p1', 'p3']));
    expect(b.pageIds).toEqual(['p1', 'p3']);
  });

  test('an intact project is returned unchanged', () => {
    const b = book(3);
    expect(repairProject(b, new Set(['p1', 'p2', 'p3']))).toBe(b);
  });
});

/**
 * Spread pairing. Both controls are easy to get backwards, and both are wrong
 * in a way that looks fine page by page and wrong at every scene break.
 */
describe('spreads', () => {
  test('page one stands alone when the book starts on the right', () => {
    // The book default: page one is a recto, so pairing begins at page two.
    expect(spreads(book(5))).toEqual([
      { left: null, right: 'p1' },
      { left: 'p2', right: 'p3' },
      { left: 'p4', right: 'p5' },
    ]);
  });

  test('starting on the left pairs from page one', () => {
    expect(spreads(book(4, { startsOn: 'left' }))).toEqual([
      { left: 'p1', right: 'p2' },
      { left: 'p3', right: 'p4' },
    ]);
  });

  test('a trailing odd page leaves the far half blank', () => {
    expect(spreads(book(3, { startsOn: 'left' }))).toEqual([
      { left: 'p1', right: 'p2' },
      { left: 'p3', right: null },
    ]);
  });

  /**
   * Right-to-left mirrors each spread — the earlier page sits on the RIGHT. It
   * does not change WHICH pages pair, only which side they land on, and
   * conflating those two is the easy mistake.
   */
  test('right-to-left mirrors each spread without repairing them', () => {
    const ltr = spreads(book(5, { startsOn: 'left' }));
    const rtl = spreads(book(5, { startsOn: 'left', readingDirection: 'rtl' }));
    expect(rtl).toEqual(ltr.map((s) => ({ left: s.right, right: s.left })));
    expect(rtl[0]).toEqual({ left: 'p2', right: 'p1' });
  });

  test('manga defaults: recto-first and right-to-left', () => {
    const m = spreads(book(5, { readingDirection: 'rtl' }));
    expect(m[0]).toEqual({ left: 'p1', right: null }); // the lone first page, mirrored
    expect(m[1]).toEqual({ left: 'p3', right: 'p2' });
  });

  test('a webtoon strip has no spreads — it is one column', () => {
    const s = spreads(book(3, { layout: 'strip' }));
    expect(s).toEqual([
      { left: 'p1', right: null },
      { left: 'p2', right: null },
      { left: 'p3', right: null },
    ]);
  });

  test('every page appears exactly once, in every layout', () => {
    for (const over of [
      {},
      { startsOn: 'left' as const },
      { readingDirection: 'rtl' as const },
      { startsOn: 'left' as const, readingDirection: 'rtl' as const },
      { layout: 'strip' as const },
    ]) {
      const b = book(7, over);
      const seen = spreads(b).flatMap((s) => [s.left, s.right]).filter(Boolean);
      expect([...seen].sort()).toEqual([...b.pageIds].sort());
    }
  });

  test('an empty book has no spreads', () => {
    expect(spreads(EMPTY_PROJECT)).toEqual([]);
  });

  test('spreadIndexOf finds the pair a page is shown in', () => {
    const b = book(5);
    expect(spreadIndexOf(b, 'p1')).toBe(0);
    expect(spreadIndexOf(b, 'p2')).toBe(1);
    expect(spreadIndexOf(b, 'p3')).toBe(1); // faces p2
    expect(spreadIndexOf(b, 'nope')).toBeNull();
  });
});
