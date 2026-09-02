import { createStore } from 'solid-js/store';
import {
  addPage,
  EMPTY_PROJECT,
  movePage,
  pageNumber,
  pageStep,
  removePage,
  repairProject,
  spreads,
  type ProjectState,
} from './project';
import {
  getProject,
  listDocuments,
  saveProject,
  setDocumentProject,
  type StoredProject,
} from '../storage/document-db';

/**
 * project-store — the book currently open, if any (docs/manga-spec.md P5).
 *
 * Holds metadata only, like every other store here: an ordered list of page
 * document ids and how they read. Pages are ordinary documents, so a page turn
 * is a document switch and reuses that path wholesale rather than inventing a
 * second one.
 *
 * **Undo does not survive a page turn.** A document switch tears down the
 * `PaintEngine` (the keyed remount in `editor.tsx`), and history lives in the
 * engine. This is exactly what switching TABS already does today, so pages
 * inherit an existing limitation rather than introducing one — and it is what
 * Procreate does too, where undo is per-canvas. Keeping it would mean either
 * holding a second engine's textures resident (tens of MB per page) or
 * serialising pixel snapshots to disk; neither is worth it until someone hits
 * the wall in real use. Your work is never at risk: the save queue flushes
 * before the switch.
 */

const [state, setState] = createStore<{
  /** The open book's id, or null when a plain document is open. */
  id: string | null;
  name: string;
  project: ProjectState;
  /** Size new pages are created at. */
  pageSpec: { width: number; height: number; dpi?: number };
  /** True while a page turn is in flight, so the UI can show it. */
  turning: boolean;
}>({
  id: null,
  name: '',
  project: EMPTY_PROJECT,
  pageSpec: { width: 1600, height: 1200 },
  turning: false,
});

export const projectState = state;

/** Forget the open book — called when a plain document is opened. */
export function closeProject(): void {
  setState({ id: null, name: '', project: EMPTY_PROJECT, turning: false });
}

/**
 * Load a book and reconcile it against the documents that actually exist.
 *
 * Pages can vanish underneath a project — deleted from the gallery, or in
 * another tab — so `pageIds` is authoritative for ORDER but not for existence.
 * A repair that drops anything is written straight back, so the book does not
 * re-reconcile the same missing page on every open.
 */
export async function openProject(id: string): Promise<StoredProject | null> {
  const stored = await getProject(id);
  if (!stored) return null;
  const existing = new Set((await listDocuments()).map((d) => d.id));
  const loaded: ProjectState = {
    pageIds: stored.pageIds,
    layout: stored.layout,
    readingDirection: stored.readingDirection ?? 'ltr',
    startsOn: stored.startsOn ?? 'right',
  };
  const repaired = repairProject(loaded, existing);
  setState({
    id: stored.id,
    name: stored.name,
    project: repaired,
    pageSpec: stored.pageSpec,
    turning: false,
  });
  if (repaired !== loaded) await persist();
  return stored;
}

/** Write the open book back. No-op when no book is open. */
export async function persist(): Promise<void> {
  if (!state.id) return;
  await saveProject({
    id: state.id,
    name: state.name,
    layout: state.project.layout,
    pageIds: [...state.project.pageIds],
    pageSpec: { ...state.pageSpec },
    readingDirection: state.project.readingDirection,
    startsOn: state.project.startsOn,
    updatedAt: Date.now(),
  });
}

/** Add a page document to the open book, at `at` or appended. */
export async function addProjectPage(docId: string, at?: number): Promise<void> {
  if (!state.id) return;
  setState('project', (p) => addPage(p, docId, at));
  await Promise.all([persist(), setDocumentProject(docId, state.id)]);
}

/** Drop a page from the book. The document itself survives as a plain drawing. */
export async function removeProjectPage(docId: string): Promise<void> {
  if (!state.id) return;
  setState('project', (p) => removePage(p, docId));
  await Promise.all([persist(), setDocumentProject(docId, undefined)]);
}

/** Reorder a page. `to` is measured against the list WITHOUT the moved page. */
export async function moveProjectPage(docId: string, to: number): Promise<void> {
  if (!state.id) return;
  setState('project', (p) => movePage(p, docId, to));
  await persist();
}

/**
 * Reorder without writing.
 *
 * A drag crosses several pages on its way, and each crossing reorders the strip
 * so it follows your finger. Persisting every one of those would be a storage
 * write per page you slide past, for orders nobody asked to keep — so the drag
 * moves in memory and `persist()` runs once, on release.
 */
export function reorderPageLive(docId: string, to: number): void {
  if (!state.id) return;
  setState('project', (p) => movePage(p, docId, to));
}

/** 1-based page number of a document in the open book, or null. */
export function currentPageNumber(docId: string): number | null {
  return pageNumber(state.project, docId);
}

/** The neighbouring page id in reading order, or null at either end. */
export function neighbourPage(docId: string, dir: 1 | -1): string | null {
  return pageStep(state.project, docId, dir);
}

export function pageCount(): number {
  return state.project.pageIds.length;
}

export function projectSpreads() {
  return spreads(state.project);
}

export function setTurning(v: boolean): void {
  setState('turning', v);
}

/** Change how the book reads; both settings re-pair every spread. */
export async function setReadingDirection(d: 'ltr' | 'rtl'): Promise<void> {
  setState('project', 'readingDirection', d);
  await persist();
}

export async function setStartsOn(s: 'left' | 'right'): Promise<void> {
  setState('project', 'startsOn', s);
  await persist();
}

export async function renameProject(name: string): Promise<void> {
  setState('name', name);
  await persist();
}
