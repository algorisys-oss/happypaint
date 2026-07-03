import { createSignal } from 'solid-js';
import { grainToBase64, imageToGrain, registerGrain } from '../engine/brush/brush-grain';
import { deleteAsset, loadAssets, putAsset } from '../storage/brush-asset-db';

/**
 * Custom grain library — user-imported texture/tooth patterns, registered as
 * runtime grains so the brush grain picker and `getGrain()` resolve them
 * (mirrors custom fonts / captured tips). A grain is a SIZE² grayscale tooth
 * map; imported images are reduced to luminance via `imageToGrain`.
 *
 * Storage split (v0.129.4, same as custom-brushes): metadata (id, name) in
 * localStorage for synchronous startup, the texture bytes (~87 KB base64) in
 * IndexedDB (`storage/brush-asset-db.ts` `grains` store). Legacy records
 * carry the texture inline (`tex`) and migrate on first load; inline is also
 * the fallback when IndexedDB is unavailable.
 */

export interface CustomGrain {
  id: string;
  name: string;
  /** Inline base64 texture — legacy records and the no-IndexedDB fallback. */
  tex?: string;
}

const KEY = 'happypaint:grains';

function load(): CustomGrain[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function persist(list: CustomGrain[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    // storage full/unavailable — keep the in-memory list working anyway.
    return false;
  }
}

const initial = load();
// Legacy inline textures resolve immediately (and migrate below); IndexedDB
// textures register when the async load lands.
for (const g of initial) if (g.tex) registerGrain(g.id, g.tex, g.name);

const [grains, setGrains] = createSignal<CustomGrain[]>(initial);

export const customGrains = grains;

void (async () => {
  const assets = await loadAssets('grains');
  const byId = new Map(grains().map((g) => [g.id, g]));
  for (const a of assets) {
    const meta = byId.get(a.id);
    if (meta) registerGrain(a.id, a.data, meta.name);
  }
  // Migrate legacy inline textures into IndexedDB, then strip them.
  const legacy = grains().filter((g) => g.tex);
  if (legacy.length === 0) return;
  const moved = new Set<string>();
  for (const g of legacy) {
    if (await putAsset('grains', g.id, g.tex!)) moved.add(g.id);
  }
  if (moved.size > 0) {
    const next = grains().map((g) => {
      if (!moved.has(g.id)) return g;
      const { tex: _tex, ...rest } = g;
      return rest as CustomGrain;
    });
    setGrains(next);
    persist(next);
  }
})();

function newId(): string {
  return `customgrain:${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Register + persist a grain from raw SIZE² grayscale bytes. */
function addGrain(name: string, data: Uint8Array): CustomGrain {
  const base64 = grainToBase64(data);
  const grain: CustomGrain = { id: newId(), name: name.trim().slice(0, 24) || 'Texture' };
  registerGrain(grain.id, base64, grain.name);
  const next = [...grains(), grain];
  setGrains(next);
  persist(next);
  void putAsset('grains', grain.id, base64).then((ok) => {
    if (ok) return;
    // Inline fallback: keep the texture in the metadata blob.
    const withTex = grains().map((g) => (g.id === grain.id ? { ...g, tex: base64 } : g));
    setGrains(withTex);
    persist(withTex);
  });
  return grain;
}

/** Load an image file into an HTMLImageElement (object URL, revoked after decode). */
function loadImage(file: File): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** Import a texture image (PNG/JPEG/…) as a custom grain. Returns it, or null. */
export async function addGrainFromFile(file: File): Promise<CustomGrain | null> {
  const img = await loadImage(file);
  if (!img || !img.width || !img.height) return null;
  const data = imageToGrain(img, img.width, img.height);
  if (!data) return null;
  const name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 24) || 'Texture';
  return addGrain(name, data);
}

/** Register + persist a grain from raw SIZE² grayscale bytes (brush-file import). */
export function addGrainFromData(name: string, data: Uint8Array): CustomGrain {
  return addGrain(name, data);
}

export function removeCustomGrain(id: string): void {
  const next = grains().filter((g) => g.id !== id);
  setGrains(next);
  persist(next);
  void deleteAsset('grains', id);
}
