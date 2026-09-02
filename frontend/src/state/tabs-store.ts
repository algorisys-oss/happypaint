import { createSignal, untrack } from 'solid-js';
import {
  EMPTY_TABS,
  activateTab,
  closeTab,
  cycleTab,
  openTab,
  replaceTab,
  pruneTabs,
  type TabsState,
} from './tabs';
import { settingsState } from './settings-store';

/**
 * tabs-store — the open-documents list, persisted.
 *
 * localStorage, not IndexedDB: this is tiny session UI state, and the strip has
 * to paint before any document has loaded, which rules out an async read. The
 * rules themselves live in `tabs.ts` (pure, tested); this file is the signal,
 * the persistence and the names.
 */

const STORAGE_KEY = 'happypaint.tabs.v1';

function load(): TabsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_TABS;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.ids)) return EMPTY_TABS;
    const ids = parsed.ids.filter((x: unknown): x is string => typeof x === 'string');
    const mru = Array.isArray(parsed.mru)
      ? parsed.mru.filter((x: unknown): x is string => typeof x === 'string' && ids.includes(x))
      : [];
    const activeId = typeof parsed.activeId === 'string' && ids.includes(parsed.activeId)
      ? parsed.activeId
      : (mru[0] ?? ids[0] ?? null);
    return { ids, activeId, mru };
  } catch {
    return EMPTY_TABS; // storage unavailable or corrupt — start clean
  }
}

const [tabs, setTabs] = createSignal<TabsState>(load());
export { tabs };

/** Document names, kept alongside so the strip can label a tab before its
 *  document is loaded. Filled from the gallery listing and on open. */
const [tabNames, setTabNames] = createSignal<Record<string, string>>({});
export { tabNames };

/**
 * Read the current tabs WITHOUT subscribing.
 *
 * These mutators are called from `createEffect` (the editor registers the open
 * document as a tab). An effect that reads a signal and then writes it re-runs
 * itself forever — which is exactly what happened: "Maximum call stack size
 * exceeded" on boot. The mutators take their previous value untracked so they
 * are safe to call from anywhere, effects included.
 */
const current = (): TabsState => untrack(tabs);

function commit(next: TabsState): void {
  setTabs(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* non-fatal — the strip just won't survive a reload */
  }
}

export function openDocumentTab(id: string, name?: string): void {
  if (name) rememberTabName(id, name);
  commit(openTab(current(), id, untrack(() => settingsState.maxOpenTabs)));
}

/**
 * Turn a page: swap one document for another IN PLACE, keeping the tab's
 * position and recency (docs/manga-spec.md P5).
 *
 * A book must occupy ONE tab for its life. Close-then-open would put each page
 * at the far right, shuffle the strip under the pointer on every turn, and — at
 * the 6/12 cap — evict every other document you had open after six page turns.
 */
export function turnDocumentTab(from: string, to: string): void {
  commit(replaceTab(current(), from, to));
}

export function activateDocumentTab(id: string): void {
  commit(activateTab(current(), id));
}

export function closeDocumentTab(id: string): void {
  commit(closeTab(current(), id));
}

/** Drop tabs whose documents no longer exist (deleted here or elsewhere). */
export function pruneDocumentTabs(existing: Iterable<string>): void {
  commit(pruneTabs(current(), new Set(existing)));
}

/** The id one step right (+1) or left (−1) of the active tab, wrapping. */
export function neighbourTab(dir: 1 | -1): string | null {
  return cycleTab(current(), dir);
}

export function rememberTabName(id: string, name: string): void {
  setTabNames((prev) => (prev[id] === name ? prev : { ...prev, [id]: name }));
}

export function tabName(id: string): string {
  return tabNames()[id] ?? 'Untitled';
}

/**
 * The tab a switch is heading to, while the new document loads.
 *
 * A switch is not instant — the outgoing document is torn down and the incoming
 * one rebuilt from its stored tiles (measured at ~0.5 s for a small drawing).
 * The old canvas stays painted throughout, so without this the strip gives no
 * sign that anything is happening.
 *
 * Never cleared: the strip derives "loading" as *this is the tab we are heading
 * to, and it is not the open one yet*, which stops being true on its own. A
 * flag that something has to remember to clear was cleared on the wrong signal
 * twice before this.
 */
const [switchingTo, setSwitchingTo] = createSignal<string | null>(null);
export { switchingTo };

export function beginTabSwitch(id: string): void {
  setSwitchingTo(id);
}

/** True when the strip should be shown at all. */
export function tabsEnabled(): boolean {
  return settingsState.documentTabs;
}
