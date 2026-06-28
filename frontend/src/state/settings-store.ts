import { createStore } from 'solid-js/store';
import { type ActionId, KEY_ACTIONS, eventToCombo } from '../input/keybindings';

/**
 * Settings store — persisted user preferences. For now it holds keyboard
 * shortcut overrides (action id → combo string); it's deliberately structured
 * so other settings (defaults, UI prefs, …) can slot in later without churn.
 *
 * Shortcuts resolve as: a user override if present, else the action's built-in
 * default(s). `actionForEvent` does the reverse lookup the canvas needs.
 */

/**
 * How a brush's `size` value maps to the mark it lays down (Procreate's
 * "Scaling" property):
 *   'canvas' — size is in **document px**: the stroke is always that many doc
 *     px wide regardless of zoom (it just *looks* bigger when zoomed in). This
 *     is the default and matches Krita/Photoshop.
 *   'screen' — size is in **screen px**: the engine converts it to doc px at
 *     stroke start (size ÷ zoom) so the mark's on-screen thickness stays
 *     uniform no matter how far you've zoomed in/out.
 */
export type BrushSizeScaling = 'canvas' | 'screen';

interface SettingsState {
  /** Per-action override; absent = use the action's built-in default. */
  keybindings: Partial<Record<ActionId, string>>;
  /** Upper limit for brush size, in document px. Configurable like Krita
   * (default 1000, allowed up to 10000). The size slider tops out here and the
   * numeric field / `setSize` clamp to it. */
  maxBrushSize: number;
  /** Whether brush size is measured in canvas (doc) px or screen px. */
  brushSizeScaling: BrushSizeScaling;
  /** Global "always use pen pressure for Size" — Photoshop's options-bar
   *  override. When on, pressure fully drives size for *any* brush, ignoring its
   *  own dynamics. */
  forceSizePressure: boolean;
  /** Global "always use pen pressure for Opacity" (drives per-dab flow). */
  forceOpacityPressure: boolean;
}

const STORAGE_KEY = 'happypaint-settings';

/** Hard ceiling we never let the configured max exceed (Krita's own cap). */
export const BRUSH_SIZE_HARD_MAX = 10000;
export const DEFAULT_MAX_BRUSH_SIZE = 1000;

export const DEFAULT_BRUSH_SIZE_SCALING: BrushSizeScaling = 'canvas';

function clampMaxBrushSize(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_MAX_BRUSH_SIZE;
  return Math.min(BRUSH_SIZE_HARD_MAX, Math.max(10, v));
}

function coerceScaling(v: unknown): BrushSizeScaling {
  return v === 'screen' ? 'screen' : DEFAULT_BRUSH_SIZE_SCALING;
}

function load(): SettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.keybindings) {
        return {
          keybindings: parsed.keybindings,
          maxBrushSize: clampMaxBrushSize(parsed.maxBrushSize ?? DEFAULT_MAX_BRUSH_SIZE),
          brushSizeScaling: coerceScaling(parsed.brushSizeScaling),
          forceSizePressure: !!parsed.forceSizePressure,
          forceOpacityPressure: !!parsed.forceOpacityPressure,
        };
      }
    }
  } catch {
    /* storage unavailable / corrupt — fall back to defaults */
  }
  return {
    keybindings: {},
    maxBrushSize: DEFAULT_MAX_BRUSH_SIZE,
    brushSizeScaling: DEFAULT_BRUSH_SIZE_SCALING,
    forceSizePressure: false,
    forceOpacityPressure: false,
  };
}

const [state, setState] = createStore<SettingsState>(load());

export const settingsState = state;

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* non-fatal */
  }
}

/** The combos currently bound to an action (override replaces all defaults). */
export function combosFor(id: ActionId): string[] {
  const override = state.keybindings[id];
  if (override) return [override];
  return KEY_ACTIONS.find((a) => a.id === id)?.defaults ?? [];
}

/** Reverse lookup combo → action id (first binding wins on a clash; the
 * settings UI flags duplicates). Cheap to rebuild — called once per keydown. */
function comboToAction(): Map<string, ActionId> {
  const map = new Map<string, ActionId>();
  for (const action of KEY_ACTIONS) {
    for (const combo of combosFor(action.id)) {
      if (!map.has(combo)) map.set(combo, action.id);
    }
  }
  return map;
}

/** Resolve a keyboard event to a configured action, if any. */
export function actionForEvent(e: KeyboardEvent): ActionId | null {
  return comboToAction().get(eventToCombo(e)) ?? null;
}

/** Action currently using `combo` (other than `self`) — for conflict warnings. */
export function conflictFor(combo: string, self: ActionId): ActionId | null {
  for (const action of KEY_ACTIONS) {
    if (action.id === self) continue;
    if (combosFor(action.id).includes(combo)) return action.id;
  }
  return null;
}

export function setKeybinding(id: ActionId, combo: string): void {
  setState('keybindings', id, combo);
  persist();
}

export function resetKeybinding(id: ActionId): void {
  setState('keybindings', id, undefined);
  persist();
}

export function resetAllKeybindings(): void {
  setState('keybindings', {});
  persist();
}

/** Configured upper limit for brush size (doc px). */
export function setMaxBrushSize(n: number): void {
  setState('maxBrushSize', clampMaxBrushSize(n));
  persist();
}

/** Set how brush size is measured (canvas/doc px vs screen px). */
export function setBrushSizeScaling(mode: BrushSizeScaling): void {
  setState('brushSizeScaling', coerceScaling(mode));
  persist();
}

/** Global "always use pressure for Size" override (Photoshop-style). */
export function setForceSizePressure(on: boolean): void {
  setState('forceSizePressure', on);
  persist();
}
export function toggleForceSizePressure(): void {
  setForceSizePressure(!state.forceSizePressure);
}

/** Global "always use pressure for Opacity" override (drives per-dab flow). */
export function setForceOpacityPressure(on: boolean): void {
  setState('forceOpacityPressure', on);
  persist();
}
export function toggleForceOpacityPressure(): void {
  setForceOpacityPressure(!state.forceOpacityPressure);
}

/**
 * Convert a UI brush-size value into the **document-px** size the engine
 * should paint, honouring the current scaling mode. In 'screen' mode the
 * value is screen px, so we divide by the viewport zoom so the on-screen
 * thickness stays constant; in 'canvas' mode it's already doc px. Bake this
 * at stroke start (like Procreate) — the size is fixed for the whole stroke.
 */
export function docBrushSize(uiSize: number, viewportScale: number): number {
  if (state.brushSizeScaling !== 'screen') return uiSize;
  const s = viewportScale > 0 ? viewportScale : 1;
  return uiSize / s;
}
