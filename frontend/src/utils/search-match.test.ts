import { describe, expect, test } from 'bun:test';
import { matchesQuery, queryWords } from './search-match';

/** Gallery search (v0.271.2): every word typed must appear in the name,
 *  ignoring case and accents. Run with `bun run test`. */
describe('matchesQuery', () => {
  test('an empty or blank query matches everything', () => {
    expect(matchesQuery('Anything', '')).toBe(true);
    expect(matchesQuery('Anything', '   ')).toBe(true);
  });
  test('case does not matter', () => {
    expect(matchesQuery('Dragon Sketch', 'dragon')).toBe(true);
    expect(matchesQuery('dragon sketch', 'SKETCH')).toBe(true);
  });
  test('a word may match inside a name', () => {
    expect(matchesQuery('Firedragon', 'drag')).toBe(true);
  });
  test('every word must appear, in any order', () => {
    expect(matchesQuery('Dragon Sketch v2', 'sketch dragon')).toBe(true);
    expect(matchesQuery('Dragon Sketch', 'dragon cat')).toBe(false);
  });
  test('accents are ignored both ways', () => {
    expect(matchesQuery('Café study', 'cafe')).toBe(true);
    expect(matchesQuery('Cafe study', 'café')).toBe(true);
  });
  test('any of several names can match (a page and its book)', () => {
    expect(matchesQuery(['Page 3', 'Moon chapter'], 'moon')).toBe(true);
    expect(matchesQuery(['Page 3', 'Moon chapter'], 'page moon')).toBe(true);
    expect(matchesQuery(['Page 3', undefined], 'sun')).toBe(false);
  });
  test('a missing name only matches an empty query', () => {
    expect(matchesQuery(undefined, '')).toBe(true);
    expect(matchesQuery(undefined, 'x')).toBe(false);
  });
  test('queryWords splits on any white space', () => {
    expect(queryWords('  a\tb  c ')).toEqual(['a', 'b', 'c']);
  });
});
