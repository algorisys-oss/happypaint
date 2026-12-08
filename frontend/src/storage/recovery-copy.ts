import type { StoredDocData, StoredDocMeta } from './document-db';

/**
 * recovery-copy — keep the stored bytes of a drawing that did not fully decode.
 *
 * A tile that won't decode opens blank (decode-stored-node.ts), and the next
 * save writes what the canvas shows, so without this the unreadable part is
 * gone for good on the first autosave. Before the editor opens such a drawing,
 * its stored form is copied, untouched, to a new gallery entry
 * "<name> (original)" — the blobs are the same bytes, so whatever later fixes
 * the decode (a browser update, another machine, a support request) still has
 * them. Review follow-up F03, 2026-11-11.
 */

export interface Stored {
  meta: StoredDocMeta;
  data: StoredDocData;
}

/** The copy itself: same layers and blobs, a new id, outside any book. */
export function recoveryCopyOf(src: Stored, id: string, now: number): Stored {
  return {
    meta: {
      ...src.meta,
      id,
      name: `${src.meta.name} (original)`,
      updatedAt: now,
      // A book page's copy is not another page of the book.
      projectId: null,
      // Nor a new creation: keep the original's version, or unknown.
      createdWith: src.meta.createdWith ?? null,
      recoveryOf: { id: src.meta.id, savedAt: src.meta.updatedAt },
    },
    data: { ...src.data, id },
  };
}

export interface RecoveryDeps {
  list: () => Promise<StoredDocMeta[]>;
  put: (meta: StoredDocMeta, data: StoredDocData) => Promise<unknown>;
  newId: () => string;
  now: () => number;
}

export type RecoveryResult =
  | { kind: 'written'; name: string }
  | { kind: 'exists'; name: string }
  /** `src` is itself a recovery copy. */
  | { kind: 'is-copy' }
  | { kind: 'failed' };

/**
 * Write a recovery copy of `src` unless one exists already or `src` is itself
 * one. Never throws: a failed copy must not stop the drawing from opening.
 */
export async function keepRecoveryCopy(src: Stored, deps: RecoveryDeps): Promise<RecoveryResult> {
  if (src.meta.recoveryOf) return { kind: 'is-copy' };
  try {
    const docs = await deps.list();
    // Only a copy of THIS stored state counts: if the source was saved since,
    // the old copy does not hold the bytes that just failed.
    const prior = docs.find((d) => d.recoveryOf?.id === src.meta.id && d.recoveryOf.savedAt === src.meta.updatedAt);
    if (prior) return { kind: 'exists', name: prior.name };
    const copy = recoveryCopyOf(src, deps.newId(), deps.now());
    await deps.put(copy.meta, copy.data);
    return { kind: 'written', name: copy.meta.name };
  } catch (err) {
    console.warn('[open] could not keep a recovery copy', err);
    return { kind: 'failed' };
  }
}
