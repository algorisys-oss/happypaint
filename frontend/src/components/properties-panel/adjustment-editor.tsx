import { type Component, createEffect, For, Show } from 'solid-js';
import CmykRanges from '../adjustments/cmyk-ranges';
import LutPicker from '../adjustments/lut-picker';
import { PATTERNS } from '../../utils/patterns';
import { imageFileToPatternUrl, PATTERN_IMPORT_MAX } from '../../utils/pattern-import';
import { patternTileSource } from '../color-picker/gradient-preview';
import { flashNotice } from '../../state/ui-store';
import './adjustment-editor.css';
import type { LayerMeta } from '../../state/document-store';
import { commitAdjustmentParams, previewAdjustmentParams } from '../../state/document-store';
import type { AdjustmentKind, AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';
import type { CurvePoint } from '../../engine/brush/dynamics';
import CurveEditor from '../brush-panel/curve-editor';
import { ADJUSTMENT_LABELS } from '../../state/adjustments-store';
import { revealColorPanel } from '../../state/reveal-color-panel';
import { currentHex } from '../../state/color-store';
import { hexToRgb01 } from '../../engine/color/color';
import BlurPins from '../adjustments/blur-pins';
import { hasHandles } from '../../engine/adjustments/filter-handles';
import GradientStops, { gradientStopsOf } from '../adjustments/gradient-stops';
import ColorSampleStack, { newColorSample } from '../adjustments/color-samples';

/**
 * adjustment-editor — an adjustment layer's settings (v0.189.0: moved out of
 * the Layers panel footer into the Properties panel, unchanged). The kinds
 * offered as adjustment layers and their editable params live here too; the
 * Layers panel imports them back for its "Add adjustment layer" menu.
 */

const toHex = (c?: [number, number, number]): string =>
  '#' +
  (c ?? [0, 0, 0])
    .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'))
    .join('');
const fromHex = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/**
 * Adjustment-layer kinds offered in the panel, with their editable params.
 * `scale` maps the integer slider value → the engine param value. This is the
 * first slice (Brightness/Contrast end-to-end) plus a few simple siblings; the
 * full adjustment set can be added here as their editors are wired.
 */
export type AdjField = (
  | {
      type?: 'range';
      key: keyof AdjustmentParams;
      label: string;
      min: number;
      max: number;
      scale: number;
      /** Show the value itself (e.g. 1.25 stops) rather than the slider's integer. */
      display?: 'value';
      /** What the renderer uses while the param is unset (else 0). */
      fallback?: (p: AdjustmentParams) => number;
      /** A CSS background for the track (Color Balance's colour ramps). */
      track?: string;
    }
  | { type: 'heading'; label: string }
  | { type: 'color'; key: keyof AdjustmentParams; label: string }
  | { type: 'check'; key: keyof AdjustmentParams; label: string }
  | {
      type: 'select';
      key: keyof AdjustmentParams;
      label: string;
      options: { value: string; label: string }[];
    }
) & {
  /** Shown only while this holds (e.g. the Channel Mixer's grey row in monochrome). */
  when?: (p: AdjustmentParams) => boolean;
};

/** The fields of `fields` that apply to these params. */
const CR_TRACK = 'linear-gradient(to right,#0ff,#888,#f00)';
const MG_TRACK = 'linear-gradient(to right,#f0f,#888,#0f0)';
const YB_TRACK = 'linear-gradient(to right,#ff0,#888,#00f)';
/** Color Balance's three sliders for one tone range. */
const toneRange = (label: string, cr: keyof AdjustmentParams, mg: keyof AdjustmentParams, yb: keyof AdjustmentParams): AdjField[] => [
  { type: 'heading', label },
  { key: cr, label: 'Cyan ⇆ Red', min: -100, max: 100, scale: 0.01, track: CR_TRACK },
  { key: mg, label: 'Magenta ⇆ Green', min: -100, max: 100, scale: 0.01, track: MG_TRACK },
  { key: yb, label: 'Yellow ⇆ Blue', min: -100, max: 100, scale: 0.01, track: YB_TRACK },
];
const tinted = (p: AdjustmentParams) => !!p.bwTint;

export const visibleFields = (fields: AdjField[], p: AdjustmentParams): AdjField[] =>
  fields.filter((f) => !f.when || f.when(p));
const colourRows = (p: AdjustmentParams) => !p.mixMono;
const greyRow = (p: AdjustmentParams) => !!p.mixMono;
/** Centre of a radial / twirl / pinch / polar filter, as a % of the canvas. */
const CENTRE_FIELDS: AdjField[] = [
  { key: 'centerX', label: 'Centre X', min: 0, max: 100, scale: 0.01 },
  { key: 'centerY', label: 'Centre Y', min: 0, max: 100, scale: 0.01 },
];
/** The Blur Gallery's Light Bokeh (tilt / iris / field). */
const BOKEH_FIELDS: AdjField[] = [
  { key: 'bokeh', label: 'Light bokeh', min: 0, max: 100, scale: 0.01 },
  { key: 'bokehRange', label: 'Bokeh range', min: 0, max: 100, scale: 0.01 },
];
/**
 * Fill layers' editable settings (v0.191.0). Kept apart from ADJUSTMENT_LAYERS
 * so they never appear in the "Add adjustment layer" menu; they are made from
 * Layers ⋯ → New fill layer. Gradient fill edits in the Colour panel instead.
 */
export const FILL_LAYERS: { kind: AdjustmentKind; label: string; fields: AdjField[] }[] = [
  { kind: 'solid-fill', label: 'Solid Color', fields: [{ type: 'color', key: 'fillColor', label: 'Colour' }] },
  {
    kind: 'pattern-fill',
    label: 'Pattern',
    // The pattern picker, import and colours are the custom block above the fields.
    fields: [
      { key: 'patternScale', label: 'Scale %', min: 10, max: 1000, scale: 0.01 },
      { key: 'patternAngle', label: 'Angle', min: 0, max: 360, scale: 1 },
    ],
  },
];

export const ADJUSTMENT_LAYERS: { kind: AdjustmentKind; label: string; fields: AdjField[] }[] = [
  {
    kind: 'brightness-contrast',
    label: 'Brightness / Contrast',
    fields: [
      { key: 'brightness', label: 'Brightness', min: -100, max: 100, scale: 0.01 },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'hue-saturation',
    label: 'Hue / Saturation',
    fields: [
      { key: 'hue', label: 'Hue', min: -180, max: 180, scale: 1 },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100, scale: 0.01 },
      // It had no Brightness here (v0.241.12); and an older layer can move to
      // the new Brightness math (off: the math it was saved with).
      { key: 'brightness', label: 'Brightness', min: -100, max: 100, scale: 0.01 },
      { type: 'check', key: 'hsMixLight', label: 'New Brightness (lightens pure colours)' },
    ],
  },
  {
    kind: 'black-white',
    label: 'Black & White',
    // Photoshop's six hue weights (percent, its range -200…300) and tint.
    fields: [
      { key: 'bwReds', label: 'Reds', min: -200, max: 300, scale: 0.01, track: 'linear-gradient(to right,#000,#f00,#fff)' },
      { key: 'bwYellows', label: 'Yellows', min: -200, max: 300, scale: 0.01, track: 'linear-gradient(to right,#000,#ff0,#fff)' },
      { key: 'bwGreens', label: 'Greens', min: -200, max: 300, scale: 0.01, track: 'linear-gradient(to right,#000,#0f0,#fff)' },
      { key: 'bwCyans', label: 'Cyans', min: -200, max: 300, scale: 0.01, track: 'linear-gradient(to right,#000,#0ff,#fff)' },
      { key: 'bwBlues', label: 'Blues', min: -200, max: 300, scale: 0.01, track: 'linear-gradient(to right,#000,#00f,#fff)' },
      { key: 'bwMagentas', label: 'Magentas', min: -200, max: 300, scale: 0.01, track: 'linear-gradient(to right,#000,#f0f,#fff)' },
      { type: 'check', key: 'bwTint', label: 'Tint' },
      { type: 'color', key: 'bwTintColor', label: 'Tint colour', when: tinted },
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'color-balance',
    label: 'Color Balance',
    fields: [
      ...toneRange('Shadows', 'cbShadowCR', 'cbShadowMG', 'cbShadowYB'),
      ...toneRange('Midtones', 'cyanRed', 'magentaGreen', 'yellowBlue'),
      ...toneRange('Highlights', 'cbHighCR', 'cbHighMG', 'cbHighYB'),
      { type: 'check', key: 'preserveLum', label: 'Preserve luminosity' },
    ],
  },
  {
    kind: 'levels',
    label: 'Levels',
    fields: [
      { key: 'inBlack', label: 'In Black', min: 0, max: 100, scale: 0.01 },
      { key: 'inWhite', label: 'In White', min: 0, max: 100, scale: 0.01 },
      { key: 'gamma', label: 'Gamma', min: 10, max: 300, scale: 0.01 },
      { key: 'outBlack', label: 'Out Black', min: 0, max: 100, scale: 0.01 },
      { key: 'outWhite', label: 'Out White', min: 0, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'exposure',
    label: 'Exposure',
    fields: [
      { key: 'exposure', label: 'Exposure', min: -2000, max: 2000, scale: 0.01, display: 'value' },
      { key: 'expOffset', label: 'Offset', min: -500, max: 500, scale: 0.001, display: 'value' },
      { key: 'expGamma', label: 'Gamma', min: 1, max: 999, scale: 0.01, display: 'value' },
    ],
  },
  {
    kind: 'vibrance',
    label: 'Vibrance',
    fields: [
      { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, scale: 0.01 },
      { key: 'vibSaturation', label: 'Saturation', min: -100, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'photo-filter',
    label: 'Photo Filter',
    fields: [
      { type: 'color', key: 'filterColor', label: 'Colour' },
      { key: 'filterDensity', label: 'Density', min: 0, max: 100, scale: 0.01 },
      { type: 'check', key: 'preserveLum', label: 'Preserve luminosity' },
    ],
  },
  {
    kind: 'channel-mixer',
    label: 'Channel Mixer',
    fields: [
      { type: 'check', key: 'mixMono', label: 'Monochrome' },
      { when: colourRows, key: 'mixRR', label: 'Red ← Red', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixRG', label: 'Red ← Green', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixRB', label: 'Red ← Blue', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixRC', label: 'Red constant', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixGR', label: 'Green ← Red', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixGG', label: 'Green ← Green', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixGB', label: 'Green ← Blue', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixGC', label: 'Green constant', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixBR', label: 'Blue ← Red', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixBG', label: 'Blue ← Green', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixBB', label: 'Blue ← Blue', min: -200, max: 200, scale: 0.01 },
      { when: colourRows, key: 'mixBC', label: 'Blue constant', min: -200, max: 200, scale: 0.01 },
      { when: greyRow, key: 'mixKR', label: 'Grey ← Red', min: -200, max: 200, scale: 0.01 },
      { when: greyRow, key: 'mixKG', label: 'Grey ← Green', min: -200, max: 200, scale: 0.01 },
      { when: greyRow, key: 'mixKB', label: 'Grey ← Blue', min: -200, max: 200, scale: 0.01 },
      { when: greyRow, key: 'mixKC', label: 'Grey constant', min: -200, max: 200, scale: 0.01 },
    ],
  },
  // The table is loaded by the LutPicker block above.
  { kind: 'color-lookup', label: 'Color Lookup', fields: [] },
  {
    kind: 'cmyk-selective-color',
    label: 'Selective Color',
    // The range picker and C/M/Y/K sliders are the CmykRanges block above.
    fields: [
      {
        type: 'select',
        key: 'scMethod',
        label: 'Method',
        options: [
          { value: 'relative', label: 'Relative' },
          { value: 'absolute', label: 'Absolute' },
        ],
      },
    ],
  },
  {
    kind: 'posterize',
    label: 'Posterize',
    fields: [{ key: 'levels', label: 'Levels', min: 2, max: 32, scale: 1 }],
  },
  {
    kind: 'threshold',
    label: 'Threshold',
    fields: [{ key: 'threshold', label: 'Threshold', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'gaussian-blur',
    label: 'Gaussian Blur',
    fields: [{ key: 'radius', label: 'Radius', min: 0, max: 50, scale: 1 }],
  },
  {
    kind: 'motion-blur',
    label: 'Motion Blur',
    fields: [
      { key: 'angle', label: 'Angle', min: 0, max: 360, scale: 1 },
      { key: 'distance', label: 'Distance', min: 0, max: 50, scale: 1 },
    ],
  },
  {
    kind: 'sharpen',
    label: 'Sharpen',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'noise',
    label: 'Noise',
    fields: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
      { type: 'check', key: 'mono', label: 'Monochromatic' },
    ],
  },
  {
    kind: 'chromatic-aberration',
    label: 'Chromatic Aberration',
    fields: [{ key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 }],
  },
  {
    kind: 'bloom',
    label: 'Bloom',
    fields: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 100, scale: 0.01 },
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
      { key: 'radius', label: 'Radius', min: 0, max: 50, scale: 1 },
    ],
  },
  {
    kind: 'halftone',
    label: 'Halftone',
    fields: [
      { key: 'cellSize', label: 'Cell size', min: 2, max: 24, scale: 1 },
      { key: 'angle', label: 'Angle', min: 0, max: 90, scale: 1 },
      { type: 'check', key: 'mono', label: 'Black ink' },
    ],
  },
  {
    kind: 'tone',
    label: 'Screentone',
    fields: [
      // LPI, not cell size: a tone sheet is sold by frequency, and the cell that
      // realises it depends on the document's DPI (`cell = dpi / lpi`). 60 LPI
      // is the manga staple; the range covers coarse gag tones up to fine print.
      { key: 'lpi', label: 'LPI', min: 20, max: 120, scale: 1 },
      { key: 'toneLevel', label: 'Density', min: 0, max: 100, scale: 0.01 },
      { key: 'angle', label: 'Angle', min: 0, max: 90, scale: 1 },
      {
        type: 'select',
        key: 'toneShape',
        label: 'Shape',
        options: [
          { value: 'dot', label: 'Dot' },
          { value: 'line', label: 'Line' },
          { value: 'cross', label: 'Cross' },
          { value: 'sand', label: 'Sand' },
        ],
      },
      {
        type: 'select',
        key: 'toneDensity',
        label: 'Density from',
        options: [
          { value: 'flat', label: 'Flat level' },
          { value: 'gradient', label: 'Gradient' },
          { value: 'luminance', label: 'Art below' },
        ],
      },
      // Gradient only: Density above is the near end, these the far end and the
      // ramp direction. Fading a tone off is what the mode is mostly for.
      { key: 'toneLevelEnd', label: 'Gradient to', min: 0, max: 100, scale: 0.01 },
      { key: 'toneGradientAngle', label: 'Gradient angle', min: 0, max: 360, scale: 1 },
      { type: 'check', key: 'hardDots', label: '1-bit dots' },
    ],
  },
  {
    kind: 'glitch',
    label: 'Glitch',
    fields: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
      {
        type: 'select',
        key: 'glitchDir',
        label: 'Direction',
        options: [
          { value: 'horizontal', label: 'Horizontal' },
          { value: 'vertical', label: 'Vertical' },
        ],
      },
      { key: 'glitchBands', label: 'Bands', min: 2, max: 96, scale: 1, fallback: () => 24 },
      { key: 'glitchSplit', label: 'Colour split', min: 0, max: 100, scale: 0.01, fallback: (p) => (p.amount ?? 0) * 0.4 },
      { key: 'genSeed', label: 'Pattern', min: 1, max: 99, scale: 1, fallback: () => 23 },
    ],
  },
  {
    kind: 'replace-color',
    label: 'Replace Color',
    fields: [
      { type: 'color', key: 'target', label: 'From' },
      { type: 'color', key: 'replace', label: 'To' },
      { key: 'threshold', label: 'Tolerance', min: 0, max: 100, scale: 0.01 },
    ],
  },
  // Round 18: Blur / Distort / Pixelate / Stylize.
  {
    kind: 'radial-blur',
    label: 'Radial Blur',
    fields: [
      {
        type: 'select',
        key: 'radialMode',
        label: 'Mode',
        options: [
          { value: 'zoom', label: 'Zoom' },
          { value: 'spin', label: 'Spin' },
        ],
      },
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
      ...CENTRE_FIELDS,
    ],
  },
  {
    kind: 'twirl',
    label: 'Twirl',
    fields: [
      { key: 'angle', label: 'Angle', min: -720, max: 720, scale: 1 },
      { key: 'extent', label: 'Radius %', min: 5, max: 150, scale: 0.01 },
      ...CENTRE_FIELDS,
    ],
  },
  {
    kind: 'pinch',
    label: 'Pinch / Bulge',
    fields: [
      { key: 'amount', label: 'Amount', min: -100, max: 100, scale: 0.01 },
      { key: 'extent', label: 'Radius %', min: 5, max: 150, scale: 0.01 },
      ...CENTRE_FIELDS,
    ],
  },
  {
    kind: 'ripple',
    label: 'Ripple',
    fields: [
      { key: 'amplitude', label: 'Height', min: 0, max: 100, scale: 1 },
      { key: 'wavelength', label: 'Wavelength', min: 4, max: 400, scale: 1 },
      { key: 'angle', label: 'Angle', min: 0, max: 360, scale: 1 },
    ],
  },
  {
    kind: 'polar-coordinates',
    label: 'Polar Coordinates',
    fields: [
      {
        type: 'select',
        key: 'polarMode',
        label: 'Direction',
        options: [
          { value: 'to-polar', label: 'Rectangular to polar' },
          { value: 'to-rect', label: 'Polar to rectangular' },
        ],
      },
      ...CENTRE_FIELDS,
    ],
  },
  {
    kind: 'mosaic',
    label: 'Mosaic',
    fields: [{ key: 'cellSize', label: 'Cell size', min: 2, max: 200, scale: 1 }],
  },
  {
    kind: 'crystallize',
    label: 'Crystallize',
    fields: [{ key: 'cellSize', label: 'Cell size', min: 2, max: 200, scale: 1 }],
  },
  {
    kind: 'emboss',
    label: 'Emboss',
    fields: [
      { key: 'angle', label: 'Light angle', min: 0, max: 360, scale: 1 },
      { key: 'distance', label: 'Height', min: 1, max: 20, scale: 1 },
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
      { type: 'check', key: 'mono', label: 'Grey relief' },
    ],
  },
  {
    kind: 'oil-paint',
    label: 'Oil Paint',
    fields: [
      { key: 'radius', label: 'Brush size', min: 1, max: 40, scale: 1 },
      { key: 'amount', label: 'Sharpness', min: 0, max: 100, scale: 0.01 },
    ],
  },
  {
    kind: 'wind',
    label: 'Wind',
    fields: [
      { key: 'angle', label: 'Direction', min: 0, max: 360, scale: 1 },
      { key: 'distance', label: 'Length', min: 0, max: 200, scale: 1 },
      { key: 'amount', label: 'Amount', min: 0, max: 100, scale: 0.01 },
    ],
  },
  // Blur Gallery + Light Rays: the canvas handles edit these too, while the
  // adjustment layer is selected.
  {
    kind: 'tilt-shift',
    label: 'Tilt-Shift',
    fields: [
      { key: 'radius', label: 'Blur', min: 0, max: 100, scale: 1 },
      { key: 'focusSize', label: 'Focus %', min: 0, max: 50, scale: 0.01 },
      { key: 'falloffSize', label: 'Transition %', min: 0, max: 100, scale: 0.01 },
      { key: 'angle', label: 'Angle', min: -180, max: 180, scale: 1 },
      ...CENTRE_FIELDS,
      ...BOKEH_FIELDS,
    ],
  },
  {
    kind: 'iris-blur',
    label: 'Iris Blur',
    fields: [
      { key: 'radius', label: 'Blur', min: 0, max: 100, scale: 1 },
      { key: 'extent', label: 'Size %', min: 5, max: 150, scale: 0.01 },
      { key: 'aspect', label: 'Roundness %', min: 5, max: 300, scale: 0.01 },
      { key: 'focus', label: 'Sharp core %', min: 0, max: 95, scale: 0.01 },
      { key: 'angle', label: 'Angle', min: -180, max: 180, scale: 1 },
      ...CENTRE_FIELDS,
      ...BOKEH_FIELDS,
    ],
  },
  {
    kind: 'spin-blur',
    label: 'Spin Blur',
    fields: [
      { key: 'spin', label: 'Spin', min: 0, max: 360, scale: 1 },
      { key: 'extent', label: 'Size %', min: 5, max: 150, scale: 0.01 },
      { key: 'aspect', label: 'Roundness %', min: 5, max: 300, scale: 0.01 },
      { key: 'focus', label: 'Feather from %', min: 0, max: 95, scale: 0.01 },
      { key: 'angle', label: 'Angle', min: -180, max: 180, scale: 1 },
      ...CENTRE_FIELDS,
    ],
  },
  {
    kind: 'light-rays',
    label: 'Light Rays',
    fields: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 100, scale: 0.01 },
      { key: 'amount', label: 'Intensity', min: 0, max: 100, scale: 0.01 },
      { key: 'extent', label: 'Length', min: 0, max: 100, scale: 0.01 },
      { type: 'color', key: 'tint', label: 'Colour' },
      ...CENTRE_FIELDS,
    ],
  },
  // Rich-widget kinds (no plain sliders) — handled specially in AdjustmentEditor.
  { kind: 'field-blur', label: 'Field Blur', fields: [...BOKEH_FIELDS] },
  { kind: 'selective-color', label: 'Selective Color+', fields: [] },
  { kind: 'curves', label: 'Curves', fields: [] },
  { kind: 'gradient-map', label: 'Gradient Map', fields: [] },
  { kind: 'invert', label: 'Invert', fields: [] },
];

/** A pattern tile, repeated 2×2, for the picker. */
const PatternSwatch: Component<{ params: AdjustmentParams }> = (props) => {
  let c!: HTMLCanvasElement;
  createEffect(() => {
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const tile = patternTileSource(props.params);
    if (!tile) return;
    const pat = ctx.createPattern(tile, 'repeat');
    if (!pat) return;
    // Two tiles across the swatch, whatever the tile's own size.
    const tw = (tile as { width: number }).width || 32;
    pat.setTransform(new DOMMatrix().scale(c.width / 2 / tw));
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, c.width, c.height);
  });
  return <canvas ref={c} width={36} height={36} class="pattern-picker__canvas" />;
};

/** Re-editable parameters for the selected adjustment layer. Every edit previews
 *  live (no history); each gesture commits once (one undo step). `before` is
 *  captured at gesture start so undo restores the pre-drag state. */
export const AdjustmentEditor: Component<{ node: () => LayerMeta }> = (props) => {
  const spec = () =>
    ADJUSTMENT_LAYERS.find((a) => a.kind === props.node().adjustmentKind) ??
    FILL_LAYERS.find((a) => a.kind === props.node().adjustmentKind);
  const params = (): AdjustmentParams => props.node().adjustmentParams ?? {};
  let before: AdjustmentParams | null = null;
  let patternFile!: HTMLInputElement;
  // A DEEP snapshot: params come from the layer store, and a shallow copy keeps
  // nested arrays (colours, curve points, gradient stops) as live references,
  // so by commit time "before" already read as "after" and undo did nothing
  // for any colour or curve edit (v0.191.0).
  const snapshot = (): AdjustmentParams => JSON.parse(JSON.stringify(params())) as AdjustmentParams;
  const begin = () => (before = snapshot());
  // The baseline is taken on the first preview of a gesture too, not only on
  // pointerdown: a keyboard change (arrow keys on a focused slider) has no
  // pointerdown, and its commit used to record before = after, so undo did
  // nothing (v0.189.0).
  const preview = (patch: Partial<AdjustmentParams>) => {
    if (!before) begin();
    previewAdjustmentParams(props.node().id, { ...params(), ...patch });
  };
  // No baseline means nothing was previewed since the last commit (a second
  // `change` event, a click that didn't move): record nothing rather than an
  // empty undo step that undo would silently spend.
  const commit = () => {
    if (!before) return;
    commitAdjustmentParams(props.node().id, before, { ...params() });
    before = null;
  };
  // Discrete change (colour-picker close, mode toggle): one self-contained step.
  const commitPatch = (patch: Partial<AdjustmentParams>) => {
    const prev = snapshot();
    commitAdjustmentParams(props.node().id, prev, { ...prev, ...patch });
  };

  return (
    <div class="layer-panel__adjust">
      <div class="layer-panel__adjust-title">
        {spec()?.label ?? (props.node().adjustmentKind ? ADJUSTMENT_LABELS[props.node().adjustmentKind!] : undefined) ?? 'Unknown adjustment'}
      </div>

      {/* Gradient fill: its stops, shape and Reverse are edited in the Colour
          panel (the gradient's home), keeping this panel about layers. */}
      <Show when={props.node().adjustmentKind === 'gradient-fill'}>
        <button class="button layer-panel__fill-edit" onClick={() => revealColorPanel()}>
          Edit gradient…
        </button>
      </Show>

      {/* Pattern: built-ins in the layer's two colours, or an imported image. */}
      <Show when={props.node().adjustmentKind === 'pattern-fill'}>
        <div class="pattern-picker" role="radiogroup" aria-label="Pattern">
          <For each={PATTERNS}>
            {(pt) => (
              <button
                class="pattern-picker__swatch"
                classList={{ 'is-active': !params().patternImage && (params().patternId ?? 'checker') === pt.id }}
                role="radio"
                aria-checked={!params().patternImage && (params().patternId ?? 'checker') === pt.id}
                aria-label={pt.label}
                data-tip={pt.label}
                onClick={() => commitPatch({ patternId: pt.id, patternImage: undefined })}
              >
                <PatternSwatch params={{ ...params(), patternId: pt.id, patternImage: undefined }} />
              </button>
            )}
          </For>
          <Show when={params().patternImage}>
            <button class="pattern-picker__swatch is-active" role="radio" aria-checked="true" aria-label="Imported image" data-tip="Imported image">
              <PatternSwatch params={params()} />
            </button>
          </Show>
        </div>
        <div class="pattern-picker__row">
          <button
            class="button layer-panel__fill-edit"
            data-tip={`Use an image as the tile (scaled to fit ${PATTERN_IMPORT_MAX} px and kept in this document)`}
            onClick={() => patternFile.click()}
          >
            Import image…
          </button>
          <input
            ref={patternFile}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (!f) return;
              try {
                commitPatch({ patternImage: await imageFileToPatternUrl(f) });
              } catch {
                flashNotice('That image could not be read');
              }
            }}
          />
        </div>
        <Show when={!params().patternImage}>
          <For each={[['patternColorA', 'Colour A'], ['patternColorB', 'Colour B']] as const}>
            {([key, label]) => (
              <label class="layer-panel__control" data-tip={`Pattern ${label.toLowerCase()}`}>
                {label}
                <input
                  type="color"
                  value={toHex(params()[key])}
                  onInput={(e) => preview({ [key]: fromHex(e.currentTarget.value) })}
                  onChange={() => commit()}
                />
              </label>
            )}
          </For>
        </Show>
      </Show>

      {/* Solid Color: the swatch below, or take the colour you paint with. */}
      <Show when={props.node().adjustmentKind === 'solid-fill'}>
        <button
          class="button layer-panel__fill-edit"
          data-tip="Set the fill to the current foreground colour"
          onClick={() => commitPatch({ fillColor: hexToRgb01(currentHex()) })}
        >
          Use foreground colour
        </button>
      </Show>

      {/* Curves: reuse the brush response-curve editor (commit on drag release). */}
      <Show when={props.node().adjustmentKind === 'curves'}>
        <div onPointerDown={begin} onPointerUp={commit}>
          <CurveEditor
            points={params().curve ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }]}
            mode={params().curveMode ?? 'smooth'}
            onChange={(pts: CurvePoint[]) => preview({ curve: pts })}
            onModeChange={(m) => commitPatch({ curveMode: m })}
          />
        </div>
      </Show>

      {/* Gradient Map: multi-stop gradient editor. */}
      <Show when={props.node().adjustmentKind === 'gradient-map'}>
        <GradientStops
          stops={gradientStopsOf(params())}
          onPreview={(stops) => {
            if (!before) begin();
            preview({ gradientStops: stops });
          }}
          onCommit={(stops) => {
            const prev = before ?? params();
            commitAdjustmentParams(props.node().id, prev, { ...params(), gradientStops: stops });
            before = null;
          }}
        />
      </Show>

      {/* Field Blur: per-pin blur and removal (pins are placed on the canvas). */}
      <Show when={props.node().adjustmentKind === 'field-blur'}>
        <BlurPins
          pins={params().pins ?? []}
          onPreview={(pins) => {
            if (!before) begin();
            preview({ pins });
          }}
          onCommit={(pins) => {
            const prev = before ?? params();
            commitAdjustmentParams(props.node().id, prev, { ...params(), pins });
            before = null;
          }}
        />
      </Show>
      <Show when={hasHandles(props.node().adjustmentKind!)}>
        <div class="layer-panel__adjust-empty">
          {props.node().adjustmentKind === 'field-blur'
            ? 'Click the canvas to add a pin, drag one to move it, Alt-click to remove it.'
            : 'Drag its handles on the canvas.'}
        </div>
      </Show>

      {/* Selective Colour+: the stacked sampled-range editor. */}
      <Show when={props.node().adjustmentKind === 'selective-color'}>
        <ColorSampleStack
          samples={params().colorSamples ?? [newColorSample(0)]}
          showRange={!!params().showRange}
          samplingSlot={null}
          onSample={() => {}}
          onPreview={(samples) => {
            if (!before) begin();
            preview({ colorSamples: samples });
          }}
          onCommit={(samples) => {
            const prev = before ?? params();
            commitAdjustmentParams(props.node().id, prev, { ...params(), colorSamples: samples });
            before = null;
          }}
          onShowRange={(on) => commitPatch({ showRange: on })}
        />
      </Show>

      {/* Color Lookup: the 3D table. A new table drops Photoshop's stored
          companions (its profile was compiled from the old one). */}
      <Show when={props.node().adjustmentKind === 'color-lookup'}>
        <LutPicker value={() => params().lut} onLoad={(lut) => commitPatch({ lut, lutPsd: undefined })} />
      </Show>

      {/* Photoshop's Selective Color: a range, then its C/M/Y/K. */}
      <Show when={props.node().adjustmentKind === 'cmyk-selective-color'}>
        <CmykRanges value={() => params().scCmyk} onInput={(v) => preview({ scCmyk: v })} onCommit={commit} />
      </Show>

      {/* Slider / colour / checkbox fields. */}
      <For each={visibleFields(spec()?.fields ?? [], params())}>
        {(f) => {
          if (f.type === 'heading') return <div class="layer-panel__adjust-heading">{f.label}</div>;
          if (f.type === 'color') {
            return (
              <label class="layer-panel__control" data-tip={f.label}>
                {f.label}
                <input
                  type="color"
                  value={toHex(params()[f.key] as [number, number, number])}
                  onInput={(e) => {
                    if (!before) begin();
                    preview({ [f.key]: fromHex(e.currentTarget.value) });
                  }}
                  onChange={() => {
                    commit();
                    before = null;
                  }}
                />
              </label>
            );
          }
          if (f.type === 'check') {
            return (
              <label class="layer-panel__control" data-tip={f.label}>
                <input
                  type="checkbox"
                  checked={!!params()[f.key]}
                  onChange={(e) => commitPatch({ [f.key]: e.currentTarget.checked })}
                />
                {f.label}
              </label>
            );
          }
          if (f.type === 'select') {
            return (
              <label class="layer-panel__control" data-tip={f.label}>
                {f.label}
                <select
                  value={String(params()[f.key] ?? f.options[0].value)}
                  onChange={(e) => commitPatch({ [f.key]: e.currentTarget.value })}
                >
                  <For each={f.options}>{(o) => <option value={o.value}>{o.label}</option>}</For>
                </select>
              </label>
            );
          }
          return (
            <label class="layer-panel__control" data-tip={f.label}>
              {f.label}
              <input
                type="range"
                classList={{ 'adj-row__range': !!f.track, 'has-track': !!f.track }}
                style={f.track ? { background: f.track } : undefined}
                min={f.min}
                max={f.max}
                value={Math.round(((params()[f.key] as number | undefined) ?? f.fallback?.(params()) ?? 0) / f.scale)}
                onPointerDown={begin}
                onInput={(e) => preview({ [f.key]: Number(e.currentTarget.value) * f.scale })}
                onChange={commit}
              />
            </label>
          );
        }}
      </For>

      <Show when={props.node().adjustmentKind === 'invert'}>
        <div class="layer-panel__adjust-empty">No options</div>
      </Show>
    </div>
  );
};
