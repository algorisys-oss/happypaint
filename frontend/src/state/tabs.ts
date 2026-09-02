/**
 * tabs — the list of open documents.
 *
 * Only one document is live at a time (one `PaintEngine`, one set of GPU
 * textures), so a "tab" is an id and nothing more: switching tears the current
 * document down and rebuilds the next from the session store. That is the whole
 * reason the feature is affordable on a tablet — see `docs/multi-document-spec.md`.
 *
 * The rules below are pure and live apart from the signal, because what happens
 * when you close the active tab, or open one past the cap, is exactly the sort
 * of thing that is easy to get subtly wrong and cheap to pin in a test.
 */

export interface TabsState {
  /** Open documents, left to right. */
  ids: string[];
  activeId: string | null;
  /** Most-recently-active first. Drives eviction at the cap. */
  mru: string[];
}

export const EMPTY_TABS: TabsState = { ids: [], activeId: null, mru: [] };

const touch = (mru: string[], id: string): string[] => [id, ...mru.filter((x) => x !== id)];

/**
 * Open a document: activate it if already open (leaving its position alone —
 * tabs jumping around under the pointer is disorienting), else append it.
 *
 * At the cap, the least-recently-active tab goes. Never the tab being opened,
 * and never the active one, so a cap of 1 still works.
 */
export function openTab(s: TabsState, id: string, max: number): TabsState {
  if (s.ids.includes(id)) return activateTab(s, id);
  const mru = touch(s.mru, id);
  let ids = [...s.ids, id];
  const limit = Math.max(1, Math.floor(max));
  while (ids.length > limit) {
    // Stalest first — the active tab sits at the front of the recency list, so
    // it is never the one chosen. Tabs restored from storage have no recency
    // yet; those fall back to leftmost-first.
    const stalest =
      [...mru].reverse().find((x) => x !== id && ids.includes(x)) ?? ids.find((x) => x !== id);
    if (!stalest) break;
    ids = ids.filter((x) => x !== stalest);
  }
  return { ids, activeId: id, mru: mru.filter((x) => ids.includes(x)) };
}

/** Make an already-open tab active. Tab order never changes. */
export function activateTab(s: TabsState, id: string): TabsState {
  if (!s.ids.includes(id)) return s;
  return { ids: s.ids, activeId: id, mru: touch(s.mru, id) };
}

/**
 * Close a tab. Closing the active one hands over to its right-hand neighbour,
 * then its left — the direction that keeps your place when you close along a
 * row, and what every editor does.
 */
export function closeTab(s: TabsState, id: string): TabsState {
  const at = s.ids.indexOf(id);
  if (at < 0) return s;
  const ids = s.ids.filter((x) => x !== id);
  const mru = s.mru.filter((x) => x !== id);
  if (s.activeId !== id) return { ids, activeId: s.activeId, mru };
  const next = ids[at] ?? ids[at - 1] ?? null;
  return { ids, activeId: next, mru: next ? touch(mru, next) : mru };
}

/**
 * Swap one open document for another **in place** — same position, same
 * recency, same tab.
 *
 * This is what makes a multi-page project affordable: turning a page is a
 * document switch, but a chapter must occupy ONE tab for its life rather than
 * opening a tab per page and evicting everything else at the cap
 * (docs/manga-spec.md P5). Distinct from close-then-open, which would move the
 * tab to the end of the row and disturb the recency order.
 *
 * No-op when `from` is not open. If `to` is already open elsewhere that other
 * tab is removed first, so a page can never appear twice.
 */
export function replaceTab(s: TabsState, from: string, to: string): TabsState {
  const at = s.ids.indexOf(from);
  if (at < 0 || from === to) return s;
  const ids = s.ids.filter((x) => x !== to);
  ids[ids.indexOf(from)] = to;
  const mru = s.mru.filter((x) => x !== from && x !== to);
  const wasActive = s.activeId === from;
  return { ids, activeId: wasActive ? to : s.activeId, mru: wasActive ? [to, ...mru] : mru };
}

/**
 * Drop tabs whose documents are gone (deleted from the gallery, or in another
 * browser tab). Ids only ever refer to documents; nothing here holds one.
 */
export function pruneTabs(s: TabsState, existing: ReadonlySet<string>): TabsState {
  const ids = s.ids.filter((x) => existing.has(x));
  if (ids.length === s.ids.length) return s;
  const mru = s.mru.filter((x) => ids.includes(x));
  const activeId = s.activeId && ids.includes(s.activeId) ? s.activeId : (mru[0] ?? ids[0] ?? null);
  return { ids, activeId, mru };
}

/** The id one step right (+1) or left (−1) of the active tab, wrapping. */
export function cycleTab(s: TabsState, dir: 1 | -1): string | null {
  if (!s.ids.length) return null;
  const at = s.activeId ? s.ids.indexOf(s.activeId) : -1;
  const from = at < 0 ? 0 : at;
  return s.ids[(from + dir + s.ids.length) % s.ids.length] ?? null;
}
