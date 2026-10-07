import { createStore } from 'solid-js/store';
import {
  BUILTIN_PRESETS,
  GRADIENT_SHAPES,
  sanitizeStops,
  type ColorStop,
  type GradientPreset,
  type GradientShape,
} from '../utils/gradient';

/**
 * gradient-store — the Gradient tool's current shape and stops, plus the
 * artist's saved gradient presets (round 25, v0.188.0). Persisted to
 * localStorage like palettes: a preset library is a per-artist kit, not part of
 * any one document. Reverse stays in tool-store, next to the other toolbar
 * toggles.
 *
 * The built-in presets (Foreground to Transparent / to Background) live in
 * `utils/gradient.ts` and are never stored, so they can't be lost or edited.
 */

const STORAGE_KEY = 'happypaint-gradients';

export interface GradientState {
  shape: GradientShape;
  stops: ColorStop[];
  /** The artist's own presets (built-ins excluded). */
  presets: GradientPreset[];
  /** The preset the current stops came from, or null once they're edited. */
  activePresetId: string | null;
}

const clone = (stops: readonly ColorStop[]): ColorStop[] =>
  stops.map((s) => ({ ...s, color: [s.color[0], s.color[1], s.color[2]] }));

/** The state a first run starts with: the tool's long-standing default. */
export function defaultGradientState(): GradientState {
  return { shape: 'linear', stops: clone(BUILTIN_PRESETS[0].stops), presets: [], activePresetId: BUILTIN_PRESETS[0].id };
}

/** Parse what storage held. Anything malformed falls back field by field. */
export function parseGradientState(raw: string | null): GradientState {
  const base = defaultGradientState();
  if (!raw) return base;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return base;
  }
  if (!parsed || typeof parsed !== 'object') return base;
  const shape = GRADIENT_SHAPES.includes(parsed.shape as GradientShape) ? (parsed.shape as GradientShape) : base.shape;
  const stops = sanitizeStops(parsed.stops) ?? base.stops;
  const presets: GradientPreset[] = [];
  if (Array.isArray(parsed.presets)) {
    for (const p of parsed.presets as Record<string, unknown>[]) {
      const ps = p && sanitizeStops(p.stops);
      if (ps && typeof p.id === 'string' && typeof p.name === 'string') presets.push({ id: p.id, name: p.name, stops: ps });
    }
  }
  const ids = new Set([...BUILTIN_PRESETS.map((p) => p.id), ...presets.map((p) => p.id)]);
  const activePresetId = typeof parsed.activePresetId === 'string' && ids.has(parsed.activePresetId) ? parsed.activePresetId : null;
  return { shape, stops, presets, activePresetId };
}

function load(): GradientState {
  try {
    return parseGradientState(localStorage.getItem(STORAGE_KEY));
  } catch {
    return defaultGradientState(); // storage blocked
  }
}

const [state, setState] = createStore<GradientState>(load());

export const gradientState = state;

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full/unavailable — non-fatal */
  }
}

/** Built-ins first, then the artist's own. */
export function allGradientPresets(): GradientPreset[] {
  return [...BUILTIN_PRESETS, ...state.presets];
}

export function setGradientShape(shape: GradientShape): void {
  setState('shape', shape);
  persist();
}

/**
 * Replace the stops. `commit` false is a live preview (a stop being dragged or
 * a colour being picked) and skips the storage write.
 */
export function setGradientStops(stops: ColorStop[], commit = true): void {
  setState({ stops: clone(stops), activePresetId: null });
  if (commit) persist();
}

export function applyGradientPreset(id: string): void {
  const preset = allGradientPresets().find((p) => p.id === id);
  if (!preset) return;
  setState({ stops: clone(preset.stops), activePresetId: id });
  persist();
}

/**
 * Save stops as a new preset: the tool's current stops (which then become
 * that preset, so it shows as active), or `from` — a Gradient fill layer's
 * stops, which leave the tool's own state alone.
 */
export function saveGradientPreset(name?: string, from?: readonly ColorStop[]): string {
  const id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const preset: GradientPreset = { id, name: name?.trim() || `Gradient ${state.presets.length + 1}`, stops: clone(from ?? state.stops) };
  setState({ presets: [...state.presets, preset], activePresetId: from ? state.activePresetId : id });
  persist();
  return id;
}

/** Delete one of the artist's presets. Built-ins can't be deleted. */
export function deleteGradientPreset(id: string): void {
  if (!state.presets.some((p) => p.id === id)) return;
  setState({
    presets: state.presets.filter((p) => p.id !== id),
    activePresetId: state.activePresetId === id ? null : state.activePresetId,
  });
  persist();
}
