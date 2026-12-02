import { createSignal } from 'solid-js';

/**
 * shape-ops-store — Select Shape's Path ▾ menu (Offset Path…, Outline
 * Stroke) and the Offset Path dialog (docs/pro-vector-roadmap.md). UI state
 * only; the canvas does the work through vectorSelectionActions. The last
 * offset distance is remembered, as Illustrator does.
 */

const KEY = 'happypaint:offset-distance';

function loadDistance(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v !== 0 ? Math.max(-1000, Math.min(1000, v)) : 10;
  } catch {
    return 10;
  }
}

const [menuAt, setMenuAt] = createSignal<{ x: number; y: number } | null>(null);
export const shapeMenuAt = menuAt;
export const setShapeMenuAt = setMenuAt;

const [dialogOpen, setDialogOpen] = createSignal(false);
export const offsetDialogOpen = dialogOpen;
export const setOffsetDialogOpen = setDialogOpen;

const [distance, setDistanceSignal] = createSignal(loadDistance());
export const offsetDistance = distance;
export function setOffsetDistance(d: number): void {
  if (!Number.isFinite(d)) return;
  const v = Math.max(-1000, Math.min(1000, d));
  setDistanceSignal(v);
  try {
    localStorage.setItem(KEY, String(v));
  } catch {
    /* non-fatal */
  }
}
