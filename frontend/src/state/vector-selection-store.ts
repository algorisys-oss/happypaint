import type { WidthProfile } from '../engine/vector/stroke-width';
import { requireFeature, type FeatureId } from './features';
import { createSignal } from 'solid-js';
import type { AnchorRef } from '../engine/vector/node-edit';

/**
 * vector-selection-store — which objects of a vector layer the Select Shape
 * tool has picked (docs/pro-vector-roadmap.md). Indexes into that layer's
 * `paths`; UI state only, never saved. The canvas owns the gestures; the
 * options bar reads this to show the selection's controls.
 */

export interface VectorSelection {
  layerId: string;
  /** Ascending indexes into the layer's paths. */
  indices: number[];
}

const [selection, setSelection] = createSignal<VectorSelection | null>(null);

export const vectorSelection = selection;

/**
 * Isolation mode (v0.238.0): working inside one group of shapes. Double-click
 * a grouped shape to enter its group; clicks then select its items, and
 * Group / Arrange / clipping act inside it. Esc, a click on a shape outside
 * it, another layer or another tool leaves it.
 */
export interface VectorIsolation {
  layerId: string;
  /** The group worked inside ('' when editing a symbol). */
  groupId: string;
  name: string;
  /**
   * Symbol-editing mode (v0.241.9): working inside one copy of a symbol —
   * Illustrator's double-click into a symbol. Its parts select one by one;
   * leaving redefines the symbol from that copy (the canvas does it).
   */
  symbol?: { id: string; instance: string };
}
const [isolation, setIsolation] = createSignal<VectorIsolation | null>(null);
export const vectorIsolation = isolation;
export function enterIsolation(layerId: string, groupId: string, name: string): void {
  setIsolation({ layerId, groupId, name });
}
/** Edit a symbol in place, through one of its copies (v0.241.9). */
export function enterSymbolIsolation(layerId: string, symbol: { id: string; instance: string }, name: string): void {
  setIsolation({ layerId, groupId: '', name, symbol: { ...symbol } });
}
export function exitIsolation(): void {
  if (isolation()) setIsolation(null);
}
/** The group the active layer's operations are scoped to, if any. */
export function isolationScope(layerId: string | null): string | null {
  const iso = isolation();
  return iso && iso.layerId === layerId && !iso.symbol ? iso.groupId : null;
}
/** The symbol copy being edited on this layer, if any (v0.241.9). */
export function symbolEditScope(layerId: string | null): { id: string; instance: string } | null {
  const iso = isolation();
  return iso && iso.layerId === layerId && iso.symbol ? iso.symbol : null;
}

export function setVectorSelection(layerId: string, indices: readonly number[]): void {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  setSelection(sorted.length ? { layerId, indices: sorted } : null);
  // Point editing is for one object: any other selection ends it.
  const n = nodes();
  if (n && (n.layerId !== layerId || sorted.length !== 1 || sorted[0] !== n.index)) {
    setNodes(null);
    setAnchors([]);
  }
  const g = grad();
  if (g && (g.layerId !== layerId || sorted.length !== 1 || sorted[0] !== g.index)) setGrad(null);
  const b = builder();
  if (b && (b !== layerId || sorted.length < 2)) setBuilder(null);
}

export function clearVectorSelection(): void {
  if (selection()) setSelection(null);
  if (nodes()) setNodes(null);
  if (anchors().length) setAnchors([]);
  if (grad()) setGrad(null);
  if (builder()) setBuilder(null);
}

/**
 * Point editing (double-click a shape, or Enter): the one object whose anchors
 * and handles are showing, or null. It is always the whole selection.
 */
export interface NodeEditTarget {
  layerId: string;
  index: number;
}
const [nodes, setNodes] = createSignal<NodeEditTarget | null>(null);
export const nodeEditTarget = nodes;

/** Start point editing on one object (it becomes the selection). */
export function startNodeEdit(layerId: string, index: number): void {
  setWidthL(null);
  setSelection({ layerId, indices: [index] });
  setGrad(null);
  setBuilder(null);
  setCut(null);
  setAnchors([]);
  setNodes({ layerId, index });
}

/** Back to whole-object selection; the object stays selected. */
export function endNodeEdit(): void {
  if (nodes()) setNodes(null);
  if (anchors().length) setAnchors([]);
}

/**
 * The anchors picked while editing points (v0.243.0): click, Shift+click or a
 * box drag. They move together, Delete removes them, Average lines them up,
 * Join connects two end points. Indexes into the edited object's subpaths;
 * cleared whenever point editing starts or ends.
 */
const [anchors, setAnchors] = createSignal<AnchorRef[]>([]);
export const selectedAnchors = anchors;
export function setSelectedAnchors(refs: readonly AnchorRef[]): void {
  setAnchors(refs.slice());
}

/**
 * Cut mode (v0.243.0; key C, Illustrator's Scissors and Knife in one): on for
 * the vector layer being cut. A click on an outline cuts the path there; a
 * drag across closed shapes cuts them into pieces. Point editing, gradient
 * aiming and Shape Builder end when it starts, and it ends when they start.
 */
const [cut, setCut] = createSignal<string | null>(null);
export const cutModeLayer = cut;
export function startCutMode(layerId: string): void {
  setWidthL(null);
  setNodes(null);
  setAnchors([]);
  setGrad(null);
  setBuilder(null);
  setCut(layerId);
}
export function endCutMode(): void {
  if (cut()) setCut(null);
}

/**
 * Width mode (v0.248.0; Shift+W, Illustrator's Width tool): on for the vector
 * layer whose plain strokes it reshapes. A drag on a stroke sets its width
 * there (a width point); Alt+click a point removes it. Like Cut, the other
 * modes end when it starts, and it ends when they start.
 */
const [widthL, setWidthL] = createSignal<string | null>(null);
export const widthModeLayer = widthL;
export function startWidthMode(layerId: string): void {
  setNodes(null);
  setAnchors([]);
  setGrad(null);
  setBuilder(null);
  setCut(null);
  setWidthL(layerId);
}
export function endWidthMode(): void {
  if (widthL()) setWidthL(null);
}

/**
 * Gradient aiming (the Edit gradient button): the one object whose gradient
 * fill shows its start and end handles. Like point editing, it is always the
 * whole selection, and the two never run at once.
 */
const [grad, setGrad] = createSignal<NodeEditTarget | null>(null);
export const gradientEditTarget = grad;

export function startGradientEdit(layerId: string, index: number): void {
  setWidthL(null);
  setSelection({ layerId, indices: [index] });
  setNodes(null);
  setCut(null);
  setBuilder(null);
  setGrad({ layerId, index });
  setFieldPointL(-1);
}

export function endGradientEdit(): void {
  if (grad()) setGrad(null);
  setFieldPointL(-1);
}

/**
 * The picked colour point of a freeform gradient or mesh being edited
 * (v0.268.0), or -1. It belongs to the gradient edit target: the Colour
 * panel recolours it, and Delete removes a freeform point.
 */
const [fieldPointL, setFieldPointL] = createSignal(-1);
export const fieldPointIndex = fieldPointL;
export function setFieldPointIndex(i: number): void {
  setFieldPointL(i);
}

/**
 * The Live Paint Bucket takes colour out instead of putting it in
 * (v0.269.0): the options bar's Clear switch, for a finger that has no Alt.
 */
const [livePaintClearL, setLivePaintClearL] = createSignal(false);
export const livePaintClear = livePaintClearL;
export function setLivePaintClear(on: boolean): void {
  setLivePaintClearL(on);
}

/**
 * Shape Builder (Illustrator's Shift+M): on for the layer whose two or more
 * selected shapes are being built from; the selection is what it works on.
 * Point editing and gradient aiming end when it starts.
 */
const [builder, setBuilder] = createSignal<string | null>(null);
export const shapeBuilderLayer = builder;

export function startShapeBuilder(layerId: string): void {
  setWidthL(null);
  setNodes(null);
  setCut(null);
  setGrad(null);
  setBuilder(layerId);
}

export function endShapeBuilder(): void {
  if (builder()) setBuilder(null);
}

/**
 * The selection, checked against the layer as it is now: indexes past the end
 * (an undo removed objects) are dropped, and another active layer means none.
 */
export function liveVectorSelection(activeLayerId: string | null, pathCount: number): number[] {
  const s = selection();
  if (!s || s.layerId !== activeLayerId) return [];
  return s.indices.filter((i) => i >= 0 && i < pathCount);
}

/** What the options bar can do to the selection; the canvas registers it. */
export interface VectorSelectionActions {
  /** Stroke in the foreground colour; a filled shape's fill in the fill swatch. */
  recolor(): void;
  /** Add a fill (in the fill swatch) to the selection, or remove it. */
  toggleFill(): void;
  remove(): void;
  /** Point editing on or off for a single selected object. */
  toggleNodes(): void;
  /** The selection's fill: none, solid, a linear / radial gradient, or a
   *  pattern (v0.266.0; a new one takes the first built-in). */
  setFillKind(kind: import('../engine/vector/gradient').FillKind): void;
  /** Gradient aiming (or, for a freeform gradient or mesh, colour point
   *  editing) on or off for a single selected object. */
  toggleGradient(): void;
  /** A mesh fill's rows and columns (v0.268.0): resampled, look kept. */
  setMeshSize(rows: number, cols: number): void;
  /** The picked freeform point's spread (v0.268.0, 0.25 … 4). */
  setFieldSpread(spread: number): void;
  /** Offset Path: a new shape `d` px outside (or inside, d < 0) each selected one. */
  offsetPath(d: number): void;
  /** Outline Stroke: each selected shape's stroke becomes a filled shape. */
  outlineStroke(): void;
  /** Simplify: fewer anchors within `tolerance` doc px (v0.242.0). */
  simplify(tolerance: number): void;
  /** Round Corners: every corner becomes an arc of `radius` doc px (v0.242.0). */
  roundCorners(radius: number): void;
  /** Join: close one open path, or join two at their nearest ends (v0.242.0);
   *  while editing points, the two selected end points (v0.243.0). */
  join(): void;
  /** Cut mode (Scissors + Knife) on or off for the active layer (v0.243.0). */
  toggleCut(): void;
  /** Width mode on / off (v0.248.0). */
  toggleWidth(): void;
  /** Connectors (v0.254.0): the selected connectors run this way (and, for
   *  an elbow, round their corners by `radius`). One undo step. */
  setConnectorRoute(route: import('../engine/vector/connectors').ConnectorRoute, radius?: number): void;
  /** Line jumps on the selected connectors on or off (v0.255.0). */
  setConnectorJumps(on: boolean): void;
  /** The first selected connector's label (v0.255.0): its text and size in
   *  px; empty text removes it. One undo step, once the outlines are made. */
  setConnectorLabel(text: string, size: number): void;
  /** Give the selected plain strokes a ready-made width profile. */
  applyWidthProfile(profile: WidthProfile): void;
  /** Change each selected shape's appearance stack (v0.250.0): `edit` gets
   *  the shape's stack as listed (`stackOf`, base included) and returns the
   *  new one, or null to leave that shape alone. One undo step. */
  editAppearance(edit: (stack: import('../engine/vector/appearance').AppearanceEntry[], spec: import('../engine/stroke/bezier-path').PathSpec) => import('../engine/vector/appearance').AppearanceEntry[] | null): void;
  /** Expand Appearance: each selected shape with a stack becomes one shape per paint. */
  expandAppearance(): void;
  /** Live effects (v0.251.0): change every selected shape's effect list
   *  (`edit` returns the new list, or null to leave a shape). One undo step. */
  editEffects(edit: (list: import('../engine/vector/effects').ShapeEffect[], spec: import('../engine/stroke/bezier-path').PathSpec) => import('../engine/vector/effects').ShapeEffect[] | null): void;
  /** Average the selected points while editing points (v0.243.0). */
  average(axis: 'horizontal' | 'vertical' | 'both'): void;
  /** Make the selection one instance of a new symbol. */
  newSymbol(): void;
  /** Rebuild every other instance of the selected instance's symbol from it. */
  redefineSymbol(): void;
  /** The selected instances become plain shapes. */
  breakSymbolLink(): void;
  /** A new instance of symbol `id`, centred in the view. */
  placeSymbol(id: string): void;
  /** Edit a symbol through one of its copies (the Symbols panel's Edit, v0.241.16). */
  editSymbol(id: string): void;
  /** Rename symbol `id`: its library entry and every instance (one undo step). */
  renameSymbol(id: string, name: string): void;
  /** Remove symbol `id` from the library (only once no instances are left). */
  deleteSymbol(id: string): void;
  /** A new global swatch in `hex` (default: the foreground colour), named
   *  `name` (default "Swatch N"); linked to the selection's fill or stroke
   *  when `link` (v0.245.0). Returns its id. */
  newSwatch(opts?: { hex?: string; name?: string; link?: 'fill' | 'stroke' }): string | null;
  /** Paint the selection's fill or stroke with swatch `id` and link it. */
  applySwatch(id: string, part: 'fill' | 'stroke'): void;
  /** Change swatch `id`'s colour: every shape linked to it follows, in one
   *  undo step (shapes on locked layers keep theirs and lose the link). */
  editSwatch(id: string, hex: string): void;
  /** Rename swatch `id`. */
  renameSwatch(id: string, name: string): void;
  /** Delete swatch `id`: linked shapes keep their colour, unlinked. */
  deleteSwatch(id: string): void;
  /** Select the active layer's shapes that use swatch `id`. */
  selectSwatchUsers(id: string): void;
  /** Recolour Artwork (v0.246.0): start on the selection (or, with none, every
   *  shape on the active layer) and return its colours; null if there is
   *  nothing to recolour. Then preview, then end (commit or cancel). */
  recolorBegin(): import('../engine/vector/recolor-artwork').ArtColor[] | null;
  /** Show the shapes with colours remapped (key → new colour). */
  recolorPreview(map: ReadonlyMap<string, [number, number, number]>): void;
  /** OK (one undo step) or Cancel (the shapes as they were). */
  recolorEnd(commit: boolean): void;
  /** Transform Each (v0.252.0): start a preview session on the selection;
   *  the number of objects, or null (refused, with a note). */
  transformEachBegin(): number | null;
  /** Show the selection transformed by `o` (Random draws from `seed`). */
  transformEachPreview(o: import('../engine/vector/transform-each').TransformEachOptions, seed: number): void;
  /** End the session: keep it (as one undo step; `copy`: as transformed
   *  copies on top, the originals unchanged) or put the shapes back. */
  transformEachEnd(commit: boolean, copy: boolean): void;
  /** Repeat the last move / scale / turn / Transform Each on the selection (Ctrl+D). */
  transformAgain(): boolean;
  /** Select ▸ Same (v0.252.11): every shape on the layer sharing `kind` with the selection. */
  selectSame(kind: import('../engine/vector/select-same').SameKind): void;
  /** Live corners (v0.247.0): the radius of the corners the Corner field
   *  acts on (null value = mixed), or null when there are none. */
  cornerRadius(): { value: number | null; count: number } | null;
  /** Set those corners' radius (doc px; 0 = sharp), one undo step. */
  setCornerRadius(radius: number): void;
  /** Type on a path: a new text object that follows the selected shape's outline. */
  typeOnPath(): void;
  /** Move shapes by index (the Align panel), one undo step; false if none moved. */
  moveShapes(offsets: Map<number, { dx: number; dy: number }>): boolean;
  /** Map the selected shapes by one affine (the Properties panel's typed
   *  X / Y / W / H / angle, v0.260.0), one undo step; Transform Again repeats
   *  it. False if nothing changed. */
  transformShapes(map: { a: number; b: number; c: number; d: number; e: number; f: number }): boolean;
  /** The selected shapes' own opacity (0–1) and blend mode (v0.260.0), one
   *  undo step. 1 and normal clear the field, so the shape saves as before. */
  setShapeLook(patch: { opacity?: number; blend?: import('../engine/stroke/bezier-path').ShapeBlend }): boolean;
  /** Distort (v0.261.0): the selection's shared envelope (mode and cells),
   *  or null when the selected shapes have none in common. */
  distortInfo(): { mode: import('../engine/vector/envelope').EnvelopeMode; rows: number; cols: number } | null;
  /** Change the selection's envelope to another mode / cell count, keeping
   *  its look as far as the new lattice can; one undo step. */
  relatticeDistort(mode: import('../engine/vector/envelope').EnvelopeMode, rows: number, cols: number): boolean;
  /** Take the envelope off the selected shapes (back to their own outline). */
  resetDistort(): boolean;
  /** Make the distortion real points (Illustrator's Expand); one undo step. */
  expandDistort(): boolean;
  /** Shape Builder on or off for the selection (two or more shapes). */
  toggleShapeBuilder(): void;
  /** Combine the selection (Unite, Minus Front, Intersect, Exclude, Divide). */
  pathfinder(op: 'union' | 'subtract' | 'intersect' | 'exclude' | 'divide'): void;
  /** Restack the selection within its layer (Illustrator's Arrange). */
  arrange(dir: 'front' | 'forward' | 'backward' | 'back'): void;
  /** Group the selection (Ctrl/⌘+G): it then selects and moves as one. */
  group(): void;
  /** Ungroup the groups in the selection (Ctrl/⌘+Shift+G). */
  ungroup(): void;
  /** One shape from the selection's outlines, overlaps as holes (Ctrl/⌘+8). */
  makeCompound(): void;
  /** Split compound shapes into one per outer outline (Ctrl/⌘+Alt+Shift+8). */
  releaseCompound(): void;
  /** Clipping mask: the topmost selected shape clips the rest (Ctrl/⌘+7). */
  makeClip(): void;
  /** Release the clipping masks in the selection (Ctrl/⌘+Alt+7). */
  releaseClip(): void;
  /** Blend (v0.262.0): the blend the selection is in, for its options. */
  blendInfo(): { group: string; name: string; options: import('../engine/vector/blend').BlendOptions; ends: number; steps: number } | null;
  /** Blend the selected shapes (Ctrl/⌘+Alt+B). */
  makeBlend(): void;
  /** Change the selected blend's spacing, steps, distance or orientation. */
  setBlendOptions(patch: Partial<import('../engine/vector/blend').BlendOptions>): void;
  /** Release (Ctrl/⌘+Alt+Shift+B), Expand, Reverse front to back, a straight
   *  spine again, or Replace Spine (the selected path becomes the spine). */
  blendCommand(kind: 'release' | 'expand' | 'reverse' | 'straight' | 'spine'): void;
  /** New Brush (v0.265.0): the selected shapes become an art, scatter or
   *  pattern brush in the drawing's list, picked for the next strokes. */
  makeArtBrush(kind: import('../engine/vector/art-brush').ArtBrushKind): void;
  /** Take a brush out of the drawing's list (strokes keep their copies). */
  deleteArtBrush(id: string): void;
  /** Pattern fills (v0.266.0): fill the selection with a built-in or the
   *  drawing's pattern (each shape keeps its placement if it had one). */
  setFillPattern(id: string): void;
  /** Scale (1 = the artwork's size), angle (°) or offset (px) of the
   *  selection's patterns, one undo step. */
  setPatternPlacement(patch: Partial<import('../engine/vector/pattern-fill').PatternPlacement>): void;
  /** The selection's patterns in their own colours or tints of the fill colour. */
  setPatternColorize(tint: boolean): void;
  /** New Pattern: the selected shapes become a pattern in the drawing's list,
   *  `gap` px apart. */
  makePattern(gap?: number): void;
  /** Rename one of the drawing's patterns (and the fills that copy it). */
  renamePattern(id: string, name: string): void;
  /** Take a pattern out of the drawing's list (fills keep their copies). */
  deletePattern(id: string): void;
  /** Repeat (v0.264.0): the repeat the selection is in, for its options. */
  repeatInfo(): { group: string; name: string; options: import('../engine/vector/repeat').RepeatOptions; sources: number; copies: number } | null;
  /** Repeat the selected shapes: radial, grid or mirror. */
  makeRepeat(kind: import('../engine/vector/repeat').RepeatKind): void;
  /** Change the selected repeat's layout or numbers. */
  setRepeatOptions(patch: Partial<import('../engine/vector/repeat').RepeatOptions>): void;
  /** Release (the copies go) or Expand (they become plain shapes). */
  repeatCommand(kind: 'release' | 'expand'): void;
  /** Live Paint (v0.269.0): the Live Paint group the selection is in. */
  livePaintInfo(): { group: string; name: string; gap: number; areas: number } | null;
  /** Make the selected shapes a Live Paint group. */
  makeLivePaint(): void;
  /** Change the selected Live Paint group's gap. */
  setLivePaintGap(gap: number): void;
  /** Release (the colour goes) or Expand (the areas become plain shapes). */
  livePaintCommand(kind: 'release' | 'expand'): void;
  /** Perspective Grid (v0.270.0): the selected shapes on a plane — how many
   *  of them, the plane and its depth when they share one — or null. */
  perspectiveInfo(): { onPlane: number; selected: number; axis: import('../engine/vector/perspective-grid').PlaneAxis | null; depth: number | null } | null;
  /** Put the selected shapes on the active plane where they show. */
  attachToPlane(): boolean;
  /** Move the selected on-plane shapes to `depth` along their plane's normal. */
  setPlaneDepth(depth: number): boolean;
  /** Take the selected shapes off the grid, keeping how they look. */
  releasePerspective(): boolean;
  /** 3D (v0.271.0): the solid the selection is in, its options and face count. */
  solidInfo(): { group: string; name: string; options: import('../engine/vector/solid3d').SolidOptions; faces: number } | null;
  /** Make the selected shapes a solid (Extrude or Revolve). */
  makeSolid(kind: 'extrude' | 'revolve'): void;
  /** Change the selected solid's options (one undo step). */
  setSolidOptions(patch: Partial<import('../engine/vector/solid3d').SolidOptions>): void;
  /** Release (the faces go, the profile shows) or Expand (plain shapes). */
  solidCommand(kind: 'release' | 'expand'): void;
  /** Puppet Warp (v0.263.0): the selection's shared warp — how many pins,
   *  which one is picked (or -1) and whether it may stretch — or null. */
  puppetInfo(): { pins: number; picked: number; stretch: boolean } | null;
  /** Let the selection's warp scale as well as bend (or not); one undo step. */
  setPuppetStretch(on: boolean): boolean;
  /** Remove the picked pin, put every pin back (Reset), take the warp off
   *  (Remove) or make it the shape's own points (Expand); one undo step. */
  puppetCommand(kind: 'remove-pin' | 'reset' | 'remove' | 'expand'): boolean;
}
let actions: VectorSelectionActions | null = null;
/**
 * Which licensed feature each action needs (state/features.ts). The rest of
 * Select Shape is gated as a whole by the tool itself.
 */
const ACTION_FEATURE: Partial<Record<keyof VectorSelectionActions, FeatureId>> = {
  pathfinder: 'vector-pathfinder',
  toggleShapeBuilder: 'vector-pathfinder',
  offsetPath: 'vector-path-ops',
  outlineStroke: 'vector-path-ops',
  simplify: 'vector-path-ops',
  roundCorners: 'vector-path-ops',
  toggleCut: 'vector-path-ops',
  toggleWidth: 'vector-path-ops',
  applyWidthProfile: 'vector-path-ops',
  setCornerRadius: 'vector-path-ops',
  newSymbol: 'vector-symbols',
  redefineSymbol: 'vector-symbols',
  breakSymbolLink: 'vector-symbols',
  placeSymbol: 'vector-symbols',
  editSymbol: 'vector-symbols',
  renameSymbol: 'vector-symbols',
  deleteSymbol: 'vector-symbols',
  newSwatch: 'vector-swatches',
  applySwatch: 'vector-swatches',
  editSwatch: 'vector-swatches',
  renameSwatch: 'vector-swatches',
  deleteSwatch: 'vector-swatches',
  selectSwatchUsers: 'vector-swatches',
  recolorBegin: 'vector-swatches',
  editAppearance: 'vector-appearance',
  expandAppearance: 'vector-appearance',
  editEffects: 'vector-appearance',
  typeOnPath: 'type-on-path',
  toggleGradient: 'vector-gradients',
  setMeshSize: 'vector-gradients',
  setFieldSpread: 'vector-gradients',
};

/** The actions behind their feature gates: a locked one says why and does nothing. */
function gated(a: VectorSelectionActions): VectorSelectionActions {
  const out = { ...a };
  for (const [name, feature] of Object.entries(ACTION_FEATURE) as [keyof VectorSelectionActions, FeatureId][]) {
    const fn = a[name] as (...args: unknown[]) => unknown;
    (out as Record<string, unknown>)[name] = (...args: unknown[]) => (requireFeature(feature) ? fn(...args) : undefined);
  }
  // Gradient fill kinds only; none and solid stay plain colour.
  out.setFillKind = (kind) => {
    if ((kind === 'linear' || kind === 'radial') && !requireFeature('vector-gradients')) return;
    a.setFillKind(kind);
  };
  return out;
}

export function registerVectorSelectionActions(a: VectorSelectionActions | null): void {
  actions = a ? gated(a) : null;
}
export const vectorSelectionActions = (): VectorSelectionActions | null => actions;
