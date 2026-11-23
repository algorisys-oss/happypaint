import { createSignal, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import type { Hsv } from '../engine/color/color';
import { hexToHsv, hsvToHex } from '../engine/color/color';

/**
 * Color store — the current brush color as HSV (source of truth, so the
 * picker doesn't lose hue on black/white/gray), plus recent colors and named
 * swatch palettes (persisted to localStorage). Palettes are Procreate-style:
 * any number of named palettes, one active at a time; swatches live in the
 * active palette.
 *
 * Foreground / background (v0.173.0): a second colour parked beside the
 * painting one, swapped with `X` (Photoshop/Krita) and reset to black/white
 * with `D`. Only the foreground paints — the background is a holder, so the
 * picker always edits the foreground and swapping is how you get at the other
 * one. Stored as HSV like the foreground so a swap round-trips exactly (a hex
 * round-trip would drop the hue of a grey).
 */

const SWATCHES_KEY = 'happypaint-swatches'; // legacy (pre-0.138.0) flat list
const PALETTES_KEY = 'happypaint-palettes';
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

export type PickerMode = 'square' | 'wheel' | 'triangle' | 'sliders' | 'harmony' | 'mix';

function loadPickerMode(): PickerMode {
  try {
    const m = localStorage.getItem(PICKER_MODE_KEY);
    if (m === 'square' || m === 'wheel' || m === 'triangle' || m === 'sliders' || m === 'harmony' || m === 'mix') return m;
  } catch {
    /* storage unavailable */
  }
  return 'square';
}

/** Colour-harmony relationship shown in the picker's Harmony mode. */
export type HarmonyType = 'complementary' | 'split' | 'analogous' | 'triadic' | 'tetradic';

const HARMONY_KEY = 'happypaint-harmony-type';

function loadHarmonyType(): HarmonyType {
  try {
    const m = localStorage.getItem(HARMONY_KEY);
    if (m === 'complementary' || m === 'split' || m === 'analogous' || m === 'triadic' || m === 'tetradic') return m;
  } catch {
    /* storage unavailable */
  }
  return 'complementary';
}

const DEFAULT_SWATCHES = [
  '#000000', '#ffffff', '#7f8c8d', '#e74c3c', '#e67e22', '#f1c40f',
  '#2ecc71', '#1abc9c', '#3498db', '#9b59b6', '#8d6e63', '#f8c8dc',
];

export interface Palette {
  id: string;
  name: string;
  colors: string[];
}

function newPaletteId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `p-${Math.random().toString(36).slice(2, 10)}`;
}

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

/**
 * Load palettes, migrating the pre-0.138.0 flat swatch list (kept in place so
 * a downgrade still finds it) into a single "My palette" on first run.
 */
function loadPalettes(): { palettes: Palette[]; activeId: string } {
  try {
    const raw = localStorage.getItem(PALETTES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { palettes?: Palette[]; activeId?: string };
      const palettes = (parsed.palettes ?? []).filter(
        (p): p is Palette =>
          !!p && typeof p.id === 'string' && typeof p.name === 'string' &&
          Array.isArray(p.colors) && p.colors.every((c) => typeof c === 'string'),
      );
      if (palettes.length > 0) {
        const activeId = palettes.some((p) => p.id === parsed.activeId) ? parsed.activeId! : palettes[0].id;
        return { palettes, activeId };
      }
    }
  } catch {
    /* corrupted storage — fall back */
  }
  const migrated: Palette = {
    id: newPaletteId(),
    name: 'My palette',
    colors: loadList(SWATCHES_KEY, DEFAULT_SWATCHES),
  };
  return { palettes: [migrated], activeId: migrated.id };
}

function saveList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage full/unavailable — non-fatal */
  }
}

const initial = hexToHsv('#1b1b1b');
const initialPalettes = loadPalettes();

const [state, setState] = createStore<{
  h: number;
  s: number;
  v: number;
  /** The parked background colour (never paints; `X` swaps it with the fg). */
  bg: Hsv;
  recent: string[];
  palettes: Palette[];
  activePaletteId: string;
  pickerOpen: boolean;
  pickerMode: PickerMode;
  harmonyType: HarmonyType;
  // null = anchored under the toolbar swatch; set = floating panel at x/y
  // (fixed-position screen coords), so it stays open while you paint.
  pickerPos: PickerPos | null;
}>({
  ...initial,
  bg: hexToHsv('#ffffff'),
  recent: loadList(RECENT_KEY, []),
  palettes: initialPalettes.palettes,
  activePaletteId: initialPalettes.activeId,
  pickerOpen: false,
  pickerMode: loadPickerMode(),
  harmonyType: loadHarmonyType(),
  pickerPos: loadPickerPos(),
});

export const colorState = state;

export function currentHex(): string {
  return hsvToHex(state.h, state.s, state.v);
}

/** The parked background colour as hex. */
export function backgroundHex(): string {
  return hsvToHex(state.bg.h, state.bg.s, state.bg.v);
}

/** Set the background colour from a hex string. */
export function setBackgroundHex(hex: string): void {
  setState('bg', hexToHsv(hex));
}

/**
 * Swap foreground and background (`X`). Exact HSV round-trip in both
 * directions, so swapping twice always lands back where you started.
 */
export function swapColors(): void {
  const fg: Hsv = { h: state.h, s: state.s, v: state.v };
  const bg = state.bg;
  setState({ h: bg.h, s: bg.s, v: bg.v, bg: fg });
}

/** Reset to the default black foreground / white background (`D`). */
export function resetColors(): void {
  const black = hexToHsv('#000000');
  setState({ h: black.h, s: black.s, v: black.v, bg: hexToHsv('#ffffff') });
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

export function setHarmonyType(t: HarmonyType): void {
  setState('harmonyType', t);
  try {
    localStorage.setItem(HARMONY_KEY, t);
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

// ── Palettes ────────────────────────────────────────────────────────────────

function savePalettes(): void {
  try {
    localStorage.setItem(
      PALETTES_KEY,
      JSON.stringify({ palettes: state.palettes, activeId: state.activePaletteId }),
    );
  } catch {
    /* storage full/unavailable — non-fatal */
  }
}

export function activePalette(): Palette {
  return state.palettes.find((p) => p.id === state.activePaletteId) ?? state.palettes[0];
}

export function setActivePalette(id: string): void {
  if (!state.palettes.some((p) => p.id === id)) return;
  setState('activePaletteId', id);
  savePalettes();
}

/** Next free "Palette N" name. */
function autoName(): string {
  const taken = new Set(state.palettes.map((p) => p.name));
  for (let n = state.palettes.length + 1; ; n++) {
    const name = `Palette ${n}`;
    if (!taken.has(name)) return name;
  }
}

/** Create a palette (empty unless colors given), make it active, return it. */
export function createPalette(name?: string, colors: string[] = []): Palette {
  const palette: Palette = { id: newPaletteId(), name: name?.trim() || autoName(), colors };
  setState('palettes', (list) => [...list, palette]);
  setState('activePaletteId', palette.id);
  savePalettes();
  return palette;
}

export function renamePalette(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  setState('palettes', (p) => p.id === id, 'name', trimmed);
  savePalettes();
}

export function duplicatePalette(id: string): void {
  const src = state.palettes.find((p) => p.id === id);
  if (!src) return;
  const copy: Palette = { id: newPaletteId(), name: `${src.name} copy`, colors: [...src.colors] };
  const at = state.palettes.findIndex((p) => p.id === id) + 1;
  setState('palettes', (list) => [...list.slice(0, at), copy, ...list.slice(at)]);
  setState('activePaletteId', copy.id);
  savePalettes();
}

/** Delete a palette; the app always keeps at least one (a fresh default). */
export function deletePalette(id: string): void {
  let next = state.palettes.filter((p) => p.id !== id);
  if (next.length === 0) next = [{ id: newPaletteId(), name: 'My palette', colors: [...DEFAULT_SWATCHES] }];
  setState('palettes', next);
  if (state.activePaletteId === id) setState('activePaletteId', next[0].id);
  savePalettes();
}

/** Save a color into the active palette (no duplicates within a palette). */
export function addSwatch(hex: string): void {
  const pal = activePalette();
  if (pal.colors.includes(hex)) return;
  setState('palettes', (p) => p.id === pal.id, 'colors', (c) => [...c, hex]);
  savePalettes();
}

export function removeSwatchAt(index: number): void {
  const pal = activePalette();
  setState('palettes', (p) => p.id === pal.id, 'colors', (c) => c.filter((_, i) => i !== index));
  savePalettes();
}

/** Reorder within the active palette: move the swatch at `from` to `to`. */
export function moveSwatch(from: number, to: number): void {
  const pal = activePalette();
  if (from === to || from < 0 || to < 0 || from >= pal.colors.length || to >= pal.colors.length) return;
  setState('palettes', (p) => p.id === pal.id, 'colors', (c) => {
    const next = [...c];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  });
  savePalettes();
}

// ── Picker edit target (v0.211.11) ──────────────────────────────────────────
// The picker (square / wheel / sliders / hex / swatches) normally edits the
// foreground colour. While the Gradient section is open it edits whatever the
// selected stop is: an Fg stop → the foreground, a Bg stop → the background, a
// Colour stop (or any stop of a Gradient fill layer) → that stop's own colour.
// Round 39: the artist picked colours with the stop selected and the gradient
// never changed — the picker had only ever written the foreground.

export type PickerTarget = 'fg' | 'bg' | 'stop';

const [targetKind, setTargetKind] = createSignal<PickerTarget>('fg');
const [targetLabel, setTargetLabel] = createSignal('');
const [stopHsv, setStopHsv] = createSignal<Hsv>({ h: 0, s: 0, v: 0 });
let stopSink: ((hex: string) => void) | null = null;

/** What the picker edits right now. */
export function pickerTarget(): PickerTarget {
  return targetKind();
}

/** Shown above the picker when it isn't editing the foreground. */
export function pickerTargetLabel(): string {
  return targetLabel();
}

/** Route the picker: `stop` needs the stop's colour and a sink for edits. */
export function routePicker(kind: PickerTarget, opts: { hex?: string; sink?: (hex: string) => void; label?: string } = {}): void {
  stopSink = kind === 'stop' ? (opts.sink ?? null) : null;
  if (kind === 'stop' && opts.hex) setStopHsv({ ...hexToHsv(opts.hex) });
  setTargetLabel(opts.label ?? '');
  setTargetKind(kind);
}

/** A stop's colour changed outside the picker (native input, undo): show it,
 *  keeping the picker's hue where the hex carries none. Reads untracked: the
 *  caller is an effect on the stop, and if it also tracked the picker, every
 *  picker edit would re-run it and put the stop's previous colour back. */
export function syncPickerStop(hex: string): void {
  const cur = untrack(stopHsv);
  if (untrack(targetKind) !== 'stop' || hsvToHex(cur.h, cur.s, cur.v) === hex) return;
  const hsv = hexToHsv(hex);
  setStopHsv({ h: hsv.s === 0 ? cur.h : hsv.h, s: hsv.v === 0 ? cur.s : hsv.s, v: hsv.v });
}

/** The HSV the picker shows. */
export function pickerHsv(): Hsv {
  const kind = targetKind();
  if (kind === 'bg') return state.bg;
  if (kind === 'stop') return stopHsv();
  return { h: state.h, s: state.s, v: state.v };
}

export function pickerHex(): string {
  const c = pickerHsv();
  return hsvToHex(c.h, c.s, c.v);
}

export function setPickerHsv(partial: Partial<Hsv>): void {
  const kind = targetKind();
  if (kind === 'fg') return setHsv(partial);
  if (kind === 'bg') return setState('bg', { ...state.bg, ...partial });
  setStopHsv({ ...stopHsv(), ...partial });
  stopSink?.(pickerHex());
}

/** As `setHex`, through the picker's target. */
export function setPickerHex(hex: string): void {
  if (targetKind() === 'fg') return setHex(hex);
  const cur = pickerHsv();
  const hsv = hexToHsv(hex);
  setPickerHsv({ h: hsv.s === 0 ? cur.h : hsv.h, s: hsv.v === 0 ? cur.s : hsv.s, v: hsv.v });
}
