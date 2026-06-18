import type { Component } from 'solid-js';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { brushState } from '../../state/brush-store';
import { viewportState } from '../../state/viewport-store';

/**
 * BrushHud — transient overlay shown while brush size/opacity changes
 * ([ ] keys or sliders): a circle previewing the on-screen brush diameter
 * plus the numbers. Fades out shortly after the last change.
 */

const SHOW_MS = 900;

const BrushHud: Component = () => {
  const [visible, setVisible] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = true;

  createEffect(() => {
    void brushState.size;
    void brushState.opacity;
    if (first) {
      first = false; // don't flash on mount
      return;
    }
    setVisible(true);
    clearTimeout(timer);
    timer = setTimeout(() => setVisible(false), SHOW_MS);
  });
  onCleanup(() => clearTimeout(timer));

  const diameter = () => Math.min(320, Math.max(4, brushState.size * viewportState.scale));

  return (
    <Show when={visible()}>
      <div class="brush-hud" aria-hidden="true">
        <div class="brush-hud__circle" style={{ width: `${diameter()}px`, height: `${diameter()}px` }} />
        <div class="brush-hud__label">
          {Math.round(brushState.size)} px · {Math.round(brushState.opacity * 100)}%
        </div>
      </div>
    </Show>
  );
};

export default BrushHud;
