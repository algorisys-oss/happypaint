import { describe, expect, test } from 'bun:test';
import type { StoredDocData, StoredDocMeta } from './document-db';
import { conflictCopyOf, DocumentConflictError, keepConflictCopy, nextRevision } from './doc-revision';

describe('document revision check (review F11)', () => {
  test('a write that expects nothing always lands and counts up', () => {
    expect(nextRevision(undefined, undefined)).toBe(1);
    expect(nextRevision({ rev: 4 }, undefined)).toBe(5);
  });

  test('a drawing saved before revisions existed counts as revision 0', () => {
    expect(nextRevision({}, 0)).toBe(1);
  });

  test('a write that expects the stored revision lands', () => {
    expect(nextRevision({ rev: 7 }, 7)).toBe(8);
  });

  test('a write from a tab that missed another tab’s save is refused', () => {
    expect(nextRevision({ rev: 8 }, 7)).toBeNull();
  });

  test('a write to a drawing deleted elsewhere is refused, not recreated over', () => {
    expect(nextRevision(undefined, 3)).toBeNull();
  });

  test('the conflict error names the drawing and both revisions', () => {
    const e = new DocumentConflictError('d1', 8, 7);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('DocumentConflictError');
    expect(e.message).toContain('d1');
    expect([e.storedRev, e.expectedRev]).toEqual([8, 7]);
  });
});

const meta = { id: 'd1', name: 'Fox', width: 10, height: 10, updatedAt: 1, thumbnail: null, rev: 3, projectId: 'book' } as StoredDocMeta;
const data = { id: 'd1', layers: [] } as unknown as StoredDocData;

describe('conflict copy (review F11)', () => {
  test('keeps this tab’s version under a new id and name, outside the book', () => {
    const c = conflictCopyOf({ meta, data }, 'c1', 50);
    expect(c.meta).toMatchObject({ id: 'c1', name: 'Fox (conflict copy)', updatedAt: 50, projectId: null });
    expect(c.data.id).toBe('c1');
    expect(c.data.layers).toBe(data.layers);
  });

  test('writes the copy without a revision expectation and reports its name', async () => {
    const puts: [StoredDocMeta, StoredDocData, unknown][] = [];
    const r = await keepConflictCopy({ meta, data }, {
      put: async (m, d, o) => {
        puts.push([m, d, o]);
        return 1;
      },
      newId: () => 'c1',
      now: () => 50,
    });
    expect(r).toEqual({ id: 'c1', name: 'Fox (conflict copy)' });
    expect(puts).toHaveLength(1);
    expect(puts[0][2]).toBeUndefined();
  });
});
