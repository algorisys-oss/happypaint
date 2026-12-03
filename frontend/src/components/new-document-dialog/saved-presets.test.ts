import { describe, expect, test } from 'bun:test';
import { MAX_RECENT, MAX_SAVED, addRecentSize, addSavedPreset, removeSavedPreset, renameSavedPreset } from './saved-presets';

/**
 * Saved canvas sizes (artist feedback round 21): they can be named and
 * renamed, and re-saving a size must not wipe the name it was given.
 *
 * Run with `bun run test` (from `frontend/`).
 */
describe('saved size presets', () => {
  test('a new size goes first, with the name given', () => {
    const list = addSavedPreset(addSavedPreset([], 100, 200, 72), 300, 400, 300, '  Comic page ');
    expect(list.map((p) => p.name)).toEqual(['Comic page', '']);
    expect(list[0]).toMatchObject({ width: 300, height: 400, dpi: 300 });
  });

  test('re-saving a size moves it up and keeps its name', () => {
    let list = addSavedPreset([], 100, 200, 72, 'Thumb');
    list = addSavedPreset(list, 300, 400, 300);
    list = addSavedPreset(list, 100, 200, 72);
    expect(list).toHaveLength(2);
    expect(list[0].name).toBe('Thumb');
  });

  test('rename trims, caps length, and can clear', () => {
    const list = addSavedPreset([], 100, 200, 72);
    const id = list[0].id;
    expect(renameSavedPreset(list, id, '  Poster  ')[0].name).toBe('Poster');
    expect(renameSavedPreset(list, id, 'x'.repeat(80))[0].name).toHaveLength(40);
    expect(renameSavedPreset(renameSavedPreset(list, id, 'A'), id, '   ')[0].name).toBe('');
  });

  test('rename touches only its own row', () => {
    let list = addSavedPreset([], 1, 1, 72, 'one');
    list = addSavedPreset(list, 2, 2, 72, 'two');
    const renamed = renameSavedPreset(list, list[1].id, 'uno');
    expect(renamed.map((p) => p.name)).toEqual(['two', 'uno']);
  });

  test('keeps at most MAX_SAVED, newest first', () => {
    let list: ReturnType<typeof addSavedPreset> = [];
    for (let i = 1; i <= MAX_SAVED + 3; i++) list = addSavedPreset(list, i, i, 72);
    expect(list).toHaveLength(MAX_SAVED);
    expect(list[0].width).toBe(MAX_SAVED + 3);
  });

  test('remove', () => {
    const list = addSavedPreset(addSavedPreset([], 1, 1, 72), 2, 2, 72);
    expect(removeSavedPreset(list, list[0].id).map((p) => p.width)).toEqual([1]);
  });
});

describe('recent sizes', () => {
  test('newest first, no repeats, capped', () => {
    let list = addRecentSize([], 100, 200, 72);
    list = addRecentSize(list, 2480, 3508, 300, 'A4');
    list = addRecentSize(list, 100, 200, 72);
    expect(list.map((p) => [p.width, p.name])).toEqual([[100, ''], [2480, 'A4']]);
    for (let i = 0; i < 10; i++) list = addRecentSize(list, 10 + i, 10, 72);
    expect(list.length).toBe(MAX_RECENT);
    expect(list[0].width).toBe(19);
  });

  test('the same size at another DPI is another entry', () => {
    const list = addRecentSize(addRecentSize([], 100, 100, 72), 100, 100, 300);
    expect(list.length).toBe(2);
  });
});
