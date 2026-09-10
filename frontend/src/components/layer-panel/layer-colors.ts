/**
 * layer-colors — the swatch presentation for `LayerColor` (engine/layer.ts).
 *
 * The engine owns the *type* (it is serialized with the document); this owns
 * how it looks, which is a UI concern and must theme. Each entry carries a CSS
 * custom property rather than a literal so the two themes can differ: a label
 * has to read against a dark panel and a light one, and the same hex cannot do
 * both — the values live beside the other tokens in `styles/global.css`.
 */

import type { LayerColor } from '../../engine/layer';
import { LAYER_COLORS } from '../../engine/layer';

export interface LayerColorSwatch {
  id: LayerColor;
  label: string;
  /** CSS colour for the row bar and the menu swatch. */
  css: string;
}

const LABELS: Record<LayerColor, string> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  violet: 'Violet',
  gray: 'Gray',
};

export const LAYER_COLOR_SWATCHES: readonly LayerColorSwatch[] = LAYER_COLORS.map((id) => ({
  id,
  label: LABELS[id],
  css: `var(--layer-label-${id})`,
}));

/** The CSS colour for a label, or null when the row carries none. */
export function layerColorCss(color: LayerColor | undefined): string | null {
  return color ? `var(--layer-label-${color})` : null;
}
