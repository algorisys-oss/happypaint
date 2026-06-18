import type { BlendMode } from './layer';

/**
 * Blend-mode mapping between happypaint and PSD (ag-psd uses friendly names like
 * 'color dodge'; it writes the 4-char file keys itself). Most map 1:1. `pigment`
 * (our Kubelka–Munk subtractive mix) has no PSD equivalent → Normal on export.
 */

type PsdBlend = string;

const TO_PSD: Record<BlendMode, PsdBlend> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  add: 'linear dodge',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'color-burn': 'color burn',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  difference: 'difference',
  exclusion: 'exclusion',
  'linear-burn': 'linear burn',
  divide: 'divide',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
  pigment: 'normal', // no PSD equivalent
};

/** Reverse: PSD blend name → our BlendMode (unknown / 'pass through' → normal). */
const FROM_PSD: Record<string, BlendMode> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  'linear dodge': 'add',
  darken: 'darken',
  lighten: 'lighten',
  'color dodge': 'color-dodge',
  'color burn': 'color-burn',
  'hard light': 'hard-light',
  'soft light': 'soft-light',
  difference: 'difference',
  exclusion: 'exclusion',
  'linear burn': 'linear-burn',
  divide: 'divide',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

export function blendToPsd(mode: BlendMode): PsdBlend {
  return TO_PSD[mode] ?? 'normal';
}

export function blendFromPsd(mode: string | undefined): BlendMode {
  return (mode && FROM_PSD[mode]) || 'normal';
}
