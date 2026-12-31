/**
 * Document properties ▸ Add blending — the per-drawing switch for how Add sums
 * in a 16/32-bit drawing (v0.272.5; engine/color/add-model.ts). Same shape as
 * the Pigment mixing switch: the open canvas binds it, the dialog uses it.
 */
import { createSignal } from 'solid-js';
import { CURRENT_ADD_MODEL, type AddModel } from '../engine/color/add-model';

const [model, setModel] = createSignal<AddModel>(CURRENT_ADD_MODEL);
let handler: ((m: AddModel) => void) | null = null;

/** The open drawing's Add model. */
export const addModelNow = model;

/** Whether a canvas is bound (the dialog shows the switch only then). */
export const addModelBound = (): boolean => handler !== null;

/** The open canvas owns the switch: it shows `m` and applies changes through `onChange`. */
export function bindAddModel(m: AddModel, onChange: ((m: AddModel) => void) | null): void {
  setModel(m);
  handler = onChange;
}

/** Switch the open drawing's Add model. */
export function setAddModel(m: AddModel): void {
  if (m === model()) return;
  setModel(m);
  handler?.(m);
}
