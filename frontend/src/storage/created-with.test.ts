import { describe, expect, test } from 'bun:test';
import { getDocumentMeta, putDocument, type StoredDocMeta } from './document-db';
import { APP_VERSION } from '../utils/app-version';

/**
 * `createdWith` (docs/file-format-spec.md §4): the version that first created
 * a drawing. Stamped by putDocument on the FIRST write and carried after
 * that, so autosave — which builds its meta by hand and knows nothing of it —
 * can never overwrite or drop it. Runs on the in-memory IndexedDB that
 * idb-open falls back to under bun.
 */
const meta = (id: string, extra: Partial<StoredDocMeta> = {}): StoredDocMeta => ({
  id, name: id, width: 8, height: 8, updatedAt: 1, thumbnail: null, ...extra,
});
const put = (m: StoredDocMeta) => putDocument(m, { id: m.id, layers: [] });

describe('createdWith in the session store', () => {
  test('a new drawing is stamped with this version', async () => {
    await put(meta('cw-new'));
    expect((await getDocumentMeta('cw-new'))?.createdWith).toBe(APP_VERSION);
  });

  test('autosave (no createdWith in its meta) keeps the original stamp', async () => {
    await put(meta('cw-keep', { createdWith: '0.200.0' }));
    await put(meta('cw-keep', { updatedAt: 2 }));
    expect((await getDocumentMeta('cw-keep'))?.createdWith).toBe('0.200.0');
  });

  test('an import whose file does not say (null) stays unknown, and autosave does not invent one', async () => {
    await put(meta('cw-unknown', { createdWith: null }));
    expect((await getDocumentMeta('cw-unknown'))?.createdWith).toBeUndefined();
    await put(meta('cw-unknown', { updatedAt: 2 }));
    expect((await getDocumentMeta('cw-unknown'))?.createdWith).toBeUndefined();
  });
});
