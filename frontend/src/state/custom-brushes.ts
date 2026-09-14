import { createSignal } from 'solid-js';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { registerImageTip } from '../engine/brush/brush-tips';
import { deleteAsset, loadAssets, putAsset } from '../storage/brush-asset-db';
import { invalidateThumbnail } from '../components/brush-panel/brush-thumbnail';
import { pruneBrushFromGroups } from './brush-groups';

/**
 * Custom brush library — user-saved brushes. A brush is a full BrushSettings
 * snapshot plus an id and name; the brush store applies one via applyBrush().
 *
 * Storage is split (v0.129.4): the small metadata list (settings, names, ids)
 * persists to localStorage so it loads synchronously at startup, while the
 * heavy tip bitmaps (captured/imported 128² masks, ~22 KB base64 each) live in
 * IndexedDB (`storage/brush-asset-db.ts`, keyed by `tipId = 'custom:<id>'`) —
 * localStorage's ~5 MB quota capped the library at a couple hundred tips (one
 * imported .abr pack blew past it). Tips register as image tips when the
 * async IndexedDB load lands (ms after startup); until then getTip falls back
 * to Round. If IndexedDB is unavailable, the tip is kept inline on the brush
 * record (`tip`, the pre-0.129.4 format) — which is also the legacy on-disk
 * format, migrated to IndexedDB on first load.
 */

export type CustomBrush = BrushSettings & {
  id: string;
  name: string;
  /** Inline base64 tip — legacy records and the no-IndexedDB fallback only. */
  tip?: string;
};

const KEY = 'happypaint:brushes';

function load(): CustomBrush[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/** Persist the metadata list. Returns false on quota/unavailability. */
function persist(list: CustomBrush[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    // storage full / unavailable — keep the in-memory list working anyway.
    return false;
  }
}

const initial = load();
// Legacy inline tips resolve immediately (and migrate below); IndexedDB tips
// register as soon as the async load lands.
for (const b of initial) if (b.tip) registerImageTip(b.tipId, b.tip);

const [brushes, setBrushes] = createSignal<CustomBrush[]>(initial);

export const customBrushes = brushes;

void (async () => {
  const assets = await loadAssets('tips');
  const known = new Set(brushes().map((b) => b.tipId));
  for (const a of assets) {
    if (!known.has(a.id)) continue; // orphan (brush deleted mid-write) — ignore
    registerImageTip(a.id, a.data);
  }
  // A thumbnail rendered before its tip arrived shows the Round fallback —
  // re-render those.
  const stored = new Set(assets.map((a) => a.id));
  for (const b of brushes()) if (stored.has(b.tipId)) invalidateThumbnail(b.id);

  // One-way migration: move legacy inline tips into IndexedDB, then strip
  // them from localStorage (only once the write is confirmed).
  const legacy = brushes().filter((b) => b.tip);
  if (legacy.length === 0) return;
  const moved = new Set<string>();
  for (const b of legacy) {
    if (await putAsset('tips', b.tipId, b.tip!)) moved.add(b.id);
  }
  if (moved.size > 0) {
    const next = brushes().map((b) => {
      if (!moved.has(b.id)) return b;
      const { tip: _tip, ...rest } = b;
      return rest as CustomBrush;
    });
    setBrushes(next);
    persist(next);
  }
})();

function newId(): string {
  return `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function addCustomBrush(name: string, settings: BrushSettings): CustomBrush {
  const brush: CustomBrush = { ...settings, id: newId(), name: name.trim() || 'Brush' };
  const next = [...brushes(), brush];
  setBrushes(next);
  persist(next);
  return brush;
}

/** Re-persist `brush` with its tip inline — the no-IndexedDB fallback. */
function inlineTip(id: string, tipBase64: string): void {
  const next = brushes().map((b) => (b.id === id ? { ...b, tip: tipBase64 } : b));
  setBrushes(next);
  persist(next);
}

/**
 * Save a brush whose tip was captured from the canvas: registers the 128²
 * coverage bitmap as an image tip, points the brush's `tipId` at it, and
 * writes the bitmap to IndexedDB (inline-fallback if that fails).
 */
export function addCapturedBrush(name: string, settings: BrushSettings, tipBase64: string): CustomBrush {
  const id = newId();
  const tipId = `custom:${id}`;
  registerImageTip(tipId, tipBase64);
  const brush: CustomBrush = { ...settings, tipId, id, name: name.trim() || 'Brush' };
  const next = [...brushes(), brush];
  setBrushes(next);
  persist(next);
  void putAsset('tips', tipId, tipBase64).then((ok) => {
    if (!ok) inlineTip(id, tipBase64);
  });
  return brush;
}

/**
 * Batch-add brushes from a file import: one signal update + one metadata
 * persist for the whole pack, tips to IndexedDB. Returns whether everything
 * survived persistence (with IndexedDB this is the norm even for
 * multi-hundred-tip packs; false only when both IndexedDB and the inline
 * localStorage fallback failed).
 */
export async function addImportedBrushes(
  items: { name: string; settings: BrushSettings; tip?: string }[],
): Promise<{ persisted: boolean; created: CustomBrush[] }> {
  const created = items.map(({ name, settings, tip }): CustomBrush & { pendingTip?: string } => {
    const id = newId();
    const brush: CustomBrush & { pendingTip?: string } = {
      ...settings,
      id,
      name: name.trim() || 'Brush',
    };
    if (tip) {
      brush.tipId = `custom:${id}`;
      brush.pendingTip = tip;
      registerImageTip(brush.tipId, tip);
    }
    return brush;
  });

  for (const b of created) {
    if (!b.pendingTip) continue;
    // Inline-fallback tips join the metadata blob below, so a successful
    // metadata persist covers them too (at the old quota risk).
    if (!(await putAsset('tips', b.tipId, b.pendingTip))) b.tip = b.pendingTip;
    delete b.pendingTip;
  }

  const next = [...brushes(), ...(created as CustomBrush[])];
  setBrushes(next);
  return { persisted: persist(next), created: created as CustomBrush[] };
}

/** Patch a stored brush's settings (post-import fixups like dual-tip links). */
export function patchCustomBrush(id: string, patch: Partial<BrushSettings>): void {
  const next = brushes().map((b) => (b.id === id ? { ...b, ...patch } : b));
  setBrushes(next);
  persist(next);
}

export function removeCustomBrush(id: string): void {
  const gone = brushes().find((b) => b.id === id);
  const next = brushes().filter((b) => b.id !== id);
  setBrushes(next);
  persist(next);
  if (gone?.tipId.startsWith('custom:')) void deleteAsset('tips', gone.tipId);
  pruneBrushFromGroups(id); // a group must never hold a tile for a brush that is gone
}
