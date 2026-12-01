import { createStore, reconcile } from 'solid-js/store';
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
  /** Add the current settings to the active layer's smart-filter stack
   *  (round 21). False when that layer can't take one. */
  addSmartFilter(kind: AdjustmentKind, params: AdjustmentParams): boolean;
  /** Editing an existing smart filter: live preview / commit / cancel. */
  smartPreview(layerId: string, filterId: string, params: AdjustmentParams): void;
  smartCommit(layerId: string, filterId: string, params: AdjustmentParams): void;
  smartCancel(layerId: string): void;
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
  exposure: 'Exposure',
  vibrance: 'Vibrance',
  'photo-filter': 'Photo Filter',
  'channel-mixer': 'Channel Mixer',
  'cmyk-selective-color': 'Selective Color',
  'color-lookup': 'Color Lookup',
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
  // A fill layer, not an adjustment: kept out of ADJUSTMENT_SECTIONS/KINDS so it
  // never shows in the destructive menu. Listed here for layer names and titles.
  'gradient-fill': 'Gradient Fill',
  'solid-fill': 'Solid Color Fill',
  'pattern-fill': 'Pattern Fill',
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
      'levels', 'curves', 'exposure', 'vibrance', 'color-balance', 'photo-filter', 'channel-mixer',
      'gradient-map', 'color-lookup', 'color-to-alpha', 'replace-color', 'cmyk-selective-color', 'selective-color',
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
  /** Set while the panel edits an existing smart filter instead of running a
   *  destructive adjustment (round 21). */
  smart: { layerId: string; filterId: string } | null;
  /** How many panel edits Ctrl+Z / Ctrl+Shift+Z can step through (round 43),
   *  mirrored here so undo/redo buttons can react to them. */
  editBack: number;
  editForward: number;
}>({
  menuOpen: false,
  activeKind: null,
  params: {},
  sampling: false,
  samplingSlot: null,
  smart: null,
  editBack: 0,
  editForward: 0,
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

/**
 * The open panel's own edit history (round 43): Ctrl+Z inside an adjustment
 * steps back its settings, like Photoshop's dialogs, instead of being
 * swallowed. One slider drag is one step — edits closer together than
 * EDIT_GAP_MS join the step before. Plain module state: nothing renders it.
 */
const EDIT_GAP_MS = 500;
let editPast: AdjustmentParams[] = [];
let editFuture: AdjustmentParams[] = [];
let lastEditAt = -Infinity;

function resetEdits(): void {
  editPast = [];
  editFuture = [];
  lastEditAt = -Infinity;
  syncEdits();
}

function syncEdits(): void {
  setState({ editBack: editPast.length, editForward: editFuture.length });
}

/** A plain deep copy of the panel's settings. `state.params` is a store
 *  proxy that later edits merge into, so a step must not keep the proxy. */
function snapshotParams(): AdjustmentParams {
  return JSON.parse(JSON.stringify(state.params)) as AdjustmentParams;
}

/** Show `params` in the open panel and its preview, without recording them.
 *  `reconcile` replaces the settings outright — a plain set merges, which
 *  would keep keys a later edit added. */
function showParams(params: AdjustmentParams): void {
  setState('params', reconcile(params));
  if (state.smart) handler?.smartPreview(state.smart.layerId, state.smart.filterId, params);
  else handler?.update(params);
}

/**
 * Undo while a panel is open. Steps back the panel's last edit and returns
 * true. With no edit left it cancels the panel — the layer goes back exactly
 * as it was — and returns false, so the caller's undo then runs on the
 * document as usual. Never lets a document undo run under a live preview.
 */
export function undoAdjustmentEdit(): boolean {
  if (!state.activeKind) return false;
  const prev = editPast.pop();
  if (!prev) {
    cancelAdjustment();
    return false;
  }
  editFuture.push(snapshotParams());
  lastEditAt = -Infinity;
  showParams(prev);
  syncEdits();
  return true;
}

/** Redo while a panel is open: re-applies a stepped-back edit. Always
 *  consumes the redo while a panel is open (true), so a document redo can
 *  never land under the preview. False when no panel is open. */
export function redoAdjustmentEdit(): boolean {
  if (!state.activeKind) return false;
  const next = editFuture.pop();
  if (next) {
    editPast.push(snapshotParams());
    lastEditAt = -Infinity;
    showParams(next);
    syncEdits();
  }
  return true;
}

/** Begin an adjustment session (no-op if the layer can't be adjusted). */
export function startAdjustment(kind: AdjustmentKind): void {
  const params = handler?.begin(kind) ?? null;
  setState('menuOpen', false);
  if (!params) return;
  resetEdits();
  setState({ activeKind: kind, params, sampling: false, samplingSlot: null });
  // Render the initial preview (a no-op for identity-default adjustments, but
  // shows the effect immediately for ones like Gradient Map).
  handler?.update(params);
}

/** Kinds that preview onto a fresh layer of their own (the engine selects it),
 *  so a layer change must not move them. Mirrors the engine's list. */
const NEW_LAYER_KINDS: ReadonlySet<AdjustmentKind> = new Set<AdjustmentKind>([
  'line-art', 'clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lightning', 'lens-flare',
]);

/**
 * The active layer changed while a panel is open (round 43): move the preview
 * to the newly selected layer with the same settings. The old layer goes back
 * exactly as it was — nothing is baked without Apply — and Cancel still
 * reverts everything. Before, the session stayed bound to the layer it began
 * on, so the sliders kept editing a layer that was no longer selected. Closes
 * the panel when the new layer can't take an adjustment (hidden, locked, a
 * group). A smart-filter edit belongs to its own layer and stays put.
 */
export function retargetAdjustment(): void {
  const kind = state.activeKind;
  if (!kind || state.smart || NEW_LAYER_KINDS.has(kind)) return;
  const params = snapshotParams();
  handler?.cancel();
  if (!handler?.begin(kind)) {
    resetEdits();
    setState({ ...CLOSED, params: {} });
    return;
  }
  showParams(params);
}

/** Patch params and re-render the preview. */
export function setAdjustmentParam(patch: AdjustmentParams): void {
  if (!state.activeKind) return;
  const now = performance.now();
  if (now - lastEditAt > EDIT_GAP_MS) {
    editPast.push(snapshotParams());
    editFuture = [];
    syncEdits();
  }
  lastEditAt = now;
  // Per event, the cheap path as before: a deep copy happens once per step
  // (above), not per slider move — a loaded LUT is megabytes of text.
  const next = { ...state.params, ...patch };
  setState('params', next);
  if (state.smart) handler?.smartPreview(state.smart.layerId, state.smart.filterId, next);
  else handler?.update(next);
}

const CLOSED = { activeKind: null, params: {}, sampling: false, samplingSlot: null, smart: null } as const;

export function applyAdjustment(): void {
  if (!state.activeKind) return;
  if (state.smart) handler?.smartCommit(state.smart.layerId, state.smart.filterId, state.params);
  else handler?.commit();
  resetEdits();
  setState({ ...CLOSED, params: {} });
}

export function cancelAdjustment(): void {
  if (!state.activeKind) return;
  if (state.smart) handler?.smartCancel(state.smart.layerId);
  else handler?.cancel();
  resetEdits();
  setState({ ...CLOSED, params: {} });
}

/**
 * "Smart Filter" in the panel (round 21): keep these settings as a live,
 * editable filter on the layer instead of baking them. The destructive preview
 * is cancelled (the pixels go back exactly as they were) and the same kind and
 * params go on the layer's stack, so what you saw is what the filter shows.
 */
export function applyAsSmartFilter(): void {
  const kind = state.activeKind;
  if (!kind || state.smart) return;
  const params = JSON.parse(JSON.stringify(state.params)) as AdjustmentParams;
  handler?.cancel();
  resetEdits();
  setState({ ...CLOSED, params: {} });
  handler?.addSmartFilter(kind, params);
}

/** Re-open an existing smart filter in the panel to change its settings. */
export function editSmartFilter(layerId: string, filter: { id: string; kind: AdjustmentKind; params: AdjustmentParams }): void {
  if (state.activeKind) cancelAdjustment();
  const params = JSON.parse(JSON.stringify(filter.params)) as AdjustmentParams;
  resetEdits();
  setState({ menuOpen: false, activeKind: filter.kind, params, sampling: false, samplingSlot: null, smart: { layerId, filterId: filter.id } });
}
