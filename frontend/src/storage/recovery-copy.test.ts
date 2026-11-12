import { describe, expect, test } from 'bun:test';
import type { StoredDocData, StoredDocMeta } from './document-db';
import { keepRecoveryCopy, recoveryCopyOf } from './recovery-copy';

const src = () => ({
  meta: { id: 'd1', name: 'Fox', width: 10, height: 10, updatedAt: 1, thumbnail: null, projectId: 'book' } as StoredDocMeta,
  data: { id: 'd1', layers: [{ id: 'L', name: 'Ink', visible: true, opacity: 1, blendMode: 'normal' }] } as unknown as StoredDocData,
});

function deps(existing: StoredDocMeta[] = []) {
  const puts: { meta: StoredDocMeta; data: StoredDocData }[] = [];
  return {
    puts,
    d: {
      list: async () => existing,
      put: async (meta: StoredDocMeta, data: StoredDocData) => void puts.push({ meta, data }),
      newId: () => 'copy1',
      now: () => 99,
    },
  };
}

describe('recovery copy of a drawing that did not fully decode (F03)', () => {
  test('the copy keeps the stored layers, under a new id, outside the book', () => {
    const s = src();
    const c = recoveryCopyOf(s, 'copy1', 99);
    expect(c.meta).toMatchObject({ id: 'copy1', name: 'Fox (original)', updatedAt: 99, projectId: null, recoveryOf: { id: 'd1', savedAt: 1 } });
    expect(c.data.id).toBe('copy1');
    expect(c.data.layers).toBe(s.data.layers);
  });

  test('writes one copy', async () => {
    const { puts, d } = deps();
    expect(await keepRecoveryCopy(src(), d)).toEqual({ kind: 'written', name: 'Fox (original)' });
    expect(puts.length).toBe(1);
  });

  test('reopening does not make a second copy', async () => {
    const { puts, d } = deps([{ id: 'copy1', name: 'Fox (original)', recoveryOf: { id: 'd1', savedAt: 1 } } as StoredDocMeta]);
    expect(await keepRecoveryCopy(src(), d)).toEqual({ kind: 'exists', name: 'Fox (original)' });
    expect(puts.length).toBe(0);
  });

  test('a copy of an older stored state does not stop a new one', async () => {
    const { puts, d } = deps([{ id: 'old', name: 'Fox (original)', recoveryOf: { id: 'd1', savedAt: 0 } } as StoredDocMeta]);
    expect((await keepRecoveryCopy(src(), d)).kind).toBe('written');
    expect(puts.length).toBe(1);
  });

  test('a copy is never copied again', async () => {
    const s = src();
    s.meta.recoveryOf = { id: 'd0', savedAt: 0 };
    const { puts, d } = deps();
    expect(await keepRecoveryCopy(s, d)).toEqual({ kind: 'is-copy' });
    expect(puts.length).toBe(0);
  });

  test('a failed write does not throw', async () => {
    const { d } = deps();
    d.put = async () => { throw new Error('quota'); };
    expect(await keepRecoveryCopy(src(), d)).toEqual({ kind: 'failed' });
  });
});
