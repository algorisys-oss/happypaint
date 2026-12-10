import type { Component } from 'solid-js';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import X from 'lucide-solid/icons/x';
import ImageIcon from 'lucide-solid/icons/image';
import Download from 'lucide-solid/icons/download';
import { pushEscape } from '../../utils/escape-stack';
import { readSavedPicture, type SavedPicture } from '../../storage/happypaint-file';
import { saveFileAs } from '../../storage/save-file';
import './saved-picture-dialog.css';

/**
 * SavedPictureDialog — the picture a `.happypaint` file was saved with (review
 * R4), shown read-only when happypaint can't open the drawing itself: a file
 * from a newer version, or one too damaged to read. The artist sees their
 * work and can export it as a PNG instead of meeting only an error.
 *
 * Mounted once in the app shell; every place that opens a file calls
 * `offerSavedPicture` from its catch.
 */

interface Shown extends SavedPicture {
  /** Why the drawing itself didn't open (the import error's message). */
  reason: string;
  /** Object URL of `png`, revoked when the dialog closes. */
  url: string;
}

const [shown, setShown] = createSignal<Shown | null>(null);

function close(): void {
  const s = shown();
  if (s) URL.revokeObjectURL(s.url);
  setShown(null);
}

/**
 * After a `.happypaint` file failed to open with `err`: if it holds a saved
 * picture, show it and return true; otherwise return false (the caller then
 * reports the error as before).
 */
export async function offerSavedPicture(file: Blob, fallbackName: string, err: unknown): Promise<boolean> {
  const pic = await readSavedPicture(file);
  if (!pic) return false;
  close();
  const name = pic.name ?? fallbackName.replace(/\.happypaint$/i, '');
  setShown({ ...pic, name, reason: err instanceof Error ? err.message : String(err), url: URL.createObjectURL(pic.png) });
  return true;
}

const SavedPictureDialog: Component = () => {
  createEffect(() => {
    if (shown()) onCleanup(pushEscape(() => close()));
  });

  const exportPng = async () => {
    const s = shown();
    if (!s) return;
    await saveFileAs(s.png, `${s.name || 'drawing'}.png`, { description: 'PNG image', mime: 'image/png', ext: '.png' });
  };

  return (
    <Show when={shown()}>
      {(s) => (
        <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
          <div class="dialog dialog--saved-picture" role="dialog" aria-modal="true" aria-label="Saved picture">
            <header class="saved-picture__head">
              <ImageIcon size={18} class="saved-picture__head-icon" />
              <h2 class="dialog__title">{s().name || 'Drawing'}</h2>
              <button class="saved-picture__close" onClick={() => close()} aria-label="Close" data-tip="Close">
                <X size={18} />
              </button>
            </header>
            <p class="saved-picture__reason" data-testid="saved-picture-reason">{s().reason}</p>
            <p class="saved-picture__note">
              This is the picture the file was saved with ({s().width} × {s().height} px). It can be
              viewed and exported here, but not edited.
            </p>
            <div class="saved-picture__frame">
              <img src={s().url} alt={`The saved picture of ${s().name || 'the drawing'}`} data-testid="saved-picture-image" />
            </div>
            <div class="dialog__actions">
              <button class="button" onClick={() => close()}>Close</button>
              <button class="button button--primary" onClick={() => void exportPng()}>
                <Download size={16} /> Export as PNG
              </button>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
};

export default SavedPictureDialog;
