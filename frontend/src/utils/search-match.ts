/**
 * search-match — the gallery search test (v0.271.2). Pure, so it is
 * testable without a DOM.
 *
 * Every word of the query must appear somewhere in the names, in any order,
 * ignoring case and accents ("cafe" finds "Café"). Several names count as
 * one text, so a book page is found by its own name or its book's name.
 */

/** Lower case with accents removed: NFD splits "é" into "e" + a combining mark. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** The words of a query, folded. */
export function queryWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/** True when every word of `query` appears in `names` (a blank query matches all). */
export function matchesQuery(names: string | undefined | readonly (string | undefined)[], query: string): boolean {
  const words = queryWords(query);
  if (words.length === 0) return true;
  const list = Array.isArray(names) ? names : [names];
  const text = fold(list.filter((n): n is string => typeof n === 'string').join(' '));
  return words.every((w) => text.includes(w));
}
