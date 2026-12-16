import { createSignal } from 'solid-js';

/** The Appearance panel (v0.250.0; Select Shape's Path ▾ ▸ Appearance…). */
const [open, setOpen] = createSignal(false);
export const appearancePanelOpen = open;
export const setAppearancePanelOpen = setOpen;
