import { createSignal } from 'solid-js';
import { cloneStyles, type LayerStyles } from '../engine/styles/layer-styles';
import { BUILTIN_STYLES, parseStylePresets, type StylePreset } from '../engine/styles/style-presets';

/**
 * The artist's saved layer styles (Photoshop's Styles panel). localStorage,
 * like gradient presets and palettes: a personal kit that every drawing
 * shares. The built-ins live in engine/styles/style-presets.ts and are never
 * stored, so they can't be lost or edited.
 */

const STORAGE_KEY = 'happypaint-styles';

function load(): StylePreset[] {
  try {
    return parseStylePresets(localStorage.getItem(STORAGE_KEY));
  } catch {
    return []; // storage blocked
  }
}

const [presets, setPresets] = createSignal<StylePreset[]>(load());

function persist(list: StylePreset[]): void {
  setPresets(list);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* storage full/unavailable — the preset still lives this session */
  }
}

/** The artist's own presets. */
export const userStylePresets = presets;

/** Built-ins first, then the artist's own. */
export function allStylePresets(): StylePreset[] {
  return [...BUILTIN_STYLES, ...presets()];
}

/** Save a style under a name; returns the new preset's id. */
export function saveStylePreset(name: string, styles: LayerStyles): string {
  const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const preset: StylePreset = { id, name: name.trim() || `Style ${presets().length + 1}`, styles: cloneStyles(styles)! };
  persist([...presets(), preset]);
  return id;
}

/** Delete one of the artist's presets (built-ins can't be). */
export function deleteStylePreset(id: string): void {
  if (!presets().some((p) => p.id === id)) return;
  persist(presets().filter((p) => p.id !== id));
}
