import { createStore } from 'solid-js/store';
import type { AdjustmentKind, AdjustmentParams } from '../engine/adjustments/adjustment-renderer';

/**
 * Adjustments store — drives the layer-filter UI (Brightness/Contrast,
 * Hue/Saturation/Brightness, Gaussian Blur). The engine owns the pixels and the
 * live preview; this store holds only the session's UI state (which adjustment
 * is open + its params) and dispatches to the engine through a registered
 * handler, mirroring document-store / history-store.
 */

export interface AdjustmentHandler {
  begin(kind: AdjustmentKind): AdjustmentParams | null;
  update(params: AdjustmentParams): void;
  commit(): void;
  cancel(): void;
}

export const ADJUSTMENT_LABELS: Record<AdjustmentKind, string> = {
  'brightness-contrast': 'Brightness & Contrast',
  'hue-saturation': 'Hue, Saturation, Brightness',
  'black-white': 'Black & White',
  invert: 'Invert',
  threshold: 'Threshold',
  posterize: 'Posterize',
  levels: 'Levels',
  curves: 'Curves',
  'color-balance': 'Color Balance',
  'gradient-map': 'Gradient Map',
  'color-to-alpha': 'Color to Alpha',
  'replace-color': 'Replace Color',
  'gaussian-blur': 'Gaussian Blur',
  'motion-blur': 'Motion Blur',
  sharpen: 'Sharpen',
  noise: 'Noise',
  bloom: 'Bloom',
  'chromatic-aberration': 'Chromatic Aberration',
  halftone: 'Halftone',
  glitch: 'Glitch',
  'line-art': 'Line Art (→ new layer)',
  clouds: 'Clouds (→ new layer)',
  fog: 'Fog (→ new layer)',
  smoke: 'Smoke (→ new layer)',
  nebula: 'Nebula (→ new layer)',
  starfield: 'Starfield (→ new layer)',
  lightning: 'Lightning (→ new layer)',
};

/** Display order in the menu (colour adjustments, then filters). */
export const ADJUSTMENT_KINDS: AdjustmentKind[] = [
  'brightness-contrast',
  'hue-saturation',
  'black-white',
  'invert',
  'threshold',
  'posterize',
  'levels',
  'curves',
  'color-balance',
  'gradient-map',
  'color-to-alpha',
  'replace-color',
  'gaussian-blur',
  'motion-blur',
  'sharpen',
  'noise',
  'bloom',
  'chromatic-aberration',
  'halftone',
  'glitch',
  'line-art',
  'clouds',
  'fog',
  'smoke',
  'nebula',
  'starfield',
  'lightning',
];

/** Index where the "filter" group starts (for a menu divider). */
export const ADJUSTMENT_FILTER_START = 12;

/** Index where the procedural "generator" group starts (a second divider). */
export const ADJUSTMENT_GEN_START = 21;

let handler: AdjustmentHandler | null = null;

export function registerAdjustmentHandler(h: AdjustmentHandler | null): void {
  // A new document/canvas takes over; abandon any stale session first.
  if (!h && state.activeKind) handler?.cancel();
  handler = h;
}

const [state, setState] = createStore<{
  menuOpen: boolean;
  activeKind: AdjustmentKind | null;
  params: AdjustmentParams;
  /** Color-to-Alpha eyedropper armed: the next canvas click samples a colour. */
  sampling: boolean;
}>({
  menuOpen: false,
  activeKind: null,
  params: {},
  sampling: false,
});

export const adjustmentsState = state;

/** Arm/disarm the Color-to-Alpha eyedropper (sample the target colour by
 *  clicking the canvas). The canvas consumes the next click while armed. */
export function setAdjustmentSampling(on: boolean): void {
  setState('sampling', on);
}

export function toggleAdjustmentsMenu(open?: boolean): void {
  setState('menuOpen', (cur) => open ?? !cur);
}

/** Begin an adjustment session (no-op if the layer can't be adjusted). */
export function startAdjustment(kind: AdjustmentKind): void {
  const params = handler?.begin(kind) ?? null;
  setState('menuOpen', false);
  if (!params) return;
  setState({ activeKind: kind, params, sampling: false });
  // Render the initial preview (a no-op for identity-default adjustments, but
  // shows the effect immediately for ones like Gradient Map).
  handler?.update(params);
}

/** Patch params and re-render the preview. */
export function setAdjustmentParam(patch: AdjustmentParams): void {
  if (!state.activeKind) return;
  const next = { ...state.params, ...patch };
  setState('params', next);
  handler?.update(next);
}

export function applyAdjustment(): void {
  if (!state.activeKind) return;
  handler?.commit();
  setState({ activeKind: null, params: {}, sampling: false });
}

export function cancelAdjustment(): void {
  if (!state.activeKind) return;
  handler?.cancel();
  setState({ activeKind: null, params: {}, sampling: false });
}
