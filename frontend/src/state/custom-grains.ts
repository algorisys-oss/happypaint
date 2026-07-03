import { createSignal } from 'solid-js';
import { grainToBase64, imageToGrain, registerGrain } from '../engine/brush/brush-grain';

/**
 * Custom grain library — user-imported texture/tooth patterns, persisted to
 * localStorage and registered as runtime grains so the brush grain picker and
 * `getGrain()` resolve them (mirrors custom fonts / captured tips). A grain is a
 * SIZE² grayscale tooth map stored as base64; the renderer caches the GL texture
 * by id. Imported images are reduced to luminance via `imageToGrain`.
 */

export interface CustomGrain {
  id: string;
  name: string;
  /** base64 of the SIZE² grayscale bytes. */
  tex: string;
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

function persist(list: CustomGrain[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full/unavailable — keep the in-memory list working anyway.
  }
}

const initial = load();
// Re-register persisted grains so getGrain()/the picker resolve them on startup.
for (const g of initial) registerGrain(g.id, g.tex, g.name);

const [grains, setGrains] = createSignal<CustomGrain[]>(initial);

export const customGrains = grains;

function newId(): string {
  return `customgrain:${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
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
  const grain: CustomGrain = { id: newId(), name, tex: grainToBase64(data) };
  registerGrain(grain.id, grain.tex, grain.name);
  const next = [...grains(), grain];
  setGrains(next);
  persist(next);
  return grain;
}

/** Register + persist a grain from raw SIZE² grayscale bytes (brush-file import). */
export function addGrainFromData(name: string, data: Uint8Array): CustomGrain {
  const grain: CustomGrain = {
    id: newId(),
    name: name.trim().slice(0, 24) || 'Texture',
    tex: grainToBase64(data),
  };
  registerGrain(grain.id, grain.tex, grain.name);
  const next = [...grains(), grain];
  setGrains(next);
  persist(next);
  return grain;
}

export function removeCustomGrain(id: string): void {
  const next = grains().filter((g) => g.id !== id);
  setGrains(next);
  persist(next);
}
