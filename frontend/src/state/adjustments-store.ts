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
  'selective-color': 'Selective Color+',
  'gaussian-blur': 'Gaussian Blur',
  'motion-blur': 'Motion Blur',
  sharpen: 'Sharpen',
  noise: 'Noise',
  bloom: 'Bloom',
  'chromatic-aberration': 'Chromatic Aberration',
  halftone: 'Halftone',
  tone: 'Screentone',
  glitch: 'Glitch',
  'radial-blur': 'Radial Blur',
  twirl: 'Twirl',
  pinch: 'Pinch / Bulge',
  ripple: 'Ripple',
  'polar-coordinates': 'Polar Coordinates',
  mosaic: 'Mosaic',
  crystallize: 'Crystallize',
  emboss: 'Emboss',
  'oil-paint': 'Oil Paint',
  wind: 'Wind',
  'tilt-shift': 'Tilt-Shift',
  'iris-blur': 'Iris Blur',
  'field-blur': 'Field Blur',
  'spin-blur': 'Spin Blur',
  'light-rays': 'Light Rays',
  'lens-flare': 'Lens Flare (→ new layer)',
  'line-art': 'Line Art (→ new layer)',
  clouds: 'Clouds (→ new layer)',
  fog: 'Fog (→ new layer)',
  smoke: 'Smoke (→ new layer)',
  nebula: 'Nebula (→ new layer)',
  starfield: 'Starfield (→ new layer)',
  lightning: 'Lightning (→ new layer)',
};

/**
 * The menu's named sections, in display order (artist feedback round 18).
 *
 * The menu used to be one flat list split by two unlabelled dividers, and a
 * working artist read only the middle run as "the filters": the generators and
 * Line Art never registered as Render and Stylize. Photoshop's category names
 * fix that. A section can also carry tools that belong to its category but are
 * not adjustment kinds — Liquify is a brush, so picking it switches tool.
 */
export interface AdjustmentSection {
  title: string;
  kinds: AdjustmentKind[];
  tools?: 'liquify'[];
}

export const ADJUSTMENT_SECTIONS: AdjustmentSection[] = [
  {
    title: 'Color',
    kinds: [
      'brightness-contrast', 'hue-saturation', 'black-white', 'invert', 'threshold', 'posterize',
      'levels', 'curves', 'color-balance', 'gradient-map', 'color-to-alpha', 'replace-color',
      'selective-color',
    ],
  },
  { title: 'Blur', kinds: ['gaussian-blur', 'motion-blur', 'radial-blur', 'tilt-shift', 'iris-blur', 'field-blur', 'spin-blur'] },
  { title: 'Sharpen & Noise', kinds: ['sharpen', 'noise'] },
  { title: 'Distort', kinds: ['twirl', 'pinch', 'ripple', 'polar-coordinates'], tools: ['liquify'] },
  { title: 'Pixelate', kinds: ['mosaic', 'crystallize', 'halftone'] },
  { title: 'Stylize', kinds: ['emboss', 'oil-paint', 'wind', 'bloom', 'chromatic-aberration', 'glitch', 'line-art'] },
  { title: 'Render', kinds: ['light-rays', 'lens-flare', 'clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lightning'] },
];

/** Every menu kind in display order. */
export const ADJUSTMENT_KINDS: AdjustmentKind[] = ADJUSTMENT_SECTIONS.flatMap((s) => s.kinds);

/**
 * The section a kind is filed under. Screentone is not in the menu (it only
 * exists as an adjustment layer) but the adjustment-layer menu groups by the
 * same sections, so it is filed with its halftone sibling.
 */
export function adjustmentSectionOf(kind: AdjustmentKind): string {
  if (kind === 'tone') return 'Pixelate';
  return ADJUSTMENT_SECTIONS.find((s) => s.kinds.includes(kind))?.title ?? 'Color';
}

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
  /** Selective Colour+: which stacked sample the armed eyedropper fills
   *  (null ⇒ the single-target kinds, which have only one slot). */
  samplingSlot: number | null;
}>({
  menuOpen: false,
  activeKind: null,
  params: {},
  sampling: false,
  samplingSlot: null,
});

export const adjustmentsState = state;

/** Arm/disarm the eyedropper (sample the target colour by clicking the canvas).
 *  The canvas consumes the next click while armed. `slot` targets one row of a
 *  Selective Colour+ stack; omit it for the single-target kinds. */
export function setAdjustmentSampling(on: boolean, slot: number | null = null): void {
  setState({ sampling: on, samplingSlot: on ? slot : null });
}

/**
 * Deliver a colour the canvas eyedropper picked up. Routing lives here rather
 * than in the canvas so the canvas never has to know which kinds keep their
 * target where: Selective Colour+ fills the armed stack row, everything else
 * fills the single `target`.
 */
export function applySampledColor(rgb: [number, number, number]): void {
  const slot = state.samplingSlot;
  if (state.activeKind === 'selective-color' && slot !== null) {
    const samples = state.params.colorSamples ?? [];
    if (slot >= samples.length) return;
    setAdjustmentParam({
      colorSamples: samples.map((c, i) => (i === slot ? { ...c, target: rgb } : c)),
    });
    return;
  }
  setAdjustmentParam({ target: rgb });
}

export function toggleAdjustmentsMenu(open?: boolean): void {
  setState('menuOpen', (cur) => open ?? !cur);
}

/** Begin an adjustment session (no-op if the layer can't be adjusted). */
export function startAdjustment(kind: AdjustmentKind): void {
  const params = handler?.begin(kind) ?? null;
  setState('menuOpen', false);
  if (!params) return;
  setState({ activeKind: kind, params, sampling: false, samplingSlot: null });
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
  setState({ activeKind: null, params: {}, sampling: false, samplingSlot: null });
}

export function cancelAdjustment(): void {
  if (!state.activeKind) return;
  handler?.cancel();
  setState({ activeKind: null, params: {}, sampling: false, samplingSlot: null });
}
