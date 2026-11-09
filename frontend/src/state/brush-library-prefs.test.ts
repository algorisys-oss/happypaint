import { describe, expect, test } from 'bun:test';
import { pushRecent, RECENT_MAX, recentToolKey, sanitizeRecent } from './brush-library-prefs';

/** Run with `bun run test` (from `frontend/`). */

describe('pushRecent', () => {
  test('newest first, no duplicates', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent([], 'a')).toEqual(['a']);
  });

  test('capped, dropping the oldest', () => {
    const full = Array.from({ length: RECENT_MAX }, (_, i) => `p${i}`);
    const next = pushRecent(full, 'new');
    expect(next.length).toBe(RECENT_MAX);
    expect(next[0]).toBe('new');
    expect(next).not.toContain(`p${RECENT_MAX - 1}`);
  });
});

describe('recentToolKey', () => {
  test('eraser and smudge keep their own lists; painting tools share one', () => {
    expect(recentToolKey('eraser')).toBe('eraser');
    expect(recentToolKey('smudge')).toBe('smudge');
    expect(recentToolKey('brush')).toBe('brush');
    expect(recentToolKey('fill')).toBe('brush');
  });
});

describe('sanitizeRecent', () => {
  test('keeps string lists only, deduped and capped', () => {
    const long = Array.from({ length: RECENT_MAX + 3 }, (_, i) => `x${i}`);
    expect(sanitizeRecent({ brush: ['a', 'a', 3, 'b'], eraser: 'nope', smudge: long })).toEqual({
      brush: ['a', 'b'],
      smudge: long.slice(0, RECENT_MAX),
    });
  });

  test('garbage → empty', () => {
    expect(sanitizeRecent(null)).toEqual({});
    expect(sanitizeRecent([1, 2])).toEqual({});
    expect(sanitizeRecent('x')).toEqual({});
  });
});
