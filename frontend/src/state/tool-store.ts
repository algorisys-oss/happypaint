import { MAX_CLOSE_GAP } from '../engine/fill/close-gaps';
import { featureEnabled, requireFeature, type FeatureId } from './features';
import { createStore } from 'solid-js/store';
import type { LiquifyMode } from '../engine/liquify/liquify-renderer';
import { clampInner, clampPencilSmooth, clampSides, DEFAULT_INNER, DEFAULT_PENCIL_SMOOTH } from '../engine/stroke/shape-tool';
import {
  clampGridDiv, clampSpiralDecay, clampSpiralSegments,
  DEFAULT_GRID_DIV, DEFAULT_SPIRAL_DECAY, DEFAULT_SPIRAL_SEGMENTS,
} from '../engine/vector/shape-extra';
import type { ShapeKind } from '../engine/stroke/shape-tool';
import type { ConnectorRoute } from '../engine/vector/connectors';
import { MAX_MESH, type EnvelopeMode } from '../engine/vector/envelope';
import type { SelMode } from '../engine/selection/selection';
import { recordUiAction } from './recording-store';
import { syncBrushMemoryOnToolChange } from './brush-store';
import { hostedElsewhere } from './dock-store';

/**
 * Tool store — which tool is active plus tool-specific settings that don't
 * belong to the brush (fill tolerance, liquify mode/strength). Brush parameters
 * live in brush-store.
 */

/** Pen tool output (round 21): shape = path layer with stroke/fill, path =
 *  an editable path with neither, pixels = straight onto the active layer. */
/** What a Gradient drag makes. */
export type GradientOutput = 'pixels' | 'fill';
export type FillMethod = 'bucket' | 'lasso' | 'lasso-erase';

export type PenOutput = 'shape' | 'path' | 'pixels';

export type Tool =
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'eyedropper'
  | 'move'
  | 'pan'
  /** Zoom (v0.259.1): click in, Alt-click out, drag right or left to scrub. */
  | 'zoom'
  | 'smudge'
  | 'mixer'
  | 'gradient'
  | 'liquify'
  | 'text'
  | 'pen'
  | 'shape'
  /** Select Shape: pick, move, delete and restyle objects on a vector layer. */
  | 'vselect'
  /** Artboard: draw, move and resize artboards (engine/artboards.ts). */
  | 'artboard'
  | 'panel'
  | 'select-rect'
  | 'select-ellipse'
  | 'select-lasso'
  | 'select-poly'
  | 'select-wand';

export type { LiquifyMode };
export type VselectMode = 'select' | 'direct' | 'group' | 'lasso' | 'rotate' | 'scale' | 'reflect' | 'typepath' | 'smooth' | 'erase' | 'join' | 'free' | 'distort' | 'blend' | 'puppet' | 'repeat';
export type { ShapeKind };

export function isSelectTool(tool: Tool): boolean {
  return tool.startsWith('select-');
}

const [state, setState] = createStore<{
  tool: Tool;
  fillTolerance: number;
  /** Grow the fill outward by N px so it tucks under anti-aliased edges (closes
   *  the 1px halo at a brushed outline). Applies to Fill + ColorDrop. */
  fillGrow: number;
  /** Close gaps (v0.253.12): openings up to this many px in the line art count
   *  as closed, so a fill does not leak out of a shape that is not quite shut.
   *  0 = off (a plain flood). Applies to Fill (colour, Tone, Wash) + ColorDrop. */
  fillCloseGap: number;
  /** Eyedropper sample size: 1 = one pixel, else the mean of an n×n square. */
  eyedropperSample: EyedropperSample;
  /** Fill deposits a SCREENTONE layer instead of colour (docs/manga-spec.md P2).
   *  The tone bucket is the most-used manga action, and it is a bucket fill in
   *  every way that matters — same click, same tolerance, same grow — so it
   *  rides the Fill tool rather than becoming a tool of its own. */
  fillTone: boolean;
  /** Fill floods a WATERCOLOUR WASH into the live wet sim instead of solid
   *  colour (v0.198.0): it spreads out from the tap, then blooms, granulates
   *  and dries. Same tap, tolerance and grow as a fill; exclusive with Tone. */
  fillWash: boolean;
  /** How the Fill tool fills (v0.258.0): 'bucket' floods from a tap (colour,
   *  Tone or Wash); 'lasso' fills the freehand shape you draw (Lasso Fill);
   *  'lasso-erase' erases inside it (Lasso Erase). One undo each. */
  fillMethod: FillMethod;
  /** Lasso Fill / Lasso Erase opacity, 0..1. */
  lassoOpacity: number;
  /** Lasso Fill / Lasso Erase anti-aliased edge (off: a hard pixel edge). */
  lassoAntialias: boolean;
  /** Wash settings, all 0..1 (see washFillOptions for the mapping). */
  wash: { water: number; pigment: number; grade: number; soft: number; speed: number; sampleAll: boolean; waterOnly: boolean };
  liquifyMode: LiquifyMode;
  liquifyStrength: number;
  /** Smudge-tool smear strength (0..1). Decoupled from brush opacity so the
   *  default smear is gentle rather than a full-strength push. */
  smudgeStrength: number;
  /**
   * Mixer tool (Photoshop's Mixer Brush), artist feedback round 19. These are
   * the TOOL's settings, not the brush's, as in Photoshop: any brush can mix,
   * and picking a dry preset while mixing doesn't reset them. The brush
   * supplies tip, size, opacity and pressure.
   *   wet  — how much canvas paint the brush picks up and drags
   *   load — how much paint is on the brush (runs out along the stroke)
   *   mix  — canvas vs brush colour in what goes down (1 = all canvas)
   *   keep — hold the picked-up colour between strokes (until a new colour
   *          or Clean); off = a clean, freshly loaded brush every stroke
   */
  mixerWet: number;
  mixerLoad: number;
  mixerMix: number;
  mixerKeep: boolean;
  /** Bumped by the Clean button; the canvas watches it and cleans the brush. */
  mixerCleanTick: number;
  /** Swatch (data URL) of the patch the Mixer is loaded with — Alt-click, or a
   *  tap after arming — or null when it loads the flat colour (round 20).
   *  The canvas owns the engine side; this is what the strip shows. */
  mixerPatch: string | null;
  /** The next canvas press with the Mixer loads a patch instead of painting
   *  (the swatch button: Alt-click for tablets). */
  mixerSampleArmed: boolean;
  /** Fill mode (Alchemy-style): a brush stroke fills its closed silhouette with
   *  a solid, hard-edged colour instead of painting a textured line. */
  fillShapeMode: boolean;
  /** Magic-wand (select-wand) colour tolerance (0..1) — its own threshold,
   *  separate from the fill tool's. */
  selectTolerance: number;
  /** Magic wand: flood the connected region (true) vs every matching pixel in
   *  the layer (false). */
  selectContiguous: boolean;
  /** Magic wand: match the visible composite (Photoshop's Sample All Layers)
   *  instead of the active layer (v0.194.0). */
  selectSampleAll: boolean;
  /** Ellipse / Lasso / Polygonal lasso: commit a soft, anti-aliased edge
   *  (Photoshop's Anti-alias checkbox, on by default there too). Off gives the
   *  hard 0/255 staircase. The rectangle marquee has no such option — its
   *  edges are axis-aligned, so there is nothing to smooth (round 35). */
  selectAntiAlias: boolean;
  /** Paint the gradient the other way round (Photoshop's Reverse checkbox). */
  gradientReverse: boolean;
  /** What a Gradient drag makes (v0.188.0): 'pixels' paints into the layer
   *  (Photoshop's Classic gradient), 'fill' makes a Gradient fill layer whose
   *  ends and stops stay editable (Photoshop's Live gradient). */
  gradientOutput: GradientOutput;
  /** Sticky boolean mode every selection tool commits with (v0.173.0). Shift/Alt
   *  still override it per-gesture (`resolveSelMode`); this is what a pen-only
   *  tablet, which has no modifiers, sets instead. */
  selectMode: SelMode;
  /** Move tool: sticky "keep the aspect ratio" for the transform box's side
   *  handles (corners are uniform regardless). Shift — or a second finger while
   *  a pen drags — INVERTS it for that one gesture, so a tablet with no
   *  modifiers can still reach both behaviours (v0.176.3). */
  transformUniform: boolean;
  /** Move tool: sticky "scale from the centre" — every handle pivots on the box
   *  centre instead of the opposite side. Alt inverts it per-gesture. */
  transformFromCenter: boolean;
  /** The text object currently showing the per-object transform box (Text tool).
   *  Null = none selected. Cleared when leaving the Text tool. */
  activeText: { layerId: string; objIndex: number } | null;
  /** Whether the Text options panel is shown. Floating, it lives under the Text
   *  tool (closed on every tool switch; re-selecting Text re-opens it). Docked
   *  or grouped it stays shown under every tool (`textPanelPinned`). */
  textPanelOpen: boolean;
  /** Pen tool: persistent "clock method" 45° constrain toggle — the keyboard-free
   *  stand-in for Shift (also reachable by holding a second finger while dragging). */
  penConstrain: boolean;
  /** Pen sub-mode: 'pen' = place anchors (corner/curve); 'curvature' = click
   *  through-points and a smooth Catmull-Rom curve is fitted through them. */
  penMode: 'pen' | 'curvature';
  /** Pen tool: fill closed paths with the current colour (in addition to the
   *  stroked outline). The fill sits under the stroke. */
  penFill: boolean;
  /** Pen tool: snap newly-placed anchors to the grid / H-V guides when guides
   *  are enabled (mirrors the brush-stroke grid snap). */
  penSnap: boolean;
  /** Shape tool: which shape a drag lays down. */
  shapeKind: ShapeKind;
  /** Shape tool: vertex count for the regular polygon (3..12). */
  shapeSides: number;
  /** Shape tool: star inner radius / outer radius (0.1..0.95, v0.242.0). */
  shapeInner: number;
  /** Spiral (v0.259.1): quarter turns, and each one's radius as a fraction of the last. */
  spiralSegments: number;
  spiralDecay: number;
  /** Rectangular Grid (v0.259.1): columns and rows. */
  gridCols: number;
  gridRows: number;
  /** What Select Shape's press does (vector toolbox, v0.259.1): select
   *  (plain), direct (straight to the clicked shape's points), group (one
   *  shape inside a group; again for the group), lasso (draw round shapes),
   *  rotate / scale / reflect (about a reference point), typepath (a click
   *  on a path puts text along it). Cut, Width and Shape Builder stay modes
   *  of their own (vector-selection-store). */
  vselectMode: VselectMode;
  /** Distort (v0.261.0): the lattice a new distortion starts with — Free
   *  (four corners, bilinear), Perspective (four corners, straight lines stay
   *  straight) or Mesh (rows × cols cells). */
  distortMode: EnvelopeMode;
  distortRows: number;
  distortCols: number;
  /** Shape tool's Pencil: how far (screen px) the fitted path may stray from
   *  the drawn one (0.5..20, v0.244.0). */
  pencilSmooth: number;
  /** Pencil and Blob Brush (v0.252.15): pen pressure sets the width along
   *  the stroke (a width profile). A mouse draws evenly either way. */
  pencilPressure: boolean;
  /** Shape tool's Connector (v0.254.0): how a new connector runs. */
  connectorRoute: ConnectorRoute;
  /** Connector elbow corner radius, document px (0 = square). */
  connectorRadius: number;
  /** Shape tool: fill the shape with the current colour, under the outline.
   *  Open shapes (a line) have nothing to fill, so it only affects the rest. */
  shapeFill: boolean;
  /** Pen tool: keyboard-free edit mode for tablets. 'normal' = drag to reshape;
   *  'insert' = tap a segment to add an anchor; 'delete' = tap an anchor to remove
   *  it. Desktop Alt/Cmd modifiers still work regardless. */
  penEditMode: 'normal' | 'insert' | 'delete' | 'convert';
  /** What a finished Pen path becomes (Photoshop's Shape / Path / Pixels,
   *  round 21): a styled path layer, a bare editable path, or pixels on the
   *  active layer. */
  penOutput: PenOutput;
}>({
  tool: 'brush',
  fillTolerance: 0.15,
  fillGrow: 1,
  fillCloseGap: 0,
  // 5×5: a single pixel on a textured paper can land on a fleck (field report
  // 2026-12-04, khadi picked darker than the paint).
  eyedropperSample: 5,
  fillTone: false,
  fillWash: false,
  fillMethod: 'bucket',
  lassoOpacity: 1,
  lassoAntialias: true,
  wash: { water: 0.6, pigment: 0.7, grade: 0, soft: 0.2, speed: 0.5, sampleAll: true, waterOnly: false },
  liquifyMode: 'push',
  liquifyStrength: 0.5,
  smudgeStrength: 0.4,
  // Photoshop's Mixer Brush defaults (Wet / Load / Mix 50%), load/clean after
  // each stroke.
  mixerWet: 0.5,
  mixerLoad: 0.5,
  mixerMix: 0.5,
  mixerKeep: false,
  mixerCleanTick: 0,
  mixerPatch: null,
  mixerSampleArmed: false,
  fillShapeMode: false,
  selectTolerance: 0.15,
  selectContiguous: true,
  selectAntiAlias: true,
  selectSampleAll: false,
  selectMode: 'replace',
  gradientReverse: false,
  // Pixels by default: the tool keeps doing what it always did until asked.
  gradientOutput: 'pixels',
  transformUniform: false,
  transformFromCenter: false,
  activeText: null,
  // Opened by an explicit Text-tool gesture (toolbar/hotkey), NOT by
  // programmatic tool restore — otherwise reopening a document whose last tool
  // was Text would pop the options panel every time.
  textPanelOpen: false,
  penConstrain: false,
  penMode: 'pen',
  penFill: false,
  penSnap: false,
  penEditMode: 'normal',
  penOutput: 'shape',
  // Line first: it is the shape an artist reaches for most (construction lines,
  // panel borders, straight inking) and the one the tool is discovered through.
  shapeKind: 'line',
  shapeSides: 6,
  shapeInner: DEFAULT_INNER,
  spiralSegments: DEFAULT_SPIRAL_SEGMENTS,
  spiralDecay: DEFAULT_SPIRAL_DECAY,
  gridCols: DEFAULT_GRID_DIV,
  gridRows: DEFAULT_GRID_DIV,
  vselectMode: 'select',
  distortMode: 'free',
  distortRows: 2,
  distortCols: 2,
  pencilSmooth: DEFAULT_PENCIL_SMOOTH,
  pencilPressure: true,
  connectorRoute: 'elbow',
  connectorRadius: 0,
  shapeFill: false,
});

export const toolState = state;

/** The tool a one-shot eyedropper returns to (null = no one-shot pending). */
let eyedropReturn: Tool | null = null;

/** Tools that need a licensed feature (state/features.ts). */
const TOOL_FEATURE: Partial<Record<Tool, FeatureId>> = {
  vselect: 'vector-select',
  artboard: 'artboards',
};

/** Can `tool` be chosen now? For restoring a saved tool quietly. */
export function toolAvailable(tool: Tool): boolean {
  const feature = TOOL_FEATURE[tool];
  return !feature || featureEnabled(feature);
}

export function setTool(tool: Tool): void {
  const feature = TOOL_FEATURE[tool];
  // A locked tool says why and leaves the current tool on.
  if (feature && !requireFeature(feature)) return;
  // Choosing any other tool abandons a pending one-shot pick.
  if (tool !== 'eyedropper') eyedropReturn = null;
  // Brush / eraser / smudge each keep their own size + opacity — park the
  // outgoing tool's and adopt the incoming one's before the switch lands.
  syncBrushMemoryOnToolChange(state.tool, tool);
  setState('tool', tool);
  // The per-object text transform box only lives under the Text tool.
  if (tool !== 'text') setState('activeText', null);
  // setTool NEVER opens the Text options panel — not even when entering Text.
  // The interactive entry points (toolbar button, `tool-text` hotkey) call
  // setTextPanelOpen(true) right after. Resetting to closed here means every
  // programmatic path — doc open / workspace restore / replay, and SPA
  // gallery→editor navigation that keeps this store in memory — lands with the
  // panel closed instead of inheriting a stale open state.
  // Exception (artist feedback round 36): a Text panel the artist DOCKED (side
  // dock or panel group) is workspace furniture, like Photoshop's Character
  // panel — it stays shown under every tool, and only its ✕ closes it.
  if (!textPanelPinned()) setState('textPanelOpen', false);
  recordUiAction('tool.set', tool);
}

/**
 * Procreate's side-bar square: the eyedropper for ONE pick, then back to the
 * tool you were using (`endOneShotEyedropper`, on release). Pressing it again
 * before picking cancels.
 */
export function startOneShotEyedropper(): void {
  if (state.tool === 'eyedropper') {
    const back = eyedropReturn;
    if (back) setTool(back);
    return;
  }
  const from = state.tool;
  setTool('eyedropper');
  eyedropReturn = from;
}

/** A pick landed: return from a one-shot eyedropper (no-op for the latched tool). */
export function endOneShotEyedropper(): void {
  const back = eyedropReturn;
  if (back && state.tool === 'eyedropper') setTool(back);
}

/** Is a one-shot eyedropper pick pending? */
export function oneShotEyedropperPending(): boolean {
  return eyedropReturn !== null && state.tool === 'eyedropper';
}

/** Show/hide the Text options panel (without leaving the Text tool). */
export function setTextPanelOpen(open: boolean): void {
  setState('textPanelOpen', open);
}

/** Flip the Text options panel (View menu / command palette). */
export function toggleTextPanel(open?: boolean): void {
  setState('textPanelOpen', (cur) => open ?? !cur);
}

/**
 * Is the Text panel docked (a side dock or a floating panel group)? Then it
 * outlives tool switches; a lone floating Text panel belongs to the Text tool.
 */
export function textPanelPinned(): boolean {
  return hostedElsewhere('text');
}

/** Select (or clear) the text object that shows the per-object transform box. */
export function setActiveText(sel: { layerId: string; objIndex: number } | null): void {
  setState('activeText', sel);
}

/** Pixels (paint into the layer) or Fill layer (an editable gradient layer). */
export function setGradientOutput(output: GradientOutput): void {
  setState('gradientOutput', output);
}

/** Flip the gradient's direction. */
export function toggleGradientReverse(on?: boolean): void {
  setState('gradientReverse', (current) => on ?? !current);
}

/** Set the sticky selection boolean mode (New / Add / Subtract / Intersect). */
export function setSelectMode(mode: SelMode): void {
  setState('selectMode', mode);
}

export function setFillTolerance(tolerance: number): void {
  setState('fillTolerance', Math.min(1, Math.max(0, tolerance)));
}

export function setFillGrow(px: number): void {
  setState('fillGrow', Math.min(8, Math.max(0, Math.round(px))));
}

export function setFillCloseGap(px: number): void {
  setState('fillCloseGap', Math.min(MAX_CLOSE_GAP, Math.max(0, Math.round(px))));
}

export function toggleFillTone(on?: boolean): void {
  const next = on ?? !state.fillTone;
  setState('fillTone', next);
  if (next) setState('fillWash', false);
}

export function setFillMethod(method: FillMethod): void {
  setState('fillMethod', method);
}

export function setLassoOpacity(opacity: number): void {
  setState('lassoOpacity', Math.min(1, Math.max(0.01, opacity)));
}

export function toggleLassoAntialias(on?: boolean): void {
  setState('lassoAntialias', (current) => on ?? !current);
}

export function toggleFillWash(on?: boolean): void {
  const next = on ?? !state.fillWash;
  setState('fillWash', next);
  if (next) setState('fillTone', false);
}

export function setWash(patch: Partial<ToolStateWash>): void {
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const next = { ...state.wash, ...patch };
  setState('wash', {
    water: clamp01(next.water),
    pigment: clamp01(next.pigment),
    grade: clamp01(next.grade),
    soft: clamp01(next.soft),
    speed: clamp01(next.speed),
    sampleAll: !!next.sampleAll,
    waterOnly: !!next.waterOnly,
  });
}

type ToolStateWash = { water: number; pigment: number; grade: number; soft: number; speed: number; sampleAll: boolean; waterOnly: boolean };

/**
 * The engine's wash options from the 0..1 UI settings: Soft is 0..24 px of
 * feather, Speed is 2..50 px of front travel per sim step (exponential, so the
 * middle, 10 px/step ≈ 600 px/s, is a calm wash).
 */
export function washFillOptions(): {
  tolerance: number; grow: number; gap?: number; sampleAll: boolean;
  water: number; pigment: number; grade: number; soft: number; speed: number;
} {
  const w = state.wash;
  return {
    tolerance: state.fillTolerance,
    grow: state.fillGrow,
    // Only when on, so a recorded wash made before Close gaps replays as it was.
    ...(state.fillCloseGap > 0 ? { gap: state.fillCloseGap } : {}),
    sampleAll: w.sampleAll,
    water: w.water,
    // Water only (v0.198.1): wet the area for wet-in-wet, no colour.
    pigment: w.waterOnly ? 0 : w.pigment,
    grade: w.grade,
    soft: w.soft * 24,
    speed: 2 * Math.pow(25, w.speed),
  };
}

/** Eyedropper sample sizes, Photoshop's: point, 3×3, 5×5, 11×11 average. */
export type EyedropperSample = 1 | 3 | 5 | 11;
export const EYEDROPPER_SAMPLES: readonly EyedropperSample[] = [1, 3, 5, 11];

export function setEyedropperSample(n: EyedropperSample): void {
  if (EYEDROPPER_SAMPLES.includes(n)) setState('eyedropperSample', n);
}

export function toggleFillShapeMode(on?: boolean): void {
  setState('fillShapeMode', (current) => on ?? !current);
}

/** Toggle the Move tool's sticky aspect-ratio lock for side handles. */
export function toggleTransformUniform(on?: boolean): void {
  setState('transformUniform', (current) => on ?? !current);
}

/** Toggle the Move tool's sticky "scale from the centre". */
export function toggleTransformFromCenter(on?: boolean): void {
  setState('transformFromCenter', (current) => on ?? !current);
}

/** Toggle the Pen tool's persistent 45° constrain ("clock method"). */
export function togglePenConstrain(on?: boolean): void {
  setState('penConstrain', (current) => on ?? !current);
}

/** Set the Pen sub-mode (anchor pen vs Catmull-Rom curvature). */
export function setPenMode(mode: 'pen' | 'curvature'): void {
  setState('penMode', mode);
}

/** Toggle filling closed Pen paths with the current colour. */
export function togglePenFill(on?: boolean): void {
  setState('penFill', (current) => on ?? !current);
}

/** Toggle snapping Pen anchors to the grid / H-V guides. */
export function togglePenSnap(on?: boolean): void {
  setState('penSnap', (current) => on ?? !current);
}

/** Set the shape the Shape tool draws. */
export function setShapeKind(kind: ShapeKind): void {
  setState('shapeKind', kind);
}

/** How a new connector runs (and, with connectors selected, how they do). */
export function setConnectorRoute(route: ConnectorRoute): void {
  setState('connectorRoute', route);
}

/** Elbow connectors' corner radius in document px (0..200). */
export function setConnectorRadius(r: number): void {
  setState('connectorRadius', Number.isFinite(r) ? Math.min(200, Math.max(0, r)) : 0);
}

/** Set the regular polygon's vertex count (clamped to 3..12). */
export function setShapeSides(n: number): void {
  setState('shapeSides', clampSides(n));
}

/** Set the star's inner radius as a fraction of its outer radius. */
export function setShapeInner(n: number): void {
  setState('shapeInner', clampInner(n));
}

export function setSpiralSegments(n: number): void {
  setState('spiralSegments', clampSpiralSegments(n));
}
export function setSpiralDecay(n: number): void {
  setState('spiralDecay', clampSpiralDecay(n));
}
export function setGridCols(n: number): void {
  setState('gridCols', clampGridDiv(n));
}
export function setGridRows(n: number): void {
  setState('gridRows', clampGridDiv(n));
}
export function setVselectMode(mode: VselectMode): void {
  setState('vselectMode', mode);
}
/** Distort's lattice for new distortions (v0.261.0); cells clamped 1..MAX_MESH. */
export function setDistortLattice(mode: EnvelopeMode, rows?: number, cols?: number): void {
  const clamp = (n: number) => Math.max(1, Math.min(MAX_MESH, Math.round(n) || 1));
  setState('distortMode', mode);
  if (rows !== undefined) setState('distortRows', clamp(rows));
  if (cols !== undefined) setState('distortCols', clamp(cols));
}
/** Is Select Shape working as `mode`? */
export const vselectIs = (mode: VselectMode): boolean => state.tool === 'vselect' && state.vselectMode === mode;

/** Set the Pencil's smoothing (screen px the path may stray), clamped. */
export function setPencilSmooth(n: number): void {
  setState('pencilSmooth', clampPencilSmooth(n));
}

/** Turn pen pressure → width on or off for the Pencil and Blob Brush. */
export function togglePencilPressure(on?: boolean): void {
  setState('pencilPressure', (cur) => on ?? !cur);
}

/** Toggle filling the drawn shape with the current colour. */
export function toggleShapeFill(on?: boolean): void {
  setState('shapeFill', (current) => on ?? !current);
}

/** Set what a finished Pen path becomes. */
export function setPenOutput(mode: PenOutput): void {
  setState('penOutput', mode);
}

/** Set the Pen tablet edit mode (normal / insert / delete / convert). */
export function setPenEditMode(mode: 'normal' | 'insert' | 'delete' | 'convert'): void {
  setState('penEditMode', mode);
}

export function setLiquifyMode(mode: LiquifyMode): void {
  setState('liquifyMode', mode);
}

export function setLiquifyStrength(v: number): void {
  setState('liquifyStrength', Math.min(1, Math.max(0, v)));
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export function setMixerWet(v: number): void {
  setState('mixerWet', clamp01(v));
}
export function setMixerLoad(v: number): void {
  setState('mixerLoad', clamp01(v));
}
export function setMixerMix(v: number): void {
  setState('mixerMix', clamp01(v));
}
export function setMixerKeep(on: boolean): void {
  setState('mixerKeep', on);
}
/** Mixer "Clean": the next stroke loads fresh paint (with Keep colour on),
 *  and a loaded patch is dropped. */
export function cleanMixerBrush(): void {
  setState('mixerCleanTick', (n) => n + 1);
}
export function setMixerPatch(swatch: string | null): void {
  setState('mixerPatch', swatch);
}
export function setMixerSampleArmed(on: boolean): void {
  setState('mixerSampleArmed', on);
}

export function setSmudgeStrength(v: number): void {
  setState('smudgeStrength', Math.min(1, Math.max(0, v)));
}

export function setSelectTolerance(tolerance: number): void {
  setState('selectTolerance', Math.min(1, Math.max(0, tolerance)));
}

export function toggleSelectContiguous(on?: boolean): void {
  setState('selectContiguous', (current) => on ?? !current);
}

/** Ellipse / lasso selections: anti-aliased edge on or off. */
export function toggleSelectAntiAlias(on?: boolean): void {
  setState('selectAntiAlias', (current) => on ?? !current);
}

/** Magic wand: sample all layers (the visible picture) vs the active layer. */
export function toggleSelectSampleAll(on?: boolean): void {
  setState('selectSampleAll', (current) => on ?? !current);
}
