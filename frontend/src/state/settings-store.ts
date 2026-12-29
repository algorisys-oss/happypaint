import { createStore } from 'solid-js/store';
import { applyUiScale, clampUiScale } from '../utils/ui-scale';
import { DEFAULT_MAX_HISTORY_ENTRIES } from '../engine/history/history';
import { type ActionId, KEY_ACTIONS, eventToCombo } from '../input/keybindings';
import {
  coerceFloat,
  coerceMode,
  DEFAULT_FLOAT,
  type FloatPlace,
  type SideSlidersMode,
} from '../utils/side-sliders-placement';
import { coercePenCurve, DEFAULT_PEN_CURVE, type PenPressureCurve } from '../input/pen-pressure-curve';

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

/**
 * Brush-cursor style (v0.152.0), mirroring yappy's `pointerStyle` setting.
 *   'ring'      — outline at the brush's size, following the tip shape (default)
 *   'crosshair' — a fixed small cross at the exact centre, size-independent
 *   'both'      — the ring plus a centre cross (Rebelle's; precision at any size)
 *   'dot'       — a small filled dot; the least intrusive
 * A big soft brush makes the ring alone useless for placing a mark precisely,
 * which is why the centre marker exists.
 */
export type BrushCursorStyle = 'ring' | 'crosshair' | 'both' | 'dot';

/**
 * When the open drawing is written to the browser's storage (the copy the
 * gallery opens). Artist request 2026-11-06, alongside making each save cheap:
 *   'pause'  — a couple of seconds after you stop (the default; always was)
 *   '2m' … '15m' — at most that often while there are unsaved changes, timed
 *     from the first one, so continuous drawing still gets saved
 *   'manual' — only on Ctrl/Cmd+S or File › Save. Switching drawings, leaving
 *     the editor and hiding the tab still save, because the browser copy is
 *     the only copy, and closing the tab with unsaved changes asks first.
 */
export type AutosaveMode = 'pause' | '2m' | '5m' | '10m' | '15m' | 'manual';
export const AUTOSAVE_MODES: { id: AutosaveMode; label: string }[] = [
  { id: 'pause', label: 'When you pause' },
  { id: '2m', label: 'Every 2 minutes' },
  { id: '5m', label: 'Every 5 minutes' },
  { id: '10m', label: 'Every 10 minutes' },
  { id: '15m', label: 'Every 15 minutes' },
  { id: 'manual', label: 'Manual (Ctrl+S)' },
];
export const DEFAULT_AUTOSAVE: AutosaveMode = 'pause';
function coerceAutosave(v: unknown): AutosaveMode {
  return AUTOSAVE_MODES.some((m) => m.id === v) ? (v as AutosaveMode) : DEFAULT_AUTOSAVE;
}
/** Minutes between interval saves, or null for 'pause' / 'manual'. */
export function autosaveMinutes(mode: AutosaveMode): number | null {
  const m = /^(\d+)m$/.exec(mode);
  return m ? Number(m[1]) : null;
}

/** How the animation timeline counts: frame numbers or elapsed seconds. */
export type TimelineMetric = 'frames' | 'seconds';

/** Brushes panel tiles (v0.258.4). */
export type BrushLibView = 'large' | 'compact' | 'list';

interface SettingsState {
  /** Per-action override; absent = use the action's built-in default. */
  keybindings: Partial<Record<ActionId, string>>;
  /** Upper limit for brush size, in document px. Configurable like Krita
   * (default 1000, allowed up to 10000). The size slider tops out here and the
   * numeric field / `setSize` clamp to it. */
  maxBrushSize: number;
  /** Show the open-documents tab strip (docs/multi-document-spec.md).
   *  On by default since v0.170.8 — see `documentTabsFrom`. */
  documentTabs: boolean;
  /** How many documents may stay open at once. Each open tab is a document
   *  whose name and thumbnail are restored at boot, so this is a real cost —
   *  opening past the cap closes the least-recently-active tab. */
  maxOpenTabs: number;
  /** Whether brush size is measured in canvas (doc) px or screen px. */
  brushSizeScaling: BrushSizeScaling;
  /** Global "always use pen pressure for Size" — Photoshop's options-bar
   *  override. When on, pressure fully drives size for *any* brush, ignoring its
   *  own dynamics. */
  forceSizePressure: boolean;
  /** Global "always use pen pressure for Opacity" (drives per-dab flow). */
  forceOpacityPressure: boolean;
  /** Rejoin a pen stroke across a brief tip dip (budget pens whose tip cuts
   *  out at light pressure). Off by default: it cannot tell a dip from a short
   *  slow hop, so it fuses close marks into one stroke (`input/pointer-router`). */
  penDipRecovery: boolean;
  /** Brushes panel tiles: Large (default), Compact or List (v0.258.4). */
  brushLibView: BrushLibView;
  /** QuickShape (v0.258.1): draw and hold to snap a stroke into a line,
   *  circle, ellipse or other shape. On by default; off for artists who pause
   *  mid-stroke (an XP-Pen user's slow strokes kept turning into lines). */
  quickShape: boolean;
  /** Manga panels (v0.267.2): a stroke that starts inside another panel
   *  draws on that panel's layer (`engine/panel/panel-target.ts`). On by
   *  default; off keeps every stroke on the layer picked in Layers. */
  panelAutoTarget: boolean;
  /** How long the pen must stay still before QuickShape snaps, in ms. */
  quickShapeHoldMs: number;
  /** QuickShape also for mouse and trackpad strokes (on by default, as
   *  before). A trackpad drag pauses while the finger is repositioned. */
  quickShapeMouse: boolean;
  /** App-wide pen pressure response, applied before any brush's own curve
   *  (`input/pen-pressure-curve.ts`). Lets a pen that reports low raw values
   *  reach full pressure without pressing hard (round 40). */
  penPressure: PenPressureCurve;
  /** Brush-cursor style on the canvas. */
  brushCursor: BrushCursorStyle;
  /** Draw the cursor in the current paint colour instead of the neutral
   *  difference-blended grey. Far easier to see on a busy canvas, and it
   *  previews the colour you're about to lay down (Rebelle does this). */
  cursorUseColor: boolean;
  /** Trace the cursor outline from the active tip's own coverage mask instead of
   *  drawing a plain circle — Photoshop's "Normal Brush Tip" cursor. Procedural
   *  tips (round/square) keep their exact geometric outline either way. */
  cursorTipShape: boolean;
  /** Cursor outline thickness in px (1–4). The 1px hairline disappears on a
   *  textured canvas; 2 is a good default on a hi-dpi screen. */
  cursorThickness: number;
  /** Animation timeline readout: frame counts or seconds (Callipeg's timeline
   *  metric — frames while animating, time when timing an animatic). */
  timelineMetric: TimelineMetric;
  /** How many undo steps the history keeps (Krita's "Number of undo levels").
   * Fewer steps free memory on a big canvas; more give a longer runway back.
   * The engine's memory budget still evicts first if the steps are expensive. */
  maxHistorySteps: number;
  /** Procreate-style Size / Opacity strip beside the canvas. */
  sideSliders: boolean;
  /** Where it lives: a stage edge, floating, or inside the tool panel (round 27). */
  sideSlidersMode: SideSlidersMode;
  /** On an edge: its offset along that edge from the centre, in CSS px (dragged). */
  sideSlidersOffset: number;
  /** When floating: stage-relative position and orientation. */
  sideSlidersFloat: FloatPlace;
  /** When the drawing autosaves to browser storage (see AutosaveMode). */
  autosave: AutosaveMode;
  /** Keep layers nobody is editing as compact tiles (v0.215.6+); off returns
   *  to one full-size texture per layer. Default on. */
  compactLayers: boolean;
  /** PSD import keeps Photoshop's own data (v0.241.24), stored compactly, so
   *  untouched layers export back exactly. Off: plain happypaint layers. Default on. */
  keepPsdData: boolean;
  /** Save a full-size picture of the drawing inside each .happypaint file
   *  (review R4, v0.241.28), as Export PNG makes it. Default on. */
  savePicture: boolean;
  /** Interface size, as a fraction (1 = 100%). Acts in the desktop app only
   *  (`utils/ui-scale.ts`); a browser's own zoom does the same in a tab. */
  uiScale: number;
}

const STORAGE_KEY = 'happypaint-settings';

/** Hard ceiling we never let the configured max exceed (Krita's own cap). */
export const BRUSH_SIZE_HARD_MAX = 10000;
export const DEFAULT_MAX_BRUSH_SIZE = 1000;

export const DEFAULT_BRUSH_SIZE_SCALING: BrushSizeScaling = 'canvas';

/** Bounds for the undo/redo step cap (Krita allows a comparable range). */
export const MIN_HISTORY_STEPS = 5;
export const MAX_HISTORY_STEPS = 1000;

function clampHistorySteps(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_MAX_HISTORY_ENTRIES;
  return Math.min(MAX_HISTORY_STEPS, Math.max(MIN_HISTORY_STEPS, v));
}

function clampMaxBrushSize(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_MAX_BRUSH_SIZE;
  return Math.min(BRUSH_SIZE_HARD_MAX, Math.max(10, v));
}

function coerceScaling(v: unknown): BrushSizeScaling {
  return v === 'screen' ? 'screen' : DEFAULT_BRUSH_SIZE_SCALING;
}

export const DEFAULT_BRUSH_CURSOR: BrushCursorStyle = 'ring';
const CURSOR_STYLES: BrushCursorStyle[] = ['ring', 'crosshair', 'both', 'dot'];

function coerceCursor(v: unknown): BrushCursorStyle {
  return CURSOR_STYLES.includes(v as BrushCursorStyle)
    ? (v as BrushCursorStyle)
    : DEFAULT_BRUSH_CURSOR;
}

export const DEFAULT_MAX_OPEN_TABS = 6;
export const MIN_OPEN_TABS = 2;
export const MAX_OPEN_TABS = 12;

export function clampOpenTabs(v: unknown): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return DEFAULT_MAX_OPEN_TABS;
  return Math.min(MAX_OPEN_TABS, Math.max(MIN_OPEN_TABS, n));
}

function clampThickness(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(4, Math.max(1, n)) : 1;
}

/**
 * Stored-settings schema version, written by `persist()`.
 *
 * v0 (≤ v0.170.7) — no `version` key. The tab strip shipped **off** (v0.168.2)
 *   and stayed invisible: a field-test artist asked for "move a layer between
 *   artwork files" three days after copy-between-drawings shipped, because
 *   nothing on screen said the feature existed.
 * v1 (v0.170.8) — the strip is on by default.
 */
export const SETTINGS_VERSION = 1;

/**
 * Resolve `documentTabs` out of a stored settings blob.
 *
 * The awkward part is that `persist()` writes the *whole* state, so every
 * existing user has `documentTabs: false` on disk — written by the old default,
 * not chosen by them. Reading it back as a preference would make the new
 * default reach nobody but a fresh install.
 *
 * So the version is what separates a decision from an inherited default: a
 * pre-v1 blob had no way to express "off, and I mean it", so its `false` is
 * discarded; from v1 on the stored value is a real choice and is obeyed.
 */
export function documentTabsFrom(parsed: unknown): boolean {
  const o = parsed as { version?: unknown; documentTabs?: unknown } | null;
  if (!o || typeof o !== 'object') return true;
  return Number(o.version) >= 1 ? !!o.documentTabs : true;
}

/** QuickShape's hold time: 0.6 s by default (as before v0.258.1), 0.4–2 s. */
export const DEFAULT_QUICKSHAPE_HOLD_MS = 600;
export const QUICKSHAPE_HOLD_MIN_MS = 400;
export const QUICKSHAPE_HOLD_MAX_MS = 2000;
export function clampQuickShapeHold(ms: unknown): number {
  const n = typeof ms === 'number' && Number.isFinite(ms) ? ms : DEFAULT_QUICKSHAPE_HOLD_MS;
  return Math.round(Math.min(QUICKSHAPE_HOLD_MAX_MS, Math.max(QUICKSHAPE_HOLD_MIN_MS, n)));
}

const BRUSH_LIB_VIEWS: readonly BrushLibView[] = ['large', 'compact', 'list'];
function coerceBrushLibView(v: unknown): BrushLibView {
  return BRUSH_LIB_VIEWS.includes(v as BrushLibView) ? (v as BrushLibView) : 'large';
}

export function setBrushLibView(v: BrushLibView): void {
  setState('brushLibView', coerceBrushLibView(v));
  persist();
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
          documentTabs: documentTabsFrom(parsed),
          maxOpenTabs: clampOpenTabs(parsed.maxOpenTabs ?? DEFAULT_MAX_OPEN_TABS),
          brushSizeScaling: coerceScaling(parsed.brushSizeScaling),
          forceSizePressure: !!parsed.forceSizePressure,
          forceOpacityPressure: !!parsed.forceOpacityPressure,
          penDipRecovery: parsed.penDipRecovery === true,
          brushLibView: coerceBrushLibView(parsed.brushLibView),
          quickShape: parsed.quickShape !== false,
          panelAutoTarget: parsed.panelAutoTarget !== false,
          quickShapeHoldMs: clampQuickShapeHold(parsed.quickShapeHoldMs ?? DEFAULT_QUICKSHAPE_HOLD_MS),
          quickShapeMouse: parsed.quickShapeMouse !== false,
          penPressure: coercePenCurve(parsed.penPressure),
          brushCursor: coerceCursor(parsed.brushCursor),
          cursorUseColor: !!parsed.cursorUseColor,
          cursorTipShape: parsed.cursorTipShape !== false,
          cursorThickness: clampThickness(parsed.cursorThickness ?? 1),
          timelineMetric: parsed.timelineMetric === 'seconds' ? 'seconds' : 'frames',
          maxHistorySteps: clampHistorySteps(parsed.maxHistorySteps ?? DEFAULT_MAX_HISTORY_ENTRIES),
          sideSliders: parsed.sideSliders !== false,
          sideSlidersMode: coerceMode(parsed.sideSlidersMode),
          sideSlidersOffset: Number.isFinite(parsed.sideSlidersOffset) ? parsed.sideSlidersOffset : 0,
          sideSlidersFloat: coerceFloat(parsed.sideSlidersFloat),
          autosave: coerceAutosave(parsed.autosave),
          compactLayers: compactLayersFrom(parsed),
          keepPsdData: parsed.keepPsdData !== false,
          savePicture: parsed.savePicture !== false,
          uiScale: clampUiScale(parsed.uiScale ?? 1),
        };
      }
    }
  } catch {
    /* storage unavailable / corrupt — fall back to defaults */
  }
  return {
    keybindings: {},
    maxBrushSize: DEFAULT_MAX_BRUSH_SIZE,
    documentTabs: true,
    maxOpenTabs: DEFAULT_MAX_OPEN_TABS,
    brushSizeScaling: DEFAULT_BRUSH_SIZE_SCALING,
    forceSizePressure: false,
    forceOpacityPressure: false,
    penDipRecovery: false,
    brushLibView: 'large',
    quickShape: true,
    panelAutoTarget: true,
    quickShapeHoldMs: DEFAULT_QUICKSHAPE_HOLD_MS,
    quickShapeMouse: true,
    penPressure: { ...DEFAULT_PEN_CURVE },
    brushCursor: DEFAULT_BRUSH_CURSOR,
    cursorUseColor: false,
    cursorTipShape: true,
    cursorThickness: 1,
    timelineMetric: 'frames',
    maxHistorySteps: DEFAULT_MAX_HISTORY_ENTRIES,
    sideSliders: true,
    sideSlidersMode: 'left',
    sideSlidersOffset: 0,
    sideSlidersFloat: { ...DEFAULT_FLOAT },
    autosave: DEFAULT_AUTOSAVE,
    compactLayers: true,
    keepPsdData: true,
    savePicture: true,
    uiScale: 1,
  };
}

const [state, setState] = createStore<SettingsState>(load());

export const settingsState = state;

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, version: SETTINGS_VERSION }));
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

export function setAutosave(mode: AutosaveMode): void {
  setState('autosave', coerceAutosave(mode));
  persist();
}

/** Resolve `compactLayers` from a stored blob: on unless explicitly turned
 *  off (blobs from before v0.215.7 have no key and get the default, on). */
export function compactLayersFrom(parsed: unknown): boolean {
  return (parsed as { compactLayers?: unknown } | null)?.compactLayers !== false;
}

/** Compact layer storage on or off (the engine follows via paint-canvas). */
export function setCompactLayers(on: boolean): void {
  setState('compactLayers', on);
  persist();
}

/** Keep Photoshop data on PSD import, or open PSDs as plain layers. */
export function setKeepPsdData(on: boolean): void {
  setState('keepPsdData', on);
  persist();
}

/** Save a full-size picture inside .happypaint files, or not (R4). */
export function setSavePicture(on: boolean): void {
  setState('savePicture', on);
  persist();
}

/** Interface size (desktop app): stored, then applied to the webview. */
export function setUiScale(scale: number): void {
  setState('uiScale', clampUiScale(scale));
  persist();
  void applyUiScale(state.uiScale);
}

/** Show or hide the open-documents tab strip. */
export function setDocumentTabs(on: boolean): void {
  setState('documentTabs', on);
  persist();
}

export function setMaxOpenTabs(n: number): void {
  setState('maxOpenTabs', clampOpenTabs(n));
  persist();
}

/** Set how brush size is measured (canvas/doc px vs screen px). */
export function setBrushSizeScaling(mode: BrushSizeScaling): void {
  setState('brushSizeScaling', coerceScaling(mode));
  persist();
}

export function setPanelAutoTarget(on: boolean): void {
  setState('panelAutoTarget', on);
  persist();
}

export function setQuickShape(on: boolean): void {
  setState('quickShape', on);
  persist();
}

export function setQuickShapeMouse(on: boolean): void {
  setState('quickShapeMouse', on);
  persist();
}

export function setQuickShapeHoldMs(ms: number): void {
  setState('quickShapeHoldMs', clampQuickShapeHold(ms));
  persist();
}

/** Rejoin pen strokes across a brief tip dip (opt-in; see `penDipRecovery`). */
export function setPenDipRecovery(on: boolean): void {
  setState('penDipRecovery', on);
  persist();
}

/** Set the app-wide pen pressure curve (clamped; partial updates allowed). */
export function setPenPressure(c: Partial<PenPressureCurve>): void {
  setState('penPressure', coercePenCurve({ ...state.penPressure, ...c }));
  persist();
}

/** Back to the built-in pen curve. */
export function resetPenPressure(): void {
  setState('penPressure', { ...DEFAULT_PEN_CURVE });
  persist();
}

/** Brush-cursor style on the canvas. */
export function setBrushCursor(style: BrushCursorStyle): void {
  setState('brushCursor', coerceCursor(style));
  persist();
}

/** Draw the cursor in the current paint colour (vs neutral difference blend). */
export function setCursorUseColor(on: boolean): void {
  setState('cursorUseColor', on);
  persist();
}

/** Trace the cursor from the tip's own mask (vs a plain circle). */
export function setCursorTipShape(on: boolean): void {
  setState('cursorTipShape', on);
  persist();
}

/** Cursor outline thickness in px (1–4). */
export function setCursorThickness(px: number): void {
  setState('cursorThickness', clampThickness(px));
  persist();
}

/** How many undo steps history keeps (clamped to the supported range). */
export function setMaxHistorySteps(n: number): void {
  setState('maxHistorySteps', clampHistorySteps(n));
  persist();
}

/** Animation timeline readout: frame counts or seconds. */
export function setTimelineMetric(metric: TimelineMetric): void {
  setState('timelineMetric', metric === 'seconds' ? 'seconds' : 'frames');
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

export function setSideSliders(on: boolean): void {
  setState('sideSliders', on);
  persist();
}

/** Move the strip to another placement; an edge starts centred. */
export function setSideSlidersMode(mode: SideSlidersMode): void {
  setState({ sideSlidersMode: mode, sideSlidersOffset: 0 });
  persist();
}

/** Live while dragging; `save` persists (on release). */
export function setSideSlidersFloat(place: Partial<FloatPlace>, save = true): void {
  setState('sideSlidersFloat', (p) => coerceFloat({ ...p, ...place }));
  if (save) persist();
}

/** Tear the strip off its edge into a floating one at `place` (live; saved on release). */
export function floatSideSliders(place: FloatPlace): void {
  setState({ sideSlidersMode: 'float', sideSlidersOffset: 0, sideSlidersFloat: coerceFloat(place) });
}

/** Live while dragging; `save` persists (on release). */
export function setSideSlidersOffset(px: number, save = true): void {
  setState('sideSlidersOffset', Math.round(px));
  if (save) persist();
}
