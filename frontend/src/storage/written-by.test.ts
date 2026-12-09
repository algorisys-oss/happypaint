import { describe, expect, test } from 'bun:test';
import { getDocumentMeta, putDocument, type StoredDocMeta } from './document-db';
import { NewerWriterError, DocumentConflictError, writtenByNewer } from './doc-revision';
import { refuseNewerFile } from './import-document';
import { FileFormatError } from './container-guard';
import { APP_VERSION } from '../utils/app-version';

/**
 * `writtenBy` (R2, docs/file-format-spec.md §2.3): every full write records the
 * app version that made it, and an older app must not write over a newer
 * one's drawing — it would silently drop what that version added. Under bun
 * the running version is 'dev', which never blocks, so the guard's decision
 * is tested on its own and end to end in docs/testing/written-by-2026-12-09/.
 */
const meta = (id: string, extra: Partial<StoredDocMeta> = {}): StoredDocMeta => ({
  id, name: id, width: 8, height: 8, updatedAt: 1, thumbnail: null, ...extra,
});

describe('writtenBy in the session store', () => {
  test('every write stamps the running version, whatever the caller passed', async () => {
    await putDocument(meta('wb-1', { writtenBy: '9.9.9' }), { id: 'wb-1', layers: [] });
    expect((await getDocumentMeta('wb-1'))?.writtenBy).toBe(APP_VERSION);
    await putDocument(meta('wb-1', { updatedAt: 2 }), { id: 'wb-1', layers: [] });
    expect((await getDocumentMeta('wb-1'))?.writtenBy).toBe(APP_VERSION);
  });
});

describe('the older-writer guard', () => {
  test('refuses only a strictly newer stamp', () => {
    expect(writtenByNewer({ writtenBy: '0.241.23' }, '0.241.22')).toBe(true);
    expect(writtenByNewer({ writtenBy: '0.241.22' }, '0.241.22')).toBe(false);
    expect(writtenByNewer({ writtenBy: '0.241.21' }, '0.241.22')).toBe(false);
  });

  test('a new drawing, an unstamped one, or a dev build is never refused', () => {
    expect(writtenByNewer(undefined, '0.241.22')).toBe(false);
    expect(writtenByNewer({}, '0.241.22')).toBe(false);
    expect(writtenByNewer({ writtenBy: '0.241.23' }, 'dev')).toBe(false);
  });

  test('the refusal is a conflict, so autosave keeps this version as a copy', () => {
    const err = new NewerWriterError('d', 4, 4, '0.241.30', '0.241.22');
    expect(err).toBeInstanceOf(DocumentConflictError);
    expect(err.storedRev).toBe(4);
    expect(err.message).toContain('0.241.30');
  });
});

describe('importing a file from a newer version', () => {
  test('is refused with a message that says to update', () => {
    expect(() => refuseNewerFile('0.241.30', '0.241.22')).toThrow(FileFormatError);
    expect(() => refuseNewerFile('0.241.30', '0.241.22')).toThrow(/newer version of happypaint \(v0\.241\.30\).*Update happypaint/);
  });

  test('the same, an older or an unknown writer imports', () => {
    expect(() => refuseNewerFile('0.241.22', '0.241.22')).not.toThrow();
    expect(() => refuseNewerFile('0.200.0', '0.241.22')).not.toThrow();
    expect(() => refuseNewerFile(undefined, '0.241.22')).not.toThrow();
  });
});
