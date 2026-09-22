import { createSignal } from 'solid-js';

/**
 * Recently used Adjustments-menu items (per viewer, localStorage).
 *
 * The Adjustments menus open on categories (artist feedback round 19), so an
 * effect you reach for repeatedly is two clicks away; the menus' "Recent" row
 * brings the last few back to one. Ids are menu-item ids — an adjustment kind,
 * or a prefixed id for the menus' non-adjustment rows — shared by every
 * Adjustments menu, and each menu shows only the ids it contains.
 */

export const RECENT_MAX = 4;
const KEY = 'happypaint-recent-adjustments';

/** `list` with `id` moved (or added) to the front, capped at RECENT_MAX. */
export function withRecent(list: string[], id: string): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, RECENT_MAX);
}

/** Whatever storage held → a clean, de-duplicated, capped id list. */
export function sanitizeRecent(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw.filter((x): x is string => typeof x === 'string');
  return [...new Set(ids)].slice(0, RECENT_MAX);
}

function load(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitizeRecent(JSON.parse(raw)) : [];
  } catch {
    return []; // unavailable / corrupt — start empty
  }
}

const [recent, setRecent] = createSignal<string[]>(load());

export const recentAdjustments = recent;

export function noteRecentAdjustment(id: string): void {
  const next = withRecent(recent(), id);
  setRecent(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full / unavailable — the list still works for this session
  }
}
