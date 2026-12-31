import { requireFeature } from './features';
import type { AnimMotion, MotionEdit } from '../engine/anim/motion';
import type { SmartFilter } from '../engine/layer';
import type { LookPatch } from '../engine/paint-engine';
import type { GlobalLight, LayerStyles } from '../engine/styles/layer-styles';
import { createSignal } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import type { TransformFields } from '../components/canvas/transform-numeric';
import type { AdjustmentKind, AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import type { LayerMeta } from '../engine/paint-engine';
import type { ColorDepth, ColorSpace } from '../engine/renderer/gl-utils';
import type { TextSpec } from '../engine/text/text-renderer';
import type { PathSpec } from '../engine/stroke/bezier-path';
import type { SelMode } from '../engine/selection/selection';
import type { LayerColor } from '../engine/layer';

/**
 * Document store — reactive mirror of the engine's layer stack METADATA
 * (never pixels). The engine is the source of truth; it reports changes via
 * setLayersMeta. Layer operations dispatch to the registered engine handler
 * (same pattern as history-store).
 */

export type { LayerMeta };
export type { TextSpec };

/** Animation metadata a node can carry (flipbook holds/roles + tracks). */
export interface NodeAnimMeta {
  holdFrames?: number | null;
  animRole?: 'background' | 'foreground' | null;
  animTrack?: boolean | null;
  animStart?: number | null;
}

export interface DocumentHandler {
  setActiveLayer(id: string): void;
  setLayerProps(
    id: string,
    props: Partial<Pick<LayerMeta, 'name' | 'visible' | 'opacity' | 'blendMode' | 'locked'>> & {
      /** `null` clears the label; absent leaves it alone. */
      colorLabel?: LayerColor | null;
    },
  ): void;
  /** Collapse/expand a group in the panel. Not undoable — it is a view, not an edit. */
  setGroupCollapsed(id: string, collapsed: boolean): void;
  /** Apply a metadata change and push one undo entry (UI passes the pre-gesture `before`). */
  commitLayerProps(
    id: string,
    before: Partial<Pick<LayerMeta, 'name' | 'visible' | 'opacity' | 'blendMode' | 'locked'>> & {
      colorLabel?: LayerColor | null;
    },
    after: Partial<Pick<LayerMeta, 'name' | 'visible' | 'opacity' | 'blendMode' | 'locked'>> & {
      colorLabel?: LayerColor | null;
    },
  ): void;
  addLayer(): void;
  deleteLayer(id: string): void;
  /** Run several layer ops as one undo step (multi-layer selection actions). */
  batchHistory(fn: () => void): void;
  duplicateLayer(id: string): void;
  moveLayer(id: string, delta: 1 | -1): void;
  /** Move a node into container `parentId` (null = top) at engine index. */
  moveNodeTo(id: string, parentId: string | null, index: number): void;
  /** Move several nodes as one block; `ids` in display order (top-first). */
  moveNodesTo(ids: string[], parentId: string | null, index: number): void;
  mergeDown(id: string): void;
  clearLayer(id: string): void;
  /** Fill the Background layer with a colour (paper colour); false = none. */
  fillBackground(hex: string): boolean;
  groupLayer(id: string): void;
  /** Group several paint layers into one new group at the topmost's position. */
  groupLayers(ids: string[]): void;
  ungroupLayer(id: string): void;
  toggleClipped(id: string): void;
  toggleAlphaLock(id: string): void;
  toggleMetallic(id: string): void;
  setLayerMetallic(id: string, strength: number): void;
  /** Emboss a layer from its own alpha (Photoshop's Bevel & Emboss). */
  bevelFromAlpha(id: string, opts?: { depth?: number; softness?: number }): void;
  /** Drop a layer's derived relief. */
  clearBevel(id: string): void;
  /** Whether the layer has relief to remove (impasto or an old bevel). */
  hasRelief(id: string): boolean;
  setDocumentPaper(paper: { grainId: string; scale?: number; strength: number } | undefined): void;
  setDocumentDpi(dpi: number): void;
  setNodeAnimMeta(id: string, meta: NodeAnimMeta): void;
  /** Keyframed motion (A1): live while a field is dragged, no history. */
  setNodeMotion(id: string, motion: AnimMotion | null | undefined): void;
  /** Apply `after` with one undo step back to `before`. */
  commitNodeMotion(id: string, before: AnimMotion | null | undefined, after: AnimMotion | null | undefined, label?: string): void;
  /** Several nodes' motion (and the holds that make room) as one undo step. */
  commitMotionEdit(edits: readonly MotionEdit[], label: string, holds?: readonly { id: string; hold: number }[]): void;
  toggleInheritAlpha(id: string): void;
  addMask(id: string): void;
  deleteMask(id: string): void;
  toggleMaskActive(id: string): void;
  toggleMaskEnabled(id: string): void;
  /** Mask density / feather, Blend If — live (no history). */
  setLayerLook(id: string, look: LookPatch): void;
  /** The same as one undo step (`before` captured at gesture start). */
  commitLayerLook(id: string, before: LookPatch, after: LookPatch): void;
  invertMask(id: string): void;
  /** Build the layer's mask from the current selection (consumes it). */
  maskFromSelection(id: string): void;
  /** Replace the selection with the layer's mask coverage. */
  selectFromMask(id: string, mode?: SelMode): void;
  /** Selection from a layer's opaque pixels (Ctrl+click thumbnail). */
  selectLayerOpaque(id: string, mode: SelMode): void;
  layerThumbnail(id: string, width: number, height: number, mask?: boolean): Uint8ClampedArray | null;
  /** A paint layer's pixels, straight-alpha sRGB, document size (Image Trace). */
  layerStraightPixels(id: string): Uint8ClampedArray | null;
  /** layerThumbnail, read back without stalling (resolves on a later frame). */
  requestLayerThumbnail(id: string, width: number, height: number, mask?: boolean): Promise<Uint8ClampedArray | null>;
  /** Flattened document as a 2D canvas (export). */
  compositeToCanvas(opts?: { surface?: boolean }): HTMLCanvasElement | null;
  /** Every pattern fill's image decoded? (Bakes / exports wait for it.) */
  fillsReady(): boolean;
  /** Capture a 128² coverage mask from the active layer for a custom brush tip. */
  captureBrushTip(invert: boolean): { size: number; data: Uint8Array } | null;
  /** Encode the live document to a native .happypaint Blob. */
  exportHappyPaint(): Promise<Blob | null>;
  /** Write any pending change now. False = the save failed (or the pixels
   *  could not be read), so storage may not hold what is on screen. */
  flushSaves(): Promise<boolean>;
  /** Replace a layer's smart-filter stack (one undo step) / bake it into the pixels. */
  setSmartFilters(id: string, filters: SmartFilter[]): void;
  bakeSmartFilters(id: string): void;
  /** Layer styles (round 26): commit (one undo step; undefined clears), live
   *  preview without history, cancel the preview, bake into the pixels. */
  setLayerStyles(id: string, styles: LayerStyles | undefined, globalLight?: GlobalLight): void;
  previewLayerStyles(id: string, styles: LayerStyles | undefined): void;
  cancelLayerStylePreview(id: string): void;
  bakeLayerStyles(id: string): void;
  /** Write this document for the last time before the editor loads another
   *  one into the global stores; no autosave after it. False = the save failed. */
  leaveDocument(): Promise<boolean>;
  /** Undo `leaveDocument` when the switch is abandoned. */
  stayOnDocument(): void;
  /** Encode the live document to a .psd Blob (layers, groups, blend modes, masks). */
  exportPsd(): Promise<Blob | null>;
  /** Bytes of Photoshop data the open drawing keeps (layer records + file shell). */
  psdDataBytes(): Promise<number>;
  /** Remove it (Image ▸ Remove Photoshop data) and save; resolves to the bytes freed. */
  removePsdData(): Promise<number>;
  /** The drawing as SVG: vector layers as paths, the rest as pixels. */
  exportSvg(): Promise<Blob | null>;
  /** The layer tree for a vector PDF (utils/pdf-vector.ts): vector layers as
   *  shapes, the rest as decoded pixels, with opacity, blend and masks. */
  exportPdfNodes(): Promise<import('../utils/pdf-vector').PdfNode[] | null>;
  /** Create a new text (vector/object) layer with one object; returns its id. */
  createTextLayer(spec: TextSpec): string | null;
  /** Append a text object to an existing text layer. */
  addTextObject(id: string, spec: TextSpec): void;
  /** Replace one text object on a layer and re-rasterize. */
  updateTextObject(id: string, index: number, spec: TextSpec): void;
  /** Remove one text object from a layer. */
  removeTextObject(id: string, index: number): void;
  /** Topmost text object covering a doc point (for click-to-edit). */
  textLayerAt(p: { x: number; y: number }): { id: string; index: number; spec: TextSpec } | null;
  /** Drop a text layer's objects, converting it to a plain (non-editable) paint layer. */
  rasterizeTextLayer(id: string): void;
  /** Create a new vector path (object) layer with one path; returns its id. */
  createPathLayer(spec: PathSpec, name?: string): string | null;
  /** A new, empty vector layer (Layers ▸ New vector layer). */
  createVectorLayer(): string | null;
  /** Restack objects of a vector layer; the selection's new indexes, or null. */
  arrangePathObjects(id: string, indices: readonly number[], dir: 'front' | 'forward' | 'backward' | 'back', scope?: string | null): number[] | null;
  groupPathObjects(id: string, indices: readonly number[], scope?: string | null): number[] | null;
  ungroupPathObjects(id: string, indices: readonly number[], scope?: string | null): boolean;
  makeClippingMask(id: string, indices: readonly number[], scope?: string | null): number[] | null;
  releaseClippingMask(id: string, indices: readonly number[], scope?: string | null): boolean;
  blendOp(id: string, op: BlendOpArg): number[] | null;
  repeatOp(id: string, op: RepeatOpArg): number[] | null;
  livePaintOp(id: string, op: LivePaintOpArg): number[] | null;
  solidOp(id: string, op: SolidOpArg): number[] | null;
  renameVectorGroup(id: string, groupId: string, name: string): boolean;
  setVectorGroupFlags(id: string, groupId: string, flags: { hidden?: boolean; locked?: boolean }): boolean;
  moveVectorNode(id: string, key: string, target: string, where: 'above' | 'below' | 'inside'): boolean;
  setShapeFlags(id: string, shapeId: string, flags: { hidden?: boolean; locked?: boolean }): boolean;
  createPanelGrid(rows: number, cols: number, gutter?: number): string[];
  /** Append a path object to an existing path layer. */
  addPathObject(id: string, spec: PathSpec): void;
  /** Many at once: one re-render, one undo step (SVG import). */
  addPathObjects(id: string, specs: readonly PathSpec[], tree?: readonly import('../engine/vector/vector-tree').VectorNode[]): void;
  replacePathObjects(id: string, indices: readonly number[], specs: readonly PathSpec[], at: 'front' | 'back'): number[] | null;
  setPathObjects(id: string, specs: readonly PathSpec[]): boolean;
  /** Replace one path object on a layer and re-rasterize. */
  updatePathObject(id: string, index: number, spec: PathSpec): void;
  /** Remove one path object from a layer. */
  removePathObject(id: string, index: number): void;
  /** Drop a path layer's objects → a plain (non-editable) paint layer. */
  rasterizePathLayer(id: string): void;
  /** Begin a live path drag-edit (snapshot for one undo entry). */
  beginPathEdit(id: string): void;
  /** Re-rasterize one path object live (no history) during a drag. */
  previewPathObject(id: string, index: number, spec: PathSpec): void;
  previewPathObjects(id: string, changes: ReadonlyMap<number, PathSpec>): void;
  /** Commit a path drag-edit (one undo entry). */
  commitPathEdit(id: string, index: number | readonly number[]): void;
  /** Abandon a path drag-edit, restoring the pre-drag state. */
  cancelPathEdit(id: string): void;
  /** Merge all visible layers into a new layer on top (originals kept); returns its id. */
  stampVisible(): string | null;
  /** Flatten the whole document to a single layer (discards the rest); returns its id. */
  flattenImage(): string | null;
  /** Create a non-destructive adjustment layer above the active node; returns its id. */
  createAdjustmentLayer(kind: AdjustmentKind): string | null;
  /** A fill layer (Gradient Fill) seeded with `params`; masked from the selection. */
  createFillLayer(kind: AdjustmentKind, params?: AdjustmentParams): string | null;
  /** Set + record params with no undo step (see PaintEngine.settleAdjustmentParams). */
  settleAdjustmentParams(id: string, params: AdjustmentParams): void;
  /** Live preview of an adjustment layer's params during a drag (no undo step). */
  previewAdjustmentParams(id: string, params: AdjustmentParams): void;
  /** Commit an adjustment-param change as one undo step (drag release). */
  commitAdjustmentParams(id: string, before: AdjustmentParams, after: AdjustmentParams): void;
  /** Transform session controls (move tool). */
  transformRotate(deltaRadians: number): void;
  transformScale(factor: number): void;
  transformFlip(axis: 'x' | 'y'): void;
  transformApply(): void;
  transformCancel(): void;
  /** Set the live transform from typed values (Transform panel, round 35);
   *  starts a session if none is open. False when nothing can be transformed. */
  transformSetFields(patch: Partial<TransformFields>, lockAspect: boolean): boolean;
  /** Crop/extend the canvas (not a resample); content offset by (dx,dy) top-left.
   *  `extend` fills the newly exposed area on the bottom layer (null = transparent). */
  resizeCanvas(
    width: number, height: number, dx: number, dy: number,
    extend?: [number, number, number, number] | null,
  ): void;
  /** Resample the whole image (all layers) to new pixel dimensions. */
  scaleImage(width: number, height: number): void;
  /** Crop the canvas to the visible artwork. False = nothing to trim. */
  trimToArtwork(): boolean;
  /** Tight document-space bounds of the visible artwork (null = empty doc). */
  artworkBounds(): { x: number; y: number; width: number; height: number } | null;
  /** Tight bounds of each named layer's content (empty layers are omitted). */
  layerContentBounds(ids: readonly string[]): { id: string; bounds: DocRect }[];
  /** Bounds of the live selection, or null when nothing is selected. */
  selectionBounds(): DocRect | null;
  /** Move each layer by its own delta as one undo step. False = nothing moved. */
  alignLayers(offsets: readonly { id: string; dx: number; dy: number }[]): boolean;
}

export interface DocRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

const [state, setState] = createStore<{
  layers: LayerMeta[];
  activeLayerId: string | null;
  /** Bumped when pixel content changes — thumbnails re-render on this. */
  contentVersion: number;
  /** Current open document (session). */
  documentId: string | null;
  documentName: string;
  /** Document size in doc px. Needed by anything that generates geometry to fit
   *  the page (manga effect lines) from outside the canvas component. */
  docWidth: number;
  docHeight: number;
  saveStatus: SaveStatus;
  /** A transform session (move tool) has uncommitted changes. */
  transformPending: boolean;
  /** The active transform session is in free 4-corner distort mode. */
  distortMode: boolean;
  /** The active transform session is in mesh-warp mode. */
  warpMode: boolean;
  /** Bit depth actually in use this session (after any GPU downgrade). */
  activeColorDepth: ColorDepth | null;
  activeColorSpace: ColorSpace | null;
}>({
  layers: [],
  activeLayerId: null,
  contentVersion: 0,
  documentId: null,
  documentName: 'Untitled',
  docWidth: 0,
  docHeight: 0,
  saveStatus: 'saved',
  transformPending: false,
  distortMode: false,
  warpMode: false,
  activeColorDepth: null,
  activeColorSpace: null,
});

export const documentState = state;

let handler: DocumentHandler | null = null;

export function registerDocumentHandler(h: DocumentHandler | null): void {
  handler = h;
  if (!h) setState({ layers: [], activeLayerId: null });
}

export function setLayersMeta(layers: LayerMeta[], activeLayerId: string | null): void {
  // Reconcile by id so unchanged nodes keep their object identity. The engine
  // re-emits fresh LayerMeta objects on every change; without this, <For>
  // (which keys on reference) would destroy and recreate every row — remounting
  // the DOM on each selection and detaching elements mid-interaction.
  setState('layers', reconcile(layers, { key: 'id' }));
  setState('activeLayerId', activeLayerId);
}

export function bumpContentVersion(): void {
  setState('contentVersion', (v) => v + 1);
}

export function setOpenDocument(id: string | null, name: string, width = 0, height = 0): void {
  setState({ documentId: id, documentName: name, docWidth: width, docHeight: height, saveStatus: 'saved' });
}

/** Document resize keeps the stored size in step (canvas size / image size). */
export function setDocumentSize(width: number, height: number): void {
  setState({ docWidth: width, docHeight: height });
}

export function setDocumentName(name: string): void {
  setState({ documentName: name, saveStatus: 'dirty' });
}

export function setSaveStatus(status: SaveStatus): void {
  setState('saveStatus', status);
}

export function setActiveColorDepth(depth: ColorDepth | null): void {
  setState('activeColorDepth', depth);
}

export function setActiveColorSpace(space: ColorSpace | null): void {
  setState('activeColorSpace', space);
}

// ── Dispatched layer actions (UI calls these) ──

export const setActiveLayer = (id: string) => handler?.setActiveLayer(id);
export const setLayerProps: DocumentHandler['setLayerProps'] = (id, props) =>
  handler?.setLayerProps(id, props);
export const commitLayerProps: DocumentHandler['commitLayerProps'] = (id, before, after) =>
  handler?.commitLayerProps(id, before, after);
export const addLayer = () => handler?.addLayer();
export const deleteLayer = (id: string) => handler?.deleteLayer(id);
/**
 * Group several layer ops into one undo step. Falls back to running them
 * straight through when no engine is registered, so callers never branch.
 */
export const batchHistory = (fn: () => void): void =>
  handler ? handler.batchHistory(fn) : fn();
export const duplicateLayer = (id: string) => handler?.duplicateLayer(id);
export const moveLayer = (id: string, delta: 1 | -1) => handler?.moveLayer(id, delta);
export const moveNodeTo = (id: string, parentId: string | null, index: number) =>
  handler?.moveNodeTo(id, parentId, index);
export const moveNodesTo = (ids: string[], parentId: string | null, index: number) =>
  handler?.moveNodesTo(ids, parentId, index);
export const mergeDown = (id: string) => handler?.mergeDown(id);
export const clearLayer = (id: string) => handler?.clearLayer(id);
export const fillBackground = (hex: string): boolean => handler?.fillBackground(hex) ?? false;
export const groupLayer = (id: string) => handler?.groupLayer(id);
export const groupLayers = (ids: string[]) => handler?.groupLayers(ids);
export const ungroupLayer = (id: string) => handler?.ungroupLayer(id);
export const toggleClipped = (id: string) => handler?.toggleClipped(id);
export const setGroupCollapsed = (id: string, collapsed: boolean) =>
  handler?.setGroupCollapsed(id, collapsed);

/**
 * Set (or clear, with `null`) a layer's or group's colour label, undoably.
 * `before` is read off the current metadata so a menu pick is one history step.
 */
export function setLayerColor(id: string, color: LayerColor | null): void {
  const meta = findLayerMeta(id);
  if (!meta) return;
  handler?.commitLayerProps(id, { colorLabel: meta.colorLabel ?? null }, { colorLabel: color });
}
export const toggleAlphaLock = (id: string) => handler?.toggleAlphaLock(id);
export const toggleMetallic = (id: string) => handler?.toggleMetallic(id);
export const setLayerMetallic = (id: string, strength: number) => handler?.setLayerMetallic(id, strength);
export const bevelFromAlpha = (id: string, opts?: { depth?: number; softness?: number }) =>
  handler?.bevelFromAlpha(id, opts);
export const clearBevel = (id: string) => handler?.clearBevel(id);
export const hasRelief = (id: string): boolean => handler?.hasRelief(id) ?? false;
export const setDocumentPaper = (paper: { grainId: string; scale?: number; strength: number } | undefined) => handler?.setDocumentPaper(paper);
export const setDocumentDpi = (dpi: number) => handler?.setDocumentDpi(dpi);
export const setNodeAnimMeta = (id: string, meta: NodeAnimMeta) =>
  handler?.setNodeAnimMeta(id, meta);
export const setNodeMotion: DocumentHandler['setNodeMotion'] = (id, motion) => handler?.setNodeMotion(id, motion);
export const commitNodeMotion: DocumentHandler['commitNodeMotion'] = (id, before, after, label) =>
  handler?.commitNodeMotion(id, before, after, label);
export const commitMotionEdit: DocumentHandler['commitMotionEdit'] = (edits, label, holds) =>
  handler?.commitMotionEdit(edits, label, holds);
export const toggleInheritAlpha = (id: string) => handler?.toggleInheritAlpha(id);
export const addMask = (id: string) => handler?.addMask(id);
export const deleteMask = (id: string) => handler?.deleteMask(id);
export const toggleMaskActive = (id: string) => handler?.toggleMaskActive(id);
export const toggleMaskEnabled = (id: string) => handler?.toggleMaskEnabled(id);
export const setLayerLook = (id: string, look: LookPatch) => handler?.setLayerLook(id, look);
export const commitLayerLook = (id: string, before: LookPatch, after: LookPatch) => handler?.commitLayerLook(id, before, after);
export const invertMask = (id: string) => handler?.invertMask(id);
export const maskFromSelection = (id: string) => handler?.maskFromSelection(id);
export const selectFromMask = (id: string, mode?: SelMode) => handler?.selectFromMask(id, mode);
export const selectLayerOpaque = (id: string, mode: SelMode = 'replace') =>
  handler?.selectLayerOpaque(id, mode);
export const layerStraightPixels = (id: string): Uint8ClampedArray | null =>
  handler?.layerStraightPixels(id) ?? null;

/** Find a layer's metadata by id (descends into groups). */
export function findLayerMeta(id: string, layers: LayerMeta[] = state.layers): LayerMeta | null {
  for (const l of layers) {
    if (l.id === id) return l;
    if (l.children) {
      const hit = findLayerMeta(id, l.children);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Why the active layer can't be cleared (a human-readable reason), or null if
 * it can. Shared by the Delete shortcut and the toolbar Clear button so both
 * give the same feedback instead of silently no-opping.
 */
export function activeLayerClearBlock(): string | null {
  const id = state.activeLayerId;
  const meta = id ? findLayerMeta(id) : null;
  if (!meta) return 'No active layer';
  if (meta.kind === 'group') return 'Select a layer to clear, not a group';
  if (meta.locked) return 'Layer is locked';
  if (meta.texts && meta.texts.length > 0) return 'Convert text layer to a paint layer first';
  if (meta.paths) return 'Vector layer: pick shapes with Select Shape (A), then Delete — or convert it to a paint layer to clear pixels';
  return null;
}

/** Toggle the lock flag on a paint layer. */
export function toggleLocked(id: string): void {
  const meta = findLayerMeta(id);
  if (!meta || meta.kind === 'group') return;
  handler?.setLayerProps(id, { locked: !meta.locked });
}
export const layerThumbnail = (id: string, w: number, h: number, mask = false) =>
  handler?.layerThumbnail(id, w, h, mask) ?? null;
export const requestLayerThumbnail = (id: string, w: number, h: number, mask = false) =>
  handler?.requestLayerThumbnail(id, w, h, mask) ?? Promise.resolve(null);
export const compositeToCanvas = (opts?: { surface?: boolean }) =>
  handler?.compositeToCanvas(opts) ?? null;
export const captureBrushTip = (invert: boolean) => handler?.captureBrushTip(invert) ?? null;
export const exportHappyPaint = (): Promise<Blob | null> =>
  handler?.exportHappyPaint() ?? Promise.resolve(null);

/**
 * Write the open document's pending changes to storage and wait for them.
 *
 * Needed by anything that reads a document back OUT of storage while it is
 * open — saving a book encodes every page from IndexedDB, so an unflushed
 * stroke on the current page would simply be absent from the file, with nothing
 * to say so.
 */
export const flushSaves = (): Promise<boolean> => handler?.flushSaves() ?? Promise.resolve(true);
export const fillsReady = (): boolean => handler?.fillsReady() ?? true;
export const setSmartFilters = (id: string, filters: SmartFilter[]): void => handler?.setSmartFilters(id, filters);
export const bakeSmartFilters = (id: string): void => handler?.bakeSmartFilters(id);
export const setLayerStyles = (id: string, styles: LayerStyles | undefined, globalLight?: GlobalLight): void =>
  handler?.setLayerStyles(id, styles, globalLight);
export const previewLayerStyles = (id: string, styles: LayerStyles | undefined): void =>
  handler?.previewLayerStyles(id, styles);
export const cancelLayerStylePreview = (id: string): void => handler?.cancelLayerStylePreview(id);
export const bakeLayerStyles = (id: string): void => handler?.bakeLayerStyles(id);

/**
 * Leaving the open document for another one (round 21: switching files could
 * cut off recent work). The editor awaits this before it touches the stores,
 * so every way of switching — tab, shortcut, closing a tab, the browser's back
 * button — saves first. The spinner on the target tab covers the wait.
 */
export const leaveDocument = (): Promise<boolean> => handler?.leaveDocument() ?? Promise.resolve(true);
export const stayOnDocument = (): void => handler?.stayOnDocument();

export const exportPsd = (): Promise<Blob | null> =>
  handler?.exportPsd() ?? Promise.resolve(null);
export const exportSvg = (): Promise<Blob | null> => handler?.exportSvg() ?? Promise.resolve(null);
export const psdDataBytes = (): Promise<number> => handler?.psdDataBytes() ?? Promise.resolve(0);
export const removePsdData = (): Promise<number> => handler?.removePsdData() ?? Promise.resolve(0);
export const exportPdfNodes = () => handler?.exportPdfNodes() ?? Promise.resolve(null);
export const resizeCanvas = (
  width: number, height: number, dx: number, dy: number,
  extend?: [number, number, number, number] | null,
): void => handler?.resizeCanvas(width, height, dx, dy, extend);
export const scaleImage = (width: number, height: number): void =>
  handler?.scaleImage(width, height);
export const trimToArtwork = (): boolean => handler?.trimToArtwork() ?? false;
export const artworkBounds = (): { x: number; y: number; width: number; height: number } | null =>
  handler?.artworkBounds() ?? null;
export const layerContentBounds = (ids: readonly string[]): { id: string; bounds: DocRect }[] =>
  handler?.layerContentBounds(ids) ?? [];
export const selectionBounds = (): DocRect | null => handler?.selectionBounds() ?? null;
export const alignLayers = (offsets: readonly { id: string; dx: number; dy: number }[]): boolean =>
  handler?.alignLayers(offsets) ?? false;
export const createTextLayer = (spec: TextSpec): string | null =>
  handler?.createTextLayer(spec) ?? null;
export const addTextObject = (id: string, spec: TextSpec): void =>
  handler?.addTextObject(id, spec);
export const updateTextObject = (id: string, index: number, spec: TextSpec): void =>
  handler?.updateTextObject(id, index, spec);
export const removeTextObject = (id: string, index: number): void =>
  handler?.removeTextObject(id, index);
export const textLayerAt = (p: { x: number; y: number }) => handler?.textLayerAt(p) ?? null;
export const rasterizeTextLayer = (id: string): void => handler?.rasterizeTextLayer(id);
export const createPathLayer = (spec: PathSpec, name?: string): string | null =>
  handler?.createPathLayer(spec, name) ?? null;
export const createVectorLayer = (): string | null =>
  requireFeature('vector-layers') ? (handler?.createVectorLayer() ?? null) : null;
export const arrangePathObjects = (id: string, indices: readonly number[], dir: 'front' | 'forward' | 'backward' | 'back', scope?: string | null): number[] | null =>
  handler?.arrangePathObjects(id, indices, dir, scope) ?? null;
/** Group shapes on a vector layer (Ctrl/⌘+G); the grouped shapes' indices. */
export const groupPathObjects = (id: string, indices: readonly number[], scope?: string | null): number[] | null => handler?.groupPathObjects(id, indices, scope) ?? null;
/** Ungroup the groups holding these shapes (Ctrl/⌘+Shift+G). */
export const ungroupPathObjects = (id: string, indices: readonly number[], scope?: string | null): boolean => handler?.ungroupPathObjects(id, indices, scope) ?? false;
/** Clipping mask from the selection (Ctrl/⌘+7): the topmost shape clips the rest. */
export const makeClippingMask = (id: string, indices: readonly number[], scope?: string | null): number[] | null => handler?.makeClippingMask(id, indices, scope) ?? null;
/** Release the clipping masks holding these shapes (Ctrl/⌘+Alt+7). */
export const releaseClippingMask = (id: string, indices: readonly number[], scope?: string | null): boolean => handler?.releaseClippingMask(id, indices, scope) ?? false;
/** Blend (v0.262.0): make one, change its options or spine, release or expand it; one undo step. */
export type BlendOpArg =
  | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<import('../engine/vector/blend').BlendOptions> }
  | { kind: 'options'; group: string; patch: Partial<import('../engine/vector/blend').BlendOptions> }
  | { kind: 'spine'; group: string; index: number }
  | { kind: 'straight' | 'reverse' | 'release' | 'expand'; group: string };
export const blendOp = (id: string, op: BlendOpArg): number[] | null => handler?.blendOp(id, op) ?? null;
/** Repeat (v0.264.0): make one, change its options, release or expand it. */
export type RepeatOpArg =
  | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<import('../engine/vector/repeat').RepeatOptions> }
  | { kind: 'options'; group: string; patch: Partial<import('../engine/vector/repeat').RepeatOptions> }
  | { kind: 'release' | 'expand'; group: string };
export const repeatOp = (id: string, op: RepeatOpArg): number[] | null => handler?.repeatOp(id, op) ?? null;
/** Live Paint (v0.269.0): colour an area (making the group first if asked),
 *  make a group, change its gap, release or expand it. */
export type LivePaintOpArg =
  | { kind: 'paint'; group?: string; make?: { indices: readonly number[]; scope?: string | null }; pt: { x: number; y: number }; fill: import('../engine/stroke/bezier-path').PathFillStyle | null; opacity?: number }
  | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<import('../engine/vector/live-paint').LivePaintOptions> }
  | { kind: 'options'; group: string; patch: Partial<import('../engine/vector/live-paint').LivePaintOptions> }
  | { kind: 'release' | 'expand'; group: string };
export const livePaintOp = (id: string, op: LivePaintOpArg): number[] | null => handler?.livePaintOp(id, op) ?? null;
/** 3D solids (v0.271.0): make one, change its options, release or expand it. */
export type SolidOpArg =
  | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<import('../engine/vector/solid3d').SolidOptions> }
  | { kind: 'options'; group: string; patch: Partial<import('../engine/vector/solid3d').SolidOptions> }
  | { kind: 'release' | 'expand'; group: string };
export const solidOp = (id: string, op: SolidOpArg): number[] | null => handler?.solidOp(id, op) ?? null;
/** Rename a group of shapes (Layers panel). */
export const renameVectorGroup = (id: string, groupId: string, name: string): boolean => handler?.renameVectorGroup(id, groupId, name) ?? false;
/** Move a shape or group in a vector layer's tree (Layers panel drag). */
export const moveVectorNode = (id: string, key: string, target: string, where: 'above' | 'below' | 'inside'): boolean =>
  handler?.moveVectorNode(id, key, target, where) ?? false;
/** Hide / lock one shape (Layers panel). */
export const setShapeFlags = (id: string, shapeId: string, flags: { hidden?: boolean; locked?: boolean }): boolean =>
  handler?.setShapeFlags(id, shapeId, flags) ?? false;
/** Hide / lock a group of shapes (Layers panel). */
export const setVectorGroupFlags = (id: string, groupId: string, flags: { hidden?: boolean; locked?: boolean }): boolean =>
  handler?.setVectorGroupFlags(id, groupId, flags) ?? false;
/** Lay out a grid of panel groups over the page (docs/manga-spec.md P6). */
export const createPanelGrid = (rows: number, cols: number, gutter?: number): string[] =>
  handler?.createPanelGrid(rows, cols, gutter) ?? [];
export const addPathObject = (id: string, spec: PathSpec): void =>
  handler?.addPathObject(id, spec);
export const addPathObjects = (id: string, specs: readonly PathSpec[], tree?: readonly import('../engine/vector/vector-tree').VectorNode[]): void => handler?.addPathObjects(id, specs, tree);
export const setPathObjects = (id: string, specs: readonly PathSpec[]): boolean => handler?.setPathObjects(id, specs) ?? false;
export const replacePathObjects = (id: string, indices: readonly number[], specs: readonly PathSpec[], at: 'front' | 'back'): number[] | null =>
  handler?.replacePathObjects(id, indices, specs, at) ?? null;
export const updatePathObject = (id: string, index: number, spec: PathSpec): void =>
  handler?.updatePathObject(id, index, spec);
export const removePathObject = (id: string, index: number): void =>
  handler?.removePathObject(id, index);
export const rasterizePathLayer = (id: string): void => handler?.rasterizePathLayer(id);
export const beginPathEdit = (id: string): void => handler?.beginPathEdit(id);
export const previewPathObject = (id: string, index: number, spec: PathSpec): void =>
  handler?.previewPathObject(id, index, spec);
/** Several objects' drag preview in one render (v0.228.9). */
export const previewPathObjects = (id: string, changes: ReadonlyMap<number, PathSpec>): void =>
  handler?.previewPathObjects(id, changes);
export const commitPathEdit = (id: string, index: number | readonly number[]): void => handler?.commitPathEdit(id, index);
export const cancelPathEdit = (id: string): void => handler?.cancelPathEdit(id);
export const stampVisible = (): string | null => handler?.stampVisible() ?? null;
export const flattenImage = (): string | null => handler?.flattenImage() ?? null;
export const createAdjustmentLayer = (kind: AdjustmentKind): string | null =>
  handler?.createAdjustmentLayer(kind) ?? null;
export const createFillLayer = (kind: AdjustmentKind, params?: AdjustmentParams): string | null =>
  handler?.createFillLayer(kind, params) ?? null;
export const settleAdjustmentParams = (id: string, params: AdjustmentParams): void =>
  handler?.settleAdjustmentParams(id, params);
export const previewAdjustmentParams = (id: string, params: AdjustmentParams): void =>
  handler?.previewAdjustmentParams(id, params);
export const commitAdjustmentParams = (
  id: string,
  before: AdjustmentParams,
  after: AdjustmentParams,
): void => handler?.commitAdjustmentParams(id, before, after);

export function setTransformPending(pending: boolean): void {
  setState('transformPending', pending);
  if (!pending) setState({ distortMode: false, warpMode: false }); // session end exits distort/warp
}

export function setDistortMode(on: boolean): void {
  setState({ distortMode: on, warpMode: on ? false : state.warpMode });
}

export function setWarpMode(on: boolean): void {
  setState({ warpMode: on, distortMode: on ? false : state.distortMode });
}

export const transformRotate = (d: number) => handler?.transformRotate(d);
export const transformScale = (f: number) => handler?.transformScale(f);
export const transformFlip = (axis: 'x' | 'y') => handler?.transformFlip(axis);
export const transformApply = () => handler?.transformApply();
export const transformSetFields = (patch: Partial<TransformFields>, lockAspect: boolean): boolean =>
  handler?.transformSetFields(patch, lockAspect) ?? false;

/**
 * The live transform box as the Transform panel shows it (X/Y/W/H/angle), or
 * null with no affine session open (none, or Distort/Warp, which have no such
 * numbers). Published by the canvas on every change to the box — a signal,
 * not store state: it is a handful of numbers replaced wholesale per frame.
 */
const [transformFieldsSig, setTransformFieldsSig] = createSignal<TransformFields | null>(null);
export const transformFields = transformFieldsSig;
export const publishTransformFields = (f: TransformFields | null): void => {
  setTransformFieldsSig(f);
};
export const transformCancel = () => handler?.transformCancel();
