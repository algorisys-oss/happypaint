import { createStore } from 'solid-js/store';

/**
 * guides-store — non-destructive drawing guides (metadata only; the overlay is
 * drawn by the canvas, painting hooks read this state). Three guides:
 *   - grid:        a rectangular grid over the document.
 *   - symmetry:    mirror painting across axes (Procreate-style).
 *   - perspective: 1–5 vanishing points (Krita assistant-style).
 *
 * Phase 1 implements the grid overlay; symmetry painting and perspective
 * placement/snapping build on this same store.
 */

export type SymmetryMode = 'off' | 'vertical' | 'horizontal' | 'both' | 'radial';

/**
 * Perspective snap strength:
 *   off  — no snapping (pure freehand).
 *   soft — sketchy: a freehand stroke is nudged toward the nearest vanishing
 *          point but keeps the hand's wobble (painted live).
 *   hard — a clean re-aimable line: a live preview snaps to the nearest VP as
 *          you drag and only commits on release.
 */
export type PerspectiveSnap = 'off' | 'soft' | 'hard';

/** A vanishing point as a fraction of the document (may be <0 or >1 = off-doc). */
export interface VanishingPoint {
  x: number;
  y: number;
}

/** Vanishing-point layouts as doc fractions (off-doc VPs are normal & expected). */
export const PERSPECTIVE_PRESETS: Record<number, VanishingPoint[]> = {
  1: [{ x: 0.5, y: 0.5 }],
  2: [{ x: -0.8, y: 0.5 }, { x: 1.8, y: 0.5 }],
  3: [{ x: -0.8, y: 0.5 }, { x: 1.8, y: 0.5 }, { x: 0.5, y: 2.4 }],
  4: [{ x: -0.8, y: 0.5 }, { x: 1.8, y: 0.5 }, { x: 0.5, y: -1.4 }, { x: 0.5, y: 2.4 }],
  5: [
    { x: -0.8, y: 0.5 },
    { x: 1.8, y: 0.5 },
    { x: 0.5, y: -1.4 },
    { x: 0.5, y: 2.4 },
    { x: 0.5, y: 0.5 },
  ],
};

interface GuidesState {
  grid: {
    enabled: boolean;
    /** Cell size in document px. */
    size: number;
    /** Minor subdivisions drawn per cell (1 = none). */
    subdivisions: number;
    /** Snap strokes to the grid lattice (start on an intersection, lock to an axis). */
    snap: boolean;
    /** Line colour (hex); alpha is applied per major/minor line. */
    color: string;
  };
  symmetry: {
    mode: SymmetryMode;
    /** Symmetry centre/axis as a fraction of the document (0..1), size-agnostic. */
    cx: number;
    cy: number;
    /** Spokes for radial/mandala symmetry. */
    radialCount: number;
    /** Axis rotation in radians (tilts the mirror lines / offsets radial spokes). */
    angle: number;
    /** Edit mode: canvas drags reposition the axis instead of painting. */
    editing: boolean;
  };
  perspective: {
    enabled: boolean;
    /** 1–5 vanishing points (doc fractions). */
    points: VanishingPoint[];
    /** Snap strokes to the vanishing points: off / soft (sketchy) / hard (line). */
    snap: PerspectiveSnap;
    /** Fish-eye (5-point spherical curvilinear): the 5 points become poles
     *  (L,R,T,B,centre) and guide lines bow into arcs toward the rim. */
    curved: boolean;
    /** Guide-line density: # arcs per fish-eye family (and scales the radial
     *  spokes + the straight convergence fan). */
    density: number;
    /** Line colour (hex) for the convergence fan / fish-eye arcs + horizon. */
    color: string;
    /** Edit mode: canvas drags move VP handles instead of painting. */
    editing: boolean;
  };
  /** Snap strokes to true horizontal / vertical — its own toggle, combinable
   * with perspective (then strokes lock to the nearest of H, V, or a VP line). */
  snapHV: boolean;
  /** Draw the guide overlay on screen. When false the guides are still active
   *  (snapping/symmetry keep working) — just not drawn. Lets you sketch *in*
   *  perspective with no lines visible (clean demos / final strokes). */
  visible: boolean;
}

/** A pristine guides configuration (all guides off). The single source of the
 *  defaults — used both to seed the store and to reset it per document. Returns
 *  a fresh object each call (points deep-copied) so nothing aliases the store. */
function defaultGuidesState(): GuidesState {
  return {
    grid: { enabled: false, size: 64, subdivisions: 1, snap: false, color: '#808080' },
    symmetry: { mode: 'off', cx: 0.5, cy: 0.5, radialCount: 6, angle: 0, editing: false },
    perspective: {
      enabled: false,
      points: PERSPECTIVE_PRESETS[2].map((p) => ({ ...p })),
      snap: 'hard',
      curved: false,
      density: 6,
      color: '#e87828',
      editing: false,
    },
    snapHV: false,
    visible: true,
  };
}

const [state, setState] = createStore<GuidesState>(defaultGuidesState());

export const guidesState = state;

// ── Grid ──
export function toggleGrid(): void {
  setState('grid', 'enabled', (v) => !v);
}
export function setGridEnabled(v: boolean): void {
  setState('grid', 'enabled', v);
}
export function setGridSize(px: number): void {
  setState('grid', 'size', Math.min(512, Math.max(4, Math.round(px))));
}
export function setGridSubdivisions(n: number): void {
  setState('grid', 'subdivisions', Math.min(8, Math.max(1, Math.round(n))));
}
export function setGridSnap(v: boolean): void {
  setState('grid', 'snap', v);
}
export function toggleGridSnap(): void {
  setState('grid', 'snap', (v) => !v);
}
export function setGridColor(hex: string): void {
  setState('grid', 'color', hex);
}

// ── Symmetry ──
/** Last non-off mode, so a quick on/off toggle can restore what you had. */
let lastSymmetryMode: SymmetryMode = 'vertical';
export function setSymmetryMode(mode: SymmetryMode): void {
  if (mode !== 'off') lastSymmetryMode = mode;
  setState('symmetry', 'mode', mode);
}
/** Quick on/off: off ⇄ the last-used mode (defaults to vertical). */
export function toggleSymmetry(): void {
  setSymmetryMode(state.symmetry.mode === 'off' ? lastSymmetryMode : 'off');
}
/**
 * Toggle one mirror axis independently (Krita-style). vertical + horizontal
 * combine into the 4-way 'both' quadrant; clearing both turns symmetry off.
 * Radial is treated as "neither axis" when an axis button is used.
 */
export function toggleSymmetryAxis(axis: 'vertical' | 'horizontal'): void {
  const m = state.symmetry.mode;
  let vert = m === 'vertical' || m === 'both';
  let horiz = m === 'horizontal' || m === 'both';
  if (axis === 'vertical') vert = !vert;
  else horiz = !horiz;
  setSymmetryMode(vert && horiz ? 'both' : vert ? 'vertical' : horiz ? 'horizontal' : 'off');
}
export function setRadialCount(n: number): void {
  setState('symmetry', 'radialCount', Math.min(24, Math.max(2, Math.round(n))));
}
export function setSymmetryEditing(v: boolean): void {
  setState('symmetry', 'editing', v);
}
/** Quick toggle for the "move axis" (drag-to-reposition) editing mode. */
export function toggleSymmetryEditing(): void {
  setState('symmetry', 'editing', (v) => !v);
}
/** Set the axis rotation, given in degrees (−90..90). */
export function setSymmetryAngleDeg(deg: number): void {
  const d = Math.min(90, Math.max(-90, deg));
  setState('symmetry', 'angle', (d * Math.PI) / 180);
}
/** Reposition the symmetry axis/centre (doc fractions, clamped to the document). */
export function setSymmetryCenter(cx: number, cy: number): void {
  setState('symmetry', {
    cx: Math.min(1, Math.max(0, cx)),
    cy: Math.min(1, Math.max(0, cy)),
  });
}

// ── Perspective ──
export function setPerspectiveEnabled(v: boolean): void {
  setState('perspective', 'enabled', v);
}
export function togglePerspective(): void {
  setState('perspective', 'enabled', (v) => !v);
}
export function setPerspectiveSnap(v: PerspectiveSnap): void {
  setState('perspective', 'snap', v);
}
/** Cycle off → soft → hard → off (the guides-panel button + any shortcut). */
export function cyclePerspectiveSnap(): void {
  const next: Record<PerspectiveSnap, PerspectiveSnap> = { off: 'soft', soft: 'hard', hard: 'off' };
  setState('perspective', 'snap', (v) => next[v]);
}
export function setPerspectiveEditing(v: boolean): void {
  setState('perspective', 'editing', v);
}

/** Reset ALL drawing guides (grid, symmetry, perspective, H/V snap, visibility)
 *  to their defaults. Guides are global UI state, not saved per-document, so a
 *  document open calls this — otherwise the previous document's perspective /
 *  symmetry / grid leaks into the next one. This also clears the transient guide
 *  *edit* modes (VP / symmetry-axis dragging), which suspend painting while
 *  active — they must never carry into a freshly opened document or the canvas
 *  looks "dead" (every tap consumed), with no P-shortcut to escape on touch. */
export function resetGuides(): void {
  setState(defaultGuidesState());
}
/** Toggle 5-point spherical fish-eye. Enabling needs the 5 poles, so apply the
 *  5-point layout if the document doesn't have them yet. */
export function togglePerspectiveCurved(): void {
  const on = !state.perspective.curved;
  if (on && state.perspective.points.length < 5) setPerspectivePreset(5);
  setState('perspective', 'curved', on);
}
export function setPerspectiveCurved(v: boolean): void {
  if (v && state.perspective.points.length < 5) setPerspectivePreset(5);
  setState('perspective', 'curved', v);
}
export function setPerspectiveDensity(n: number): void {
  setState('perspective', 'density', Math.min(32, Math.max(2, Math.round(n))));
}
export function setPerspectiveColor(hex: string): void {
  setState('perspective', 'color', hex);
}
/** Apply a 1–5-point preset layout (doc fractions). */
export function setPerspectivePreset(points: number): void {
  const preset = PERSPECTIVE_PRESETS[points] ?? PERSPECTIVE_PRESETS[2];
  setState('perspective', 'points', preset.map((p) => ({ ...p })));
}
/** Move one vanishing point to new doc-fraction coordinates. */
export function moveVanishingPoint(index: number, x: number, y: number): void {
  setState('perspective', 'points', index, { x, y });
}

// ── Guide visibility (snapping stays active when hidden) ──
export function toggleGuidesVisible(): void {
  setState('visible', (v) => !v);
}
export function setGuidesVisible(v: boolean): void {
  setState('visible', v);
}

// ── Horizontal / vertical snap ──
export function toggleSnapHV(): void {
  setState('snapHV', (v) => !v);
}
export function setSnapHV(v: boolean): void {
  setState('snapHV', v);
}
