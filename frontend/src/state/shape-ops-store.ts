import { createSignal } from 'solid-js';
import { vectorSelectionActions } from './vector-selection-store';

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

/**
 * Simplify… and Round Corners… (v0.242.0) share one small dialog: a single
 * amount in document px, remembered per command.
 */
export type AmountCommand = 'simplify' | 'round';
const AMOUNT_KEY: Record<AmountCommand, string> = {
  simplify: 'happypaint:simplify-precision',
  round: 'happypaint:round-radius',
};
export const AMOUNT_DEFAULT: Record<AmountCommand, number> = { simplify: 1, round: 10 };
export const AMOUNT_RANGE: Record<AmountCommand, [number, number]> = { simplify: [0.05, 50], round: [0.1, 5000] };

function loadAmount(cmd: AmountCommand): number {
  try {
    const raw = localStorage.getItem(AMOUNT_KEY[cmd]);
    const v = Number(raw);
    const [lo, hi] = AMOUNT_RANGE[cmd];
    return raw !== null && Number.isFinite(v) && v >= lo && v <= hi ? v : AMOUNT_DEFAULT[cmd];
  } catch {
    return AMOUNT_DEFAULT[cmd];
  }
}

const [amountCmd, setAmountCmd] = createSignal<AmountCommand | null>(null);
export const amountDialog = amountCmd;
export const setAmountDialog = setAmountCmd;

export function amountFor(cmd: AmountCommand): number {
  return loadAmount(cmd);
}
export function rememberAmount(cmd: AmountCommand, v: number): void {
  try {
    localStorage.setItem(AMOUNT_KEY[cmd], String(v));
  } catch {
    /* non-fatal */
  }
}

/** Recolour Artwork (v0.246.0): the colours of the shapes being recoloured
 *  while the dialog is open; null when closed. */
const [recolorList, setRecolorList] = createSignal<import('../engine/vector/recolor-artwork').ArtColor[] | null>(null);
export const recolorRows = recolorList;
export const setRecolorRows = setRecolorList;

/** Open Recolour Artwork on the selection (or the whole active layer); the
 *  canvas refuses with a note when there is nothing to recolour. */
export function openRecolorArtwork(): void {
  const rows = vectorSelectionActions()?.recolorBegin();
  if (rows?.length) setRecolorRows(rows);
}
