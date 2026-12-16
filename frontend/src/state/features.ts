import { createSignal } from 'solid-js';
import { isPremium } from './licence-store';

/**
 * features — which features need a licence (decided 2026-12-02).
 *
 * One table, one tier per feature, so a feature moves between free, licensed
 * and off by editing a line here. Every gated entry point asks
 * `featureEnabled(id)` (or `requireFeature(id)`, which also tells the user
 * why), never `isPremium()` directly, so this table stays the only place the
 * rule lives.
 *
 *   free     — everyone.
 *   licence  — a valid licence (`isPremium()`, which keeps working offline for
 *              30 days), or a dev build (`bun run dev`).
 *   off      — nobody, for a feature not ready to show.
 *
 * What is never gated, whatever the table says: opening, viewing, saving and
 * exporting a drawing, whatever is in it. A lapsed licence must not hold
 * anyone's work hostage, and a file made with a licence must still open and
 * export without one. The table gates *making and editing* only.
 *
 * The web source is public (the OSS mirror), so this is an honour-system
 * gate: it keeps the product honest, not the code secret. Anything that must
 * be enforced belongs on a server.
 */

export type FeatureTier = 'free' | 'licence' | 'off';

export const FEATURES = {
  /** The Text tool, text layers, editing text that sits on a path. */
  text: { label: 'Text', tier: 'free' },
  /** The Pen tool and its path layers (free since v0.123.0). */
  pen: { label: 'The Pen tool', tier: 'free' },
  /** New vector layers (Layers ▸ the curve button, Layer ▸ New vector layer). */
  'vector-layers': { label: 'Vector layers', tier: 'licence' },
  /** The Shape tool making editable shapes on a vector layer. */
  'vector-shapes': { label: 'Vector shapes', tier: 'licence' },
  /** Select Shape (A): select, move, transform, restyle, edit points, copy. */
  'vector-select': { label: 'Select Shape', tier: 'licence' },
  /** Linear and radial gradient fills on shapes. */
  'vector-gradients': { label: 'Shape gradients', tier: 'licence' },
  /** Pathfinder and Shape Builder. */
  'vector-pathfinder': { label: 'Pathfinder and Shape Builder', tier: 'licence' },
  /** Offset Path, Outline Stroke, Simplify, Round Corners and Cut (Scissors, Knife). */
  'vector-path-ops': { label: 'Offset Path, Outline Stroke, Simplify, Round Corners and Cut (Scissors, Knife)', tier: 'licence' },
  /** Symbols: New, Place, Redefine. */
  'vector-symbols': { label: 'Symbols', tier: 'licence' },
  /** Several fills and strokes per shape: the Appearance panel, Expand Appearance (v0.250.0). */
  'vector-appearance': { label: 'Appearance (several fills and strokes per shape, live effects)', tier: 'licence' },
  /** Global swatches: named colours shapes link to (v0.245.0); Recolour Artwork (v0.246.0). */
  'vector-swatches': { label: 'Global swatches and Recolour Artwork', tier: 'licence' },
  /** Create Outlines: text as editable vector shapes (v0.231.0). */
  'text-outlines': { label: 'Create outlines', tier: 'licence' },
  /** Making type on a path from a shape. */
  'type-on-path': { label: 'Type on a path', tier: 'licence' },
  /** The Artboard tool (drawing and editing artboards). */
  artboards: { label: 'Artboards', tier: 'licence' },
  /** File ▸ Import SVG as vector layer. */
  'svg-import': { label: 'SVG import as vector shapes', tier: 'licence' },
  /** SVG export (shapes as real paths) and artboard export. */
  'svg-export': { label: 'SVG and artboard export', tier: 'free' },
} as const satisfies Record<string, { label: string; tier: FeatureTier }>;

export type FeatureId = keyof typeof FEATURES;

/**
 * Numeric limits without a licence. Like the tiers, change them here.
 * A limit stops *adding*; a drawing already over it opens, saves and exports
 * as usual.
 */
export const FREE_LIMITS = {
  /** Layers in a drawing (groups are not counted; what is in them is). */
  layers: 10,
};

/** A dev build. In dev, `localStorage['happypaint:dev-as-unlicensed'] = '1'`
 *  shows the app as an unlicensed user sees it (for testing the locks). */
function devUnlocked(): boolean {
  let dev = false;
  try {
    dev = !!import.meta.env?.DEV;
  } catch {
    dev = false;
  }
  if (!dev) return false;
  try {
    return localStorage.getItem('happypaint:dev-as-unlicensed') !== '1';
  } catch {
    return true;
  }
}

/** Overridable for tests. */
export const featureDeps = {
  licensed: (): boolean => isPremium(),
  dev: devUnlocked,
};

/** Is this feature available now? Reactive (follows the licence state). */
export function featureEnabled(id: FeatureId): boolean {
  const tier = FEATURES[id].tier as FeatureTier;
  if (tier === 'free') return true;
  if (tier === 'off') return false;
  return featureDeps.licensed() || featureDeps.dev();
}

/** True when the feature shows a lock (licensed, and not available now). */
export function featureLocked(id: FeatureId): boolean {
  return !featureEnabled(id) && FEATURES[id].tier === 'licence';
}

// The prompt a locked feature shows: a short toast with a button that opens
// the Licence dialog (components/licence-dialog/locked-prompt.tsx).
const [prompt, setPrompt] = createSignal<FeatureId | 'layers' | null>(null);
const [promptText, setPromptText] = createSignal<string | null>(null);
export const lockedPrompt = prompt;
/** A custom message for the prompt (the layer limit), else the feature's. */
export const lockedPromptText = promptText;
let promptTimer: ReturnType<typeof setTimeout> | undefined;
export function dismissLockedPrompt(): void {
  clearTimeout(promptTimer);
  setPrompt(null);
  setPromptText(null);
}
function showPrompt(id: FeatureId | 'layers', text: string | null): void {
  clearTimeout(promptTimer);
  setPrompt(id);
  setPromptText(text);
  promptTimer = setTimeout(dismissLockedPrompt, 6000);
}

/** Is the layer limit in force now (no licence, not a dev build)? */
function limited(): boolean {
  return !(featureDeps.licensed() || featureDeps.dev());
}

/**
 * The gate for adding `adding` layers to a drawing that has `current`: true
 * when allowed; otherwise shows the limit (with a way to enter a licence)
 * and returns false.
 */
export function requireLayerRoom(current: number, adding = 1): boolean {
  if (!limited() || current + adding <= FREE_LIMITS.layers) return true;
  showPrompt('layers', `Without a licence a drawing can have ${FREE_LIMITS.layers} layers.`);
  return false;
}

/**
 * The gate for an entry point: true when the feature is available; otherwise
 * shows why (with a way to enter a licence) and returns false. An `off`
 * feature says nothing — it is simply not there.
 */
export function requireFeature(id: FeatureId): boolean {
  if (featureEnabled(id)) return true;
  if (FEATURES[id].tier === 'licence') showPrompt(id, null);
  return false;
}
