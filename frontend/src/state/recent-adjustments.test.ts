import { describe, expect, test } from 'bun:test';
import { RECENT_MAX, withRecent, sanitizeRecent } from './recent-adjustments';

/**
 * The Adjustments menus open on categories, so a filter used over and over is
 * two clicks away. The menus' "Recent" row puts the last few back at one.
 *
 * Run with `bun run test` (from `frontend/`).
 */
describe('recent adjustments', () => {
  test('the newest pick goes first', () => {
    expect(withRecent(['a', 'b'], 'c')).toEqual(['c', 'a', 'b']);
  });

  test('picking one again moves it to the front instead of repeating it', () => {
    expect(withRecent(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
  });

  test(`keeps at most ${RECENT_MAX}`, () => {
    let list: string[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) list = withRecent(list, id);
    expect(list).toEqual(['f', 'e', 'd', 'c'].slice(0, RECENT_MAX));
  });

  test('stored junk loads as an empty or cleaned list, never a crash', () => {
    expect(sanitizeRecent(null)).toEqual([]);
    expect(sanitizeRecent('gaussian-blur')).toEqual([]);
    expect(sanitizeRecent(['twirl', 3, null, 'twirl', 'mosaic'])).toEqual(['twirl', 'mosaic']);
    expect(sanitizeRecent(['a', 'b', 'c', 'd', 'e', 'f']).length).toBe(RECENT_MAX);
  });
});
