import { createSignal } from 'solid-js';
import { BRUSH_PRESETS } from '../engine/brush/brush-presets';
import { coercePerDip, PER_DIP_DEFAULT, type DipInk } from '../engine/brush/dip-ink';

/**
 * Dip-ink mode (v0.256.0) — UI state for a nib that must be dipped.
 *
 * - **Preferences** (localStorage, this device only): on/off (off by default),
 *   ink per dip, and the optional ink well on the canvas with its position.
 *   Nothing here goes into a drawing or a brush file.
 * - **The ink level** (this session only): 1 after a dip, run down by each
 *   stroke. One nib for all Ink brushes, so switching nibs keeps the ink.
 *
 * The engine draws; it is told the level a stroke starts with
 * ({@link dipInkFor}) and the canvas writes back what is left on lift.
 */

const KEY = 'happypaint-dip-ink';

export interface DipInkPrefs {
  on: boolean;
  perDip: number;
  /** Show the ink well on the canvas (touch it with the pen to dip). */
  well: boolean;
  /** Ink-well position, in CSS px from the window's top-left; null = default. */
  wellPos: { x: number; y: number } | null;
}

export const DEFAULT_DIP_INK: DipInkPrefs = { on: false, perDip: PER_DIP_DEFAULT, well: false, wellPos: null };

/** Untrusted storage → prefs; anything unknown falls back to the default. */
export function sanitizeDipInk(v: unknown): DipInkPrefs {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...DEFAULT_DIP_INK };
  const o = v as Record<string, unknown>;
  const p = o.wellPos as Record<string, unknown> | null | undefined;
  const pos =
    p && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)
      ? { x: Number(p.x), y: Number(p.y) }
      : null;
  return { on: o.on === true, perDip: coercePerDip(o.perDip), well: o.well === true, wellPos: pos };
}

function read(): DipInkPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return sanitizeDipInk(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_DIP_INK };
  }
}

const [prefs, setPrefsSignal] = createSignal<DipInkPrefs>(read());
const [level, setLevelSignal] = createSignal(1);

function save(next: DipInkPrefs): void {
  setPrefsSignal(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full / unavailable: still works for this session
  }
}

export const dipInkPrefs = prefs;
/** Ink on the nib, 0..1. */
export const inkLevel = level;

export function setDipInkOn(on: boolean): void {
  save({ ...prefs(), on });
  if (on) setLevelSignal(1); // start with a freshly dipped nib
}
export function setInkPerDip(perDip: number): void {
  save({ ...prefs(), perDip: coercePerDip(perDip) });
}
export function setInkWell(well: boolean): void {
  save({ ...prefs(), well });
}
export function setInkWellPos(pos: { x: number; y: number } | null): void {
  save({ ...prefs(), wellPos: pos });
}

/** Dip the nib: full ink again. */
export function dipNib(): void {
  setLevelSignal(1);
}

/** What a stroke left on the nib (ignored when not a number). */
export function setInkLevel(v: number | null | undefined): void {
  if (typeof v === 'number' && Number.isFinite(v)) setLevelSignal(Math.min(1, Math.max(0, v)));
}

/** The manga nibs that are dip pens in real life (not the Millipen, a
 *  fineliner, nor the tone tools). */
const MANGA_DIP_NIBS = ['manga-g-pen', 'manga-maru-pen', 'manga-kabura-pen', 'manga-school-pen'];
const INK_IDS = new Set([
  ...BRUSH_PRESETS.filter((p) => p.category === 'Ink').map((p) => p.id),
  ...MANGA_DIP_NIBS.filter((id) => BRUSH_PRESETS.some((p) => p.id === id)),
]);

/** Is this brush an ink nib (the Ink category, or a manga dip pen)? */
export function isInkBrush(presetId: string): boolean {
  return INK_IDS.has(presetId);
}

/** True when strokes with this brush run on dipped ink. */
export function dipInkActive(presetId: string): boolean {
  return prefs().on && isInkBrush(presetId);
}

/** The dip-ink load for a stroke starting now, or undefined for endless ink. */
export function dipInkFor(presetId: string): DipInk | undefined {
  return dipInkActive(presetId) ? { perDip: prefs().perDip, level: level() } : undefined;
}
