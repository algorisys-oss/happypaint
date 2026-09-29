/**
 * The New Canvas dialog's saved sizes, as pure list operations so the naming
 * rules are testable apart from the dialog (artist feedback round 21: saved
 * sizes had no names and couldn't be renamed).
 */
export interface SizePreset {
  id: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
}

/** How many saved sizes are kept, newest first. */
export const MAX_SAVED = 12;

export const savedPresetId = (w: number, h: number, dpi: number): string => `s${w}x${h}@${dpi}`;

/**
 * Add a size at the front. Saving a size + DPI that is already there moves it
 * to the front instead of adding a row, and keeps the name it was given unless
 * a new one is passed.
 */
export function addSavedPreset(
  list: SizePreset[],
  w: number,
  h: number,
  dpi: number,
  name = '',
): SizePreset[] {
  const id = savedPresetId(w, h, dpi);
  const prev = list.find((p) => p.id === id);
  const entry: SizePreset = { id, name: name.trim() || prev?.name || '', width: w, height: h, dpi };
  return [entry, ...list.filter((p) => p.id !== id)].slice(0, MAX_SAVED);
}

/** Rename in place. An empty name clears it; the card then shows only W × H. */
export function renameSavedPreset(list: SizePreset[], id: string, name: string): SizePreset[] {
  const clean = name.trim().slice(0, 40);
  return list.map((p) => (p.id === id ? { ...p, name: clean } : p));
}

export function removeSavedPreset(list: SizePreset[], id: string): SizePreset[] {
  return list.filter((p) => p.id !== id);
}
