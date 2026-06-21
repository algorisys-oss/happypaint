import { createStore } from 'solid-js/store';
import type { Hsv } from '../engine/color/color';
import { hexToHsv, hsvToHex } from '../engine/color/color';

/**
 * Color store — the current brush color as HSV (source of truth, so the
 * picker doesn't lose hue on black/white/gray), plus recent colors and saved
 * swatches (persisted to localStorage).
 */

const SWATCHES_KEY = 'happypaint-swatches';
const RECENT_KEY = 'happypaint-recent-colors';
const PICKER_MODE_KEY = 'happypaint-picker-mode';
const PICKER_POS_KEY = 'happypaint-picker-pos';
const MAX_RECENT = 10;

export type PickerPos = { x: number; y: number };

function loadPickerPos(): PickerPos | null {
  try {
    const raw = localStorage.getItem(PICKER_POS_KEY);
    if (!raw) return null;
    const p: unknown = JSON.parse(raw);
    if (p && typeof p === 'object' && typeof (p as PickerPos).x === 'number' && typeof (p as PickerPos).y === 'number') {
      return p as PickerPos;
    }
  } catch {
    /* corrupted storage — fall back */
  }
  return null;
}

export type PickerMode = 'square' | 'wheel' | 'triangle' | 'sliders';

function loadPickerMode(): PickerMode {
  try {
    const m = localStorage.getItem(PICKER_MODE_KEY);
    if (m === 'square' || m === 'wheel' || m === 'triangle' || m === 'sliders') return m;
  } catch {
    /* storage unavailable */
  }
  return 'square';
}

const DEFAULT_SWATCHES = [
  '#000000', '#ffffff', '#7f8c8d', '#e74c3c', '#e67e22', '#f1c40f',
  '#2ecc71', '#1abc9c', '#3498db', '#9b59b6', '#8d6e63', '#f8c8dc',
];

function loadList(key: string, fallback: string[]): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((s) => typeof s === 'string')) return parsed;
  } catch {
    /* corrupted storage — fall back */
  }
  return fallback;
}

function saveList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage full/unavailable — non-fatal */
  }
}

const initial = hexToHsv('#1b1b1b');

const [state, setState] = createStore<{
  h: number;
  s: number;
  v: number;
  recent: string[];
  swatches: string[];
  pickerOpen: boolean;
  pickerMode: PickerMode;
  // null = anchored under the toolbar swatch; set = floating panel at x/y
  // (fixed-position screen coords), so it stays open while you paint.
  pickerPos: PickerPos | null;
}>({
  ...initial,
  recent: loadList(RECENT_KEY, []),
  swatches: loadList(SWATCHES_KEY, DEFAULT_SWATCHES),
  pickerOpen: false,
  pickerMode: loadPickerMode(),
  pickerPos: loadPickerPos(),
});

export const colorState = state;

export function currentHex(): string {
  return hsvToHex(state.h, state.s, state.v);
}

export function setHsv(partial: Partial<Hsv>): void {
  setState(partial);
}

/** Set from a hex string, preserving hue/saturation where the hex is ambiguous. */
export function setHex(hex: string): void {
  const hsv = hexToHsv(hex);
  setState({
    h: hsv.s === 0 ? state.h : hsv.h, // grays carry no hue — keep the wheel position
    s: hsv.v === 0 ? state.s : hsv.s, // black carries no saturation either
    v: hsv.v,
  });
}

export function togglePicker(open?: boolean): void {
  setState('pickerOpen', open ?? !state.pickerOpen);
}

/** Float the picker at the given screen coords, or re-dock it (null). Persisted. */
export function setPickerPos(pos: PickerPos | null): void {
  setState('pickerPos', pos);
  try {
    if (pos) localStorage.setItem(PICKER_POS_KEY, JSON.stringify(pos));
    else localStorage.removeItem(PICKER_POS_KEY);
  } catch {
    /* non-fatal */
  }
}

export function setPickerMode(mode: PickerMode): void {
  setState('pickerMode', mode);
  try {
    localStorage.setItem(PICKER_MODE_KEY, mode);
  } catch {
    /* non-fatal */
  }
}

/** Record a color the user actually painted with. */
export function pushRecent(hex: string): void {
  const next = [hex, ...state.recent.filter((c) => c !== hex)].slice(0, MAX_RECENT);
  setState('recent', next);
  saveList(RECENT_KEY, next);
}

export function addSwatch(hex: string): void {
  if (state.swatches.includes(hex)) return;
  const next = [...state.swatches, hex];
  setState('swatches', next);
  saveList(SWATCHES_KEY, next);
}

export function removeSwatch(hex: string): void {
  const next = state.swatches.filter((c) => c !== hex);
  setState('swatches', next);
  saveList(SWATCHES_KEY, next);
}
