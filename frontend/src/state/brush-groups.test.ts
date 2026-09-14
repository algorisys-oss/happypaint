import { describe, expect, test } from 'bun:test';
import {
  addBrushTo,
  createGroupIn,
  deleteGroupIn,
  moveBrushBetween,
  moveGroupIn,
  pruneBrushFrom,
  removeBrushFrom,
  renameGroupIn,
  sanitizeGroups,
  type BrushGroup,
} from './brush-groups';

/**
 * Custom brush groups (artist feedback round 15). A group holds brush *ids*,
 * never copies, so one brush can sit in several groups and moving it between
 * groups is remove-here + insert-there. These cover the list maths the drag
 * and the tile menu share; the signal wrappers only persist what they return.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const g = (id: string, brushIds: string[], name = id): BrushGroup => ({ id, name, brushIds });
const ids = (groups: BrushGroup[], id: string) => groups.find((x) => x.id === id)!.brushIds;

describe('addBrushTo', () => {
  test('appends by default', () => {
    expect(ids(addBrushTo([g('a', ['x'])], 'a', 'y'), 'a')).toEqual(['x', 'y']);
  });
  test('inserts at a slot', () => {
    expect(ids(addBrushTo([g('a', ['x', 'z'])], 'a', 'y', 1), 'a')).toEqual(['x', 'y', 'z']);
  });
  test('never duplicates a brush already in the group', () => {
    expect(ids(addBrushTo([g('a', ['x', 'y'])], 'a', 'x'), 'a')).toEqual(['x', 'y']);
  });
  test('unknown group is a no-op', () => {
    const groups = [g('a', ['x'])];
    expect(addBrushTo(groups, 'nope', 'y')).toEqual(groups);
  });
  test('does not mutate its input', () => {
    const groups = [g('a', ['x'])];
    addBrushTo(groups, 'a', 'y');
    expect(groups[0].brushIds).toEqual(['x']);
  });
});

describe('moveBrushBetween', () => {
  // `index` is the drop slot as the user saw it — counted with the dragged
  // tile still in place — so dropping a tile on its own slot changes nothing.
  test('reorders forward within a group', () => {
    const out = moveBrushBetween([g('a', ['p', 'q', 'r', 's'])], 'a', 'p', 'a', 3);
    expect(ids(out, 'a')).toEqual(['q', 'r', 'p', 's']);
  });
  test('reorders backward within a group', () => {
    const out = moveBrushBetween([g('a', ['p', 'q', 'r', 's'])], 'a', 's', 'a', 1);
    expect(ids(out, 'a')).toEqual(['p', 's', 'q', 'r']);
  });
  test('dropping on its own slot is a no-op', () => {
    const out = moveBrushBetween([g('a', ['p', 'q', 'r'])], 'a', 'q', 'a', 1);
    expect(ids(out, 'a')).toEqual(['p', 'q', 'r']);
  });
  test('moves to the end of the same group', () => {
    const out = moveBrushBetween([g('a', ['p', 'q', 'r'])], 'a', 'p', 'a', 3);
    expect(ids(out, 'a')).toEqual(['q', 'r', 'p']);
  });
  test('moves to another group at a slot', () => {
    const out = moveBrushBetween([g('a', ['p', 'q']), g('b', ['x', 'y'])], 'a', 'q', 'b', 1);
    expect(ids(out, 'a')).toEqual(['p']);
    expect(ids(out, 'b')).toEqual(['x', 'q', 'y']);
  });
  test('moving into a group that already has it just leaves the source', () => {
    const out = moveBrushBetween([g('a', ['p', 'q']), g('b', ['q'])], 'a', 'q', 'b', 0);
    expect(ids(out, 'a')).toEqual(['p']);
    expect(ids(out, 'b')).toEqual(['q']);
  });
  test('clamps an out-of-range slot', () => {
    const out = moveBrushBetween([g('a', ['p']), g('b', ['x'])], 'a', 'p', 'b', 99);
    expect(ids(out, 'b')).toEqual(['x', 'p']);
  });
  test('a brush not in the source group is a no-op', () => {
    const groups = [g('a', ['p']), g('b', [])];
    expect(moveBrushBetween(groups, 'a', 'zz', 'b', 0)).toEqual(groups);
  });
});

describe('group list edits', () => {
  test('removeBrushFrom touches only that group', () => {
    const out = removeBrushFrom([g('a', ['p', 'q']), g('b', ['p'])], 'a', 'p');
    expect(ids(out, 'a')).toEqual(['q']);
    expect(ids(out, 'b')).toEqual(['p']);
  });
  test('pruneBrushFrom removes a deleted brush from every group', () => {
    const out = pruneBrushFrom([g('a', ['p', 'q']), g('b', ['p'])], 'p');
    expect(ids(out, 'a')).toEqual(['q']);
    expect(ids(out, 'b')).toEqual([]);
  });
  test('createGroupIn appends, trims the name and falls back when blank', () => {
    const out = createGroupIn([g('a', [])], 'n1', '   ', ['p']);
    expect(out.map((x) => x.id)).toEqual(['a', 'n1']);
    expect(out[1]).toEqual({ id: 'n1', name: 'New group', brushIds: ['p'] });
  });
  test('renameGroupIn ignores a blank name', () => {
    expect(renameGroupIn([g('a', [], 'Old')], 'a', ' ')[0].name).toBe('Old');
    expect(renameGroupIn([g('a', [], 'Old')], 'a', ' Ink ')[0].name).toBe('Ink');
  });
  test('deleteGroupIn', () => {
    expect(deleteGroupIn([g('a', []), g('b', [])], 'a').map((x) => x.id)).toEqual(['b']);
  });
  test('moveGroupIn shifts by one and stops at the ends', () => {
    const groups = [g('a', []), g('b', []), g('c', [])];
    expect(moveGroupIn(groups, 'c', -1).map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(moveGroupIn(groups, 'a', 1).map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(moveGroupIn(groups, 'a', -1)).toEqual(groups);
    expect(moveGroupIn(groups, 'c', 1)).toEqual(groups);
  });
});

describe('sanitizeGroups', () => {
  test('keeps well-formed groups and drops junk', () => {
    const raw = [
      { id: 'a', name: 'Ink', brushIds: ['p', 'p', 3, 'q'] },
      { id: 7, name: 'bad' },
      null,
      { id: 'b', name: '', brushIds: 'nope' },
    ];
    expect(sanitizeGroups(raw)).toEqual([
      { id: 'a', name: 'Ink', brushIds: ['p', 'q'] },
      { id: 'b', name: 'New group', brushIds: [] },
    ]);
  });
  test('non-array input is null (caller seeds the default)', () => {
    expect(sanitizeGroups({})).toBeNull();
    expect(sanitizeGroups(undefined)).toBeNull();
  });
  test('duplicate group ids keep the first', () => {
    expect(sanitizeGroups([g('a', ['p']), g('a', ['q'])])).toEqual([g('a', ['p'])]);
  });
});
