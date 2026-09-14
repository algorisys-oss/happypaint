import { createSignal } from 'solid-js';
import { BRUSH_FAVORITES } from '../engine/brush/brush-presets';

/**
 * Brush groups — the user's own sections at the top of the brush library
 * (artist feedback round 15: "a My Brushes group … for quick access without
 * having to search through different categories each time").
 *
 * A group holds brush **ids** (built-in preset ids or saved-brush ids), never
 * copies. So one brush can sit in several groups, editing a saved brush shows
 * up everywhere it is grouped, and "move between groups" is remove-here +
 * insert-there. Procreate copies a built-in brush before it may join a user
 * set, and that duplicate is the part of its model people trip over.
 *
 * Ids whose brush no longer exists (a deleted saved brush) are pruned on
 * delete and skipped at render, so a stale id can never draw an empty tile.
 * Persists to localStorage; first run seeds a "Favourites" group from the
 * long-unused `BRUSH_FAVORITES` so the feature is visible before anyone
 * goes looking for it.
 *
 * The list edits are pure functions over `BrushGroup[]` (tested in
 * `brush-groups.test.ts`); the exported setters apply them and persist.
 */

export interface BrushGroup {
  id: string;
  name: string;
  brushIds: string[];
}

const KEY = 'happypaint:brush-groups';
const FALLBACK_NAME = 'New group';

const withGroup = (groups: BrushGroup[], groupId: string, fn: (ids: string[]) => string[]): BrushGroup[] =>
  groups.map((g) => (g.id === groupId ? { ...g, brushIds: fn(g.brushIds) } : g));

const clampSlot = (index: number | undefined, len: number): number =>
  index === undefined ? len : Math.max(0, Math.min(len, Math.round(index)));

/** Add `brushId` to a group at `index` (default: the end). Already there → unchanged. */
export function addBrushTo(groups: BrushGroup[], groupId: string, brushId: string, index?: number): BrushGroup[] {
  const target = groups.find((g) => g.id === groupId);
  if (!target || target.brushIds.includes(brushId)) return groups;
  return withGroup(groups, groupId, (ids) => {
    const next = [...ids];
    next.splice(clampSlot(index, ids.length), 0, brushId);
    return next;
  });
}

export function removeBrushFrom(groups: BrushGroup[], groupId: string, brushId: string): BrushGroup[] {
  return withGroup(groups, groupId, (ids) => ids.filter((id) => id !== brushId));
}

/** Drop a deleted brush from every group. */
export function pruneBrushFrom(groups: BrushGroup[], brushId: string): BrushGroup[] {
  return groups.map((g) => (g.brushIds.includes(brushId) ? { ...g, brushIds: g.brushIds.filter((id) => id !== brushId) } : g));
}

/**
 * Move a brush out of `fromId` into `toId` at `index`. The index is the drop
 * slot as displayed — counted with the dragged tile still in place — which is
 * what the drag's insertion marker reads, so a within-group move shifts it by
 * one when the tile came from earlier in the list.
 */
export function moveBrushBetween(
  groups: BrushGroup[],
  fromId: string,
  brushId: string,
  toId: string,
  index: number,
): BrushGroup[] {
  const from = groups.find((g) => g.id === fromId);
  const to = groups.find((g) => g.id === toId);
  if (!from || !to) return groups;
  const src = from.brushIds.indexOf(brushId);
  if (src < 0) return groups;
  if (fromId === toId) {
    const slot = clampSlot(index, from.brushIds.length);
    const dest = slot > src ? slot - 1 : slot;
    if (dest === src) return groups;
    return withGroup(groups, fromId, (ids) => {
      const next = ids.filter((id) => id !== brushId);
      next.splice(dest, 0, brushId);
      return next;
    });
  }
  return addBrushTo(removeBrushFrom(groups, fromId, brushId), toId, brushId, index);
}

export function createGroupIn(groups: BrushGroup[], id: string, name: string, brushIds: string[] = []): BrushGroup[] {
  return [...groups, { id, name: name.trim() || FALLBACK_NAME, brushIds: [...new Set(brushIds)] }];
}

export function renameGroupIn(groups: BrushGroup[], groupId: string, name: string): BrushGroup[] {
  const n = name.trim();
  if (!n) return groups;
  return groups.map((g) => (g.id === groupId ? { ...g, name: n } : g));
}

export function deleteGroupIn(groups: BrushGroup[], groupId: string): BrushGroup[] {
  return groups.filter((g) => g.id !== groupId);
}

/** Shift a group one place up (−1) or down (+1); stops at the ends. */
export function moveGroupIn(groups: BrushGroup[], groupId: string, delta: -1 | 1): BrushGroup[] {
  const i = groups.findIndex((g) => g.id === groupId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= groups.length) return groups;
  const next = [...groups];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Validate persisted data. Null when it is not a list at all (→ seed defaults). */
export function sanitizeGroups(raw: unknown): BrushGroup[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: BrushGroup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { id, name, brushIds } = item as Record<string, unknown>;
    if (typeof id !== 'string' || seen.has(id)) continue;
    seen.add(id);
    const list = Array.isArray(brushIds) ? brushIds.filter((b): b is string => typeof b === 'string') : [];
    out.push({
      id,
      name: typeof name === 'string' && name.trim() ? name : FALLBACK_NAME,
      brushIds: [...new Set(list)],
    });
  }
  return out;
}

function load(): BrushGroup[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? sanitizeGroups(JSON.parse(raw)) : null;
    if (parsed) return parsed;
  } catch {
    // unavailable / corrupt — fall through to the seed
  }
  return [{ id: 'favourites', name: 'Favourites', brushIds: [...BRUSH_FAVORITES] }];
}

const [groups, setGroupsSignal] = createSignal<BrushGroup[]>(load());

export const brushGroups = groups;

function commit(next: BrushGroup[]): void {
  if (next === groups()) return;
  setGroupsSignal(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full / unavailable — groups still work for this session
  }
}

function newGroupId(): string {
  return `g_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Create a group (optionally seeded with brushes); returns its id. */
export function createBrushGroup(name: string, brushIds: string[] = []): string {
  const id = newGroupId();
  commit(createGroupIn(groups(), id, name, brushIds));
  return id;
}

export const renameBrushGroup = (groupId: string, name: string): void => commit(renameGroupIn(groups(), groupId, name));
export const deleteBrushGroup = (groupId: string): void => commit(deleteGroupIn(groups(), groupId));
export const moveBrushGroup = (groupId: string, delta: -1 | 1): void => commit(moveGroupIn(groups(), groupId, delta));
export const addBrushToGroup = (groupId: string, brushId: string, index?: number): void =>
  commit(addBrushTo(groups(), groupId, brushId, index));
export const removeBrushFromGroup = (groupId: string, brushId: string): void =>
  commit(removeBrushFrom(groups(), groupId, brushId));
export const moveBrushToGroup = (fromId: string, brushId: string, toId: string, index: number): void =>
  commit(moveBrushBetween(groups(), fromId, brushId, toId, index));
export const pruneBrushFromGroups = (brushId: string): void => commit(pruneBrushFrom(groups(), brushId));
