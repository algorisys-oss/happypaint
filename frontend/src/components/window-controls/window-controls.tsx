import type { Component } from 'solid-js';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import Minus from 'lucide-solid/icons/minus';
import Square from 'lucide-solid/icons/square';
import Copy from 'lucide-solid/icons/copy';
import X from 'lucide-solid/icons/x';
import AppLogo from '../app-logo/app-logo';

/**
 * The desktop app's own title bar (Linux and Windows).
 *
 * The desktop shell turns the system title bar off there
 * (`desktop/src-tauri/src/lib.rs`), so the app draws minimise / maximise /
 * close itself and lets the window be dragged by its header: the editor's
 * first row, or the slim `DesktopTitleBar` strip on every other page. macOS
 * keeps its native title bar and traffic lights, and a browser never sees any
 * of this — both fall out of `CUSTOM_TITLE_BAR`.
 *
 * Dragging and double-click-to-maximise come from Tauri's own script: an
 * element marked `data-tauri-drag-region="deep"` drags from anywhere inside
 * it except buttons, links and fields, which keep working as usual.
 */

interface TauriWindow {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  onResized(handler: () => void): Promise<() => void>;
}

const tauriWindow = (): TauriWindow | undefined =>
  (globalThis as { __TAURI__?: { window?: { getCurrentWindow?: () => TauriWindow } } }).__TAURI__?.window?.getCurrentWindow?.();

/** True in the desktop app on Linux and Windows, where the app draws its own title bar. */
export const CUSTOM_TITLE_BAR =
  typeof navigator !== 'undefined' && !!tauriWindow() && !/Mac|iPhone|iPad/.test(navigator.userAgent);

/** Spread onto an element to make it (and its non-interactive children) drag the window. */
export const dragRegion = (): { 'data-tauri-drag-region'?: string } =>
  CUSTOM_TITLE_BAR ? { 'data-tauri-drag-region': 'deep' } : {};

/** Minimise · maximise/restore · close. Renders nothing outside the desktop app. */
export const WindowControls: Component = () => {
  const [maximized, setMaximized] = createSignal(false);
  let unlisten: (() => void) | undefined;
  onCleanup(() => unlisten?.());
  onMount(() => {
    const win = tauriWindow();
    if (!win) return;
    const refresh = () => void win.isMaximized().then(setMaximized, () => {});
    refresh();
    void win.onResized(refresh).then(
      (off) => (unlisten = off),
      () => {},
    );
  });
  const run = (fn: (w: TauriWindow) => Promise<void>) => () => {
    const win = tauriWindow();
    if (win) void fn(win).catch((e) => console.warn('[window]', e));
  };

  return (
    <Show when={CUSTOM_TITLE_BAR}>
      <div class="window-controls">
        <button class="window-controls__btn" aria-label="Minimise" data-tip="Minimise" onClick={run((w) => w.minimize())}>
          <Minus size={16} />
        </button>
        <button
          class="window-controls__btn"
          aria-label={maximized() ? 'Restore' : 'Maximise'}
          data-tip={maximized() ? 'Restore' : 'Maximise'}
          onClick={run((w) => w.toggleMaximize())}
        >
          <Show when={maximized()} fallback={<Square size={13} />}>
            <Copy size={13} />
          </Show>
        </button>
        <button
          class="window-controls__btn window-controls__btn--close"
          aria-label="Close"
          data-tip="Close"
          onClick={run((w) => w.close())}
        >
          <X size={16} />
        </button>
      </div>
    </Show>
  );
};

/** The title bar for pages without an editor header (gallery, manual, …). */
export const DesktopTitleBar: Component = () => (
  <div class="desktop-titlebar" {...dragRegion()}>
    <AppLogo size={22} />
    <span class="desktop-titlebar__name">HappyPaint</span>
    <WindowControls />
  </div>
);
