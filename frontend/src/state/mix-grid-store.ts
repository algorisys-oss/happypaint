import { createStore } from 'solid-js/store';
import { MIX_COLS_MAX, MIX_COLS_MIN, MIX_ROWS_MAX, MIX_ROWS_MIN, type MixCorners, type MixSpace } from '../engine/color/mix-grid';

/**
 * Settings of the colour picker's Mix mode (intermediate-colour grid, artist
 * round 27): the four corner colours, grid size and mixing space. UI state
 * only, persisted to localStorage like the picker mode.
 */

const KEY = 'happypaint-mix-grid';

export interface MixGridSettings {
  corners: MixCorners;
  rows: number;
  cols: number;
  space: MixSpace;
}

/** Warm red, gold, deep blue, near-white: a first look that shows every kind of blend. */
export const MIX_DEFAULTS: MixGridSettings = {
  corners: ['#c0392b', '#f4d03f', '#1f3a93', '#f5f5f5'],
  rows: 5,
  cols: 7,
  space: 'oklab',
};

const HEX = /^#[0-9a-f]{6}$/i;

const intIn = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;

/** Saved JSON → settings; anything missing or malformed takes its default. */
export function parseMixSettings(raw: string | null): MixGridSettings {
  let p: Partial<Record<keyof MixGridSettings, unknown>> = {};
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (v && typeof v === 'object') p = v as typeof p;
  } catch {
    /* corrupted — defaults */
  }
  const c = Array.isArray(p.corners) ? p.corners : [];
  const corners = MIX_DEFAULTS.corners.map((d, i) =>
    typeof c[i] === 'string' && HEX.test(c[i]) ? (c[i] as string).toLowerCase() : d,
  ) as MixCorners;
  return {
    corners,
    rows: intIn(p.rows, MIX_ROWS_MIN, MIX_ROWS_MAX, MIX_DEFAULTS.rows),
    cols: intIn(p.cols, MIX_COLS_MIN, MIX_COLS_MAX, MIX_DEFAULTS.cols),
    space: p.space === 'rgb' ? 'rgb' : 'oklab',
  };
}

function load(): MixGridSettings {
  try {
    return parseMixSettings(localStorage.getItem(KEY));
  } catch {
    return parseMixSettings(null);
  }
}

const [state, setState] = createStore<MixGridSettings>(load());

export const mixGridState = state;

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* non-fatal */
  }
}

export function setMixCorner(index: 0 | 1 | 2 | 3, hex: string): void {
  if (!HEX.test(hex)) return;
  setState('corners', index, hex.toLowerCase());
  save();
}

export function setMixRows(rows: number): void {
  setState('rows', intIn(rows, MIX_ROWS_MIN, MIX_ROWS_MAX, state.rows));
  save();
}

export function setMixCols(cols: number): void {
  setState('cols', intIn(cols, MIX_COLS_MIN, MIX_COLS_MAX, state.cols));
  save();
}

export function setMixSpace(space: MixSpace): void {
  setState('space', space);
  save();
}
