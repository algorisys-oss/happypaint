import { createStore } from 'solid-js/store';
import {
  MIX_COLS_MAX,
  MIX_COLS_MIN,
  MIX_COUNT_MAX,
  MIX_COUNT_MIN,
  MIX_ROWS_MAX,
  MIX_ROWS_MIN,
  type MixSlot,
  type MixSpace,
  type MixWells,
} from '../engine/color/mix-grid';

/**
 * Settings of the colour picker's Mix mode (intermediate-colour grid, artist
 * round 27): the six colour wells, how many of them are used (2..6, round
 * 29), grid size and mixing space. UI state only, persisted to localStorage
 * like the picker mode.
 */

const KEY = 'happypaint-mix-grid';

export interface MixGridSettings {
  wells: MixWells;
  /** How many wells the grid uses (engine/color/mix-grid.ts MIX_LAYOUT). */
  count: number;
  rows: number;
  cols: number;
  space: MixSpace;
}

/** Warm red, gold, deep blue, near-white at the corners: a first look that
 *  shows every kind of blend. Green and violet wait in the middle wells. */
export const MIX_DEFAULTS: MixGridSettings = {
  wells: { tl: '#c0392b', tm: '#27ae60', tr: '#f4d03f', bl: '#1f3a93', bm: '#8e44ad', br: '#f5f5f5' },
  count: 4,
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
  const w = (p.wells && typeof p.wells === 'object' ? p.wells : {}) as Record<string, unknown>;
  const wells = { ...MIX_DEFAULTS.wells };
  for (const k of Object.keys(wells) as MixSlot[]) {
    const v = w[k];
    if (typeof v === 'string' && HEX.test(v)) wells[k] = v.toLowerCase();
  }
  return {
    wells,
    count: intIn(p.count, MIX_COUNT_MIN, MIX_COUNT_MAX, MIX_DEFAULTS.count),
    rows: intIn(p.rows, MIX_ROWS_MIN, MIX_ROWS_MAX, MIX_DEFAULTS.rows),
    cols: intIn(p.cols, MIX_COLS_MIN, MIX_COLS_MAX, MIX_DEFAULTS.cols),
    space: p.space === 'rgb' || p.space === 'pigment' ? p.space : 'oklab',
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

export function setMixWell(slot: MixSlot, hex: string): void {
  if (!HEX.test(hex)) return;
  setState('wells', slot, hex.toLowerCase());
  save();
}

export function setMixCount(count: number): void {
  setState('count', intIn(count, MIX_COUNT_MIN, MIX_COUNT_MAX, state.count));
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
