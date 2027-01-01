import type { BrushSettings } from '../../engine/brush/brush-presets';
import { removeCustomBrush, type CustomBrush } from '../../state/custom-brushes';
import { flashNotice } from '../../state/ui-store';
import { encodeHappyBrush } from '../../storage/happybrush';
import { fallbackNote, saveRendered } from '../../storage/save-file';
import { askConfirm } from '../ask-dialog/ask';

/** Save `settings` as a `.happybrush` file (the open format), asking where. */
export async function exportHappyBrush(name: string, settings: BrushSettings): Promise<void> {
  try {
    const filename = `${name.replace(/[^\w\- ]+/g, '').trim() || 'brush'}.happybrush`;
    const out = await saveRendered(
      filename,
      { description: 'HappyPaint brush', mime: 'application/octet-stream', ext: '.happybrush' },
      () => encodeHappyBrush(name, settings),
    );
    const note = fallbackNote(out);
    if (note) flashNotice(note, 6000);
  } catch {
    flashNotice('Could not export that brush');
  }
}

/** Export a saved brush: its settings, without the library's own id and tip copy. */
export function exportSavedBrush(brush: CustomBrush): Promise<void> {
  const { id: _id, name: _name, tip: _tip, ...settings } = brush;
  return exportHappyBrush(brush.name, settings);
}

/**
 * Delete a saved brush after asking (artist feedback round 53: Delete sits in
 * the brush's menu, one row from Add to Favourites, and cannot be undone).
 * Resolves true when the brush was deleted.
 */
export async function deleteSavedBrush(brush: Pick<CustomBrush, 'id' | 'name'>): Promise<boolean> {
  const yes = await askConfirm({
    title: `Delete “${brush.name}”?`,
    message: 'The brush leaves your library and every group it is in. This cannot be undone. Drawings made with it do not change.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (yes) removeCustomBrush(brush.id);
  return yes;
}
