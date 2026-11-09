import { createSignal } from 'solid-js';

/**
 * brush-library-prefs — two small per-device conveniences for the Brushes
 * panel (artist feedback round 34):
 *
 * - **Recently used**: the last brushes picked from the library, kept per tool
 *   so the eraser's recent list holds erasers and the brush's holds brushes.
 * - **Collapsed sections**: which section headers (a category, a brush group,
 *   My brushes, Recent) are folded shut.
 *
 * Both are ids only, in localStorage. Ids that no longer resolve (a deleted
 * saved brush or group) are skipped where they are shown, not here.
 */

const RECENT_KEY = 'happypaint-brush-recent';
const COLLAPSED_KEY = 'happypaint-brush-sections-collapsed';
export const RECENT_MAX = 8;

/** The recent list a tool keeps: erasers and smudges apart from brushes. */
export function recentToolKey(tool: string): string {
  return tool === 'eraser' || tool === 'smudge' ? tool : 'brush';
}

/** `id` moved to the front of `list`, once, capped at `max`. */
export function pushRecent(list: readonly string[], id: string, max = RECENT_MAX): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full / unavailable: still works for this session
  }
}

/** Untrusted storage → `{ tool: id[] }`, strings only, capped. */
export function sanitizeRecent(v: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, list] of Object.entries(v as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    out[k] = [...new Set(list.filter((x): x is string => typeof x === 'string'))].slice(0, RECENT_MAX);
  }
  return out;
}

const [recent, setRecent] = createSignal<Record<string, string[]>>(sanitizeRecent(readJson(RECENT_KEY)));

/** The tool's recent brush ids, newest first. */
export const recentBrushIds = (tool: string): string[] => recent()[recentToolKey(tool)] ?? [];

/** Note a brush picked from the library while `tool` is active. */
export function noteRecentBrush(tool: string, id: string): void {
  if (!id) return;
  const key = recentToolKey(tool);
  const next = { ...recent(), [key]: pushRecent(recent()[key] ?? [], id) };
  setRecent(next);
  writeJson(RECENT_KEY, next);
}

const initialCollapsed = readJson(COLLAPSED_KEY);
const [collapsed, setCollapsed] = createSignal<Set<string>>(
  new Set(Array.isArray(initialCollapsed) ? initialCollapsed.filter((x): x is string => typeof x === 'string') : []),
);

export const isSectionCollapsed = (key: string): boolean => collapsed().has(key);

export function toggleSectionCollapsed(key: string): void {
  const next = new Set(collapsed());
  if (next.has(key)) next.delete(key);
  else next.add(key);
  setCollapsed(next);
  writeJson(COLLAPSED_KEY, [...next]);
}
