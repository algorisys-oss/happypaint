import type { StoredDocData, StoredDocMeta } from './document-db';
import { isNewerVersion } from '../utils/app-version';

/**
 * doc-revision — a stored drawing's write counter, and what happens when two
 * tabs both think they own it (review F11, 2026-11-12).
 *
 * Every full write of a drawing (`putDocument`) stores `rev` one higher than
 * the stored one. The editor remembers the revision it loaded and passes it
 * back with each autosave; if the stored revision has moved on, another tab
 * saved this drawing in between, and writing would replace that tab's artwork
 * with this one's. So the write is refused, and this tab's version is kept as a
 * new gallery drawing instead — nobody's strokes are overwritten.
 *
 * Tab ownership (doc-ownership.ts) normally stops two tabs editing one drawing
 * at all; this is the backstop for when it can't (no Web Locks, a take-over of
 * an unresponsive tab, a drawing deleted from the gallery while open).
 */

export class DocumentConflictError extends Error {
  constructor(
    readonly id: string,
    /** The stored revision, or null when the drawing is no longer stored. */
    readonly storedRev: number | null,
    readonly expectedRev: number,
  ) {
    super(
      storedRev === null
        ? `document ${id} was deleted since revision ${expectedRev}`
        : `document ${id} is at revision ${storedRev}, this save expected ${expectedRev}`,
    );
    this.name = 'DocumentConflictError';
  }
}

/**
 * A write refused because a NEWER happypaint saved this drawing (R2,
 * docs/file-format-spec.md §2.3). This app would drop whatever that version
 * added, so it keeps its own version as a copy instead — the same path as a
 * conflict with another tab, which it is: the newer save came from one.
 */
export class NewerWriterError extends DocumentConflictError {
  constructor(id: string, storedRev: number, expectedRev: number, readonly writtenBy: string, readonly running: string) {
    super(id, storedRev, expectedRev);
    this.message = `document ${id} was saved by happypaint ${writtenBy}; this is ${running}`;
    this.name = 'NewerWriterError';
  }
}

/**
 * True when a stored drawing was last written by a newer app than `running`,
 * so `running` must not write it: it would silently drop the newer fields.
 */
export function writtenByNewer(prev: { writtenBy?: string } | undefined, running: string): boolean {
  return !!prev && isNewerVersion(prev.writtenBy, running);
}

/**
 * The revision a write stores, or null when it must be refused. `expectRev`
 * undefined is an unconditional write (new drawings, copies, imports). A
 * drawing saved before revisions existed is revision 0.
 */
export function nextRevision(prev: { rev?: number } | undefined, expectRev: number | undefined): number | null {
  if (expectRev !== undefined) {
    if (!prev) return null;
    if ((prev.rev ?? 0) !== expectRev) return null;
  }
  return (prev?.rev ?? 0) + 1;
}

export interface Stored {
  meta: StoredDocMeta;
  data: StoredDocData;
}

/** This tab's version as a new drawing: new id and name, outside any book. */
export function conflictCopyOf(src: Stored, id: string, now: number): Stored {
  return {
    meta: { ...src.meta, id, name: `${src.meta.name} (conflict copy)`, updatedAt: now, projectId: null },
    data: { ...src.data, id },
  };
}

export interface ConflictCopyDeps {
  put: (meta: StoredDocMeta, data: StoredDocData, opts?: { expectRev?: number }) => Promise<number>;
  newId: () => string;
  now: () => number;
}

/** Write `src` as a conflict copy. Throws if the write fails. */
export async function keepConflictCopy(src: Stored, deps: ConflictCopyDeps): Promise<{ id: string; name: string }> {
  const copy = conflictCopyOf(src, deps.newId(), deps.now());
  await deps.put(copy.meta, copy.data);
  return { id: copy.meta.id, name: copy.meta.name };
}
