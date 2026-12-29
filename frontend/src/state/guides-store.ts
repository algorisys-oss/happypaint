import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import type { StoredGuides } from '../storage/document-db';
import { GUIDE_UNITS } from './guide-lines';
import {
  type GuideLine,
  type GuideUnits,
  guideIntersectsDoc,
  makeGuide,
  normalizeGuideAngle,
  reframeGuide,
} from './guide-lines';

/**
 * guides-store — non-destructive drawing guides (metadata only; the overlay is
 * drawn by the canvas, painting hooks read this state). Three guides:
 *   - grid:        a rectangular grid over the document.
 *   - symmetry:    mirror painting across axes (Procreate-style).
 *   - perspective: 1–5 vanishing points (Krita assistant-style).
 *   - lines:       user-placed guides + the ruler bars (docs/rulers-guides-spec.md).
 *
 * Phase 1 implements the grid overlay; symmetry painting and perspective
 * placement/snapping build on this same store.
 */

/** The guide-line blue, as `#rrggbb`. Drawn with alpha by the overlay. */
export const DEFAULT_GUIDE_COLOR = '#008cff';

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
    /** The vector Perspective Grid's origin, doc fractions (v0.270.0); null =
     *  the default spot (`perspectiveOrigin`). */
    origin: VanishingPoint | null;
  };
  /** Snap strokes to true horizontal / vertical — its own toggle, combinable
   * with perspective (then strokes lock to the nearest of H, V, or a VP line). */
  snapHV: boolean;
  /** Draw the guide overlay on screen. When false the guides are still active
   *  (snapping/symmetry keep working) — just not drawn. Lets you sketch *in*
   *  perspective with no lines visible (clean demos / final strokes). */
  visible: boolean;
  /** User-placed guide lines, in document space (docs/rulers-guides-spec.md). */
  lines: GuideLine[];
  /**
   * Colour of the guide lines and the ruler's drag-out feedback.
   *
   * The default blue disappears against blue-heavy artwork, which is exactly
   * when guides matter (artist feedback round 8). Grid and perspective already
   * carry their own colour; this gives the guide lines the same. Per-document,
   * saved alongside the guides themselves.
   */
  lineColor: string;
  /** Tick bars along the document edges. They are also where a guide is dragged
   *  from, so turning them off costs the primary way to make one — the panel
   *  keeps buttons for that. */
  rulers: boolean;
  /** Ruler + measure units. cm/in derive from the document's dpi. */
  units: GuideUnits;
  /** Snap strokes, shapes and pen anchors to the guide lines. */
  snapGuides: boolean;
  /** Edit mode: canvas drags move/create guides instead of painting — the same
   *  pattern as symmetry's "move axis" and perspective's "edit points". This is
   *  what makes guides reachable when the document edges (and so the rulers)
   *  are off screen because you are zoomed in. Never persisted. */
  linesEditing: boolean;
  /** Measure mode: a canvas drag reports length + angle instead of painting.
   *  Transient, like the edit modes. */
  measuring: boolean;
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
      origin: null,
    },
    snapHV: false,
    visible: true,
    lines: [],
    lineColor: DEFAULT_GUIDE_COLOR,
    rulers: false,
    units: 'px',
    snapGuides: true,
    linesEditing: false,
    measuring: false,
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

/** Reset ALL drawing guides (grid, symmetry, perspective, guide lines, rulers,
 *  H/V snap, visibility) to their defaults. A document open calls this before
 *  restoring that document's own saved guides — otherwise the previous
 *  document's setup leaks into the next one. This also clears the transient
 *  guide *edit* modes (VP / symmetry-axis / guide dragging, measuring), which
 *  suspend painting while active — they must never carry into a freshly opened
 *  document or the canvas looks "dead" (every tap consumed), with no P-shortcut
 *  to escape on touch. */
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
/** The vector Perspective Grid's origin (doc fractions): the one set, else
 *  below the middle, and off to the side with one point, so the side wall
 *  is not seen edge-on (v0.270.0). */
export function perspectiveOrigin(): VanishingPoint {
  const o = state.perspective.origin;
  if (o) return { x: o.x, y: o.y };
  return state.perspective.points.length === 1 ? { x: 0.3, y: 0.8 } : { x: 0.5, y: 0.8 };
}
export function setPerspectiveOrigin(x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  setState('perspective', 'origin', { x, y });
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

// ── Guide lines (docs/rulers-guides-spec.md) ──────────────────────────────

/** Add a guide through (x, y) at `angle` radians; returns its id. */
export function addGuide(x: number, y: number, angle: number): string {
  const g = makeGuide(x, y, angle);
  setState('lines', (ls) => [...ls, g]);
  return g.id;
}

/** Move a guide so it passes through (x, y); its angle is unchanged. */
export function moveGuide(id: string, x: number, y: number): void {
  setState('lines', (l) => l.id === id, { x, y });
}

/** Rotate a guide about its own anchor point. Angles are canonicalised to
 *  `[0, π)` here, so the store never holds two names for the same line. */
export function setGuideAngle(id: string, angle: number): void {
  setState('lines', (l) => l.id === id, { angle: normalizeGuideAngle(angle) });
}

export function removeGuide(id: string): void {
  setState('lines', (ls) => ls.filter((l) => l.id !== id));
}

/** Guide-line colour (`#rrggbb`). Ignores anything that isn't one. */
export function setGuideLineColor(hex: string): void {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  setState('lineColor', hex.toLowerCase());
}

export function clearGuides(): void {
  setState('lines', []);
}

export function toggleGuideLocked(id: string): void {
  setState('lines', (l) => l.id === id, 'locked', (v) => !v);
}

/** Lock or unlock every guide at once (the panel's one button). */
export function setAllGuidesLocked(locked: boolean): void {
  setState('lines', (ls) => ls.map((l) => ({ ...l, locked })));
}

/**
 * Drop any guide whose line no longer crosses the document.
 *
 * Called after a resize/crop, and after a drag ends: dragging a guide off the
 * canvas is how every app with rulers deletes one, and doing it here rather
 * than in the drag handler means a guide orphaned by a document resize is
 * cleaned up by the same rule.
 */
export function pruneGuidesOutside(width: number, height: number): void {
  setState('lines', (ls) => {
    const kept = ls.filter((l) => guideIntersectsDoc(l, width, height));
    return kept.length === ls.length ? ls : kept;
  });
}

/**
 * The guide lines' side of a canvas reframe (Canvas Size, Crop, Trim, Image
 * Size). The engine calls this once per operation and runs `forward` /
 * `backward` inside its own undo step, so the guides move with the artwork and
 * come back with it. Guides that end up off the new canvas are kept: undo
 * needs them, and the prune-on-drag rule still removes them if touched.
 */
export function reframeGuides(sx: number, sy: number, dx: number, dy: number): { forward(): void; backward(): void } {
  const before = snapshotLines();
  const after = before.map((l) => reframeGuide(l, sx, sy, dx, dy));
  return {
    forward: () => setState('lines', after.map((l) => ({ ...l }))),
    backward: () => setState('lines', before.map((l) => ({ ...l }))),
  };
}

// ── Rulers, units, guide snapping ──
export function setRulers(v: boolean): void {
  setState('rulers', v);
}
export function toggleRulers(): void {
  setState('rulers', (v) => !v);
}
export function setGuideUnits(u: GuideUnits): void {
  setState('units', u);
}
/** Cycle px → pt → mm → cm → in → px (the panel button and any shortcut). */
export function cycleGuideUnits(): void {
  setState('units', (u) => GUIDE_UNITS[(GUIDE_UNITS.indexOf(u) + 1) % GUIDE_UNITS.length]);
}

/** The open drawing's DPI, for converting physical units (the editor keeps it
 *  current; v0.252.0). */
const [activeDpi, setActiveDpiSignal] = createSignal(300);
export { activeDpi };
export function setActiveDpi(dpi: number): void {
  setActiveDpiSignal(dpi > 0 && Number.isFinite(dpi) ? dpi : 300);
}
export function setSnapGuides(v: boolean): void {
  setState('snapGuides', v);
}
export function toggleSnapGuides(): void {
  setState('snapGuides', (v) => !v);
}
export function setGuidesEditing(v: boolean): void {
  setState('linesEditing', v);
  if (v) setState('measuring', false);
}
export function toggleGuidesEditing(): void {
  setGuidesEditing(!state.linesEditing);
}
export function setMeasuring(v: boolean): void {
  setState('measuring', v);
  if (v) setState('linesEditing', false);
}
export function toggleMeasuring(): void {
  setMeasuring(!state.measuring);
}

// ── Persistence (docs/rulers-guides-spec.md §4) ───────────────────────────

/** True once anything has been set up worth saving. Keeps a document that
 *  never touched guides from carrying a `guides` blob for no reason — the same
 *  rule `animationMetaForSave` uses. */
function guidesConfigured(): boolean {
  return (
    state.lines.length > 0 ||
    state.rulers ||
    state.units !== 'px' ||
    state.grid.enabled ||
    state.symmetry.mode !== 'off' ||
    state.perspective.enabled ||
    // The vector Perspective Grid uses the points without the guide on (v0.270.0).
    state.perspective.origin !== null ||
    JSON.stringify(state.perspective.points) !== JSON.stringify(PERSPECTIVE_PRESETS[2]) ||
    state.snapHV ||
    !state.visible ||
    state.lineColor !== DEFAULT_GUIDE_COLOR
  );
}

/** The guides half of the document's saved metadata; undefined when untouched. */
export function guidesForSave(): StoredGuides | undefined {
  if (!guidesConfigured()) return undefined;
  return {
    grid: { ...state.grid },
    symmetry: {
      mode: state.symmetry.mode,
      cx: state.symmetry.cx,
      cy: state.symmetry.cy,
      radialCount: state.symmetry.radialCount,
      angle: state.symmetry.angle,
    },
    perspective: {
      enabled: state.perspective.enabled,
      points: state.perspective.points.map((p) => ({ x: p.x, y: p.y })),
      snap: state.perspective.snap,
      curved: state.perspective.curved,
      density: state.perspective.density,
      color: state.perspective.color,
      ...(state.perspective.origin ? { origin: { x: state.perspective.origin.x, y: state.perspective.origin.y } } : {}),
    },
    snapHV: state.snapHV,
    visible: state.visible,
    lines: state.lines.map((l) => ({ ...l })),
    lineColor: state.lineColor,
    rulers: state.rulers,
    units: state.units,
    snapGuides: state.snapGuides,
  };
}

const UNITS: readonly GuideUnits[] = GUIDE_UNITS;
const SYM_MODES: SymmetryMode[] = ['off', 'vertical', 'horizontal', 'both', 'radial'];
const SNAPS: PerspectiveSnap[] = ['off', 'soft', 'hard'];

/**
 * Restore a document's guides, replacing whatever the previous document left.
 *
 * Always starts from `resetGuides()`, so opening a document with no saved
 * guides clears the last one's rather than inheriting it — and every field is
 * coerced, because this data comes off disk (or out of a `.happypaint` file
 * someone else wrote) and a bad `points` array would otherwise reach the
 * overlay's draw loop.
 */
export function applyStoredGuides(stored: StoredGuides | undefined): void {
  resetGuides();
  if (!stored || typeof stored !== 'object') return;
  const g = stored.grid;
  if (g) {
    setState('grid', {
      enabled: !!g.enabled,
      size: Math.min(512, Math.max(4, Math.round(Number(g.size) || 64))),
      subdivisions: Math.min(8, Math.max(1, Math.round(Number(g.subdivisions) || 1))),
      snap: !!g.snap,
      color: typeof g.color === 'string' ? g.color : '#808080',
    });
  }
  const sym = stored.symmetry;
  if (sym) {
    const mode = SYM_MODES.includes(sym.mode as SymmetryMode) ? (sym.mode as SymmetryMode) : 'off';
    setState('symmetry', {
      mode,
      cx: Math.min(1, Math.max(0, Number(sym.cx) || 0.5)),
      cy: Math.min(1, Math.max(0, Number(sym.cy) || 0.5)),
      radialCount: Math.min(24, Math.max(2, Math.round(Number(sym.radialCount) || 6))),
      angle: Number(sym.angle) || 0,
    });
  }
  const persp = stored.perspective;
  if (persp) {
    const pts = Array.isArray(persp.points)
      ? persp.points
          .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
          .slice(0, 5)
          .map((p) => ({ x: Number(p.x), y: Number(p.y) }))
      : [];
    setState('perspective', {
      enabled: !!persp.enabled,
      // An empty/garbage list would make the fan and the fish-eye destructure
      // undefined poles, so fall back to the preset rather than trusting it.
      points: pts.length ? pts : PERSPECTIVE_PRESETS[2].map((p) => ({ ...p })),
      snap: SNAPS.includes(persp.snap as PerspectiveSnap) ? (persp.snap as PerspectiveSnap) : 'hard',
      curved: !!persp.curved && pts.length >= 5,
      density: Math.min(32, Math.max(2, Math.round(Number(persp.density) || 6))),
      color: typeof persp.color === 'string' ? persp.color : '#e87828',
      origin:
        persp.origin && Number.isFinite(Number(persp.origin.x)) && Number.isFinite(Number(persp.origin.y))
          ? { x: Number(persp.origin.x), y: Number(persp.origin.y) }
          : null,
    });
  }
  if (typeof stored.snapHV === 'boolean') setState('snapHV', stored.snapHV);
  if (typeof stored.visible === 'boolean') setState('visible', stored.visible);
  if (Array.isArray(stored.lines)) {
    setState(
      'lines',
      stored.lines
        .filter((l) => l && Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)) && Number.isFinite(Number(l.angle)))
        .map((l) => ({
          id: typeof l.id === 'string' && l.id ? l.id : crypto.randomUUID(),
          x: Number(l.x),
          y: Number(l.y),
          angle: normalizeGuideAngle(Number(l.angle)),
          locked: !!l.locked,
        })),
    );
  }
  if (typeof stored.lineColor === 'string') setGuideLineColor(stored.lineColor);
  if (typeof stored.rulers === 'boolean') setState('rulers', stored.rulers);
  if (UNITS.includes(stored.units as GuideUnits)) setState('units', stored.units as GuideUnits);
  if (typeof stored.snapGuides === 'boolean') setState('snapGuides', stored.snapGuides);
}

// ── Undo/redo (docs/rulers-guides-spec.md) ────────────────────────────────

/**
 * Undo seam. Guides live in this store, not in the engine, so the store cannot
 * reach `History` directly — the canvas registers the pusher on mount, exactly
 * as it does for the clipboard. Absent (gallery, tests) the calls below are
 * no-ops and guides simply aren't undoable there, which is correct: there is no
 * document open to undo *into*.
 */
export interface GuideHistoryEntry {
  bytes: number;
  undo(): void;
  redo(): void;
}

let pushHistory: ((e: GuideHistoryEntry) => void) | null = null;

export function registerGuideHistory(fn: ((e: GuideHistoryEntry) => void) | null): void {
  pushHistory = fn;
}

/** Deep copy of the guide list — snapshots must not alias the store. */
const snapshotLines = (): GuideLine[] => state.lines.map((l) => ({ ...l }));

/**
 * Push one undo step covering the difference between two guide-list snapshots.
 *
 * The whole list is snapshotted rather than a per-operation delta. Guides are a
 * handful of small objects, so the copy is free, and it makes "clear all",
 * "delete one", "add one" and "drag one" the same code path — which is what
 * makes a *drag* recordable at all: the intermediate positions from every
 * pointermove must collapse into a single step.
 */
function pushGuideStep(before: GuideLine[], after: GuideLine[]): void {
  if (!pushHistory) return;
  if (JSON.stringify(before) === JSON.stringify(after)) return; // nothing moved
  pushHistory({
    bytes: (before.length + after.length) * 64,
    undo: () => setState('lines', before.map((l) => ({ ...l }))),
    redo: () => setState('lines', after.map((l) => ({ ...l }))),
  });
}

/** Record an atomic guide change (a panel button) as one undo step. */
export function withGuideHistory(fn: () => void): void {
  const before = snapshotLines();
  fn();
  pushGuideStep(before, snapshotLines());
}

/**
 * Drag transactions: `beginGuideEdit` at pointerdown, `commitGuideEdit` when it
 * ends. Everything in between — every pointermove, the guide's creation, the
 * prune that deletes one dragged off the canvas — collapses into one step, so
 * undo puts back what the drag started from rather than replaying it backwards.
 */
let dragBefore: GuideLine[] | null = null;

export function beginGuideEdit(): void {
  dragBefore = snapshotLines();
}

export function commitGuideEdit(): void {
  if (!dragBefore) return;
  const before = dragBefore;
  dragBefore = null;
  pushGuideStep(before, snapshotLines());
}

/** Abandon an in-flight drag transaction without recording it. */
export function abortGuideEdit(): void {
  dragBefore = null;
}
