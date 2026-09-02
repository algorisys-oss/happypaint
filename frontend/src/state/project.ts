/**
 * project — an ordered set of documents: a manga chapter, a webtoon episode, a
 * journal (docs/manga-spec.md P5, docs/journal-mode-spec.md).
 *
 * **Pages are documents.** Everything per-document already works per-page —
 * workspace restore, tiled autosave, thumbnails, undo, `/editor/:id` — so a
 * project owns *order* and nothing else. Pages-as-layers would inherit none of
 * that and need a parallel implementation of each.
 *
 * **Order lives here, not as a sort key on each page.** Reordering 200 pages
 * has to be one small write, not 200.
 *
 * Pure and apart from any store, for the same reason `tabs.ts` is: what happens
 * when you delete the page you are looking at, or reorder across the page you
 * are on, is exactly the sort of thing that is easy to get subtly wrong and
 * cheap to pin in a test.
 */

/** Pages that face each other, or one continuous strip (webtoon). */
export type ProjectLayout = 'pages' | 'strip';
/** Manga reads right-to-left; most everything else left-to-right. */
export type ReadingDirection = 'ltr' | 'rtl';
/**
 * Which side the FIRST page sits on. `'right'` is the book default: page one is
 * a recto and stands alone, so pages two and three are the first pair that
 * actually face each other. Getting this wrong pairs every spread in the book
 * off by one, which looks fine page by page and wrong at every scene break.
 */
export type StartsOn = 'left' | 'right';

export interface ProjectState {
  /** Pages in reading order. */
  pageIds: string[];
  layout: ProjectLayout;
  readingDirection: ReadingDirection;
  startsOn: StartsOn;
}

export const EMPTY_PROJECT: ProjectState = {
  pageIds: [],
  layout: 'pages',
  readingDirection: 'ltr',
  startsOn: 'right',
};

/** Insert a page. Past the end (or with no index) it appends. */
export function addPage(s: ProjectState, id: string, at?: number): ProjectState {
  if (s.pageIds.includes(id)) return s;
  const ids = [...s.pageIds];
  const i = at === undefined ? ids.length : Math.max(0, Math.min(ids.length, Math.floor(at)));
  ids.splice(i, 0, id);
  return { ...s, pageIds: ids };
}

/** Remove a page. Unknown ids are a no-op, not an error. */
export function removePage(s: ProjectState, id: string): ProjectState {
  if (!s.pageIds.includes(id)) return s;
  return { ...s, pageIds: s.pageIds.filter((x) => x !== id) };
}

/**
 * Move a page to a new index, measured in the list **without** it — which is
 * what a drag actually means. Doing it against the original list makes every
 * rightward drag land one short, the classic off-by-one in reorder code.
 */
export function movePage(s: ProjectState, id: string, to: number): ProjectState {
  const from = s.pageIds.indexOf(id);
  if (from < 0) return s;
  const rest = s.pageIds.filter((x) => x !== id);
  const i = Math.max(0, Math.min(rest.length, Math.floor(to)));
  rest.splice(i, 0, id);
  return { ...s, pageIds: rest };
}

/** 1-based page number for display, or null when the page is not in the book. */
export function pageNumber(s: ProjectState, id: string): number | null {
  const i = s.pageIds.indexOf(id);
  return i < 0 ? null : i + 1;
}

/**
 * The page `dir` steps from `id` in reading order, or null at either end.
 * Deliberately does NOT wrap: turning past the last page of a chapter and
 * landing on page one is disorienting, and there is no "next chapter" yet.
 */
export function pageStep(s: ProjectState, id: string, dir: 1 | -1): string | null {
  const i = s.pageIds.indexOf(id);
  if (i < 0) return null;
  return s.pageIds[i + dir] ?? null;
}

/**
 * Drop pages whose documents are gone — deleted from the gallery, or in another
 * browser tab. `pageIds` is authoritative for order, but a document can vanish
 * underneath it, so a project reconciles on open.
 */
export function repairProject(s: ProjectState, existing: ReadonlySet<string>): ProjectState {
  const pageIds = s.pageIds.filter((x) => existing.has(x));
  return pageIds.length === s.pageIds.length ? s : { ...s, pageIds };
}

export interface Spread {
  /** Page shown on the left, or null for the blank half of a lone page. */
  left: string | null;
  right: string | null;
}

/**
 * Group the pages into facing pairs, as they would be seen in a bound book.
 *
 * Two things decide the layout, and both are easy to get backwards:
 *
 *  - `startsOn: 'right'` means page one is a recto and stands alone, so the
 *    first spread is a blank facing page one, and pairing begins at page two.
 *  - `readingDirection: 'rtl'` (manga) mirrors each spread, so the earlier page
 *    of a pair sits on the RIGHT. It does not change the pairing itself, only
 *    which side each page lands on.
 *
 * A strip layout has no spreads at all — a webtoon is one continuous column —
 * so it returns one page per entry rather than pretending to pair them.
 */
export function spreads(s: ProjectState): Spread[] {
  if (s.layout === 'strip') {
    return s.pageIds.map((id) => ({ left: id, right: null }));
  }
  const out: Spread[] = [];
  let i = 0;
  if (s.startsOn === 'right' && s.pageIds.length > 0) {
    out.push({ left: null, right: s.pageIds[0] });
    i = 1;
  }
  for (; i < s.pageIds.length; i += 2) {
    out.push({ left: s.pageIds[i], right: s.pageIds[i + 1] ?? null });
  }
  return s.readingDirection === 'rtl' ? out.map((sp) => ({ left: sp.right, right: sp.left })) : out;
}

/** The spread index a page appears in, or null when it is not in the book. */
export function spreadIndexOf(s: ProjectState, id: string): number | null {
  const all = spreads(s);
  const i = all.findIndex((sp) => sp.left === id || sp.right === id);
  return i < 0 ? null : i;
}
