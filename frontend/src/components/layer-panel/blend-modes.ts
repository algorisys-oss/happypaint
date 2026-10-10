import type { BlendMode } from '../../engine/layer';

/** Blend modes in menu order, with display labels. Shared with the brush panel. */
export const BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'dissolve', label: 'Dissolve' },
  { id: 'darken', label: 'Darken' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'color-burn', label: 'Color Burn' },
  { id: 'linear-burn', label: 'Linear Burn' },
  { id: 'darker-color', label: 'Darker Color' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'screen', label: 'Screen' },
  { id: 'color-dodge', label: 'Color Dodge' },
  { id: 'add', label: 'Add (Linear Dodge)' },
  { id: 'lighter-color', label: 'Lighter Color' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'hard-light', label: 'Hard Light' },
  { id: 'vivid-light', label: 'Vivid Light' },
  { id: 'linear-light', label: 'Linear Light' },
  { id: 'pin-light', label: 'Pin Light' },
  { id: 'hard-mix', label: 'Hard Mix' },
  { id: 'difference', label: 'Difference' },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'subtract', label: 'Subtract' },
  { id: 'divide', label: 'Divide' },
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'color', label: 'Color' },
  { id: 'luminosity', label: 'Luminosity' },
];

/** A group also offers Pass Through (its children blend with what is below). */
export const GROUP_BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  { id: 'pass-through', label: 'Pass Through' },
  ...BLEND_MODES,
];

/**
 * Blend modes offered for a *brush* stroke. Same list as layers plus `pigment`
 * (subtractive Kubelka-Munk glaze) — meaningful for painting through, but not a
 * layer compositing mode, so it's kept out of `BLEND_MODES`.
 */
export const BRUSH_BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  ...BLEND_MODES,
  { id: 'pigment', label: 'Pigment Glaze' },
];
