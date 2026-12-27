import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { recordUiAction } from './recording-store';

/**
 * Responsive layout mode — reactive accessors backed by `matchMedia`, the single
 * source of truth for *structural* layout changes (popover ⇄ bottom sheet,
 * inline ⇄ overflow menu). Cosmetic changes (sizes, hit targets, safe-area) stay
 * in CSS media queries. Breakpoints mirror the CSS: phone ≤600px (single-handed),
 * compact ≤900px (covers tablet-portrait). SSR/non-DOM safe.
 */
const PHONE_QUERY = '(max-width: 600px)';
const COMPACT_QUERY = '(max-width: 900px)';
// Tablet in portrait (incl. the 12.9" iPad at 1024px, wider than the compact
// breakpoint yet still too narrow for the full inline topbar). We gate on a
// *width* query + a touch-capability check rather than `(pointer: coarse)`:
// iPadOS Safari defaults to "Request Desktop Website", where it reports a FINE
// pointer and `(pointer: coarse)` is false — so a pointer-gated query silently
// excludes the very devices we're targeting. `maxTouchPoints` stays truthy
// there, and keeps non-touch laptops on the roomy desktop layout.
const TABLET_WIDTH_QUERY = '(max-width: 1024px)';

function watchMedia(query: string): () => boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return () => false;
  const mql = window.matchMedia(query);
  const [matches, setMatches] = createSignal(mql.matches);
  const onChange = () => setMatches(mql.matches);
  // Safari <14 lacks addEventListener on MediaQueryList.
  if (mql.addEventListener) mql.addEventListener('change', onChange);
  else mql.addListener(onChange);
  return matches;
}

/** True on phone-width viewports (≤600px). Reactive. */
export const isPhone = watchMedia(PHONE_QUERY);
/** True on compact viewports (≤900px) — phones and tablet-portrait. Reactive. */
export const isCompact = watchMedia(COMPACT_QUERY);
/** Touch capability — static per device. Reliable on iPadOS desktop-mode Safari
 *  where `(pointer: coarse)` is not. */
const hasTouch =
  typeof navigator !== 'undefined' &&
  (navigator.maxTouchPoints > 0 || (typeof window !== 'undefined' && 'ontouchstart' in window));
const isTabletWidth = watchMedia(TABLET_WIDTH_QUERY);
/** True on touch tablets in portrait (≤1024px wide + a touch input). Reactive on
 *  width; width-based so it fires even on iPadOS desktop-mode Safari. */
export const isTabletPortrait = (): boolean => hasTouch && isTabletWidth();
/** Topbar should collapse its secondary actions into the "More" menu. True for
 *  compact viewports and portrait tablets (where the inline bar overflows). */
export const isTopbarCramped = (): boolean => isCompact() || isTabletPortrait();

/**
 * UI store — global, non-pixel UI state (theme, panel visibility, …).
 *
 * Pattern for all stores in `state/`: a `createStore` for reactive state plus
 * plain action functions that mutate it via `setState`. Stores hold metadata
 * and UI only — never pixel data, which lives in the imperative engine.
 */

export type Theme = 'light' | 'dark';
export type ToolbarOrientation = 'vertical' | 'horizontal';

const THEME_KEY = 'happypaint-theme';
// Declared before the store: its initial state calls loadScrollbars(), and a
// `const` read before its line throws (the catch then always said "on").
const SCROLLBARS_KEY = 'happypaint-scrollbars';
const SMART_GUIDES_KEY = 'happypaint-smart-guides';
function loadSmartGuides(): boolean {
  try {
    return localStorage.getItem(SMART_GUIDES_KEY) !== '0'; // on unless turned off
  } catch {
    return true;
  }
}
function loadScrollbars(): boolean {
  try {
    return localStorage.getItem(SCROLLBARS_KEY) !== '0'; // on unless turned off
  } catch {
    return true;
  }
}
const TOOLBAR_KEY = 'happypaint-toolbar';

function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* storage unavailable */
  }
  return 'dark';
}

function applyTheme(theme: Theme): void {
  // Runs at import: no DOM under the test runner, nothing to theme.
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
}

interface ToolbarLayout {
  orientation: ToolbarOrientation;
  /** Floating position (px from the editor's top-left); null = docked default. */
  pos: { x: number; y: number } | null;
  /** Icons per row, set with the resize grip. null = the default (2 when
   *  vertical, 9 when horizontal). A column count, not pixels, so the box
   *  hugs its icons whatever their size: compact for mouse and pen, finger
   *  size on touch (v0.258.5). */
  cols: number | null;
}

/** Old layouts saved a pixel width snapped to 34 px buttons + 4 px gap + 10 px. */
export function colsFromLegacySize(size: number): number {
  return Math.min(20, Math.max(1, Math.round((size - 10) / 38)));
}

function loadToolbar(): ToolbarLayout {
  try {
    const raw = localStorage.getItem(TOOLBAR_KEY);
    if (raw) {
      const t = JSON.parse(raw) as Partial<ToolbarLayout>;
      return {
        orientation: t.orientation === 'horizontal' ? 'horizontal' : 'vertical',
        pos: t.pos && typeof t.pos.x === 'number' ? t.pos : null,
        cols:
          typeof t.cols === 'number'
            ? Math.min(20, Math.max(1, Math.round(t.cols)))
            : typeof (t as { size?: unknown }).size === 'number'
              ? colsFromLegacySize((t as { size: number }).size)
              : null,
      };
    }
  } catch {
    /* fall back */
  }
  return { orientation: 'vertical', pos: null, cols: null };
}

interface UiState {
  theme: Theme;
  layersPanelOpen: boolean;
  brushPanelOpen: boolean;
  /** Four-finger tap: hide all chrome for a fullscreen canvas. */
  chromeHidden: boolean;
  /** Non-destructive grayscale "value-check" view (Ctrl+Y). Affects only the
   *  on-screen present — the artwork's pixels stay in colour. */
  grayscale: boolean;
  /** Outline view (Ctrl+Shift+Y, v0.252.12): vector layers drawn as thin path
   *  lines, no fills or strokes. On screen only; not saved. */
  outlineView: boolean;
  /** Non-destructive CMYK soft-proof "print preview" view. Simulates the
   *  export separation printed on a generic coated press (engine/color/cmyk). */
  softProof: boolean;
  /** Proof the press's *paper* colour too, not just its inks. Off by default
   *  (v0.155.0): simulating a warm stock washes the whole preview out, which
   *  reads as "the print preview is broken" rather than as information —
   *  proofing apps default it off for the same reason. */
  proofPaperWhite: boolean;
  /** Proof ink black as the dark grey it really is, instead of mapping it to
   *  display black (i.e. turn black-point compensation off). Off by default. */
  proofBlackInk: boolean;
  /** Flag colours the press cannot print, in flat red, above this ΔE.
   *  0 = off. 5 is the usual "visibly different" threshold. */
  proofGamutWarn: number;
  helpOpen: boolean;
  settingsOpen: boolean;
  /** Document properties dialog (also the canvas size / scale / trim panel).
   *  In the store rather than local to the status bar because the File menu
   *  opens it too (v0.173.0). */
  docPropsOpen: boolean;
  /** Floating reference-image window (import + pan/zoom + colour-pick). */
  referenceOpen: boolean;
  /** Palette management panel (cards, import/export, from-image). */
  palettesOpen: boolean;
  /** Align & distribute panel (moves whole layers by their content bounds). */
  alignOpen: boolean;
  /** The Properties panel: the selected adjustment layer's settings (v0.189.0). */
  propertiesOpen: boolean;
  /** Navigator: the whole document small, with the view outlined (Pro, phase 3). */
  navigatorOpen: boolean;
  /** Undo History: the named undo steps; click one to go back to it. */
  historyOpen: boolean;
  /** Canvas scrollbars (round 23, v0.192.0). Desktop only; remembered. */
  scrollbars: boolean;
  /** Smart guides (v0.230.0): vector drags snap to other shapes' edges,
   *  centres and anchors, the artboards and the document, with guide lines
   *  showing what lined up. Ctrl+U; remembered; on unless turned off. */
  smartGuides: boolean;
  /** Procreate-style copy/cut/paste pill menu (three-finger swipe down). */
  copyPasteOpen: boolean;
  toolbar: ToolbarLayout;
  /** Transient status message shown briefly as a toast (null = hidden). */
  notice: string | null;
  /** Buttons on the current notice (v0.259.0); empty for a plain toast. */
  noticeActions: NoticeAction[];
  /** Quick-access command & tools search palette (Ctrl/Cmd+K). */
  commandPaletteOpen: boolean;
}

const initialTheme = loadTheme();
applyTheme(initialTheme);

const [state, setState] = createStore<UiState>({
  theme: initialTheme,
  // On compact viewports the layer panel is a drawer that covers the canvas, so
  // start it closed there (opened on demand); keep it docked-open on desktop.
  layersPanelOpen: !isCompact(),
  brushPanelOpen: false,
  chromeHidden: false,
  grayscale: false,
  outlineView: false,
  softProof: false,
  proofPaperWhite: false,
  proofBlackInk: false,
  proofGamutWarn: 0,
  helpOpen: false,
  settingsOpen: false,
  docPropsOpen: false,
  referenceOpen: false,
  palettesOpen: false,
  alignOpen: false,
  propertiesOpen: false,
  navigatorOpen: false,
  historyOpen: false,
  scrollbars: loadScrollbars(),
  smartGuides: loadSmartGuides(),
  copyPasteOpen: false,
  toolbar: loadToolbar(),
  notice: null,
  noticeActions: [],
  commandPaletteOpen: false,
});

export const uiState = state;

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
/** Show a transient toast message; auto-clears after `ms`. */
export function flashNotice(message: string, ms = 1800): void {
  setState({ notice: message, noticeActions: [] });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => setState({ notice: null, noticeActions: [] }), ms);
}

/** A button on a notice: `run` is called once, then the notice closes. */
export interface NoticeAction {
  label: string;
  run: () => void;
}

/** A notice with buttons (v0.259.0), e.g. "New paint layer above" when a
 *  paint tool is asked for on a vector layer. It stays a little longer than
 *  a plain one, since it asks for a choice. */
export function flashNoticeActions(message: string, actions: NoticeAction[], ms = 6000): void {
  setState({ notice: message, noticeActions: actions });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => setState({ notice: null, noticeActions: [] }), ms);
}

/** Close the notice now. */
export function clearNotice(): void {
  clearTimeout(noticeTimer);
  setState({ notice: null, noticeActions: [] });
}

export function setTheme(theme: Theme): void {
  setState('theme', theme);
  applyTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* non-fatal */
  }
}

export function toggleTheme(): void {
  setTheme(state.theme === 'dark' ? 'light' : 'dark');
}

/** Set the Layers panel open state explicitly (records to the interaction track). */
export function setLayersPanelOpen(open: boolean): void {
  setState('layersPanelOpen', open);
  recordUiAction('panel.layers', open);
}

export function toggleLayersPanel(): void {
  setLayersPanelOpen(!state.layersPanelOpen);
}

/** Set the Brush panel open state explicitly (records to the interaction track). */
export function setBrushPanelOpen(open: boolean): void {
  setState('brushPanelOpen', open);
  recordUiAction('panel.brush', open);
}

export function toggleBrushPanel(): void {
  setBrushPanelOpen(!state.brushPanelOpen);
}

export function toggleChrome(): void {
  setState('chromeHidden', (hidden) => !hidden);
  if (state.chromeHidden) {
    // Entering Zen: the chrome (incl. the button that got us here) is gone, so
    // surface the ways back out.
    flashNotice('Zen mode — Tab, ⊕ button, or four-finger tap to exit', 2600);
  }
}

export function toggleGrayscale(on?: boolean): void {
  setState('grayscale', (current) => on ?? !current);
  flashNotice(state.grayscale ? 'Grayscale view on' : 'Grayscale view off');
}

export function toggleOutlineView(on?: boolean): void {
  setState('outlineView', (current) => on ?? !current);
  flashNotice(state.outlineView ? 'Outline view on: vector shapes as lines (Ctrl+Shift+Y)' : 'Outline view off');
}

export function toggleSoftProof(on?: boolean): void {
  setState('softProof', (current) => on ?? !current);
  flashNotice(state.softProof ? 'Print preview (CMYK proof) on' : 'Print preview off');
}

export function toggleProofPaperWhite(on?: boolean): void {
  setState('proofPaperWhite', (current) => on ?? !current);
  flashNotice(state.proofPaperWhite ? 'Proofing the paper colour too' : 'Proof normalised to display white');
}

export function toggleProofBlackInk(on?: boolean): void {
  setState('proofBlackInk', (current) => on ?? !current);
  flashNotice(state.proofBlackInk ? 'Proofing ink black as printed' : 'Proof blacks mapped to display black');
}

/** Cycle the gamut warning: off → ΔE 5 (visibly different) → ΔE 2 (strict). */
export function cycleProofGamutWarn(): void {
  setState('proofGamutWarn', (current) => (current === 0 ? 5 : current === 5 ? 2 : 0));
  const v = state.proofGamutWarn;
  flashNotice(v === 0 ? 'Non-printable colours off' : `Non-printable colours: ΔE > ${v}`);
}

export function toggleHelp(open?: boolean): void {
  setState('helpOpen', (current) => open ?? !current);
}

/** Open/close the Document properties dialog (canvas size, scale, trim). */
export function toggleDocProps(open?: boolean): void {
  setState('docPropsOpen', (current) => open ?? !current);
}

export function toggleSettings(open?: boolean): void {
  setState('settingsOpen', (current) => open ?? !current);
}

export function toggleCommandPalette(open?: boolean): void {
  setState('commandPaletteOpen', (current) => open ?? !current);
}

export function setCommandPaletteOpen(open: boolean): void {
  setState('commandPaletteOpen', open);
}

export function toggleReference(open?: boolean): void {
  setState('referenceOpen', (current) => open ?? !current);
}

export function togglePalettes(open?: boolean): void {
  setState('palettesOpen', (current) => open ?? !current);
}

export function toggleAlignPanel(open?: boolean): void {
  setState('alignOpen', (current) => open ?? !current);
}

export function toggleSmartGuides(on?: boolean): void {
  setState('smartGuides', (c) => on ?? !c);
  try {
    localStorage.setItem(SMART_GUIDES_KEY, state.smartGuides ? '1' : '0');
  } catch {
    /* non-fatal */
  }
}

export function toggleScrollbars(on?: boolean): void {
  setState('scrollbars', (c) => on ?? !c);
  try {
    localStorage.setItem(SCROLLBARS_KEY, state.scrollbars ? '1' : '0');
  } catch {
    /* non-fatal */
  }
}

export function togglePropertiesPanel(open?: boolean): void {
  setState('propertiesOpen', (current) => open ?? !current);
}

export function toggleNavigatorPanel(open?: boolean): void {
  setState('navigatorOpen', (current) => open ?? !current);
}

export function toggleHistoryPanel(open?: boolean): void {
  setState('historyOpen', (current) => open ?? !current);
}

export function toggleCopyPaste(open?: boolean): void {
  setState('copyPasteOpen', (current) => open ?? !current);
}

function persistToolbar(): void {
  try {
    localStorage.setItem(TOOLBAR_KEY, JSON.stringify(state.toolbar));
  } catch {
    /* non-fatal */
  }
}

export function toggleToolbarOrientation(): void {
  setState('toolbar', 'orientation', (o) => (o === 'vertical' ? 'horizontal' : 'vertical'));
  persistToolbar();
}

export function setToolbarPos(pos: { x: number; y: number } | null): void {
  setState('toolbar', 'pos', pos);
  persistToolbar();
}

/** The tool strip's rendered width in px (measured), for the stage's rail
 *  padding. Not saved: it follows the column count and the button size. */
export const [toolbarWidth, setToolbarWidth] = createSignal(0);

export function setToolbarCols(cols: number | null): void {
  setState('toolbar', 'cols', cols);
  persistToolbar();
}
