import { createSignal } from 'solid-js';
import type { GlobalSwatch } from '../engine/vector/global-swatches';

/**
 * swatch-store — the drawing's global swatches for the UI (v0.245.0). The
 * engine owns the list (`PaintEngine.globalSwatches`, saved with the
 * drawing); the canvas mirrors it here on every change. Editing goes through
 * the vector selection actions, which recolour the linked shapes in the same
 * undo step.
 */
const [list, setList] = createSignal<GlobalSwatch[]>([]);
export const globalSwatches = list;
export const setGlobalSwatchesView = setList;

const [open, setOpen] = createSignal(false);
/** The Global Swatches panel (a popover from Select Shape's Path ▾). */
export const swatchesPanelOpen = open;
export const setSwatchesPanelOpen = setOpen;

/** Which part a click on a swatch paints: the fill or the stroke. */
const [part, setPart] = createSignal<'fill' | 'stroke'>('fill');
export const swatchTarget = part;
export const setSwatchTarget = setPart;
