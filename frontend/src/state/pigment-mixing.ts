/**
 * Document properties ▸ Pigment mixing — the per-drawing switch between the
 * original pigment model and spectral mixing (v0.257.0; engine/color/
 * pigment-model.ts). Same shape as the Fonts switch: the open canvas binds it,
 * the dialog reads and sets it.
 */
import { createSignal } from 'solid-js';
import { CURRENT_PIGMENT_MODEL, type PigmentModel } from '../engine/color/pigment-model';

const [model, setModel] = createSignal<PigmentModel>(CURRENT_PIGMENT_MODEL);
let handler: ((m: PigmentModel) => void) | null = null;

/** The open drawing's pigment model. */
export const pigmentModelNow = model;

/** Whether a canvas is bound (the dialog shows the switch only then). */
export const pigmentModelBound = (): boolean => handler !== null;

/** The open canvas owns the switch: it shows `m` and applies changes through `onChange`. */
export function bindPigmentModel(m: PigmentModel, onChange: ((m: PigmentModel) => void) | null): void {
  setModel(m);
  handler = onChange;
}

/** Switch the open drawing's pigment model. */
export function setPigmentModel(m: PigmentModel): void {
  if (m === model()) return;
  setModel(m);
  handler?.(m);
}
