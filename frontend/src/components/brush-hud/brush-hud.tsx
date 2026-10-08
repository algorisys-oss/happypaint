import type { Component } from 'solid-js';
import { createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { brushState } from '../../state/brush-store';
import { docBrushSize } from '../../state/settings-store';
import { viewportState } from '../../state/viewport-store';
import { tipRoundnessOf } from '../../engine/brush/tip-form';

/**
 * BrushHud — transient overlay shown while brush size/opacity/angle changes
 * ([ ] and Shift+[ ] keys or sliders): the brush outline at its on-screen size,
 * flattened by Roundness and turned by Angle, plus the numbers. Fades out
 * shortly after the last change.
 */

const SHOW_MS = 900;

const BrushHud: Component = () => {
  const [visible, setVisible] = createSignal(false);
  /** The angle joins the label only once it has been changed this session. */
  const [angleTouched, setAngleTouched] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flash = () => {
    setVisible(true);
    clearTimeout(timer);
    timer = setTimeout(() => setVisible(false), SHOW_MS);
  };
  // `defer` skips the initial run, so nothing flashes on mount.
  createEffect(on(() => [brushState.size, brushState.opacity], flash, { defer: true }));
  createEffect(
    on(
      () => brushState.tipAngleDeg,
      () => {
        setAngleTouched(true);
        flash();
      },
      { defer: true },
    ),
  );
  onCleanup(() => clearTimeout(timer));

  // Match the on-canvas hover ring exactly: fold in the scaling mode (Screen mode
  // keeps a constant on-screen size, so it must NOT be multiplied by zoom again).
  const diameter = () =>
    Math.min(320, Math.max(4, docBrushSize(brushState.size, viewportState.scale) * viewportState.scale));
  const showAngle = () => angleTouched() || brushState.tipAngleDeg !== 0;
  // The tip angle is counter-clockwise in the document (Photoshop convention),
  // so on screen it is the canvas rotation minus the angle (CSS turns clockwise).
  const nibTransform = () =>
    `rotate(${(viewportState.rotation * 180) / Math.PI - brushState.tipAngleDeg}deg)`;

  return (
    <Show when={visible()}>
      <div class="brush-hud" aria-hidden="true">
        <div
          class="brush-hud__circle"
          classList={{ 'brush-hud__circle--nib': showAngle() }}
          style={{
            width: `${diameter()}px`,
            height: `${Math.max(2, diameter() * tipRoundnessOf(brushState))}px`,
            transform: nibTransform(),
          }}
        />
        <div class="brush-hud__label">
          {Math.round(brushState.size)} px · {Math.round(brushState.opacity * 100)}%
          <Show when={showAngle()}> · {Math.round(brushState.tipAngleDeg)}°</Show>
        </div>
      </div>
    </Show>
  );
};

export default BrushHud;
