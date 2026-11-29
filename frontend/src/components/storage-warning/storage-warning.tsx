import { createSignal, Show, type Component } from 'solid-js';
import { storageFailure } from '../../storage/idb-open';

/**
 * Shown when the drawings database could not be opened and the app is running
 * on an in-memory one (storage/idb-open.ts). The artist can still paint, Save
 * to a file and Export, but nothing is autosaved past closing the app, and they
 * need to know that before they start, not after.
 *
 * Floating card, not a strip in the page flow: the page is a fixed 100% height
 * and a strip would push the editor's bottom bar off screen. Mounted once in
 * the app shell, so it shows on the gallery and in the editor.
 */
export const StorageWarning: Component = () => {
  const [dismissed, setDismissed] = createSignal(false);
  const [details, setDetails] = createSignal(false);
  return (
    <Show when={storageFailure() && !dismissed()}>
      <div class="storage-warning" role="alert">
        <p class="storage-warning__title">Autosave is off for this session</p>
        <p>
          HappyPaint could not open its saved drawings, so it is keeping your work in memory only. You can draw
          as usual, but anything you don't save is lost when you close the app. Use <strong>Save</strong> or{' '}
          <strong>Export</strong> to keep your work.
        </p>
        <Show when={details()}>
          <p class="storage-warning__details">
            This usually means the saved data was written by a newer version of the app, or the browser is blocking
            storage (for example in a private window). Your saved drawings were not changed.
            <code>{storageFailure()?.message}</code>
          </p>
        </Show>
        <div class="storage-warning__actions">
          <button type="button" class="button button--primary" onClick={() => setDismissed(true)}>
            Got it
          </button>
          <button type="button" class="storage-warning__toggle" onClick={() => setDetails(!details())}>
            {details() ? 'Hide details' : 'Details'}
          </button>
        </div>
      </div>
    </Show>
  );
};
