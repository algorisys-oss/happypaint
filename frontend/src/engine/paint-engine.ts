import { primeFloatReads, readFloat, readsHalf, widenHalf } from './renderer/float-read';
import { cloneMotion, reframeMotion, sanitizeMotion, type AnimMotion, type MotionAt, type MotionEdit } from './anim/motion';
import { beforeMotion, motionChain } from './anim/motion-tree';
import { carryGroupPivots, movedAbout, poseShapes, sanitizeShapeMotions, shapeMotionOf, shapeMotions, splitShapeId, withShapeMotion, type PoseCache } from './anim/shape-pose';
import { nextNumberedName } from './layer-names';
import { closeGapsRegion } from './fill/close-gaps';
import { acquireBuffer, disposeGpuPool, releaseBuffer, resetGpuPool } from './renderer/gpu-pool';
import { gpuProfile, wantsCanvasAntialias } from './renderer/gpu-profile';
import { createGl, releaseGl } from './renderer/gl-contexts';
import { glStep } from './renderer/gl-trail';
import { cleanPressure, pressureAt } from './vector/blob-brush';
import { sanitizeArtboards, scaleArtboards, shiftArtboards, type Artboard } from './artboards';
import { mergeLibrary, sanitizeSymbolLibrary, type SymbolDef } from './vector/symbol-library';
import { canMergeAsVectors, mergeVectorSpecs, type MergePlan } from './vector/merge-vectors';
import { sanitizeSwatches, type GlobalSwatch } from './vector/global-swatches';
import { sanitizeArtList, type StrokeArt } from './vector/art-brush';
import { geometryOf } from './vector/live-corners';
import { previewConnectors, settleConnectors } from './vector/connectors';
import { blendOf, DEFAULT_BLEND, expandBlend, releaseBlend, settleBlends, type BlendOptions } from './vector/blend';
import { DEFAULT_REPEAT, expandRepeat, releaseRepeat, repeatOf, settleRepeats, sourceBox, withRepeatFrame, type RepeatOptions } from './vector/repeat';
import { expandLivePaint, livePaintOf, makeLivePaint, paintLiveFace, releaseLivePaint, settleLivePaint, type LivePaintOptions } from './vector/live-paint';
import { expandSolid, makeSolid, releaseSolid, settleSolids, solidOf, type SolidOptions } from './vector/solid3d';
import { blendIfIsOff, lookMetaOf, type LookNodeMeta } from './look-meta';
import { cloneVectorMask, transformVectorMask, vectorMaskActive, vectorMaskFromPathSpecs, type VectorMaskSpec } from './vector-mask';
import type { BlendIf, Knockout } from './look-meta';
import { patchCoverage, patchSwatch } from './brush/mixer-patch';
import { animMetaOf, MAX_HOLD } from './animation-meta';
import { replayBrush } from './recording/replay-brush';
import { saveMustRush, yieldToMain } from './save-yield';
import { sameTree, snapshotTree, type SnapNode } from './tree-snapshot';
import { BrushEngine } from './brush/brush-engine';
import type { SymmetryTransform } from './brush/brush-engine';
import { applyTransform } from './brush/symmetry';
import type { BrushSettings } from './brush/brush-presets';
import { BRUSH_PRESETS, getPreset, getPresetAsBefore, withoutTaper } from './brush/brush-presets';
import { customAssetIds, freezeStroke, snapshotBrush, strokeBrush, type BrushResolver } from './stroke/path-brush';
import { customTipData, isBuiltinTip } from './brush/brush-tips';
import { tipAngleRadOf, tipRoundnessOf } from './brush/tip-form';
import { pigmentOpacity } from './brush/paint-medium';
import { pigmentModelOf, type PigmentModel } from './color/pigment-model';
import { addModelOf, type AddModel } from './color/add-model';
import { SmudgeRenderer } from './brush/smudge-renderer';
import { SettleRenderer, type SettleFx } from './wet/settle-renderer';
import { WetRenderer, WetClock, SIM_DT_MS, type WashBand, type WetDab, type WetTip } from './wet/wet-renderer';
import { shrinkWetBounds } from './wet/wet-extent';
import { washField } from './wet/wash-field';
import { dryBrush, dryGrainThreshold, wetDabAmounts, wetDabRotation, wetReservoir, type WetTipForm } from './wet/wet-dab';
import { HeightRenderer, type HeightDab, type HeightSnapshot } from './wet/height-renderer';
import { randomSizeFactor, scatterOffset, type SmudgeMotion } from './brush/smudge-motion';
import { gaussian, mulberry32 } from './util/rng';
import { bevelFieldFromAlpha, DEFAULT_BEVEL, type BevelOptions } from './wet/bevel-field';
import { encodeHeightPng } from './wet/height-codec';
import type { AdjustmentKind, AdjustmentParams } from './adjustments/adjustment-renderer';
import { AdjustmentRenderer, defaultParams, isFillKind, isIdentity } from './adjustments/adjustment-renderer';
import type { LiquifyMode } from './liquify/liquify-renderer';
import { LiquifyRenderer } from './liquify/liquify-renderer';
import type { ActiveStrokeState, DocTransform } from './compositor';
import { Compositor, docTransformMatrix, quadHomography, regionKeyOf, regionStageSize, type RegionStage } from './compositor';
import type { PaintDocument } from './document';
import { createDocument, destroyDocument, ENGINE_DEFAULT_DPI, flattenPaintLayers } from './document';
import type { Rgb } from './color/color';
import { hexToRgb01, linearToSrgb, linearToSrgbByte, rgbBytesToHex, rgbToLinear } from './color/color';
import { blendCoverageErase, blendCoverageFill, hardCoverage } from './color/fill-blend';
import type { HistoryEntry, Rect, TileSnapshot } from './history/history';
import { createLayerRegionEntry, createTileSnapshotEntry, History } from './history/history';
import { diffRegionTiles, packTile, TILE_SIZE, tileHash, tileHashSliced, tileIsTransparent, tileKeyToRect, wordHash } from './history/tile-grid';
import { assertAllocated, canvasTextureBytes, FIXED_CANVAS_TARGETS } from './memory-budget';
import { LazyTarget } from './renderer/lazy-target';
import { copyRegion, freeCopy, type RegionCopy } from './history/async-readback';
import { fenceReads, fencePassed, fetchReadNow, freeRead, issueRead, readBytes, waitForCalmGpu, type PendingRead } from './renderer/pixel-pack';
import { createDeferredSnapshot, type DeferredSnapshot } from './history/deferred-snapshot';
import { atlasFor, attachOwnPicture, colorSurface, hasMask, maskSurface, resetAtlas, sparseLayers, type LayerSurface, type PendingPack } from './layer-surface';
import { debugHooks } from './debug-hooks';
import { encodeFloatTile, floatFormatFor, floatToPremul8, halvesToFloat, type FloatTileFormat } from '../storage/tile-float';
import { customGrainData, getGrain, grainTile, isBuiltinGrain, paperLook } from './brush/brush-grain';
import type { BlendMode, Layer, LayerColor, LayerGroup, LayerNode, SmartFilter } from './layer';
import { createGroup, createLayer, destroyLayer, isAdjustmentLayer, isGroup, isPathLayer, isSmartFilterKind, isTextLayer, panelBorderChild } from './layer';
import {
  cloneStyles,
  hasActiveStyles,
  hasStyles,
  sanitizeStyles,
  withGlobalLight,
  type GlobalLight,
  type LayerStyles,
} from './styles/layer-styles';
import {
  boundsOfPoints,
  clampRenderRect,
  croppedToOverflow,
  fadeOverflow,
  insideCanvas,
  mergeOverflows,
  overflowBytes,
  overflowFromRegion,
  overflowToTiles,
  OVERFLOW_TILE,
  reframeOverflow,
  shiftLayerRegion,
  tilesToOverflowPixels,
  unionRects,
  type LayerOverflow,
  type OverflowPixels,
  type StoredOverflow,
  type StoredOverflowTile,
} from './layer-overflow';
import { nodeContains } from './layer-tree';
import { arrangeItems, clipInfo, groupItems, hasGroups, listGroups, lockedShapeIds, makeClipGroup, mapScope, moveNode, patchGroup, reconcileTree, releaseClipGroups, treeOf, ungroupItems, type VectorNode } from './vector/vector-tree';
import { clearObjectSpecs, cloneObjectSpecs, hasObjectSpecs, objectSpecsOf, scaleObjectSpecs, setObjectSpecs, translateObjectSpecs } from './object-specs';
import { coverageToTipMask, TIP_SIZE } from './brush/tip-mask';
import type { TextSpec } from './text/text-renderer';
import { drawTextSpecs, rasterizeTexts, textSpecBounds, textSpecContains, runsPlainText, scaleRunSizes } from './text/text-renderer';
import { sameSubpath, shapeToTextPath } from './text/text-on-path';
import { renderLightning } from './adjustments/lightning';
import { Recorder } from './recording/recorder';
import { installGlErrorAssert } from './renderer/gl-debug';
import type { RecCommand, Recording } from './recording/recorder';

/** Mesh-warp control lattice size (WARP_N × WARP_N draggable points) and the
 *  fine render-grid resolution each redraw subdivides the lattice into. */
const WARP_N = 4;
/** Working textures unused this long are freed (scheduleIdleRelease). Long
 *  enough that a pause between strokes keeps the layer cache, short enough
 *  that a feature used once does not pin a document-sized texture. */
const IDLE_RELEASE_MS = 10_000;
/** iPhone/iPad: most bytes of loaded layers kept dense rather than packed on
 *  load (gpu-profile.ts, v0.253.5). Past it a drawing packs as on desktop:
 *  holding a 50-layer page dense would cost more than the churn it saves. */
const HOLD_DENSE_BYTES = 256 * 1024 * 1024;
/** Longest a save strip waits for a calm GPU before reading anyway. */
const SAVE_CALM_MAX_MS = 3000;
/** Longest an idle tick waits for a calm GPU to settle undo / finish packs. */
const IDLE_CALM_MAX_MS = 1000;
/** Layer surfaces packed into tiles per idle check (packIdleLayers). */
const PACKS_PER_TICK = 4;
/** Stroke snapshots allowed to wait for idle before the oldest settle at once. */
const MAX_PENDING_SNAPSHOTS = 6;
/** ...or once their GPU copies hold more than this. */
const MAX_PENDING_SNAPSHOT_BYTES = 256 * 1024 * 1024;
const WARP_GRID = 12;

/** Normalize legacy singular `text` and current `texts[]` to an array (or undefined). */
/** Deep-clone a path spec / array. Proxy-safe (Solid store proxies break
 *  `structuredClone`, but a `PathSpec` is plain JSON). */
/** Extra px around object bounds for region redraws (antialiasing bleed). */
const REGION_AA = 2;
/** Still time before a region stage re-rasterizes object layers (ms). */
const REGION_SETTLE_MS = 120;
/** Margin drawn (not uploaded) around each region piece (see renderPathRect). */
const REGION_MARGIN = 8;

/**
 * A text object's bounds plus a margin for what layout metrics miss — italic
 * overhangs, accents above the ascent, antialiasing: half the font size, at
 * least 4 px.
 */
function paddedTextBounds(t: TextSpec): Rect | null {
  const b = textSpecBounds(t);
  if (!b) return null;
  const size = Math.max(t.fontSizePx ?? 16, ...(t.runs ?? []).map((r) => r.fontSizePx ?? 0));
  const m = Math.max(4, Math.ceil(size * 0.5));
  return { x: b.x - m, y: b.y - m, width: b.width + 2 * m, height: b.height + 2 * m };
}

/** A clip chain's coverage (v0.240.0): alpha per document pixel, the canvas
 *  it was drawn on, and its texture once a Brush stroke needed one. */
type ClipMask = { canvas: HTMLCanvasElement; alpha: Uint8Array; texture: WebGLTexture | null };

/** A vector layer's shapes and groups (an undo snapshot). */
type PathState = { paths: PathSpec[] | undefined; tree: VectorNode[] | undefined };
/** The shape a linked type-on-a-path move takes along (see `textDrag`). */
type LinkedShapeMove = { layerId: string; index: number; base: PathSpec; before: PathState; moved: boolean };

function clonePaths<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function normalizeTexts(node: { texts?: TextSpec[]; text?: TextSpec }): TextSpec[] | undefined {
  if (node.texts && node.texts.length > 0) return node.texts;
  if (node.text) return [node.text];
  return undefined;
}
import {
  GraphicsLostError,
  applyColorSpace,
  colorFormatOf,
  configureColorFormat,
  createFramebuffer,
  createTexture,
  DEFAULT_COLOR_DEPTH,
  DEFAULT_COLOR_SPACE,
  isFloatColor,
  preciseStrokeFormat,
  type ColorDepth,
  type ColorSpace,
} from './renderer/gl-utils';
import type { SelMode, SelPoint } from './selection/selection';
import { combineCoverage, coverageFromChannel, dilateMask, erodeMask, featherMask, invertCoverage, isFullCoverage, maskHasContent, rasterizePolygon, rasterizePolygonCoverage, rasterizeContoursCoverage, smoothMask } from './selection/selection';
import { decodeMaskRle, encodeMaskRle, resampleMask, shiftMask, type StoredSavedSelection } from './selection/saved-selection';
import { createSmoother } from './stroke/smoothing';
import type { StampPoint } from './stroke/stroke';
import { createStrokeSampler } from './stroke/stroke';
import type { PathSpec, Subpath } from './stroke/bezier-path';
import { clonePanelMeta, panelMetaOf, type PanelSpec } from './panel/panel-meta';
import { labelMetaOf } from './label-meta';
import { mappedSigOf, psdMetaOf, type PsdLayerRaw } from './psd-meta';
import { clipLayerCount, fitMaskToSize, type ClipNode, type NodeClip } from './node-clip';
import { PanelRenderer } from './panel/panel-renderer';
import { panelBorderOutline, pointInPolygon, polygonArea, rectOutline, ringClearsPolygon, splitPolygonByLine } from './panel/panel-geometry';

/** Name marking the derived border layer, so it can be found and rebuilt. */
const PANEL_BORDER_LAYER = 'Panel borders';
/** A panel's own border layer (v0.256.4), inside its group. */
const PANEL_BORDER_CHILD = 'Border';
import { affinePathSpec, flattenSubpath, pathAreaContours, pathSpecsBounds, type Affine } from './stroke/bezier-path';
import { jumpedShapes } from './vector/connector-jumps';
import { clipLookup, drawFadedSpecs, drawVectorSpecs, fadeRuns, traceSubpaths, isPlainStroke, isVectorSpec, mergeDamage, vectorSpecBounds, type ClipLookup, type FadeLookup, type VectorContext } from './vector/vector-paths';
import { gradientSampler } from './vector/gradient';
import { fieldImage, hasField } from './vector/color-field';
import { hasPattern, sanitizePatternList, type PatternDef } from './vector/pattern-fill';
import { arrangeObjects, replaceObjects, type ArrangeDir } from './vector/object-ops';
import { screenToDocument, type Size, type ViewportState } from '../utils/coords';
import { lodFactor, partialComposite, treeAllowsLod, type StageFrame } from './partial-composite';
import { legacyStops, type GradientShape, type ResolvedStop } from '../utils/gradient';

export type { DocTransform };

/**
 * PaintEngine — owns the WebGL context and composes the engine modules
 * (document, compositor, brush engine). Framework-agnostic: the UI calls into
 * it imperatively and never touches GL state directly.
 */

/** A decoded saved node, ready for GPU upload (children ⇒ group). */
/** One stored 256² tile of a layer: grid key (packTile), content hash (save
 *  cache + file dedup) and the tile's encoded pixels in `png`: a straight-alpha
 *  8-bit PNG, or — when `fmt` is set — the exact float samples of a 16/32-bit
 *  drawing (storage/tile-float.ts, review F07). */
export interface TilePng {
  key: number;
  hash: string;
  png: Blob;
  /** Present ⇒ `png` holds a float tile (tile-float.ts), not a PNG. */
  fmt?: FloatTileFormat;
}

/** A look edit: a value sets it, its neutral value (1 / 0 / null) clears it. */
export type LookPatch = {
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: LookNodeMeta['blendIf'] | null;
  vectorMask?: LookNodeMeta['vectorMask'] | null;
  knockout?: Knockout | null;
};

export interface InitialNode {
  psd?: PsdLayerRaw;
  /** Preserved on load when present (replay needs ids to match the command log). */
  id?: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: Layer['blendMode'];
  clipped?: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  metallic?: number;
  inheritAlpha?: boolean;
  holdFrames?: number;
  /** Exposure-sheet fields (docs/animation-tracks-spec.md): a group with
   *  `animTrack` is a TRACK whose children are its sheets; `animStart` pins a
   *  sheet to a column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
  /** Organisational metadata (engine/label-meta.ts); absent on older saves. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  collapsed?: boolean;
  bitmap?: ImageBitmap;
  /** Tiled source of `bitmap` (v0.134.4+ stores): primes the engine's tile
   *  save-cache so the first autosave after open re-encodes nothing. */
  tilePrime?: TilePng[];
  /** Tiled source of `maskBitmap` (v0.134.5+): primes the mask save-cache. */
  maskTilePrime?: TilePng[];
  /** Float tiles (review F07): exact premultiplied scene-linear samples per
   *  grid key, uploaded over `bitmap` (which holds any 8-bit tiles). */
  floatTiles?: Array<{ key: number; pixels: Float32Array | Uint16Array }>;
  /** Non-destructive mask bitmap (grayscale coverage); rebuilt into the mask FBO. */
  maskBitmap?: ImageBitmap;
  /** The colour as per-tile bitmaps (256² tile keys) instead of `bitmap`:
   *  opening holds only painted tiles, never a full-canvas image (v0.215.11). */
  bitmapTiles?: Array<{ key: number; bitmap: ImageBitmap }>;
  /** The mask as per-tile bitmaps instead of `maskBitmap`. */
  maskBitmapTiles?: Array<{ key: number; bitmap: ImageBitmap }>;
  /** Mask effect on/off without deleting it. Absent/true = enabled, matching the
   *  compositor's `maskEnabled !== false`, so only a deliberately disabled mask
   *  needs storing. Additive — an older reader ignores the key. */
  maskEnabled?: boolean;
  /** Impasto relief height field, decoded to its R channel (length w·h); rebuilt
   *  into the HeightRenderer so thick-paint lighting survives reload. */
  heightField?: Float32Array;
  /** Off-canvas pixels (round 22): the doc rect plus either one decoded image
   *  of it (`bitmap` / float `pixels`, files up to v0.241.28) or its decoded
   *  256² tiles (R7). `stored` (the tiled form) primes the save cache so an
   *  untouched overflow is never re-encoded. */
  overflow?: {
    rect: Rect;
    bitmap?: ImageBitmap;
    pixels?: Float32Array | Uint16Array;
    tiles?: Array<{ x: number; y: number; bitmap?: ImageBitmap; pixels?: Float32Array | Uint16Array }>;
    stored?: StoredOverflowTile[];
    fmt?: FloatTileFormat;
  };
  /** Present ⇒ rebuild as a text (vector/object) layer. */
  texts?: TextSpec[];
  /** @deprecated legacy single-text field; readers lift it into `texts`. */
  text?: TextSpec;
  /** Present & non-empty ⇒ a vector path (object) layer. */
  paths?: PathSpec[];
  vectorTree?: VectorNode[];
  /** Present ⇒ rebuild as a non-destructive adjustment layer. */
  adjustmentKind?: AdjustmentKind;
  adjustmentParams?: AdjustmentParams;
  /** Smart filter stack (paint layers). */
  filters?: SmartFilter[];
  /** Layer styles (round 26). */
  styles?: LayerStyles;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from the outline and never stored — only the recipe travels. */
  panel?: PanelSpec;
  children?: InitialNode[];
}

/**
 * How much of the paper's strength bites a *dry* stamp (v0.153.0).
 *
 * The paper's 0..1 is tuned for the wet sim, where 0.85 (Rough) is a sane
 * absorption/granulation figure. Fed raw into the stamp shader's tooth cutoff
 * — which is a *coverage* threshold, a far blunter instrument — it shreds a
 * pencil line into confetti. This fraction lands it where Rough visibly breaks
 * a stroke while Fine grain only whispers, and it stacks under the brush's own
 * grain rather than replacing it.
 */
const DRY_PAPER_SCALE = 0.55;

/** Document paper (textured-paper wet sim, v0.135.1): a grain pattern the
 *  LIVE watercolor interacts with — absorption, diffusion drag, granulation.
 *  Doc metadata, persisted; smooth (undefined) leaves the sim untouched. */
export interface PaperSettings {
  grainId: string;
  /** Tile scale (1 = the grain's native tile size). */
  scale?: number;
  /** Effect strength 0..1. */
  strength: number;
}

export interface PaintEngineOptions {
  /** The document these pixels belong to. The engine keeps it so the save path
   *  can address the record it actually holds, rather than a prop that may have
   *  moved on — see `PaintEngine.documentId`. */
  documentId?: string;
  docWidth: number;
  docHeight: number;
  /** Print resolution (px per inch). The engine needs it for anything sized in
   *  real-world units rather than pixels — screentone LPI, whose cell is
   *  `dpi / lpi` doc px. Omitted ⇒ DEFAULT_DPI. */
  dpi?: number;
  /** Document bit depth (Krita-style). Omitted ⇒ DEFAULT_COLOR_DEPTH. */
  colorDepth?: ColorDepth;
  /** Memory the undo/redo stacks may keep. Omitted ⇒ HISTORY_MEMORY_BUDGET;
   *  the app passes `deviceHistoryBudget()` (smaller on iPad/iPhone). */
  historyBudgetBytes?: number;
  /** Document display colour space. Omitted ⇒ DEFAULT_COLOR_SPACE (sRGB). */
  colorSpace?: ColorSpace;
  /** Restore a saved document; omitted/empty = fresh default layers. */
  initialLayers?: InitialNode[];
  /** Whether a text font (its CSS family string) is missing here (R5 fonts,
   *  state/drawing-fonts.ts). A text layer using one keeps its stored pixels:
   *  it is never redrawn, edited or transformed. Omitted ⇒ never missing. */
  fontMissing?: (family: string) => boolean;
  /** Told when an edit or transform was refused for a missing font. */
  onMissingFont?: (family: string, layerId: string) => void;
  /** A hidden engine that renders a stored drawing and is disposed (a book
   *  page's picture, storage/drawing-picture.ts): it doesn't become the
   *  debug hooks' live engine, which stays the editor's. */
  offscreen?: boolean;
  /** Background layer fill for a fresh document: RGBA 0..1, or null for no
   *  Background layer (transparent). Undefined = white. Ignored when
   *  initialLayers restores an existing document. */
  background?: [number, number, number, number] | null;
  /** Document paper for the wet sim (undefined = smooth). */
  paper?: PaperSettings;
  /** Live-watercolour physics generation the drawing was made with (v0.199.0;
   *  2 = paper absorbs). A version stamp only: every drawing paints with the
   *  current physics (decided 2026-10-09, nothing to preserve). */
  wetModel?: number;
  /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
  pigmentModel?: number;
  /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
  addModel?: number;
  /** Called when the engine needs the UI to schedule a redraw. */
  onNeedsRender?: () => void;
  /** Called whenever undo/redo availability (or what history holds) changes. */
  onHistoryChange?: (canUndo: boolean, canRedo: boolean, stats: HistoryStats) => void;
  /** Called whenever the layer stack (metadata) changes. */
  onLayersChanged?: (layers: LayerMeta[], activeLayerId: string | null) => void;
  /**
   * Called when layer METADATA changed and no pixel did — a rename, a lock, a
   * colour label, a group collapse. Separate from `onContentChanged` on
   * purpose: that one re-renders every thumbnail, which during an opacity-slider
   * drag would mean a GPU readback per row per frame. This just says "the
   * document differs from what is on disk", so the host can schedule a save.
   */
  onMetaChanged?: () => void;
  /** Called whenever layer pixel content changes (thumbnails refresh). */
  onContentChanged?: () => void;
  /**
   * Called after the WebGL context was lost and restored. Reinitialize() has
   * already rebuilt the GL objects but with a BLANK document — the GPU wiped
   * every texture — so the host should reload the document's pixels (e.g. from
   * the IndexedDB autosave) via `loadLayers`, or the artwork is gone.
   */
  onContextRestored?: () => void;
  /** Called whenever a committed selection appears or is cleared. */
  onSelectionChanged?: (hasSelection: boolean) => void;
  /** Called when the document's saved selections change (v0.194.0). */
  onSavedSelectionsChanged?: (list: { id: string; name: string }[]) => void;
  /** Called when the document's symbol library changes (v0.228.7). */
  onSymbolsChanged?: (lib: SymbolDef[]) => void;
  /** The drawing's global swatches changed (v0.245.0). */
  onSwatchesChanged?: (lib: GlobalSwatch[]) => void;
  /** The drawing's art, scatter and pattern brushes changed (v0.265.0). */
  onArtBrushesChanged?: (lib: StrokeArt[]) => void;
  /** The drawing's fill patterns changed (v0.266.0). */
  onFillPatternsChanged?: (lib: PatternDef[]) => void;
  /** Called when the document's artboards change (v0.228.0). */
  onArtboardsChanged?: (boards: Artboard[]) => void;
  /**
   * May `adding` more layers be added to a drawing that has `current`? Asked
   * before every operation that makes layers (state/features.ts sets the
   * layer limit without a licence). Absent = always.
   */
  canAddLayers?: (adding: number, current: number) => boolean;
  /**
   * The canvas is being reframed: document point p becomes
   * `(p.x·sx + dx, p.y·sy + dy)` (Canvas Size / Crop shift, Image Size
   * scales). Host-held document-space state (the guide lines) returns how to
   * move itself; the engine runs it inside the same undo step.
   */
  onReframe?: (sx: number, sy: number, dx: number, dy: number) => { forward(): void; backward(): void } | void;
  /** Called when the document's pixel dimensions change (canvas resize). */
  onDocSizeChanged?: (width: number, height: number) => void;
}

/** Where a node sits in the layer tree (groups nest — `parent` may be deep). */
interface NodeLoc {
  node: LayerNode;
  container: LayerNode[];
  index: number;
  parent: LayerGroup | null;
}

/** Plain node metadata snapshot for the UI (no GPU resources). */
/** The plain smudge tool's brush shape (see `beginSmudge`). */
/**
 * A live wet stroke's tip, as plain data (it is recorded for replay): the
 * brush's tip id, static Roundness / Angle, rotation source and tilt strength
 * — the same knobs the dry stamp turns its nib with.
 */
/** Wash fill settings (Fill tool, Wash mode; v0.198.0). */
export interface WashFillOptions {
  /** Colour match 0..1 and grow (px), as the Fill tool. */
  tolerance: number;
  grow?: number;
  /** Close openings up to this many px in the lines (Close gaps). */
  gap?: number;
  /** Match the visible picture rather than the active layer. */
  sampleAll?: boolean;
  /** Wetness 0..1, pigment (alpha of one coat at the tap) 0..1. */
  water: number;
  pigment: number;
  /** 0 = flat wash; 1 = graded to nothing at the far side. */
  grade: number;
  /** Feather inside the region's edge (px). */
  soft: number;
  /** Front speed (px per sim step). */
  speed: number;
}

/** px the wash front starts before the tap / runs past the far edge, so its
 *  24-px ramp and 6-px paper jitter cover everything. */
const WASH_MARGIN = 32;

export interface WetStrokeTip {
  tipId: string;
  roundness?: number;
  angleDeg?: number;
  rotation?: { source?: string; offset?: number };
  tiltStrength?: number;
}

export interface SmudgeDab {
  /** Brush hardness 0..0.98 — the smear's edge for auto (round/square) tips. */
  hardness: number;
  /** Brush tip id; an image tip shapes (textures) each smudge dab. */
  tipId?: string;
  /** Pressure → smear size depth 0..1. */
  sizePressure?: number;
  /** Pressure → smear strength depth 0..1. */
  flowPressure?: number;
  /** Dab spacing as a fraction of size (the brush's own; capped at the classic
   *  0.25). Dense spacing is what drags a bristle tip into streaks and keeps a
   *  hard edge from beading into a chain of circles. */
  spacing?: number;
}

/** What undo history currently holds (Settings → History readout). */
export interface HistoryStats {
  steps: number;
  bytes: number;
  /** The memory budget, not the step setting, has dropped older steps. */
  memoryLimited: boolean;
  /** Step names, oldest first (`History.labels`): the Undo History panel. */
  labels?: { undo: string[]; redo: string[] };
}

export interface LayerMeta {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: Layer['blendMode'];
  kind: 'layer' | 'group';
  clipped: boolean;
  /** Pixel edits blocked (paint layers only; always false for groups). */
  locked: boolean;
  /** Alpha/transparency lock (paint layers only; always false for groups). */
  alphaLock: boolean;
  /** Inherit alpha — clip to the composite below (paint layers only). */
  inheritAlpha: boolean;
  /** Metallic paint strength (0/undefined = off; paint layers only). */
  metallic?: number;
  /** True ⇒ the layer has a non-destructive mask. */
  hasMask: boolean;
  /** True ⇒ painting/erasing targets the mask, not the layer colour. */
  maskActive: boolean;
  /** False ⇒ the mask is disabled (kept but not applied). */
  maskEnabled: boolean;
  /** Present for groups (bottom-to-top, like the engine). */
  holdFrames?: number;
  /** Exposure-sheet fields (docs/animation-tracks-spec.md): a group with
   *  `animTrack` is a TRACK whose children are its sheets; `animStart` pins a
   *  sheet to a column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from the outline and never stored — only the recipe travels. */
  panel?: PanelSpec;
  /** Organisational colour label (engine/label-meta.ts); absent = none. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  /** Groups only: children hidden in the panel. View state, but persisted. */
  collapsed?: boolean;
  children?: LayerMeta[];
  /** Present & non-empty ⇒ a text (vector/object) layer; the editable objects. */
  texts?: TextSpec[];
  /** A text layer whose font is missing here: that font's family string (R5). */
  missingFont?: string;
  /** Present & non-empty ⇒ a vector path (object) layer; the editable paths. */
  paths?: PathSpec[];
  vectorTree?: VectorNode[];
  /** The keyframed motion of its shapes and groups of shapes, by id (A1
   *  slice 7); absent when none moves. A copy, as `animMotion` is. */
  shapeMotion?: Record<string, AnimMotion>;
  /** Present ⇒ a non-destructive adjustment layer of this kind. */
  adjustmentKind?: AdjustmentKind;
  /** The adjustment layer's current parameters (re-editable). */
  adjustmentParams?: AdjustmentParams;
  /** Smart filter stack (round 21). */
  filters?: SmartFilter[];
  /** Layer styles (round 26). */
  styles?: LayerStyles;
}

/** Serialized node for persistence (children ⇒ group, png ⇒ paint layer). */
export interface SerializedNode {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: Layer['blendMode'];
  clipped?: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  metallic?: number;
  inheritAlpha?: boolean;
  holdFrames?: number;
  /** Exposure-sheet fields (docs/animation-tracks-spec.md): a group with
   *  `animTrack` is a TRACK whose children are its sheets; `animStart` pins a
   *  sheet to a column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
  /** @deprecated pre-tiling full-canvas PNG; new saves write `tiles` instead. */
  png?: Blob;
  /** Layer pixels as non-empty 256² tiles (v0.134.4+; [] = blank layer). */
  tiles?: TilePng[];
  /** @deprecated pre-v0.134.5 full-canvas mask PNG; new saves write maskTiles. */
  maskPng?: Blob;
  /** Mask effect on/off without deleting it. Absent/true = enabled, matching the
   *  compositor's `maskEnabled !== false`, so only a deliberately disabled mask
   *  needs storing. Additive — an older reader ignores the key. */
  maskEnabled?: boolean;
  /** Mask coverage as 256² tiles (v0.134.5+; ALL tiles present — see layerTiles). */
  maskTiles?: TilePng[];
  /** @deprecated pre-v0.208.0 relief: the whole field as one full-canvas PNG
   *  (R packed 16-bit). Still read; saves write `heightTiles`. */
  heightPng?: Blob;
  /** Impasto relief as 256² tiles (v0.208.0+, review F14): R packed 16-bit
   *  into one PNG per tile that has any relief. Absent ⇒ no relief. */
  heightTiles?: TilePng[];
  /** Off-canvas pixels (round 22); absent = none. */
  overflow?: StoredOverflow;
  /** Present ⇒ text (vector/object) layer (keeps it re-editable after reload). */
  texts?: TextSpec[];
  /** @deprecated legacy single-text field; readers lift it into `texts`. */
  text?: TextSpec;
  /** Present & non-empty ⇒ a vector path (object) layer. */
  paths?: PathSpec[];
  vectorTree?: VectorNode[];
  /** Present ⇒ non-destructive adjustment layer (carries no pixels). */
  adjustmentKind?: AdjustmentKind;
  adjustmentParams?: AdjustmentParams;
  /** Smart filter stack (paint layers). */
  filters?: SmartFilter[];
  /** Layer styles (round 26). */
  styles?: LayerStyles;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from the outline and never stored — only the recipe travels. */
  panel?: PanelSpec;
  /** Organisational metadata (engine/label-meta.ts): colour label (both kinds),
   *  collapsed (groups). Additive keys — an older reader ignores them. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  collapsed?: boolean;
  children?: SerializedNode[];
}

/**
 * Node data for the native .happypaint file: like SerializedNode but each paint
 * layer is cropped to its non-transparent bounding box (`bbox`), and fully
 * empty layers carry no pixels at all. This is the file format's main size win.
 */
export interface FileLayerData {
  /** Imported from a PSD (psd-meta.ts); `psdPixelsUnchanged` / `psdMaskUnchanged`
   *  are set by serializeLayersForFile for the PSD writer. */
  psd?: PsdLayerRaw;
  psdPixelsUnchanged?: boolean;
  psdMaskUnchanged?: boolean;
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: Layer['blendMode'];
  clipped?: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  metallic?: number;
  inheritAlpha?: boolean;
  /** Content bounds in doc px; omitted for groups and empty layers. */
  bbox?: { x: number; y: number; width: number; height: number };
  /** Cropped PNG (straight alpha); omitted for groups and empty layers. */
  png?: Blob;
  holdFrames?: number;
  /** Exposure-sheet fields (docs/animation-tracks-spec.md): a group with
   *  `animTrack` is a TRACK whose children are its sheets; `animStart` pins a
   *  sheet to a column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
  /** Tiled pixels (serializeLayersTiled, file format v7); bbox/png absent. */
  tiles?: TilePng[];
  /** Tiled mask coverage (v8+, serializeLayersTiled); maskPng absent then. */
  maskTiles?: TilePng[];
  /** Mask effect on/off without deleting it. Absent/true = enabled, matching the
   *  compositor's `maskEnabled !== false`, so only a deliberately disabled mask
   *  needs storing. Additive — an older reader ignores the key. */
  maskEnabled?: boolean;
  /** Non-destructive mask as a full-canvas PNG (grayscale); absent = none. */
  maskPng?: Blob;
  /** Impasto relief height field (file v9+): R channel packed 16-bit into a
   *  full-canvas PNG; absent = no relief. Recordings still write this form. */
  heightPng?: Blob;
  /** Impasto relief as 256² tiles (file v11+); replaces `heightPng` on save. */
  heightTiles?: TilePng[];
  /** Off-canvas pixels (round 22; additive key); absent = none. */
  overflow?: StoredOverflow;
  /** Present ⇒ text (vector/object) layer. */
  texts?: TextSpec[];
  /** @deprecated legacy single-text field; readers lift it into `texts`. */
  text?: TextSpec;
  /** Present & non-empty ⇒ a vector path (object) layer. */
  paths?: PathSpec[];
  vectorTree?: VectorNode[];
  /** Present ⇒ non-destructive adjustment layer (carries no pixels). */
  adjustmentKind?: AdjustmentKind;
  adjustmentParams?: AdjustmentParams;
  /** Smart filter stack (paint layers). */
  filters?: SmartFilter[];
  /** Layer styles (round 26). */
  styles?: LayerStyles;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from the outline and never stored — only the recipe travels. */
  panel?: PanelSpec;
  /** Organisational metadata (engine/label-meta.ts): colour label (both kinds),
   *  collapsed (groups). Additive keys — an older reader ignores them. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  collapsed?: boolean;
  children?: FileLayerData[];
}

/** Whether a transform mirrors the layer (Flip H/V is a negative axis scale). */
/** Brush seed for a path stroke saved before paths carried their own (round 21). */
const PATH_DEFAULT_SEED = 0x5eed;

/** A DocTransform (about the document centre) as an affine map. */
export function docTransformAffine(t: DocTransform, w: number, h: number): Affine {
  const sx = t.scale;
  const sy = t.scaleY ?? t.scale;
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  const cx = w / 2;
  const cy = h / 2;
  return { a, b, c, d, e: cx + t.dx - (a * cx + c * cy), f: cy + t.dy - (b * cx + d * cy) };
}

/** True when a layer's paths are exactly this one frame spec: its geometry
 *  and stroke. The `id` a loaded vector object is given does not count. */
function sameBorderPaths(paths: PathSpec[] | undefined, spec: PathSpec): boolean {
  if (paths?.length !== 1) return false;
  return JSON.stringify(paths[0].subpaths) === JSON.stringify(spec.subpaths)
    && JSON.stringify(paths[0].stroke) === JSON.stringify(spec.stroke);
}

/** The bounding box of a panel outline, in doc px. */
function outlineRect(pts: { x: number; y: number }[]): Rect {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  return { x, y, width: Math.ceil(Math.max(...xs)) - x, height: Math.ceil(Math.max(...ys)) - y };
}

function isMirrored(t: DocTransform): boolean {
  return t.scale < 0 || (t.scaleY ?? t.scale) < 0;
}

/** Wet-paint reservoir tuning. */
const WET_LOAD_CAPACITY = 120; // dabs-worth of paint at full load
const WET_LOAD_FADE = 24; // dabs over which deposit ramps down as paint runs out
const WET_CONTAM_RATE = 0.18; // per-dab reservoir→canvas colour drift (× wetness × mix)
/** Brush-motion drag: paint under the brush is displaced along the stroke by
 *  batch-path-length × FRAC px per batch (clamped to MAX), and the sim's
 *  velocity field gets a matching impulse (clamped to V_MAX in the shader).
 *  Batches arrive at pointer-frame cadence, so a slow stroke barely churns
 *  the paint and a fast one visibly shoves it. Geometry-only —
 *  replay-deterministic. */
const WET_DRAG_FRAC = 0.6;
const WET_DRAG_MAX = 10; // px per batch
/**
 * The furthest one wet-sim step moves anything, per axis: velocity advects up
 * to V_MAX = 2 px and the 8-tap ring reads 2 px around the advected origin.
 * The session rect grows by this every step.
 */
const WET_STEP_REACH = 4;
/** Steps between wet-extent measurements (≈ 0.2 s at SIM_DT 16 ms). Short,
 *  because until the first one lands the rect — and so the undo rect that
 *  Dry reads back — grows WET_STEP_REACH a side per step. */
const WET_MEASURE_STEPS = 12;

/** A doc-sized GPU copy of a layer (see PaintEngine.snapshotLayer). */
interface LayerSnapshot {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  w: number;
  h: number;
}

/** Grow box `a` in place to also cover `b`. */
function grow(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
): void {
  a.minX = Math.min(a.minX, b.minX);
  a.minY = Math.min(a.minY, b.minY);
  a.maxX = Math.max(a.maxX, b.maxX);
  a.maxY = Math.max(a.maxY, b.maxY);
}

/**
 * One layer inside a transform session. The gesture is shared (see
 * `transformState`); everything that is per-layer — the lifted pixels, the
 * pre-transform snapshot, the impasto field — lives here, so moving several
 * layers at once is the same code path run over a longer list.
 */
/** Smallest rect covering them all; null for an empty list. */
function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

interface TransformTarget {
  layer: Layer;
  before: Uint8Array | Float32Array;
  /** Content being transformed (whole layer, or just the selected pixels). */
  contentTexture: WebGLTexture;
  contentFramebuffer: WebGLFramebuffer;
  /** Unselected remainder that stays put (null when no selection). */
  restTexture: WebGLTexture | null;
  restFramebuffer: WebGLFramebuffer | null;
  /** True when this layer's impasto height field is moving in lock-step with
   *  the pixels (so relief stays glued to the paint). */
  heightContent: boolean;
  /** The impasto height (R channel) before the transform, so the commit can make
   *  the field move undoable. Null = no field / readback unsupported. */
  heightBefore: Float32Array | null;
  /** The layer's off-canvas pixels when the transform started (round 22). */
  overflowBefore: LayerOverflow | null;
  /** Off-canvas pixels that STAY PUT: with a selection only on-canvas pixels are
   *  lifted, so the layer's existing overflow is the rest. Null otherwise. */
  restOverflow: LayerOverflow | null;
  /** When the moving content includes off-canvas pixels: a texture covering
   *  `rect` (canvas ∪ overflow, doc coords) with both. Null = the source is
   *  just `contentTexture`, covering the canvas. */
  source: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; rect: Rect } | null;
}

/**
 * Thrown by a serialization path when the engine can no longer supply real
 * pixels — the GL context is lost, or the engine has been disposed.
 *
 * It exists because the failure it replaces is silent: `readPixels` against a
 * deleted or lost framebuffer returns transparent black rather than erroring,
 * so a save taken in that state writes an **empty document** over the user's
 * artwork. Throwing turns a silent wipe into a caller decision, and the only
 * correct decision is to not write.
 */
export class EnginePixelsUnavailableError extends Error {
  constructor(op: string) {
    super(`${op}: the paint engine cannot read pixels (GL context lost or engine disposed)`);
    this.name = 'EnginePixelsUnavailableError';
  }
}

/**
 * The layer tree changed shape while `serializeLayers` was yielding, so what
 * it read is not one consistent document. Not a failure: the caller saves
 * again shortly (everything is marked dirty for that save).
 */
export class EngineSaveStaleError extends Error {
  constructor() {
    super('serializeLayers: the layer tree changed during the save');
    this.name = 'EngineSaveStaleError';
  }
}

/**
 * A deep, plain copy of adjustment params. Params arrive from the UI and can
 * carry Solid store proxies in nested arrays (stops, curve points, pins);
 * IndexedDB's structured clone rejects a proxy (DataCloneError) on autosave,
 * and a shallow `{...p}` would also let a later UI edit reach into history.
 */
function plainParams(p: AdjustmentParams): AdjustmentParams {
  return JSON.parse(JSON.stringify(p ?? {})) as AdjustmentParams;
}

/**
 * A deep copy of text specs for an undo entry. JSON, not `structuredClone`: a
 * spec built from the Text panel's store carries Solid proxies (its balloon,
 * runs), which `structuredClone` refuses — the live-apply of a balloon threw
 * and was never recorded. A TextSpec is plain JSON (it is stored as such).
 */
function cloneTexts(texts: TextSpec[]): TextSpec[] {
  return JSON.parse(JSON.stringify(texts)) as TextSpec[];
}

/** A text layer's editable state: what its pixels are drawn from. */
interface TextLayerState {
  texts: TextSpec[] | undefined;
  name: string;
}

export class PaintEngine {
  readonly canvas: HTMLCanvasElement;
  doc: PaintDocument;
  /** Id of the active node (strokes need it to be a paint layer). */
  activeLayerId: string | null = null;

  private gl: WebGL2RenderingContext;
  private compositor: Compositor;
  private brushEngine: BrushEngine;
  private smudgeRenderer: SmudgeRenderer;
  private settleRenderer: SettleRenderer;
  private wetRenderer: WetRenderer;
  private heightRenderer: HeightRenderer;
  /** Panel clip masks, derived from each panel group's outline. */
  private panelRenderer: PanelRenderer;
  private adjustRenderer: AdjustmentRenderer;
  private liquifyRenderer: LiquifyRenderer;
  private liquifyState: {
    layerId: string;
    mode: LiquifyMode;
    radius: number;
    strength: number;
    before: Uint8Array | Float32Array;
    /** GPU copy of the layer at session start — reconstruct blends toward it. */
    origTexture: WebGLTexture;
    origFbo: WebGLFramebuffer;
    last: { x: number; y: number };
  } | null = null;
  /** Zoom of the last render — the stabilizer's string is measured on screen. */
  private viewScale = 1;
  private strokeTexture: WebGLTexture;
  private strokeFramebuffer: WebGLFramebuffer;
  /** A live brush stroke's float buffer on an 8-bit drawing (v0.255.3,
   *  `liveStrokeBuffer`); made on the first stroke. Vector paths and
   *  gradients keep painting through `strokeTexture`, so a saved drawing's
   *  brush paths re-render exactly as before. */
  private preciseStroke: { texture: WebGLTexture; framebuffer: WebGLFramebuffer } | null = null;
  /** Doc-sized scratch for one-shot jobs (flatten via a backdrop, eyedropper
   *  composite, thumbnails, masked clear, liquify). Allocated on use, freed
   *  after a quiet period (v0.215.4, renderer/lazy-target.ts). */
  private scratchTarget!: LazyTarget;
  private get scratchTexture(): WebGLTexture {
    return this.scratchTarget.get()!.texture;
  }
  private get scratchFramebuffer(): WebGLFramebuffer {
    return this.scratchTarget.get()!.framebuffer;
  }
  /** Last time the exit-taper preview was drawn (it is freed when idle). */
  private tailPreviewUsed = 0;
  /** Pending idle-release check (scheduleIdleRelease). */
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Live exit-taper preview (round 32): a copy of the stroke texture with the
   * brush's deferred tail drawn in, tapered toward the current end, so the ink
   * reaches the nib instead of stopping a taper-length short. Shown in place
   * of the stroke texture while such a stroke is live; never flattened (the
   * real tail lands in the stroke texture on lift, identically). Allocated on
   * first use, dropped with the other aux textures.
   */
  private tailPreview: { texture: WebGLTexture; framebuffer: WebGLFramebuffer } | null = null;
  private tailPreviewLive = false;
  /** The box the last live tail was drawn into (restored from the stroke next move). */
  private tailPreviewRect: Rect | null = null;
  private activeStroke: {
    opacity: number;
    erase: boolean;
    layerId: string;
    blendMode: BlendMode;
    /** The stroke edits the active layer's mask, not its colour. */
    maskTarget?: boolean;
    /** Watercolor settle pass to run at flatten (wet-engine Phase 0). */
    settle?: { fx: SettleFx; grainId: string | null; grainScale: number; hardness: number };
    /** The layer's relief before an impasto stroke, so undo removes its ridges. */
    heightSnap?: HeightSnapshot | null;
    /** Where the stroke is painted (absent = `strokeTexture`); `precise` = the
     *  float buffer of an 8-bit drawing, flattened with a dither. */
    buffer?: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; precise: boolean };
  } | null = null;
  /** Airbrush timing: last tick time (ms) + fractional dab accumulator. */
  private airbrushLast: number | null = null;
  private airbrushAccum = 0;
  /** Active adjustment session (preview mutates the layer; commit/cancel finalises). */
  private adjustState: {
    /** Layer the preview renders into (the source layer, or a fresh layer for
     *  new-layer adjustments like line-art). */
    layerId: string;
    kind: AdjustmentKind;
    params: AdjustmentParams;
    before: Uint8Array | Float32Array;
    /** Snapshot of the source pixels — previews always recompute from this. */
    originalTexture: WebGLTexture;
    originalFbo: WebGLFramebuffer;
    /** Set for new-layer adjustments (line-art): the fresh layer we preview into
     *  and where it sits, so commit keeps it (with undo) and cancel removes it. */
    newLayer?: Layer;
    newLayerCtx?: { parentId: string | null; index: number };
    /** The source layer to re-activate if a new-layer session is cancelled. */
    sourceLayerId?: string;
  } | null = null;
  /** Active text-drag session: live reposition with a single undo entry on end. */
  private textDrag: {
    id: string;
    /** Which text object on the layer is being edited (move/scale/rotate). */
    index: number;
    /** The layer's specs and name at the start, for the one undo entry. */
    before: TextLayerState;
    /** The object's spec at the start of the drag (restored on cancel). */
    baseSpec: TextSpec;
    /**
     * Type on a path linked to a shape: the shape a move takes along
     * (Illustrator moves the path with its type). Its layer's state at the
     * start, for the one undo entry, and the shape as it was.
     */
    shape?: LinkedShapeMove;
  } | null = null;
  /** A text object hidden from its layer texture while its editor is open. */
  private editingText: { id: string; index: number } | null = null;
  private readonly history: History;
  /** The drawing's pigment-mixing model (v0.257.0; color/pigment-model.ts):
   *  what wet paint, mixer brushes and the Pigment Glaze blend mix with. */
  private pigmentModel: PigmentModel = 1;
  private addModel: AddModel = 1;

  /** Active recording (null = not recording). Set via startRecording(). */
  private recorder: Recorder | null = null;

  private readonly options: PaintEngineOptions;
  /**
   * The document this engine's pixels came from, fixed at construction.
   *
   * Autosave addresses **this**, never a component prop. The two used to be
   * separate: the canvas built its engine once and never rebuilt it, while the
   * save path read a reactive `props.documentId` — so navigating from one
   * document to another left the engine holding document A while its saves
   * landed on document B, replacing B's artwork. Reading the id off the engine
   * makes that divergence unrepresentable rather than a thing to remember.
   */
  readonly documentId: string;
  /** Print resolution, kept live so DPI-relative sizing (screentone LPI) follows
   *  a change in Document Properties rather than sticking at the open value. */
  private docDpi: number;
  /** The paper last applied (setDocDpi re-sizes a physical one). */
  private docPaperSettings: PaperSettings | null = null;

  /**
   * The size of THIS engine's pixels — what a save must record, for the same
   * reason `documentId` lives here. Saves used to read the editor's live
   * `docWidth/docHeight` props, which describe whatever document the editor
   * is showing *now*: a save that ran after the next drawing loaded stamped
   * that drawing's size on this one, and the reopen rebuilt the canvas at the
   * wrong size and cropped the art away for good (artist report, 2026-09-29).
   */
  get width(): number {
    return this.doc.width;
  }

  get height(): number {
    return this.doc.height;
  }

  /** The document's print DPI (see `setDocDpi`). */
  get dpi(): number {
    return this.docDpi;
  }
  /** The bit depth actually in use (after any GPU-capability downgrade). */
  private activeColorDepth: ColorDepth = DEFAULT_COLOR_DEPTH;
  /** The colour space actually in use (after any browser/GPU downgrade to sRGB). */
  private activeColorSpace: ColorSpace = DEFAULT_COLOR_SPACE;
  private contextLost = false;
  /** Set by dispose(). Every GL object is gone; pixel reads return nothing real. */
  private isDisposed = false;
  private readonly handleContextLost: (e: Event) => void;
  private readonly handleContextRestored: () => void;

  constructor(canvas: HTMLCanvasElement, options: PaintEngineOptions) {
    this.canvas = canvas;
    // Any render request after a scoped commit cancels the one-frame layer
    // cache carry (see layerCacheTarget): something else may have changed.
    this.options = {
      ...options,
      onNeedsRender: () => {
        this.cacheCarry = null;
        this.cacheKeep = null; // and the between-strokes cache (v0.253.5)
        this.renderGen++;
        options.onNeedsRender?.();
      },
    };
    this.documentId = options.documentId ?? '';
    if (!options.offscreen) debugHooks.liveEngine = this;
    this.docDpi = options.dpi ?? ENGINE_DEFAULT_DPI;

    // Listen before asking for the context (v0.252.7): a loss during setup
    // (shader compile, the first textures) is then caught, not missed.
    this.handleContextLost = (e) => {
      e.preventDefault(); // signal that we will restore
      this.contextLost = true;
      this.pendingPacks.clear(); // their GL objects went with the context
      this.posedLayers.clear();
      this.activeStroke = null;
      this.brushEngine?.end(); // absent when the loss came during construction
      // Wet paint dies with the GPU context — the suspended pigment is gone.
      this.wetStroke = null;
      this.wetSession = null;
      this.wetClock?.reset();
    };
    this.handleContextRestored = () => {
      this.contextLost = false;
      this.reinitialize(); // rebuilds GL objects, but the document is blank
      // The GPU wiped every layer texture; ask the host to reload the pixels
      // (autosave) before we present, else the user sees an empty canvas.
      this.options.onContextRestored?.();
      this.options.onNeedsRender?.();
    };
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    const gl = createGl(canvas, options.offscreen ? 'offscreen-engine' : 'editor', {
      alpha: false,
      // MSAA on the default framebuffer so the document quad's outer edge stays
      // smooth when the viewport is rotated (otherwise the doc/stage boundary
      // staircases — the "zig-zag border" while pinch-rotating). Only affects
      // geometry edges of the final composite, not interior texture sampling.
      // Off on iPhone/iPad (v0.253.5): ~90 MB there, and memory spikes are
      // what iOS kills WebKit's GPU process for (renderer/gpu-profile.ts).
      antialias: wantsCanvasAntialias(),
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 is not supported on this device/browser');
    // From here a throw leaves no engine to dispose: whoever constructs one
    // calls releaseGlOf(canvas) on failure (paint-canvas, drawing-picture).
    // Born lost (v0.241.11): the device has refused this page more graphics —
    // say so, rather than fail on the first shader.
    if (gl.isContextLost()) throw new GraphicsLostError('no graphics context for this drawing');
    this.gl = gl;
    // Dev-mode only: report draws the driver refuses instead of letting them
    // vanish (see gl-debug.ts — this is how v0.164.1's two bugs stayed hidden).
    installGlErrorAssert(gl);
    // Select the document's color-texture format (8-bit / 16-bit float / 32-bit
    // float), downgrading where the GPU can't support it. Must run before any
    // color texture is made; record the effective depth for save metadata + UI.
    this.activeColorDepth = configureColorFormat(gl, options.colorDepth ?? DEFAULT_COLOR_DEPTH).depth;

    this.history = new History(() => this.historyChanged(), options.historyBudgetBytes);
    this.compositor = new Compositor(gl);
    this.adjustRenderer = new AdjustmentRenderer(gl);
    // An imported fill pattern decodes asynchronously: redraw when it lands.
    this.adjustRenderer.onAsyncReady = () => this.options.onNeedsRender?.();
    // Let the compositor run adjustment-layer passes through the same renderer.
    this.compositor.adjust = this.adjustRenderer;
    // Tag the display canvas with the document's colour space (P3 falls back to
    // sRGB where unsupported); the compositor re-encodes sRGB→P3 on present.
    this.activeColorSpace = applyColorSpace(gl, options.colorSpace ?? DEFAULT_COLOR_SPACE);
    this.compositor.displayP3 = this.activeColorSpace === 'display-p3';
    this.liquifyRenderer = new LiquifyRenderer(gl);
    this.brushEngine = new BrushEngine(gl);
    this.smudgeRenderer = new SmudgeRenderer(gl);
    this.settleRenderer = new SettleRenderer(gl);
    this.wetRenderer = new WetRenderer(gl);
    this.pigmentModel = pigmentModelOf(options.pigmentModel);
    this.addModel = addModelOf(options.addModel);
    this.applyPigmentModel();
    primeFloatReads(gl); // once per context, never per read (v0.253.3)
    this.heightRenderer = new HeightRenderer(gl);
    this.panelRenderer = new PanelRenderer(gl);
    // Opening a saved drawing: no default layers, which restoreLayers would
    // only delete again — two page-size allocations freed within a second
    // (v0.253.5: the burst iPad's GPU process died in, renderer/gpu-profile.ts).
    this.doc = options.initialLayers && options.initialLayers.length > 0
      ? { width: options.docWidth, height: options.docHeight, layers: [] }
      : createDocument(gl, options.docWidth, options.docHeight, this.backgroundFill());
    this.activeLayerId = this.doc.layers[1]?.id ?? this.doc.layers[0]?.id ?? null;
    if (options.initialLayers && options.initialLayers.length > 0) {
      this.restoreLayers(options.initialLayers);
      this.adoptLegacyBorderLayer(); // v0.253.4: grids saved before called it "Path"
    }
    if (options.paper) this.setPaper(options.paper);
    this.strokeTexture = createTexture(gl, options.docWidth, options.docHeight);
    this.strokeFramebuffer = createFramebuffer(gl, this.strokeTexture);
    this.scratchTarget = new LazyTarget(gl, () => ({ width: this.doc.width, height: this.doc.height }));
    this.clearStrokeBuffer();
    // v0.256.4: a border per panel, where nothing would look different. Last,
    // because it draws the new Border layers through the brush engine, whose
    // stroke buffers exist only from here: run earlier, every frame came out
    // as a solid black layer.
    if (options.initialLayers && options.initialLayers.length > 0) this.convertSharedBorders();
    // Read once, above: keep no reference to the decoded drawing, so the
    // caller's release of its pixels (initial-pixels.ts) actually frees them.
    (this.options as { initialLayers?: InitialNode[] }).initialLayers = undefined;

    // Defensive: survive GPU context loss (tab backgrounding, driver reset).

    // Let the UI mirror the initial layer stack.
    queueMicrotask(() => this.emitLayers());
  }

  // ── Stroke lifecycle ──

  beginStroke(
    first: StampPoint,
    brush: BrushSettings,
    color: Rgb,
    erase: boolean,
    symmetry?: SymmetryTransform[],
    seed?: number,
  ): void {
    if (this.contextLost || this.interactionActive) return;
    glStep(`stroke ${brush.tipId ?? 'round'}${brush.useTipColor ? ' rgba' : ''}${brush.impasto ? ' relief' : ''}${brush.wet ? ' wet' : ''} ${Math.round(brush.size)}px`);
    // Pin the stabilizer's string to the zoom it is drawn at. A replayed
    // stroke already carries its own, so it reproduces exactly.
    if (brush.stabilizer?.enabled && brush.stabilizer.viewScale === undefined) {
      brush = { ...brush, stabilizer: { ...brush.stabilizer, viewScale: this.viewScale } };
    }
    const layer = this.activeLayer();
    // Painting is disabled on text (vector/object) layers — convert to a paint
    // layer first (the UI surfaces a hint and blocks before reaching here).
    if (!layer || !layer.visible || layer.locked || isTextLayer(layer) || isPathLayer(layer)) return;
    // Adjustment layers hold no pixels, but their MASK is paintable — block a
    // stroke unless the mask is the active target.
    if (isAdjustmentLayer(layer) && !(layer.maskActive && hasMask(layer))) return;
    // Keyframed motion (A1): the track may be shown moved at this frame. The
    // pen is where the artist sees the drawing, so map it back into the
    // layer's own space; the live stroke then shows under the pen because it
    // composites inside the moved track.
    this.strokeUnmove = this.unmoveFor(layer.id);
    if (this.strokeUnmove) first = this.strokeUnmove(first);
    const buffer = this.liveStrokeBuffer();
    this.clearStrokeBuffer(buffer.framebuffer);
    this.airbrushLast = null;
    this.airbrushAccum = 0;
    // Mask edit: the stroke goes into the layer's mask as grayscale (black hides,
    // white reveals); the eraser reveals (paints white). Never an alpha-erase.
    const maskTarget = !!layer.maskActive && hasMask(layer);
    const lum = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];
    const effColor: Rgb = maskTarget ? (erase ? [1, 1, 1] : [lum, lum, lum]) : color;
    const effErase = maskTarget ? false : erase;
    // The document paper bites paint going ON, never an erase (a tooth-carved
    // eraser needs several passes to clear — the v0.151.0 complaint). A mask
    // stroke is a matte, not paint, so it stays smooth too.
    this.brushEngine.setPaperActive(!effErase && !maskTarget);
    // Settle (wet-engine P0) only applies to normal paint strokes — an erased
    // or mask stroke has no pigment to settle.
    const settleFx = brush.settle;
    const settle =
      !effErase && !maskTarget && settleFx && (settleFx.edgeDarken > 0 || settleFx.granulate > 0)
        ? {
            fx: settleFx,
            grainId: brush.grain?.id ?? null,
            grainScale: brush.grain?.scale ?? 64,
            hardness: brush.hardness,
          }
        : undefined;
    // Pigment thins the paint (v0.157.0): a low-Pigment pass is a glaze, capped
    // at the stroke level so it doesn't build past its own limit in one pass but
    // stacks across passes — exactly how thin oil glazing works. Pigment
    // defaults to 100%, so every existing brush is untouched. Paint only: an
    // eraser is not made of pigment, and a weak eraser is a bug we already
    // fixed once (v0.151.0). A mask stroke is a matte, not paint, either.
    const pigmentCap =
      effErase || maskTarget ? 1 : pigmentOpacity(brush.wet?.load ?? 1);
    this.activeStroke = {
      opacity: brush.opacity * pigmentCap,
      erase: effErase,
      layerId: layer.id,
      blendMode: effErase || maskTarget ? 'normal' : brush.blendMode ?? 'normal',
      maskTarget,
      settle,
      buffer,
    };
    this.damageStroke = this.activeStroke;
    this.strokeDamage = null;
    // The tooth bites an EMPTY surface (v0.157.0): hand the stamp shader the
    // paint already on this layer so the paper backs off where it's filled. An
    // impasto brush allocates its height field NOW rather than on the first
    // drain, so the texture is stable for the whole stroke — and so the daub
    // fills its own tooth as the relief accumulates under it.
    if ((brush.impasto?.depth ?? 0) > 0 && !effErase && !maskTarget) {
      this.heightRenderer.ensure(layer.id, this.doc.width, this.doc.height);
      this.activeStroke.heightSnap = this.heightRenderer.snapshot(layer.id);
    }
    this.brushEngine.begin(
      brush,
      effColor,
      {
        framebuffer: buffer.framebuffer,
        width: this.doc.width,
        height: this.doc.height,
        mask: this.activeSelectionTexture(),
        surface: maskTarget
          ? null
          : { paint: layer.texture, height: this.heightRenderer.get(layer.id)?.texture ?? null },
      },
      first,
      symmetry,
      seed,
    );
    // Record the resolved seed so replay reproduces the jitter exactly.
    this.record('beginStroke', { first, brush, color, erase, symmetry, seed: this.brushEngine.strokeSeed });
    this.tailPreviewLive = false;
    this.refreshLiveTail();
  }

  /** Pen → layer space for the stroke in progress (null: not moved). */
  private strokeUnmove: (<P extends { x: number; y: number }>(p: P) => P) | null = null;

  /**
   * The inverse of every keyframed move that shows `layerId` right now (its
   * own, and those of the nodes around it), or null when it is drawn in place.
   */
  private unmoveFor(layerId: string): (<P extends { x: number; y: number }>(p: P) => P) | null {
    const ap = this.compositor.animPreview;
    const motion = ap?.motion;
    if (!ap || !motion?.size) return null;
    // A flipbook's other frames are not on show: a layer clipped to one is a
    // frame of its own, and is not carried by it.
    const hidden = new Set(this.doc.layers.map((n) => n.id).filter((id) => !ap.solo.has(id) && !ap.always.has(id)));
    const chain = motionChain(this.doc.layers, layerId, (id) => (hidden.has(id) ? undefined : motion.get(id)));
    return chain.length ? (p) => ({ ...p, ...beforeMotion(chain, p) }) : null;
  }

  continueStroke(points: StampPoint[]): void {
    glStep('stroke-move');
    if (this.contextLost || !this.activeStroke) return;
    const unmove = this.strokeUnmove;
    if (unmove) points = points.map(unmove);
    if (this.recorder) this.record('continueStroke', { points });
    this.brushEngine.add(points);
    this.drainStrokeHeight();
    this.refreshLiveTail();
  }

  /**
   * Redraw the live exit-taper preview after the stroke moved: restore the
   * last tail's box (and whatever body was just drawn) from the stroke
   * texture, then draw the deferred tail tapered toward the current end. A
   * small blit plus a taper-length of dabs per move. No-op unless the brush
   * has exit taper.
   */
  private refreshLiveTail(): void {
    if (this.contextLost || !this.activeStroke || !this.brushEngine.hasDeferredTail) return;
    const gl = this.gl;
    if (!this.tailPreview) {
      // The stroke's own format: the blit below cannot copy float ⇄ 8-bit.
      const texture = createTexture(gl, this.doc.width, this.doc.height, preciseStrokeFormat(gl) ?? undefined);
      this.tailPreview = { texture, framebuffer: createFramebuffer(gl, texture) };
    }
    const fb = this.tailPreview.framebuffer;
    if (!this.tailPreviewLive) {
      // New stroke: the stroke texture was just cleared, so the preview starts
      // clear too — after that only the boxes that change are copied.
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.tailPreviewLive = true;
      this.tailPreviewRect = null;
    }
    this.tailPreviewUsed = performance.now();
    const tail = this.brushEngine.liveTail();
    const body = this.brushEngine.takeBodyDirty();
    const tailRect = tail?.bounds ? this.clampToDoc(tail.bounds) : null;
    const copy = unionRects(unionRects(this.tailPreviewRect, body ? this.clampToDoc(body) : null), tailRect);
    if (copy) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.activeStroke.buffer?.framebuffer ?? this.strokeFramebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
      const x2 = copy.x + copy.width;
      const y2 = copy.y + copy.height;
      gl.blitFramebuffer(copy.x, copy.y, x2, y2, copy.x, copy.y, x2, y2, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    if (tail && tail.count > 0) this.brushEngine.drawInstancesInto(fb, tail.data, tail.count);
    this.tailPreviewRect = tailRect;
  }

  /**
   * The buffer a live brush stroke paints into. On an 8-bit drawing it is a
   * float (RGBA16F) one, made on first use, so low-flow dabs build without
   * rounding after each one (`preciseStrokeFormat`); elsewhere the shared
   * stroke texture. Costs 8 bytes a pixel on an 8-bit drawing (144 MB at
   * 4961×3609) — the price every float drawing already pays for its own.
   */
  private liveStrokeBuffer(): { texture: WebGLTexture; framebuffer: WebGLFramebuffer; precise: boolean } {
    const gl = this.gl;
    const fmt = preciseStrokeFormat(gl);
    if (!fmt) return { texture: this.strokeTexture, framebuffer: this.strokeFramebuffer, precise: false };
    if (!this.preciseStroke) {
      const texture = createTexture(gl, this.doc.width, this.doc.height, fmt);
      this.preciseStroke = { texture, framebuffer: createFramebuffer(gl, texture) };
    }
    return { ...this.preciseStroke, precise: true };
  }

  private dropPreciseStroke(): void {
    if (this.preciseStroke) {
      this.gl.deleteFramebuffer(this.preciseStroke.framebuffer);
      this.gl.deleteTexture(this.preciseStroke.texture);
    }
    this.preciseStroke = null;
  }

  private dropTailPreview(): void {
    if (this.tailPreview) {
      this.gl.deleteFramebuffer(this.tailPreview.framebuffer);
      this.gl.deleteTexture(this.tailPreview.texture);
    }
    this.tailPreview = null;
    this.tailPreviewLive = false;
    this.tailPreviewRect = null;
  }

  /**
   * Stamp the impasto relief a dry stroke laid down into the owning layer's
   * height field (v0.156.0). The brush engine records where thick paint went;
   * the height field lives here. No-op for brushes without `impasto`, and for
   * erase / mask strokes — neither lays paint down.
   *
   * Undo takes the relief with the paint: `beginStroke` snapshots the field
   * and `endStroke` puts the touched region in the stroke's history entry.
   */
  private drainStrokeHeight(): void {
    if (this.contextLost) return;
    const dabs = this.brushEngine.takeHeightDabs();
    const s = this.activeStroke;
    if (dabs.length === 0 || !s || s.erase || s.maskTarget) return;
    if (!this.heightRenderer.ensure(s.layerId, this.doc.width, this.doc.height)) return;
    this.heightRenderer.stamp(s.layerId, dabs);
  }

  /** Approximate bytes retained by the undo/redo stacks (diagnostics). */
  get historyBytes(): number {
    return this.history.bytes;
  }

  private historyChanged(): void {
    const h = this.history;
    this.options.onHistoryChange?.(h.canUndo, h.canRedo, {
      steps: h.steps,
      bytes: h.bytes,
      memoryLimited: h.memoryLimited,
      labels: h.labels(),
    });
  }

  /**
   * Set how many undo steps history keeps (Settings → History). Lowering it
   * drops the oldest steps right away; the memory budget still evicts first
   * when the steps themselves are large.
   */
  setMaxHistorySteps(n: number): void {
    this.history.setMaxEntries(n);
  }

  /**
   * Airbrush: while a stroke is held, spray dabs at the last point on a clock
   * (`rate` dabs/sec) so coverage builds even when stationary. Driven once per
   * frame by the canvas; a no-op unless the active brush is an airbrush. Returns
   * true when it sprayed (so the caller re-renders).
   */
  airbrushTick(now: number): boolean {
    if (this.contextLost || !this.activeStroke) return false;
    const rate = this.brushEngine.airbrushRate;
    if (rate <= 0) return false;
    if (this.airbrushLast === null) {
      this.airbrushLast = now;
      return false;
    }
    this.airbrushAccum += ((now - this.airbrushLast) / 1000) * rate;
    this.airbrushLast = now;
    const n = Math.min(64, Math.floor(this.airbrushAccum)); // cap absorbs stalls
    if (n <= 0) return false;
    this.airbrushAccum -= n;
    this.brushEngine.spray(n);
    this.refreshLiveTail();
    if (this.recorder) this.record('airbrush', { n });
    return true;
  }

  /** Flatten the stroke into the active layer, recording an undo snapshot. */
  endStroke(): void {
    if (!this.activeStroke) return;
    glStep('stroke-end');
    this.record('endStroke', {});
    const { opacity, erase, layerId, blendMode, maskTarget, settle, heightSnap, buffer } = this.activeStroke;
    const strokeSeed = this.brushEngine.strokeSeed;
    // end() flushes any deferred taper tail (which extends the dirty bounds), so
    // read strokeBounds AFTER it, not before.
    this.brushEngine.end();
    this.drainStrokeHeight(); // the tail's relief too — reads `activeStroke`
    this.activeStroke = null;
    this.tailPreviewLive = false;
    const laid = heightSnap ? this.heightRenderer.takeSnapshot(heightSnap) : null;
    const bounds = this.brushEngine.strokeBounds;
    if (this.contextLost) return;
    const layer = this.paintLayerById(layerId);
    if (!layer) return;
    // Alpha lock + erase: erasing only removes alpha, which is locked — no-op.
    if (layer.alphaLock && erase && !maskTarget) return;

    const rect = bounds && this.clampToDoc(bounds);
    if (!rect) return; // nothing stamped inside the document

    // Mask edits flatten into the mask FBO (grayscale, no alpha-lock); colour
    // edits into the layer as before.
    const target = maskTarget ? layer.maskFramebuffer : layer.framebuffer;
    if (!target) return;

    // Tile-based history: snapshot only the 256² tiles the stroke actually
    // painted, when that's meaningfully smaller than the whole dirty bbox (a
    // sparse stroke across a big canvas). Otherwise keep the single-region
    // snapshot (fewer GL reads for dense strokes, same memory).
    const tileRects: Rect[] = [];
    let tileArea = 0;
    for (const key of this.brushEngine.strokeTiles) {
      const tr = tileKeyToRect(key, this.doc.width, this.doc.height);
      if (tr) {
        tileRects.push(tr);
        tileArea += tr.width * tr.height;
      }
    }
    // Settle pass (wet-engine P0): edge darkening + granulation, stroke →
    // scratch, then flatten from the scratch texture. Deterministic, so the
    // replayed endStroke re-applies it identically.
    let flattenSource = buffer?.texture ?? this.strokeTexture;
    if (settle) {
      this.settleRenderer.apply(
        flattenSource,
        this.scratchFramebuffer,
        this.doc.width,
        this.doc.height,
        rect,
        settle.fx,
        settle.grainId ? this.brushEngine.grainTexture(settle.grainId) : null,
        settle.grainScale,
        settle.hardness,
      );
      flattenSource = this.scratchTexture;
    }
    // Impasto relief goes with the paint the eraser lifts. Skipped unless this
    // layer actually carries a height field, so the extra readbacks cost nothing
    // on the ordinary (flat) layer — see HeightRenderer.eraseCoverage.
    // Paint laid over impasto levels it the same way (v0.252.9, artist report
    // 2026-12-19): a Normal stroke that builds no relief of its own flattens
    // the field by its coverage × opacity, so opaque paint covers the ridges
    // and their highlights, and a thin glaze keeps some texture — what Krita
    // and Procreate (no height map) and ArtRage's Replace mode do. Impasto
    // brushes (heightSnap) still build, blend modes other than Normal tint
    // without covering, and the Oil Blender levels through its own pass.
    const covers = !erase && !heightSnap && blendMode === 'normal';
    const carveId =
      (erase || covers) && !maskTarget && this.heightRenderer.get(layerId) ? layerId : null;
    const heightBefore = carveId ? this.heightRenderer.readFieldRegion(carveId, rect) : null;

    // A float stroke on an 8-bit layer (v0.255.3) is rounded to 1/255 here,
    // once: dithered by ±½ level so a soft edge's fine steps stay smooth
    // grain instead of bands. Normal paint only — the eraser, the other
    // modes, masks and a settled (watercolour) stroke flatten as before,
    // still with the float buffer's precision. Seeded by the stroke's own
    // recorded seed, so replay lays the same grain.
    const dither =
      buffer?.precise && !erase && !maskTarget && !settle && blendMode === 'normal'
        ? { seed: strokeSeed, rect }
        : undefined;
    const flatten = () => {
      this.compositor.drawTextureOnto(
        target,
        flattenSource,
        this.doc,
        opacity,
        erase ? 'erase' : blendMode,
        0,
        0,
        maskTarget ? false : layer.alphaLock,
        dither,
      );
      if (carveId) this.heightRenderer.eraseCoverage(carveId, flattenSource, opacity, rect);
    };

    // Undo snapshot: the touched tiles (or the whole rect when tiles cover
    // most of it), before and after the flatten, copied GPU to GPU (round 42
    // #2): reading them back here blocked the stroke's last frame for
    // 15–115 ms on a 4K 16-bit drawing. The readback happens when the editor
    // is idle (settleSnapshots), or at once on undo/redo.
    const rects = tileRects.length > 0 && tileArea < rect.width * rect.height * 0.75 ? tileRects : [rect];
    const gl = this.gl;
    const fbo = maskTarget ? layer.maskFramebuffer! : layer.framebuffer;
    const befores = rects.map((r) => copyRegion(gl, fbo, r));
    flatten();
    const afters = rects.map((r) => copyRegion(gl, fbo, r));
    // Queue the copies' readback into pixel buffers now, behind one fence
    // (2026-12-11): a later plain readPixels of a copy waited for every
    // stroke painted since (~125 ms during a save, while painting). Settling
    // then only copies finished buffers out (pixel-pack.ts).
    const float = isFloatColor(gl);
    const whole = (c: RegionCopy): Rect => ({ x: 0, y: 0, width: c.rect.width, height: c.rect.height });
    const beforeReads = befores.map((c) => issueRead(gl, c.framebuffer, whole(c), float));
    const afterReads = afters.map((c) => issueRead(gl, c.framebuffer, whole(c), float));
    for (const c of [...befores, ...afters]) freeCopy(gl, c);
    const fence = fenceReads(gl);
    const reader = this.historyReader(layer, maskTarget);
    // Settling copies one buffer out per call (prefetch), then builds the
    // entry on the next: one big stroke's two copies plus its delta were a
    // single ~120 ms task.
    const reads = [...beforeReads, ...afterReads];
    const fetched: (Uint8Array | Float32Array | null)[] = reads.map(() => null);
    const fetchOne = (i: number): Uint8Array | Float32Array => {
      const px = fetched[i] ?? fetchReadNow(gl, reads[i]);
      if (!fetched[i] && this.contextLost) throw new EnginePixelsUnavailableError('stroke snapshot'); // a lost context reads zeros
      fetched[i] = px;
      return px;
    };
    const snapshot = createDeferredSnapshot({
      ready: () => fencePassed(gl, fence),
      prefetch: () => {
        const i = fetched.indexOf(null);
        if (i >= 0) fetchOne(i);
        return fetched.indexOf(null) < 0;
      },
      take: (): TileSnapshot[] => rects.map((r, i) => ({ rect: r, before: fetchOne(i), after: fetchOne(rects.length + i) })),
      build: (tiles) => createTileSnapshotEntry(gl, layer, tiles, reader, () => this.contentChanged(), maskTarget),
      release: () => {
        fetched.fill(null);
        if (this.contextLost) return; // the lost context took them
        for (const r of reads) freeRead(gl, r);
        if (fence) gl.deleteSync(fence);
      },
    });
    this.pendingSnapshots.push(snapshot);
    this.pendingSnapshotBytes.set(snapshot, [...beforeReads, ...afterReads].reduce((n, r) => n + readBytes(r), 0));
    this.settleSnapshots(false);
    // Start settling in the pause after this stroke, not on the next idle tick
    // (every 2.5 s): strokes a few hundred ms apart otherwise fill the queue
    // to its cap, and the oldest then settles at once at a stroke's end
    // (~250 ms measured). The settle waits while a stroke is in progress.
    void this.settleWhenCalm();
    let entry: HistoryEntry = snapshot;
    if (carveId) entry = this.withHeightRegionHistory(entry, carveId, rect, heightBefore);
    else if (laid) entry = this.withHeightRegionHistory(entry, layerId, laid.rect, laid.before);
    this.history.push(entry, erase ? 'Erase' : maskTarget ? 'Paint on mask' : 'Brush stroke');
    this.contentChanged(layer.id, rect);
  }

  // ── Selection ──

  /** Committed selection: coverage 0..255 per pixel (255 = fully selected;
   *  between = partly — soft selection, v0.195.0). */
  private selectionBase: Uint8Array | null = null;
  /** Pending preview (base ± the shape being dragged). */
  private selectionWorking: Uint8Array | null = null;
  private selectionTexture: WebGLTexture | null = null;
  /** Feather (soft-edge) radius in doc px applied to the committed mask — a
   *  Gaussian sigma, Photoshop's meaning (see `featherMask`). */
  private featherRadius = 0;
  /** The last feathered mask, kept while its base and radius are current. */
  private featherCache: { base: Uint8Array; radius: number; mask: Uint8Array } | null = null;

  /**
   * The committed selection AS IT APPLIES — feathered when a radius is set.
   * Every operation that works inside the selection must read this, not
   * `selectionBase`: until v0.209.0 only GPU strokes saw the feather (through
   * the uploaded texture) while bucket fill, Fill mode, wash, path fill, copy
   * and the transform's bounds read the raw mask, so a feathered rectangle
   * filled hard-edged (artist round 35). `selectionBase` stays the source of
   * truth for edits to the selection itself (combine, grow, invert, save).
   * Cached by identity: the base is always replaced, never written in place.
   */
  private selectionCoverage(): Uint8Array | null {
    const base = this.selectionBase;
    if (!base || this.featherRadius <= 0) return base;
    const c = this.featherCache;
    if (c && c.base === base && c.radius === this.featherRadius) return c.mask;
    const { width: w, height: h } = this.doc;
    const mask = featherMask(base, w, h, this.featherRadius);
    this.featherCache = { base, radius: this.featherRadius, mask };
    return mask;
  }

  get hasSelection(): boolean {
    return this.selectionBase !== null || this.selectionWorking !== null;
  }

  /**
   * Show (and keep updating) a selection preview for the shape being dragged.
   * `mode`: replace = just this shape; add/subtract combine with the
   * committed selection.
   */
  /** Last shape preview, recorded as one command on commit. */
  private lastSelPreview: { points: SelPoint[]; mode: SelMode; antialias?: boolean } | null = null;

  /**
   * `antialias` (round 35, Photoshop's Anti-alias checkbox): the committed
   * shape gets soft 0..255 coverage along its edge instead of a 0/255
   * staircase. The live preview stays hard either way — it is redrawn on every
   * pointer move, and the 4×-supersampled rasterizer is only worth paying for
   * once, at commit.
   */
  setSelectionPreview(points: SelPoint[], mode: SelMode, antialias = false): void {
    if (this.contextLost) return;
    this.lastSelPreview = antialias ? { points, mode, antialias } : { points, mode };
    const { width: w, height: h } = this.doc;
    const poly = new Uint8Array(w * h);
    rasterizePolygon(poly, w, h, points, 255);
    const mask = combineCoverage(this.selectionBase, poly, mode);
    this.selectionWorking = mask;
    this.uploadSelectionMask(mask);
    this.options.onNeedsRender?.();
  }

  /** Make the previewed selection the committed one (empty → deselect). */
  commitSelectionPreview(): void {
    if (!this.selectionWorking) return;
    const shape = this.lastSelPreview;
    if (shape) this.record('selectShape', shape);
    const before = this.snapshotMask();
    let working = this.selectionWorking;
    if (shape?.antialias) {
      const { width: w, height: h } = this.doc;
      const poly = new Uint8Array(w * h);
      rasterizePolygonCoverage(poly, w, h, shape.points);
      working = combineCoverage(this.selectionBase, poly, shape.mode);
    }
    this.selectionWorking = null;
    if (maskHasContent(working)) {
      this.selectionBase = working;
      this.uploadSelectionMask(this.selectionBase, true); // apply feather to committed mask
      this.options.onSelectionChanged?.(true);
    } else if (this.selectionBase) {
      this.selectionBase = null; // empty commit over a prior selection = deselect
      this.options.onSelectionChanged?.(false);
    }
    this.pushSelectionHistory(before, this.snapshotMask(), 'Select');
    this.options.onNeedsRender?.();
  }

  /** Select the whole document. */
  selectAll(): void {
    if (this.contextLost) return;
    this.record('selectAll', {});
    const before = this.snapshotMask();
    const { width: w, height: h } = this.doc;
    const mask = new Uint8Array(w * h).fill(255);
    this.selectionBase = mask;
    this.selectionWorking = null;
    this.uploadSelectionMask(mask, true);
    this.options.onSelectionChanged?.(true);
    this.pushSelectionHistory(before, this.snapshotMask(), 'Select all');
    this.options.onNeedsRender?.();
  }

  /**
   * Build a selection from a layer's alpha (Photoshop's Ctrl/⌘-click the
   * thumbnail, Krita's Select Opaque). `mode`: replace = just this layer's
   * alpha; add/subtract/intersect combine with the committed selection. Soft
   * (v0.195.0): each pixel is selected as much as it is opaque, so a 30%
   * brush edge is 30% selected — before, anything above zero alpha was fully
   * selected, which gave copies and fills a hard halo. Returns false when
   * there's nothing to do (empty layer, group, or lost context).
   */
  selectFromLayerAlpha(id: string, mode: SelMode = 'replace'): boolean {
    if (this.contextLost) return false;
    const node = this.findNode(id)?.node;
    if (!node || isGroup(node)) return false;
    const { width: w, height: h } = this.doc;
    const pixels = this.readLayerRegion(node, this.fullRect());
    const alpha = coverageFromChannel(pixels, 3, w * h);
    if (!maskHasContent(alpha)) return false; // empty layer — nothing to add/subtract/replace with
    const mask = combineCoverage(this.selectionBase, alpha, mode);
    this.record('selectFromLayerAlpha', { id, mode });

    const before = this.snapshotMask();
    if (maskHasContent(mask)) {
      this.selectionBase = mask;
      this.selectionWorking = null;
      this.uploadSelectionMask(mask, true);
      this.options.onSelectionChanged?.(true);
    } else {
      this.selectionBase = null; // subtracted everything away
      this.selectionWorking = null;
      this.options.onSelectionChanged?.(false);
    }
    this.pushSelectionHistory(before, this.snapshotMask(), 'Select layer pixels');
    this.options.onNeedsRender?.();
    return true;
  }

  /**
   * Emboss a layer from its own alpha — Photoshop's Bevel & Emboss.
   *
   * The impasto height field has only ever been filled by brush dabs, so relief was
   * something you painted. This derives it instead: the layer's alpha becomes a mask, the
   * mask becomes a rounded height field (`wet/bevel-field.ts`), and the compositor's
   * existing relief pass lights it. Anything already on the layer — a stroke, a fill,
   * lettering, a pasted shape — gets a lit edge without a single dab of height.
   *
   * Replaces whatever height the layer had rather than adding to it, because the field is
   * derived from what is painted *now*: adding would compound every time the slider moved.
   * Painting more after embossing re-embosses nothing on its own — call again.
   *
   * Returns false when there is nothing painted, when depth is zero, or when the platform
   * has no float render targets (`HeightRenderer.supported`), leaving any existing field
   * alone in every case.
   */
  bevelFromAlpha(id: string, opts: Partial<BevelOptions> = {}): boolean {
    if (this.contextLost) return false;
    const found = this.findNode(id);
    const node = found?.node;
    if (!node || isGroup(node)) return false;
    const layer = node as Layer;
    const { width: w, height: h } = this.doc;
    if (!this.heightRenderer.ensure(id, w, h)) return false;

    const o: BevelOptions = { ...DEFAULT_BEVEL, ...opts };
    const pixels = this.readLayerRegion(layer, this.fullRect());
    const field = bevelFieldFromAlpha(pixels, w, h, o);
    if (!field) return false;

    // Read the old field BEFORE overwriting it — withHeightHistory needs it to undo.
    const heightBefore = this.heightRenderer.readField(id);
    this.heightRenderer.uploadField(id, w, h, field);
    this.record('bevelFromAlpha', { id, ...o });

    // The paint itself does not change, so the base entry is a no-op; all the state that
    // moved is the height field, which withHeightHistory restores on either side.
    const base: HistoryEntry = { bytes: 0, undo: () => {}, redo: () => {} };
    this.history.push(this.withHeightHistory(base, id, heightBefore), 'Bevel');

    this.contentChanged();
    this.options.onNeedsRender?.();
    return true;
  }

  /** Does the layer carry a height field (impasto, or a pre-v0.196 bevel)? */
  hasRelief(id: string): boolean {
    return !!this.heightRenderer.get(id);
  }

  /** Drop a layer's derived relief, returning it to flat. Undoable. */
  clearBevel(id: string): boolean {
    if (this.contextLost) return false;
    const heightBefore = this.heightRenderer.readField(id);
    if (!heightBefore) return false;
    this.heightRenderer.release(id);
    this.record('clearBevel', { id });
    const base: HistoryEntry = { bytes: 0, undo: () => {}, redo: () => {} };
    this.history.push(this.withHeightHistory(base, id, heightBefore), 'Clear bevel');
    this.contentChanged();
    this.options.onNeedsRender?.();
    return true;
  }

  /**
   * Build the layer's non-destructive mask from the current selection (Photoshop
   * "Add layer mask from selection"). Coverage = the feathered selection (white =
   * visible); consumes the selection. Returns false with no selection.
   */
  maskFromSelection(id: string): boolean {
    if (this.contextLost || !this.selectionBase) return false;
    const node = this.findNode(id)?.node;
    if (!node || isGroup(node)) return false;
    const { width: w, height: h } = this.doc;
    const gl = this.gl;
    // Coverage 0..255 from the (optionally feathered) selection.
    const cov = this.selectionCoverage()!.slice();
    this.record('maskFromSelection', { id });
    // Snapshot prior state so the op is undoable: whether a mask already existed,
    // its pixels (to restore an overwrite), and the active/enabled flags.
    const hadMask = hasMask(node);
    const before = hadMask ? this.readLayerRegion(node, this.fullRect(), true) : null;
    const prevActive = node.maskActive;
    const prevEnabled = node.maskEnabled;
    // Pack coverage into RGBA (r=g=b=coverage, a=opaque) matching the doc format.
    let after: Uint8Array | Float32Array;
    if (isFloatColor(gl)) {
      const data = new Float32Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const c = cov[i] / 255;
        data[i * 4] = c; data[i * 4 + 1] = c; data[i * 4 + 2] = c; data[i * 4 + 3] = 1;
      }
      after = data;
    } else {
      const data = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const c = cov[i];
        data[i * 4] = c; data[i * 4 + 1] = c; data[i * 4 + 2] = c; data[i * 4 + 3] = 255;
      }
      after = data;
    }
    this.materializeMask(node, after);
    node.maskEnabled = true;
    node.maskActive = true;
    this.clearSelection(); // the selection has moved into the mask
    this.layersChanged();
    this.contentChanged();
    this.history.push({
      bytes: (before?.byteLength ?? 0) + after.byteLength,
      undo: () => {
        if (hadMask && before) {
          this.materializeMask(node, before);
        } else {
          this.destroyNodeMask(node);
        }
        node.maskActive = prevActive;
        node.maskEnabled = prevEnabled;
        this.layersChanged();
        this.contentChanged();
      },
      redo: () => {
        this.materializeMask(node, after);
        node.maskEnabled = true;
        node.maskActive = true;
        this.layersChanged();
        this.contentChanged();
      },
    }, 'Mask from selection');
    return true;
  }

  /**
   * Load the layer's mask as the selection (Ctrl/⌘-click the mask thumbnail),
   * combined with the committed one by `mode`. Soft (v0.195.0): the mask's
   * greys become partial selection, so selection → mask → selection
   * round-trips exactly — before, it was cut at 50%. Returns false if the
   * layer has no mask or the mask is empty.
   */
  selectFromMask(id: string, mode: SelMode = 'replace'): boolean {
    if (this.contextLost) return false;
    const node = this.findNode(id)?.node;
    if (!node || isGroup(node) || !hasMask(node)) return false;
    const { width: w, height: h } = this.doc;
    const px = this.readLayerRegion(node, this.fullRect(), true); // read the mask fb
    const cov = coverageFromChannel(px, 0, w * h);
    if (!maskHasContent(cov)) return false;
    // `mode` only when it isn't replace, so older recordings replay as before.
    this.record('selectFromMask', mode === 'replace' ? { id } : { id, mode });
    this.replaceSelection(combineCoverage(this.selectionBase, cov, mode), this.snapshotMask());
    return true;
  }

  /**
   * Magic-wand selection: select pixels matching the colour at `point` on the
   * active layer. `contiguous` = the flood-connected region (Photoshop's
   * "Contiguous" / Procreate's Automatic); else every matching pixel in the
   * layer. Combined with the current selection via `mode`. Returns false when
   * there's nothing to do (out of bounds, empty layer, or empty result).
   */
  selectByColor(
    point: { x: number; y: number },
    tolerance: number,
    mode: SelMode = 'replace',
    contiguous = true,
    /** Photoshop's "Sample All Layers": match the visible picture rather than
     *  the active layer's own pixels (v0.194.0). */
    sampleAll = false,
    /** Close openings up to this many px (contiguous only; Close gaps). */
    gap = 0,
  ): boolean {
    if (this.contextLost) return false;
    const layer = this.activeLayer();
    if (!sampleAll && (!layer || !layer.visible)) return false;
    const sx = Math.floor(point.x);
    const sy = Math.floor(point.y);
    const pixels = sampleAll ? this.readCompositePixels() : this.readLayerRegion(layer!, this.fullRect());
    const region = this.colorMatchMask(pixels, sx, sy, tolerance, null, contiguous, gap);
    if (!region) return false;

    // Combine the matched region with the committed selection per mode — mirrors
    // selectFromLayerAlpha so the wand obeys the same Shift/Alt add/subtract rules.
    if (!maskHasContent(region)) return false;
    for (let m = 0; m < region.length; m++) if (region[m]) region[m] = 255; // the wand is hard
    const mask = combineCoverage(this.selectionBase, region, mode);
    // `sampleAll` only when on, so recordings made before it replay byte-for-byte.
    const rec: Record<string, unknown> = { point, tolerance, mode, contiguous };
    if (sampleAll) rec.sampleAll = sampleAll;
    if (gap > 0) rec.gap = gap;
    this.record('selectByColor', rec);

    const before = this.snapshotMask();
    if (maskHasContent(mask)) {
      this.selectionBase = mask;
      this.selectionWorking = null;
      this.uploadSelectionMask(mask, true);
      this.options.onSelectionChanged?.(true);
    } else {
      this.selectionBase = null;
      this.selectionWorking = null;
      this.options.onSelectionChanged?.(false);
    }
    this.pushSelectionHistory(before, this.snapshotMask(), 'Select by color');
    this.options.onNeedsRender?.();
    return true;
  }

  /** Invert the committed selection (selected ↔ unselected). Self-inverse. */
  invertSelection(): void {
    if (this.contextLost || !this.selectionBase) return;
    this.record('invertSelection', {});
    const before = this.snapshotMask();
    const inv = invertCoverage(this.selectionBase);
    if (!maskHasContent(inv)) {
      this.selectionBase = null; // inverting a full-document selection clears it
      this.options.onSelectionChanged?.(false);
    } else {
      this.selectionBase = inv;
      this.uploadSelectionMask(inv, true);
      this.options.onSelectionChanged?.(true);
    }
    this.pushSelectionHistory(before, this.snapshotMask(), 'Invert selection');
    this.options.onNeedsRender?.();
  }

  /** User deselect (Ctrl+D / button) — undoable, unlike the internal clear. */
  deselect(): void {
    if (!this.selectionBase && !this.selectionWorking) return;
    this.record('deselect', {});
    const before = this.snapshotMask();
    this.selectionBase = null;
    this.selectionWorking = null;
    this.options.onSelectionChanged?.(false);
    this.pushSelectionHistory(before, null, 'Deselect');
    this.options.onNeedsRender?.();
  }

  /** Set the soft-edge feather radius (doc px). Live adjustment (not undoable). */
  setSelectionFeather(radius: number): void {
    this.record('setSelectionFeather', { radius });
    this.featherRadius = Math.max(0, radius);
    if (this.selectionBase) {
      this.uploadSelectionMask(this.selectionBase, true);
      this.options.onNeedsRender?.();
    }
  }

  /** Commit a refined committed mask + push selection history (shared by the
   *  grow/shrink/smooth refines). Empty result deselects. */
  private replaceSelection(next: Uint8Array, before: Uint8Array | null): void {
    if (maskHasContent(next)) {
      this.selectionBase = next;
      this.selectionWorking = null;
      this.uploadSelectionMask(next, true);
      this.options.onSelectionChanged?.(true);
    } else {
      this.selectionBase = null;
      this.selectionWorking = null;
      this.options.onSelectionChanged?.(false);
    }
    this.pushSelectionHistory(before, this.snapshotMask());
    this.options.onNeedsRender?.();
  }

  /** Grow (`deltaPx` > 0) or shrink (`deltaPx` < 0) the committed selection by N
   *  doc px (Photoshop Select › Modify › Expand/Contract). Undoable. */
  growSelection(deltaPx: number): void {
    if (this.contextLost || !this.selectionBase) return;
    const r = Math.min(200, Math.abs(Math.round(deltaPx)));
    if (r === 0) return;
    this.record('growSelection', { deltaPx });
    const before = this.snapshotMask();
    const { width: w, height: h } = this.doc;
    const next = deltaPx > 0 ? dilateMask(this.selectionBase, w, h, r) : erodeMask(this.selectionBase, w, h, r);
    this.replaceSelection(next, before);
  }

  /** Smooth (round jagged edges of) the committed selection by N doc px. Undoable. */
  smoothSelection(px: number): void {
    if (this.contextLost || !this.selectionBase) return;
    const r = Math.min(100, Math.round(px));
    if (r <= 0) return;
    this.record('smoothSelection', { px });
    const before = this.snapshotMask();
    const { width: w, height: h } = this.doc;
    this.replaceSelection(smoothMask(this.selectionBase, w, h, r), before);
  }

  cancelSelectionPreview(): void {
    if (!this.selectionWorking) return;
    this.selectionWorking = null;
    if (this.selectionBase) this.uploadSelectionMask(this.selectionBase, true);
    this.options.onNeedsRender?.();
  }

  /** Internal, non-undoable clear (e.g. when a transform lifts the selection). */
  clearSelection(): void {
    this.selectionBase = null;
    this.selectionWorking = null;
    this.options.onSelectionChanged?.(false);
    this.options.onNeedsRender?.();
  }

  private snapshotMask(): Uint8Array | null {
    return this.selectionBase ? this.selectionBase.slice() : null;
  }

  /** Restore a committed mask (or none); keeps the current feather radius. */
  private restoreMask(base: Uint8Array | null): void {
    this.selectionWorking = null;
    this.selectionBase = base ? base.slice() : null;
    if (this.selectionBase) {
      this.uploadSelectionMask(this.selectionBase, true);
      this.options.onSelectionChanged?.(true);
    } else {
      this.options.onSelectionChanged?.(false);
    }
    this.options.onNeedsRender?.();
  }

  private pushSelectionHistory(before: Uint8Array | null, after: Uint8Array | null, label = 'Selection'): void {
    this.history.push({
      bytes: (before?.length ?? 0) + (after?.length ?? 0) + 8,
      undo: () => this.restoreMask(before),
      redo: () => this.restoreMask(after),
    }, label);
  }

  /** Mask texture strokes/ants should use right now, or null. */
  private activeSelectionTexture(): WebGLTexture | null {
    return this.hasSelection ? this.selectionTexture : null;
  }

  private uploadSelectionMask(mask: Uint8Array, feather = false): void {
    const gl = this.gl;
    const { width: w, height: h } = this.doc;
    if (!this.selectionTexture) {
      const tex = gl.createTexture();
      if (!tex) throw new Error('gl.createTexture returned null');
      this.selectionTexture = tex;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.selectionTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // Coverage 0..255 → shader .r 0..1, feathered on top when a radius is set.
    const bytes =
      feather && this.featherRadius > 0
        ? mask === this.selectionBase
          ? this.selectionCoverage()!
          : featherMask(mask, w, h, this.featherRadius)
        : mask;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  // ── Fill tool ──

  /**
   * Bucket fill on the active layer: BFS flood from the seed comparing
   * against the seed color with `tolerance` (0..1), then fill with `color`.
   * Pushes a dirty-region history entry.
   */
  /**
   * Flood-fill core: BFS from the seed over `src` (a full-canvas CPU snapshot,
   * read-only) within tolerance, confined to the committed selection. Returns the
   * dirty rect with `before`/`after` cropped buffers (does NOT touch the GPU or
   * `src`), or null if the seed is out of bounds / outside the selection. Shared
   * by `floodFill` (one-shot) and the ColorDrop preview session.
   */
  /**
   * Build a colour-match mask over `src` from the seed pixel at (sx,sy): 1 where
   * a pixel matches the seed colour within `tolerance` (0..1). `contiguous`
   * floods the 4-connected region from the seed; otherwise every matching pixel
   * in the layer is selected. `sel`, if given, confines the match to the
   * selected area. Returns null if the seed is out of bounds or outside `sel`.
   * Shared by the bucket fill (`computeFill`) and the magic wand (`selectByColor`).
   *
   * `gap` > 0 (contiguous only) closes openings up to that many px in the
   * lines, so the flood does not leak out of a shape that is not quite closed
   * (Close gaps, v0.253.12; `fill/close-gaps.ts`). The selection edge is not a
   * line: the gap flood runs over the colour match alone and is clipped to the
   * selection after. Where the seed area is narrower than the gap, it falls
   * back to the plain flood.
   */
  private colorMatchMask(
    src: Uint8Array | Float32Array,
    sx: number,
    sy: number,
    tolerance: number,
    sel: Uint8Array | null,
    contiguous: boolean,
    gap = 0,
  ): Uint8Array | null {
    const { width: w, height: h } = this.doc;
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
    if (sel && !sel[sy * w + sx]) return null;
    const float = src instanceof Float32Array;
    const FULL = float ? 1 : 255;
    const si = (sy * w + sx) * 4;
    const seed = [src[si], src[si + 1], src[si + 2], src[si + 3]];
    const tol = Math.min(1, Math.max(0, tolerance)) * FULL;
    const matches = (i: number) =>
      Math.abs(src[i] - seed[0]) <= tol &&
      Math.abs(src[i + 1] - seed[1]) <= tol &&
      Math.abs(src[i + 2] - seed[2]) <= tol &&
      Math.abs(src[i + 3] - seed[3]) <= tol;
    const mask = new Uint8Array(w * h);
    if (!contiguous) {
      for (let m = 0; m < mask.length; m++) {
        if (sel && !sel[m]) continue;
        if (matches(m * 4)) mask[m] = 1;
      }
      return mask;
    }
    if (gap > 0) {
      for (let m = 0; m < mask.length; m++) if (matches(m * 4)) mask[m] = 1;
      const region = closeGapsRegion(mask, w, h, sx, sy, gap);
      if (region) {
        if (sel) for (let m = 0; m < region.length; m++) if (!sel[m]) region[m] = 0;
        return region;
      }
      mask.fill(0);
    }
    const stack: number[] = [sx, sy];
    while (stack.length > 0) {
      const y = stack.pop()!;
      const x = stack.pop()!;
      const m = y * w + x;
      if (mask[m] || (sel && !sel[m]) || !matches(m * 4)) continue;
      mask[m] = 1;
      if (x > 0) stack.push(x - 1, y);
      if (x < w - 1) stack.push(x + 1, y);
      if (y > 0) stack.push(x, y - 1);
      if (y < h - 1) stack.push(x, y + 1);
    }
    return mask;
  }

  private computeFill(
    src: Uint8Array | Float32Array,
    sx: number,
    sy: number,
    color: Rgb,
    tolerance: number,
    lock: boolean,
    sel: Uint8Array | null,
    grow = 0,
    gap = 0,
  ): { rect: Rect; before: Uint8Array | Float32Array; after: Uint8Array | Float32Array } | null {
    const { width: w, height: h } = this.doc;
    const float = src instanceof Float32Array;
    const FULL = float ? 1 : 255;
    const mask = this.colorMatchMask(src, sx, sy, tolerance, sel, true, gap);
    if (!mask) return null;

    // Bounding box of the matched region (the fill + grow + history work within it).
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!mask[y * w + x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;

    // Grow the mask outward by `grow` px (4-connected dilation, within the
    // selection) so the fill tucks under anti-aliased edges — closes the 1px
    // halo that otherwise shows between a fill and a brushed outline.
    for (let g = 0; g < grow; g++) {
      const x0 = Math.max(0, minX - 1);
      const x1 = Math.min(w - 1, maxX + 1);
      const y0 = Math.max(0, minY - 1);
      const y1 = Math.min(h - 1, maxY + 1);
      const add: number[] = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const m = y * w + x;
          if (mask[m] || (sel && !sel[m])) continue;
          if (
            (y > 0 && mask[m - w]) ||
            (y < h - 1 && mask[m + w]) ||
            (x > 0 && mask[m - 1]) ||
            (x < w - 1 && mask[m + 1])
          ) {
            add.push(m, x, y);
          }
        }
      }
      for (let i = 0; i < add.length; i += 3) {
        mask[add[i]] = 1;
        const x = add[i + 1];
        const y = add[i + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    const rect: Rect = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
    const before = extractRegion(src, w, rect);
    // Build `after` from `before` (so `src` stays pristine for repeated previews).
    const after = before.slice();
    const enc = (v: number) => (float ? v : Math.round(v));
    const c = float ? rgbToLinear(color) : color; // scene-linear docs store linear-light
    const fr = enc(c[0] * FULL);
    const fg = enc(c[1] * FULL);
    const fb = enc(c[2] * FULL);
    for (let y = 0; y < rect.height; y++) {
      for (let x = 0; x < rect.width; x++) {
        if (!mask[(rect.y + y) * w + (rect.x + x)]) continue;
        const i = (y * rect.width + x) * 4;
        if (lock) {
          const a = after[i + 3]; // premultiply by existing alpha, keep alpha
          after[i] = enc(c[0] * a);
          after[i + 1] = enc(c[1] * a);
          after[i + 2] = enc(c[2] * a);
        } else {
          after[i] = fr;
          after[i + 1] = fg;
          after[i + 2] = fb;
          after[i + 3] = FULL;
        }
      }
    }
    // A partly selected pixel takes the fill only as much as it is selected:
    // after = before + (filled − before) × coverage. Fully selected pixels
    // (every pixel of a hard selection) are left exactly as filled above.
    if (sel) {
      for (let y = 0; y < rect.height; y++) {
        for (let x = 0; x < rect.width; x++) {
          const m = (rect.y + y) * w + (rect.x + x);
          const c = sel[m];
          if (!mask[m] || c === 255) continue;
          const k = c / 255;
          const i = (y * rect.width + x) * 4;
          for (let ch = 0; ch < 4; ch++) after[i + ch] = enc(before[i + ch] + (after[i + ch] - before[i + ch]) * k);
        }
      }
    }
    return { rect, before, after };
  }

  /** `gap` > 0 closes openings up to that many px in the lines (Close gaps). */
  floodFill(point: { x: number; y: number }, color: Rgb, tolerance: number, grow = 0, gap = 0): void {
    if (this.contextLost || this.interactionActive) return;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked || isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return;
    // `gap` only when on, so recordings made before it replay byte-for-byte.
    this.record('floodFill', gap > 0 ? { point, color, tolerance, grow, gap } : { point, color, tolerance, grow });
    const pixels = this.readLayerRegion(layer, this.fullRect());
    const res = this.computeFill(
      pixels,
      Math.floor(point.x),
      Math.floor(point.y),
      color,
      tolerance,
      layer.alphaLock,
      this.selectionCoverage(),
      grow,
      gap,
    );
    if (!res) return;
    this.writeLayerRegion(layer, res.rect, res.after);
    this.history.push(
      this.buildRegionEntry(layer, res.rect, res.before, res.after), 'Fill',
    );
    this.contentChanged();
  }

  // ── ColorDrop: live preview flood-fill (drag-from-swatch), threshold-adjustable,
  // committed on release as a single history entry. ──
  private colorDrop: {
    layer: Layer;
    original: Uint8Array | Float32Array;
    last: { rect: Rect; before: Uint8Array | Float32Array; after: Uint8Array | Float32Array } | null;
  } | null = null;

  get colorDropActive(): boolean {
    return this.colorDrop !== null;
  }

  /** Start a ColorDrop preview session on the active layer. Returns false if it
   *  can't fill here (no/locked/hidden/text layer, or lost context). */
  beginColorDrop(point: { x: number; y: number }, color: Rgb, tolerance: number, grow = 0, gap = 0): boolean {
    if (this.contextLost || this.interactionActive || this.colorDrop) return false;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked || isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return false;
    this.colorDrop = { layer, original: this.readLayerRegion(layer, this.fullRect()), last: null };
    this.updateColorDrop(point, color, tolerance, grow, gap);
    return true;
  }

  /** Re-preview at a new seed / threshold (no history; caller schedules a render). */
  updateColorDrop(point: { x: number; y: number }, color: Rgb, tolerance: number, grow = 0, gap = 0): void {
    const s = this.colorDrop;
    if (!s) return;
    const { width: w } = this.doc;
    // Restore the previous preview region to the original before re-filling.
    if (s.last) this.writeLayerRegion(s.layer, s.last.rect, extractRegion(s.original, w, s.last.rect));
    const res = this.computeFill(
      s.original,
      Math.floor(point.x),
      Math.floor(point.y),
      color,
      tolerance,
      s.layer.alphaLock,
      this.selectionCoverage(),
      grow,
      gap,
    );
    if (res) {
      this.writeLayerRegion(s.layer, res.rect, res.after);
      s.last = res;
    } else {
      s.last = null;
    }
  }

  /** Commit the previewed fill as one undo entry. */
  commitColorDrop(): void {
    const s = this.colorDrop;
    this.colorDrop = null;
    if (!s || !s.last) return;
    this.history.push(
      this.buildRegionEntry(s.layer, s.last.rect, s.last.before, s.last.after), 'Color drop',
    );
    this.contentChanged();
  }

  /** Abort the preview, restoring the original pixels. */
  cancelColorDrop(): void {
    const s = this.colorDrop;
    this.colorDrop = null;
    if (!s || !s.last) return;
    const { width: w } = this.doc;
    this.writeLayerRegion(s.layer, s.last.rect, extractRegion(s.original, w, s.last.rect));
    this.options.onNeedsRender?.();
  }

  /**
   * "Fill mode" (Alchemy-style): fill the closed polygon traced by `points`
   * (document space) with a solid colour — the stroke is treated as a
   * silhouette, brush texture ignored. Even-odd rasterization with an implicit
   * close, so self-crossing scribbles fill their pockets. Confined to the
   * committed selection; honours alpha lock. Commits as one undo entry.
   *
   * `symmetry` replicates the silhouette through the active symmetry transforms
   * (mirror / mandala) — each transformed copy is rasterized into the same mask,
   * so the mirrored fills land in one undo entry.
   *
   * `opacity` is the brush Opacity slider (0..1). The fill composites at
   * `coverage × opacity` rather than overwriting, so a translucent fill reads
   * as translucent and overlapping fills build up (v0.164.4 — before that it
   * always committed opaque and the slider did nothing here). It defaults to a
   * fully opaque fill, which is what recordings made before then replay as.
   *
   * `erase` (Lasso Erase, v0.258.0) erases the enclosed area instead, at
   * coverage × opacity; it does nothing on an alpha-locked layer, like the
   * eraser brush. `antialias: false` gives the shape a hard edge. Both are
   * recorded only when set, so older recordings replay as they were made.
   */
  fillShape(
    points: { x: number; y: number }[],
    color: Rgb,
    symmetry?: SymmetryTransform[],
    opacity = 1,
    opts: { erase?: boolean; antialias?: boolean } = {},
  ): void {
    if (this.contextLost || this.interactionActive) return;
    if (points.length < 3) return;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked || isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return;
    const erase = opts.erase === true;
    const antialias = opts.antialias !== false;
    if (erase && layer.alphaLock) return;
    this.record('fillShape', { points, color, symmetry, opacity, ...(erase ? { erase: true } : {}), ...(antialias ? {} : { antialias: false }) });
    const { width: w, height: h } = this.doc;

    // Rasterize the closed path (and each symmetry copy) into one anti-aliased
    // 0..255 coverage mask — so the silhouette's edge is as smooth as the
    // brush's own, and copies merge with max rather than darkening a shared
    // edge twice — then find its bounds (intersected with the selection).
    const mask = new Uint8Array(w * h);
    if (symmetry && symmetry.length > 0) {
      for (const tf of symmetry) {
        rasterizePolygonCoverage(mask, w, h, points.map((p) => applyTransform(tf, p.x, p.y)));
      }
    } else {
      rasterizePolygonCoverage(mask, w, h, points);
    }
    if (!antialias) hardCoverage(mask);
    const sel = this.selectionCoverage();
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const m = y * w + x;
        if (!mask[m]) continue;
        if (sel && sel[m] !== 255) {
          // Shape coverage × selection coverage (unselected → 0).
          mask[m] = Math.round((mask[m] * sel[m]) / 255);
          if (!mask[m]) continue;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX) return; // polygon fell entirely outside the doc / selection

    const rect: Rect = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
    const pixels = this.readLayerRegion(layer, rect);
    const before = pixels.slice();

    // Premultiplied source-over at coverage × opacity; alpha lock recolours in
    // place. Works in the buffer's native scale (float 0..1 linear-light, bytes
    // 0..255 sRGB) — see engine/color/fill-blend.ts.
    if (erase) blendCoverageErase(pixels, rect, mask, w, opacity);
    else blendCoverageFill(pixels, rect, mask, w, color, opacity, layer.alphaLock);
    this.writeLayerRegion(layer, rect, pixels);
    this.history.push(
      this.buildRegionEntry(layer, rect, before, pixels), erase ? 'Lasso erase' : 'Fill shape',
    );
    this.contentChanged();
  }

  // ── Transform tool (translate / scale / rotate the active layer or selection) ──

  private transformState: {
    /** Every layer the gesture is moving — one for the ordinary case, several
     *  for a multi-layer selection. They share one transform, so the box, the
     *  matrix and the distort/warp lattices below are session-wide. */
    targets: TransformTarget[];
    /** Selection mask saved so cancel can restore it. */
    savedSelection: Uint8Array | null;
    /** Bounding box (doc px) of the content being transformed — for the UI box.
     *  The union across targets, so the handles enclose everything that moves. */
    bounds: Rect;
    t: DocTransform;
    /** Free 4-corner distort destination (doc px, order TL,TR,BR,BL). Null =
     *  affine mode (`t`); set ⇒ projective distort. */
    quad: { x: number; y: number }[] | null;
    /** Mesh-warp control lattice: 4×4 points (row-major), doc px. Null = not in
     *  warp mode. Mutually exclusive with `quad`. */
    warp: { x: number; y: number }[] | null;
    /** Manga frames moving with the gesture (v0.256.4): each panel's outline
     *  when it began. The outline follows the affine part of the transform;
     *  distort and warp reshape only the art. */
    panels: { group: LayerGroup; before: { x: number; y: number }[] }[];
  } | null = null;

  get moveActive(): boolean {
    return this.transformState !== null;
  }

  /** Untransformed bounds (doc px) of the content in the active transform session. */
  get transformBounds(): Rect | null {
    return this.transformState?.bounds ?? null;
  }

  /** True while the active transform session is in free 4-corner distort mode. */
  get distortActive(): boolean {
    return this.transformState?.quad != null;
  }

  /** Current distort destination corners (doc px, TL,TR,BR,BL), or null. */
  get distortCorners(): { x: number; y: number }[] | null {
    return this.transformState?.quad ?? null;
  }

  /** True when any distort corner has moved from its starting bbox position. */
  private quadMovedFrom(b: Rect, quad: { x: number; y: number }[]): boolean {
    const ref = [
      { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y },
      { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height },
    ];
    return quad.some((p, i) => Math.abs(p.x - ref[i].x) > 1e-3 || Math.abs(p.y - ref[i].y) > 1e-3);
  }

  /** True when any warp control point has moved from its starting lattice spot. */
  private warpMovedFrom(b: Rect, warp: { x: number; y: number }[]): boolean {
    return warp.some((p, i) => {
      const c = i % WARP_N, r = (i / WARP_N) | 0;
      const rx = b.x + (b.width * c) / (WARP_N - 1);
      const ry = b.y + (b.height * r) / (WARP_N - 1);
      return Math.abs(p.x - rx) > 1e-3 || Math.abs(p.y - ry) > 1e-3;
    });
  }

  /** Switch the active session into free 4-corner distort, seeding the quad from
   *  the content bounds (so it starts as an identity transform). */
  beginDistort(): void {
    const s = this.transformState;
    if (!s || s.quad) return;
    const b = s.bounds;
    s.quad = [
      { x: b.x, y: b.y },
      { x: b.x + b.width, y: b.y },
      { x: b.x + b.width, y: b.y + b.height },
      { x: b.x, y: b.y + b.height },
    ];
    s.t = { dx: 0, dy: 0, scale: 1, rotation: 0 }; // distort ignores the affine part
    this.redrawTransformed();
    this.options.onNeedsRender?.();
  }

  /** Update the distort destination corners (doc px, TL,TR,BR,BL) and re-preview. */
  setDistortCorners(corners: { x: number; y: number }[]): void {
    const s = this.transformState;
    if (!s || !s.quad || corners.length !== 4 || this.contextLost) return;
    s.quad = corners.map((p) => ({ x: p.x, y: p.y }));
    this.redrawTransformed();
    this.options.onNeedsRender?.();
  }

  /** True while the active session is in mesh-warp mode. */
  get warpActive(): boolean {
    return this.transformState?.warp != null;
  }

  /** Current 4×4 warp control lattice (doc px, row-major), or null. */
  get warpPoints(): { x: number; y: number }[] | null {
    return this.transformState?.warp ?? null;
  }

  /** Switch the active session into mesh warp, seeding a 4×4 control lattice over
   *  the content bounds (so it starts as an identity transform). */
  beginWarp(): void {
    const s = this.transformState;
    if (!s || s.warp) return;
    const b = s.bounds;
    const pts: { x: number; y: number }[] = [];
    for (let r = 0; r < WARP_N; r++) {
      for (let c = 0; c < WARP_N; c++) {
        pts.push({ x: b.x + (b.width * c) / (WARP_N - 1), y: b.y + (b.height * r) / (WARP_N - 1) });
      }
    }
    s.warp = pts;
    s.quad = null;
    s.t = { dx: 0, dy: 0, scale: 1, rotation: 0 };
    this.redrawTransformed();
    this.options.onNeedsRender?.();
  }

  /** Update the warp control lattice (doc px, row-major 4×4) and re-preview. */
  setWarpPoints(points: { x: number; y: number }[]): void {
    const s = this.transformState;
    if (!s || !s.warp || points.length !== WARP_N * WARP_N || this.contextLost) return;
    s.warp = points.map((p) => ({ x: p.x, y: p.y }));
    this.redrawTransformed();
    this.options.onNeedsRender?.();
  }

  /** Sample the warp lattice at (u,v) ∈ [0,1]² via bicubic Catmull-Rom (smooth,
   *  interpolating). The lattice is WARP_N×WARP_N, so WARP_N−1 spline segments. */
  private sampleWarp(pts: { x: number; y: number }[], u: number, v: number): { x: number; y: number } {
    const seg = WARP_N - 1;
    const at = (cx: number, cy: number) => {
      const ix = cx < 0 ? 0 : cx > WARP_N - 1 ? WARP_N - 1 : cx;
      const iy = cy < 0 ? 0 : cy > WARP_N - 1 ? WARP_N - 1 : cy;
      return pts[iy * WARP_N + ix];
    };
    const cr = (a: number, b: number, c: number, d: number, t: number) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    };
    const gx = u * seg, ix = Math.min(seg - 1, Math.max(0, Math.floor(gx))), tx = gx - ix;
    const gy = v * seg, iy = Math.min(seg - 1, Math.max(0, Math.floor(gy))), ty = gy - iy;
    const rowAt = (cy: number, axis: 'x' | 'y') =>
      cr(at(ix - 1, cy)[axis], at(ix, cy)[axis], at(ix + 1, cy)[axis], at(ix + 2, cy)[axis], tx);
    return {
      x: cr(rowAt(iy - 1, 'x'), rowAt(iy, 'x'), rowAt(iy + 1, 'x'), rowAt(iy + 2, 'x'), ty),
      y: cr(rowAt(iy - 1, 'y'), rowAt(iy, 'y'), rowAt(iy + 1, 'y'), rowAt(iy + 2, 'y'), ty),
    };
  }

  /**
   * Start a transform session. With a selection, only the selected pixels
   * are lifted (the selection itself is consumed — restored on cancel).
   *
   * `ids` moves several layers under one gesture (the Layers panel's
   * multi-selection). They are lifted independently and share the transform, so
   * the layers stay layers — nothing is flattened into a composite. Ids that
   * can't be moved (missing, hidden, locked, a group) are dropped; with none
   * left, or no `ids` at all, this falls back to the active layer.
   */
  beginTransform(ids?: string[], ignoreSelection = false, panelIds: string[] = []): void {
    if (this.contextLost || this.activeStroke || this.transformState || this.smudgeState) return;
    this.dryWet(); // transforms must not race the settle writes

    const movable = (l: Layer | null | undefined): l is Layer =>
      !!l && l.visible && !l.locked;
    const picked = (ids ?? [])
      .map((id) => this.paintLayerById(id))
      .filter(movable);
    // Manga frames that move with the gesture (v0.256.4): a selected panel
    // moves its frame, border and art together; its Border alone moves the
    // frame and leaves the art where it is (the Panel tool's frame drag).
    const panels: { group: LayerGroup; before: { x: number; y: number }[] }[] = [];
    for (const id of panelIds) {
      const node = this.findNode(id)?.node;
      if (node && isGroup(node) && node.panel && node.visible && !panels.some((p) => p.group === node)) {
        panels.push({ group: node, before: node.panel.outline.map((q) => ({ ...q })) });
      }
    }
    const layers = picked.length || panels.length ? picked : [this.activeLayer()].filter(movable);
    if (!layers.length && !panels.length) return;
    // A text layer whose font is missing is not moved: its text would be
    // redrawn in a fallback font (R5). Convert it to a paint layer first.
    if (layers.some((l) => this.refuseMissingFont(l))) return;

    // `ignoreSelection` moves whole layers with a marquee still live — the
    // Align panel needs the selection as its TARGET rect, so consuming it the
    // way a hand-dragged transform does would delete the thing being aligned to.
    const mask = ignoreSelection ? null : this.activeSelectionTexture();
    const savedSelection = mask ? this.selectionBase : null;
    const targets = layers.map((layer) => this.liftTransformTarget(layer, mask));
    // The handle box encloses everything that moves: the selection bbox when
    // selecting (shared by every layer), else the union of their content bboxes.
    const frameRects = panels.map((p) => outlineRect(p.before));
    const bounds = !ignoreSelection && this.selectionBase
      ? this.maskBoundsRect(this.selectionCoverage()!)
      : unionRect([...targets.map((t) => this.transformTargetBounds(t)), ...frameRects]) ?? this.fullRect();

    if (mask) this.clearSelection(); // the lifted pixels carry the selection with them

    this.transformState = {
      targets,
      savedSelection,
      bounds,
      t: { dx: 0, dy: 0, scale: 1, rotation: 0 },
      quad: null,
      warp: null,
      panels,
    };
  }

  /** Put each moving frame where the transform takes it (no history: the
   *  gesture pushes one entry when it ends). Distort and warp leave it. */
  private previewPanelMoves(): void {
    const s = this.transformState;
    if (!s || s.panels.length === 0) return;
    const m = s.quad || s.warp ? null : docTransformAffine(s.t, this.doc.width, this.doc.height);
    for (const p of s.panels) {
      const outline = m ? p.before.map((q) => ({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f })) : p.before;
      if (p.group.panel) p.group.panel = { ...p.group.panel, outline: outline.map((q) => ({ ...q })) };
    }
    this.rebuildPanelBorders();
    this.contentChanged();
  }

  /** Every moving frame back where it began (a cancelled or empty gesture). */
  private restorePanelMoves(s: NonNullable<typeof this.transformState>): void {
    if (s.panels.length === 0) return;
    for (const p of s.panels) {
      if (p.group.panel) p.group.panel = { ...p.group.panel, outline: p.before.map((q) => ({ ...q })) };
    }
    this.rebuildPanelBorders();
  }

  /** Lift one layer into a transform target: snapshot, content, rest, relief. */
  private liftTransformTarget(layer: Layer, mask: WebGLTexture | null): TransformTarget {
    const gl = this.gl;
    const before = this.readLayerRegion(layer, this.fullRect());

    // Dedicated targets — scratch is shared with autosave/eyedropper.
    const contentTexture = createTexture(gl, this.doc.width, this.doc.height);
    const contentFramebuffer = createFramebuffer(gl, contentTexture);
    let restTexture: WebGLTexture | null = null;
    let restFramebuffer: WebGLFramebuffer | null = null;

    if (mask) {
      // Split: content = layer × mask, rest = layer × (1 − mask).
      this.compositor.drawTextureMasked(contentFramebuffer, layer.texture, this.doc, mask, true);
      restTexture = createTexture(gl, this.doc.width, this.doc.height);
      restFramebuffer = createFramebuffer(gl, restTexture);
      this.compositor.drawTextureMasked(restFramebuffer, layer.texture, this.doc, mask, false);
    } else {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, contentFramebuffer);
      gl.blitFramebuffer(
        0, 0, this.doc.width, this.doc.height,
        0, 0, this.doc.width, this.doc.height,
        gl.COLOR_BUFFER_BIT, gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // Lift the impasto height field in step with the pixels — split by the same
    // selection mask (while it's still live, before clearSelection) so a
    // marquee/lasso transform moves only the selected relief. `heightBefore` lets
    // the commit make the field move undoable.
    const hasHeight = !!this.heightRenderer.get(layer.id);
    const heightBefore = hasHeight ? this.heightRenderer.readField(layer.id) : null;
    const heightContent = hasHeight && this.heightRenderer.beginFieldTransform(layer.id, mask);

    // Off-canvas pixels (round 22). A selection only ever covers the canvas, so
    // with one the overflow is part of the unselected rest and stays put;
    // without one it moves with everything else, from an expanded source.
    const overflowBefore = this.overflowOf(layer);
    const restOverflow = mask ? overflowBefore : null;
    const source = !mask && overflowBefore ? this.overflowSource(contentFramebuffer, overflowBefore) : null;

    return {
      layer,
      before,
      contentTexture,
      contentFramebuffer,
      restTexture,
      restFramebuffer,
      heightContent,
      heightBefore,
      overflowBefore,
      restOverflow,
      source,
    };
  }

  /** A layer's off-canvas pixels, for the kinds that keep them (plain paint
   *  layers — text/path layers are vector and re-rasterize instead). */
  private overflowOf(layer: Layer): LayerOverflow | null {
    if (isTextLayer(layer) || isPathLayer(layer) || layer.adjustmentKind) return null;
    return layer.overflow ?? null;
  }

  /** A texture holding a layer's canvas pixels AND its overflow, covering
   *  canvas ∪ overflow (clamped to the GPU limit), for a transform to sample. */
  private overflowSource(
    contentFramebuffer: WebGLFramebuffer,
    ov: LayerOverflow,
  ): { texture: WebGLTexture; framebuffer: WebGLFramebuffer; rect: Rect } {
    const gl = this.gl;
    const { width: w, height: h } = this.doc;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const rect = clampRenderRect(unionRects(this.fullRect(), ov.rect)!, w, h, maxTex);
    const texture = createTexture(gl, rect.width, rect.height);
    const framebuffer = createFramebuffer(gl, texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Overflow FIRST, canvas over it. Both writes replace rather than blend, and
    // an overflow's rect can straddle the canvas with zeros there (a ring left by
    // a scale-up covers all of it) — uploaded last, those zeros erased the canvas
    // pixels, so moving the layer back in brought only the off-canvas part.
    this.uploadIntoRect(texture, rect, ov.rect, ov.pixels);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, contentFramebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    gl.blitFramebuffer(
      0, 0, w, h,
      -rect.x, -rect.y, w - rect.x, h - rect.y,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, framebuffer, rect };
  }

  /** Upload `pixels` (covering doc rect `r`) into a texture that covers doc
   *  rect `texRect`, keeping only the overlap. */
  private uploadIntoRect(texture: WebGLTexture, texRect: Rect, r: Rect, pixels: Uint8Array | Float32Array): void {
    const x0 = Math.max(texRect.x, r.x);
    const y0 = Math.max(texRect.y, r.y);
    const x1 = Math.min(texRect.x + texRect.width, r.x + r.width);
    const y1 = Math.min(texRect.y + texRect.height, r.y + r.height);
    if (x1 <= x0 || y1 <= y0) return;
    const sub = x0 === r.x && y0 === r.y && x1 - x0 === r.width && y1 - y0 === r.height
      ? pixels
      : extractRegion(pixels, r.width, { x: x0 - r.x, y: y0 - r.y, width: x1 - x0, height: y1 - y0 });
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(
      gl.TEXTURE_2D, 0, x0 - texRect.x, y0 - texRect.y, x1 - x0, y1 - y0,
      gl.RGBA, sub instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, sub,
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** A transform target's handle box: its pixels, or for a path layer its path
   *  geometry — an unstroked work path has no pixels at all, and the box has
   *  to be the path, not the whole canvas. */
  private transformTargetBounds(t: TransformTarget): Rect {
    if (isPathLayer(t.layer)) {
      const b = pathSpecsBounds(t.layer.paths!);
      if (b && b.width > 0 && b.height > 0) {
        const x = Math.floor(b.x);
        const y = Math.floor(b.y);
        return { x, y, width: Math.ceil(b.x + b.width) - x, height: Math.ceil(b.y + b.height) - y };
      }
    }
    // Off-canvas pixels move too, so the handle box reaches out over them.
    if (t.source && t.overflowBefore) {
      return unionRects(contentBounds(t.before, this.doc.width, this.doc.height), t.overflowBefore.rect)!;
    }
    return this.nonEmptyBounds(t.before);
  }

  /** Bounding box of non-transparent pixels; the full doc if the layer is empty. */
  private nonEmptyBounds(pixels: Uint8Array | Float32Array): Rect {
    const { width: w, height: h } = this.doc;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (pixels[(y * w + x) * 4 + 3] !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return this.fullRect();
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  }

  /** Bounding box of a selection mask (doc full if empty). */
  private maskBoundsRect(mask: Uint8Array): Rect {
    const { width: w, height: h } = this.doc;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (mask[y * w + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return this.fullRect();
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  }

  /** Update the session's cumulative transform; redraws the preview. */
  setTransformParams(t: DocTransform): void {
    const s = this.transformState;
    if (!s || this.contextLost) return;
    const pureTranslate =
      t.scale === 1 && t.rotation === 0 && (t.scaleY === undefined || t.scaleY === 1);
    s.t = pureTranslate ? { ...t, dx: Math.round(t.dx), dy: Math.round(t.dy) } : { ...t };
    this.redrawTransformed();
    this.options.onNeedsRender?.();
  }

  /** Re-rasterize a text layer's transformed specs into its texture (live, crisp). */
  private previewTextTransform(target: TransformTarget, t: DocTransform): void {
    const transformed = (target.layer.texts ?? []).map((spec) => this.transformSpec(spec, t));
    const { canvas } = rasterizeTexts(transformed, this.doc.width, this.doc.height);
    this.uploadCanvasToLayer(target.layer, canvas);
  }

  /**
   * Can this target preview as crisp re-rasterized text rather than as stretched
   * pixels? Only for a uniform, unmirrored scale with no selection split — a
   * mirror is a negative scale, and a negative scale is not a font size, so
   * `transformSpec` would hand the rasterizer `fontSizePx: -48`.
   */
  private textPreviewable(target: TransformTarget, t: DocTransform): boolean {
    const uniform = t.scaleY === undefined || Math.abs(t.scaleY - t.scale) <= 1e-4;
    return isTextLayer(target.layer) && uniform && !isMirrored(t) && !target.restTexture;
  }

  /** Commit the transform (history entry covers the whole layer). */
  /**
   * Wrap a pixel history entry so undo/redo also restore the layer's impasto
   * height field (which lives outside the pixel history in `HeightRenderer`).
   * `heightBefore` is the R channel captured before the op; the after-state is
   * read from the live field now. A null snapshot means "no field then/now" →
   * release on that side. Used by ops that move or clear relief (transform,
   * clearLayer) so undo doesn't strand the pixels and the relief out of sync.
   */
  private withHeightHistory(
    base: HistoryEntry,
    layerId: string,
    heightBefore: Float32Array | null,
  ): HistoryEntry {
    const w = this.doc.width;
    const h = this.doc.height;
    const heightAfter = this.heightRenderer.readField(layerId);
    const restore = (r: Float32Array | null): void => {
      if (r) this.heightRenderer.uploadField(layerId, w, h, r);
      else this.heightRenderer.release(layerId);
    };
    return {
      get bytes() {
        return base.bytes + ((heightBefore?.length ?? 0) + (heightAfter?.length ?? 0)) * 4;
      },
      undo: () => {
        base.undo();
        restore(heightBefore);
        this.contentChanged();
      },
      redo: () => {
        base.redo();
        restore(heightAfter);
        this.contentChanged();
      },
    };
  }

  /**
   * The per-stroke sibling of {@link withHeightHistory}: wrap a stroke's pixel
   * entry so undo/redo also restore the relief the eraser carved out of `rect`.
   * Region-scoped on purpose — a whole-field snapshot is doc-sized, far too much
   * to retain per stroke, while the rect is the one the stroke already snapshots
   * pixels for (and one float channel, so a quarter of that read).
   *
   * Painting strokes use it too, with the region their dabs touched (see
   * HeightRenderer.snapshot), so undoing an impasto stroke removes its ridges.
   *
   * A null snapshot on either side (no field, or float readback unsupported)
   * leaves the pixel entry untouched: the relief change still happened, it just
   * isn't undoable.
   */
  private withHeightRegionHistory(
    base: HistoryEntry,
    layerId: string,
    rect: Rect,
    heightBefore: Float32Array | null,
  ): HistoryEntry {
    const heightAfter = heightBefore ? this.heightRenderer.readFieldRegion(layerId, rect) : null;
    if (!heightBefore || !heightAfter) return base;
    const restore = (r: Float32Array): void => {
      this.heightRenderer.uploadFieldRegion(layerId, rect, r);
    };
    return {
      get bytes() {
        return base.bytes + (heightBefore.length + heightAfter.length) * 4;
      },
      undo: () => {
        base.undo();
        restore(heightBefore);
        this.contentChanged();
      },
      redo: () => {
        base.redo();
        restore(heightAfter);
        this.contentChanged();
      },
    };
  }

  endTransform(): void {
    const s = this.transformState;
    if (!s) return;
    this.transformState = null;
    let moved = this.contextLost; // a lost context keeps the old behaviour
    if (!this.contextLost) {
      const { dx, dy, scale, scaleY, rotation } = s.t;
      const nonUniform =
        (scaleY !== undefined && Math.abs(scaleY - scale) > 1e-4) || isMirrored(s.t);
      const quadMoved = !!s.quad && this.quadMovedFrom(s.bounds, s.quad);
      const warpMoved = !!s.warp && this.warpMovedFrom(s.bounds, s.warp);
      const affineMoved =
        dx !== 0 || dy !== 0 || scale !== 1 || rotation !== 0 || (scaleY !== undefined && scaleY !== 1);
      moved = quadMoved || warpMoved || affineMoved;
      if (!moved) {
        // Nothing moved: put every layer back exactly as it was. The preview
        // redraws content OVER the lifted remainder, which only recombines
        // exactly for a hard selection — under a soft or feathered one it
        // lost a little alpha, and with no history entry that loss couldn't
        // be undone (v0.195.1).
        for (const target of s.targets) this.writeLayerRegion(target.layer, this.fullRect(), target.before);
      }
      // A frame follows only the affine part: distort and warp leave it.
      if (!affineMoved || quadMoved || warpMoved) this.restorePanelMoves(s);
      // One gesture ⇒ one undo step, however many layers moved.
      if (quadMoved || warpMoved) {
        // Distort/warp always bake to pixels (no resolution-independent text path).
        this.record(warpMoved ? 'warp' : 'distort', warpMoved ? { points: s.warp } : { corners: s.quad });
        this.history.transact(() => {
          for (const target of s.targets) this.commitTransformedPixels(s, target);
        }, 'Transform');
      } else if (affineMoved) {
        this.record('transform', { t: s.t });
        this.history.transact(() => {
          for (const target of s.targets) {
            if (isTextLayer(target.layer) && !nonUniform) {
              // Text stays resolution-independent: bake the transform into the
              // specs and re-rasterize crisply (not the stretched preview).
              this.commitTextTransform(target, s.t);
            } else if (isPathLayer(target.layer)) {
              // Paths take any affine map exactly — Free Transform Path (round
              // 21). Baking them to pixels here lost the path, and an unstroked
              // work path with it.
              this.commitPathTransform(target, s.t);
            } else {
              this.commitTransformedPixels(s, target);
            }
            // A linked vector mask follows the layer's affine move (a mask
            // Photoshop "unlinked" stays put; distort/warp can't be a path and
            // leave it as it is).
            this.commitVectorMaskTransform(target.layer, docTransformAffine(s.t, this.doc.width, this.doc.height));
          }
          this.commitPanelMoves(s);
        }, 'Transform');
      }
      this.disposeTransformTargets(s);
    }
    // Keep the moved height field (its own version bump lets autosave re-encode);
    // the wrapped history entry above carries the field for undo/redo. Nothing
    // moved ⇒ restore it, like the pixels.
    this.heightRenderer.endFieldTransform(moved);
    this.contentChanged();
  }

  /**
   * Bake one target's transformed pixels into its layer and push the matching
   * history entry. Text/path layers rasterize (their objects can't express the
   * transform); everything else is a region entry, wrapped to carry the impasto
   * field when the layer has relief.
   */
  private commitTransformedPixels(s: NonNullable<typeof this.transformState>, target: TransformTarget): void {
    const after = this.readLayerRegion(target.layer, this.fullRect());
    if (isTextLayer(target.layer) || isPathLayer(target.layer)) {
      // A non-uniform text stretch can't be a font size, and path layers don't
      // (yet) transform their specs → bake to pixels.
      this.pushRasterizingEntry(target.layer, this.fullRect(), target.before, after, 'Transform');
      return;
    }
    const base = this.buildRegionEntry(target.layer, this.fullRect(), target.before, after);
    const withHeight = target.heightContent
      ? this.withHeightHistory(base, target.layer.id, target.heightBefore)
      : base;
    // Whatever now lies past the canvas edge is kept, not deleted (round 22).
    const overflowAfter = target.layer.adjustmentKind ? target.overflowBefore : this.transformedOverflow(s, target);
    this.history.push(this.withOverflowHistory(withHeight, target.layer, target.overflowBefore, overflowAfter), 'Transform');
  }

  /** Map a layer's linked vector mask through an affine, one undo entry
   *  (inside the transform's transaction). No-op without one. */
  private commitVectorMaskTransform(layer: Layer, m: Affine): void {
    const prev = layer.vectorMask;
    if (!prev || prev.unlinked) return;
    const next = transformVectorMask(prev, [m.a, m.b, m.c, m.d, m.e, m.f]);
    const apply = (v: VectorMaskSpec) => {
      layer.vectorMask = cloneVectorMask(v);
      this.layersChanged();
    };
    apply(next);
    this.history.push({ bytes: 256, undo: () => apply(prev), redo: () => apply(next) }, 'Transform mask');
  }

  /**
   * Apply a (uniform-scale) DocTransform to each text object and re-rasterize, so
   * a moved/scaled/rotated text layer stays crisp and editable. One undo entry
   * restores both the pixels and the pre-transform specs.
   */
  private commitTextTransform(target: TransformTarget, t: DocTransform): void {
    const layer = target.layer;
    const prevTexts = layer.texts!;
    const newTexts = prevTexts.map((spec) => this.transformSpec(spec, t));
    layer.texts = newTexts;
    layer.name = this.textLayerName(newTexts);
    this.renderTextLayer(layer);
    const after = this.readLayerRegion(layer, this.fullRect());
    const entry = this.buildRegionEntry(layer, this.fullRect(), target.before, after);
    this.history.push({
      get bytes() {
        return entry.bytes;
      },
      undo: () => {
        entry.undo();
        layer.texts = prevTexts;
        layer.name = this.textLayerName(prevTexts);
        this.layersChanged();
      },
      redo: () => {
        entry.redo();
        layer.texts = newTexts;
        layer.name = this.textLayerName(newTexts);
        this.layersChanged();
      },
    }, 'Transform text');
    this.layersChanged();
    this.contentChanged();
  }

  /** Map every path on a path layer through the transform and re-rasterize —
   *  the path counterpart of {@link commitTextTransform}, one undo entry. */
  private commitPathTransform(target: TransformTarget, t: DocTransform): void {
    const layer = target.layer;
    const prevPaths = layer.paths!;
    const m = docTransformAffine(t, this.doc.width, this.doc.height);
    const newPaths = prevPaths.map((spec) => affinePathSpec(spec, m));
    layer.paths = newPaths;
    this.renderPathLayer(layer);
    const after = this.readLayerRegion(layer, this.fullRect());
    const entry = this.buildRegionEntry(layer, this.fullRect(), target.before, after);
    this.history.push({
      get bytes() {
        return entry.bytes;
      },
      undo: () => {
        entry.undo();
        layer.paths = prevPaths;
        this.layersChanged();
      },
      redo: () => {
        entry.redo();
        layer.paths = newPaths;
        this.layersChanged();
      },
    }, 'Transform paths');
    this.layersChanged();
    this.contentChanged();
  }

  /**
   * Map a text object through a DocTransform (about the document centre, the same
   * pivot the pixel preview uses). Scale is treated as uniform `t.scale` — drives
   * font size, tracking and wrap width; the anchor moves like the pixels do.
   */
  private transformSpec(spec: TextSpec, t: DocTransform): TextSpec {
    const { width: w, height: h } = this.doc;
    const k = t.scale;
    const sy = t.scaleY ?? t.scale;
    const cos = Math.cos(t.rotation);
    const sin = Math.sin(t.rotation);
    const rx = spec.x - w / 2;
    const ry = spec.y - h / 2;
    return {
      ...spec,
      x: w / 2 + (cos * k * rx - sin * sy * ry) + t.dx,
      y: h / 2 + (sin * k * rx + cos * sy * ry) + t.dy,
      fontSizePx: spec.fontSizePx * k,
      runs: scaleRunSizes(spec.runs, k),
      letterSpacing: spec.letterSpacing * k,
      boxWidth: spec.boxWidth !== undefined ? spec.boxWidth * k : undefined,
      rotation: spec.rotation + t.rotation,
    };
  }

  /** Abort, restoring the layer pixels and the selection. */
  cancelTransform(): void {
    const s = this.transformState;
    if (!s) return;
    this.transformState = null;
    if (!this.contextLost) {
      for (const t of s.targets) this.writeLayerRegion(t.layer, this.fullRect(), t.before);
      this.restorePanelMoves(s);
      if (s.savedSelection) {
        this.selectionBase = s.savedSelection;
        this.uploadSelectionMask(s.savedSelection);
      }
      this.disposeTransformTargets(s);
    }
    // Restore the height field to its pre-transform snapshot.
    this.heightRenderer.endFieldTransform(false);
    this.options.onNeedsRender?.();
  }

  /** One history entry per moved frame, inside the gesture's transaction:
   *  undo puts the frame (and its border) back with the art. */
  private commitPanelMoves(s: NonNullable<typeof this.transformState>): void {
    for (const p of s.panels) {
      const group = p.group;
      if (!group.panel) continue;
      const from = p.before.map((q) => ({ ...q }));
      const to = group.panel.outline.map((q) => ({ ...q }));
      const set = (pts: { x: number; y: number }[]) => {
        if (!group.panel) return;
        group.panel = { ...group.panel, outline: pts.map((q) => ({ ...q })) };
        this.rebuildPanelBorders();
        this.contentChanged();
      };
      this.record('setPanelOutline', { groupId: group.id, outline: to });
      this.history.push({ bytes: 64, undo: () => set(from), redo: () => set(to) }, 'Panel outline');
    }
  }

  private disposeTransformTargets(s: NonNullable<typeof this.transformState>): void {
    for (const t of s.targets) {
      this.gl.deleteFramebuffer(t.contentFramebuffer);
      this.gl.deleteTexture(t.contentTexture);
      if (t.restFramebuffer) this.gl.deleteFramebuffer(t.restFramebuffer);
      if (t.restTexture) this.gl.deleteTexture(t.restTexture);
      if (t.source) {
        this.gl.deleteFramebuffer(t.source.framebuffer);
        this.gl.deleteTexture(t.source.texture);
      }
    }
  }

  private redrawTransformed(): void {
    const s = this.transformState;
    if (!s) return;
    for (const target of s.targets) {
      if (this.textPreviewable(target, s.t)) this.previewTextTransform(target, s.t);
      else this.redrawTransformedTarget(target);
    }
    // Move the impasto height fields in step, so relief stays glued to the paint.
    // Their own dedicated shader (not the colour compositor) transforms the R
    // channel raw — mirroring the pixel geometry above. Every target moves
    // through the same cells, because one gesture drives them all.
    if (s.targets.some((t) => t.heightContent)) {
      this.heightRenderer.redrawFieldTransform(this.heightTransformCells());
    }
    this.previewPanelMoves();
  }

  private redrawTransformedTarget(target: TransformTarget): void {
    const s = this.transformState;
    if (!s) return;
    if (!s.quad && !s.warp && isIdentityTransform(s.t)) {
      // At rest the layer is exactly its snapshot. Drawing content over the
      // remainder would show a faint hole under a soft selection.
      this.writeLayerRegion(target.layer, this.fullRect(), target.before);
      return;
    }
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.layer.framebuffer);
    gl.viewport(0, 0, this.doc.width, this.doc.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (target.restTexture) {
      this.compositor.drawTextureOnto(target.layer.framebuffer, target.restTexture, this.doc, 1, 'normal');
    }
    this.drawTransformSource(s, target, target.layer.framebuffer, this.fullRect());
  }

  /**
   * Draw a target's moving content through the session's transform into
   * `dst` (a framebuffer covering doc rect `dstRect`). The canvas preview and
   * the off-canvas commit render (round 22) are the same draw with a different
   * destination rect, so what lands outside matches the preview exactly.
   */
  private drawTransformSource(
    s: NonNullable<typeof this.transformState>,
    target: TransformTarget,
    dst: WebGLFramebuffer,
    dstRect: Rect,
  ): void {
    const canvas = this.fullRect();
    const src = target.source?.rect ?? canvas;
    const tex = target.source?.texture ?? target.contentTexture;
    const same = (a: Rect, b: Rect) =>
      a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
    if (!s.warp && !s.quad && same(src, canvas) && same(dstRect, canvas)) {
      this.compositor.drawTextureTransformed(dst, tex, this.doc, s.t);
      return;
    }
    const size = { width: dstRect.width, height: dstRect.height };
    for (const cell of this.transformCells(s, src, dstRect)) {
      this.compositor.drawTextureDistorted(dst, tex, size, cell.uvRect, cell.clip);
    }
  }

  /**
   * The session's transform as projective cells: each maps a source rect (UV
   * in a texture covering doc rect `src`) to four destination corners (clip
   * space of a target covering doc rect `dst`). One cell for affine/distort,
   * a grid for warp. doc→clip has no flip: doc(X,Y) → clip(2X/w−1, 2Y/h−1).
   */
  private transformCells(
    s: NonNullable<typeof this.transformState>,
    src: Rect,
    dst: Rect,
  ): { uvRect: [number, number, number, number]; clip: { x: number; y: number }[] }[] {
    const toClip = (p: { x: number; y: number }) => ({
      x: (2 * (p.x - dst.x)) / dst.width - 1,
      y: (2 * (p.y - dst.y)) / dst.height - 1,
    });
    const uv = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => [
      (x0 - src.x) / src.width, (y0 - src.y) / src.height, (x1 - x0) / src.width, (y1 - y0) / src.height,
    ];
    const b = s.bounds;
    if (s.warp) {
      const G = WARP_GRID;
      const pts = s.warp;
      const cells: { uvRect: [number, number, number, number]; clip: { x: number; y: number }[] }[] = [];
      for (let gy = 0; gy < G; gy++) {
        for (let gx = 0; gx < G; gx++) {
          const u0 = gx / G, u1 = (gx + 1) / G, v0 = gy / G, v1 = (gy + 1) / G;
          cells.push({
            uvRect: uv(b.x + u0 * b.width, b.y + v0 * b.height, b.x + u1 * b.width, b.y + v1 * b.height),
            clip: [
              toClip(this.sampleWarp(pts, u0, v0)), toClip(this.sampleWarp(pts, u1, v0)),
              toClip(this.sampleWarp(pts, u1, v1)), toClip(this.sampleWarp(pts, u0, v1)),
            ],
          });
        }
      }
      return cells;
    }
    if (s.quad) {
      return [{ uvRect: uv(b.x, b.y, b.x + b.width, b.y + b.height), clip: s.quad.map(toClip) }];
    }
    const m = docTransformAffine(s.t, this.doc.width, this.doc.height);
    const map = (x: number, y: number) => toClip({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
    const x1 = src.x + src.width;
    const y1 = src.y + src.height;
    return [{ uvRect: [0, 0, 1, 1], clip: [map(src.x, src.y), map(x1, src.y), map(x1, y1), map(src.x, y1)] }];
  }

  /** Doc-space bounds of where the moving content lands (the handle box mapped
   *  through the transform). */
  private transformMappedBounds(s: NonNullable<typeof this.transformState>): Rect | null {
    const b = s.bounds;
    if (s.warp) {
      const pts: { x: number; y: number }[] = [];
      for (let gy = 0; gy <= WARP_GRID; gy++) {
        for (let gx = 0; gx <= WARP_GRID; gx++) pts.push(this.sampleWarp(s.warp, gx / WARP_GRID, gy / WARP_GRID));
      }
      return boundsOfPoints(pts);
    }
    if (s.quad) return boundsOfPoints(s.quad);
    const m = docTransformAffine(s.t, this.doc.width, this.doc.height);
    const corners = [
      [b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height],
    ].map(([x, y]) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }));
    return boundsOfPoints(corners);
  }

  /**
   * The layer's overflow after committing the transform: render the moving
   * content off-screen over wherever it now lands, keep what is outside the
   * canvas, and lay it over the overflow that stayed put (round 22).
   */
  private transformedOverflow(
    s: NonNullable<typeof this.transformState>,
    target: TransformTarget,
  ): LayerOverflow | null {
    const { width: w, height: h } = this.doc;
    const mapped = this.transformMappedBounds(s);
    let moved: LayerOverflow | null = null;
    if (mapped && !insideCanvas(mapped, w, h)) {
      // Pad for bilinear bleed at the edges of a rotated/scaled result.
      const padded = { x: mapped.x - 2, y: mapped.y - 2, width: mapped.width + 4, height: mapped.height + 4 };
      const maxTex = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number;
      const r = clampRenderRect(padded, w, h, maxTex);
      if (r.width > 0 && r.height > 0) {
        const gl = this.gl;
        const tex = createTexture(gl, r.width, r.height);
        const fbo = createFramebuffer(gl, tex);
        try {
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          this.drawTransformSource(s, target, fbo, r);
          const px = this.readFramebuffer(fbo, r.width, r.height);
          moved = overflowFromRegion(px, r, w, h);
        } finally {
          gl.deleteFramebuffer(fbo);
          gl.deleteTexture(tex);
        }
      }
    }
    return mergeOverflows(target.restOverflow, moved);
  }

  /** Set a layer's overflow and fold the change into its history entry. */
  private withOverflowHistory(
    base: HistoryEntry,
    layer: Layer,
    before: LayerOverflow | null,
    after: LayerOverflow | null,
  ): HistoryEntry {
    layer.overflow = after;
    if (before === after) return base;
    return {
      get bytes() {
        return base.bytes + overflowBytes(before) + overflowBytes(after);
      },
      undo: () => {
        base.undo();
        layer.overflow = before;
      },
      redo: () => {
        base.redo();
        layer.overflow = after;
      },
    };
  }

  /** The current transform expressed as HeightRenderer cells (unit-square→clip
   *  homography + source uvRect) — one for affine/distort, a grid for warp. */
  private heightTransformCells(): { matrix: Float32Array; uvRect: readonly [number, number, number, number] }[] {
    const s = this.transformState;
    if (!s) return [];
    const { width: w, height: h } = this.doc;
    const b = s.bounds;
    const toClip = (p: { x: number; y: number }) => ({ x: (2 * p.x) / w - 1, y: (2 * p.y) / h - 1 });
    if (s.warp) {
      const cells: { matrix: Float32Array; uvRect: readonly [number, number, number, number] }[] = [];
      const G = WARP_GRID;
      const pts = s.warp;
      for (let gy = 0; gy < G; gy++) {
        for (let gx = 0; gx < G; gx++) {
          const u0 = gx / G, u1 = (gx + 1) / G, v0 = gy / G, v1 = (gy + 1) / G;
          const uvRect: [number, number, number, number] = [
            b.x / w + (u0 * b.width) / w, b.y / h + (v0 * b.height) / h,
            ((u1 - u0) * b.width) / w, ((v1 - v0) * b.height) / h,
          ];
          const clip = [
            toClip(this.sampleWarp(pts, u0, v0)), toClip(this.sampleWarp(pts, u1, v0)),
            toClip(this.sampleWarp(pts, u1, v1)), toClip(this.sampleWarp(pts, u0, v1)),
          ];
          cells.push({ matrix: quadHomography(clip), uvRect });
        }
      }
      return cells;
    }
    if (s.quad) {
      const uvRect: [number, number, number, number] = [b.x / w, b.y / h, b.width / w, b.height / h];
      return [{ matrix: quadHomography(s.quad.map(toClip)), uvRect }];
    }
    return [{ matrix: docTransformMatrix(this.doc, s.t), uvRect: [0, 0, 1, 1] }];
  }

  // ── Smudge tool ──

  private smudgeState: {
    layer: Layer;
    /* undo's "before" lives on the GPU: smudgeBefore */
    /** The relief before the stroke (impasto Mixer / blender), for undo. */
    heightSnap: HeightSnapshot | null;
    prev: StampPoint;
    size: number;
    /** Smear strength (the smudge tool's strength, or a wet brush's wetness). */
    strength: number;
    /** Wet brush reservoir colour (null = pure smudge tool). */
    color: Rgb | null;
    /** Pickup-vs-reservoir ratio: 0 = all reservoir paint, 1 = all canvas. */
    mix: number;
    /** Dilution 0..1: how much of the picked-up canvas paint the brush carries. */
    wetness: number;
    /** Pressure→size depth 0..1 (0 = constant radius, the classic smudge tool). */
    sizePressure: number;
    /** Pressure→opacity depth 0..1 (0 = constant coverage). */
    flowPressure: number;
    /** Reservoir paint budget remaining (dabs-worth); drains as paint deposits. */
    budget: number;
    /** Per-dab reservoir→canvas colour drift (0 = no contamination). */
    contam: number;
    /** Per-dab amounts relative to a classic 0.25-spacing dab (1 = classic). */
    dabScale: number;
    /** Subtractive (Kubelka-Munk) colour mixing instead of RGB lerp. */
    pigment: boolean;
    /** Impasto depth per dab (0 = flat); builds the relief height field. */
    impasto: number;
    /** Tip texture shaping each dab (null = the classic smooth mixer disc). */
    tip: { texture: WebGLTexture; rgba: boolean } | null;
    /** Disc edge hardness 0..1 (0.35 = the classic smudge / mixer disc). */
    hardness: number;
    /** Blend strength 0..1: level the relief under the dab instead of building
     *  it. Mutually exclusive with `impasto` (a blender doesn't pile paint up). */
    blend: number;
    /** Paint laid by a wet brush that builds no relief of its own flattens the
     *  relief under it by the share of colour it replaces (v0.256.5). */
    coversRelief: boolean;
    /** Last good stroke direction (radians) for the tip's rake. */
    tipAngle: number;
    /** The brush's scatter / random size / tip rotation (Mixer tool); null = the
     *  classic smear: on the line, full size, tip along the travel. */
    motion: SmudgeMotion | null;
    rng: () => number;
    sampler: ReturnType<typeof createStrokeSampler>;
    smoother: ReturnType<typeof createSmoother>;
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
    /** Symmetry transforms (null = none). Each dab is smeared through all of them. */
    transforms: SymmetryTransform[] | null;
  } | null = null;

  /** What the Mixer's reservoir was last loaded with while Keep colour is on
   *  — a colour (`r,g,b`) or a patch (`patch:<gen>`); null = the next stroke
   *  loads fresh. Any other smudge/wet stroke reloads the shared reservoir and
   *  clears it. */
  private mixerLoadedKey: string | null = null;
  /** A patch is loaded (Alt-click with the Mixer, round 20): Mixer strokes load
   *  the brush from it instead of the flat colour. `gen` tells two loads apart,
   *  so Keep colour never holds paint across a fresh load. */
  private mixerPatchReady = false;
  private mixerPatchGen = 0;

  /** Mixer "Clean": empty the brush. The next stroke loads fresh paint, and a
   *  loaded patch is dropped with the rest (Photoshop's Clean Brush). */
  cleanMixer(): void {
    this.record('cleanMixer', {});
    this.mixerLoadedKey = null;
    this.mixerPatchReady = false;
  }

  /**
   * Load the Mixer from the canvas (Photoshop's Alt-click on the Mixer Brush,
   * artist feedback round 20): the brush-sized square of what you SEE (the
   * composite, like the eyedropper) around `point` becomes the brush's paint,
   * so a load on a gradient paints the gradient back. Mixer strokes reload it
   * at every start until Clean or a new colour (Keep colour holds instead).
   *
   * Returns a `swatch`×`swatch` straight sRGB preview (rows top-down) for the
   * tool strip, or null when nothing loaded (no context, mid-stroke, or the
   * area is empty).
   */
  loadMixerPatch(point: { x: number; y: number }, size: number, swatch = 32): Uint8ClampedArray | null {
    if (this.contextLost || this.activeStroke || this.smudgeState) return null;
    const radius = Math.max(1, size / 2);
    this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, this.scratchFramebuffer, true));
    const read = this.smudgeRenderer.loadPatch(
      this.scratchFramebuffer, this.doc.width, this.doc.height, point.x, point.y, radius);
    if (patchCoverage(read.pixels, read.float) < 0.001) return null;
    this.record('loadMixerPatch', { point, size });
    this.mixerPatchReady = true;
    this.mixerPatchGen++;
    this.mixerLoadedKey = null;
    return patchSwatch(read.pixels, read.size, read.float, swatch);
  }

  /** Drop the loaded patch: Mixer strokes load the flat colour again (a new
   *  colour was picked). */
  clearMixerPatch(): void {
    if (!this.mixerPatchReady) return;
    this.record('clearMixerPatch', {});
    this.mixerPatchReady = false;
    this.mixerLoadedKey = null;
  }

  get smudgeActive(): boolean {
    return this.smudgeState !== null;
  }

  beginSmudge(
    first: StampPoint,
    size: number,
    strength: number,
    color: Rgb | null = null,
    symmetry?: SymmetryTransform[],
    wet?: {
      mix: number;
      load: number;
      pigment?: boolean;
      wetness?: number;
      sizePressure?: number;
      flowPressure?: number;
      /** Tip id whose texture shapes each dab (textured blending). */
      tipId?: string;
      /** Blend strength 0..1 — level the relief instead of building it. */
      blend?: number;
      /** Mixer tool "Keep colour": don't reload the reservoir at stroke start —
       *  the brush holds the colour it picked up — unless the picked colour
       *  changed or `cleanMixer()` ran since. */
      keep?: boolean;
      /** Mixer tool: load the brush from the loaded patch, when there is one
       *  (`loadMixerPatch`), instead of the flat colour. */
      patch?: boolean;
      /** Disc hardness / dab spacing (fraction of size) from the brush — the
       *  Mixer tool's. Absent = the wet presets' classic 0.35 disc every 0.25. */
      hardness?: number;
      spacing?: number;
      /** Mixer tool: the brush's own shape dynamics (round 30). */
      motion?: SmudgeMotion;
      /** Watercolour presets (v0.256.3): dab spacing (fraction of size) with
       *  every per-dab amount scaled to it, so a stroke paints the same per
       *  distance as at the classic 0.25 but without each dab's disc showing
       *  as a bead. Absent = the classic 0.25 (and what a recording made
       *  before v0.256.3 replays as). */
      dabSpacing?: number;
      /** v0.256.5: the colour this stroke lays flattens the impasto relief
       *  under it by the share it replaces — the wet path's form of the rule
       *  dry Normal strokes follow since v0.252.9. Before, acrylic, gouache,
       *  watercolour and the other wet brushes left a lower oil's ridges fully
       *  lit through any colour. Absent = they leave it (what a recording made
       *  before v0.256.5 replays as). */
      coversRelief?: boolean;
    },
    impasto?: number,
    /**
     * The plain smudge tool's brush (ignored with `wet`): its hardness, image
     * tip and pressure knobs shape the smear (artist feedback round 19 — a soft
     * brush smudges soft, a hard one sharp, a textured one with its texture).
     * Absent = the classic fixed disc (0.35 hardness, no pressure), which is
     * also what recordings made before v0.181.3 replay as.
     */
    dab?: SmudgeDab,
  ): void {
    if (this.contextLost || this.activeStroke || this.transformState || this.smudgeState) return;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return;
    const smoother = createSmoother(0.3);
    const r = size / 2 + 1;
    // Pure smudge tool (no wet config): all-pickup smear, no reservoir paint.
    const mix = wet ? wet.mix : 1;
    const load = wet ? wet.load : 0;
    // Pure smudge tool: no reservoir, and its `strength` is already the master
    // coverage — so it carries the full pickup (wet = 1) and no pressure→size.
    const wetness = wet ? Math.min(1, Math.max(0, wet.wetness ?? 1)) : 1;
    const brush = wet ? null : dab ?? null;
    const knobs = wet ?? brush;
    const sizePressure = knobs ? Math.min(1, Math.max(0, knobs.sizePressure ?? 0)) : 0;
    const flowPressure = knobs ? Math.min(1, Math.max(0, knobs.flowPressure ?? 0)) : 0;
    const tipId = wet ? wet.tipId : brush?.tipId;
    // Auto tips (round, square…) resolve to null and use the disc's hardness.
    const tip = tipId ? this.brushEngine.tipTexture(tipId) : null;
    // Spacing: the smear needs its dabs to overlap (≤ 0.25 of the size), except
    // a Mixer stroke with an image tip, which stamps the tip at the brush's own
    // spacing like the dry brush does (a sparse leaf brush stays leaves). A
    // scatter brush also gets a floor: every Mixer dab re-blends what is under
    // it, so Foliage Sprig's 0.02 (~50 dabs per width) averaged its leaves back
    // into a smooth smear; at 0.2 each leaf survives.
    const spacingIn = wet ? wet.spacing : dab?.spacing;
    const stamped = !!wet?.motion && !!tip;
    const minSpacing = stamped && wet!.motion!.scatter > 0 ? 0.2 : 0.02;
    // A watercolour preset's dense dabs: each carries its share of a classic
    // 0.25 dab (`dabScale`), so the stroke paints the same per distance.
    const dense = wet && wet.dabSpacing !== undefined && Number.isFinite(wet.dabSpacing)
      ? Math.min(0.25, Math.max(0.04, wet.dabSpacing))
      : null;
    const spacingFrac = dense !== null
      ? dense
      : spacingIn !== undefined ? Math.min(stamped ? 2 : 0.25, Math.max(minSpacing, spacingIn)) : 0.25;
    const smudgeSpacing = Math.max(1, size * spacingFrac);
    const sampler = createStrokeSampler(() => smudgeSpacing); // smudge size is constant
    const p = smoother.next(first);
    sampler.add(p); // primes the sampler; the first point only picks up
    // Scene-linear docs: the reservoir holds linear-light paint (it mixes with
    // linear picked-up canvas; the smudge shader sRGB-wraps the pigment blend).
    // Reload each stroke — except a Mixer stroke with Keep colour on, whose
    // reservoir still holds what the last stroke picked up (Photoshop's
    // "Load/Clean the brush after each stroke" both off). Picking a new colour
    // is loading the brush, so a different colour always reloads. A loaded
    // patch (round 20) is the load instead of the colour; with Keep colour off
    // it reloads at every stroke — Photoshop's "Load the brush after each
    // stroke" with a multi-colour load.
    const fromPatch = !!wet?.patch && this.mixerPatchReady;
    const key = fromPatch ? `patch:${this.mixerPatchGen}` : color ? color.join(',') : null;
    const held = !!wet?.keep && key !== null && key === this.mixerLoadedKey;
    if (!held) {
      if (fromPatch) this.smudgeRenderer.resetReservoirFromPatch();
      else this.smudgeRenderer.resetReservoir(color && isFloatColor(this.gl) ? rgbToLinear(color) : color);
    }
    this.mixerLoadedKey = wet?.keep ? key : null;
    this.smudgeBefore = this.snapshotLayer(this.smudgeBefore, layer);
    this.smudgeState = {
      layer,
      prev: p,
      size,
      strength,
      color,
      mix,
      wetness,
      sizePressure,
      flowPressure,
      budget: load * WET_LOAD_CAPACITY,
      // Reservoir muddies faster the wetter the brush and the more it pulls
      // canvas. Keyed off wetness, not `strength` — since the opacity/wetness
      // split, `strength` is the brush's opacity and says nothing about how much
      // canvas paint is being dragged.
      contam: wet ? WET_CONTAM_RATE * wetness * mix : 0,
      dabScale: dense !== null ? dense / 0.25 : 1,
      pigment: wet?.pigment ?? false,
      // Impasto (wet-engine Phase 3): thick paint builds a per-layer height
      // field that the compositor relief-lights. 0/undefined = flat.
      // Blending wins over impasto: the same brush in blend mode must knock the
      // relief back, not keep piling it on with its preset's own depth.
      impasto:
        impasto &&
        impasto > 0 &&
        !(wet?.blend && wet.blend > 0) &&
        this.heightRenderer.ensure(layer.id, this.doc.width, this.doc.height)
          ? impasto
          : 0,
      // Textured blending (v0.156.0): the brush's own tip shapes each mixer dab
      // so the blend keeps the mark's tooth. Auto tips resolve to null (nothing
      // to sample) and fall back to the smooth disc.
      tip,
      // An image tip carries its own edge, so the disc under it stays solid
      // (the dry stamp ignores hardness for image tips too). The wet mixer
      // keeps its classic soft disc.
      hardness: (() => {
        const h = brush ? brush.hardness : wet?.hardness;
        if (h === undefined) return 0.35;
        return tip ? 1 : Math.min(0.98, Math.max(0, h));
      })(),
      // A blender levels relief rather than laying it down — only meaningful on
      // a layer that already has a field, so no `ensure` here.
      blend: Math.min(1, Math.max(0, wet?.blend ?? 0)),
      tipAngle: 0,
      motion: wet?.motion ?? null,
      rng: mulberry32(wet?.motion?.seed ?? 0),
      sampler,
      smoother,
      bounds: { minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r },
      transforms: symmetry && symmetry.length > 0 ? symmetry : null,
      heightSnap: null,
      coversRelief: false,
    };
    // After the literal: its `impasto` may have just created the field.
    // Flattening needs a field to flatten, and never on a stroke that builds
    // relief (impasto) or blends it (its own smoothing pass).
    this.smudgeState.coversRelief =
      !!wet?.coversRelief &&
      this.smudgeState.impasto === 0 &&
      this.smudgeState.blend === 0 &&
      !!this.heightRenderer.get(layer.id);
    if (this.heightRenderer.get(layer.id)) this.smudgeState.heightSnap = this.heightRenderer.snapshot(layer.id);
    this.record('beginSmudge', { first, size, strength, color, symmetry, wet, impasto, dab });
  }

  continueSmudge(points: StampPoint[]): void {
    const s = this.smudgeState;
    if (!s || this.contextLost) return;
    if (this.recorder) this.record('continueSmudge', { points });
    const maxRadius = s.size / 2;
    const mask = this.activeSelectionTexture();
    // A wet brush is pressure-sensitive like any other (v0.154.0). It was not:
    // every dab used a constant radius and coverage, so turning wetness up on a
    // brush pen threw away the pressure taper that defines it. `sizePressure` /
    // `flowPressure` are 0 for the plain smudge tool, which keeps it constant.
    const depth = (amount: number, pressure: number) =>
      Math.max(0.05, 1 - amount + amount * Math.min(1, Math.max(0, pressure)));
    // One smear pass: pick up at `from`, deposit at `to`. The pickup is
    // re-sampled every dab, so each symmetry transform can sample/draw its own
    // mirrored region without needing a separate persistent pickup buffer.
    const smear = (
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      deposit: number,
      radius: number,
      strength: number,
      /** Tip rotation from the brush's own rule (Mixer motion); else the rake. */
      rotation?: number,
    ) => {
      this.smudgeRenderer.samplePickup(
        s.layer.framebuffer, this.doc.width, this.doc.height, fromX, fromY, radius,
      );
      // Bristles rake along the stroke: the tip rotates to the pickup→deposit
      // direction, held from the previous dab when the move is sub-pixel (an
      // atan2 of near-zero motion snaps to 0 and makes the tip flick sideways).
      if (s.tip && rotation === undefined) {
        const dx = toX - fromX;
        const dy = toY - fromY;
        if (dx * dx + dy * dy > 0.0625) s.tipAngle = Math.atan2(dy, dx);
      }
      this.smudgeRenderer.drawStamp(
        s.layer.framebuffer, this.doc.width, this.doc.height, toX, toY, radius, strength,
        mask, s.mix, deposit, s.pigment, s.wetness,
        s.tip ? { ...s.tip, rotation: rotation ?? s.tipAngle } : null,
        s.layer.alphaLock,
        s.hardness,
        s.dabScale,
      );
      const r = radius + 1;
      s.bounds.minX = Math.min(s.bounds.minX, toX - r);
      s.bounds.minY = Math.min(s.bounds.minY, toY - r);
      s.bounds.maxX = Math.max(s.bounds.maxX, toX + r);
      s.bounds.maxY = Math.max(s.bounds.maxY, toY + r);
    };
    const heightDabs: HeightDab[] = [];
    /** Blender dabs: they level the relief they cross instead of adding to it. */
    const blendDabs: HeightDab[] = [];
    /** Covering dabs (v0.256.5): flatten relief by the colour share they lay. */
    const coverDabs: HeightDab[] = [];
    // The share of colour one dab replaces at its centre: the reservoir weight
    // (1 − mix) × deposit, through the dab's opacity — the smudge shader's
    // resW. Dense dabs each lay their part of it, as the shader does.
    const coverShare = (deposit: number, strength: number): number => {
      const a = Math.min(1, Math.max(0, strength * (1 - s.mix) * deposit));
      return s.dabScale === 1 ? a : 1 - Math.pow(1 - a, s.dabScale);
    };
    for (const raw of points) {
      for (const stamp of s.sampler.add(s.smoother.next(raw))) {
        // Remaining load → how much fresh reservoir paint this dab deposits;
        // ramps to 0 over the last WET_LOAD_FADE dabs so paint runs out smoothly.
        const deposit = Math.max(0, Math.min(1, s.budget / WET_LOAD_FADE));
        let radius = maxRadius * depth(s.sizePressure, stamp.pressure);
        const strength = s.strength * depth(s.flowPressure, stamp.pressure);
        // The brush's own motion (Mixer): scatter the dab, size it at random and
        // turn its tip by the brush's rule. The pickup moves with the dab, so
        // each scattered dab still drags the paint it lands in along the stroke.
        let ox = 0;
        let oy = 0;
        let rotation: number | undefined;
        const m = s.motion;
        if (m) {
          if (m.sizeRandom.length) radius *= randomSizeFactor(m.sizeRandom, m.sizeRandom.map(() => s.rng()));
          if (m.scatter > 0) {
            ox = scatterOffset(m.scatter, s.size, gaussian(s.rng));
            oy = scatterOffset(m.scatter, s.size, gaussian(s.rng));
          }
          // Following the stroke holds the last angle over a sub-pixel move, as the rake does.
          const dx = stamp.x - s.prev.x;
          const dy = stamp.y - s.prev.y;
          if (m.follow && dx * dx + dy * dy > 0.0625) s.tipAngle = Math.atan2(dy, dx) + m.angle;
          rotation = (m.follow ? s.tipAngle : m.angle) + (m.jitter ? (s.rng() * 2 - 1) * m.jitter * Math.PI : 0);
        }
        if (s.transforms) {
          for (const tf of s.transforms) {
            const a = applyTransform(tf, s.prev.x + ox, s.prev.y + oy);
            const b = applyTransform(tf, stamp.x + ox, stamp.y + oy);
            smear(a.x, a.y, b.x, b.y, deposit, radius, strength, rotation);
            if (s.impasto > 0)
              heightDabs.push({ x: b.x, y: b.y, radius, amount: s.impasto * 0.14 * deposit });
            else if (s.blend > 0)
              blendDabs.push({ x: b.x, y: b.y, radius, amount: strength });
            else if (s.coversRelief)
              coverDabs.push({ x: b.x, y: b.y, radius, amount: coverShare(deposit, strength) });
          }
        } else {
          smear(s.prev.x + ox, s.prev.y + oy, stamp.x + ox, stamp.y + oy, deposit, radius, strength, rotation);
          if (s.impasto > 0)
            heightDabs.push({ x: stamp.x + ox, y: stamp.y + oy, radius, amount: s.impasto * 0.14 * deposit });
          else if (s.blend > 0)
            blendDabs.push({ x: stamp.x + ox, y: stamp.y + oy, radius, amount: strength });
          else if (s.coversRelief)
            coverDabs.push({ x: stamp.x + ox, y: stamp.y + oy, radius, amount: coverShare(deposit, strength) });
        }
        // Drift the reservoir toward the canvas, and drain the paint actually
        // used (none when mix = 1, so a pure smear never depletes).
        if (s.contam > 0)
          this.smudgeRenderer.contaminate(s.dabScale === 1 ? s.contam : 1 - Math.pow(1 - s.contam, s.dabScale), s.pigment);
        s.budget -= deposit * (1 - s.mix) * s.dabScale;
        s.prev = stamp;
      }
    }
    if (heightDabs.length > 0) this.heightRenderer.stamp(s.layer.id, heightDabs);
    // Per-dab flatten is deliberately small: a stroke lays down dozens of dabs,
    // so a big per-dab figure would erase the impasto in one pass instead of
    // knocking it back the way a blender worked over paint does.
    if (blendDabs.length > 0) this.heightRenderer.smooth(s.layer.id, blendDabs, s.blend * 0.12);
    // flatten = 1: each covering dab scales the height under it by (1 − k),
    // k = its share × the disc's falloff — so opaque body paint levels the
    // ridges it covers and a thin glaze keeps most of them.
    if (coverDabs.length > 0) this.heightRenderer.smooth(s.layer.id, coverDabs, 1);
    this.options.onNeedsRender?.();
  }

  endSmudge(): void {
    const s = this.smudgeState;
    if (!s) return;
    this.record('endSmudge', {});
    this.smudgeState = null;
    if (this.contextLost) return;
    const laid = s.heightSnap ? this.heightRenderer.takeSnapshot(s.heightSnap) : null;
    const rect = this.clampToDoc(s.bounds);
    if (!rect || !this.smudgeBefore) return;
    const before = this.readLayerRegion({ ...s.layer, framebuffer: this.smudgeBefore.framebuffer }, rect);
    const after = this.readLayerRegion(s.layer, rect);
    const entry = this.buildRegionEntry(s.layer, rect, before, after);
    this.history.push(laid ? this.withHeightRegionHistory(entry, s.layer.id, laid.rect, laid.before) : entry, 'Smudge');
    this.contentChanged(s.layer.id, rect);
  }

  cancelSmudge(): void {
    const s = this.smudgeState;
    if (!s) return;
    this.smudgeState = null;
    if (this.contextLost || !this.smudgeBefore) return;
    if (s.heightSnap) this.heightRenderer.restoreSnapshot(s.heightSnap);
    const gl = this.gl;
    const { width: w, height: h } = this.doc;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.smudgeBefore.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.layer.framebuffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.contentChanged();
  }

  // ── Wet engine (Phase 1): fluid strokes + the drying simulation ──
  // Fluid brushes deposit water + suspended pigment into the WetRenderer's sim
  // textures; `wetTick` advances the simulation in fixed SIM_DT steps so paint
  // keeps blooming after pointer-up and settles into the layer as it dries.
  // History contract (slice 1): one entry per *wet session* — from the first
  // deposit on a dry layer to full dry (natural or forced), so undo removes
  // the whole wet batch. Refinement to per-deposit undo is a spec follow-up.

  /** In-progress fluid stroke (pointer down → up). */
  private wetStroke: {
    size: number;
    fluid: { water: number; pigment: number; rewet?: number; blow?: number; oil?: boolean; halo?: number };
    /** Impasto height per dab (live oils build relief). */
    impasto: number;
    color: Rgb;
    sampler: ReturnType<typeof createStrokeSampler>;
    smoother: ReturnType<typeof createSmoother>;
    transforms: SymmetryTransform[] | null;
    /** Previous stamp position — per-dab impulse direction (Phase 4). */
    last: { x: number; y: number } | null;
    /** Path length so far (px): the brush's reservoir empties with it. */
    travel: number;
    /** The brush's tip (null = the classic round disc) and how it turns. */
    tip: WetTip | null;
    tipForm: WetTipForm | null;
    /** Last stroke direction (radians), held through sub-pixel moves. */
    dirAngle: number;
  } | null = null;
  /** A spreading wash fill: the front's position (px from the tap). */
  private washFill: {
    from: number;
    end: number;
    speed: number;
    band: WashBand;
  } | null = null;
  /** Live wet session on a layer (deposits not yet dried into history). */
  private wetSession: {
    layerId: string;
    /** LIVE OILS session (viscous, non-drying; never auto-finishes). */
    oil?: boolean;
    /* undo's "before" lives on the GPU: see snapshotWetBefore() */
    /** Where the sim runs: every deposit, grown 4 px a side per step (the
     *  most a step can move anything), and shrunk to the measured wet extent
     *  (WetRenderer.requestExtent) every WET_MEASURE_STEPS. */
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
    /** Everything `bounds` has ever covered: the settle pass wrote the layer
     *  only there, so it is what the history entry must span. */
    touched: { minX: number; minY: number; maxX: number; maxY: number };
    /** The pre-shrink rect (deposits, +WET_STEP_REACH a side per step, never
     *  smaller), used only to grow the sim allocation on its old schedule —
     *  which keeps every pixel identical to before (see WetRenderer.step). */
    alloc: { minX: number; minY: number; maxX: number; maxY: number };
    /** Deposits since the last measurement was requested: the measurement
     *  can't see them, so a shrink must keep them. */
    fresh: { minX: number; minY: number; maxX: number; maxY: number } | null;
    /** Steps run, and the step a pending measurement was requested at. */
    steps: number;
    measuredAt: number;
    timeAcc: number;
    lastNow: number | null;
  } | null = null;
  private wetClock = new WetClock();

  /** False when the GPU can't render to float textures (wet engine disabled). */
  get wetSupported(): boolean {
    return this.wetRenderer.supported;
  }

  /** Anything still wet (simulating) or a fluid stroke in progress. */
  get wetActive(): boolean {
    return this.wetSession !== null;
  }

  get wetStrokeActive(): boolean {
    return this.wetStroke !== null;
  }

  /** Current canvas tilt (wet paint runs downhill while wet). */
  private wetTilt = { x: 0, y: 0 };

  /**
   * Apply the document's paper to the wet sim. The grain tile is resolved
   * through the brush engine's texture cache (R8, REPEAT); texel converts
   * doc px → grain uv. Deterministic: static tile, doc-anchored sampling.
   */
  setPaper(paper: PaperSettings | null): void {
    this.docPaperSettings = paper;
    // Recorded: papers are changeable mid-document (v0.136.4) and the wet sim
    // behaves differently per paper, so replay must switch at the same point.
    this.record('setPaper', { paper });
    const pattern = paper ? getGrain(paper.grainId) : null;
    if (!paper || !pattern) {
      if (this.wetRenderer.supported) this.wetRenderer.setPaper(null, 1, 0);
      this.compositor.setPaper(null, 1, 0);
      this.compositor.setPaperLook(null);
      this.brushEngine.setDocPaper(null);
      this.options.onNeedsRender?.();
      return;
    }
    const tex = this.brushEngine.grainTexture(paper.grainId);
    // Physical papers: one tile texel is `unitMm`, so a texel spans
    // dpi·unitMm/25.4 doc px (2.13 at 300 dpi); the Texture scale multiplies.
    const physical = pattern.unitMm ? (this.docDpi * pattern.unitMm) / 25.4 : 1;
    const size = grainTile(pattern).size * physical;
    const texel = 1 / (size * (paper.scale ?? 1));
    if (this.wetRenderer.supported) this.wetRenderer.setPaper(tex, texel, paper.strength);
    // The *visible* tooth is independent of the wet sim: a device without the
    // wet renderer still gets a paper it can see (v0.152.0).
    this.compositor.setPaper(tex, texel, paper.strength);
    // The sheet's flecks and mottle (procedural papers only; v0.198.2).
    const lookTile = paperLook(pattern);
    this.compositor.setPaperLook(
      lookTile && pattern.look
        ? { id: pattern.id, tile: lookTile, mottle: pattern.look.mottle, fleck: pattern.look.fleck }
        : null,
    );
    // ...and dry media is bitten by it too (v0.153.0), which is what makes the
    // paper a surface rather than a backdrop.
    this.brushEngine.setDocPaper({
      pattern,
      scale: size * (paper.scale ?? 1),
      strength: paper.strength * DRY_PAPER_SCALE,
    });
    this.options.onNeedsRender?.();
  }

  /**
   * Set the canvas tilt (Phase 2): wet paint flows in this direction while
   * the sim runs. Recorded so replay reproduces the drips.
   */
  setWetTilt(x: number, y: number): void {
    if (this.contextLost) return;
    if (x === this.wetTilt.x && y === this.wetTilt.y) return;
    this.wetTilt = { x, y };
    this.wetRenderer.setTilt(x, y);
    this.record('wetTilt', { x, y });
    this.options.onNeedsRender?.();
  }

  get wetTiltValue(): { x: number; y: number } {
    return this.wetTilt;
  }

  beginWetStroke(
    first: StampPoint,
    size: number,
    fluid: { water: number; pigment: number; rewet?: number; blow?: number; oil?: boolean; halo?: number },
    color: Rgb,
    symmetry?: SymmetryTransform[],
    impasto = 0,
    tip?: WetStrokeTip,
  ): void {
    if (this.contextLost || this.interactionActive) return;
    if (this.activeStroke || this.smudgeState || this.transformState || this.wetStroke) return;
    if (!this.wetRenderer.supported) return;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked || layer.alphaLock) return;
    if (isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return;
    if (layer.maskActive && hasMask(layer)) return; // wet paint can't edit masks

    // Blow carries no water/pigment — it only pushes paint that's ALREADY wet.
    // Without a live session on this layer there's nothing to blow: bail before
    // allocating a sim / snapshotting the layer for a guaranteed no-op session.
    // A pure-blow stroke ADOPTS the session's medium (air doesn't care whether
    // it's pushing watercolor or oils) — it must never trigger the
    // medium-switch dry below, which would bake the paint it came to push.
    const pureBlow = (fluid.blow ?? 0) > 0 && fluid.water <= 0 && fluid.pigment <= 0 && !(fluid.rewet && fluid.rewet > 0);
    if (pureBlow && (!this.wetSession || this.wetSession.layerId !== layer.id)) return;

    // A wet session on ANOTHER layer must dry before this layer gets wet —
    // and water/oil can't share one session (different physics): switching
    // medium dries the previous session too.
    if (
      this.wetSession &&
      (this.wetSession.layerId !== layer.id || (!pureBlow && this.wetSession.oil !== !!fluid.oil))
    ) {
      this.dryWet();
    }
    // Seed the wet-rect allocation around the first dab; deposits and the
    // per-step spread grow it on demand (see WetRenderer.ensureRect).
    const seedR = size / 2 + 8;
    const seed = {
      x: first.x - seedR,
      y: first.y - seedR,
      width: seedR * 2,
      height: seedR * 2,
    };
    if (!this.wetRenderer.ensure(this.doc.width, this.doc.height, seed)) return;
    if (!this.wetSession) {
      this.wetRenderer.setOilMode(!!fluid.oil);
      this.snapshotWetBefore(layer);
      this.wetSession = {
        layerId: layer.id,
        oil: !!fluid.oil,
        bounds: { minX: first.x, minY: first.y, maxX: first.x, maxY: first.y },
        touched: { minX: first.x, minY: first.y, maxX: first.x, maxY: first.y },
        alloc: { minX: first.x, minY: first.y, maxX: first.x, maxY: first.y },
        fresh: null,
        steps: 0,
        measuredAt: -1,
        timeAcc: 0,
        lastNow: null,
      };
    }
    // Live oils build real thickness — the relief field must exist up front.
    if (impasto > 0) this.heightRenderer.ensure(layer.id, this.doc.width, this.doc.height);
    const smoother = createSmoother(0.35);
    // Tight spacing: pigment deposits source-over, so few strong dabs show
    // their outlines as "shingles" inside one stroke — many weak dabs build
    // the same density smoothly (coverage saturates either way).
    const spacing = Math.max(1.5, size * 0.06);
    const sampler = createStrokeSampler(() => spacing);
    const p = smoother.next(first);
    sampler.add(p);
    this.wetStroke = {
      size,
      fluid,
      impasto,
      // Scene-linear docs paint in linear light (settle blends straight onto the layer).
      color: isFloatColor(this.gl) ? rgbToLinear(color) : color,
      sampler,
      smoother,
      transforms: symmetry && symmetry.length > 0 ? symmetry : null,
      last: null,
      travel: 0,
      ...this.resolveWetTip(tip),
      dirAngle: 0,
    };
    this.depositWetDabs([p]);
    this.record('beginWet', { first, size, fluid, color, symmetry, impasto, tip });
  }

  continueWetStroke(points: StampPoint[]): void {
    const ws = this.wetStroke;
    if (!ws || this.contextLost) return;
    if (this.recorder) this.record('continueWet', { points });
    const stamps: StampPoint[] = [];
    for (const raw of points) stamps.push(...ws.sampler.add(ws.smoother.next(raw)));
    this.depositWetDabs(stamps);
    this.options.onNeedsRender?.();
  }

  endWetStroke(): void {
    if (!this.wetStroke) return;
    this.record('endWet', {});
    this.wetStroke = null;
    // No history here — the session commits as one entry when it dries.
  }

  /**
   * The live dab's tip (v0.195.3): image tips shape every dab through the
   * deposit shaders; auto tips (round, square…) resolve to no texture and keep
   * the radial disc, squashed by roundness. A plain round tip with no angle
   * resolves to null — exactly the pre-v0.195.3 path, so old recordings (no
   * `tip`) and the round presets replay unchanged.
   */
  private resolveWetTip(tip: WetStrokeTip | undefined): { tip: WetTip | null; tipForm: WetTipForm | null } {
    if (!tip) return { tip: null, tipForm: null };
    const image = tip.tipId ? this.brushEngine.tipTexture(tip.tipId) : null;
    const roundness = tipRoundnessOf({ tipRoundness: tip.roundness });
    const form: WetTipForm = {
      source: tip.rotation?.source,
      offset: tip.rotation?.offset,
      angle: tipAngleRadOf({ tipAngleDeg: tip.angleDeg }),
      tiltStrength: tip.tiltStrength ?? 0,
    };
    if (!image && roundness >= 1) return { tip: null, tipForm: null }; // a disc can't turn
    return { tip: { texture: image?.texture ?? null, rgba: !!image?.rgba, roundness }, tipForm: form };
  }

  /**
   * Wash fill (v0.198.0): tap a region and flood it with a watercolour wash
   * that spreads out from the tap through the live wet sim, then blooms,
   * granulates and dries like a brushed wash. The region is a contiguous
   * colour match (the active layer, or the visible picture with `sampleAll`),
   * inside the selection, grown by `grow` px. The front advances `speed` px
   * per sim step, and the sim steps are what replay records, so a recorded
   * wash reproduces exactly. The session commits as one undo step when it
   * dries, like any wet paint. Returns false when nothing can be filled.
   */
  beginWashFill(point: { x: number; y: number }, color: Rgb, opts: WashFillOptions): boolean {
    if (this.contextLost || this.interactionActive) return false;
    if (this.activeStroke || this.smudgeState || this.transformState || this.wetStroke) return false;
    if (!this.wetRenderer.supported) return false;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked || layer.alphaLock) return false;
    if (isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return false;
    if (layer.maskActive && hasMask(layer)) return false;
    const { width: w, height: h } = this.doc;
    const sx = Math.floor(point.x);
    const sy = Math.floor(point.y);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;
    // One session per layer and medium (a wash is watercolour). Dry the other
    // one FIRST: its dry is recorded, so it must precede this wash in a
    // replay, and settling it changes the pixels the region is found in.
    if (this.wetSession && (this.wetSession.layerId !== layer.id || this.wetSession.oil)) this.dryWet();
    const pixels = opts.sampleAll ? this.readCompositePixels() : this.readLayerRegion(layer, this.fullRect());
    const mask = this.colorMatchMask(pixels, sx, sy, opts.tolerance, this.selectionCoverage(), true, opts.gap ?? 0);
    if (!mask) return false;
    // Grow (4-connected dilation, inside the selection) so the wash tucks
    // under anti-aliased line art, like the Fill tool's Grow.
    const sel = this.selectionCoverage();
    for (let g = 0; g < Math.max(0, Math.round(opts.grow ?? 0)); g++) {
      const add: number[] = [];
      for (let i = 0; i < mask.length; i++) {
        if (mask[i]) continue;
        if (sel && !sel[i]) continue;
        const x = i % w;
        if ((x > 0 && mask[i - 1]) || (x < w - 1 && mask[i + 1]) || (i >= w && mask[i - w]) || (i < mask.length - w && mask[i + w])) add.push(i);
      }
      for (const i of add) mask[i] = 1;
    }
    const field = washField(mask, w, h, sx, sy, { weight: sel });
    if (!field || field.count < 4) return false;

    this.record('beginWashFill', { point, color, opts });
    const rect = { x: field.x0, y: field.y0, width: field.x1 - field.x0, height: field.y1 - field.y0 };
    if (!this.wetRenderer.ensure(w, h, rect)) return false;
    if (!this.wetSession) {
      this.wetRenderer.setOilMode(false);
      this.snapshotWetBefore(layer);
      this.wetSession = {
        layerId: layer.id,
        oil: false,
        bounds: { minX: field.x0, minY: field.y0, maxX: field.x1, maxY: field.y1 },
        touched: { minX: field.x0, minY: field.y0, maxX: field.x1, maxY: field.y1 },
        alloc: { minX: field.x0, minY: field.y0, maxX: field.x1, maxY: field.y1 },
        fresh: null,
        steps: 0,
        measuredAt: -1,
        timeAcc: 0,
        lastNow: null,
      };
    } else {
      this.wetCover(this.wetSession, field.x0, field.y0, field.x1, field.y1);
    }
    this.wetRenderer.setWashField(field);
    const water = Math.min(1, Math.max(0, opts.water));
    this.washFill = {
      from: -WASH_MARGIN,
      end: field.maxDist + WASH_MARGIN,
      speed: Math.max(0.5, opts.speed),
      band: {
        from: 0,
        to: 0,
        level: 0.5 + 2 * water,
        pigment: Math.min(1, Math.max(0, opts.pigment)),
        soft: Math.max(0, opts.soft),
        grade: Math.min(1, Math.max(0, opts.grade)),
        maxDist: field.maxDist,
        // Scene-linear docs paint in linear light, like a wet stroke.
        color: isFloatColor(this.gl) ? rgbToLinear(color) : color,
      },
    };
    this.options.onNeedsRender?.();
    return true;
  }

  /** A wash fill is still spreading. */
  get washFillActive(): boolean {
    return this.washFill !== null;
  }

  /** Lay the next band of the wash fill (called once per sim step). */
  private advanceWashFill(): void {
    const wf = this.washFill;
    if (!wf) return;
    const to = wf.from + wf.speed;
    this.wetRenderer.depositWash({ ...wf.band, from: wf.from, to });
    this.wetClock.depositWater(wf.band.level);
    wf.from = to;
    if (wf.from >= wf.end) this.endWashFill();
  }

  private endWashFill(): void {
    if (!this.washFill) return;
    this.washFill = null;
    this.wetRenderer.setWashField(null);
  }

  /** Turn sampled stamps into water+pigment dabs (with symmetry) and deposit. */
  private depositWetDabs(stamps: StampPoint[]): void {
    const ws = this.wetStroke;
    const s = this.wetSession;
    if (!ws || !s || stamps.length === 0) return;
    const radius = ws.size / 2;
    // Water halo (v0.199.2): the water reaches `halo` × the pigment's radius.
    const halo = Math.min(3, Math.max(1, ws.fluid.halo ?? 1));
    const reach = radius * halo;
    const dabs: WetDab[] = [];
    const heightDabs: HeightDab[] = [];
    let maxWater = 0;
    // Drag distance for this batch: path length × fraction, clamped (see
    // WET_DRAG_FRAC). Direction is per-dab from the stamp segments.
    let batchLen = 0;
    {
      let bx = ws.last?.x ?? stamps[0].x;
      let by = ws.last?.y ?? stamps[0].y;
      for (const stamp of stamps) {
        batchLen += Math.hypot(stamp.x - bx, stamp.y - by);
        bx = stamp.x;
        by = stamp.y;
      }
    }
    // Blow (v0.135.0): a directed air stream — amplify the drag distance and
    // let it coast farther than a brush shove (still bounded per batch).
    const blow = ws.fluid.blow ?? 0;
    const speed = Math.min(
      WET_DRAG_MAX * (1 + 2 * blow),
      batchLen * WET_DRAG_FRAC * (1 + 4 * blow),
    );
    let px = ws.last?.x ?? stamps[0].x;
    let py = ws.last?.y ?? stamps[0].y;
    let dirX = 0;
    let dirY = 0;
    for (const stamp of stamps) {
      const p = Math.max(0, Math.min(1, stamp.pressure ?? 0.5));
      const dx = stamp.x - px;
      const dy = stamp.y - py;
      const dl = Math.hypot(dx, dy);
      // The brush empties as it travels and turns into a dry brush that skips
      // the paper's valleys (wet-dab.ts). Oils keep a full brush.
      ws.travel += dl;
      const reservoir = ws.fluid.oil ? 1 : wetReservoir(ws.travel, ws.size, ws.fluid.water);
      const { water, pigment, rewet } = wetDabAmounts(ws.fluid, p, reservoir);
      const dry = dryBrush(reservoir);
      const grainThr = dryGrainThreshold(p, ws.fluid.water);
      maxWater = Math.max(maxWater, water);
      if (dl > 1e-3) {
        dirX = dx / dl;
        dirY = dy / dl;
      } // zero-length segment: keep the previous direction
      // Tip direction holds through sub-pixel moves (an atan2 of near-zero
      // motion snaps to 0 and flicks the nib sideways — the mixer's rule).
      if (dl > 0.25) ws.dirAngle = Math.atan2(dy, dx);
      const rot = ws.tipForm ? wetDabRotation(ws.tipForm, ws.dirAngle, stamp) : 0;
      px = stamp.x;
      py = stamp.y;
      const vx = dirX * speed;
      const vy = dirY * speed;
      const push = (x: number, y: number, pvx: number, pvy: number, prot: number) => {
        dabs.push({ x, y, radius, water, pigment, color: ws.color, vx: pvx, vy: pvy, rewet, dry, grainThr, rot: prot, halo });
        if (ws.impasto > 0) heightDabs.push({ x, y, radius, amount: ws.impasto * 0.12 * (0.4 + 0.6 * p) });
        this.wetCover(s, x - reach - 2, y - reach - 2, x + reach + 2, y + reach + 2);
      };
      if (ws.transforms) {
        for (const tf of ws.transforms) {
          // Transform the velocity as a direction (delta of two transformed
          // points), so mirrored strokes shove their paint the mirrored way.
          const t = applyTransform(tf, stamp.x, stamp.y);
          const t2 = applyTransform(tf, stamp.x + vx, stamp.y + vy);
          // The nib turns with its copy: transform the tip's axis too.
          const t3 = applyTransform(tf, stamp.x + Math.cos(rot), stamp.y + Math.sin(rot));
          push(t.x, t.y, t2.x - t.x, t2.y - t.y, ws.tipForm ? Math.atan2(t3.y - t.y, t3.x - t.x) : 0);
        }
      } else {
        push(stamp.x, stamp.y, vx, vy, rot);
      }
    }
    ws.last = { x: px, y: py };
    // Re-wet needs the settled layer to lift from (and erase into).
    const layer = (ws.fluid.rewet ?? 0) > 0 ? this.paintLayerById(s.layerId) : null;
    this.wetRenderer.deposit(
      dabs,
      layer ? { texture: layer.texture, framebuffer: layer.framebuffer } : undefined,
      ws.tip,
    );
    if (heightDabs.length > 0) this.heightRenderer.stamp(s.layerId, heightDabs);
    // Dabs set water levels (MAX blend), so the largest one bounds the paper.
    this.wetClock.depositWater(maxWater);
  }

  /**
   * Advance the drying simulation. Called once per rAF frame by the canvas
   * (like `airbrushTick`); converts elapsed time into fixed SIM_DT steps so
   * the sim never depends on frame rate. Returns true when it stepped (the
   * canvas re-renders). Records the step count so replay is deterministic.
   */
  wetTick(now: number): boolean {
    const s = this.wetSession;
    if (this.contextLost || !s || !this.wetRenderer.active) return false;
    // Pause while another interaction mutates the layer — their history
    // snapshots must not race the settle writes.
    if (
      this.activeStroke ||
      this.smudgeState ||
      this.transformState ||
      this.adjustState ||
      this.liquifyState ||
      this.gradientActive
    ) {
      s.lastNow = now;
      return false;
    }
    if (s.lastNow === null) {
      s.lastNow = now;
      return false;
    }
    s.timeAcc += now - s.lastNow;
    s.lastNow = now;
    const steps = Math.min(4, Math.floor(s.timeAcc / SIM_DT_MS));
    // Cap absorbs stalls (background tab): drop the backlog, don't spiral.
    s.timeAcc = Math.min(s.timeAcc - steps * SIM_DT_MS, SIM_DT_MS);
    if (steps <= 0) return false;
    this.record('wetTick', { steps });
    this.runWetSteps(steps);
    return true;
  }

  /** Run n fixed sim steps (shared by the live tick and replay). */
  private runWetSteps(n: number): void {
    const s = this.wetSession;
    if (!s || n <= 0) return;
    const layer = this.paintLayerById(s.layerId);
    if (!layer) {
      // Layer vanished (deleted mid-wet without dry — defensive): drop the wet
      // state; there is nothing to settle into.
      this.wetSession = null;
      this.wetClock.reset();
      this.wetRenderer.release();
      return;
    }
    for (let i = 0; i < n; i++) {
      // Diffusion moves at most 2 px per step (the kernel's outer ring), and
      // the velocity field advects up to V_MAX = 2 px/step more — always, not
      // just under tilt: slope-driven flow and coasting momentum exist with
      // the canvas level, so the rect must always contain both.
      const g = WET_STEP_REACH;
      s.bounds.minX -= g;
      s.bounds.minY -= g;
      s.bounds.maxX += g;
      s.bounds.maxY += g;
      s.alloc.minX -= g;
      s.alloc.minY -= g;
      s.alloc.maxX += g;
      s.alloc.maxY += g;
      // A spreading wash lays its next band before the step moves the water.
      this.advanceWashFill();
      this.applyWetExtent(s);
      grow(s.touched, s.bounds);
      const rect = this.clampToDoc(s.bounds);
      const alloc = this.clampToDoc(s.alloc);
      if (rect) this.wetRenderer.step(layer.framebuffer, rect, false, alloc ?? rect);
      s.steps++;
      // Measure on the step's own rect; a wash keeps writing water over its
      // whole field, so its rect is not shrunk while it spreads.
      if (rect && !this.washFill && s.steps % WET_MEASURE_STEPS === 0 && this.wetRenderer.requestExtent(rect)) {
        s.measuredAt = s.steps;
        s.fresh = null;
      }
      // LIVE OILS never auto-dry — the paint stays workable until the artist
      // dries it (💧 Dry) or an interaction forces a dry (undo, layer switch,
      // transform, export — the existing dryWet() call sites).
      if (this.wetClock.step() === 'dry' && !this.wetStroke && !this.washFill && !s.oil) {
        this.finishWetSession();
        return;
      }
    }
  }

  /** Force-settle everything and commit the wet session as one history entry. */
  dryWet(): void {
    if (this.contextLost || !this.wetSession) return;
    if (this.wetStroke) this.endWetStroke();
    this.record('dryWet', {});
    this.finishWetSession();
  }

  /**
   * Doc-sized GPU copies of a layer as it was when an interaction began —
   * undo's "before" without a readback. Reading the whole layer back at the
   * first touch stalled it (a 2048² 16-bit layer is 64 MB as floats); a blit
   * costs nothing, and the interaction's end reads back only the rect it
   * touched. One slot per interaction kind (a wet session can still be drying
   * while you smudge), reused, reallocated when the canvas size changes.
   */
  private wetBefore: LayerSnapshot | null = null;
  /** The session layer's relief before it (live oils build impasto), for undo. */
  private wetHeightBefore: HeightSnapshot | null = null;
  private smudgeBefore: LayerSnapshot | null = null;

  private snapshotLayer(slot: LayerSnapshot | null, layer: Layer): LayerSnapshot {
    const gl = this.gl;
    const { width: w, height: h } = this.doc;
    if (!slot || slot.w !== w || slot.h !== h) {
      this.freeSnapshot(slot);
      const texture = createTexture(gl, w, h);
      slot = { texture, framebuffer: createFramebuffer(gl, texture), w, h };
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, slot.framebuffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return slot;
  }

  private freeSnapshot(slot: LayerSnapshot | null): void {
    if (!slot) return;
    this.gl.deleteFramebuffer(slot.framebuffer);
    this.gl.deleteTexture(slot.texture);
  }

  private snapshotWetBefore(layer: Layer): void {
    this.wetBefore = this.snapshotLayer(this.wetBefore, layer);
    if (this.wetHeightBefore) this.heightRenderer.takeSnapshot(this.wetHeightBefore);
    this.wetHeightBefore = this.heightRenderer.snapshot(layer.id);
  }

  /** A deposit (or wash field) at this doc-px box: the sim must cover it. */
  private wetCover(s: NonNullable<PaintEngine['wetSession']>, minX: number, minY: number, maxX: number, maxY: number): void {
    const box = { minX, minY, maxX, maxY };
    grow(s.bounds, box);
    grow(s.alloc, box);
    if (s.fresh) grow(s.fresh, box);
    else s.fresh = { ...box };
  }

  /**
   * Shrink the sim rect to a finished wet-extent measurement. The cells held
   * every non-zero texel when it was requested; since then each step can
   * have spread state WET_STEP_REACH px further, and deposits since then are
   * in `fresh`. Pixels outside that are exactly zero in both ping-pong pairs
   * and would update to zero, so leaving them out changes no pixel.
   */
  private applyWetExtent(s: NonNullable<PaintEngine['wetSession']>): void {
    const ext = this.wetRenderer.takeExtent();
    if (ext === undefined || this.washFill) return;
    s.bounds = shrinkWetBounds(s.bounds, ext, s.fresh, s.steps - s.measuredAt, WET_STEP_REACH);
  }

  private finishWetSession(): void {
    const s = this.wetSession;
    if (!s) return;
    // A wash still spreading stops where it is: what's down stays.
    this.endWashFill();
    this.wetSession = null;
    this.wetClock.reset();
    const heightSnap = this.wetHeightBefore;
    this.wetHeightBefore = null;
    const laid = heightSnap ? this.heightRenderer.takeSnapshot(heightSnap) : null;
    const layer = this.paintLayerById(s.layerId);
    let wetRect: Rect | null = null;
    if (layer) {
      // Everything still suspended lies inside the active rect; the layer
      // changed wherever the sim ever ran.
      const dryRect = this.clampToDoc(s.bounds);
      if (dryRect) this.wetRenderer.dryNow(layer.framebuffer, dryRect);
      grow(s.touched, s.bounds);
      const rect = this.clampToDoc(s.touched);
      wetRect = rect;
      if (rect && this.wetBefore) {
        const before = this.readFramebufferRegion(this.wetBefore.framebuffer, rect);
        const after = this.readLayerRegion(layer, rect);
        const entry = this.buildRegionEntry(layer, rect, before, after);
        this.history.push(laid ? this.withHeightRegionHistory(entry, layer.id, laid.rect, laid.before) : entry, 'Wet paint');
      }
    }
    this.wetRenderer.release();
    // Only the session's layer changed (contentChanged also asks for the render).
    this.contentChanged(layer ? s.layerId : undefined, wetRect);
  }

  // ── Gradient tool ──

  private gradientActive = false;
  /** Last gradient params, recorded as one command on commit. Before v0.188.0
   *  the record was `{opacity, a, b, color, color2}` (linear only, two stops);
   *  replay still reads that form through `legacyStops`. */
  private gradientParams: {
    opacity: number;
    a: { x: number; y: number };
    b: { x: number; y: number };
    shape: GradientShape;
    stops: ResolvedStop[];
  } | null = null;

  beginGradient(opacity: number): void {
    if (this.contextLost || this.interactionActive) return;
    const layer = this.activeLayer();
    if (!layer || !layer.visible || isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return;
    this.clearStrokeBuffer();
    // Reuses the active-stroke overlay for live preview + flatten.
    this.activeStroke = { opacity, erase: false, layerId: layer.id, blendMode: 'normal' };
    this.gradientActive = true;
    this.gradientParams = null;
  }

  /** Repaint the live gradient: `shape` maps position to t, `stops` (already
   *  resolved to colours, sRGB) map t to colour. */
  updateGradient(
    a: { x: number; y: number },
    b: { x: number; y: number },
    shape: GradientShape,
    stops: ResolvedStop[],
  ): void {
    if (!this.gradientActive || this.contextLost || !this.activeStroke) return;
    if (stops.length === 0) return;
    this.gradientParams = { opacity: this.activeStroke.opacity, a, b, shape, stops };
    this.compositor.renderGradientInto(
      this.strokeFramebuffer, this.doc, a, b, shape, stops, this.activeSelectionTexture(),
    );
    this.options.onNeedsRender?.();
  }

  endGradient(): void {
    if (!this.gradientActive) return;
    if (this.gradientParams) this.record('gradient', this.gradientParams);
    this.gradientActive = false;
    const stroke = this.activeStroke;
    this.activeStroke = null;
    if (this.contextLost || !stroke) return;
    const layer = this.paintLayerById(stroke.layerId);
    if (!layer) return;
    const rect = this.fullRect();
    const before = this.readLayerRegion(layer, rect);
    this.compositor.drawTextureOnto(
      layer.framebuffer, this.strokeTexture, this.doc, stroke.opacity, 'normal', 0, 0, layer.alphaLock,
    );
    const after = this.readLayerRegion(layer, rect);
    this.history.push(
      this.buildRegionEntry(layer, rect, before, after), 'Gradient',
    );
    this.contentChanged();
  }

  cancelGradient(): void {
    if (!this.gradientActive) return;
    this.gradientActive = false;
    this.activeStroke = null;
    this.options.onNeedsRender?.();
  }

  // ── Recording (command log; see docs/recording-mode-spec.md) ──

  get isRecording(): boolean {
    return this.recorder !== null;
  }

  /** Number of commands captured so far (for a live indicator). */
  get recordedCount(): number {
    return this.recorder?.count ?? 0;
  }

  /** The drawing's pigment-mixing model (1 = original, 2 = spectral). */
  getPigmentModel(): PigmentModel {
    return this.pigmentModel;
  }

  /**
   * Switch the drawing's pigment model (Document properties ▸ Pigment mixing).
   * Applies to paint mixed from now on — pixels already painted keep their
   * colours. Recorded, so a replay switches at the same point; a recording
   * made before v0.257.0 has no such command and replays with the model the
   * drawing is open with.
   */
  setPigmentModel(model: PigmentModel): void {
    if (model === this.pigmentModel) return;
    this.pigmentModel = model;
    this.applyPigmentModel();
    this.record('pigmentModel', { model });
  }

  /**
   * Switch how Add sums in a float drawing (Document properties ▸ Add
   * blending; color/add-model.ts). Live layers, groups and brush strokes that
   * use Add look different at once; pixels already flattened keep theirs.
   */
  setAddModel(model: AddModel): void {
    if (model === this.addModel) return;
    this.addModel = model;
    this.applyPigmentModel();
    this.record('addModel', { model });
    this.contentChanged();
  }

  /** Hand the drawing's colour models to the renderers that mix with them. */
  private applyPigmentModel(): void {
    this.compositor.addModel = this.addModel;
    this.compositor.pigmentModel = this.pigmentModel;
    this.smudgeRenderer.pigmentModel = this.pigmentModel;
    this.wetRenderer.setPigmentModel(this.pigmentModel);
  }

  /**
   * Begin recording: snapshot the current document as the replay start point
   * (cropped PNGs per layer), then log every subsequent mutating op. Async
   * because the snapshot encodes PNGs. No-op if already recording.
   */
  async startRecording(): Promise<void> {
    if (this.recorder || this.contextLost) return;
    const layers = await this.serializeLayersForFile();
    this.recorder = new Recorder(
      { width: this.doc.width, height: this.doc.height, activeLayerId: this.activeLayerId, layers },
      () => performance.now(),
    );
  }

  /** Stop recording and return the captured log (or null if not recording). */
  stopRecording(): Recording | null {
    const r = this.recorder;
    this.recorder = null;
    return r ? r.finish() : null;
  }

  /** Append one command to the active recording (no-op when not recording). */
  private record(op: string, args: unknown): void {
    this.recorder?.push(op, args);
  }

  /**
   * Append an interaction-track entry (cursor sample or UI action) to the active
   * recording. No-op when not recording. The UI feeds these; the engine just
   * timestamps them on the same clock as commands.
   */
  recordInteraction(i: Omit<import('./recording/recorder').RecInteraction, 't'>): void {
    this.recorder?.pushInteraction(i);
  }

  /**
   * Apply one recorded command — the replay primitive. Dispatches `op` to the
   * matching engine method. Unknown ops are ignored (forward-compat).
   */
  applyCommand(cmd: RecCommand): void {
    const a = cmd.args as Record<string, unknown>;
    switch (cmd.op) {
      case 'beginStroke':
        // A recording from before v0.204.17 has no stabilizer viewScale; it
        // was drawn at an effective 1, not at today's zoom (review N4).
        this.beginStroke(a.first as StampPoint, replayBrush(a.brush as BrushSettings), a.color as Rgb,
          a.erase as boolean, a.symmetry as SymmetryTransform[] | undefined, a.seed as number);
        break;
      case 'continueStroke': this.continueStroke(a.points as StampPoint[]); break;
      case 'resizeCanvas':
        this.resizeCanvas(
          a.newWidth as number, a.newHeight as number, a.dx as number, a.dy as number,
          (a.extend as [number, number, number, number] | null) ?? null,
        );
        break;
      case 'scaleImage':
        this.scaleImage(a.newWidth as number, a.newHeight as number);
        break;
      case 'setArtboards': this.setArtboards(a.boards as Artboard[]); break;
      case 'setSymbolLibrary': this.setSymbolLibrary(a.lib as SymbolDef[]); break;
      case 'setGlobalSwatches': this.setGlobalSwatches(a.lib as GlobalSwatch[]); break;
      case 'setArtBrushes': this.setArtBrushes(a.lib as StrokeArt[]); break;
      case 'setFillPatterns': this.setFillPatterns(a.lib as PatternDef[]); break;
      case 'shiftPaintRegion': this.shiftPaintRegion(a.rect as Rect, a.dx as number, a.dy as number, a.copy as boolean, a.label as string); break;
      case 'airbrush': this.brushEngine.spray(a.n as number); break;
      case 'endStroke': this.endStroke(); break;
      case 'floodFill':
        this.floodFill(
          a.point as { x: number; y: number },
          a.color as Rgb,
          a.tolerance as number,
          (a.grow as number) ?? 0,
          (a.gap as number | undefined) ?? 0,
        );
        break;
      case 'fillShape':
        this.fillShape(a.points as { x: number; y: number }[], a.color as Rgb,
          a.symmetry as SymmetryTransform[] | undefined,
          // Recordings made before v0.164.4 carry no opacity — they replay opaque.
          (a.opacity as number | undefined) ?? 1,
          // Before v0.258.0 every shape filled, anti-aliased.
          { erase: a.erase === true, antialias: a.antialias !== false });
        break;
      case 'addLayer': this.addLayer(a.id as string); break;
      case 'deleteLayer': this.deleteLayer(a.id as string); break;
      case 'clearLayer': this.clearLayer(a.id as string); break;
      case 'wetModel': break; // v0.199.0 recordings: one physics now, nothing to switch
      case 'pigmentModel': this.setPigmentModel(pigmentModelOf(a.model)); break;
      case 'addModel': this.setAddModel(addModelOf(a.model)); break;
      case 'fillLayerSolid': this.fillLayerSolid(a.id as string, a.color as Rgb); break;
      case 'setActiveLayer': this.setActiveLayer(a.id as string); break;
      case 'setLayerLook': this.setLayerLook(a.id as string, a.look as LookPatch); break;
      case 'setLayerProps': this.setLayerProps(a.id as string, a.props as Partial<LayerMeta> & { locked?: boolean; colorLabel?: LayerColor | null }); break;
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;

      // Smudge / wet
      case 'beginSmudge':
        this.beginSmudge(a.first as StampPoint, a.size as number, a.strength as number,
          (a.color as Rgb | null) ?? null, a.symmetry as SymmetryTransform[] | undefined,
          // A pre-v0.154.0 recording has no wetness/sizePressure in its `wet`,
          // so they default to 1 / 0 — which is exactly the old behaviour
          // (wetness was already folded into the recorded `strength`, and the
          // wet path had no pressure), so old replays stay bit-identical.
          a.wet as Parameters<PaintEngine['beginSmudge']>[5],
          a.impasto as number | undefined,
          a.dab as SmudgeDab | undefined);
        break;
      case 'continueSmudge': this.continueSmudge(a.points as StampPoint[]); break;
      case 'endSmudge': this.endSmudge(); break;
      case 'cleanMixer': this.cleanMixer(); break;
      case 'loadMixerPatch': this.loadMixerPatch(a.point as { x: number; y: number }, a.size as number); break;
      case 'clearMixerPatch': this.clearMixerPatch(); break;

      // Wet engine (fluid strokes + the drying simulation)
      case 'beginWashFill':
        this.beginWashFill(a.point as { x: number; y: number }, a.color as Rgb, a.opts as WashFillOptions);
        break;
      case 'beginWet':
        this.beginWetStroke(a.first as StampPoint, a.size as number,
          a.fluid as { water: number; pigment: number; rewet?: number; blow?: number; oil?: boolean; halo?: number }, a.color as Rgb,
          a.symmetry as SymmetryTransform[] | undefined, (a.impasto as number | undefined) ?? 0,
          a.tip as WetStrokeTip | undefined);
        break;
      case 'continueWet': this.continueWetStroke(a.points as StampPoint[]); break;
      case 'endWet': this.endWetStroke(); break;
      case 'wetTick': this.runWetSteps(a.steps as number); break;
      case 'dryWet': this.dryWet(); break;
      case 'wetTilt': this.setWetTilt(a.x as number, a.y as number); break;

      // Gradient (begin → update → commit, from the recorded final params)
      case 'gradient':
        this.beginGradient(a.opacity as number);
        this.updateGradient(
          a.a as { x: number; y: number }, a.b as { x: number; y: number },
          (a.shape as GradientShape | undefined) ?? 'linear',
          // Recordings made before v0.188.0 carry {color, color2} instead.
          (a.stops as ResolvedStop[] | undefined) ??
            legacyStops(a.color as Rgb, (a.color2 as Rgb | null | undefined) ?? null),
        );
        this.endGradient();
        break;

      // Liquify
      case 'beginLiquify':
        this.beginLiquify(a.point as { x: number; y: number }, a.mode as LiquifyMode, a.size as number, a.strength as number);
        break;
      case 'continueLiquify': this.continueLiquify(a.points as { x: number; y: number }[]); break;
      case 'endLiquify': this.endLiquify(); break;

      case 'alignLayers':
        this.alignLayers(a.offsets as { id: string; dx: number; dy: number }[]);
        break;

      // Transform (begin → set final params → commit)
      case 'transform':
        this.beginTransform();
        this.setTransformParams(a.t as DocTransform);
        this.endTransform();
        break;
      case 'distort':
        this.beginTransform();
        this.beginDistort();
        this.setDistortCorners(a.corners as { x: number; y: number }[]);
        this.endTransform();
        break;
      case 'warp':
        this.beginTransform();
        this.beginWarp();
        this.setWarpPoints(a.points as { x: number; y: number }[]);
        this.endTransform();
        break;

      // Adjustment (begin → set params → commit)
      case 'adjustment':
        this.beginAdjustment(a.kind as AdjustmentKind);
        this.updateAdjustment(a.params as AdjustmentParams);
        this.commitAdjustment();
        break;

      // Selection
      case 'selectShape':
        this.setSelectionPreview(a.points as SelPoint[], a.mode as SelMode, a.antialias === true);
        this.commitSelectionPreview();
        break;
      case 'selectAll': this.selectAll(); break;
      case 'selectFromLayerAlpha': this.selectFromLayerAlpha(a.id as string, a.mode as SelMode); break;
      case 'loadSelection': {
        const m = decodeMaskRle(a.rle as string, this.doc.width, this.doc.height);
        if (m) this.applySelectionRegion(m, a.mode as SelMode, a.rle as string);
        break;
      }
      case 'selectByColor':
        this.selectByColor(a.point as { x: number; y: number }, a.tolerance as number,
          a.mode as SelMode, a.contiguous as boolean, (a.sampleAll as boolean | undefined) ?? false,
          (a.gap as number | undefined) ?? 0);
        break;
      case 'invertSelection': this.invertSelection(); break;
      case 'deselect': this.deselect(); break;
      case 'setSelectionFeather': this.setSelectionFeather(a.radius as number); break;
      case 'growSelection': this.growSelection(a.deltaPx as number); break;
      case 'smoothSelection': this.smoothSelection(a.px as number); break;
      case 'maskFromSelection': this.maskFromSelection(a.id as string); break;
      case 'selectFromMask': this.selectFromMask(a.id as string, (a.mode as SelMode | undefined) ?? 'replace'); break;
      case 'setSmartFilters': this.setSmartFilters(a.id as string, a.filters as SmartFilter[]); break;
      case 'bakeSmartFilters': this.bakeSmartFilters(a.id as string); break;
      case 'setLayerStyles': this.setLayerStyles(a.id as string, sanitizeStyles(a.styles)); break;
      case 'bakeLayerStyles': this.bakeLayerStyles(a.id as string); break;
      case 'applyGlobalLight': this.applyGlobalLight(a.light as GlobalLight, (a.skipId as string | null) ?? undefined); break;
      case 'selectFromPaths': this.selectFromPaths(a.id as string, a.mode as SelMode); break;
      case 'fillPathsOnto': this.fillPathsOnto(a.id as string, a.targetId as string, a.color as Rgb, a.opacity as number); break;
      case 'maskFromPaths': this.maskFromPaths(a.id as string, a.targetId as string); break;

      // Layers
      case 'duplicateLayer': this.duplicateLayer(a.id as string, a.newId as string | undefined, a.newIds as string[] | undefined); break;
      case 'moveLayer': this.moveLayer(a.id as string, a.delta as 1 | -1); break;
      case 'moveNodeTo': this.moveNodeTo(a.id as string, a.parentId as string | null, a.index as number); break;
      case 'moveNodesTo': this.moveNodesTo(a.ids as string[], a.parentId as string | null, a.index as number); break;
      case 'groupLayer': this.groupLayer(a.id as string, a.groupId as string); break;
      case 'groupLayers': this.groupLayers(a.ids as string[], a.groupId as string); break;
      case 'ungroupLayer': this.ungroupLayer(a.id as string); break;
      case 'toggleClipped': this.toggleClipped(a.id as string); break;
      case 'toggleAlphaLock': this.toggleAlphaLock(a.id as string); break;
      case 'toggleMetallic': this.toggleMetallic(a.id as string); break;
      case 'setMetallic': this.setLayerMetallic(a.id as string, a.v as number); break;
      case 'setPaper': this.setPaper(a.paper as PaperSettings | null); break;
      case 'toggleInheritAlpha': this.toggleInheritAlpha(a.id as string); break;
      case 'addMask': this.addMask(a.id as string); break;
      case 'deleteMask': this.deleteMask(a.id as string); break;
      case 'toggleMaskActive': this.toggleMaskActive(a.id as string); break;
      case 'toggleMaskEnabled': this.toggleMaskEnabled(a.id as string); break;
      case 'invertMask': this.invertMask(a.id as string); break;
      case 'mergeDown': this.mergeDown(a.id as string); break;

      // Text
      case 'createTextLayer': this.createTextLayer(a.spec as TextSpec, a.id as string); break;
      case 'addTextObject': this.addTextObject(a.id as string, a.spec as TextSpec); break;
      case 'updateTextObject': this.updateTextObject(a.id as string, a.index as number, a.spec as TextSpec); break;
      case 'removeTextObject': this.removeTextObject(a.id as string, a.index as number); break;
      case 'rasterizeTextLayer': this.rasterizeTextLayer(a.id as string); break;
      case 'createPathLayer': this.createPathLayer(a.spec as PathSpec, a.id as string, (a.name as string | undefined) ?? 'Path'); break;
      case 'createVectorLayer': this.createVectorLayer(a.id as string, (a.name as string | undefined) ?? 'Vector'); break;
      case 'arrangePathObjects': this.arrangePathObjects(a.id as string, a.indices as number[], a.dir as ArrangeDir, a.scope as string | undefined); break;
      case 'groupPathObjects': this.groupPathObjects(a.id as string, a.indices as number[], a.name as string | undefined, a.scope as string | undefined); break;
      case 'ungroupPathObjects': this.ungroupPathObjects(a.id as string, a.indices as number[], a.scope as string | undefined); break;
      case 'moveVectorNode': this.moveVectorNode(a.id as string, a.key as string, a.target as string, a.where as 'above' | 'below' | 'inside'); break;
      case 'setShapeFlags': this.setShapeFlags(a.id as string, a.shapeId as string, a.flags as { hidden?: boolean; locked?: boolean }); break;
      case 'setVectorGroupFlags': this.setVectorGroupFlags(a.id as string, a.groupId as string, a.flags as { hidden?: boolean; locked?: boolean }); break;
      case 'renameVectorGroup': this.renameVectorGroup(a.id as string, a.groupId as string, a.name as string); break;
      case 'makeClippingMask': this.makeClippingMask(a.id as string, a.indices as number[], a.scope as string | undefined); break;
      case 'blendOp': this.blendOp(a.id as string, a.op as Parameters<PaintEngine['blendOp']>[1]); break;
      case 'repeatOp': this.repeatOp(a.id as string, a.op as Parameters<PaintEngine['repeatOp']>[1]); break;
      case 'livePaintOp': this.livePaintOp(a.id as string, a.op as Parameters<PaintEngine['livePaintOp']>[1]); break;
      case 'solidOp': this.solidOp(a.id as string, a.op as Parameters<PaintEngine['solidOp']>[1]); break;
      case 'releaseClippingMask': this.releaseClippingMask(a.id as string, a.indices as number[], a.scope as string | undefined); break;
      case 'addPathObject': this.addPathObject(a.id as string, a.spec as PathSpec); break;
      case 'addPathObjects': this.addPathObjects(a.id as string, a.specs as PathSpec[], a.tree as VectorNode[] | undefined); break;
      case 'setPathObjects': this.setPathObjects(a.id as string, a.specs as PathSpec[]); break;
      case 'replacePathObjects': this.replacePathObjects(a.id as string, a.indices as number[], a.specs as PathSpec[], a.at as 'front' | 'back'); break;
      case 'updatePathObject': this.updatePathObject(a.id as string, a.index as number, a.spec as PathSpec); break;
      case 'removePathObject': this.removePathObject(a.id as string, a.index as number); break;
      case 'rasterizePathLayer': this.rasterizePathLayer(a.id as string); break;
      case 'moveTextObject':
        if (this.beginTextMove(a.id as string, a.index as number)) {
          this.updateTextMove(a.dx as number, a.dy as number);
          this.endTextMove();
        }
        break;

      // Image insert — `_bitmap` is pre-decoded from the recorded data URL.
      case 'insertImage':
        if (a._bitmap) this.insertImage(a._bitmap as ImageBitmap, a.id as string);
        break;
      case 'stampVisible':
        this.stampVisible(a.id as string);
        break;
      case 'flattenImage':
        this.flattenImage(a.id as string);
        break;
      case 'createAdjustmentLayer':
        this.createAdjustmentLayer(a.kind as AdjustmentKind, a.id as string, a.params as AdjustmentParams);
        break;
      case 'updateAdjustmentParams':
        this.previewAdjustmentParams(a.id as string, a.params as AdjustmentParams);
        break;
    }
  }

  // ── History ──

  undo(): void {
    // Never under a live adjustment preview: the layer holds preview pixels
    // and the session's 'before' would go stale (the store closes it first).
    if (this.contextLost || this.activeStroke || this.adjustState) return;
    this.dryWet(); // wet paint settles first, so undo targets whole entries
    this.record('undo', {});
    this.history.undo();
    this.options.onNeedsRender?.();
  }

  redo(): void {
    // Never under a live adjustment preview: the layer holds preview pixels
    // and the session's 'before' would go stale (the store closes it first).
    if (this.contextLost || this.activeStroke || this.adjustState) return;
    this.dryWet();
    this.record('redo', {});
    this.history.redo();
    this.options.onNeedsRender?.();
  }

  /** Names of the undo / redo steps, oldest first (`History.labels`). */
  historyLabels(): { undo: string[]; redo: string[] } {
    return this.history.labels();
  }

  /**
   * Undo (negative) or redo (positive) `steps` steps at once — a click in the
   * Undo History panel. Each step goes through `undo()` / `redo()`, so each is
   * recorded for replay and stays exactly one Ctrl+Z.
   */
  stepHistory(steps: number): void {
    const n = Math.trunc(steps);
    for (let i = 0; i < Math.abs(n); i += 1) {
      if (n < 0) {
        if (!this.history.canUndo) break;
        this.undo();
      } else {
        if (!this.history.canRedo) break;
        this.redo();
      }
    }
  }

  // ── Layer operations (all structural ops push history entries) ──

  layersMeta(): LayerMeta[] {
    const meta = (n: LayerNode): LayerMeta => ({
      id: n.id,
      name: n.name,
      visible: n.visible,
      opacity: n.opacity,
      blendMode: n.blendMode,
      kind: isGroup(n) ? 'group' : 'layer',
      clipped: isGroup(n) ? false : n.clipped,
      locked: isGroup(n) ? false : n.locked,
      alphaLock: isGroup(n) ? false : n.alphaLock,
      metallic: isGroup(n) ? undefined : n.metallic,
      inheritAlpha: isGroup(n) ? false : n.inheritAlpha,
      hasMask: isGroup(n) ? false : hasMask(n),
      maskActive: isGroup(n) ? false : n.maskActive,
      maskEnabled: isGroup(n) ? true : n.maskEnabled !== false,
      holdFrames: n.holdFrames,
      animTrack: isGroup(n) ? n.animTrack : undefined,
      animStart: n.animStart,
      animRole: n.animRole,
      // A copy, for the same reason as `panel` below.
      animMotion: cloneMotion(n.animMotion),
      children: isGroup(n) ? n.children.map(meta) : undefined,
      // A COPY, not the engine's object: the store's `reconcile` writes the
      // next emit's values into whatever objects it holds, and a split's undo
      // keeps the old spec to put back. Handing it by reference let the store
      // overwrite that spec with the cut shape, so undoing a split removed the
      // new panel but left the old one cut (field test, 2026-12-25).
      panel: isGroup(n) ? clonePanelMeta(n).panel : undefined,
      colorLabel: n.colorLabel,
      ...(isGroup(n) ? {} : lookMetaOf(n)),
      collapsed: isGroup(n) ? n.collapsed : undefined,
      texts: isGroup(n) ? undefined : n.texts,
      missingFont: isGroup(n) ? undefined : this.missingFontIn(n) ?? undefined,
      paths: isGroup(n) ? undefined : n.paths,
      vectorTree: isGroup(n) ? undefined : n.vectorTree,
      shapeMotion: isGroup(n) || !n.paths ? undefined : shapeMotions(n.paths, n.vectorTree),
      adjustmentKind: isGroup(n) ? undefined : n.adjustmentKind,
      adjustmentParams: isGroup(n) ? undefined : n.adjustmentParams,
      filters: isGroup(n) ? undefined : n.filters,
      styles: n.styles,
    });
    return this.doc.layers.map(meta);
  }

  setActiveLayer(id: string): void {
    if (!this.findNode(id)) return;
    if (this.wetSession && this.wetSession.layerId !== id) this.dryWet();
    this.record('setActiveLayer', { id });
    this.activeLayerId = id;
    this.emitLayers();
  }

  /**
   * Collapse / expand a group in the Layers panel.
   *
   * Deliberately NOT undoable and NOT recorded: twirling a group open is a way
   * of looking at the document, not a change to it, and putting it on the undo
   * stack would mean Ctrl+Z stepping back through folds instead of through
   * brush strokes. It still persists (see `label-meta.ts`), so it survives a
   * save — the same split Photoshop and Krita make.
   */
  setGroupCollapsed(id: string, collapsed: boolean): void {
    const node = this.findNode(id)?.node;
    if (!node || !isGroup(node)) return;
    node.collapsed = collapsed || undefined; // absent = expanded; keeps saves clean
    this.emitLayers();
    this.options.onMetaChanged?.();
  }

  /** Live property tweak (opacity slider, visibility, blend, rename). No history. */
  setLayerProps(
    id: string,
    props: Partial<Pick<LayerNode, 'name' | 'visible' | 'opacity' | 'blendMode'>> & {
      locked?: boolean;
      colorLabel?: LayerColor | null;
    },
  ): void {
    if (!this.findNode(id)) return;
    this.record('setLayerProps', { id, props });
    this.applyLayerProps(id, props);
  }

  /** Assign metadata to a node and refresh UI/render — no history, no recording. */
  private applyLayerProps(
    id: string,
    props: Partial<Pick<LayerNode, 'name' | 'visible' | 'opacity' | 'blendMode'>> & {
      locked?: boolean;
      colorLabel?: LayerColor | null;
    },
  ): void {
    const node = this.findNode(id)?.node;
    if (!node) return;
    const { locked, colorLabel, ...rest } = props;
    Object.assign(node, rest);
    // `locked` lives on paint layers only — never stamp it onto a group.
    if (locked !== undefined && !isGroup(node)) node.locked = locked;
    // A colour label rides BOTH kinds, and clearing it is `null` on the wire so
    // the key survives the round trip: a plain `undefined` would be dropped by
    // the `...rest` spread above and by `record()`'s JSON, leaving "no label"
    // indistinguishable from "don't touch the label" — and un-labelling a row
    // would silently do nothing.
    if (colorLabel !== undefined) node.colorLabel = colorLabel ?? undefined;
    this.emitLayers();
    // Metadata-only changes reached the UI and the renderer but never the
    // autosave: `onContentChanged` (which schedules the save) fires only for
    // pixels, so a rename, a lock, a hide or an opacity tweak with no stroke
    // after it was silently lost on reload. Colour labels ride this same path.
    this.options.onMetaChanged?.();
    this.options.onNeedsRender?.();
  }

  /**
   * Apply a metadata change (opacity / blend mode / visibility / name / lock)
   * and push a single undo entry. The UI captures `before` at the start of a
   * gesture (e.g. an opacity-slider drag) and calls this once on commit, so a
   * whole drag collapses into one reversible step rather than many.
   */
  commitLayerProps(
    id: string,
    before: Partial<Pick<LayerNode, 'name' | 'visible' | 'opacity' | 'blendMode'>> & { locked?: boolean; colorLabel?: LayerColor | null },
    after: Partial<Pick<LayerNode, 'name' | 'visible' | 'opacity' | 'blendMode'>> & { locked?: boolean; colorLabel?: LayerColor | null },
  ): void {
    if (!this.findNode(id)) return;
    // No-op (e.g. drag returned to its start value) — apply but don't record history.
    const changed = (Object.keys(after) as (keyof typeof after)[]).some((k) => after[k] !== before[k]);
    this.record('setLayerProps', { id, props: after });
    this.applyLayerProps(id, after);
    if (!changed) return;
    this.history.push({
      bytes: 128,
      undo: () => this.applyLayerProps(id, before),
      redo: () => this.applyLayerProps(id, after),
    }, 'Layer properties');
  }

  /**
   * Live look change (mask density / feather, Blend If) — no history, like a
   * slider being dragged. Pass the value to clear: density 1, feather 0,
   * blendIf null.
   */
  setLayerLook(id: string, look: LookPatch): void {
    if (!this.findNode(id)) return;
    this.record('setLayerLook', { id, look });
    this.applyLayerLook(id, look);
  }

  /** A look change as one undo step (`before` captured at gesture start). */
  commitLayerLook(id: string, before: LookPatch, after: LookPatch): void {
    if (!this.findNode(id)) return;
    this.record('setLayerLook', { id, look: after });
    this.applyLayerLook(id, after);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.history.push({
      bytes: 256,
      undo: () => this.applyLayerLook(id, before),
      redo: () => this.applyLayerLook(id, after),
    }, 'Layer look');
  }

  private applyLayerLook(id: string, look: LookPatch): void {
    const node = this.findNode(id)?.node;
    if (!node || isGroup(node)) return;
    if (look.maskDensity !== undefined) node.maskDensity = look.maskDensity >= 1 ? undefined : Math.max(0, look.maskDensity);
    if (look.maskFeather !== undefined) node.maskFeather = look.maskFeather > 0 ? look.maskFeather : undefined;
    if (look.blendIf !== undefined) node.blendIf = blendIfIsOff(look.blendIf) ? undefined : lookMetaOf({ blendIf: look.blendIf! }).blendIf;
    if (look.vectorMask !== undefined) node.vectorMask = look.vectorMask ? lookMetaOf({ vectorMask: look.vectorMask }).vectorMask : undefined;
    if (look.knockout !== undefined) node.knockout = look.knockout ?? undefined;
    this.emitLayers();
    this.options.onMetaChanged?.();
    this.options.onNeedsRender?.();
  }

  /** Clear a layer (or just the selected region, when a selection exists). */
  clearLayer(id: string): void {
    if (this.contextLost || this.interactionActive) return;
    this.dryWet();
    const layer = this.paintLayerById(id);
    if (!layer || layer.locked) return;
    this.record('clearLayer', { id });
    const gl = this.gl;
    const rect = this.fullRect();
    const before = this.readLayerRegion(layer, rect);
    // Snapshot the impasto relief before clearing it, so undo restores both the
    // pixels and the height field (the field isn't in the pixel history).
    const hadHeight = !!this.heightRenderer.get(id);
    const heightBefore = hadHeight ? this.heightRenderer.readField(id) : null;

    // A full-document selection (e.g. Ctrl+A) clears the whole layer — take the
    // simple gl.clear path rather than the masked blit, so "select all + delete"
    // reliably empties the canvas.
    const fullSelection = this.selectionBase ? isFullCoverage(this.selectionBase) : false;
    const mask = this.selectionBase && !fullSelection ? this.activeSelectionTexture() : null;
    if (mask) {
      // Keep only the unselected pixels: scratch = layer × (1 − mask) → layer.
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scratchFramebuffer);
      gl.viewport(0, 0, this.doc.width, this.doc.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.compositor.drawTextureMasked(this.scratchFramebuffer, layer.texture, this.doc, mask, false);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scratchFramebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, layer.framebuffer);
      gl.blitFramebuffer(
        0, 0, this.doc.width, this.doc.height,
        0, 0, this.doc.width, this.doc.height,
        gl.COLOR_BUFFER_BIT, gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // Clear the impasto relief under the selection too (else stale height
      // lights fresh paint drawn there later).
      this.heightRenderer.maskClear(id, mask);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.viewport(0, 0, this.doc.width, this.doc.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // Whole-layer clear → drop its impasto height field entirely.
      this.heightRenderer.release(id);
    }

    const after = this.readLayerRegion(layer, rect);
    const base = this.buildRegionEntry(layer, rect, before, after);
    const withHeight = hadHeight ? this.withHeightHistory(base, id, heightBefore) : base;
    // Clearing the whole layer empties it, off-canvas pixels included; a
    // selection only reaches the canvas, so those stay.
    const ovBefore = layer.overflow ?? null;
    this.history.push(this.withOverflowHistory(withHeight, layer, ovBefore, mask ? ovBefore : null), 'Clear layer');
    this.contentChanged();
  }

  /**
   * Fill a whole paint layer with one opaque colour, ignoring the selection —
   * "Apply paper colour" (v0.197.0) repaints the Background layer with the
   * paper's sheet colour. One undo step; recorded for replay. Pixels past the
   * canvas edge are dropped (the layer is now a plain sheet).
   */
  fillLayerSolid(id: string, color: Rgb): void {
    if (this.contextLost || this.interactionActive) return;
    this.dryWet();
    const layer = this.paintLayerById(id);
    if (!layer || layer.locked) return;
    this.record('fillLayerSolid', { id, color });
    const gl = this.gl;
    const rect = this.fullRect();
    const before = this.readLayerRegion(layer, rect);
    const hadHeight = !!this.heightRenderer.get(id);
    const heightBefore = hadHeight ? this.heightRenderer.readField(id) : null;
    const c = isFloatColor(gl) ? rgbToLinear(color) : color; // scene-linear docs store linear light
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.viewport(0, 0, this.doc.width, this.doc.height);
    gl.clearColor(c[0], c[1], c[2], 1); // opaque, so premultiplied = straight
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.heightRenderer.release(id);
    const after = this.readLayerRegion(layer, rect);
    const base = this.buildRegionEntry(layer, rect, before, after);
    const withHeight = hadHeight ? this.withHeightHistory(base, id, heightBefore) : base;
    this.history.push(this.withOverflowHistory(withHeight, layer, layer.overflow ?? null, null), 'Fill layer');
    this.contentChanged();
  }

  /**
   * The new document's Background fill in the texture's colour space. The
   * option is sRGB (a hex from the New-drawing dialog); scene-linear (float)
   * documents store linear light, so convert — before v0.197.0 a coloured
   * Background came out lighter than picked in 16-bit float documents.
   */
  private backgroundFill(): [number, number, number, number] | null | undefined {
    const bg = this.options.background;
    if (!bg || !isFloatColor(this.gl)) return bg;
    const [r, g, b] = rgbToLinear([bg[0], bg[1], bg[2]]);
    return [r, g, b, bg[3]];
  }

  /**
   * The document's Background: the bottom-most top-level node when it is a
   * plain paint layer (not a group, text, path, adjustment or fill layer).
   * Null when the bottom of the stack is anything else.
   */
  backgroundLayerId(): string | null {
    const node = this.doc.layers[0];
    if (!node || isGroup(node) || isTextLayer(node) || isPathLayer(node) || isAdjustmentLayer(node)) return null;
    return node.id;
  }

  /** Toggle clipping mask: clip to the nearest non-clipped layer below. */
  toggleClipped(id: string): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node)) return;
    if (loc.index === 0 && !loc.node.clipped) return; // nothing below to clip to
    this.record('toggleClipped', { id });
    loc.node.clipped = !loc.node.clipped;
    this.layersChanged();
  }

  /** Toggle alpha (transparency) lock: paint recolours only existing pixels. */
  toggleAlphaLock(id: string): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node)) return;
    this.record('toggleAlphaLock', { id });
    loc.node.alphaLock = !loc.node.alphaLock;
    this.layersChanged();
  }

  /** Toggle metallic paint (v0.136.1): the compositor shades the layer with
   *  flake glints + colour-tinted specular (shimmers as the canvas rotates). */
  toggleMetallic(id: string): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node)) return;
    this.record('toggleMetallic', { id });
    loc.node.metallic = loc.node.metallic ? undefined : 1;
    this.layersChanged();
    this.options.onNeedsRender?.();
  }

  /** Metallic strength (v0.136.3): 0 turns it off, else 0.05..1 blends the
   *  metal shading over the plain paint. Live-set from the layer panel. */
  setLayerMetallic(id: string, strength: number): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node)) return;
    const v = Math.max(0, Math.min(1, strength));
    this.record('setMetallic', { id, v });
    loc.node.metallic = v > 0 ? v : undefined;
    this.layersChanged();
    this.options.onNeedsRender?.();
  }

  /** Toggle inherit alpha: clip the layer to the composite of everything below
   * it in its container. Mutually exclusive with a clipping mask. */
  toggleInheritAlpha(id: string): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node)) return;
    this.record('toggleInheritAlpha', { id });
    loc.node.inheritAlpha = !loc.node.inheritAlpha;
    if (loc.node.inheritAlpha) loc.node.clipped = false; // can't be both
    this.layersChanged();
  }

  /**
   * Update the document's print resolution. Metadata for most of the app, but
   * the engine needs it live: a screentone's cell is `dpi / lpi` doc px, so
   * changing DPI in Document Properties re-screens every tone on the page.
   */
  setDocDpi(dpi: number): void {
    if (!(dpi > 0) || dpi === this.docDpi) return;
    this.docDpi = dpi;
    // A physical paper is sized in mm, so its tile size in px follows DPI.
    const paper = this.docPaperSettings;
    if (paper && getGrain(paper.grainId)?.unitMm) this.setPaper(paper);
    this.contentChanged();
  }

  /** (Re)create `node`'s mask texture+fbo and fill it: `pixels` (RGBA in doc
   *  orientation) when restoring a snapshot, or opaque white (fully visible) when
   *  null. Used by the mask ops and their undo/redo so a deleted mask comes back
   *  pixel-identical. */
  private materializeMask(node: Layer, pixels: Uint8Array | Float32Array | null): void {
    const gl = this.gl;
    if (!hasMask(node)) {
      const tex = createTexture(gl, this.doc.width, this.doc.height);
      const fbo = createFramebuffer(gl, tex);
      try {
        assertAllocated(gl, fbo, 'a mask at this canvas size');
      } catch (err) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        throw err;
      }
      node.maskTexture = tex;
      node.maskFramebuffer = fbo;
    }
    if (pixels) {
      gl.bindTexture(gl.TEXTURE_2D, node.maskTexture!);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.doc.width, this.doc.height, gl.RGBA, pixels instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, pixels);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.bindTexture(gl.TEXTURE_2D, null);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, node.maskFramebuffer!);
      gl.clearColor(1, 1, 1, 1); // opaque white = fully visible
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /** Destroy a node's mask GL resources and clear its mask texture fields. */
  private destroyNodeMask(node: Layer): void {
    const gl = this.gl;
    if (node.maskFramebuffer) gl.deleteFramebuffer(node.maskFramebuffer);
    if (node.maskTexture) gl.deleteTexture(node.maskTexture);
    node.maskTexture = undefined;
    node.maskFramebuffer = undefined;
  }

  /** Add a non-destructive mask (a white = fully-visible RGBA texture) to a
   *  layer and switch painting to it. No-op if it already has one. Undoable. */
  addMask(id: string): void {
    if (this.contextLost || this.activeStroke) return;
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || hasMask(loc.node)) return;
    this.record('addMask', { id });
    const node = loc.node;
    const prevActive = node.maskActive;
    const prevEnabled = node.maskEnabled;
    this.materializeMask(node, null); // opaque white
    node.maskActive = true;
    this.layersChanged();
    this.contentChanged();
    this.history.push({
      bytes: 64,
      undo: () => {
        this.destroyNodeMask(node);
        node.maskActive = prevActive;
        node.maskEnabled = prevEnabled;
        this.layersChanged();
        this.contentChanged();
      },
      redo: () => {
        this.materializeMask(node, null);
        node.maskActive = true;
        this.layersChanged();
        this.contentChanged();
      },
    }, 'Add mask');
  }

  /** Remove a layer's mask (the layer's pixels are untouched). Undoable —
   *  snapshots the mask pixels so undo restores it exactly. */
  deleteMask(id: string): void {
    if (this.contextLost || this.activeStroke) return;
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || !hasMask(loc.node)) return;
    this.record('deleteMask', { id });
    const node = loc.node;
    const before = this.readLayerRegion(node, this.fullRect(), true);
    const prevActive = node.maskActive;
    const prevEnabled = node.maskEnabled;
    this.destroyNodeMask(node);
    node.maskActive = false;
    this.layersChanged();
    this.contentChanged();
    this.history.push({
      bytes: before.byteLength,
      undo: () => {
        this.materializeMask(node, before);
        node.maskActive = prevActive;
        node.maskEnabled = prevEnabled;
        this.layersChanged();
        this.contentChanged();
      },
      redo: () => {
        this.destroyNodeMask(node);
        node.maskActive = false;
        this.layersChanged();
        this.contentChanged();
      },
    }, 'Delete mask');
  }

  /** Toggle whether painting targets the mask or the layer colour. This is a
   *  paint-target *mode* (like selecting a layer), not a document edit, so it is
   *  intentionally not undoable. */
  toggleMaskActive(id: string): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || !hasMask(loc.node)) return;
    this.record('toggleMaskActive', { id });
    loc.node.maskActive = !loc.node.maskActive;
    this.layersChanged();
  }

  /** Toggle the mask effect on/off without deleting it (Procreate "Disable
   *  mask"). Affects the composited output, so it's undoable. */
  toggleMaskEnabled(id: string): void {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || !hasMask(loc.node)) return;
    this.record('toggleMaskEnabled', { id });
    const node = loc.node;
    const before = node.maskEnabled;
    const after = node.maskEnabled === false; // false → true, else → false
    node.maskEnabled = after;
    this.layersChanged();
    this.contentChanged();
    this.history.push({
      bytes: 16,
      undo: () => { node.maskEnabled = before; this.layersChanged(); this.contentChanged(); },
      redo: () => { node.maskEnabled = after; this.layersChanged(); this.contentChanged(); },
    }, 'Toggle mask');
  }

  /** Invert a layer's mask (swap hidden/revealed). Undoable as one mask edit. */
  invertMask(id: string): void {
    if (this.contextLost || this.activeStroke) return;
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || !hasMask(loc.node)) return;
    const layer = loc.node;
    this.record('invertMask', { id });
    const rect = this.fullRect();
    const before = this.readLayerRegion(layer, rect, true);
    const after = before.slice();
    const max = after instanceof Float32Array ? 1 : 255;
    for (let i = 0; i < after.length; i += 4) {
      after[i] = max - after[i]; // invert r/g/b; alpha stays (mask is opaque)
      after[i + 1] = max - after[i + 1];
      after[i + 2] = max - after[i + 2];
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, layer.maskTexture!);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x, rect.y, rect.width, rect.height, gl.RGBA, after instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, after);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.history.push(
      this.buildRegionEntry(layer, rect, before, after, true), 'Invert mask',
    );
    this.layersChanged();
    this.contentChanged();
  }

  /** Insert a new transparent layer above the active node (same container). */
  /** Room for `adding` more layers (the host's layer limit; groups do not count). */
  private layerRoom(adding = 1): boolean {
    const ask = this.options.canAddLayers;
    return !ask || ask(adding, flattenPaintLayers(this.doc.layers).length);
  }

  addLayer(id?: string): void {
    if (this.contextLost || this.activeStroke || !this.layerRoom()) return;
    const loc = this.findNode(this.activeLayerId);
    const parentId = loc?.parent?.id ?? null;
    const index = loc ? loc.index + 1 : this.doc.layers.length;
    const layer = createLayer(this.gl, this.doc.width, this.doc.height, this.nextLayerName(), undefined, id);
    this.record('addLayer', { id: layer.id });
    const container = this.containerOf(parentId);
    if (!container) return;
    container.splice(index, 0, layer);
    this.activeLayerId = layer.id;
    this.history.push({
      bytes: 64,
      undo: () => {
        destroyLayer(this.gl, layer);
        this.removeNode(layer.id);
      },
      redo: () => {
        this.reviveLayer(layer, null);
        this.containerOf(parentId)?.splice(index, 0, layer);
        this.activeLayerId = layer.id;
        this.layersChanged();
      },
    }, 'New layer');
    this.layersChanged();
  }

  /**
   * Insert a non-destructive adjustment layer above the active node. It owns no
   * pixels; at composite time it filters the stack below it (or, when clipped,
   * just the layer beneath). Returns the new layer id, or null.
   */
  createAdjustmentLayer(kind: AdjustmentKind, id?: string, params?: AdjustmentParams): string | null {
    if (this.contextLost || this.activeStroke || !this.layerRoom()) return null;
    const loc = this.findNode(this.activeLayerId);
    const parentId = loc?.parent?.id ?? null;
    const index = loc ? loc.index + 1 : this.doc.layers.length;
    const container = this.containerOf(parentId);
    if (!container) return null;
    const layer = createLayer(this.gl, this.doc.width, this.doc.height, this.adjustmentLayerName(kind), undefined, id);
    layer.adjustmentKind = kind;
    layer.adjustmentParams = params ?? defaultParams(kind);
    container.splice(index, 0, layer);
    this.activeLayerId = layer.id;
    this.record('createAdjustmentLayer', { kind, id: layer.id, params: layer.adjustmentParams });
    this.history.push({
      bytes: 64,
      undo: () => {
        destroyLayer(this.gl, layer);
        this.removeNode(layer.id);
      },
      redo: () => {
        this.reviveLayer(layer, null);
        this.containerOf(parentId)?.splice(index, 0, layer);
        this.activeLayerId = layer.id;
        this.layersChanged();
      },
    }, 'New adjustment layer');
    this.layersChanged();
    return layer.id;
  }

  /**
   * The screen angle a new tone should take, so successive tones do not
   * interfere. Two overlapping dot grids at similar angles beat into a moiré
   * pattern; the classic print offsets are 45/15/75/0, and 45 comes first
   * because a single tone at 45° is the least visually obtrusive.
   *
   * Derived from how many tones the document already has rather than a counter,
   * so it survives a reload and never depends on session state.
   */
  private nextToneAngle(): number {
    const OFFSETS = [45, 15, 75, 0];
    const n = flattenPaintLayers(this.doc.layers).filter((l) => l.adjustmentKind === 'tone').length;
    return OFFSETS[n % OFFSETS.length];
  }

  /**
   * Create a screentone layer, masked and ready to scrape.
   *
   * A tone is almost always wanted *somewhere* rather than everywhere, and the
   * way you take it away again is an eraser stroke on its mask — which
   * `beginStroke`'s adjustment guard already permits. So the layer arrives with
   * an opaque-white mask and `maskActive`, and the next eraser stroke scrapes
   * highlights out of it with no setup at all. One undo entry for both halves.
   */
  createToneLayer(params?: AdjustmentParams): string | null {
    if (this.contextLost || this.activeStroke) return null;
    let id: string | null = null;
    this.history.transact(() => {
      id = this.createAdjustmentLayer('tone', undefined, {
        ...defaultParams('tone'),
        angle: this.nextToneAngle(),
        ...params,
      });
      if (id) this.addMask(id);
    }, 'New tone layer');
    return id;
  }

  /**
   * Tone bucket — the most-used action in manga inking: click inside a closed
   * shape and fill it with tone. Four operations that all already existed,
   * composed into one undo entry:
   *
   *   selectByColor (contiguous, on the ink layer) → grow → createToneLayer →
   *   maskFromSelection
   *
   * The grow is the part that is easy to leave out and looks wrong without: ink
   * lines are anti-aliased, so a colour selection stops at the *outside* of the
   * soft edge and leaves a pale halo between the tone and the line. Expanding a
   * couple of pixels tucks the tone under the ink.
   */
  toneBucket(
    point: { x: number; y: number },
    tolerance = 0.15,
    params?: AdjustmentParams,
    growPx = 2,
    gap = 0,
  ): string | null {
    if (this.contextLost || this.activeStroke) return null;
    let id: string | null = null;
    this.history.transact(() => {
      // Select on whatever layer is active — the line art the artist clicked in.
      if (!this.selectByColor(point, tolerance, 'replace', true, false, gap)) return;
      if (growPx > 0) this.growSelection(growPx);
      id = this.createToneLayer(params);
      // Moves the selection into the tone's mask and clears it, leaving the
      // mask active so the next eraser stroke scrapes.
      if (id) this.maskFromSelection(id);
    }, 'Tone fill');
    return id;
  }

  /** Live param update during a slider drag — recomposites, no history/record. */
  previewAdjustmentParams(id: string, params: AdjustmentParams): void {
    const layer = this.paintLayerById(id);
    if (!layer || !isAdjustmentLayer(layer)) return;
    layer.adjustmentParams = plainParams(params);
    this.layersChanged();
  }

  /** Commit an adjustment-param change as a single undo step (slider release). */
  commitAdjustmentParams(id: string, before: AdjustmentParams, after: AdjustmentParams): void {
    const layer = this.paintLayerById(id);
    if (!layer || !isAdjustmentLayer(layer)) return;
    const b = plainParams(before);
    const a = plainParams(after);
    layer.adjustmentParams = plainParams(a);
    this.record('updateAdjustmentParams', { id, params: layer.adjustmentParams });
    this.history.push({
      bytes: 64,
      undo: () => {
        layer.adjustmentParams = plainParams(b);
        this.layersChanged();
      },
      redo: () => {
        layer.adjustmentParams = plainParams(a);
        this.layersChanged();
      },
    }, 'Adjustment settings');
    this.layersChanged();
  }

  /**
   * Set an adjustment layer's params and record them for replay WITHOUT an
   * undo step. For a change that belongs to an undo step already on the stack:
   * the Gradient tool's Fill-layer mode creates the layer on press (one step)
   * and drags its ramp; the creation's redo revives the same layer object, so
   * it comes back with these final params.
   */
  settleAdjustmentParams(id: string, params: AdjustmentParams): void {
    const layer = this.paintLayerById(id);
    if (!layer || !isAdjustmentLayer(layer)) return;
    layer.adjustmentParams = plainParams(params);
    this.record('updateAdjustmentParams', { id, params: layer.adjustmentParams });
    this.layersChanged();
  }

  /**
   * Create a fill layer (Photoshop's New Fill Layer) above the active node.
   * With a selection, the selection becomes its mask — Photoshop does the same
   * — and the layer, not the mask, stays the edit target so its on-canvas
   * handles work straight away. One undo step for both.
   */
  createFillLayer(kind: AdjustmentKind, params?: AdjustmentParams): string | null {
    if (this.contextLost || this.activeStroke || !isFillKind(kind)) return null;
    let id: string | null = null;
    this.history.transact(() => {
      id = this.createAdjustmentLayer(kind, undefined, params ? plainParams(params) : undefined);
      if (id && this.selectionBase && this.maskFromSelection(id)) {
        const layer = this.paintLayerById(id);
        if (layer) layer.maskActive = false;
      }
    }, 'New fill layer');
    this.layersChanged();
    return id;
  }

  private adjustmentLayerName(kind: AdjustmentKind): string {
    // Photoshop's names for its fill layers (a 'solid-fill' is a "Color Fill").
    if (kind === 'solid-fill') return 'Color Fill';
    // Title-case the kind id, e.g. 'brightness-contrast' → 'Brightness Contrast'.
    return kind.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  /**
   * Create a new layer above the active one, populate its texture via `fill`,
   * insert it and push a content-preserving history entry. Shared by image
   * insert and paste.
   */
  private addFilledLayer(name: string, fill: (layer: Layer) => void, id?: string): void {
    if (this.contextLost || this.activeStroke || !this.layerRoom()) return;
    const loc = this.findNode(this.activeLayerId);
    const parentId = loc?.parent?.id ?? null;
    const index = loc ? loc.index + 1 : this.doc.layers.length;
    const container = this.containerOf(parentId);
    if (!container) return;
    const layer = createLayer(this.gl, this.doc.width, this.doc.height, name, undefined, id);
    fill(layer);
    container.splice(index, 0, layer);
    this.activeLayerId = layer.id;
    const pixels = this.readLayerRegion(layer, this.fullRect());
    this.history.push({
      bytes: pixels.byteLength,
      undo: () => {
        destroyLayer(this.gl, layer);
        this.removeNode(layer.id);
      },
      redo: () => {
        this.reviveLayer(layer, pixels);
        this.containerOf(parentId)?.splice(index, 0, layer);
        this.activeLayerId = layer.id;
        this.layersChanged();
      },
    }, 'New layer');
    this.layersChanged();
  }

  /**
   * Merge all VISIBLE layers into a new "Merged" layer inserted above the active
   * one, leaving the originals intact — Photoshop's "Stamp Visible"
   * (Ctrl+Shift+Alt+E). Composites the visible stack straight into the new
   * layer's framebuffer (no readback; correct in 8-bit and float docs). Returns
   * the new layer id, or null.
   */
  stampVisible(id?: string): string | null {
    if (this.contextLost || this.activeStroke) return null;
    let newId: string | null = null;
    this.addFilledLayer(
      'Merged',
      (layer) => {
        newId = layer.id;
        this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, layer.framebuffer));
      },
      id,
    );
    if (newId) this.record('stampVisible', { id: newId });
    return newId;
  }

  /**
   * Flatten the whole document to a single layer: composite the visible stack
   * into one new "Flattened" layer and replace all existing layers/groups with
   * it (hidden layers are discarded — Photoshop "Flatten Image"). Undoable in one
   * step (the prior tree is kept alive for undo). Returns the new layer id.
   */
  flattenImage(id?: string): string | null {
    if (this.contextLost || this.activeStroke || this.doc.layers.length === 0) return null;
    const merged = createLayer(this.gl, this.doc.width, this.doc.height, 'Flattened', undefined, id);
    this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, merged.framebuffer));
    const before = this.captureStructure(); // refs to the prior tree (textures kept alive)
    const mergedPixels = this.readLayerRegion(merged, this.fullRect());
    this.doc.layers = [merged];
    this.activeLayerId = merged.id;
    this.record('flattenImage', { id: merged.id });
    this.history.push({
      bytes: mergedPixels.byteLength,
      undo: () => {
        destroyLayer(this.gl, merged);
        this.restoreStructure(before);
      },
      redo: () => {
        this.reviveLayer(merged, mergedPixels);
        this.doc.layers = [merged];
        this.activeLayerId = merged.id;
        this.layersChanged();
      },
    }, 'Flatten image');
    this.layersChanged();
    return merged.id;
  }

  /** Insert an image as a new layer, centred and scaled to fit the document. */
  insertImage(bitmap: ImageBitmap, id?: string): void {
    if (this.contextLost || this.activeStroke) return;
    const { width: dw, height: dh } = this.doc;
    // For recording, capture the ORIGINAL bitmap so replay re-places it identically.
    let recDataUrl: string | null = null;
    if (this.recorder) {
      const nat = document.createElement('canvas');
      nat.width = bitmap.width;
      nat.height = bitmap.height;
      nat.getContext('2d')?.drawImage(bitmap, 0, 0);
      recDataUrl = nat.toDataURL('image/png');
    }
    const scale = Math.min(1, dw / bitmap.width, dh / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    const x = (dw - w) / 2;
    const y = (dh - h) / 2;
    const cv = document.createElement('canvas');
    cv.width = dw;
    cv.height = dh;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(bitmap, x, y, w, h);
    let newId: string | null = null;
    this.addFilledLayer(
      'Image',
      (layer) => {
        newId = layer.id;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, cv);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.bindTexture(gl.TEXTURE_2D, null);
        // Scene-linear docs: the sRGB image was stored verbatim — decode to linear.
        this.compositor.linearizeUpload(layer.framebuffer, this.doc.width, this.doc.height);
      },
      id,
    );
    if (recDataUrl && newId) this.record('insertImage', { dataURL: recDataUrl, id: newId });
  }

  // ── Text layers ──

  /** Upload a 2D canvas into a layer's texture (premultiplied), replacing it. */
  private uploadCanvasToLayer(layer: Layer, canvas: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    // Scene-linear docs: text rasterized in sRGB — decode the layer to linear.
    this.compositor.linearizeUpload(layer.framebuffer, this.doc.width, this.doc.height);
    layer.displayScale = undefined; // text re-rasterized → regenerate display texture
  }

  /** Short display name from the first non-empty text object. */
  private textLayerName(specs: TextSpec[]): string {
    const first = specs.find((s) => s.text.trim().length > 0);
    const firstLine = first ? first.text.split('\n')[0].trim() : '';
    return firstLine ? firstLine.slice(0, 24) : 'Text';
  }

  /** Re-rasterize all of a text layer's objects into its texture. */
  private renderTextLayer(layer: Layer): void {
    // A missing font keeps the stored pixels (R5): never redraw in a fallback.
    if (this.missingFontIn(layer)) return;
    // Text on a path linked to a shape follows it (v0.228.6): re-derive first.
    if (layer.texts?.some((t) => t.onPath?.source)) this.syncLinkedTexts(layer);
    // While an object is being edited, omit it from the layer texture so the
    // editor textarea is the only copy on screen (no double — the rasterized
    // glyphs under a rotated/offset textarea read as a second text otherwise).
    layer.displayScale = undefined; // text changed → regenerate the crisp display texture
    if (layer.regionDisplay) layer.regionDisplay.key = '';
    // The shared object canvas, as region redraws use (renderObjectRect).
    this.renderTextRect(layer, this.visibleTexts(layer), { x: 0, y: 0, width: this.doc.width, height: this.doc.height });
  }

  /**
   * Re-derive the path of each text object on `layer` that is linked to a
   * shape, from that shape (`TextPath.source`). The path is derived state:
   * it is never recorded on its own, so whatever put the shape where it is
   * (an edit, a move, an undo) also put the text there. A shape that is gone
   * leaves the text on its last path. Returns true when anything changed.
   */
  private syncLinkedTexts(layer: Layer): boolean {
    if (this.missingFontIn(layer)) return false; // stays where its pixels are (R5)
    let changed = false;
    // New objects, never an edit in place: the document store holds these
    // same text objects, and an in-place write skips its change tracking —
    // the UI kept the old onPath, so a later Unlink did not show (v0.267.0).
    const next = (layer.texts ?? []).map((t) => {
      const src = t.onPath?.source;
      if (!src) return t;
      const shape = this.paintLayerById(src.layer)?.paths?.find((p) => p.id === src.shape);
      if (!shape) return t;
      const path = shapeToTextPath(shape, t);
      if (!path || sameSubpath(path, t.onPath!.path)) return t;
      changed = true;
      return { ...t, onPath: { ...t.onPath!, path } };
    });
    if (changed) layer.texts = next;
    return changed;
  }

  /** Re-render every text layer with text linked to a shape on `shapeLayerId`. */
  private refreshTextsLinkedTo(shapeLayerId: string): void {
    const walk = (nodes: LayerNode[]) => {
      for (const n of nodes) {
        if (isGroup(n)) walk(n.children);
        else if (isTextLayer(n) && n.texts?.some((t) => t.onPath?.source?.layer === shapeLayerId)) this.renderTextLayer(n);
      }
    };
    walk(this.doc.layers);
  }

  /**
   * Give shape `index` on vector layer `layerId` a stable id (if it has none)
   * and return it, for a link to the shape (type on a path). Not an undo
   * step: an id changes nothing you can see.
   */
  linkShape(layerId: string, index: number): string | null {
    const spec = this.paintLayerById(layerId)?.paths?.[index];
    if (!spec) return null;
    if (!spec.id) {
      spec.id = Math.random().toString(36).slice(2, 10);
      this.layersChanged(); // the store's copy carries the id too
    }
    return spec.id;
  }

  /**
   * Mark one text object as "being edited" so it's hidden from the layer texture
   * (the editor textarea shows it instead). Pass `id = null` to clear. Re-renders
   * the affected layer(s).
   */
  setEditingText(id: string | null, index: number): void {
    const prev = this.editingText;
    this.editingText = id !== null && index >= 0 ? { id, index } : null;
    const affected = new Set<string>();
    if (prev) affected.add(prev.id);
    if (this.editingText) affected.add(this.editingText.id);
    for (const aid of affected) {
      const layer = this.paintLayerById(aid);
      if (layer && isTextLayer(layer)) this.renderTextLayer(layer);
    }
    if (affected.size) this.contentChanged();
  }

  /** A text layer's specs and name, deep-copied (an undo entry's state). */
  private textLayerState(layer: Layer): TextLayerState {
    return { texts: layer.texts ? cloneTexts(layer.texts) : undefined, name: layer.name };
  }

  /**
   * One undo entry for a text-layer change: the layer's text SPECS (and name)
   * before and after, re-rendered on undo/redo. A text layer's pixels are
   * exactly what its specs draw (painting is disabled on it; anything that
   * rasterizes it drops the specs in its own entry). Until v0.215.15 text
   * edits, moves and transforms pushed full-layer pixel snapshots: two
   * whole-layer GPU readbacks plus a tile diff per edit (~0.5 s per font-size
   * step on a 3000 × 2000 16-bit drawing, against 11 ms to draw the text), and
   * undo restored the pixels but left the NEW specs on the layer, so the next
   * re-render — or a save and reopen — brought the undone change back.
   */
  private pushTextLayerEntry(layer: Layer, before: TextLayerState, after: TextLayerState): void {
    const restore = (st: TextLayerState) => {
      layer.texts = st.texts ? cloneTexts(st.texts) : undefined;
      layer.name = st.name;
      this.renderTextLayer(layer);
      this.layersChanged(); // name, and text-or-paint kind, may have changed
      this.contentChanged();
    };
    const bytes = 256 + JSON.stringify(before.texts ?? []).length + JSON.stringify(after.texts ?? []).length;
    this.history.push({ bytes, undo: () => restore(before), redo: () => restore(after) }, 'Edit text');
  }

  /** Mutate a text layer's objects, re-render, and push one undo entry. */
  private mutateTextLayer(layer: Layer, mutate: () => void): void {
    if (this.refuseMissingFont(layer)) return;
    const before = this.textLayerState(layer);
    mutate();
    this.renderTextLayer(layer);
    layer.name = this.textLayerName(layer.texts ?? []);
    this.pushTextLayerEntry(layer, before, this.textLayerState(layer));
    this.layersChanged(); // name may have changed
    this.contentChanged();
  }

  /**
   * Push a pixel-region undo entry for a destructive op that ALSO auto-rasterizes
   * a text layer (drops its objects), bundling both into a single undo step. For
   * non-text layers it behaves exactly like a plain region entry. Used by the
   * pixel-only ops that are allowed on text layers (Liquify, Adjustments).
   */
  private pushRasterizingEntry(
    layer: Layer,
    rect: Rect,
    before: Uint8Array | Float32Array,
    after: Uint8Array | Float32Array,
    label: string,
  ): void {
    const entry = this.buildRegionEntry(layer, rect, before, after);
    // Drop the object specs (text or path) — the layer becomes plain pixels.
    const prevTexts = layer.texts;
    const prevPaths = layer.paths;
    const prevTree = layer.vectorTree;
    if (prevTexts || prevPaths) {
      layer.texts = undefined;
      layer.paths = undefined;
      layer.vectorTree = undefined;
      this.layersChanged();
    }
    this.history.push({
      get bytes() {
        return entry.bytes;
      },
      undo: () => {
        entry.undo();
        if (prevTexts || prevPaths) {
          layer.texts = prevTexts;
          layer.paths = prevPaths;
          layer.vectorTree = prevTree;
          this.layersChanged();
        }
      },
      redo: () => {
        entry.redo();
        if (prevTexts || prevPaths) {
          layer.texts = undefined;
          layer.paths = undefined;
          layer.vectorTree = undefined;
          this.layersChanged();
        }
      },
    }, label);
  }

  /**
   * Topmost visible text object covering doc point `p` → its layer id + object
   * index, or null. Per-object bounds (computed, not pixel-read) so a layer with
   * several text objects routes the click to the right one; small pad for slack.
   */
  textLayerAt(p: { x: number; y: number }): { id: string; index: number; spec: TextSpec } | null {
    if (this.contextLost) return null;
    const { x, y } = p;
    const pad = 6;
    const layers = flattenPaintLayers(this.doc.layers);
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (!isTextLayer(l) || !l.visible) continue;
      const specs = l.texts!;
      for (let j = specs.length - 1; j >= 0; j--) {
        if (textSpecContains(specs[j], { x, y }, pad)) return { id: l.id, index: j, spec: specs[j] };
      }
    }
    return null;
  }

  /**
   * Create a new text (vector/object) layer above the active one, holding a
   * single text object. The caller must have loaded `spec.fontFamily` first
   * (await document.fonts.ready). Returns the new layer id, or null.
   */
  createTextLayer(spec: TextSpec, layerId?: string): string | null {
    if (this.contextLost || this.activeStroke) return null;
    { const l = layerId ? this.paintLayerById(layerId) : null; if (l && isTextLayer(l) && this.refuseMissingFont(l)) return null; }
    const texts = [{ ...spec }];
    const { canvas } = rasterizeTexts(texts, this.doc.width, this.doc.height);
    let newId: string | null = null;
    this.addFilledLayer(
      this.textLayerName(texts),
      (layer) => {
        layer.texts = texts;
        newId = layer.id;
        this.uploadCanvasToLayer(layer, canvas);
      },
      layerId,
    );
    if (newId) this.record('createTextLayer', { spec, id: newId });
    return newId;
  }

  /** Append a text object to an existing text layer (one undo entry). */
  addTextObject(id: string, spec: TextSpec): void {
    if (this.contextLost || this.activeStroke) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isTextLayer(layer) || layer.locked) return;
    this.record('addTextObject', { id, spec });
    this.mutateTextLayer(layer, () => {
      layer.texts = [...(layer.texts ?? []), { ...spec }];
    });
  }

  /** Replace one text object on a layer and re-rasterize (one undo entry). */
  updateTextObject(id: string, index: number, spec: TextSpec): void {
    if (this.contextLost || this.activeStroke) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isTextLayer(layer) || layer.locked) return;
    if (index < 0 || index >= layer.texts!.length) return;
    // Rich-text invariant: spec.text is the plain mirror of the runs. A caller
    // that changed the text but carried stale runs along (e.g. the plain
    // editor spreading the old spec) would render the OLD styled content —
    // drop the runs and fall back to whole-object styling instead.
    if (spec.runs && runsPlainText(spec.runs) !== spec.text) {
      spec = { ...spec, runs: undefined };
    }
    this.record('updateTextObject', { id, index, spec });
    this.mutateTextLayer(layer, () => {
      const next = [...layer.texts!];
      next[index] = { ...spec };
      layer.texts = next;
    });
  }

  /** Remove one text object; the layer becomes blank paint if it was the last. */
  removeTextObject(id: string, index: number): void {
    if (this.contextLost || this.activeStroke) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isTextLayer(layer) || layer.locked) return;
    if (index < 0 || index >= layer.texts!.length) return;
    this.record('removeTextObject', { id, index });
    this.mutateTextLayer(layer, () => {
      const next = layer.texts!.filter((_, k) => k !== index);
      layer.texts = next.length ? next : undefined;
    });
  }

  /**
   * Drop a text layer's editable objects, turning it into a plain paint layer
   * (Krita's "Convert to Paint Layer"). The pixels are untouched — only the
   * re-editability goes away, so you can freely brush on it without the next
   * text edit re-rasterizing over your work. No-op for non-text layers.
   */
  rasterizeTextLayer(id: string): void {
    if (this.contextLost) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isTextLayer(layer)) return;
    this.record('rasterizeTextLayer', { id });
    // Undoable (v0.215.15): text undo now restores specs, so a conversion with
    // no entry of its own would be silently reverted by undoing an earlier
    // text edit. The pixels are the same before and after.
    const before = this.textLayerState(layer);
    layer.texts = undefined;
    this.history.push({
      bytes: 256 + JSON.stringify(before.texts ?? []).length,
      undo: () => {
        layer.texts = before.texts ? cloneTexts(before.texts) : undefined;
        this.layersChanged();
      },
      redo: () => {
        layer.texts = undefined;
        this.layersChanged();
      },
    }, 'Rasterize text');
    this.layersChanged();
  }

  // ── Vector path (object) layers — parallels the text-layer methods above ──

  /** Rasterize a layer's `paths[]` into its texture: clear, then stroke (and
   *  later fill) each path. Stroked through the real brush engine so paths
   *  inherit the preset's textured nib. */
  private renderPathLayer(layer: Layer): void {
    this.renderPathLayerPixels(layer);
    // Text on a path linked to one of these shapes follows them (v0.228.6).
    this.refreshTextsLinkedTo(layer.id);
  }

  private renderPathLayerPixels(layer: Layer): void {
    // All vector (fills and plain strokes): one 2D-canvas pass for the whole
    // layer, uploaded once — the way text layers render (v0.224.4). The
    // per-object path below reads, blends and writes the layer once per
    // object on the CPU: ~5 ms a shape, so a 200-shape layer took over a
    // second per edit and every drag frame. One pass is a few ms. The 2D
    // canvas blends overlaps in sRGB (as browsers and the sharp display do).
    const paths = layer.paths ?? [];
    if (paths.length && paths.every(isVectorSpec)) {
      // The same renderer as an edit's region redraw (renderPathRect), over
      // the whole document, so the two give identical pixels.
      layer.displayScale = undefined; // regenerated at its scale on demand
      if (layer.regionDisplay) layer.regionDisplay.key = ''; // and the region raster
      this.renderPathRegion(layer, [{ x: 0, y: 0, width: this.doc.width, height: this.doc.height }]);
      return;
    }
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Clipping masks (v0.240.0): a clip path is not drawn; a clipped shape —
    // fills, Plain and Brush strokes alike — is drawn inside its clip chain.
    const clips = this.clipsOf(layer);
    const masks = new Map<string, ClipMask>();
    // Line jumps (v0.255.0): a connector that jumps draws as its jumped copy.
    const jumped = jumpedShapes(layer.paths ?? []);
    const fades = this.groupFades.get(layer);
    const paint = (list: readonly PathSpec[], onto: Layer, depth: number): void => {
      if (fades) {
        const runs = fadeRuns(list, fades, depth);
        if (runs.some((r) => r.fade)) {
          for (const r of runs) {
            if (!r.fade) paintShapes(r.specs, onto);
            else if (r.fade.opacity > 0) this.paintFaded(layer, onto, r.fade.opacity, (own) => paint(r.specs, own, depth + 1));
          }
          return;
        }
      }
      paintShapes(list, onto);
    };
    const paintShapes = (list: readonly PathSpec[], onto: Layer): void => {
      for (const own of list) {
        if (clips?.skips(own)) continue;
        const chain = clips?.clipsOf(own);
        const spec = jumped.get(own) ?? own;
        let mask: ClipMask | null = null;
        if (chain?.length) {
          const key = chain.map((c) => c.id ?? '').join('/');
          mask = masks.get(key) ?? this.clipMask(chain);
          if (mask) masks.set(key, mask);
        }
        this.rasterizePathSpec(onto, spec, mask);
      }
    };
    try {
      paint(layer.paths ?? [], layer, 0);
    } finally {
      for (const m of masks.values()) if (m.texture) this.gl.deleteTexture(m.texture);
    }
    layer.displayScale = undefined; // content changed → regenerate any crisp display texture
  }

  /** Draw with `fn` on an empty picture, then put that on `onto` at `opacity`. */
  private paintFaded(layer: Layer, onto: Layer, opacity: number, fn: (own: Layer) => void): void {
    const gl = this.gl;
    const texture = createTexture(gl, this.doc.width, this.doc.height);
    const own = Object.create(layer) as Layer;
    const picture = attachOwnPicture(gl, own, layer, texture, createFramebuffer(gl, texture));
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, own.framebuffer);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      fn(own);
      this.compositor.drawTextureOnto(onto.framebuffer, own.texture, this.doc, Math.min(1, opacity), 'normal', 0, 0, false);
    } finally {
      picture.dispose();
    }
  }

  /** A clip chain's coverage over the document (the paths intersected), as
   *  alpha for CPU coverage; its texture is made when a Brush stroke needs it. */
  private clipMask(chain: readonly PathSpec[]): ClipMask | null {
    const { width: w, height: h } = this.doc;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    chain.forEach((c, k) => {
      ctx.globalCompositeOperation = k === 0 ? 'source-over' : 'destination-in';
      ctx.beginPath();
      traceSubpaths(ctx as unknown as VectorContext, geometryOf(c).filter((sp) => sp.closed && sp.anchors.length >= 3));
      ctx.fillStyle = '#ffffff';
      ctx.fill(c.fillRule ?? 'evenodd');
    });
    const data = ctx.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return { canvas, alpha, texture: null };
  }

  /** The mask as a texture (made once, freed after the layer renders). */
  private clipMaskTexture(m: ClipMask): WebGLTexture {
    if (m.texture) return m.texture;
    const gl = this.gl;
    const tex = createTexture(gl, this.doc.width, this.doc.height);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, m.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    m.texture = tex;
    return tex;
  }

  /** Rasterize one PathSpec into `layer.framebuffer`: fill first (under), then
   *  stroke through the brush engine (on top). Either may be absent. */
  private rasterizePathSpec(layer: Layer, spec: PathSpec, mask: ClipMask | null = null): void {
    this.rasterizePathFill(layer, spec, mask);
    const s = spec.stroke;
    if (!s) return; // fill-only path: done
    if (isPlainStroke(s)) {
      this.rasterizePlainStroke(layer, spec, mask);
      return;
    }
    // Smoothing/stabilizer make the brush LAG behind its input — fine for
    // freehand, but a path must trace its polyline exactly (the EMA otherwise
    // falls short of a far endpoint). Disable both for faithful vector raster.
    const brush: BrushSettings = {
      // The path's own copy of its brush; paths saved before have none and
      // resolve their id (R5, stroke/path-brush.ts).
      ...strokeBrush(s, this.resolveBrush, BRUSH_PRESETS[0]),
      size: s.size,
      opacity: 1,
      smoothing: 0,
      stabilizer: undefined,
    };
    const color: Rgb = s.color;
    const compositeStroke = () => {
      // A clipped shape: the stroke buffer keeps only what is inside the clip.
      if (mask) this.compositor.multiplyByMask(this.strokeFramebuffer, this.clipMaskTexture(mask), this.doc);
      this.compositor.drawTextureOnto(
        layer.framebuffer,
        this.strokeTexture,
        this.doc,
        s.opacity,
        brush.blendMode ?? 'normal',
        0,
        0,
        false,
      );
    };

    /**
     * A path with many subpaths — speed lines emit hundreds — used to cost a
     * `clearStrokeBuffer` **and** a full-document composite *each*, so 300 lines
     * meant ~600 whole-canvas passes.
     *
     * When the stroke is fully opaque we can draw every subpath into the stroke
     * buffer and composite once, and the result is **identical**, not merely
     * similar: source-over at alpha 1 is idempotent, so whether two overlapping
     * lines merge in the buffer and then composite, or composite one after the
     * other, the layer ends up the same. Below full opacity they genuinely
     * differ — each subpath would composite separately and overlaps would
     * darken — so that case keeps the original path exactly.
     */
    const batched = s.opacity >= 1 && spec.subpaths.length > 1;
    // Pen pressure the Pencil recorded (v0.253.0), along each subpath. A path
    // without it draws at full pressure, exactly as before.
    const prof = s.kind !== 'plain' ? cleanPressure(s.pressure) : undefined;
    if (batched) this.clearStrokeBuffer();
    for (const sub of geometryOf(spec)) {
      const poly = flattenSubpath(sub, 2);
      if (poly.length < 2) continue;
      let pressureOf = (_i: number) => 1;
      if (prof) {
        const cum = [0];
        for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
        const L = cum[cum.length - 1] || 1;
        pressureOf = (i) => pressureAt(prof, cum[i] / L);
      }
      if (!batched) this.clearStrokeBuffer();
      this.brushEngine.begin(
        // A closed subpath has no ends to taper (a tapering nib notched it
        // where it starts and ends).
        sub.closed ? withoutTaper(brush) : brush,
        color,
        { framebuffer: this.strokeFramebuffer, width: this.doc.width, height: this.doc.height, mask: null },
        { x: poly[0].x, y: poly[0].y, pressure: pressureOf(0) },
        undefined,
        // A fixed seed, so re-rasterizing (an edit, a transform, a reload) draws
        // the same jitter. Older paths without one share a default.
        s.seed ?? PATH_DEFAULT_SEED,
      );
      this.brushEngine.add(poly.slice(1).map((p, i) => ({ x: p.x, y: p.y, pressure: pressureOf(i + 1) })));
      this.brushEngine.end();
      if (!batched) compositeStroke();
    }
    if (batched) compositeStroke();
  }

  /** Fill the closed subpaths of a PathSpec into `layer.framebuffer` (source-over,
   *  even-odd across subpaths so islands become holes). No-op when the spec has no
   *  fill or no closed subpath. Mirrors `fillShape`'s premultiplied/linear math but
   *  composites at the fill opacity rather than a hard opaque fill. */
  private rasterizePathFill(layer: Layer, spec: PathSpec, mask: ClipMask | null = null): void {
    const f = spec.fill;
    if (!f) return;
    const { width: w, height: h } = this.doc;
    // Flatten every closed subpath to a polyline contour (open subpaths can't fill).
    const contours: { x: number; y: number }[][] = [];
    for (const sub of geometryOf(spec)) {
      if (!sub.closed || sub.anchors.length < 3) continue;
      const poly = flattenSubpath(sub, 2);
      if (poly.length >= 3) contours.push(poly);
    }
    if (contours.length === 0) return;

    // Coverage, not a binary mask: a path fill sits next to brush strokes that
    // are already antialiased, so a hard-edged fill reads as the odd one out.
    // The contours share one even-odd tally, so a nested subpath is a hole.
    const cov = new Uint8Array(w * h);
    rasterizeContoursCoverage(cov, w, h, contours);
    // A clipping mask: coverage only inside the clip chain.
    if (mask) for (let k = 0; k < cov.length; k++) if (cov[k]) cov[k] = Math.round((cov[k] * mask.alpha[k]) / 255);

    // Bounds of the filled region (skip the readback/write if empty). Any
    // non-zero coverage counts — the soft edge is part of the fill.
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!cov[y * w + x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX) return;

    const rect: Rect = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
    // A pattern (v0.266.0): the canvas renderer draws the patterned fill (it
    // clips to the shape), and its pixels are the shade; the coverage stays
    // the fill's, so an edge pixel is weighted once.
    if (hasPattern(f)) {
      const shade = this.patternShade(spec, rect);
      if (shade) {
        this.compositeCoverage(layer, rect, (x, y) => cov[(rect.y + y) * w + (rect.x + x)], f.color, f.opacity, shade);
        return;
      }
    }
    // A freeform gradient or a mesh (v0.268.0): its colours over the rect,
    // one sample per pixel centre; the coverage stays the fill's.
    if (hasField(f)) {
      const img = fieldImage(f.field, rect, rect.width, rect.height, [f.color[0], f.color[1], f.color[2], 1]);
      this.compositeCoverage(layer, rect, (x, y) => cov[(rect.y + y) * w + (rect.x + x)], f.color, f.opacity, (x, y) => {
        const i = (y * rect.width + x) * 4;
        return [img[i], img[i + 1], img[i + 2], img[i + 3]];
      });
      return;
    }
    // A gradient is sampled at each pixel centre, in document space.
    const shade = f.gradient ? gradientSampler(f.gradient) : null;
    this.compositeCoverage(
      layer,
      rect,
      (x, y) => cov[(rect.y + y) * w + (rect.x + x)],
      f.color,
      f.opacity,
      shade ? (x, y) => shade(rect.x + x + 0.5, rect.y + y + 0.5) : undefined,
    );
  }

  /** A patterned fill's colour per pixel of `rect` (rect-relative, straight
   *  RGB 0..1 and alpha), drawn by the canvas renderer without the shape's
   *  clip, so the edge is the coverage's. Null when it cannot be drawn. */
  private patternShade(spec: PathSpec, rect: Rect): ((x: number, y: number) => [number, number, number, number]) | null {
    const f = spec.fill;
    if (!hasPattern(f)) return null;
    const canvas = document.createElement('canvas');
    canvas.width = rect.width;
    canvas.height = rect.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    // The whole rect as the shape: the pattern fills it all, and the fill's
    // own coverage cuts it to the shape.
    const r = { x: rect.x - 1, y: rect.y - 1, w: rect.width + 2, h: rect.height + 2 };
    const box: PathSpec = {
      subpaths: [{ closed: true, anchors: [{ x: r.x, y: r.y, kind: 'corner' }, { x: r.x + r.w, y: r.y, kind: 'corner' }, { x: r.x + r.w, y: r.y + r.h, kind: 'corner' }, { x: r.x, y: r.y + r.h, kind: 'corner' }] }],
      fill: { ...f, opacity: 1 },
    };
    ctx.setTransform(1, 0, 0, 1, -rect.x, -rect.y);
    drawVectorSpecs(ctx as unknown as VectorContext, [box], 'all');
    const data = ctx.getImageData(0, 0, rect.width, rect.height).data;
    return (x, y) => {
      const i = (y * rect.width + x) * 4;
      return [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, data[i + 3] / 255];
    };
  }

  /**
   * Source-over a solid colour into `rect` of the layer, weighted per pixel by
   * `coverage(x, y)` (0..255, rect-relative): an edge pixel blends in
   * proportion to how much of it the shape covers. Premultiplied:
   * out = colour·a + dst·(1 − a), a = opacity · coverage/255. Scene-linear
   * (float) documents get the colour converted to linear light.
   */
  private compositeCoverage(
    layer: Layer,
    rect: Rect,
    coverage: (x: number, y: number) => number,
    color: Rgb,
    opacity: number,
    /** Per-pixel colour and alpha (rect-relative), e.g. a gradient; replaces
     *  `color`, and its alpha multiplies `opacity`. */
    shade?: (x: number, y: number) => [number, number, number, number],
  ): void {
    const pixels = this.readLayerRegion(layer, rect);
    const float = pixels instanceof Float32Array;
    const FULL = float ? 1 : 255;
    const enc = (v: number) => (float ? v : Math.round(v));
    let c = float ? rgbToLinear(color) : color; // scene-linear docs store linear-light
    const fillOpacity = Math.max(0, Math.min(1, opacity));
    for (let y = 0; y < rect.height; y++) {
      for (let x = 0; x < rect.width; x++) {
        const cv = coverage(x, y);
        if (!cv) continue;
        let a = fillOpacity * (cv / 255);
        if (shade) {
          const s = shade(x, y);
          const rgb: Rgb = [s[0], s[1], s[2]];
          c = float ? rgbToLinear(rgb) : rgb;
          a *= s[3];
        }
        const inv = 1 - a;
        const aFull = FULL * a;
        const i = (y * rect.width + x) * 4;
        pixels[i] = enc(c[0] * aFull + pixels[i] * inv);
        pixels[i + 1] = enc(c[1] * aFull + pixels[i + 1] * inv);
        pixels[i + 2] = enc(c[2] * aFull + pixels[i + 2] * inv);
        pixels[i + 3] = enc(aFull + pixels[i + 3] * inv);
      }
    }
    this.writeLayerRegion(layer, rect, pixels);
  }

  /**
   * A plain (exact vector) stroke into `layer.framebuffer`: the 2D canvas draws
   * the stroke — exact curves, caps, joins, dashes (`vector/vector-paths.ts`) —
   * in white over the stroke's own bounds, and its alpha becomes the coverage
   * for `compositeCoverage` in the stroke's colour. Using coverage rather than
   * the canvas's RGB keeps the colour exact and lets float documents take it
   * in linear light. Docs/pro-vector-roadmap.md: rendering option C.
   */
  private rasterizePlainStroke(layer: Layer, spec: PathSpec, mask: ClipMask | null = null): void {
    const s = spec.stroke;
    if (!s || !isPlainStroke(s) || s.size <= 0 || s.opacity <= 0) return;
    const b = vectorSpecBounds(spec);
    if (!b) return;
    const x0 = Math.max(0, Math.floor(b.x));
    const y0 = Math.max(0, Math.floor(b.y));
    const x1 = Math.min(this.doc.width, Math.ceil(b.x + b.width));
    const y1 = Math.min(this.doc.height, Math.ceil(b.y + b.height));
    if (x1 <= x0 || y1 <= y0) return;
    const rect: Rect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    const canvas = document.createElement('canvas');
    canvas.width = rect.width;
    canvas.height = rect.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.translate(-rect.x, -rect.y);
    drawVectorSpecs(ctx as unknown as VectorContext, [spec], 'stroke');
    const alpha = ctx.getImageData(0, 0, rect.width, rect.height).data;
    const dw = this.doc.width;
    this.compositeCoverage(
      layer,
      rect,
      mask
        ? (x, y) => Math.round((alpha[(y * rect.width + x) * 4 + 3] * mask.alpha[(rect.y + y) * dw + rect.x + x]) / 255)
        : (x, y) => alpha[(y * rect.width + x) * 4 + 3],
      s.color,
      s.opacity,
    );
  }

  /** Snapshot → mutate the paths → re-rasterize → push one undo entry. */
  private mutatePathLayer(layer: Layer, mutate: () => void): void {
    const before = this.pathState(layer);
    mutate();
    this.reconcileVectorTree(layer);
    // Connectors follow their shapes, or let go when moved on their own, in
    // the same undo step (v0.254.0).
    if (layer.paths) layer.paths = settleConnectors(before.paths, layer.paths);
    if (layer.paths) layer.vectorTree = carryGroupPivots(layer.vectorTree, before.paths, layer.paths);
    this.renderPathLayer(layer);
    this.pushPathLayerEntry(layer, before, this.pathState(layer));
    this.layersChanged();
    this.contentChanged();
  }

  /** The layer's clipping masks against its shapes as they are now (null
   *  when it has none). */
  private clipsOf(layer: Layer): ClipLookup | null {
    return clipLookup(clipInfo(layer.vectorTree), layer.paths ?? []);
  }

  /**
   * Make a clipping mask of the shapes at `indices` (Ctrl/⌘+7): they are
   * grouped and the group's topmost shape becomes the clip path — it is not
   * drawn, and the rest show only inside it. Returns the group's shapes'
   * indices, or null (fewer than two items, or a group on top).
   */
  makeClippingMask(id: string, indices: readonly number[], scope?: string | null): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked || indices.length < 2) return null;
    this.reconcileVectorTree(layer);
    const ids = new Set(indices.map((i) => layer.paths![i]?.id).filter((x): x is string => !!x));
    let groupId = '';
    const name = `Clip Group ${listGroups(layer.vectorTree).length + 1}`;
    const next = mapScope(treeOf(layer.vectorTree, layer.paths!), scope, (items) => {
      const r = makeClipGroup(items, ids, name);
      if (r) groupId = r.groupId;
      return r?.tree ?? null;
    });
    if (!next) return null;
    this.record('makeClippingMask', { id, indices: [...indices], scope });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    const members = new Set(listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.ids ?? []);
    return layer.paths!.flatMap((p, i) => (members.has(p.id!) ? [i] : []));
  }

  /**
   * Blend (v0.262.0, engine/vector/blend.ts), one undo step each:
   * - make: the shapes at `indices` become a blend group, its steps made;
   * - options: change a blend's spacing, steps, distance or orientation;
   * - spine: the shape at `index` becomes the blend's spine (moved into the
   *   group, its paint taken off — the steps follow it);
   * - straight: the steps go in a straight line again; the spine path,
   *   which the blend took over, is removed (one undo brings it back);
   * - reverse: the ends' stacking order flips (Reverse Front to Back);
   * - release: the steps go, the ends stay grouped;
   * - expand: the steps become plain shapes.
   * Returns the blend's shapes' indices (to select), or null when nothing changed.
   */
  blendOp(
    id: string,
    op:
      | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<BlendOptions> }
      | { kind: 'options'; group: string; patch: Partial<BlendOptions> }
      | { kind: 'spine'; group: string; index: number }
      | { kind: 'straight' | 'reverse' | 'release' | 'expand'; group: string },
  ): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return null;
    this.reconcileVectorTree(layer);
    const paths = layer.paths!;
    const tree = treeOf(layer.vectorTree, paths);
    const find = (gid: string) => listGroups(tree).find((g) => g.group.id === gid) ?? null;
    let groupId = op.kind === 'make' ? '' : op.group;
    let nextTree: VectorNode[] | null = null;
    let nextPaths: PathSpec[] | null = null;
    if (op.kind === 'make') {
      const picked = op.indices.map((i) => paths[i]).filter((p): p is PathSpec => !!p?.id && !p.blendStep);
      if (picked.length < 2) return null;
      const ids = new Set(picked.map((p) => p.id!));
      const name = `Blend ${listGroups(tree).filter((g) => blendOf(g.group)).length + 1}`;
      nextTree = mapScope(tree, op.scope, (items) => {
        const r = groupItems(items, ids, { name, blend: { ...DEFAULT_BLEND, ...(op.options ?? {}) } });
        if (r) groupId = r.groupId;
        return r?.tree ?? null;
      });
    } else {
      const g = find(op.group);
      const o = blendOf(g?.group);
      if (!g || !o) return null;
      if (op.kind === 'options') {
        const next = { ...o, ...op.patch };
        if (JSON.stringify(blendOf({ ...g.group, blend: next })) === JSON.stringify(o)) return null;
        nextTree = patchGroup(tree, op.group, { blend: next });
      } else if (op.kind === 'spine') {
        const sp = paths[op.index];
        if (!sp?.id || sp.blendStep || o.spine === sp.id) return null;
        const moved = g.ids.includes(sp.id) ? tree : moveNode(tree, sp.id, op.group, 'inside');
        if (!moved) return null;
        nextTree = patchGroup(moved, op.group, { blend: { ...o, spine: sp.id } });
        const { fill: _f, stroke: _s, appearance: _a, ...bare } = sp;
        void _f;
        void _s;
        void _a;
        nextPaths = paths.map((p, i) => (i === op.index ? bare : p));
      } else if (op.kind === 'straight') {
        if (!o.spine) return null;
        const { spine: spineId, ...rest } = o;
        nextTree = patchGroup(tree, op.group, { blend: rest });
        // Left in the group it would be a third end: it goes.
        nextPaths = paths.filter((p) => p.id !== spineId);
      } else if (op.kind === 'reverse') {
        nextTree = tree.map(function flip(n: VectorNode): VectorNode {
          if (n.kind === 'shape') return n;
          if (n.group.id !== op.group) return { ...n, children: n.children.map(flip) };
          const ends = n.children.filter((c) => c.kind === 'shape' && !paths.find((p) => p.id === c.id)?.blendStep && c.id !== o.spine).reverse();
          let k = 0;
          return { ...n, children: n.children.map((c) => (c.kind === 'shape' && !paths.find((p) => p.id === c.id)?.blendStep && c.id !== o.spine ? ends[k++] : c)) };
        });
      } else {
        const r = (op.kind === 'release' ? releaseBlend : expandBlend)(tree, paths, op.group);
        nextTree = r.tree;
        nextPaths = r.paths;
      }
    }
    if (!nextTree) return null;
    this.record('blendOp', { id, op: JSON.parse(JSON.stringify(op)) });
    const t = nextTree;
    const ps = nextPaths;
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = t;
      if (ps) layer.paths = ps;
    });
    const members = new Set(listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.ids ?? []);
    return layer.paths!.flatMap((p, i) => (members.has(p.id!) ? [i] : []));
  }

  /**
   * Repeat (v0.264.0, engine/vector/repeat.ts), one undo step each:
   * - make: the shapes at `indices` become a repeat group (radial, grid or
   *   mirror), its copies made; each source takes its frame;
   * - options: change the layout or its numbers;
   * - release: the copies go, the sources stay grouped;
   * - expand: the copies become plain shapes.
   * Returns the repeat's shapes' indices (to select), or null when nothing changed.
   */
  repeatOp(
    id: string,
    op:
      | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<RepeatOptions> }
      | { kind: 'options'; group: string; patch: Partial<RepeatOptions> }
      | { kind: 'release' | 'expand'; group: string },
  ): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return null;
    this.reconcileVectorTree(layer);
    const paths = layer.paths!;
    const tree = treeOf(layer.vectorTree, paths);
    let groupId = op.kind === 'make' ? '' : op.group;
    let nextTree: VectorNode[] | null = null;
    let nextPaths: PathSpec[] | null = null;
    if (op.kind === 'make') {
      // Made shapes (blend steps, copies) come from their own sources.
      const picked = op.indices.map((i) => paths[i]).filter((p): p is PathSpec => !!p?.id && !p.blendStep && !p.repeatCopy);
      if (!picked.length) return null;
      const ids = new Set(picked.map((p) => p.id!));
      // Defaults sized to the shapes, so the copies start apart.
      const box = sourceBox(picked, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      const size = box ? Math.max(box.width, box.height, 1) : 100;
      const r = (v: number) => Math.max(1, Math.round(v));
      const fit: Partial<RepeatOptions> = { radius: r(size * 1.5), gapX: r(size * 0.25), gapY: r(size * 0.25), offset: r(size * 0.25) };
      const name = `Repeat ${listGroups(tree).filter((g) => repeatOf(g.group)).length + 1}`;
      nextTree = mapScope(tree, op.scope, (items) => {
        const g = groupItems(items, ids, { name, repeat: { ...DEFAULT_REPEAT, ...fit, ...(op.options ?? {}) } });
        if (g) groupId = g.groupId;
        return g?.tree ?? null;
      });
      if (nextTree) {
        // Every shape in the new group is a source, in the page's space now.
        const under = new Set(listGroups(nextTree).find((g) => g.group.id === groupId)?.ids ?? []);
        nextPaths = paths.map((p) => (p.id && under.has(p.id) && !p.repeatCopy && !p.blendStep ? withRepeatFrame(p) : p));
      }
    } else {
      const g = listGroups(tree).find((x) => x.group.id === op.group) ?? null;
      const o = repeatOf(g?.group);
      if (!g || !o) return null;
      if (op.kind === 'options') {
        const next = repeatOf({ ...g.group, repeat: { ...o, ...op.patch } })!;
        if (JSON.stringify(next) === JSON.stringify(o)) return null;
        nextTree = patchGroup(tree, op.group, { repeat: next });
      } else {
        const x = (op.kind === 'release' ? releaseRepeat : expandRepeat)(tree, paths, op.group);
        nextTree = x.tree;
        nextPaths = x.paths;
      }
    }
    if (!nextTree) return null;
    this.record('repeatOp', { id, op: JSON.parse(JSON.stringify(op)) });
    const t = nextTree;
    const ps = nextPaths;
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = t;
      if (ps) layer.paths = ps;
    });
    const members = new Set(listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.ids ?? []);
    return layer.paths!.flatMap((p, i) => (members.has(p.id!) ? [i] : []));
  }

  /**
   * 3D solids (v0.271.0, engine/vector/solid3d.ts), one undo step:
   * - make: the shapes at `indices` (in `scope`) become a solid's profile;
   * - options: change the solid's options;
   * - release: the faces go, the profile shows again;
   * - expand: the faces become plain shapes, the profile goes.
   * Returns the solid's shapes' indices, or null when nothing changed.
   */
  solidOp(
    id: string,
    op:
      | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<SolidOptions> }
      | { kind: 'options'; group: string; patch: Partial<SolidOptions> }
      | { kind: 'release' | 'expand'; group: string },
  ): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return null;
    this.reconcileVectorTree(layer);
    const paths = layer.paths!;
    const tree = treeOf(layer.vectorTree, paths);
    let groupId = op.kind === 'make' ? '' : op.group;
    let nextTree: VectorNode[] | null = null;
    let nextPaths: PathSpec[] | null = null;
    if (op.kind === 'make') {
      // Made shapes come from their own sources.
      const picked = op.indices.map((i) => paths[i]).filter((p): p is PathSpec => !!p?.id && !p.blendStep && !p.repeatCopy && !p.livePaintFace && !p.solidFace);
      if (!picked.length) return null;
      const ids = new Set(picked.map((p) => p.id!));
      const name = `3D ${listGroups(tree).filter((g) => solidOf(g.group)).length + 1}`;
      nextTree = mapScope(tree, op.scope, (items) => {
        const g = makeSolid(items, ids, name, op.options);
        if (g) groupId = g.groupId;
        return g?.tree ?? null;
      });
    } else {
      const g = listGroups(tree).find((x) => x.group.id === op.group) ?? null;
      const o = solidOf(g?.group);
      if (!g || !o) return null;
      if (op.kind === 'options') {
        const next = solidOf({ ...g.group, solid3d: { ...o, ...op.patch } })!;
        if (JSON.stringify(next) === JSON.stringify(o)) return null;
        nextTree = patchGroup(tree, op.group, { solid3d: next });
      } else {
        const x = (op.kind === 'release' ? releaseSolid : expandSolid)(tree, paths, op.group);
        nextTree = x.tree;
        nextPaths = x.paths;
      }
    }
    if (!nextTree) return null;
    this.record('solidOp', { id, op: JSON.parse(JSON.stringify(op)) });
    const t = nextTree;
    const ps = nextPaths;
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = t;
      if (ps) layer.paths = ps;
    });
    const members = new Set(listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.ids ?? []);
    return (layer.paths ?? []).flatMap((p, i) => (p.id && members.has(p.id) ? [i] : []));
  }

  /**
   * Live Paint (v0.269.0, engine/vector/live-paint.ts), one undo step each:
   * - paint: colour the area of `group` at `pt` with `fill` (null takes the
   *   colour out); with `make` and no group, the shapes at `make.indices`
   *   first become a Live Paint group (only when there is an area at `pt`);
   * - make: the shapes at `indices` become a Live Paint group;
   * - options: change the gap;
   * - release: the colour goes, the lines stay grouped;
   * - expand: the areas become plain shapes.
   * Returns the group's shapes' indices, or null when nothing changed.
   */
  livePaintOp(
    id: string,
    op:
      | { kind: 'paint'; group?: string; make?: { indices: readonly number[]; scope?: string | null }; pt: { x: number; y: number }; fill: import('./stroke/bezier-path').PathFillStyle | null; opacity?: number }
      | { kind: 'make'; indices: readonly number[]; scope?: string | null; options?: Partial<LivePaintOptions> }
      | { kind: 'options'; group: string; patch: Partial<LivePaintOptions> }
      | { kind: 'release' | 'expand'; group: string },
  ): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return null;
    this.reconcileVectorTree(layer);
    const paths = layer.paths!;
    const tree = treeOf(layer.vectorTree, paths);
    let groupId = op.kind === 'make' ? '' : (op.group ?? '');
    let nextTree: VectorNode[] | null = null;
    let nextPaths: PathSpec[] | null = null;
    const make = (indices: readonly number[], scope: string | null | undefined, options?: Partial<LivePaintOptions>): VectorNode[] | null => {
      // Made shapes (blend steps, repeat copies) come from their own sources.
      const picked = indices.map((i) => paths[i]).filter((p): p is PathSpec => !!p?.id && !p.blendStep && !p.repeatCopy && !p.livePaintFace);
      if (!picked.length) return null;
      const ids = new Set(picked.map((p) => p.id!));
      const name = `Live Paint ${listGroups(tree).filter((g) => livePaintOf(g.group)).length + 1}`;
      return mapScope(tree, scope, (items) => {
        const g = makeLivePaint(items, ids, name, options);
        if (g) groupId = g.groupId;
        return g?.tree ?? null;
      });
    };
    if (op.kind === 'paint') {
      let t: VectorNode[] = tree;
      if (!groupId && op.make) {
        const m = make(op.make.indices, op.make.scope);
        if (!m) return null;
        t = m;
      }
      if (!groupId) return null;
      const r = paintLiveFace(t, paths, groupId, op.pt.x, op.pt.y, op.fill ? { fill: op.fill, opacity: op.opacity } : null);
      if (!r) return null;
      nextTree = r.tree;
      nextPaths = r.paths;
    } else if (op.kind === 'make') {
      nextTree = make(op.indices, op.scope, op.options);
    } else {
      const g = listGroups(tree).find((x) => x.group.id === op.group) ?? null;
      const o = livePaintOf(g?.group);
      if (!g || !o) return null;
      if (op.kind === 'options') {
        const next = livePaintOf({ ...g.group, livePaint: { ...o, ...op.patch } })!;
        if (JSON.stringify(next) === JSON.stringify(o)) return null;
        nextTree = patchGroup(tree, op.group, { livePaint: next });
      } else {
        const x = (op.kind === 'release' ? releaseLivePaint : expandLivePaint)(tree, paths, op.group);
        nextTree = x.tree;
        nextPaths = x.paths;
      }
    }
    if (!nextTree) return null;
    this.record('livePaintOp', { id, op: JSON.parse(JSON.stringify(op)) });
    const t = nextTree;
    const ps = nextPaths;
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = t;
      if (ps) layer.paths = ps;
    });
    const members = new Set(listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.ids ?? []);
    return layer.paths!.flatMap((p, i) => (members.has(p.id!) ? [i] : []));
  }

  /** Release the clipping masks holding the shapes at `indices`
   *  (Ctrl/⌘+Alt+7): ungrouped, the clip path drawn again. */
  releaseClippingMask(id: string, indices: readonly number[], scope?: string | null): boolean {
    if (this.contextLost || this.activeStroke) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked || !hasGroups(layer.vectorTree)) return false;
    const ids = new Set(indices.map((i) => layer.paths![i]?.id).filter((x): x is string => !!x));
    const next = mapScope(layer.vectorTree!, scope, (items) => releaseClipGroups(items, ids));
    if (!next) return false;
    this.record('releaseClippingMask', { id, indices: [...indices], scope });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    return true;
  }

  /** Rename a group of a vector layer (Layers panel); one undo step. */
  renameVectorGroup(id: string, groupId: string, name: string): boolean {
    if (this.contextLost) return false;
    const layer = this.paintLayerById(id);
    const clean = name.trim().slice(0, 80);
    if (!layer || !isPathLayer(layer) || layer.locked || !clean || !layer.vectorTree) return false;
    if (listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.group.name === clean) return false; // no change, no undo step
    const next = patchGroup(layer.vectorTree, groupId, { name: clean });
    if (!next) return false;
    this.record('renameVectorGroup', { id, groupId, name: clean });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    return true;
  }

  /** Move a shape or group next to (or into) another, from the Layers panel's
   *  shape list; one undo step. */
  moveVectorNode(id: string, key: string, target: string, where: 'above' | 'below' | 'inside'): boolean {
    if (this.contextLost || this.activeStroke) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return false;
    this.reconcileVectorTree(layer);
    const next = moveNode(treeOf(layer.vectorTree, layer.paths!), key, target, where);
    if (!next) return false;
    this.record('moveVectorNode', { id, key, target, where });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    return true;
  }

  /** Hide / show or lock / unlock one shape (Layers panel); one undo step. */
  setShapeFlags(id: string, shapeId: string, flags: { hidden?: boolean; locked?: boolean }): boolean {
    if (this.contextLost || this.activeStroke) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return false;
    const i = layer.paths!.findIndex((p) => p.id === shapeId);
    if (i < 0) return false;
    this.record('setShapeFlags', { id, shapeId, flags });
    this.mutatePathLayer(layer, () => {
      const next = [...layer.paths!];
      const spec = { ...next[i] };
      for (const k of ['hidden', 'locked'] as const) {
        if (flags[k] === undefined) continue;
        if (flags[k]) spec[k] = true;
        else delete spec[k];
      }
      next[i] = spec;
      layer.paths = next;
    });
    return true;
  }

  /** Hide / show or lock / unlock a group of shapes (Layers panel); one undo step. */
  setVectorGroupFlags(id: string, groupId: string, flags: { hidden?: boolean; locked?: boolean }): boolean {
    if (this.contextLost) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked || !layer.vectorTree) return false;
    const next = patchGroup(layer.vectorTree, groupId, flags);
    if (!next) return false;
    this.record('setVectorGroupFlags', { id, groupId, flags });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    return true;
  }

  /** A layer's shapes and their groups, copied (an undo snapshot). */
  private pathState(layer: Layer): PathState {
    return { paths: layer.paths ? clonePaths(layer.paths) : undefined, tree: layer.vectorTree ? clonePaths(layer.vectorTree) : undefined };
  }

  /** Keep the groups and the shape list in step after a change (ids for new
   *  shapes, removed ones out of their groups, the list in tree order). */
  private reconcileVectorTree(layer: Layer): void {
    if (!layer.paths) {
      layer.vectorTree = undefined;
      return;
    }
    const r = reconcileTree(layer.vectorTree, layer.paths);
    // Blends (v0.262.0): their steps made again from the ends, same undo step.
    const b = settleBlends(r.tree, r.paths);
    // Repeats (v0.264.0): their copies made again from the sources, after
    // the blends, so a repeated blend copies its fresh steps.
    const rp0 = settleRepeats(b.tree, b.paths);
    // Live Paint (v0.269.0): the coloured areas made again from the lines,
    // last, so repeated or blended lines enclose areas too.
    const rp1 = settleLivePaint(rp0.tree, rp0.paths);
    // 3D solids (v0.271.0): the faces made again from the profile, last.
    const rp = settleSolids(rp1.tree, rp1.paths);
    layer.paths = rp.paths;
    layer.vectorTree = rp.tree;
  }

  /**
   * One undo entry for a path-layer change: the paths before and after,
   * re-stroked on undo/redo. A path layer's pixels are exactly what its paths
   * draw (painting is disabled on it; each path re-strokes with its stored
   * brush, size and fixed jitter seed). Until v0.215.15 path edits pushed
   * full-layer pixel snapshots (two whole-layer readbacks per edit), and the
   * `mutatePathLayer` ones never restored `layer.paths`, so the undone change
   * came back on the next re-render or after a save and reopen.
   */
  private pushPathLayerEntry(layer: Layer, before: PathState, after: PathState): void {
    const restore = (st: PathState) => {
      layer.paths = st.paths ? clonePaths(st.paths) : undefined;
      layer.vectorTree = st.tree ? clonePaths(st.tree) : undefined;
      this.renderPathLayer(layer);
      this.layersChanged(); // path-or-paint kind may have changed
      this.contentChanged();
    };
    const bytes = 256 + JSON.stringify(before ?? []).length + JSON.stringify(after ?? []).length;
    this.history.push({ bytes, undo: () => restore(before), redo: () => restore(after) }, 'Edit paths');
  }

  /** New vector-path layer holding one path object; returns its id. */
  createPathLayer(spec: PathSpec, layerId?: string, name = 'Path'): string | null {
    if (this.contextLost || this.activeStroke) return null;
    const paths = [clonePaths(spec)];
    let newId: string | null = null;
    this.addFilledLayer(
      name,
      (layer) => {
        layer.paths = paths;
        newId = layer.id;
        this.renderPathLayer(layer);
      },
      layerId,
    );
    if (newId) this.record('createPathLayer', { spec, id: newId, name });
    return newId;
  }

  /**
   * A new, empty vector layer above the active one (Layers ▸ New vector
   * layer). Pen shapes and, on it, Shape-tool shapes become editable vector
   * objects here; painting is off until it is converted to a paint layer.
   */
  createVectorLayer(layerId?: string, name = 'Vector'): string | null {
    if (this.contextLost || this.activeStroke) return null;
    let newId: string | null = null;
    this.addFilledLayer(
      name,
      (layer) => {
        layer.paths = [];
        newId = layer.id;
        this.renderPathLayer(layer);
      },
      layerId,
    );
    if (newId) this.record('createVectorLayer', { id: newId, name });
    return newId;
  }

  /**
   * Restack objects of a vector layer (Select Shape ▸ Arrange): one undo step.
   * Returns where the selected objects ended up, or null when nothing moved.
   */
  arrangePathObjects(id: string, indices: readonly number[], dir: ArrangeDir, scope?: string | null): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return null;
    if (hasGroups(layer.vectorTree)) {
      // Groups move whole: restack the top-level items holding the selection.
      const ids = new Set(indices.map((i) => layer.paths![i]?.id).filter((x): x is string => !!x));
      const next = mapScope(layer.vectorTree!, scope, (items) => arrangeItems(items, ids, dir));
      if (!next) return null;
      this.record('arrangePathObjects', { id, indices: [...indices], dir, scope });
      this.mutatePathLayer(layer, () => {
        layer.vectorTree = next;
      });
      return layer.paths!.flatMap((p, i) => (ids.has(p.id!) ? [i] : []));
    }
    const r = arrangeObjects(layer.paths!, indices, dir);
    if (!r.selected.length || r.items.every((p, i) => p === layer.paths![i])) return null;
    this.record('arrangePathObjects', { id, indices: [...indices], dir });
    this.mutatePathLayer(layer, () => {
      layer.paths = r.items;
    });
    return r.selected;
  }

  /**
   * Group the shapes at `indices` (whole groups they belong to included) into
   * a new group at the topmost one's place (Ctrl/⌘+G). One undo step. Returns
   * the grouped shapes' new indices, or null when nothing was grouped.
   */
  groupPathObjects(id: string, indices: readonly number[], name?: string, scope?: string | null): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked || !indices.length) return null;
    this.reconcileVectorTree(layer); // every shape has an id from here on
    const ids = new Set(indices.map((i) => layer.paths![i]?.id).filter((x): x is string => !!x));
    if (!ids.size) return null;
    const tree = treeOf(layer.vectorTree, layer.paths!);
    const label = name ?? `Group ${listGroups(layer.vectorTree).length + 1}`;
    let groupId = '';
    const next = mapScope(tree, scope, (items) => {
      const r = groupItems(items, ids, { name: label });
      if (r) groupId = r.groupId;
      return r?.tree ?? null;
    });
    if (!next) return null;
    this.record('groupPathObjects', { id, indices: [...indices], name: label, scope });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    const members = new Set(listGroups(layer.vectorTree).find((g) => g.group.id === groupId)?.ids ?? []);
    return layer.paths!.flatMap((p, i) => (members.has(p.id!) ? [i] : []));
  }

  /** Ungroup the groups holding the shapes at `indices` (Ctrl/⌘+Shift+G):
   *  their contents take their place. One undo step; false if none. */
  ungroupPathObjects(id: string, indices: readonly number[], scope?: string | null): boolean {
    if (this.contextLost || this.activeStroke) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked || !hasGroups(layer.vectorTree)) return false;
    const ids = new Set(indices.map((i) => layer.paths![i]?.id).filter((x): x is string => !!x));
    const next = mapScope(layer.vectorTree!, scope, (items) => ungroupItems(items, ids));
    if (!next) return false;
    this.record('ungroupPathObjects', { id, indices: [...indices], scope });
    this.mutatePathLayer(layer, () => {
      layer.vectorTree = next;
    });
    return true;
  }

  /** Append a path object to an existing path layer. */
  addPathObject(id: string, spec: PathSpec): void {
    if (this.contextLost || this.activeStroke) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return;
    this.record('addPathObject', { id, spec });
    this.mutatePathLayer(layer, () => {
      layer.paths = [...(layer.paths ?? []), clonePaths(spec)];
    });
  }

  /** Append many path objects at once (SVG import): one re-render, one undo
   *  step — adding them one by one re-rendered the layer per object. */
  addPathObjects(id: string, specs: readonly PathSpec[], tree?: readonly VectorNode[]): void {
    if (this.contextLost || this.activeStroke || !specs.length) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return;
    this.record('addPathObjects', { id, specs, ...(tree ? { tree } : {}) });
    this.mutatePathLayer(layer, () => {
      // With a tree (SVG import's groups and clipping masks), it goes on top of
      // the layer's own; `specs` carry the ids it names.
      if (tree?.length) {
        this.reconcileVectorTree(layer);
        layer.vectorTree = [...treeOf(layer.vectorTree, layer.paths ?? []), ...clonePaths(tree as VectorNode[])];
      }
      layer.paths = [...(layer.paths ?? []), ...specs.map((s) => clonePaths(s))];
    });
  }

  /** Replace a vector layer's whole object list in one undo step (Offset
   *  Path / Outline Stroke, which insert and swap objects in several places). */
  setPathObjects(id: string, specs: readonly PathSpec[]): boolean {
    if (this.contextLost || this.activeStroke) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return false;
    this.record('setPathObjects', { id, specs });
    this.mutatePathLayer(layer, () => {
      layer.paths = specs.map((s) => clonePaths(s));
    });
    return true;
  }

  /** Swap the objects at `indices` for `specs` in one undo step (Pathfinder),
   *  placed at the frontmost or backmost selected spot (`replaceObjects`).
   *  Returns the new objects' indexes, or null when nothing changed. */
  replacePathObjects(id: string, indices: readonly number[], specs: readonly PathSpec[], at: 'front' | 'back'): number[] | null {
    if (this.contextLost || this.activeStroke) return null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked || !indices.length) return null;
    const r = replaceObjects(layer.paths!, indices, specs.map((s) => clonePaths(s)), at);
    this.record('replacePathObjects', { id, indices: [...indices], specs, at });
    this.mutatePathLayer(layer, () => {
      layer.paths = r.items;
    });
    return r.added;
  }

  /** Replace one path object on a layer and re-rasterize. */
  updatePathObject(id: string, index: number, spec: PathSpec): void {
    if (this.contextLost || this.activeStroke) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return;
    if (index < 0 || index >= layer.paths!.length) return;
    this.record('updatePathObject', { id, index, spec });
    this.mutatePathLayer(layer, () => {
      const next = [...layer.paths!];
      next[index] = clonePaths(spec);
      layer.paths = next;
    });
  }

  /** Remove one path object (layer becomes a plain paint layer if it was the last). */
  removePathObject(id: string, index: number): void {
    if (this.contextLost || this.activeStroke) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer) || layer.locked) return;
    if (index < 0 || index >= layer.paths!.length) return;
    this.record('removePathObject', { id, index });
    this.mutatePathLayer(layer, () => {
      // An empty list keeps it a vector layer, ready for the next shape.
      layer.paths = layer.paths!.filter((_, k) => k !== index);
    });
  }

  /** Drop a path layer's objects → a plain (non-editable) paint layer. */
  rasterizePathLayer(id: string): void {
    if (this.contextLost) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer)) return;
    this.record('rasterizePathLayer', { id });
    // Undoable (v0.215.15), like Convert text to paint: path undo restores
    // specs, so a conversion without an entry would be reverted by undoing an
    // earlier path edit. The pixels are the same before and after.
    const before = clonePaths(layer.paths!);
    const beforeTree = layer.vectorTree ? clonePaths(layer.vectorTree) : undefined;
    layer.paths = undefined;
    layer.vectorTree = undefined;
    this.history.push({
      bytes: 256 + JSON.stringify(before).length,
      undo: () => {
        layer.paths = clonePaths(before);
        layer.vectorTree = beforeTree ? clonePaths(beforeTree) : undefined;
        this.layersChanged();
      },
      redo: () => {
        layer.paths = undefined;
        layer.vectorTree = undefined;
        this.layersChanged();
      },
    }, 'Rasterize paths');
    this.layersChanged();
  }

  // ── Smart filters (round 21) ──

  /** A layer that can carry smart filters: a pixel layer, not a group or an
   *  adjustment layer (text/path layers filter their rasterized pixels). */
  private smartFilterLayer(id: string): Layer | null {
    const layer = this.paintLayerById(id);
    if (!layer || isAdjustmentLayer(layer)) return null;
    return layer;
  }

  /**
   * Replace a layer's smart-filter stack — the one undoable path for add,
   * toggle, delete, reorder and a committed edit. The pixels never change, so
   * the history entry is just the two lists.
   */
  setSmartFilters(id: string, filters: SmartFilter[]): void {
    if (this.contextLost) return;
    const layer = this.smartFilterLayer(id);
    if (!layer) return;
    const clean = filters.filter((f) => isSmartFilterKind(f.kind));
    const before = layer.filters ? (JSON.parse(JSON.stringify(layer.filters)) as SmartFilter[]) : undefined;
    const after = clean.length ? (JSON.parse(JSON.stringify(clean)) as SmartFilter[]) : undefined;
    // An edit session's live previews already changed the layer; undo must
    // return to the list from before the session, not the last preview.
    const from = this.smartEditBefore?.layerId === id ? this.smartEditBefore.filters : before;
    this.smartEditBefore = null;
    this.record('setSmartFilters', { id, filters: after ?? [] });
    const apply = (list: SmartFilter[] | undefined) => {
      layer.filters = list ? (JSON.parse(JSON.stringify(list)) as SmartFilter[]) : undefined;
      this.layersChanged();
    };
    apply(after);
    this.history.push({ bytes: 256, undo: () => apply(from), redo: () => apply(after) }, 'Smart filters');
  }

  /** Add one filter on top of the stack. Returns its id. */
  addSmartFilter(id: string, kind: AdjustmentKind, params: AdjustmentParams): string | null {
    const layer = this.smartFilterLayer(id);
    if (!layer || !isSmartFilterKind(kind)) return null;
    const f: SmartFilter = { id: `sf-${Math.random().toString(36).slice(2, 10)}`, kind, params: JSON.parse(JSON.stringify(params)) as AdjustmentParams };
    this.setSmartFilters(id, [...(layer.filters ?? []), f]);
    return f.id;
  }

  /** The stack as it was when a live edit began (see previewSmartFilters). */
  private smartEditBefore: { layerId: string; filters: SmartFilter[] | undefined } | null = null;

  /** Show a changed stack WITHOUT history — dragging a filter's slider. The
   *  next `setSmartFilters` (commit) or `cancelSmartFilterPreview` ends it. */
  previewSmartFilters(id: string, filters: SmartFilter[]): void {
    if (this.contextLost) return;
    const layer = this.smartFilterLayer(id);
    if (!layer) return;
    if (this.smartEditBefore?.layerId !== id) {
      this.smartEditBefore = { layerId: id, filters: layer.filters ? (JSON.parse(JSON.stringify(layer.filters)) as SmartFilter[]) : undefined };
    }
    layer.filters = JSON.parse(JSON.stringify(filters)) as SmartFilter[];
    this.contentChanged();
  }

  /** Abandon a live edit: back to the stack from before it. */
  cancelSmartFilterPreview(id: string): void {
    const s = this.smartEditBefore;
    if (!s || s.layerId !== id) return;
    this.smartEditBefore = null;
    const layer = this.smartFilterLayer(id);
    if (!layer) return;
    layer.filters = s.filters;
    this.layersChanged();
  }

  /**
   * Bake: the filtered result becomes the layer's pixels and the stack is
   * dropped — Photoshop's Rasterize Smart Object. One undo step restores both.
   */
  bakeSmartFilters(id: string): void {
    if (this.contextLost || this.interactionActive) return;
    const layer = this.smartFilterLayer(id);
    if (!layer || !layer.filters?.length) return;
    this.record('bakeSmartFilters', { id });
    const rect = this.fullRect();
    const before = this.readLayerRegion(layer, rect);
    const filtersBefore = JSON.parse(JSON.stringify(layer.filters)) as SmartFilter[];
    this.compositor.bakeFilteredInto(layer, this.doc, layer.framebuffer);
    const after = this.readLayerRegion(layer, rect);
    layer.filters = undefined;
    // Text/path pixels are rasterized from their specs; baking a filter into
    // them has to drop the specs or the next re-rasterize would undo it.
    const specs = cloneObjectSpecs(layer);
    const hadSpecs = hasObjectSpecs(specs);
    if (hadSpecs) clearObjectSpecs(layer);
    const region = this.buildRegionEntry(layer, rect, before, after);
    this.history.push({
      bytes: region.bytes,
      undo: () => {
        region.undo();
        layer.filters = JSON.parse(JSON.stringify(filtersBefore)) as SmartFilter[];
        if (hadSpecs) setObjectSpecs(layer, specs);
        this.layersChanged();
      },
      redo: () => {
        region.redo();
        layer.filters = undefined;
        if (hadSpecs) clearObjectSpecs(layer);
        this.layersChanged();
      },
    }, 'Bake smart filters');
    this.layersChanged();
  }

  // ── Layer styles (round 26: Photoshop's Blending Options) ──

  /** A node that can carry styles: a pixel, text or path layer, or a group
   *  (styled as one composite, as in Photoshop) — not an adjustment/fill
   *  layer, which has no pixels of its own. */
  private styleLayer(id: string): Layer | LayerGroup | null {
    const node = this.findNode(id)?.node;
    if (!node) return null;
    if (isGroup(node)) return node;
    return isAdjustmentLayer(node) ? null : node;
  }

  /** The styles as they were when a live edit began (see previewLayerStyles). */
  private styleEditBefore: { layerId: string; styles: LayerStyles | undefined } | null = null;

  /**
   * Replace a layer's styles — the one undoable path (the dialog's OK, a
   * toggle, Clear). Undefined clears them. The pixels never change, so the
   * history entry is just the two recipes.
   */
  setLayerStyles(id: string, styles: LayerStyles | undefined, globalLight?: GlobalLight): void {
    if (this.contextLost) return;
    const layer = this.styleLayer(id);
    if (!layer) return;
    // A linked effect's new angle is the document's new Global Light: every
    // other linked effect turns with it, in the same undo step.
    if (globalLight) {
      this.history.transact(() => {
        this.setLayerStyles(id, styles);
        this.applyGlobalLight(globalLight, id);
      }, 'Layer style');
      return;
    }
    const after = styles && hasStyles(styles) ? cloneStyles(styles) : undefined;
    const from =
      this.styleEditBefore?.layerId === id ? this.styleEditBefore.styles : cloneStyles(layer.styles);
    this.styleEditBefore = null;
    this.record('setLayerStyles', { id, styles: after ?? null });
    const apply = (v: LayerStyles | undefined) => {
      layer.styles = cloneStyles(v);
      this.layersChanged();
    };
    apply(after);
    this.history.push({ bytes: 512, undo: () => apply(from), redo: () => apply(after) }, 'Layer style');
  }

  /**
   * Turn every effect that uses Global Light (Photoshop's checkbox) to `light`,
   * on every layer and group but `skipId`. One undo step. Effects with their
   * own angle are left alone.
   */
  applyGlobalLight(light: GlobalLight, skipId?: string): void {
    if (this.contextLost) return;
    const nodes: (Layer | LayerGroup)[] = [...flattenPaintLayers(this.doc.layers), ...this.allGroups()];
    const changes: { node: Layer | LayerGroup; before: LayerStyles | undefined; after: LayerStyles }[] = [];
    for (const n of nodes) {
      if (n.id === skipId) continue;
      const next = withGlobalLight(n.styles, light);
      if (next && JSON.stringify(next) !== JSON.stringify(n.styles)) changes.push({ node: n, before: cloneStyles(n.styles), after: next });
    }
    if (!changes.length) return;
    this.record('applyGlobalLight', { light, skipId: skipId ?? null });
    const apply = (which: 'before' | 'after') => {
      for (const c of changes) c.node.styles = cloneStyles(c[which]);
      this.layersChanged();
    };
    apply('after');
    this.history.push({ bytes: 256 * changes.length, undo: () => apply('before'), redo: () => apply('after') }, 'Global light');
  }

  /** Show changed styles WITHOUT history — the dialog's live preview. The next
   *  `setLayerStyles` (OK) or `cancelLayerStylePreview` (Cancel) ends it. */
  previewLayerStyles(id: string, styles: LayerStyles | undefined): void {
    if (this.contextLost) return;
    const layer = this.styleLayer(id);
    if (!layer) return;
    if (this.styleEditBefore?.layerId !== id) {
      this.styleEditBefore = { layerId: id, styles: cloneStyles(layer.styles) };
    }
    layer.styles = cloneStyles(styles);
    // Styles change how the layer looks, not its pixels: no cache to drop,
    // just a redraw (the distance field re-checks its reach itself).
    this.options.onNeedsRender?.();
    this.emitLayers();
  }

  /** Abandon a live edit: back to the styles from before it. */
  cancelLayerStylePreview(id: string): void {
    const s = this.styleEditBefore;
    if (!s || s.layerId !== id) return;
    this.styleEditBefore = null;
    const layer = this.styleLayer(id);
    if (!layer) return;
    layer.styles = s.styles;
    this.layersChanged();
  }

  /**
   * Bake: the styled result becomes the layer's pixels and the styles are
   * dropped — Photoshop's Rasterize ▸ Layer Style. Smart filters bake first
   * (styles are drawn around the filtered pixels). One undo step for all.
   */
  bakeLayerStyles(id: string): void {
    if (this.contextLost || this.interactionActive) return;
    const layer = this.styleLayer(id);
    // A group has no pixels to bake into (Photoshop can't either).
    if (!layer || isGroup(layer) || !layer.styles) return;
    if (!hasActiveStyles(layer.styles)) {
      // Nothing visible to bake (all effects off): just drop the recipe.
      this.setLayerStyles(id, undefined);
      return;
    }
    if (layer.filters?.length) {
      this.history.transact(() => {
        this.bakeSmartFilters(id);
        this.bakeLayerStyles(id);
      }, 'Bake layer style');
      return;
    }
    this.record('bakeLayerStyles', { id });
    const rect = this.fullRect();
    const before = this.readLayerRegion(layer, rect);
    const stylesBefore = cloneStyles(layer.styles);
    // Render into a scratch first: the bake reads the layer's own texture.
    const gl = this.gl;
    const tex = createTexture(gl, this.doc.width, this.doc.height);
    const fbo = createFramebuffer(gl, tex);
    try {
      if (!this.compositor.bakeStylesInto(layer, this.doc, fbo)) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, layer.framebuffer);
      gl.blitFramebuffer(0, 0, this.doc.width, this.doc.height, 0, 0, this.doc.width, this.doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } finally {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
    const after = this.readLayerRegion(layer, rect);
    layer.styles = undefined;
    // Baked pixels on a text/path layer would be lost to the next re-rasterize.
    const specs = cloneObjectSpecs(layer);
    const hadSpecs = hasObjectSpecs(specs);
    if (hadSpecs) clearObjectSpecs(layer);
    const region = this.buildRegionEntry(layer, rect, before, after);
    this.history.push({
      bytes: region.bytes,
      undo: () => {
        region.undo();
        layer.styles = cloneStyles(stylesBefore);
        if (hadSpecs) setObjectSpecs(layer, specs);
        this.layersChanged();
      },
      redo: () => {
        region.redo();
        layer.styles = undefined;
        if (hadSpecs) clearObjectSpecs(layer);
        this.layersChanged();
      },
    }, 'Bake layer style');
    this.layersChanged();
  }

  // ── Path operations (round 21: Photoshop's path menu) ──

  /**
   * The paint layer a path layer's pixel operations land on: the layer
   * directly below it in the same folder, when that is a plain paint layer.
   * Photoshop acts on "the active layer", but here the active layer IS the
   * path, so the one under it plays that part — the same neighbour a clipping
   * mask uses. Null when there is none (the caller then makes one, or says so).
   */
  pathOpTarget(pathLayerId: string): string | null {
    const loc = this.findNode(pathLayerId);
    if (!loc || loc.index === 0) return null;
    const below = loc.container[loc.index - 1];
    if (isGroup(below) || isAdjustmentLayer(below) || isTextLayer(below) || isPathLayer(below)) return null;
    return below.id;
  }

  /** A path layer's area as an anti-aliased 0..255 coverage mask (open
   *  subpaths closed, even-odd across subpaths so islands cut holes). */
  private pathCoverage(layer: Layer): Uint8Array | null {
    const contours = pathAreaContours(layer.paths ?? []);
    if (!contours.length) return null;
    const { width: w, height: h } = this.doc;
    const cov = new Uint8Array(w * h);
    rasterizeContoursCoverage(cov, w, h, contours);
    return cov;
  }

  /** Make Selection: the path's area becomes the selection (combined by
   *  `mode`, like the other selection sources). */
  selectFromPaths(id: string, mode: SelMode = 'replace'): boolean {
    if (this.contextLost) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer)) return false;
    const cov = this.pathCoverage(layer);
    if (!cov) return false;
    // Hard (50% of the anti-aliased area), as it has always been.
    for (let i = 0; i < cov.length; i++) cov[i] = cov[i] >= 128 ? 255 : 0;
    const mask = combineCoverage(this.selectionBase, cov, mode);
    this.record('selectFromPaths', { id, mode });
    const before = this.snapshotMask();
    if (maskHasContent(mask)) {
      this.selectionBase = mask;
      this.selectionWorking = null;
      this.uploadSelectionMask(mask, true);
      this.options.onSelectionChanged?.(true);
    } else {
      this.selectionBase = null;
      this.selectionWorking = null;
      this.options.onSelectionChanged?.(false);
    }
    this.pushSelectionHistory(before, this.snapshotMask(), 'Select from paths');
    this.options.onNeedsRender?.();
    return true;
  }

  /** Fill Path: the path's area filled with `color` (sRGB) at `opacity` onto
   *  `targetId`, confined to the selection, one undo step. */
  fillPathsOnto(id: string, targetId: string, color: Rgb, opacity = 1): boolean {
    if (this.contextLost || this.interactionActive) return false;
    const pathLayer = this.paintLayerById(id);
    const layer = this.paintLayerById(targetId);
    if (!pathLayer || !isPathLayer(pathLayer) || !layer || layer.locked) return false;
    if (isTextLayer(layer) || isPathLayer(layer) || isAdjustmentLayer(layer)) return false;
    const mask = this.pathCoverage(pathLayer);
    if (!mask) return false;
    const { width: w, height: h } = this.doc;
    const sel = this.selectionCoverage();
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const m = y * w + x;
        if (!mask[m]) continue;
        if (sel && sel[m] !== 255) {
          mask[m] = Math.round((mask[m] * sel[m]) / 255); // path × selection coverage
          if (!mask[m]) continue;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX) return false;
    this.record('fillPathsOnto', { id, targetId, color, opacity });
    const rect: Rect = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
    const pixels = this.readLayerRegion(layer, rect);
    const before = pixels.slice();
    blendCoverageFill(pixels, rect, mask, w, color, opacity, layer.alphaLock);
    this.writeLayerRegion(layer, rect, pixels);
    this.history.push(this.buildRegionEntry(layer, rect, before, pixels), 'Fill paths');
    this.contentChanged();
    return true;
  }

  /**
   * Create Vector Mask: the path layer's subpaths become `targetId`'s vector
   * mask (engine/vector-mask.ts) — kept as paths, so it stays crisp under any
   * transform and goes to a PSD as Photoshop's own vector mask. A vector mask
   * the layer already has is replaced; a pixel mask stays, and both apply
   * (Photoshop's pair). One undo step. False when the path encloses no area.
   * (Until v0.202.1 this baked an anti-aliased pixel mask instead.)
   */
  maskFromPaths(id: string, targetId: string): boolean {
    if (this.contextLost || this.interactionActive) return false;
    const pathLayer = this.paintLayerById(id);
    const loc = this.findNode(targetId);
    if (!pathLayer || !isPathLayer(pathLayer) || !loc || isGroup(loc.node)) return false;
    const next = vectorMaskFromPathSpecs(pathLayer.paths ?? []);
    if (!next) return false;
    this.record('maskFromPaths', { id, targetId });
    const before: LookPatch = { vectorMask: loc.node.vectorMask ? cloneVectorMask(loc.node.vectorMask) : null };
    const after: LookPatch = { vectorMask: next };
    this.applyLayerLook(targetId, after);
    this.history.push({
      bytes: 256,
      undo: () => this.applyLayerLook(targetId, before),
      redo: () => this.applyLayerLook(targetId, after),
    }, 'Mask from paths');
    this.contentChanged();
    return true;
  }

  // ── Live path editing (drag anchors/handles): preview without history, then
  //    commit one undo entry. Mirrors the adjustment preview/commit pattern. ──
  private pathEditState: {
    layerId: string;
    beforePaths: PathSpec[];
    /** The groups before the drag: settling a blend can change them. */
    beforeTree: VectorNode[] | undefined;
  } | null = null;

  /** Snapshot a path layer before a drag-edit so a single undo entry can restore
   *  both its pixels and its specs. */
  beginPathEdit(id: string): void {
    if (this.contextLost) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer)) return;
    this.pathEditState = {
      layerId: id,
      beforePaths: clonePaths(layer.paths!),
      beforeTree: layer.vectorTree ? clonePaths(layer.vectorTree) : undefined,
    };
  }

  /** Re-rasterize one path object with a new spec, WITHOUT pushing history
   *  (live drag preview). */
  previewPathObject(id: string, index: number, spec: PathSpec): void {
    this.previewPathObjects(id, new Map([[index, spec]]));
  }

  /**
   * Live drag preview of several objects at once, WITHOUT history: one
   * render for the whole frame (v0.228.9; it was one full-layer redraw and
   * upload per selected shape). Only the area the change touches is redrawn
   * and uploaded — the old and new bounds of the changed objects.
   */
  previewPathObjects(id: string, changes: ReadonlyMap<number, PathSpec>): void {
    if (this.contextLost || !changes.size) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer)) return;
    // Connectors on the moving shapes follow them live (v0.254.0).
    const routed = previewConnectors(layer.paths!, changes);
    if (routed.size) changes = new Map([...changes, ...routed]);
    const next = [...layer.paths!];
    const pieces: (Rect | null)[] = [];
    // Antialiasing reaches a little past a shape's geometric bounds (which
    // carry 1 px for it); the region path adds a safety margin on both sides
    // of the test, so no partly covered pixel is left out.
    const grow = (r: Rect | null): Rect | null => (r ? { x: r.x - REGION_AA, y: r.y - REGION_AA, width: r.width + 2 * REGION_AA, height: r.height + 2 * REGION_AA } : null);
    for (const [index, spec] of changes) {
      if (index < 0 || index >= next.length) continue;
      const was = vectorSpecBounds(next[index]);
      next[index] = clonePaths(spec);
      pieces.push(grow(unionRects(was, vectorSpecBounds(next[index]))));
    }
    // Blends (v0.262.0): the steps follow a moving end live, as many as before.
    if (layer.vectorTree) {
      const b = settleBlends(layer.vectorTree, next, { keepCounts: true });
      // Repeats (v0.264.0): the copies follow a moving source live (their
      // number never changes with a move).
      const rp0 = settleRepeats(b.tree, b.paths);
      // Live Paint (v0.269.0): the colour follows a moving line live, as long
      // as the number of areas stays (the commit settles the rest).
      const rp1 = settleLivePaint(rp0.tree, rp0.paths);
      // 3D solids (v0.271.0): a moved profile's faces follow live while
      // their number stays (turning it can change it: the commit settles).
      const rp = settleSolids(rp1.tree, rp1.paths);
      if (rp.paths !== next && rp.paths.length === next.length && rp.paths.every((p, i) => p.id === next[i].id)) {
        rp.paths.forEach((p, i) => {
          if (p === next[i]) return;
          pieces.push(grow(unionRects(vectorSpecBounds(next[i]), vectorSpecBounds(p))));
          next[i] = p;
        });
      }
    }
    layer.paths = next;
    // A whole group on the move takes the point it turns about along.
    const s = this.pathEditState;
    if (s?.layerId === id) layer.vectorTree = carryGroupPivots(s.beforeTree, s.beforePaths, next) ?? layer.vectorTree;
    this.renderPathLayerDamage(layer, mergeDamage(pieces));
  }

  /**
   * Re-render `damage` (doc px) of a path layer and say so as narrowly as
   * possible: a region redraw + upload when the layer is all vector, else the
   * whole layer. Scoped `contentChanged`, and the rect fed to the next
   * frame's partial composite.
   */
  private renderPathLayerDamage(layer: Layer, pieces: Rect[]): void {
    const damage = pieces.reduce<Rect | null>((u, r) => unionRects(u, r), null);
    if (damage && this.renderPathRegion(layer, pieces)) {
      this.refreshTextsLinkedTo(layer.id);
      const rect = this.clampRect(damage);
      // Off the canvas entirely: no pixels changed, but the data did (save).
      this.contentChanged(layer.id, rect ?? undefined);
      if (rect) this.noteObjectDamage(rect);
      return;
    }
    this.renderPathLayer(layer);
    this.contentChanged();
  }

  /** `r` grown to whole pixels and clamped to the document; null if outside it. */
  private clampRect(r: Rect): Rect | null {
    const x = Math.max(0, Math.floor(r.x));
    const y = Math.max(0, Math.floor(r.y));
    const x2 = Math.min(this.doc.width, Math.ceil(r.x + r.width));
    const y2 = Math.min(this.doc.height, Math.ceil(r.y + r.height));
    return x2 > x && y2 > y ? { x, y, width: x2 - x, height: y2 - y } : null;
  }

  /** Reused canvas for zoomed display-texture region redraws (grown as needed). */
  private regionCanvas: HTMLCanvasElement | null = null;
  /** One doc-sized CPU canvas shared by every vector layer's redraws. */
  private vectorCanvas: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
  private vectorDocCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
    const w = this.doc.width;
    const h = this.doc.height;
    let v = this.vectorCanvas;
    if (!v || v.canvas.width !== w || v.canvas.height !== h) {
      const canvas = v?.canvas ?? document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      v = this.vectorCanvas = { canvas, ctx };
    }
    return v;
  }

  /**
   * Redraw `rect` of an all-vector layer: the objects whose bounds meet it, in
   * order, onto a rect-sized canvas, uploaded into just that rect (and into
   * the zoomed display texture's matching rect when there is one). False when
   * the layer is not all vector (brush strokes re-render whole).
   */
  private renderPathRegion(layer: Layer, areas: readonly Rect[]): boolean {
    const paths = layer.paths ?? [];
    if (!paths.every(isVectorSpec)) return false;
    const bounds = paths.map((p) => vectorSpecBounds(p));
    for (const area of areas) {
      const rect = this.clampRect(area);
      if (rect) this.renderPathRect(layer, paths, bounds, rect);
    }
    return true;
  }

  private renderPathRect(layer: Layer, paths: readonly PathSpec[], bounds: readonly (Rect | null)[], rect: Rect): void {
    const m = REGION_AA;
    const hit = paths.filter((_, i) => {
      const b = bounds[i];
      return !!b && b.x - m < rect.x + rect.width && b.x + b.width + m > rect.x && b.y - m < rect.y + rect.height && b.y + b.height + m > rect.y;
    });
    const clips = this.clipsOf(layer);
    // Jumps from the whole layer: a crossing outside the rect still bends a
    // connector inside it.
    const jumped = jumpedShapes(paths);
    this.renderObjectRect(layer, rect, (ctx) => this.drawShapes(ctx, layer, hit, clips, jumped));
  }

  /** Groups that fade now, by the posed view of their layer (motion). */
  private readonly groupFades = new WeakMap<object, FadeLookup>();

  /** Shapes of `layer` on a 2D canvas, its fading groups each as one picture. */
  private drawShapes(
    ctx: CanvasRenderingContext2D,
    layer: Layer,
    specs: readonly PathSpec[],
    clips: ClipLookup | null | undefined,
    jumped?: ReadonlyMap<PathSpec, PathSpec>,
  ): void {
    const fades = this.groupFades.get(layer);
    const c = ctx as unknown as VectorContext;
    if (fades) drawFadedSpecs(c, specs, clips, jumped ?? jumpedShapes(specs), fades);
    else drawVectorSpecs(c, specs, 'all', clips, jumped);
  }

  /**
   * Redraw `rect` of an object layer (vector or text) with `draw`, which
   * paints at document coordinates: into the layer's texture, and into its
   * zoomed display texture when it has one.
   *
   * The layer's own pixels are drawn on one shared doc-sized CPU canvas at
   * their true coordinates and only `rect` is uploaded (measured in
   * v0.228.9): a shape rasterized at another canvas position differs by a
   * coverage level at curve joins (float precision depends on the
   * coordinate's size), the GPU canvas picks other path renderers for shapes
   * cut by its edge, and a clip that cuts a shape changes its coverage
   * across the shape. Same canvas, same coordinates, no clip: a region
   * redraw is bit-identical to a full one. Only `rect` is cleared; what the
   * objects leave outside it is cleared by any later rect that takes it.
   */
  private renderObjectRect(layer: Layer, rect: Rect, draw: (ctx: CanvasRenderingContext2D) => void): void {
    const doc = this.vectorDocCanvas();
    if (!doc) return;
    doc.ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
    doc.ctx.save();
    draw(doc.ctx);
    doc.ctx.restore();
    this.compositor.uploadCanvasRegion(layer.texture, layer.framebuffer, doc.canvas, rect, { x: rect.x, y: rect.y });
    this.updateRegionDisplay(layer, rect, draw);
    // The zoomed display texture (a view-only cache, never saved): a
    // piece-sized canvas at its scale, with a margin kept off the upload.
    const ss = layer.displayScale;
    if (!layer.displayTexture || !ss || ss <= 1) return;
    const M = REGION_MARGIN;
    const w = Math.max(1, Math.round(rect.width * ss)) + 2 * M;
    const h = Math.max(1, Math.round(rect.height * ss)) + 2 * M;
    const c = this.regionCanvas ?? (this.regionCanvas = document.createElement('canvas'));
    if (c.width < w || c.height < h) {
      c.width = Math.max(c.width, w);
      c.height = Math.max(c.height, h);
    }
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      layer.displayScale = undefined;
      return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(ss, 0, 0, ss, M - rect.x * ss, M - rect.y * ss);
    draw(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fbo = createFramebuffer(this.gl, layer.displayTexture);
    // The display texture is round(doc × ss): keep the piece inside it.
    const x = Math.round(rect.x * ss);
    const y = Math.round(rect.y * ss);
    const width = Math.min(w - 2 * M, Math.round(this.doc.width * ss) - x);
    const height = Math.min(h - 2 * M, Math.round(this.doc.height * ss) - y);
    if (width > 0 && height > 0) this.compositor.uploadCanvasRegion(layer.displayTexture, fbo, c, { x, y, width, height }, { x: M, y: M });
    this.gl.deleteFramebuffer(fbo);
  }

  /** A text layer's objects minus the one being edited (the editor shows it). */
  private visibleTexts(layer: Layer): TextSpec[] {
    const specs = layer.texts ?? [];
    const e = this.editingText;
    return e && e.id === layer.id ? specs.filter((_, i) => i !== e.index) : specs;
  }

  /** Text objects drawn in a region: those whose (padded) bounds meet it. */
  private renderTextRect(layer: Layer, specs: readonly TextSpec[], rect: Rect): void {
    const hit = specs.filter((t) => {
      const b = paddedTextBounds(t);
      return !!b && b.x < rect.x + rect.width && b.x + b.width > rect.x && b.y < rect.y + rect.height && b.y + b.height > rect.y;
    });
    this.renderObjectRect(layer, rect, (ctx) => drawTextSpecs(ctx, hit));
  }

  /**
   * Object-layer damage for the next frame's partial composite: valid only
   * while nothing else has asked for a render since the last composite
   * (`renderGen` advances once per `contentChanged`). Several scoped edits in
   * one frame chain into one rect; anything else in between breaks the chain
   * and the frame composites in full, as before.
   */
  private objectDamage: { rect: Rect; before: number; after: number } | null = null;
  private noteObjectDamage(rect: Rect): void {
    const after = this.renderGen;
    const d = this.objectDamage;
    this.objectDamage = d && d.after === after - 1 ? { rect: unionRects(d.rect, rect)!, before: d.before, after } : { rect, before: after - 1, after };
  }

  /** Finish a drag-edit: push one undo entry (pre-drag → current) restoring both
   *  pixels and specs, and record the resulting spec for replay. */
  commitPathEdit(id: string, index: number | readonly number[]): void {
    const s = this.pathEditState;
    this.pathEditState = null;
    if (!s || s.layerId !== id || this.contextLost) return;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer)) return;
    // Connectors (v0.254.0): the preview routed those on moving shapes; a
    // connector dragged on its own lets go here.
    let settled = settleConnectors(s.beforePaths, layer.paths!);
    // Blends (v0.262.0): the preview kept each blend's number of steps; the
    // commit settles it for real (a Spacing by distance can change it).
    const blended0 = settleBlends(layer.vectorTree, settled);
    // Repeats (v0.264.0), after the blends.
    const blended1 = settleRepeats(blended0.tree, blended0.paths);
    // Live Paint (v0.269.0), last.
    const blended2 = settleLivePaint(blended1.tree, blended1.paths);
    // 3D solids (v0.271.0), after everything that makes shapes.
    const blended = settleSolids(blended2.tree, blended2.paths);
    if (blended.tree !== layer.vectorTree) layer.vectorTree = blended.tree;
    settled = blended.paths;
    if (settled !== layer.paths) {
      layer.paths = settled;
      this.renderPathLayer(layer);
    }
    // (The pivots of groups moved whole came along in the previews.)
    const afterPaths = clonePaths(layer.paths!);
    // Several objects at once (the Select Shape tool's move / restyle): each is
    // recorded, so a replay changes all of them.
    for (const i of typeof index === 'number' ? [index] : index) {
      if (i >= 0 && i < afterPaths.length) this.record('updatePathObject', { id, index: i, spec: afterPaths[i] });
    }
    // A drag edits shapes; only a blend's steps can change the groups.
    const tree = layer.vectorTree ? clonePaths(layer.vectorTree) : undefined;
    this.pushPathLayerEntry(layer, { paths: s.beforePaths, tree: s.beforeTree }, { paths: afterPaths, tree });
    this.emitLayers(); // the pixels are already current (the previews drew them)
    this.contentChanged(id);
  }

  /** Abandon a drag-edit, restoring the pre-drag specs + pixels. */
  cancelPathEdit(id: string): void {
    const s = this.pathEditState;
    if (!s || s.layerId !== id) return;
    this.pathEditState = null;
    const layer = this.paintLayerById(id);
    if (!layer || !isPathLayer(layer)) return;
    layer.paths = s.beforePaths;
    layer.vectorTree = s.beforeTree;
    this.renderPathLayer(layer);
    this.contentChanged();
  }

  /** True while a text object is being dragged (between begin/end text move). */
  get textDragging(): boolean {
    return this.textDrag !== null;
  }

  /** A copy of one text object's spec, or null if the layer/object is absent. */
  textObjectSpec(id: string, index: number): TextSpec | null {
    const layer = this.paintLayerById(id);
    if (!layer || !isTextLayer(layer)) return null;
    const spec = layer.texts?.[index];
    return spec ? { ...spec } : null;
  }

  /**
   * Begin a single-text-object edit session (move / scale / rotate). Snapshots
   * the layer pixels + the object's base spec once, so the whole gesture
   * collapses into one undo entry on {@link endTextObjectEdit}. No-op (returns
   * false) if the layer/object isn't an editable, unlocked target.
   */
  beginTextObjectEdit(id: string, index: number): boolean {
    { const l = this.paintLayerById(id); if (l && this.refuseMissingFont(l)) return false; }
    if (this.contextLost || this.activeStroke) return false;
    const layer = this.paintLayerById(id);
    if (!layer || !isTextLayer(layer) || layer.locked) return false;
    const spec = layer.texts![index];
    if (!spec) return false;
    this.textDrag = {
      id,
      index,
      before: this.textLayerState(layer),
      baseSpec: { ...spec },
      shape: this.linkedShapeOf(spec),
    };
    return true;
  }

  /** The unlocked shape a linked text on a path follows, for a move to take along. */
  private linkedShapeOf(spec: TextSpec): LinkedShapeMove | undefined {
    const src = spec.onPath?.source;
    if (!src) return undefined;
    const layer = this.paintLayerById(src.layer);
    if (!layer || !isPathLayer(layer) || layer.locked) return undefined;
    const index = layer.paths!.findIndex((p) => p.id === src.shape);
    const shape = layer.paths![index];
    if (!shape || shape.locked || lockedShapeIds(layer.vectorTree).has(src.shape)) return undefined;
    return {
      layerId: layer.id,
      index,
      base: clonePaths(shape),
      before: { paths: clonePaths(layer.paths!), tree: layer.vectorTree ? clonePaths(layer.vectorTree) : undefined },
      moved: false,
    };
  }

  /** Alias for {@link beginTextObjectEdit} (the move path's historical name). */
  beginTextMove(id: string, index: number): boolean {
    { const l = this.paintLayerById(id); if (l && this.refuseMissingFont(l)) return false; }
    return this.beginTextObjectEdit(id, index);
  }

  /** The base spec captured when the current edit session began (or null). */
  get textEditBaseSpec(): TextSpec | null {
    return this.textDrag ? { ...this.textDrag.baseSpec } : null;
  }

  /**
   * Live-replace the edited object's spec (move/scale/rotate preview).
   * Re-rasterizes without touching history (one entry is pushed on end).
   * Returns the new spec, or null if no edit session is active.
   */
  previewTextObjectSpec(spec: TextSpec): TextSpec | null {
    const drag = this.textDrag;
    if (!drag) return null;
    const layer = this.paintLayerById(drag.id);
    if (!layer || !isTextLayer(layer)) return null;
    const next = [...layer.texts!];
    const was = next[drag.index];
    next[drag.index] = { ...spec };
    layer.texts = next;
    // Only the area the object leaves and enters (v0.228.9). Text on a path
    // linked to a shape is re-derived as it renders: redraw it whole.
    const damage = was && !layer.texts.some((t) => t.onPath?.source) ? unionRects(paddedTextBounds(was), paddedTextBounds(next[drag.index])) : null;
    const rect = damage ? this.clampRect(damage) : null;
    if (damage && !rect) {
      this.contentChanged(layer.id); // moved off the canvas: data only
      return spec;
    }
    if (rect) {
      this.renderTextRect(layer, this.visibleTexts(layer), rect);
      this.contentChanged(layer.id, rect);
      this.noteObjectDamage(rect);
      return spec;
    }
    this.renderTextLayer(layer);
    this.contentChanged();
    return spec;
  }

  /**
   * Live-reposition the dragged text object by a document-space delta from where
   * the drag began (thin wrapper over {@link previewTextObjectSpec}).
   */
  updateTextMove(dx: number, dy: number): TextSpec | null {
    const drag = this.textDrag;
    if (!drag) return null;
    // The linked shape moves first, so the text re-derives its path from the
    // shape's new place as it renders.
    const sh = drag.shape;
    if (sh) {
      sh.moved = dx !== 0 || dy !== 0;
      this.previewPathObject(sh.layerId, sh.index, affinePathSpec(sh.base, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }));
    }
    return this.previewTextObjectSpec({ ...drag.baseSpec, x: drag.baseSpec.x + dx, y: drag.baseSpec.y + dy });
  }

  /** Finish a text-object edit, pushing one undo entry for the whole gesture. */
  endTextObjectEdit(): void {
    const drag = this.textDrag;
    this.textDrag = null;
    if (!drag) return;
    const layer = this.paintLayerById(drag.id);
    if (!layer) return;
    // Record the net result as one replayable op (reuses the updateTextObject
    // replay path — equivalent to landing on the final spec).
    const spec = isTextLayer(layer) ? layer.texts![drag.index] : undefined;
    const sh = drag.shape?.moved ? drag.shape : undefined;
    const shapeLayer = sh ? this.paintLayerById(sh.layerId) : undefined;
    if (sh && shapeLayer?.paths?.[sh.index]) this.record('updatePathObject', { id: sh.layerId, index: sh.index, spec: clonePaths(shapeLayer.paths[sh.index]) });
    if (spec) {
      this.record('updateTextObject', { id: drag.id, index: drag.index, spec: { ...spec } });
      layer.name = this.textLayerName(layer.texts!);
    }
    if (sh && shapeLayer) {
      this.pushTextAndShapeEntry(layer, drag.before, shapeLayer, sh.before);
    } else {
      this.pushTextLayerEntry(layer, drag.before, this.textLayerState(layer));
    }
    this.layersChanged();
    this.contentChanged();
  }

  /** Alias for {@link endTextObjectEdit} (the move path's historical name). */
  endTextMove(): void {
    this.endTextObjectEdit();
  }

  /** Abort a text-object edit, restoring the object to its base spec. */
  cancelTextObjectEdit(): void {
    const drag = this.textDrag;
    this.textDrag = null;
    if (!drag) return;
    const layer = this.paintLayerById(drag.id);
    if (!layer || !isTextLayer(layer)) return;
    const next = [...layer.texts!];
    next[drag.index] = { ...drag.baseSpec };
    layer.texts = next;
    const sh = drag.shape;
    if (sh?.moved) this.previewPathObject(sh.layerId, sh.index, sh.base);
    this.renderTextLayer(layer);
    this.contentChanged();
  }

  /**
   * One undo entry for a move of linked type on a path and its shape: both
   * layers' states before and after. The shape is restored first, so the
   * text re-derives its path from where the shape is.
   */
  private pushTextAndShapeEntry(textLayer: Layer, textBefore: TextLayerState, shapeLayer: Layer, shapeBefore: PathState): void {
    const textAfter = this.textLayerState(textLayer);
    const shapeAfter: PathState = { paths: clonePaths(shapeLayer.paths!), tree: shapeLayer.vectorTree ? clonePaths(shapeLayer.vectorTree) : undefined };
    const restore = (t: TextLayerState, p: PathState) => {
      shapeLayer.paths = p.paths ? clonePaths(p.paths) : undefined;
      shapeLayer.vectorTree = p.tree ? clonePaths(p.tree) : undefined;
      this.renderPathLayer(shapeLayer);
      textLayer.texts = t.texts ? cloneTexts(t.texts) : undefined;
      textLayer.name = t.name;
      this.renderTextLayer(textLayer);
      this.layersChanged();
      this.contentChanged();
    };
    const bytes = 512 + JSON.stringify([textBefore.texts, textAfter.texts, shapeBefore.paths, shapeAfter.paths]).length;
    this.history.push({ bytes, undo: () => restore(textBefore, shapeBefore), redo: () => restore(textAfter, shapeAfter) }, 'Move text');
  }

  /** Alias for {@link cancelTextObjectEdit}. */
  cancelTextMove(): void {
    this.cancelTextObjectEdit();
  }

  /**
   * Copy the active layer's pixels for the clipboard: the selection bounding box
   * (masked to the selection) if one exists, else the whole layer. Returns null
   * if there's nothing to copy.
   */
  copyRegion(): { rect: Rect; pixels: Uint8Array | Float32Array } | null {
    if (this.contextLost) return null;
    const layer = this.activeLayer();
    if (!layer) return null;
    const { width: w, height: h } = this.doc;
    const full = this.readLayerRegion(layer, this.fullRect());
    const sel = this.selectionCoverage();
    if (!sel) {
      // Whole layer — bail if fully transparent.
      let any = false;
      for (let i = 3; i < full.length; i += 4) {
        if (full[i] !== 0) { any = true; break; }
      }
      return any ? { rect: this.fullRect(), pixels: full } : null;
    }
    // Selection: bounding box + mask out unselected pixels (same indexing as
    // fill). A partly selected pixel is copied at its coverage — premultiplied,
    // so all four channels scale together.
    const float = full instanceof Float32Array;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = sel[y * w + x];
        if (!c) {
          const i = (y * w + x) * 4;
          full[i] = full[i + 1] = full[i + 2] = full[i + 3] = 0;
        } else {
          if (c !== 255) {
            const i = (y * w + x) * 4;
            const k = c / 255;
            for (let ch = 0; ch < 4; ch++) full[i + ch] = float ? full[i + ch] * k : Math.round(full[i + ch] * k);
          }
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    const rect: Rect = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
    return { rect, pixels: extractRegion(full, w, rect) };
  }

  /**
   * Paste a copied region as a new layer, at its original location where that
   * still makes sense.
   *
   * The region may have come from **another document** (the clipboard outlives a
   * document switch), so nothing about it can be assumed to fit here:
   *   - a rect larger than this canvas, or hanging off its edge, would make
   *     `texSubImage2D` an INVALID_VALUE — it is cropped and nudged into bounds;
   *   - 8-bit pixels uploaded into a float document (or the reverse) is also
   *     invalid, and drivers report it inconsistently — the buffer is converted
   *     to whatever this document uses.
   */
  pasteRegion(region: { rect: Rect; pixels: Uint8Array | Float32Array }): void {
    const fitted = this.fitRegionToDoc(region);
    if (!fitted) return;
    this.addFilledLayer('Pasted', (layer) => {
      this.writeLayerRegion(layer, fitted.rect, fitted.pixels);
    });
  }

  /**
   * The selected pixels of the active layer onto a new layer just above it —
   * Photoshop's Layer via Copy (Ctrl+J) and, with `cut`, Layer via Cut
   * (Shift+Ctrl+J); Procreate's "Copy & Paste". One undo step, and the
   * clipboard is left alone (round 21: "copy the selected part as a separate
   * element"). Returns the new layer's id, or null when nothing is selected
   * there.
   */
  selectionToLayer(cut: boolean): string | null {
    if (this.contextLost || this.activeStroke || !this.selectionBase) return null;
    const source = this.activeLayer();
    if (!source || (cut && source.locked)) return null;
    // Before the cut: a refused new layer must not have cleared the source.
    if (!this.layerRoom()) return null;
    const region = this.copyRegion();
    if (!region) return null;
    let id: string | null = null;
    this.history.transact(() => {
      if (cut) this.clearLayer(source.id);
      this.addFilledLayer(cut ? 'Layer via Cut' : 'Layer via Copy', (layer) => {
        id = layer.id;
        this.writeLayerRegion(layer, region.rect, region.pixels);
      });
    }, cut ? 'Cut to new layer' : 'Copy to new layer');
    return id;
  }

  /** Crop/convert a copied region so it can be written into THIS document. */
  private fitRegionToDoc(region: {
    rect: Rect;
    pixels: Uint8Array | Float32Array;
  }): { rect: Rect; pixels: Uint8Array | Float32Array } | null {
    const { width: dw, height: dh } = this.doc;
    const src = region.rect;
    // Crop to what fits, keeping the top-left where it was when it can be; a
    // region wider than the canvas keeps its left edge rather than centring,
    // which is what "paste in place" means when the place is smaller.
    const w = Math.min(src.width, dw);
    const h = Math.min(src.height, dh);
    if (w <= 0 || h <= 0) return null;
    const x = Math.max(0, Math.min(src.x, dw - w));
    const y = Math.max(0, Math.min(src.y, dh - h));
    let pixels = region.pixels;
    if (w !== src.width || h !== src.height) {
      const out =
        pixels instanceof Float32Array ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4);
      for (let row = 0; row < h; row += 1) {
        const from = row * src.width * 4;
        out.set(pixels.subarray(from, from + w * 4), row * w * 4);
      }
      pixels = out;
    }

    // Match this document's pixel type. Float layers hold linear 0…1; 8-bit
    // layers hold 0…255 of the same value.
    const wantFloat = isFloatColor(this.gl);
    if (wantFloat && pixels instanceof Uint8Array) {
      const f = new Float32Array(pixels.length);
      for (let i = 0; i < pixels.length; i += 1) f[i] = pixels[i] / 255;
      pixels = f;
    } else if (!wantFloat && pixels instanceof Float32Array) {
      const u = new Uint8Array(pixels.length);
      for (let i = 0; i < pixels.length; i += 1) {
        u[i] = Math.max(0, Math.min(255, Math.round(pixels[i] * 255)));
      }
      pixels = u;
    }
    return { rect: { x, y, width: w, height: h }, pixels };
  }

  /**
   * Resize the canvas — **crop/extend** the document bounds, NOT a resample.
   * Every layer keeps its pixels at 1:1; they're repositioned by
   * (`dxTopLeft`, `dyTopLeft`) in document space (top-left origin). Content
   * outside the new bounds is cropped; newly exposed areas are transparent
   * (layer masks reveal there). Text-object positions shift with the content so
   * a later re-rasterize stays put. One undoable operation; the selection is
   * cleared (a mask sized to the old canvas can't be trusted after a reframe).
   */
  resizeCanvas(
    newWidth: number,
    newHeight: number,
    dxTopLeft: number,
    dyTopLeft: number,
    /** Photoshop's "Canvas extension color": fills the area a grown canvas
     *  exposes, on the BOTTOM paint layer only (the one standing in for
     *  Photoshop's Background). Null/undefined leaves it transparent. */
    extendColor?: [number, number, number, number] | null,
  ): void {
    if (this.contextLost || this.interactionActive || this.activeStroke) return;
    this.dryWet(); // the sim textures are document-sized
    const gl = this.gl;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const nw = Math.max(1, Math.min(maxTex, Math.round(newWidth)));
    const nh = Math.max(1, Math.min(maxTex, Math.round(newHeight)));
    const ow = this.doc.width;
    const oh = this.doc.height;
    const dx = Math.round(dxTopLeft);
    const dy = Math.round(dyTopLeft);
    if (nw === ow && nh === oh && dx === 0 && dy === 0) return;
    this.record('resizeCanvas', { newWidth: nw, newHeight: nh, dx, dy, extend: extendColor ?? null });
    // Scene-linear (float) documents store linear-light pixels, so an sRGB
    // choice has to be converted exactly as a brush colour is (see beginStroke).
    const extend = extendColor
      ? ((isFloatColor(this.gl)
          ? [...rgbToLinear([extendColor[0], extendColor[1], extendColor[2]]), extendColor[3]]
          : extendColor) as [number, number, number, number])
      : null;
    // Only the bottom paint layer gets the fill — Photoshop extends the
    // Background and leaves every layer above it transparent.
    const bottomFillId = extend
      ? (flattenPaintLayers(this.doc.layers).find((l) => !l.adjustmentKind)?.id ?? null)
      : null;

    // Snapshot every layer's pixels (+mask) and object specs at the OLD size. This
    // is the source of truth for the forward op AND undo (redo recomputes from it
    // — only one snapshot set is retained, so cropping isn't lossy for undo).
    const layers = flattenPaintLayers(this.doc.layers);
    const snaps = layers.map((layer) => ({
      layer,
      color: this.readLayerRegion(layer, { x: 0, y: 0, width: ow, height: oh }),
      mask: hasMask(layer)
        ? this.readLayerRegion(layer, { x: 0, y: 0, width: ow, height: oh }, true)
        : null,
      specs: cloneObjectSpecs(layer),
      vectorMask: layer.vectorMask ? cloneVectorMask(layer.vectorMask) : null,
      overflow: this.overflowOf(layer),
      keepsOverflow: !isTextLayer(layer) && !isPathLayer(layer) && !layer.adjustmentKind,
    }));

    // Reframe to (tw,th): place each layer's old pixels at top-left offset
    // (offX, offTop); `tdx/tdy` shift object specs the same way.
    const apply = (
      tw: number, th: number, offX: number, offTop: number, tdx: number, tdy: number,
      fill: [number, number, number, number] | null = null,
    ) => {
      // Layer framebuffers read back in DOCUMENT orientation (row 0 = top — the
      // engine paints through a flipped projection), so the anchor's top offset
      // is the row offset as-is. This used to flip it (`th - oh - offTop`),
      // which grew an "anchor top" canvas at the top and made Trim crop a
      // vertically mirrored box — the same wrong flip v0.177.0 took out of
      // `artworkBounds`. Object specs already moved by `tdy`, unflipped.
      const offY = offTop;
      for (const s of snaps) {
        this.placeLayerPixels(
          s.layer, false, s.color, ow, oh, tw, th, offX, offY,
          fill && s.layer.id === bottomFillId ? fill : undefined,
        );
        if (s.keepsOverflow) this.reframeLayerOverflow(s.layer, s.color, s.overflow, ow, oh, tw, th, offX, offY);
        if (s.mask) this.placeLayerPixels(s.layer, true, s.mask, ow, oh, tw, th, offX, offY);
        if (hasObjectSpecs(s.specs)) {
          setObjectSpecs(s.layer, translateObjectSpecs(s.specs, tdx, tdy, { width: ow, height: oh }));
          s.layer.displayScale = undefined; // re-rasterize the supersampled text view
        }
        // The vector mask reframes with the pixels (a fresh copy each time:
        // undo/redo may run repeatedly and the snapshot must stay pristine).
        if (s.vectorMask) s.layer.vectorMask = transformVectorMask(s.vectorMask, [1, 0, 0, 1, tdx, tdy]);
      }
      this.doc.width = tw;
      this.doc.height = th;
      this.reallocAuxTextures();
      this.clearSelectionState();
    };

    // Saved selections move with the canvas (computed once; undo restores).
    const savedBefore = this.savedSelections;
    const savedAfter = savedBefore.map((s) => ({ id: s.id, name: s.name, mask: shiftMask(s.mask, ow, oh, nw, nh, dx, dy) }));

    // The extension colour belongs to the forward op only: undo reframes back to
    // the original bounds, where there is no exposed area to fill.
    // Artboards move with the content too.
    const boardsBefore = this.artboards;
    const boardsAfter = shiftArtboards(boardsBefore, dx, dy);
    const host = this.options.onReframe?.(1, 1, dx, dy) || null;
    const motions = this.reframedMotions(1, 1, dx, dy);
    const forward = () => {
      apply(nw, nh, dx, dy, dx, dy, extend);
      this.savedSelections = savedAfter;
      this.savedSelectionsChanged();
      this.artboards = boardsAfter;
      this.artboardsChanged();
      motions.forward();
      host?.forward();
    };
    const backward = () => {
      apply(ow, oh, 0, 0, 0, 0);
      this.savedSelections = savedBefore;
      this.savedSelectionsChanged();
      this.artboards = boardsBefore;
      this.artboardsChanged();
      motions.backward();
      host?.backward();
    };

    forward();
    this.history.push({
      bytes: snaps.reduce(
        (n, s) => n + s.color.byteLength + (s.mask?.byteLength ?? 0) + overflowBytes(s.overflow),
        128,
      ),
      undo: () => {
        backward();
        this.afterResize(ow, oh);
      },
      redo: () => {
        forward();
        this.afterResize(nw, nh);
      },
    }, 'Canvas size');
    this.afterResize(nw, nh);
  }

  /**
   * Tight document-space bounds of the visible artwork — the union of every
   * visible paint layer's non-transparent pixels. Null when the document is
   * empty (nothing visible, or everything transparent).
   *
   * Masks are deliberately ignored: a mask only *hides* pixels, and cropping
   * away content a mask could later reveal would be lossy. Adjustment layers
   * carry no pixels and are skipped.
   */
  artworkBounds(): Rect | null {
    if (!this.pixelsReadable) return null;
    const { width: w, height: h } = this.doc;
    const full = { x: 0, y: 0, width: w, height: h };
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (const layer of this.visiblePaintLayers()) {
      const b = contentBounds(this.readLayerRegion(layer, full), w, h);
      if (!b) continue;
      if (b.x < minX) minX = b.x;
      if (b.x + b.width > maxX) maxX = b.x + b.width;
      if (b.y < minY) minY = b.y;
      if (b.y + b.height > maxY) maxY = b.y + b.height;
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  /**
   * Crop the canvas to the visible artwork (Photoshop's Image ▸ Trim). One
   * undoable op — it goes through {@link resizeCanvas}. Returns false when
   * there's nothing to do: an empty document, or artwork that already fills
   * the canvas exactly.
   */
  trimToArtwork(): boolean {
    const b = this.artworkBounds();
    if (!b || b.width < 1 || b.height < 1) return false;
    if (b.x === 0 && b.y === 0 && b.width === this.doc.width && b.height === this.doc.height) return false;
    this.resizeCanvas(b.width, b.height, -b.x, -b.y);
    return true;
  }

  /**
   * Tight content bounds (document space) of each named layer, in the order
   * asked for — the input the Align panel measures with. A layer that is
   * missing, a group, an adjustment layer or wholly transparent is omitted:
   * there is no box to align, and a placeholder rect would drag empty layers
   * around behind the artist's back.
   */
  layerContentBounds(ids: readonly string[]): { id: string; bounds: Rect }[] {
    if (!this.pixelsReadable) return [];
    const { width: w, height: h } = this.doc;
    const full = { x: 0, y: 0, width: w, height: h };
    const out: { id: string; bounds: Rect }[] = [];
    for (const id of ids) {
      const layer = this.paintLayerById(id);
      if (!layer || layer.adjustmentKind) continue;
      const b = contentBounds(this.readLayerRegion(layer, full), w, h);
      if (b) out.push({ id, bounds: b });
    }
    return out;
  }

  /** Bounds of the live selection (document space), or null when there is none. */
  selectionBounds(): Rect | null {
    return this.selectionBase ? this.maskBoundsRect(this.selectionBase) : null;
  }

  /**
   * Translate each named layer by its own whole-pixel delta as ONE undo step
   * (Align panel). Each layer rides the normal transform path, so text stays
   * resolution-independent, paths stay editable and impasto relief moves with
   * the paint — the only difference is that the selection is left alone.
   *
   * Returns false when nothing moved, so the caller can skip the notice.
   */
  alignLayers(offsets: readonly { id: string; dx: number; dy: number }[]): boolean {
    if (this.contextLost || this.activeStroke || this.transformState || this.smudgeState) return false;
    const moves = offsets.filter((o) => Math.round(o.dx) !== 0 || Math.round(o.dy) !== 0);
    if (!moves.length) return false;

    // One recorded command for the whole align, not one per layer: replaying
    // N bare `transform` ops would re-run them against the ACTIVE layer (the
    // replay case takes no ids), which is a different picture entirely.
    const recorder = this.recorder;
    this.recorder = null;
    try {
      this.history.transact(() => {
        for (const m of moves) {
          this.beginTransform([m.id], true);
          if (!this.transformState) continue; // hidden or locked — skip, don't stall
          this.setTransformParams({ dx: Math.round(m.dx), dy: Math.round(m.dy), scale: 1, rotation: 0 });
          this.endTransform();
        }
      }, 'Align');
    } finally {
      this.recorder = recorder;
    }
    this.record('alignLayers', { offsets: moves.map((m) => ({ ...m })) });
    return true;
  }

  /** Paint layers that actually composite: visible, inside a visible group, and
   *  carrying pixels (adjustment layers don't). */
  private visiblePaintLayers(): Layer[] {
    const out: Layer[] = [];
    const walk = (nodes: LayerNode[]): void => {
      for (const node of nodes) {
        if (!node.visible) continue;
        if (isGroup(node)) walk(node.children);
        else if (!node.adjustmentKind) out.push(node);
      }
    };
    walk(this.doc.layers);
    return out;
  }

  /**
   * Scale the image — **resample** every layer to new pixel dimensions (unlike
   * resizeCanvas, which reframes at 1:1). Layer/mask textures are GPU-stretched
   * (bilinear) into new-size textures; text objects scale their position + size
   * (and stay crisp — vector text re-rasterizes). One undoable op; selection
   * cleared. Best with aspect ratio kept (uniform scale).
   */
  scaleImage(newWidth: number, newHeight: number): void {
    if (this.contextLost || this.interactionActive || this.activeStroke) return;
    this.dryWet(); // the sim textures are document-sized
    const gl = this.gl;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const nw = Math.max(1, Math.min(maxTex, Math.round(newWidth)));
    const nh = Math.max(1, Math.min(maxTex, Math.round(newHeight)));
    const ow = this.doc.width;
    const oh = this.doc.height;
    if (nw === ow && nh === oh) return;
    this.record('scaleImage', { newWidth: nw, newHeight: nh });
    const sx = nw / ow;
    const sy = nh / oh;

    const layers = flattenPaintLayers(this.doc.layers);
    const snaps = layers.map((layer) => ({
      layer,
      color: this.readLayerRegion(layer, { x: 0, y: 0, width: ow, height: oh }),
      mask: hasMask(layer)
        ? this.readLayerRegion(layer, { x: 0, y: 0, width: ow, height: oh }, true)
        : null,
      specs: cloneObjectSpecs(layer),
      vectorMask: layer.vectorMask ? cloneVectorMask(layer.vectorMask) : null,
      overflow: this.overflowOf(layer),
    }));
    // Off-canvas pixels scale with the image (round 22); computed once, so
    // redo hands back the same immutable overflow.
    const scaledOverflow = snaps.map((s) => (s.overflow ? this.scaleOverflow(s.overflow, sx, sy, nw, nh) : null));

    // Saved selections scale with the image (computed once; undo restores).
    const savedBefore = this.savedSelections;
    const savedAfter = savedBefore.map((s) => ({ id: s.id, name: s.name, mask: resampleMask(s.mask, ow, oh, nw, nh) }));

    const boardsBefore = this.artboards;
    const boardsAfter = scaleArtboards(boardsBefore, nw / ow, nh / oh);
    const host = this.options.onReframe?.(nw / ow, nh / oh, 0, 0) || null;
    const motions = this.reframedMotions(sx, sy, 0, 0);
    const finish = (tw: number, th: number) => {
      this.doc.width = tw;
      this.doc.height = th;
      this.reallocAuxTextures();
      this.clearSelectionState();
      this.savedSelections = tw === nw && th === nh ? savedAfter : savedBefore;
      this.savedSelectionsChanged();
      this.artboards = tw === nw && th === nh ? boardsAfter : boardsBefore;
      this.artboardsChanged();
      if (tw === nw && th === nh) {
        motions.forward();
        host?.forward();
      } else {
        motions.backward();
        host?.backward();
      }
    };

    const forward = () => {
      snaps.forEach((s, i) => {
        if (s.overflow) s.layer.overflow = scaledOverflow[i];
      });
      for (const s of snaps) {
        this.resampleLayerPixels(s.layer, false, s.color, ow, oh, nw, nh);
        if (s.mask) this.resampleLayerPixels(s.layer, true, s.mask, ow, oh, nw, nh);
        if (hasObjectSpecs(s.specs)) {
          setObjectSpecs(s.layer, scaleObjectSpecs(s.specs, sx, sy, { width: ow, height: oh }));
          s.layer.displayScale = undefined;
        }
        if (s.vectorMask) s.layer.vectorMask = transformVectorMask(s.vectorMask, [sx, 0, 0, sy, 0, 0]);
      }
      finish(nw, nh);
    };

    const backward = () => {
      for (const s of snaps) {
        if (s.overflow) s.layer.overflow = s.overflow;
        // Restore the original pixels 1:1 (identity placement at old size).
        this.placeLayerPixels(s.layer, false, s.color, ow, oh, ow, oh, 0, 0);
        if (s.mask) this.placeLayerPixels(s.layer, true, s.mask, ow, oh, ow, oh, 0, 0);
        if (hasObjectSpecs(s.specs)) {
          // A fresh copy each time: undo/redo may run repeatedly and must never
          // hand the document the snapshot the next undo will read.
          setObjectSpecs(s.layer, cloneObjectSpecs(s.specs));
          s.layer.displayScale = undefined;
        }
        if (s.vectorMask) s.layer.vectorMask = cloneVectorMask(s.vectorMask);
      }
      finish(ow, oh);
    };

    forward();
    this.history.push({
      bytes: snaps.reduce(
        (n, s, i) => n + s.color.byteLength + (s.mask?.byteLength ?? 0) + overflowBytes(s.overflow) + overflowBytes(scaledOverflow[i]),
        128,
      ),
      undo: () => {
        backward();
        this.afterResize(ow, oh);
      },
      redo: () => {
        forward();
        this.afterResize(nw, nh);
      },
    }, 'Image size');
    this.afterResize(nw, nh);
  }

  /** The keyframed motion of every layer and group, before and after the
   *  canvas is cropped or the image sized (a shape's goes with its specs). */
  private reframedMotions(sx: number, sy: number, dx: number, dy: number): { forward(): void; backward(): void } {
    const doc = { width: this.doc.width, height: this.doc.height };
    const moved: { node: LayerNode; before: AnimMotion; after: AnimMotion | undefined }[] = [];
    const walk = (nodes: readonly LayerNode[]) => {
      for (const node of nodes) {
        if (node.animMotion) moved.push({ node, before: node.animMotion, after: reframeMotion(node.animMotion, sx, sy, dx, dy, doc) });
        if (isGroup(node)) walk(node.children);
      }
    };
    walk(this.doc.layers);
    return {
      forward: () => moved.forEach((m) => { m.node.animMotion = cloneMotion(m.after); }),
      backward: () => moved.forEach((m) => { m.node.animMotion = cloneMotion(m.before); }),
    };
  }

  /** Resample one layer texture (or its mask) into a new (tw,th) texture by
   *  GPU-stretching the old pixels (bilinear). Destroys the old GPU resources. */
  private resampleLayerPixels(
    layer: Layer,
    isMask: boolean,
    src: Uint8Array | Float32Array,
    sw: number,
    sh: number,
    tw: number,
    th: number,
  ): void {
    const gl = this.gl;
    // Upload the old pixels into a temp source texture (LINEAR-filtered), then
    // stretch it across the full new-size target.
    const temp = createTexture(gl, sw, sh);
    const type = src instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
    gl.bindTexture(gl.TEXTURE_2D, temp);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sw, sh, gl.RGBA, type, src);
    gl.bindTexture(gl.TEXTURE_2D, null);

    const tex = createTexture(gl, tw, th);
    const fbo = createFramebuffer(gl, tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Premultiplied source-over onto a cleared (transparent) target = the
    // resampled source, for both colour and grayscale mask textures.
    this.compositor.drawTextureOnto(fbo, temp, { width: tw, height: th }, 1, 'normal');
    gl.deleteTexture(temp);

    if (isMask) {
      if (layer.maskFramebuffer) gl.deleteFramebuffer(layer.maskFramebuffer);
      if (layer.maskTexture) gl.deleteTexture(layer.maskTexture);
      layer.maskTexture = tex;
      layer.maskFramebuffer = fbo;
    } else {
      gl.deleteFramebuffer(layer.framebuffer);
      gl.deleteTexture(layer.texture);
      layer.texture = tex;
      layer.framebuffer = fbo;
      if (layer.displayTexture) {
        gl.deleteTexture(layer.displayTexture);
        layer.displayTexture = undefined;
      }
    }
  }

  /** Reallocate one layer texture (or its mask) to (tw,th) and blit the old
   *  pixels in at a 1:1 offset, cropping the overflow. Destroys the old GPU
   *  resources. New (uncovered) area is transparent, or white for masks. */
  /**
   * Keep a layer's off-canvas pixels right across a reframe (round 22), after
   * its canvas pixels were placed at `(offX, offY)` in the new `tw×th`
   * frame. Growing the canvas over kept pixels reveals them (drawn over what is
   * there — the extension fill, on the bottom layer), and shrinking it keeps
   * what falls off as overflow instead of deleting it: Photoshop's Canvas Size
   * on a normal layer. Deterministic from the snapshot, so undo (the reverse
   * reframe of the same snapshot) lands back on `ovBefore` exactly.
   */
  private reframeLayerOverflow(
    layer: Layer,
    color: Uint8Array | Float32Array,
    ovBefore: LayerOverflow | null,
    ow: number,
    oh: number,
    tw: number,
    th: number,
    offX: number,
    offY: number,
  ): void {
    let outside: LayerOverflow | null = null;
    if (ovBefore) {
      const r = reframeOverflow(ovBefore, offX, offY, tw, th);
      outside = r.outside;
      if (r.inside) {
        const under = this.readLayerRegion(layer, r.inside.rect);
        const merged = mergeOverflows({ rect: r.inside.rect, pixels: under }, r.inside)!;
        this.writeLayerRegion(layer, r.inside.rect, merged.pixels);
      }
    }
    const cropped = croppedToOverflow(color, ow, oh, offX, offY, tw, th);
    layer.overflow = mergeOverflows(outside, cropped);
  }

  /** An overflow resampled by `(sx, sy)` about the document origin (Image
   *  Size), re-trimmed against the new `nw×nh` canvas. GPU-stretched, like the
   *  layer pixels it sits beside. */
  private scaleOverflow(ov: LayerOverflow, sx: number, sy: number, nw: number, nh: number): LayerOverflow | null {
    const gl = this.gl;
    const x0 = Math.floor(ov.rect.x * sx);
    const y0 = Math.floor(ov.rect.y * sy);
    const x1 = Math.ceil((ov.rect.x + ov.rect.width) * sx);
    const y1 = Math.ceil((ov.rect.y + ov.rect.height) * sy);
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const full = { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
    const dst = clampRenderRect(full, nw, nh, maxTex);
    if (dst.width <= 0 || dst.height <= 0) return null;
    const srcTex = createTexture(gl, ov.rect.width, ov.rect.height);
    const tex = createTexture(gl, dst.width, dst.height);
    const fbo = createFramebuffer(gl, tex);
    try {
      this.uploadIntoRect(srcTex, ov.rect, ov.rect, ov.pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // The scaled source rect, in the clip space of `dst`.
      const toClip = (x: number, y: number) => ({
        x: (2 * (x - dst.x)) / dst.width - 1,
        y: (2 * (y - dst.y)) / dst.height - 1,
      });
      const ax = ov.rect.x * sx, ay = ov.rect.y * sy;
      const bx = (ov.rect.x + ov.rect.width) * sx, by = (ov.rect.y + ov.rect.height) * sy;
      this.compositor.drawTextureDistorted(fbo, srcTex, dst, [0, 0, 1, 1], [
        toClip(ax, ay), toClip(bx, ay), toClip(bx, by), toClip(ax, by),
      ]);
      const px = this.readFramebuffer(fbo, dst.width, dst.height);
      return overflowFromRegion(px, dst, nw, nh);
    } finally {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      gl.deleteTexture(srcTex);
    }
  }

  private placeLayerPixels(
    layer: Layer,
    isMask: boolean,
    src: Uint8Array | Float32Array,
    sw: number,
    sh: number,
    tw: number,
    th: number,
    offX: number,
    offY: number,
    /** Colour for the area the old pixels don't cover (the canvas extension).
     *  Undefined = transparent, which is what a reframe has always done. */
    clearColor?: [number, number, number, number],
  ): void {
    const gl = this.gl;
    const tex = createTexture(gl, tw, th);
    const fbo = createFramebuffer(gl, tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    if (isMask) gl.clearColor(1, 1, 1, 1); // mask: uncovered area reveals
    else if (clearColor) gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    else gl.clearColor(0, 0, 0, 0); // colour: uncovered area transparent
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Overlap of the old content (placed at offX/offY, top-left origin) with the new bounds.
    const dstX0 = Math.max(0, offX);
    const dstY0 = Math.max(0, offY);
    const dstX1 = Math.min(tw, offX + sw);
    const dstY1 = Math.min(th, offY + sh);
    if (dstX1 > dstX0 && dstY1 > dstY0) {
      const w = dstX1 - dstX0;
      const h = dstY1 - dstY0;
      const region = extractRegion(src, sw, { x: dstX0 - offX, y: dstY0 - offY, width: w, height: h });
      const type = src instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, dstX0, dstY0, w, h, gl.RGBA, type, region);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    if (isMask) {
      if (layer.maskFramebuffer) gl.deleteFramebuffer(layer.maskFramebuffer);
      if (layer.maskTexture) gl.deleteTexture(layer.maskTexture);
      layer.maskTexture = tex;
      layer.maskFramebuffer = fbo;
    } else {
      gl.deleteFramebuffer(layer.framebuffer);
      gl.deleteTexture(layer.texture);
      layer.texture = tex;
      layer.framebuffer = fbo;
      if (layer.displayTexture) {
        gl.deleteTexture(layer.displayTexture);
        layer.displayTexture = undefined;
      }
    }
  }

  /** Reallocate the doc-sized stroke/scratch scratch textures after a resize.
   *  (The compositor's own scratches re-size lazily via ensureScratches.) */
  private reallocAuxTextures(): void {
    const gl = this.gl;
    gl.deleteFramebuffer(this.strokeFramebuffer);
    gl.deleteTexture(this.strokeTexture);
    this.dropPreciseStroke();
    this.scratchTarget.release(); // the next use allocates at the new size
    this.dropTailPreview();
    this.strokeTexture = createTexture(gl, this.doc.width, this.doc.height);
    this.strokeFramebuffer = createFramebuffer(gl, this.strokeTexture);
  }

  /** Drop any selection (internal — not its own undo entry; folded into resize). */
  private clearSelectionState(): void {
    this.selectionBase = null;
    this.selectionWorking = null;
    if (this.selectionTexture) {
      this.gl.deleteTexture(this.selectionTexture);
      this.selectionTexture = null;
    }
    this.options.onSelectionChanged?.(false);
  }

  /** Post-resize notifications: refresh layer metadata/thumbnails, redraw, and
   *  tell the UI the new dimensions (to reflow props + re-fit the viewport). */
  private afterResize(w: number, h: number): void {
    this.regionEpoch++; // every region display is in the old coordinates
    this.layersChanged();
    this.options.onNeedsRender?.();
    this.options.onDocSizeChanged?.(w, h);
  }

  /** Delete a layer or a whole group (with its children). */
  deleteLayer(id: string): void {
    if (this.contextLost || this.activeStroke) return;
    this.dryWet();
    const loc = this.findNode(id);
    if (!loc) return;
    this.record('deleteLayer', { id });
    const doomed = isGroup(loc.node) ? flattenPaintLayers(loc.node.children) : [loc.node as Layer];
    // Never delete the last paint layer.
    if (flattenPaintLayers(this.doc.layers).length - doomed.length < 1) return;

    const before = this.captureStructure();
    const snaps = doomed.map((l) => ({
      layer: l,
      pixels: this.readLayerRegion(l, this.fullRect()),
      // Destroying a layer frees its mask too, so undo needs those pixels or the
      // layer comes back masked to nothing.
      mask: this.snapshotLayerMask(l),
      // Its impasto relief is released below too; without this, undo brought
      // the layer back flat.
      height: this.heightRenderer.get(l.id) ? this.heightRenderer.readField(l.id) : null,
    }));
    const w = this.doc.width;
    const h = this.doc.height;
    for (const l of doomed) {
      destroyLayer(this.gl, l);
      this.heightRenderer.release(l.id); // impasto relief dies with the layer
    }
    // A deleted group takes its derived panel mask with it; nothing else holds
    // a reference, so leaving it cached would just leak a doc-sized texture.
    if (isGroup(loc.node)) {
      this.panelRenderer.release(loc.node.id);
      for (const g of this.allGroups(loc.node.children)) this.panelRenderer.release(g.id);
    }
    loc.container.splice(loc.index, 1);
    // A deleted panel's frame goes with it (2026-12-19).
    if (isGroup(loc.node)) this.syncPanelBorders();
    this.fixActiveLayer();
    const after = this.captureStructure();
    this.history.push({
      bytes: snaps.reduce((n, s) => n + s.pixels.byteLength + (s.mask?.byteLength ?? 0) + (s.height?.byteLength ?? 0), 64),
      undo: () => {
        for (const s of snaps) {
          this.reviveLayer(s.layer, s.pixels, s.mask);
          if (s.height) this.heightRenderer.uploadField(s.layer.id, w, h, s.height);
        }
        this.restoreStructure(before);
      },
      redo: () => {
        for (const s of snaps) {
          destroyLayer(this.gl, s.layer);
          this.heightRenderer.release(s.layer.id);
        }
        this.restoreStructure(after);
      },
    }, 'Delete layer');
    this.layersChanged();
  }

  /**
   * Run several layer operations as ONE undo step (multi-layer select →
   * duplicate / merge / lock / delete). The ops record themselves for replay
   * as usual; only the history entries collapse.
   */
  batchHistory(fn: () => void, label?: string): void {
    this.history.transact(fn, label);
  }

  /**
   * Push an undo step that owns no pixels — drawing guides, today.
   *
   * Guides live in a Solid store rather than in the engine, but they belong on
   * the same undo stack as everything else: an artist who nudges a guide by
   * accident reaches for Ctrl+Z, and a separate stack for them would be a
   * surprise. `History` already takes any `{bytes, undo, redo}`, so this is
   * just the door in.
   */
  pushExternalHistory(entry: { bytes: number; undo(): void; redo(): void }, label = 'Edit'): void {
    if (this.contextLost) return;
    this.history.push(entry, label);
  }

  /**
   * Duplicate a node in place — a paint layer, or a whole GROUP with everything
   * inside it (v0.179.0; the second of the artist's round-14 asks).
   *
   * A group's copy is a DEEP clone: every descendant layer gets its own
   * texture, mask and relief, because the two branches have to be editable
   * independently. Only the duplicated root is renamed "… copy" — Photoshop's
   * rule, and the one that keeps a twenty-layer group readable afterwards.
   *
   * Ids are injectable so recording replay rebuilds the identical tree:
   * `newId` for a single layer (the recorded form since the first recording),
   * `newIds` — pre-order, root first — for a group.
   */
  duplicateLayer(id: string, newId?: string, newIds?: string[]): void {
    if (this.contextLost || this.activeStroke) return;
    const loc = this.findNode(id);
    if (!loc) return;
    if (!this.layerRoom(isGroup(loc.node) ? flattenPaintLayers(loc.node.children).length : 1)) return;
    const parentId = loc.parent?.id ?? null;
    const gl = this.gl;

    // Id supply: replay hands them in, a live edit mints fresh ones.
    const given = newIds ?? (newId ? [newId] : []);
    let idAt = 0;
    const takeId = (): string | undefined => given[idAt++];
    /** Pre-order ids of everything cloned — what gets recorded for replay. */
    const cloneIds: string[] = [];
    /** Cloned paint layers with CPU snapshots: undo frees their GL resources,
     *  so redo has nothing to rebuild from without these. */
    const clones: Array<{
      layer: Layer;
      pixels: Uint8Array | Float32Array;
      mask: Uint8Array | Float32Array | null;
    }> = [];

    const cloneLayer = (source: Layer, name: string): Layer => {
      const copy = createLayer(gl, this.doc.width, this.doc.height, name, undefined, takeId());
      cloneIds.push(copy.id);
      this.copyLayerProps(copy, source);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source.framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy.framebuffer);
      gl.blitFramebuffer(
        0, 0, this.doc.width, this.doc.height,
        0, 0, this.doc.width, this.doc.height,
        gl.COLOR_BUFFER_BIT, gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // A non-destructive mask is part of how the layer looks, so it duplicates
      // too. Snapshotted to the CPU rather than only blitted, because undo
      // destroys the copy's GL resources and redo rebuilds from this.
      const maskPixels = this.snapshotLayerMask(source);
      if (maskPixels) {
        this.materializeMask(copy, maskPixels);
        copy.maskActive = source.maskActive;
        copy.maskEnabled = source.maskEnabled;
      }
      this.heightRenderer.copy(source.id, copy.id); // impasto relief duplicates too
      clones.push({ layer: copy, pixels: this.readLayerRegion(copy, this.fullRect()), mask: maskPixels });
      return copy;
    };

    const cloneNode = (source: LayerNode, name: string): LayerNode => {
      if (!isGroup(source)) return cloneLayer(source, name);
      const groupCopy = createGroup(name, takeId());
      cloneIds.push(groupCopy.id);
      this.copyGroupProps(groupCopy, source);
      // Children keep their own names — only the root of the duplicate is "copy".
      groupCopy.children = source.children.map((child) => cloneNode(child, child.name));
      return groupCopy;
    };

    const copyNode = cloneNode(loc.node, `${loc.node.name} copy`);
    this.record(
      'duplicateLayer',
      isGroup(copyNode) ? { id, newIds: cloneIds } : { id, newId: copyNode.id },
    );
    const index = loc.index + 1;
    loc.container.splice(index, 0, copyNode);
    this.activeLayerId = copyNode.id;
    this.history.push({
      bytes: clones.reduce((n, c) => n + c.pixels.byteLength + (c.mask?.byteLength ?? 0), 64),
      undo: () => {
        for (const c of clones) destroyLayer(this.gl, c.layer);
        this.removeNode(copyNode.id);
      },
      redo: () => {
        for (const c of clones) this.reviveLayer(c.layer, c.pixels, c.mask);
        this.containerOf(parentId)?.splice(index, 0, copyNode);
        this.activeLayerId = copyNode.id;
        this.layersChanged();
      },
    }, 'Duplicate layer');
    this.layersChanged();
  }

  /**
   * Everything that makes a layer look and behave the way it does, apart from
   * its pixels, mask and relief: shared by Duplicate and by pasting a copied
   * layer or group (round 21), so the two can't drift apart.
   */
  private copyLayerProps(copy: Layer, source: Layer): void {
    copy.visible = source.visible;
    copy.opacity = source.opacity;
    copy.blendMode = source.blendMode;
    copy.clipped = source.clipped;
    copy.locked = source.locked;
    copy.alphaLock = source.alphaLock;
    copy.metallic = source.metallic;
    copy.inheritAlpha = source.inheritAlpha;
    // Off-canvas pixels go with the copy (round 22). Shared, not copied — an
    // overflow is immutable — unless it came from a document of another bit
    // depth (a pasted layer), where its pixels couldn't be uploaded here.
    const ov = source.overflow;
    copy.overflow = ov && (ov.pixels instanceof Float32Array) === isFloatColor(this.gl) ? ov : null;
    // Animation metadata rides on the node, and a duplicated sheet is a sheet:
    // without this, `duplicateFrames` reset every copy's hold to 1 column and
    // dropped its background/foreground role. One place, per `animation-meta.ts`.
    // Same argument for the colour label: a copy of a red layer is red, and
    // losing it here is how a labelled stack decays back into an unlabelled one.
    Object.assign(copy, animMetaOf(source), labelMetaOf(source), lookMetaOf(source), psdMetaOf(source));
    // Object specs decide the layer's *kind*, so the copy needs them or a
    // duplicated text/path layer comes back as plain pixels with painting
    // re-enabled. Deep-copied: the two layers must edit independently.
    setObjectSpecs(copy, cloneObjectSpecs(source));
    // An adjustment layer's recipe IS its content — it owns no pixels, so a copy
    // without it is a blank normal layer. The params are deep-copied through JSON
    // (they are plain data by construction, and carry nested arrays — curves,
    // gradient stops, colour samples — that a spread would share between the two
    // layers); JSON rather than `structuredClone` because a params object that
    // reached the engine from the UI may be a Solid store proxy, which throws.
    if (source.adjustmentKind) {
      copy.adjustmentKind = source.adjustmentKind;
      copy.adjustmentParams = source.adjustmentParams
        ? (JSON.parse(JSON.stringify(source.adjustmentParams)) as AdjustmentParams)
        : undefined;
    }
    // Smart filters are part of how the layer looks — a copy has them too,
    // deep-copied so the two stacks edit independently.
    copy.filters = source.filters ? (JSON.parse(JSON.stringify(source.filters)) as SmartFilter[]) : undefined;
    copy.styles = cloneStyles(source.styles);
  }

  /**
   * Copy a layer or a whole group to a detached {@link NodeClip} (round 21:
   * "Copy layer" / "Copy group"). Pixels are read back and cropped to each
   * layer's content, so a big group of mostly-empty layers stays small; masks
   * are kept whole. Nothing in the clip points at GL, so it outlives this
   * document and pastes into another one.
   */
  copyNode(id: string): NodeClip | null {
    if (this.contextLost) return null;
    const loc = this.findNode(id);
    if (!loc) return null;
    const { width: w, height: h } = this.doc;
    const snap = (node: LayerNode): ClipNode => {
      if (isGroup(node)) {
        // Groups own no GL resources: plain data, so a JSON round trip is a
        // safe deep copy (panel recipes carry nested arrays).
        const props = JSON.parse(JSON.stringify({ ...node, children: [] })) as LayerGroup;
        return { kind: 'group', props, children: node.children.map(snap) };
      }
      const props = {
        ...node,
        texture: null,
        framebuffer: null,
        maskTexture: undefined,
        maskFramebuffer: undefined,
      } as unknown as Layer;
      setObjectSpecs(props, cloneObjectSpecs(node));
      if (node.adjustmentParams) {
        props.adjustmentParams = JSON.parse(JSON.stringify(node.adjustmentParams)) as AdjustmentParams;
      }
      if (node.filters) props.filters = JSON.parse(JSON.stringify(node.filters)) as SmartFilter[];
      if (node.styles) props.styles = cloneStyles(node.styles);
      let rect: Rect | null = null;
      let pixels: Uint8Array | Float32Array | null = null;
      if (!node.adjustmentKind) {
        const full = this.readLayerRegion(node, this.fullRect());
        rect = contentBounds(full, w, h);
        if (rect) pixels = extractRegion(full, w, rect);
      }
      return { kind: 'layer', props, rect, pixels, mask: this.snapshotLayerMask(node) };
    };
    return { root: snap(loc.node), width: w, height: h, sourceDocumentId: this.documentId };
  }

  /**
   * Paste a copied layer or group above the active layer, as one undoable
   * step. Pixels land where they were (cropped into bounds and converted to
   * this document's depth, like a pixel paste); masks are fitted to this
   * canvas. Returns the new root's id.
   */
  pasteNode(clip: NodeClip): string | null {
    if (this.contextLost || this.activeStroke || !this.layerRoom(clipLayerCount(clip.root))) return null;
    const loc = this.findNode(this.activeLayerId);
    const parentId = loc?.parent?.id ?? null;
    const index = loc ? loc.index + 1 : this.doc.layers.length;
    const container = this.containerOf(parentId);
    if (!container) return null;
    const { width: w, height: h } = this.doc;
    const wantFloat = isFloatColor(this.gl);
    const made: Array<{ layer: Layer; pixels: Uint8Array | Float32Array; mask: Uint8Array | Float32Array | null }> = [];
    const build = (c: ClipNode): LayerNode => {
      if (c.kind === 'group') {
        const group = createGroup(c.props.name);
        this.copyGroupProps(group, c.props);
        group.children = c.children.map(build);
        return group;
      }
      const layer = createLayer(this.gl, w, h, c.props.name);
      this.copyLayerProps(layer, c.props);
      if (c.rect && c.pixels) {
        const fitted = this.fitRegionToDoc({ rect: c.rect, pixels: c.pixels });
        if (fitted) this.writeLayerRegion(layer, fitted.rect, fitted.pixels);
      }
      if (layer.overflow) {
        // Copied from a smaller canvas: the part of its overflow that this
        // canvas covers belongs on the layer now, not beside it.
        const r = reframeOverflow(layer.overflow, 0, 0, w, h);
        if (r.inside) {
          const under = this.readLayerRegion(layer, r.inside.rect);
          this.writeLayerRegion(layer, r.inside.rect, mergeOverflows({ rect: r.inside.rect, pixels: under }, r.inside)!.pixels);
        }
        layer.overflow = r.outside;
      }
      let mask: Uint8Array | Float32Array | null = null;
      if (c.mask) {
        mask = fitMaskToSize(c.mask, clip.width, clip.height, w, h, wantFloat);
        this.materializeMask(layer, mask);
        layer.maskActive = c.props.maskActive;
        layer.maskEnabled = c.props.maskEnabled;
      }
      made.push({ layer, pixels: this.readLayerRegion(layer, this.fullRect()), mask });
      return layer;
    };
    const root = build(clip.root);
    container.splice(index, 0, root);
    this.activeLayerId = root.id;
    this.history.push({
      bytes: made.reduce((n, m) => n + m.pixels.byteLength + (m.mask?.byteLength ?? 0), 64),
      undo: () => {
        for (const m of made) destroyLayer(this.gl, m.layer);
        this.removeNode(root.id);
      },
      redo: () => {
        for (const m of made) this.reviveLayer(m.layer, m.pixels, m.mask);
        this.containerOf(parentId)?.splice(index, 0, root);
        this.activeLayerId = root.id;
        this.layersChanged();
      },
    }, 'Paste');
    this.layersChanged();
    return root.id;
  }

  /** The group counterpart of {@link copyLayerProps}. */
  private copyGroupProps(copy: LayerGroup, source: LayerGroup): void {
    copy.visible = source.visible;
    copy.opacity = source.opacity;
    copy.blendMode = source.blendMode;
    // The group-only carriers: the animation TRACK flag and its hold, the
    // panel recipe, the colour label, the collapsed fold. Spread from the
    // one-place helpers for the same reason a layer's are.
    Object.assign(copy, animMetaOf(source), panelMetaOf(source), labelMetaOf(source), psdMetaOf(source));
    copy.styles = cloneStyles(source.styles);
  }

  /**
   * Move a node one step up (+1, toward the top) or down (−1). Nodes cross
   * group boundaries: moving "into" an adjacent group enters it (a group too,
   * since groups nest), moving past a group's edge exits one level out.
   */
  moveLayer(id: string, delta: 1 | -1): void {
    if (this.activeStroke) return;
    const before = this.captureStructure();
    if (!this.applyMove(id, delta)) return;
    this.record('moveLayer', { id, delta });
    const after = this.captureStructure();
    this.history.push({
      bytes: 64,
      undo: () => this.restoreStructure(before),
      redo: () => this.restoreStructure(after),
    }, 'Reorder layer');
  }

  private applyMove(id: string, delta: 1 | -1): boolean {
    const loc = this.findNode(id);
    if (!loc) return false;
    const { node, container, index, parent } = loc;
    const neighborIdx = index + delta;

    // At the container edge: exit the group (if inside one) — into the group's
    // OWN container, which for a nested group is the parent group, not the top
    // level. (It was `this.doc.layers` while groups could not nest.)
    if (neighborIdx < 0 || neighborIdx >= container.length) {
      if (!parent) return false;
      const gLoc = this.findNode(parent.id);
      if (!gLoc) return false;
      container.splice(index, 1);
      const insertAt = delta === 1 ? gLoc.index + 1 : gLoc.index;
      gLoc.container.splice(insertAt, 0, node);
      this.layersChanged();
      return true;
    }

    const neighbor = container[neighborIdx];
    // Moving onto a group enters it (bottom when moving up) — a group too,
    // since groups nest. Never into itself: that would detach the branch.
    if (isGroup(neighbor) && neighbor.id !== node.id) {
      container.splice(index, 1);
      if (delta === 1) neighbor.children.unshift(node);
      else neighbor.children.push(node);
      this.layersChanged();
      return true;
    }
    // Plain swap (also group-over-group / group-over-layer hops).
    container.splice(index, 1);
    container.splice(neighborIdx, 0, node);
    this.layersChanged();
    return true;
  }

  /**
   * Move a node to an explicit position: into container `parentId` (null =
   * top level) at engine-order `index` (bottom-to-top). Used by drag-to-reorder.
   * Groups nest, so a group may land inside another group — but never inside
   * itself or one of its own descendants.
   */
  moveNodeTo(id: string, parentId: string | null, index: number): void {
    if (this.contextLost || this.activeStroke) return;
    const before = this.captureStructure();
    if (!this.applyMoveTo(id, parentId, index)) return;
    this.record('moveNodeTo', { id, parentId, index });
    const after = this.captureStructure();
    this.history.push({
      bytes: 64,
      undo: () => this.restoreStructure(before),
      redo: () => this.restoreStructure(after),
    }, 'Move layer');
  }

  /**
   * Move several nodes into `parentId` at engine `index` as one block, keeping
   * their relative stacking — the multi-select drag-reorder. `ids` arrive in
   * DISPLAY order (top-first, as the panel lists them); a scattered selection
   * therefore lands contiguous at the drop point, like Photoshop.
   *
   * Done as one splice rather than N single moves: each removal shifts the
   * indices the drop was measured against, and composing the single-node
   * primitive silently reverses the run when it travels upward.
   */
  moveNodesTo(ids: string[], parentId: string | null, index: number): void {
    if (this.contextLost || this.activeStroke) return;
    const dest = this.containerOf(parentId);
    if (!dest) return;
    if (parentId !== null && ids.includes(parentId)) return; // a group can't hold itself
    const wanted = new Set(ids);
    const picks = ids
      .map((id) => this.findNode(id))
      .filter((loc): loc is NonNullable<ReturnType<PaintEngine['findNode']>> => !!loc)
      .filter((loc) => !this.isSelfOrDescendant(loc.node.id, parentId)) // no group into itself
      // A child of a group that is itself moving travels inside it — selecting
      // a group and its contents must not empty the group onto the top level.
      .filter((loc) => !(loc.parent && wanted.has(loc.parent.id)));
    if (picks.length === 0) return;
    if (picks.length === 1) {
      this.moveNodeTo(picks[0].node.id, parentId, index);
      return;
    }

    const before = this.captureStructure();
    const moving = new Set(picks.map((p) => p.node.id));
    // Nodes pulled out from below the insert point shift it down by that many.
    const shift = dest.slice(0, index).filter((n) => moving.has(n.id)).length;
    for (const p of picks) {
      const loc = this.findNode(p.node.id);
      if (loc) loc.container.splice(loc.index, 1);
    }
    const block = picks.map((p) => p.node).reverse(); // top-first display → bottom-to-top engine
    dest.splice(Math.max(0, Math.min(index - shift, dest.length)), 0, ...block);
    this.record('moveNodesTo', { ids, parentId, index });
    this.activeLayerId = picks[0].node.id;
    const after = this.captureStructure();
    this.history.push({
      bytes: 64,
      undo: () => this.restoreStructure(before),
      redo: () => this.restoreStructure(after),
    }, 'Move layers');
    this.layersChanged();
  }

  private applyMoveTo(id: string, parentId: string | null, index: number): boolean {
    const loc = this.findNode(id);
    if (!loc) return false;
    if (this.isSelfOrDescendant(id, parentId)) return false; // no group inside itself
    const dest = this.containerOf(parentId);
    if (!dest) return false;
    // Removing from the source shifts later indices in the same container down.
    let target = index;
    if (loc.container === dest && loc.index < index) target -= 1;
    if (loc.container === dest && target === loc.index) return false; // identity move
    loc.container.splice(loc.index, 1);
    target = Math.max(0, Math.min(target, dest.length));
    dest.splice(target, 0, loc.node);
    this.activeLayerId = loc.node.id;
    this.layersChanged();
    return true;
  }

  /**
   * Lay out a grid of panels over the page (docs/manga-spec.md P6).
   *
   * Each panel is a GROUP carrying a `PanelSpec`, with one empty paint layer
   * inside to draw on — so the artist gets the page structure and somewhere to
   * work in one action. The group's contents are clipped to its frame by the
   * derived mask, which means art can overrun a panel's edge freely and simply
   * stops at the border, the way it does on paper.
   *
   * The gutter is the gap *between* frames, so each panel's outline is inset by
   * half of it at render time — the cell rectangles here tile the page exactly,
   * edge to edge, and the gap appears from the inset.
   *
   * One undo entry for the whole layout: an artist reaching for a 3×2 page and
   * getting six undos would not thank us.
   */
  createPanelGrid(
    rows: number,
    cols: number,
    gutter = 24,
    margin = 40,
    border = 4,
    borderColor = '#000000',
  ): string[] {
    if (this.contextLost || this.activeStroke) return [];
    const r = Math.max(1, Math.min(12, Math.floor(rows)));
    const c = Math.max(1, Math.min(12, Math.floor(cols)));
    const { width: W, height: H } = this.doc;
    const innerW = W - margin * 2;
    const innerH = H - margin * 2;
    if (innerW <= 0 || innerH <= 0) return [];
    const cellW = innerW / c;
    const cellH = innerH / r;
    // Each panel brings an Art layer, and its Border when it draws one — but
    // on a page still on the shared frame layer the frames go there.
    const shared = !!this.panelBorderLayer();
    if (!this.layerRoom(r * c * (border > 0 && !shared ? 2 : 1))) return [];

    const ids: string[] = [];
    const before = this.captureStructure();
    this.history.transact(() => {
      for (let y = 0; y < r; y++) {
        for (let x = 0; x < c; x++) {
          const x0 = margin + x * cellW;
          const y0 = margin + y * cellH;
          const outline = rectOutline({ x: x0, y: y0 }, { x: x0 + cellW, y: y0 + cellH });
          const group = createGroup(`Panel ${y * c + x + 1}`);
          group.panel = { outline, gutter, border, borderColor };
          group.children = shared ? [createLayer(this.gl, W, H, 'Art')] : this.panelChildren(group.panel);
          this.doc.layers.push(group);
          ids.push(group.id);
        }
      }
      if (shared) this.rebuildPanelBorders();
      this.record('createPanelGrid', { rows: r, cols: c, gutter, margin });
      const after = this.captureStructure();
      this.history.push({
        bytes: 64,
        undo: () => this.restoreStructure(before),
        redo: () => this.restoreStructure(after),
      }, 'Panel grid');
    }, 'Panel grid');
    this.activeLayerId = ids[0] ?? this.activeLayerId;
    this.layersChanged();
    return ids;
  }

  /**
   * Every panel group, at ANY depth, in stacking order (bottom to top). Until
   * v0.256.4 only the top level counted, so grouping a panel with another
   * layer hid it from the Panel tool and dropped its frame at the next redraw
   * (field test, 2026-12-25).
   */
  private panelGroups(): LayerGroup[] {
    return this.allGroups().filter((g) => !!g.panel);
  }

  /**
   * Redraw the frames from the panels as they are now. Called after anything
   * that changes an outline, outside undo (create, split, a handle drag).
   *
   * Two models (v0.256.4). Normally each panel group holds its own **Border**
   * layer (`panelBorder`), which the compositor draws under the group's
   * clipped art and outside the clip, so the frame is whole. A page made
   * before then had all its frames on ONE "Panel borders" layer at the top
   * level; it is converted when it opens (`convertSharedBorders`) unless that
   * would change how it looks, and such a page keeps the shared layer, redrawn
   * here as before.
   */
  private rebuildPanelBorders(): void {
    const shared = this.panelBorderLayer();
    if (shared) {
      const spec = this.panelBorderSpec();
      if (!spec) {
        this.deleteLayer(shared.id);
        return;
      }
      shared.paths = [spec];
      // Derived from the panels: moved or painted on its own, it would stop
      // matching the clip (field test, 2026-12-18). Reshape with the panel tool.
      shared.locked = true;
      this.renderPathLayer(shared);
      this.layersChanged();
      this.contentChanged();
      return;
    }
    if (this.refreshOwnBorders()) {
      this.layersChanged();
      this.contentChanged();
    }
  }

  /**
   * Bring every panel's own Border layer up to date with its outline: paths,
   * and the lock. No layer is made or removed and nothing is pushed, so it is
   * safe inside undo and redo. True when any border changed.
   */
  private refreshOwnBorders(): boolean {
    let changed = false;
    for (const g of this.panelGroups()) {
      const child = panelBorderChild(g);
      if (!child) continue;
      child.locked = true;
      const spec = this.borderSpecOf(g.panel!);
      const want = spec ? [spec] : [];
      if (spec ? sameBorderPaths(child.paths, spec) : !child.paths?.length) continue;
      child.paths = want;
      this.renderPathLayer(child);
      changed = true;
    }
    return changed;
  }

  /** The children a new panel starts with: its Border (when it draws one) and
   *  an empty Art layer above it, somewhere to draw the moment it exists. */
  private panelChildren(panel: PanelSpec): LayerNode[] {
    const art = createLayer(this.gl, this.doc.width, this.doc.height, 'Art');
    const border = this.newBorderLayer(panel);
    return border ? [border, art] : [art];
  }

  /**
   * A panel's own Border layer: a locked path layer stroking the frame with
   * the Millipen (the uniform nib, v0.173.10: a frame that thinned under a
   * light hand would not read as a frame). Not in the document yet.
   */
  private newBorderLayer(panel: PanelSpec): Layer | null {
    const spec = this.borderSpecOf(panel);
    if (!spec) return null;
    const layer = createLayer(this.gl, this.doc.width, this.doc.height, PANEL_BORDER_CHILD);
    layer.paths = [spec];
    layer.locked = true;
    layer.panelBorder = true;
    this.renderPathLayer(layer);
    return layer;
  }

  /**
   * One panel's frame as a PathSpec, on the clip edge (`panelBorderOutline`:
   * the outline inset by half the gutter), so the ink straddles it — half
   * over the art, half over the gutter, as a frame drawn on paper does. Null
   * when the panel draws no border.
   */
  private borderSpecOf(panel: PanelSpec): PathSpec | null {
    if (!(panel.border && panel.border > 0)) return null;
    const ring = panelBorderOutline(panel.outline, panel.gutter ?? 0);
    if (!ring) return null;
    return {
      subpaths: [{ anchors: ring.map((q) => ({ ...q, kind: 'corner' as const })), closed: true }],
      stroke: { brushId: 'manga-millipen', size: panel.border, color: hexToRgb01(panel.borderColor ?? '#000000'), opacity: 1, ...millipenCopy() },
    };
  }

  /** "Panel N" for a new panel: one past the highest number in use, so a
   *  split after a delete does not repeat a name (counting did). */
  private nextPanelName(): string {
    let n = 0;
    for (const g of this.panelGroups()) {
      const m = /^Panel (\d+)$/.exec(g.name);
      if (m) n = Math.max(n, Number(m[1]));
    }
    return `Panel ${n + 1}`;
  }

  /**
   * A page saved before v0.256.4 drew every frame on one top-level "Panel
   * borders" layer directly below the panels. When it opens, give each panel
   * its own Border instead — but only where the page cannot look different:
   *
   * - the shared layer is plain (shown, 100 %, Normal, no mask, not clipped)
   *   and draws exactly the frames the panels describe;
   * - every panel is at the top level above it, shown, 100 %, Normal or Pass
   *   Through, without layer styles, without layers clipped to it, and draws
   *   the same border the shared layer does;
   * - only panels sit between the shared layer and the topmost panel (a layer
   *   in between covered the frames above it; it would now be under them);
   * - no frame's ink reaches into another panel (where frames overlap, the
   *   art and the frames would now stack differently).
   *
   * Anything else keeps the shared layer, which works as it always did. No
   * history: it runs while the drawing loads.
   */
  private convertSharedBorders(): void {
    const shared = this.panelBorderLayer();
    if (!shared) return;
    const top = this.doc.layers;
    const at = top.indexOf(shared);
    const panels = this.panelGroups();
    if (at < 0 || panels.length === 0) return;
    const spec = this.panelBorderSpec();
    if (!spec || !shared.visible || shared.opacity < 1 || shared.blendMode !== 'normal' || shared.clipped || hasMask(shared)) return;
    if (!sameBorderPaths(shared.paths, spec)) return;
    let highest = at;
    for (const g of panels) {
      const i = top.indexOf(g);
      if (i < at || !g.visible || g.opacity < 1 || panelBorderChild(g)) return;
      if (g.blendMode !== 'normal' && g.blendMode !== 'pass-through') return;
      if (hasActiveStyles(g.styles)) return;
      const next = top[i + 1];
      if (next && !isGroup(next) && next.clipped) return;
      const own = this.borderSpecOf(g.panel!);
      if (own && JSON.stringify(own.stroke) !== JSON.stringify(spec.stroke)) return;
      highest = Math.max(highest, i);
    }
    for (let i = at + 1; i <= highest; i++) {
      const n = top[i];
      if (!isGroup(n) || !n.panel) return;
    }
    for (const g of panels) {
      const p = g.panel!;
      if (!(p.border && p.border > 0)) continue;
      const ring = panelBorderOutline(p.outline, p.gutter ?? 0);
      if (!ring) continue;
      for (const o of panels) {
        if (o === g) continue;
        const area = panelBorderOutline(o.panel!.outline, o.panel!.gutter ?? 0);
        if (area && !ringClearsPolygon(ring, area, p.border / 2 + 1.5)) return;
      }
    }
    for (const g of panels) {
      const b = this.newBorderLayer(g.panel!);
      if (b) g.children.unshift(b);
    }
    top.splice(at, 1);
    destroyLayer(this.gl, shared);
  }

  /** The page's border layer, if there is one. */
  private panelBorderLayer(): Layer | undefined {
    const named = this.doc.layers.find((n): n is Layer => !isGroup(n) && n.name === PANEL_BORDER_LAYER);
    if (named) return named;
    const adopted = this.adoptLegacyBorderLayer();
    if (adopted) this.layersChanged();
    return adopted;
  }

  /**
   * Pages made with the grid before v0.253.4 called the border layer "Path".
   * Adopt it — name and lock only, so it looks the same — when it still draws
   * exactly the current frames. Run when a drawing loads, before any edit can
   * change the frames; one that no longer matches is left alone (it may be
   * the user's own path). No notification: safe in the constructor.
   */
  private adoptLegacyBorderLayer(): Layer | undefined {
    if (this.doc.layers.some((n) => !isGroup(n) && n.name === PANEL_BORDER_LAYER)) return undefined;
    const spec = this.panelBorderSpec();
    if (!spec) return undefined;
    const want = JSON.stringify(spec.subpaths);
    const legacy = this.doc.layers.find(
      (n): n is Layer =>
        !isGroup(n) &&
        n.name === 'Path' &&
        n.paths?.length === 1 &&
        n.paths[0].stroke?.brushId === 'manga-millipen' &&
        JSON.stringify(n.paths[0].subpaths) === want,
    );
    if (legacy) {
      legacy.name = PANEL_BORDER_LAYER;
      legacy.locked = true;
    }
    return legacy;
  }

  /**
   * Redraw the border layer from the panels that exist now, without creating
   * or deleting a layer and without history — safe inside undo and redo.
   * `restoreStructure` calls it, so every structural undo/redo (a new panel,
   * a split, a deleted panel group) leaves the borders matching the clips;
   * before, undoing a new panel left its border on the page (2026-12-19).
   */
  private syncPanelBorders(): void {
    if (this.contextLost) return;
    const existing = this.panelBorderLayer();
    if (!existing) {
      if (this.refreshOwnBorders()) this.contentChanged();
      return;
    }
    const spec = this.panelBorderSpec();
    const want = spec ? [spec] : [];
    if (JSON.stringify(existing.paths ?? []) === JSON.stringify(want)) return;
    existing.paths = want;
    this.renderPathLayer(existing);
    this.contentChanged();
  }

  /** The border PathSpec for the current panels; null when none draw one. */
  private panelBorderSpec(): PathSpec | null {
    const subpaths: Subpath[] = [];
    let size = 4;
    let color = '#000000';
    for (const g of this.panelGroups()) {
      const p = g.panel!;
      if (!(p.border && p.border > 0)) continue;
      const ring = panelBorderOutline(p.outline, p.gutter ?? 0);
      if (!ring) continue;
      subpaths.push({ anchors: ring.map((q) => ({ ...q, kind: 'corner' as const })), closed: true });
      size = p.border;
      color = p.borderColor ?? color;
    }
    if (subpaths.length === 0) return null;
    return {
      subpaths,
      stroke: { brushId: 'manga-millipen', size, color: hexToRgb01(color), opacity: 1, ...millipenCopy() },
    };
  }

  /**
   * Create one panel from a drawn rectangle — the panel tool's drag-to-create.
   * Arrives with an empty paint layer inside, so there is somewhere to draw the
   * moment the frame exists.
   */
  createPanel(a: { x: number; y: number }, b: { x: number; y: number }, gutter = 24): string | null {
    if (this.contextLost || this.activeStroke) return null;
    const outline = rectOutline(a, b);
    if (Math.abs(polygonArea(outline)) < 4) return null; // a tap, not a frame
    let id: string | null = null;
    // A page still on the shared frame layer adds the new frame there; any
    // other page gives the new panel a Border of its own.
    const shared = !!this.panelBorderLayer();
    if (!this.layerRoom(shared ? 1 : 2)) return null;
    const before = this.captureStructure();
    this.history.transact(() => {
      const group = createGroup(this.nextPanelName());
      group.panel = { outline, gutter, border: 4, borderColor: '#000000' };
      group.children = shared
        ? [createLayer(this.gl, this.doc.width, this.doc.height, 'Art')]
        : this.panelChildren(group.panel);
      this.doc.layers.push(group);
      id = group.id;
      this.record('createPanel', { a, b, gutter, id: group.id });
      const after = this.captureStructure();
      this.history.push({
        bytes: 64,
        undo: () => this.restoreStructure(before),
        redo: () => this.restoreStructure(after),
      }, 'New panel');
      this.rebuildPanelBorders();
    }, 'New panel');
    this.activeLayerId = id ?? this.activeLayerId;
    this.layersChanged();
    return id;
  }

  /**
   * Split a panel with a straight line — the tool's drag-across gesture.
   *
   * The original group keeps its artwork and takes one half; the other half is
   * a fresh empty panel. Splitting is destructive to the *frame*, never to the
   * art: whatever was drawn stays where it was, and the new frame simply clips
   * a different part of it.
   */
  splitPanel(groupId: string, a: { x: number; y: number }, b: { x: number; y: number }): string | null {
    if (this.contextLost || this.activeStroke) return null;
    const loc = this.findNode(groupId);
    if (!loc || !isGroup(loc.node) || !loc.node.panel) return null;
    const shared = !!this.panelBorderLayer();
    if (!this.layerRoom(shared ? 1 : 2)) return null;
    const group = loc.node;
    // Bind the spec once: TS cannot see that the guard above narrows a mutable
    // optional property, and every use below wants the same object anyway.
    const base = group.panel;
    if (!base) return null;
    const { left, right } = splitPolygonByLine(base.outline, a, b);
    if (left.length < 3 || right.length < 3) return null; // the cut missed
    let newId: string | null = null;
    const before = this.captureStructure();
    this.history.transact(() => {
      group.panel = { ...base, outline: left };
      const other = createGroup(this.nextPanelName());
      other.panel = { ...base, outline: right };
      other.children = shared
        ? [createLayer(this.gl, this.doc.width, this.doc.height, 'Art')]
        : this.panelChildren(other.panel);
      // In the panel's own container: a panel inside a group splits there.
      loc.container.splice(loc.index + 1, 0, other);
      newId = other.id;
      this.record('splitPanel', { groupId, a, b, id: other.id });
      const after = this.captureStructure();
      this.history.push({
        bytes: 64,
        undo: () => {
          group.panel = base;
          this.restoreStructure(before);
          this.rebuildPanelBorders();
        },
        redo: () => {
          group.panel = { ...base, outline: left };
          this.restoreStructure(after);
          this.rebuildPanelBorders();
        },
      }, 'Split panel');
      this.rebuildPanelBorders();
    }, 'Split panel');
    this.layersChanged();
    return newId;
  }

  /**
   * Replace one panel's outline. **No history** — a handle drag is a continuous
   * gesture, so the tool calls this on every pointer move and pushes a single
   * entry on release with `commitPanelOutline`. Pushing per move would bury the
   * undo stack under one entry per frame of a drag.
   *
   * The clip mask is derived from the outline, so changing it is all that is
   * needed to re-clip: `PanelRenderer` keys its cache on the outline and
   * rebuilds when this no longer matches.
   *
   * Moving or reshaping a frame **never moves the art**. That is deliberate and
   * matches Clip Studio: the frame is a window onto layers that stay where they
   * were, so dragging it is how you re-crop what you have already drawn.
   */
  setPanelOutline(groupId: string, outline: { x: number; y: number }[]): void {
    if (this.contextLost) return;
    if (outline.length < 3 || Math.abs(polygonArea(outline)) < 4) return;
    const loc = this.findNode(groupId);
    if (!loc || !isGroup(loc.node) || !loc.node.panel) return;
    loc.node.panel = { ...loc.node.panel, outline: outline.map((q) => ({ ...q })) };
    this.rebuildPanelBorders();
    this.contentChanged();
  }

  /**
   * Close a handle drag: one undo entry for the whole gesture, from the outline
   * it started at to the one it ended at.
   *
   * Takes both ends rather than reading the current one, because by the time a
   * drag releases the live outline IS the "after" — there is nothing left to
   * diff against.
   */
  commitPanelOutline(
    groupId: string,
    before: { x: number; y: number }[],
    after: { x: number; y: number }[],
  ): void {
    if (this.contextLost) return;
    const loc = this.findNode(groupId);
    if (!loc || !isGroup(loc.node) || !loc.node.panel) return;
    const group = loc.node;
    const from = before.map((q) => ({ ...q }));
    const to = after.map((q) => ({ ...q }));
    const set = (pts: { x: number; y: number }[]) => {
      if (!group.panel) return;
      group.panel = { ...group.panel, outline: pts.map((q) => ({ ...q })) };
      this.rebuildPanelBorders();
      this.contentChanged();
    };
    set(to);
    this.record('setPanelOutline', { groupId, outline: to });
    this.history.push({
      bytes: 64,
      undo: () => set(from),
      redo: () => set(to),
    }, 'Panel outline');
  }

  /** Every panel's id and frame, for the tool's handle overlay and hit-tests. */
  panelFrames(): { id: string; outline: { x: number; y: number }[] }[] {
    return this.panelGroups().map((g) => ({
      id: g.id,
      outline: (g.panel?.outline ?? []).map((q) => ({ ...q })),
    }));
  }

  /** The topmost panel group whose frame contains a document point, if any. */
  panelAt(p: { x: number; y: number }): string | null {
    const panels = this.panelGroups();
    for (let i = panels.length - 1; i >= 0; i--) {
      if (pointInPolygon(p, panels[i].panel!.outline)) return panels[i].id;
    }
    return null;
  }

  /** Wrap a node in a new group, in its own slot in its own container — so a
   *  layer already inside a group gains a group INSIDE that group, and a group
   *  can be wrapped in another group. */
  groupLayer(id: string, groupId?: string): void {
    if (this.contextLost || this.activeStroke) return;
    const loc = this.findNode(id);
    // A panel's Border stays a direct child of its panel (v0.256.4).
    if (!loc || (!isGroup(loc.node) && loc.node.panelBorder)) return;
    const before = this.captureStructure();
    const group = createGroup(this.nextGroupName(), groupId);
    // Pass Through (round 39): a layer's blend mode keeps blending with the
    // painting below once grouped, as in Procreate and Photoshop — an isolated
    // group made a Color Dodge layer lose its glow.
    group.blendMode = 'pass-through';
    this.record('groupLayer', { id, groupId: group.id });
    group.children = [loc.node];
    loc.container.splice(loc.index, 1, group);
    this.activeLayerId = group.id;
    const after = this.captureStructure();
    this.history.push({
      bytes: 64,
      undo: () => this.restoreStructure(before),
      redo: () => this.restoreStructure(after),
    }, 'Group layer');
    this.layersChanged();
  }

  /**
   * Group several nodes into one new group, placed at the topmost selected
   * node's stack position (Procreate's swipe-select → group). Groups may be
   * among them (a group of groups) and the whole operation happens inside
   * whatever container the selection lives in — so grouping two layers that
   * are already inside a group nests a group there, rather than pulling them
   * out to the top level.
   *
   * **One container only.** A group occupies one slot in one stack, and a
   * selection spanning two parents has no single slot to occupy, so nodes
   * outside the topmost pick's container are ignored. No-op below two picks.
   */
  groupLayers(ids: string[], groupId?: string): void {
    if (this.contextLost || this.activeStroke) return;
    const found = ids
      .map((id) => this.findNode(id))
      // A panel's Border stays a direct child of its panel (v0.256.4).
      .filter((loc): loc is NodeLoc => !!loc && (isGroup(loc.node) || !loc.node.panelBorder));
    if (found.length < 2) return;
    const parentId = found[0].parent?.id ?? null;
    const picks = found.filter((loc) => (loc.parent?.id ?? null) === parentId);
    if (picks.length < 2) return;
    const container = picks[0].container;

    const before = this.captureStructure();
    const selected = new Set(picks.map((p) => p.node.id));
    // Preserve bottom-to-top stack order for the group's children.
    const children = container.filter((n) => selected.has(n.id));
    const topIndex = Math.max(...picks.map((p) => p.index));
    const removedBelowTop = picks.filter((p) => p.index < topIndex).length;

    // Spliced in place: for a nested selection `container` IS the parent
    // group's children array, and reassigning it would orphan the branch.
    for (let i = container.length - 1; i >= 0; i--) {
      if (selected.has(container[i].id)) container.splice(i, 1);
    }
    const group = createGroup(this.nextGroupName(), groupId);
    // Pass Through (round 39): a layer's blend mode keeps blending with the
    // painting below once grouped, as in Procreate and Photoshop — an isolated
    // group made a Color Dodge layer lose its glow.
    group.blendMode = 'pass-through';
    this.record('groupLayers', { ids, groupId: group.id });
    group.children = children;
    container.splice(topIndex - removedBelowTop, 0, group);
    this.activeLayerId = group.id;

    const after = this.captureStructure();
    this.history.push({
      bytes: 64,
      undo: () => this.restoreStructure(before),
      redo: () => this.restoreStructure(after),
    }, 'Group layers');
    this.layersChanged();
  }

  /** Dissolve a group, splicing its children back in its place. */
  ungroupLayer(id: string): void {
    if (this.contextLost || this.activeStroke) return;
    const loc = this.findNode(id);
    if (!loc || !isGroup(loc.node)) return;
    this.record('ungroupLayer', { id });
    const group = loc.node;
    const before = this.captureStructure();
    // Into the group's own container — dissolving a nested group spills its
    // children into the parent group, not onto the top level. Ungrouping a
    // panel keeps its art and drops its frame: the Border does not spill (it
    // would be a frame with no panel), and a page on the shared frame layer
    // loses that ring now rather than at the next redraw (2026-12-25).
    const spill = group.panel ? group.children.filter((c) => isGroup(c) || !c.panelBorder) : group.children;
    loc.container.splice(loc.index, 1, ...spill);
    this.activeLayerId = spill[spill.length - 1]?.id ?? null;
    if (group.panel) this.syncPanelBorders();
    const after = this.captureStructure();
    this.history.push({
      bytes: 64,
      undo: () => this.restoreStructure(before),
      redo: () => this.restoreStructure(after),
    }, 'Ungroup');
    this.layersChanged();
  }

  /** What `mergeDown(id)` would do (for the notice), or null if it would do
   *  nothing structural. Mirrors mergeDown's own checks. */
  mergeDownPlan(id: string): MergePlan | null {
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || loc.index <= 0) return null;
    const upper = loc.node;
    const below = loc.container[loc.index - 1];
    if (isGroup(below) || isAdjustmentLayer(below)) return null;
    const vectors = canMergeAsVectors(upper, below);
    const kind = (l: Layer): 'text' | 'vector' | null => (l.texts?.length ? 'text' : isPathLayer(l) ? 'vector' : null);
    const rasterizes = vectors ? [] : [kind(upper), kind(below)].filter((k): k is 'text' | 'vector' => k !== null);
    return { vectors, rasterizes, bakes: !!upper.adjustmentKind };
  }

  /** Merge a paint layer into the paint layer below it (same container). */
  mergeDown(id: string): void {
    if (this.contextLost || this.activeStroke) return;
    this.dryWet();
    const loc = this.findNode(id);
    if (!loc || isGroup(loc.node) || loc.index <= 0) return;
    const upper = loc.node;
    const below = loc.container[loc.index - 1];
    if (isGroup(below)) return; // merging into groups comes later
    // Can't merge a pixel/text layer down INTO an adjustment layer (no pixels).
    if (isAdjustmentLayer(below)) return;
    // A pattern fill whose imported image is still decoding would bake as
    // nothing: refuse rather than lose it (the UI says why, `fillsReady`).
    if (upper.adjustmentKind === 'pattern-fill' && !this.adjustRenderer.isPatternReady(upper.adjustmentParams ?? {})) return;
    // Two plain vector layers merge as shapes (user request 2026-12-24):
    // nothing is rasterized and every shape stays editable.
    if (canMergeAsVectors(upper, below)) {
      this.mergeVectorLayers(id, loc, upper, below);
      return;
    }
    // Smart filters are part of how both layers look, and the merge works on
    // raw pixels: bake them first (the rule text and paths already follow),
    // all in one undo step.
    if (upper.filters?.length || below.filters?.length) {
      this.history.transact(() => {
        if (upper.filters?.length) this.bakeSmartFilters(upper.id);
        if (below.filters?.length) this.bakeSmartFilters(below.id);
        this.mergeDown(id);
      }, 'Merge down');
      return;
    }
    // Styles too (round 26): they are part of how each layer looks.
    if (upper.styles || below.styles) {
      this.history.transact(() => {
        if (upper.styles) this.bakeLayerStyles(upper.id);
        if (below.styles) this.bakeLayerStyles(below.id);
        this.mergeDown(id);
      }, 'Merge down');
      return;
    }
    this.record('mergeDown', { id });
    const lower = below;
    const parentId = loc.parent?.id ?? null;
    const index = loc.index;
    const lowerBefore = this.readLayerRegion(lower, this.fullRect());
    const upperPixels = this.readLayerRegion(upper, this.fullRect());
    // `upper` is destroyed below, mask and all, so undo needs its mask pixels.
    const upperMask = this.snapshotLayerMask(upper);

    const blend = () => {
      if (!(upper.visible && upper.opacity > 0)) return;
      if (isAdjustmentLayer(upper)) {
        // Bake the adjustment destructively into the layer below: filter the
        // lower layer's pixels, then composite the result back over them at the
        // adjustment's opacity/blend (honouring its mask) — matching the live look.
        const gl = this.gl;
        const stex = createTexture(gl, this.doc.width, this.doc.height);
        const sfbo = createFramebuffer(gl, stex);
        // The mask (with its density and feather) and Blend If come in with
        // the layer's look, below — the adjustment itself runs unmasked.
        this.adjustRenderer.apply(
          upper.adjustmentKind!, upper.adjustmentParams ?? {}, lower.texture, sfbo, this.doc, null,
        );
        this.compositor.drawWithLayerLook(lower.framebuffer, stex, upper, this.doc);
        gl.deleteFramebuffer(sfbo);
        gl.deleteTexture(stex);
        return;
      }
      // As it shows: mask (density, feather), opacity, blend mode, Blend If.
      // (A paint layer's mask used to be dropped here, so merging a masked
      // layer revealed what the mask hid.)
      this.compositor.drawWithLayerLook(lower.framebuffer, upper.texture, upper, this.doc);
    };
    // Merging into/over an object layer rasterizes it (the survivor becomes
    // pixels), so every spec kind goes — a `paths` left behind would re-render
    // over the merged result the next time the layer is re-rasterized.
    const lowerSpecs = objectSpecsOf(lower);
    // Off-canvas pixels merge too (round 22), at the upper layer's opacity,
    // source-over — exact for Normal, the closest a hidden region can get for
    // other modes (there is no backdrop out there to blend against).
    const lowerOverflowBefore = lower.overflow ?? null;
    const upperOverflow = upper.visible && !isAdjustmentLayer(upper) ? this.overflowOf(upper) : null;
    const lowerOverflowAfter = upperOverflow
      ? mergeOverflows(lowerOverflowBefore, fadeOverflow(upperOverflow, upper.opacity))
      : lowerOverflowBefore;
    blend();
    clearObjectSpecs(lower);
    lower.overflow = lowerOverflowAfter;
    // Impasto relief follows the pixels: fold the upper layer's height into
    // the survivor (dropped when the upper was hidden, like its pixels). Both
    // fields are snapshotted so undo puts each layer's relief back.
    const hw = this.doc.width;
    const hh = this.doc.height;
    const heightOf = (id: string) => (this.heightRenderer.get(id) ? this.heightRenderer.readField(id) : null);
    const restoreHeight = (id: string, r: Float32Array | null) => {
      if (r) this.heightRenderer.uploadField(id, hw, hh, r);
      else this.heightRenderer.release(id);
    };
    const upperHeight = heightOf(upper.id);
    const lowerHeightBefore = heightOf(lower.id);
    if (upper.visible && upper.opacity > 0) this.heightRenderer.merge(upper.id, lower.id);
    else this.heightRenderer.release(upper.id);
    const lowerHeightAfter = upperHeight || lowerHeightBefore ? heightOf(lower.id) : null;
    destroyLayer(this.gl, upper);
    loc.container.splice(loc.index, 1);
    this.activeLayerId = lower.id;
    this.history.push({
      bytes: lowerBefore.byteLength + upperPixels.byteLength + (upperMask?.byteLength ?? 0)
        + (lowerOverflowAfter === lowerOverflowBefore ? 0 : overflowBytes(lowerOverflowAfter))
        + [upperHeight, lowerHeightBefore, lowerHeightAfter].reduce((n, r) => n + (r?.byteLength ?? 0), 0),
      undo: () => {
        this.writeLayerRegion(lower, this.fullRect(), lowerBefore);
        setObjectSpecs(lower, lowerSpecs);
        lower.overflow = lowerOverflowBefore;
        restoreHeight(lower.id, lowerHeightBefore);
        this.reviveLayer(upper, upperPixels, upperMask);
        restoreHeight(upper.id, upperHeight);
        this.containerOf(parentId)?.splice(index, 0, upper);
        this.activeLayerId = upper.id;
        this.layersChanged();
      },
      redo: () => {
        blend();
        clearObjectSpecs(lower);
        lower.overflow = lowerOverflowAfter;
        restoreHeight(lower.id, lowerHeightAfter);
        this.heightRenderer.release(upper.id);
        destroyLayer(this.gl, upper);
        this.removeNode(upper.id);
        this.activeLayerId = lower.id;
        this.layersChanged();
      },
    }, 'Merge down');
    this.layersChanged();
  }

  /**
   * Merge Down of a vector layer onto a vector layer, keeping the shapes
   * (`vector/merge-vectors.ts`): the lower layer gets the upper layer's shapes
   * on top of its own, groups and clipping masks included, and the upper layer
   * goes. Type on a path linked to an upper shape is re-pointed at the lower
   * layer (and at the shape's new id, if it was renamed). One undo step.
   */
  private mergeVectorLayers(id: string, loc: { container: LayerNode[]; index: number; parent?: { id: string } | null }, upper: Layer, lower: Layer): void {
    this.record('mergeDown', { id });
    const parentId = loc.parent?.id ?? null;
    const index = loc.index;
    const lowerBefore = this.pathState(lower);
    const merged = mergeVectorSpecs(lower, upper);
    const relinks: { layer: Layer; index: number; before: TextSpec; after: TextSpec }[] = [];
    const walk = (nodes: LayerNode[]) => {
      for (const n of nodes) {
        if (isGroup(n)) walk(n.children);
        else if (n.texts) {
          n.texts.forEach((t, i) => {
            const src = t.onPath?.source;
            if (!src || src.layer !== upper.id) return;
            const after: TextSpec = { ...t, onPath: { ...t.onPath!, source: { layer: lower.id, shape: merged.idMap.get(src.shape) ?? src.shape } } };
            relinks.push({ layer: n, index: i, before: t, after });
          });
        }
      }
    };
    walk(this.doc.layers);
    const apply = () => {
      lower.paths = clonePaths(merged.paths);
      lower.vectorTree = clonePaths(merged.tree);
      this.reconcileVectorTree(lower);
      for (const r of relinks) r.layer.texts![r.index] = r.after;
      this.heightRenderer.release(upper.id);
      destroyLayer(this.gl, upper);
      this.removeNode(upper.id);
      this.activeLayerId = lower.id;
      this.renderPathLayer(lower); // also re-renders the re-pointed texts
      this.layersChanged();
      this.contentChanged();
    };
    apply();
    this.history.push({
      bytes: 512 + JSON.stringify(lowerBefore).length + JSON.stringify(merged.paths).length,
      undo: () => {
        lower.paths = lowerBefore.paths ? clonePaths(lowerBefore.paths) : undefined;
        lower.vectorTree = lowerBefore.tree ? clonePaths(lowerBefore.tree) : undefined;
        this.reviveLayer(upper, null);
        this.containerOf(parentId)?.splice(index, 0, upper);
        for (const r of relinks) r.layer.texts![r.index] = r.before;
        this.activeLayerId = upper.id;
        this.renderPathLayer(lower);
        this.renderPathLayer(upper);
        this.layersChanged();
        this.contentChanged();
      },
      redo: apply,
    }, 'Merge down');
  }

  /**
   * Render a small thumbnail of one layer (GPU downscale, tiny readback) — its
   * own pixels, or with `mask` its layer mask (grayscale). The panel shows both
   * side by side on a masked layer (round 22, Photoshop's pair), so neither
   * swaps for the other with the paint target.
   * Returns straight-alpha RGBA rows ready for ImageData, or null (groups, or
   * `mask` on a layer without one).
   */
  layerThumbnail(id: string, width: number, height: number, mask = false): Uint8ClampedArray | null {
    glStep('thumbnail');
    const fbo = this.drawThumbnail(id, width, height, mask);
    if (!fbo) return null;
    const gl = this.gl;
    const float = isFloatColor(gl);
    const pixels: Uint8Array | Float32Array = float ? new Float32Array(width * height * 4) : new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    if (float) readFloat(gl, 0, 0, width, height, pixels as Float32Array);
    else gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return thumbnailPixels(pixels, float);
  }

  /**
   * layerThumbnail without the stall: the pixels go into a pixel-pack buffer
   * behind a fence and the promise resolves on a later frame (null for a
   * group, a missing mask, or a lost context). The Layers panel refreshes every
   * thumbnail after any content change; done synchronously that was one
   * pipeline drain per layer — about 350 ms after a Dry on a 30-layer 2048²
   * drawing (2026-10-10).
   */
  requestLayerThumbnail(id: string, width: number, height: number, mask = false): Promise<Uint8ClampedArray | null> {
    const fbo = this.drawThumbnail(id, width, height, mask);
    if (!fbo) return Promise.resolve(null);
    return this.readTargetAsync(fbo, width, height);
  }

  /**
   * The composited picture, downscaled on the GPU to `width`×`height` and read
   * back behind a fence (straight-alpha RGBA rows for ImageData, or null on a
   * lost context). Autosave's gallery thumbnail: it used to read the whole
   * composite back synchronously and shrink it on a 2D canvas — a second
   * freeze of ~0.2 s at 1600×1200 float, ~0.7 s at 3200×2400.
   */
  requestDocumentThumbnail(width: number, height: number, opts: { now?: boolean } = {}): Promise<Uint8ClampedArray | null> {
    if (this.contextLost || this.isDisposed) return Promise.resolve(null);
    this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, this.scratchFramebuffer, false));
    const target = this.thumbTarget(width, height);
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.compositor.drawTextureOnto(target.framebuffer, this.scratchTexture, { width, height }, 1, 'normal');
    // Hidden or leaving: the fence poll below runs on a timer, which a hidden
    // tab clamps to ~1/s — read it now instead (nobody is watching frames).
    const now = opts.now || (typeof document !== 'undefined' && document.visibilityState === 'hidden');
    return this.readTargetAsync(target.framebuffer, width, height, now);
  }

  /** Read `width`×`height` from `fbo` through a pixel-pack buffer + fence;
   *  resolves on a later tick. Falls back to a blocking read without PBOs
   *  (or when `blockingRead` asks for one). */
  private readTargetAsync(fbo: WebGLFramebuffer, width: number, height: number, blockingRead = false): Promise<Uint8ClampedArray | null> {
    const gl = this.gl;
    const float = isFloatColor(gl);
    const n = width * height * 4;
    const blocking = () => {
      const pixels = float ? new Float32Array(n) : new Uint8Array(n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      if (float) readFloat(gl, 0, 0, width, height, pixels as Float32Array);
      else gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return Promise.resolve(thumbnailPixels(pixels, float));
    };
    if (blockingRead) return blocking();
    const half = float && readsHalf(gl); // v0.253.3: a float target's own format
    const pbo = acquireBuffer(gl, n * (half ? 2 : float ? 4 : 1)); // pooled (v0.253.5)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.readPixels(0, 0, width, height, gl.RGBA, half ? gl.HALF_FLOAT : float ? gl.FLOAT : gl.UNSIGNED_BYTE, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) {
      releaseBuffer(gl, pbo);
      return blocking();
    }
    return new Promise((resolve) => {
      this.thumbPending.push({ sync, pbo, float, half, n, resolve });
      this.pollThumbnails();
    });
  }

  /** The thumbnail render target for one size, created on first use. */
  private thumbTarget(width: number, height: number): { texture: WebGLTexture; framebuffer: WebGLFramebuffer } {
    const key = `${width}x${height}`;
    let target = this.thumbTargets.get(key);
    if (!target) {
      const texture = createTexture(this.gl, width, height);
      target = { texture, framebuffer: createFramebuffer(this.gl, texture) };
      this.thumbTargets.set(key, target);
    }
    return target;
  }

  /** Thumbnail render targets, one per size (the panel uses one or two). */
  private thumbTargets = new Map<string, { texture: WebGLTexture; framebuffer: WebGLFramebuffer }>();
  private thumbPending: {
    sync: WebGLSync;
    pbo: WebGLBuffer;
    float: boolean;
    half?: boolean;
    n: number;
    resolve: (px: Uint8ClampedArray | null) => void;
  }[] = [];
  private thumbTimer: ReturnType<typeof setTimeout> | null = null;

  /** Draw a layer (or its mask) into the thumbnail target for its size. */
  private drawThumbnail(id: string, width: number, height: number, mask: boolean): WebGLFramebuffer | null {
    if (this.contextLost) return null;
    const node = this.findNode(id)?.node;
    if (!node || isGroup(node)) return null;
    const layer = node;
    if (mask && !maskSurface(layer)?.present) return null;
    const gl = this.gl;
    const target = this.thumbTarget(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Through the compositor's layer source: a tiled layer is drawn from its
    // tiles, so refreshing the layers panel never makes every layer dense.
    this.compositor.withLayerSources(() =>
      this.compositor.drawTextureOnto(target.framebuffer, this.compositor.layerSource(layer, mask), { width, height }, 1, 'normal'),
    );
    return target.framebuffer;
  }

  /** Resolve the thumbnails whose readback has landed; look again shortly. */
  private pollThumbnails(): void {
    if (this.thumbTimer !== null) return;
    this.thumbTimer = setTimeout(() => {
      this.thumbTimer = null;
      const gl = this.gl;
      this.thumbPending = this.thumbPending.filter((t) => {
        if (this.contextLost || this.isDisposed) {
          t.resolve(null);
          return false;
        }
        const st = gl.clientWaitSync(t.sync, 0, 0);
        if (st !== gl.ALREADY_SIGNALED && st !== gl.CONDITION_SATISFIED) return true;
        const pixels = t.float ? new Float32Array(t.n) : new Uint8Array(t.n);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, t.pbo);
        if (t.half) {
          const raw = new Uint16Array(t.n);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, raw);
          widenHalf(raw, pixels as Float32Array);
        } else gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteSync(t.sync);
        releaseBuffer(gl, t.pbo);
        t.resolve(thumbnailPixels(pixels, t.float));
        return false;
      });
      if (this.thumbPending.length) this.pollThumbnails();
    }, 16);
  }

  /** Drop thumbnail targets and pending reads (dispose, context loss). */
  private releaseThumbnails(deleteGl: boolean): void {
    for (const t of this.thumbPending) {
      if (deleteGl) {
        this.gl.deleteSync(t.sync);
        releaseBuffer(this.gl, t.pbo);
      }
      t.resolve(null);
    }
    this.thumbPending = [];
    if (deleteGl) {
      for (const t of this.thumbTargets.values()) {
        this.gl.deleteFramebuffer(t.framebuffer);
        this.gl.deleteTexture(t.texture);
      }
    }
    this.thumbTargets.clear();
  }

  // ── Persistence & export ──

  /** Tile save-cache: per layer, per grid key, the last-encoded tile (content
   *  hash + PNG). Autosave re-encodes only tiles whose hash changed — the
   *  incremental-save win of file tiling (decision #8). Keyed off the doc
   *  size string so a canvas resize invalidates everything. */
  private tileSaveCache = new Map<string, Map<number, TilePng>>();
  private tileSaveDims = '';
  /** Stats of the most recent tiled serialize (verification/diagnostics).
   *  `skipped`: layers left unread because nothing on them changed. */
  lastTileSaveStats = { encoded: 0, reused: 0, blank: 0, skipped: 0 };

  // ── What changed since the last autosave ──
  // Autosave used to read back and hash EVERY layer in full on every save, in
  // one main-thread block: ~0.7 s for 8 layers at 1600×1200 float, ~3 s at
  // 3200×2400, after a single short stroke (field report 2026-11-06). Now a
  // save reads only what changed. Commits that know they touched one layer in
  // one rect (stroke, smudge, wet) say so via `contentChanged(id, rect)`; every
  // other change marks everything, so an unaccounted-for edit costs a full
  // pass, never a lost tile. A full pass also runs on the first save and
  // whenever the caller asks (`serializeLayers({ full: true })`, teardown).
  /** Layers changed since the last serialize, and where (`'all'` = anywhere). */
  private saveDirty = new Map<string, Rect | 'all'>();
  /** Everything may have changed — the next serialize reads every layer. */
  private saveDirtyAll = true;
  /** Cache keys whose tile cache holds the layer's FULL tile set (built by a
   *  complete read this session), so a partial read can fill in the rest. */
  private tileCacheComplete = new Set<string>();

  private noteSaveDirty(onlyLayer?: string, rect?: Rect | null): void {
    if (!onlyLayer) {
      this.saveDirtyAll = true;
      return;
    }
    const prev = this.saveDirty.get(onlyLayer);
    if (prev === 'all' || !rect) {
      this.saveDirty.set(onlyLayer, 'all');
      return;
    }
    if (!prev) {
      this.saveDirty.set(onlyLayer, { ...rect });
      return;
    }
    const x = Math.min(prev.x, rect.x);
    const y = Math.min(prev.y, rect.y);
    const x2 = Math.max(prev.x + prev.width, rect.x + rect.width);
    const y2 = Math.max(prev.y + prev.height, rect.y + rect.height);
    this.saveDirty.set(onlyLayer, { x, y, width: x2 - x, height: y2 - y });
  }

  /** Hand the main thread back (input, frames) if this slice ran long. */
  private saveSliceStart = 0;
  /** The running save must finish, not stay smooth (a leave). See save-yield.ts. */
  private saveUrgent = false;
  private async saveYield(): Promise<void> {
    if (performance.now() - this.saveSliceStart < 8) return;
    // Hidden (or leaving): no yields — a hidden tab's timers run ~1/s, and a
    // hidden tab may be killed any moment (review N2).
    if (this.saveRushing()) return;
    await yieldToMain();
    this.saveSliceStart = performance.now();
  }

  /**
   * Encode a layer's pixels (or its mask, `mask = true`) as 256² tiles,
   * reusing cached PNGs for tiles whose content hash is unchanged since the
   * last serialize. Paint layers drop fully-transparent tiles ([] = blank);
   * masks keep EVERY tile — a missing mask tile would compose back as
   * coverage 0 (= hidden), so sparseness is unsafe there and masks win via
   * cache reuse + file dedup instead (an untouched mask is one deduped tile).
   * One full-canvas GPU readback per call (same as the old whole-layer path)
   * — the saving is in the PNG encodes, which dominate.
   */
  private async layerTiles(layer: Layer, mask = false, region: Rect | 'all' | null = 'all'): Promise<TilePng[]> {
    const { width: w, height: h } = this.doc;
    const dims = `${w}x${h}`;
    if (this.tileSaveDims !== dims) {
      this.tileSaveCache.clear();
      this.tileCacheComplete.clear();
      this.tileSaveDims = dims;
    }
    const cacheKey = mask ? `${layer.id}:mask` : layer.id;
    let cache = this.tileSaveCache.get(cacheKey);
    if (!cache) {
      cache = new Map();
      this.tileSaveCache.set(cacheKey, cache);
    }
    // A partial read (one rect, or nothing) is only valid on top of a cache
    // that already holds every other tile of this layer.
    if (region !== 'all' && !this.tileCacheComplete.has(cacheKey)) region = 'all';
    const cols = Math.ceil(w / TILE_SIZE);
    const rows = Math.ceil(h / TILE_SIZE);
    let tx0 = 0, tx1 = cols, ty0 = 0, ty1 = rows;
    if (region === null) {
      ty1 = ty0; // nothing to read: the cache is the answer
    } else if (region !== 'all') {
      tx0 = Math.max(0, Math.floor(region.x / TILE_SIZE));
      ty0 = Math.max(0, Math.floor(region.y / TILE_SIZE));
      tx1 = Math.min(cols, Math.ceil((region.x + region.width) / TILE_SIZE));
      ty1 = Math.min(rows, Math.ceil((region.y + region.height) / TILE_SIZE));
    }
    const readW = Math.max(0, Math.min(w, tx1 * TILE_SIZE) - tx0 * TILE_SIZE);
    // One strip of tile rows per readback, yielding between strips: the
    // hashing is plain JS, and a whole big layer in one go froze drawing for
    // seconds. The readback itself is queued (2026-12-11): a plain
    // readPixels waited for every stroke in flight, ~100 ms per strip.
    const strips: Rect[] = [];
    for (let ty = ty0; ty < ty1 && readW > 0; ty++) {
      strips.push({ x: tx0 * TILE_SIZE, y: ty * TILE_SIZE, width: readW, height: Math.min(TILE_SIZE, h - ty * TILE_SIZE) });
    }
    const reads = this.saveStripReader(layer, mask, strips);
    try {
      for (let si = 0; si < strips.length; si++) {
        const strip = strips[si];
        const ty = ty0 + si;
        const pixels = await reads.next(si);
        for (let tx = tx0; tx < tx1; tx++) {
          const key = packTile(tx, ty);
          const rect = {
            x: (tx - tx0) * TILE_SIZE,
            y: 0,
            width: Math.min(TILE_SIZE, w - tx * TILE_SIZE),
            height: strip.height,
          };
          const px = extractRegion(pixels, strip.width, rect);
          if (!mask && tileIsTransparent(px)) {
            cache.delete(key);
            this.lastTileSaveStats.blank++;
            await this.saveYield();
            continue;
          }
          // In slices: one 1 MB float tile hashed cold took 52 ms (2026-12-11).
          const hash = await tileHashSliced(px, () => this.saveYield());
          const hit = cache.get(key);
          if (hit && hit.hash === hash) {
            this.lastTileSaveStats.reused++;
            await this.saveYield();
            continue;
          }
          // A float drawing keeps its exact samples (review F07); masks are
          // coverage, and 8 bits hold it.
          const fmt = !mask && px instanceof Float32Array ? this.floatTileFormat() : null;
          const png = fmt
            ? await encodeFloatTile(px as Float32Array, rect.width, rect.height, fmt)
            : await canvasToBlob(pixelsToCanvas(px, rect.width, rect.height, mask), 'image/png');
          cache.set(key, fmt ? { key, hash, png, fmt } : { key, hash, png });
          this.lastTileSaveStats.encoded++;
          await this.saveYield();
        }
        await this.saveYield();
      }
    } finally {
      reads.dispose();
    }
    // A full read visited every tile (dropping the ones now blank), so from
    // here the cache is this layer's whole tile set.
    if (region === 'all') this.tileCacheComplete.add(cacheKey);
    // Row-major, as the full read always produced.
    return [...cache.values()].sort((a, b) => (a.key & 0xffff) - (b.key & 0xffff) || (a.key >>> 16) - (b.key >>> 16));
  }

  /**
   * GPU memory the drawing holds in canvas-sized textures (review F15): every
   * layer (adjustment layers too), mask and relief field, plus the fixed
   * working targets. An estimate for warnings — temporary buffers of a running
   * operation come and go on top of it.
   */
  gpuResidentBytes(): number {
    const { width: w, height: h } = this.doc;
    const color = canvasTextureBytes(w, h, this.activeColorDepth);
    const relief = canvasTextureBytes(w, h, '16-bit-float'); // RGBA16F fields
    let bytes = FIXED_CANVAS_TARGETS * color;
    // A tiled layer (4c) costs its share of the atlas, counted once below.
    const walk = (nodes: LayerNode[]) => {
      for (const n of nodes) {
        if (isGroup(n)) walk(n.children);
        else {
          const c = colorSurface(n), m = maskSurface(n);
          if (!c?.isTiled) bytes += color;
          if (m ? m.present && !m.isTiled : n.maskTexture) bytes += color;
          if (this.heightRenderer.get(n.id)) bytes += relief;
        }
      }
    };
    walk(this.doc.layers);
    return bytes + atlasFor(this.gl).bytes(color / Math.max(1, w * h));
  }

  // ── Sparse layer storage (round 42 step 4c; layer-surface.ts) ──
  // 4c-1: the machinery and these hooks only. Nothing packs a layer on its own
  // yet, so the app behaves exactly as before.

  /** Stroke undo snapshots whose pixels are still on their way (round 42 #2). */
  private pendingSnapshots: DeferredSnapshot[] = [];
  /** GPU bytes each pending snapshot's copies hold. */
  private pendingSnapshotBytes = new WeakMap<DeferredSnapshot, number>();

  /**
   * Settle pending stroke snapshots whose copies the GPU has finished: read
   * them back and build their undo data (CPU work: pixel deltas), one piece
   * per idle call (settleWhenCalm, started at each stroke's end) and never
   * mid-interaction, so a stroke in progress never pays for the previous
   * one, unless more than
   * MAX_PENDING_SNAPSHOTS are waiting: then the oldest settle at once, so GPU
   * buffers cannot pile up. True while any remain.
   */
  private settleSnapshots(idle: boolean): boolean {
    if (this.contextLost) {
      this.pendingSnapshots = [];
      return false;
    }
    let settled = false;
    const gpu = () => this.pendingSnapshots.reduce((n, s) => n + (this.pendingSnapshotBytes.get(s) ?? 0), 0);
    while (this.pendingSnapshots.length > 1 && (this.pendingSnapshots.length > MAX_PENDING_SNAPSHOTS || gpu() > MAX_PENDING_SNAPSHOT_BYTES)) {
      this.pendingSnapshots.shift()!.settle(true);
      settled = true;
    }
    if (idle && !this.interactionActive) {
      // One per idle tick: settling a big stroke (read back two large regions,
      // compute deltas) can take tens of ms, and the pen may come down any time.
      this.pendingSnapshots = this.pendingSnapshots.filter((s) => !s.settled);
      const next = this.pendingSnapshots[0];
      if (next && next.settle(false)) {
        this.pendingSnapshots.shift();
        settled = true;
      }
    }
    if (settled) this.history.rebalance();
    if (this.pendingSnapshots.length) this.scheduleIdleRelease();
    return this.pendingSnapshots.length > 0;
  }

  /** When each layer's pixels last changed (contentChanged with a layer). */
  private layerTouched = new Map<string, number>();
  /** When a change of unknown extent last touched every layer. */
  private allTouched = 0;

  /**
   * Pack layers nobody is editing into tiles (4c-2): not the active layer, no
   * interaction running, unchanged for IDLE_RELEASE_MS. A few per tick, so a
   * 50-layer drawing settles over a few seconds instead of in one hitch.
   * True while more layers remain to pack (the idle check keeps running).
   */
  private packIdleLayers(now: number): boolean {
    if (this.contextLost) {
      this.pendingPacks.clear(); // their objects went with the context
      return false;
    }
    // iPhone/iPad keep layers dense: packing frees a page texture that the
    // next stroke re-makes (renderer/gpu-profile.ts, v0.253.5).
    if (!sparseLayers.enabled || gpuProfile.holdMemory || this.interactionActive || this.wetSession) return this.pendingPacks.size > 0;
    // Packs are begun here and finished by settleWhenCalm (2026-12-11).
    this.dropStalePacks();
    const layers = flattenPaintLayers(this.doc.layers);
    if (now - this.allTouched < IDLE_RELEASE_MS) return true;
    let budget = PACKS_PER_TICK;
    let more = false;
    for (const layer of layers) {
      if (layer.id === this.activeLayerId) continue;
      if (now - (this.layerTouched.get(layer.id) ?? 0) < IDLE_RELEASE_MS) { more = true; continue; }
      for (const surface of [colorSurface(layer), maskSurface(layer)]) {
        if (!surface || surface.isTiled || !surface.present || this.pendingPacks.has(surface)) continue;
        if (budget === 0) return true;
        const pack = surface.beginPack();
        if (pack) this.pendingPacks.set(surface, { pack, layerId: layer.id, begunAt: now });
        budget--;
      }
    }
    return more || this.pendingPacks.size > 0;
  }

  /** Idle packs waiting for their occupancy read (packIdleLayers). */
  private pendingPacks = new Map<LayerSurface, { pack: PendingPack; layerId: string; begunAt: number }>();

  /** Cancel begun packs whose layer changed since (their occupancy read
   *  describes the old pixels), went away, or became the active layer. */
  private dropStalePacks(): void {
    if (!this.pendingPacks.size) return;
    const live = new Set(flattenPaintLayers(this.doc.layers).map((l) => l.id));
    for (const [surface, p] of this.pendingPacks) {
      const stale = !live.has(p.layerId) || p.layerId === this.activeLayerId
        || (this.layerTouched.get(p.layerId) ?? 0) >= p.begunAt || this.allTouched >= p.begunAt;
      if (!stale) continue;
      surface.cancelPack(p.pack);
      this.pendingPacks.delete(surface);
    }
  }

  /** Finish the begun packs whose occupancy read is done. Each is a round
   *  trip (a few bytes): call it only on a calm GPU (settleWhenCalm). */
  private finishReadyPacks(): void {
    if (!sparseLayers.enabled || this.interactionActive || this.wetSession || this.contextLost) return;
    this.dropStalePacks();
    for (const [surface, p] of this.pendingPacks) {
      if (!surface.packReady(p.pack)) continue;
      surface.finishPack(p.pack);
      this.pendingPacks.delete(surface);
    }
  }

  private calmWorkRunning = false;

  /**
   * The idle work that copies pixels out of the GPU — settling a stroke's
   * undo snapshot, finishing begun packs — once the GPU is calm (2026-12-11).
   * Made as soon as their reads were done, those copy-outs still waited for
   * every stroke in flight: 64–125 ms on a 4K 16-bit drawing.
   */
  private async settleWhenCalm(): Promise<void> {
    if (this.calmWorkRunning) return;
    this.calmWorkRunning = true;
    try {
      await waitForCalmGpu(this.gl, {
        busy: () => this.interactionActive,
        gone: () => this.contextLost || this.isDisposed,
        maxMs: IDLE_CALM_MAX_MS,
      });
      // Calm or not, settle now (unless a stroke began): a GPU that never
      // looks calm (a loaded machine's fences take longer than CALM_FENCE_MS
      // even when idle) must not let snapshots pile up to the cap, where the
      // oldest settle at once at the end of a stroke.
      if (this.contextLost || this.isDisposed || this.interactionActive) return;
      this.settleSnapshots(true);
      this.finishReadyPacks();
      // A snapshot settles in pieces, one per task (deferred-snapshot.ts):
      // keep going a frame apart until the queue is empty or a stroke begins.
      // Give up after IDLE_CALM_MAX_MS with no snapshot finished (its reads
      // not done yet); the idle tick tries again.
      let deadline = performance.now() + IDLE_CALM_MAX_MS;
      while (this.pendingSnapshots.length && performance.now() < deadline) {
        await new Promise((res) => setTimeout(res, 16));
        if (this.contextLost || this.isDisposed || this.interactionActive) return;
        const before = this.pendingSnapshots.length;
        this.settleSnapshots(true);
        if (this.pendingSnapshots.length < before) deadline = performance.now() + IDLE_CALM_MAX_MS;
      }
    } finally {
      this.calmWorkRunning = false;
    }
    if (this.pendingSnapshots.length || this.pendingPacks.size) this.scheduleIdleRelease();
  }

  /**
   * Compact layer storage on or off (Settings ▸ Documents). Off is the old
   * behaviour: nothing packs, and every packed layer is made dense now.
   */
  setCompactLayers(on: boolean): void {
    sparseLayers.enabled = on;
    if (on || this.contextLost) return;
    for (const layer of flattenPaintLayers(this.doc.layers)) {
      colorSurface(layer)?.densify();
      maskSurface(layer)?.densify();
    }
    this.options.onNeedsRender?.();
  }

  /** Pack a layer (or its mask) into tiles. False if not found or not packable. */
  packLayer(id: string, mask = false): boolean {
    const layer = this.paintLayerById(id);
    if (!layer || this.contextLost) return false;
    const surface = mask ? maskSurface(layer) : colorSurface(layer);
    return surface?.pack() ?? false;
  }

  /** How a layer's pixels are held right now. */
  layerStorage(id: string): { tiled: boolean; tiles: number; maskTiled: boolean; maskTiles: number } | null {
    const layer = this.paintLayerById(id);
    if (!layer) return null;
    const c = colorSurface(layer), m = maskSurface(layer);
    return { tiled: !!c?.isTiled, tiles: c?.tileCount ?? 0, maskTiled: !!m?.isTiled, maskTiles: m?.tileCount ?? 0 };
  }

  /** A paint layer's own pixels (no mask, filters or styles) as straight-alpha
   *  sRGB bytes, top row first, document size — Image Trace's source
   *  (v0.249.0). Null for a group or a lost context. */
  layerStraightPixels(id: string): Uint8ClampedArray | null {
    if (this.contextLost) return null;
    const layer = this.paintLayerById(id);
    if (!layer) return null;
    const px = this.readLayerRegion(layer, this.fullRect());
    return thumbnailPixels(px, px instanceof Float32Array);
  }

  /** Read a layer region (tests compare it across pack/densify). */
  debugReadLayer(id: string, rect: Rect, mask = false): Uint8Array | Float32Array | null {
    const layer = this.paintLayerById(id);
    return layer ? this.readLayerRegion(layer, rect, mask) : null;
  }

  /** A layer's off-canvas pixels (tests): its document rect and a copy of
   *  the premultiplied rows in the layer format, or null when it has none. */
  debugOverflow(id: string): { rect: Rect; pixels: Uint8Array | Float32Array } | null {
    const layer = this.paintLayerById(id);
    const ov = layer ? this.overflowOf(layer) : null;
    return ov ? { rect: { ...ov.rect }, pixels: ov.pixels.slice() } : null;
  }

  /** Make a tiled layer dense again (what any texture access does). */
  densifyLayer(id: string, mask = false): void {
    const layer = this.paintLayerById(id);
    if (!layer) return;
    (mask ? maskSurface(layer) : colorSurface(layer))?.densify();
  }

  /**
   * Bytes of canvas-sized textures allocated right now (diagnostics and the
   * GPU-memory browser test): layers, masks, relief fields, the stroke and
   * scratch textures, the taper preview and the compositor's targets. Unlike
   * `gpuResidentBytes` (a stable estimate behind the memory warning) this
   * moves as working targets are allocated on use and freed when idle.
   */
  gpuAllocatedBytes(): number {
    const { width: w, height: h } = this.doc;
    const color = canvasTextureBytes(w, h, this.activeColorDepth);
    let bytes = this.gpuResidentBytes() - FIXED_CANVAS_TARGETS * color;
    bytes += color; // stroke texture
    bytes += this.scratchTarget.bytes;
    if (this.tailPreview) bytes += color;
    return bytes + this.compositor.residentBytes();
  }

  /**
   * Free working textures nobody has used for IDLE_RELEASE_MS: the
   * compositor's optional targets and layer caches, the engine scratch, the
   * taper preview (v0.215.4). Armed by every render; checks every quarter of
   * IDLE_RELEASE_MS while anything optional is still allocated, so an idle
   * editor soon holds only the layers, the stroke texture and the stage.
   */
  private scheduleIdleRelease(): void {
    if (this.idleTimer !== null || this.isDisposed) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.contextLost || this.isDisposed) return;
      const now = performance.now();
      const packing = this.packIdleLayers(now);
      // Over the cap, the oldest snapshots settle now; the rest wait for calm.
      const snapshots = this.settleSnapshots(false);
      if (this.pendingSnapshots.length || this.pendingPacks.size) void this.settleWhenCalm();
      if (gpuProfile.holdMemory) {
        // iPhone/iPad: keep working targets once made (gpu-profile.ts).
        if (packing || snapshots) this.scheduleIdleRelease();
        return;
      }
      let pending = this.compositor.releaseIdle(now, IDLE_RELEASE_MS) || packing || snapshots;
      this.scratchTarget.releaseIfIdle(now, IDLE_RELEASE_MS);
      if (this.tailPreview && !this.activeStroke && now - this.tailPreviewUsed > IDLE_RELEASE_MS) this.dropTailPreview();
      pending = pending || this.scratchTarget.allocated || this.tailPreview !== null;
      if (pending) this.scheduleIdleRelease();
    }, IDLE_RELEASE_MS / 4); // a target goes within 1.25 × IDLE_RELEASE_MS of its last use
  }

  /** How this engine's float layers are stored: f16 for RGBA16F, f32 for
   *  RGBA32F; f32 if the format is somehow unknown (never loses precision). */
  private floatTileFormat(): FloatTileFormat {
    return floatFormatFor(this.activeColorDepth) ?? 'f32';
  }

  /** The relief version the cached relief tiles were read at, per layer. */
  private heightTilesVersion = new Map<string, number>();

  /**
   * A layer's impasto relief as 256² tiles (review F14), or undefined when it
   * has none. Like `layerTiles`, it reads back only what changed: the height
   * renderer records where each change landed, and an unchanged field reads
   * nothing. Tiles with no relief are dropped; the rest are PNGs of the R
   * channel packed 16-bit (`encodeHeightPng`), reused while their hash holds.
   */
  private async layerHeightTiles(layer: Layer): Promise<TilePng[] | undefined> {
    const cacheKey = `${layer.id}:height`;
    // Taken together, before any read: a change landing mid-save bumps the
    // version again and records its own rect for the next save.
    const version = this.heightRenderer.version(layer.id);
    const changed = this.heightRenderer.takeChanged(layer.id);
    if (version === 0 || !this.heightRenderer.get(layer.id)) {
      this.tileSaveCache.delete(cacheKey);
      this.tileCacheComplete.delete(cacheKey);
      this.heightTilesVersion.delete(layer.id);
      return undefined;
    }
    const { width: w, height: h } = this.doc;
    const dims = `${w}x${h}`;
    if (this.tileSaveDims !== dims) {
      this.tileSaveCache.clear();
      this.tileCacheComplete.clear();
      this.tileSaveDims = dims;
    }
    let cache = this.tileSaveCache.get(cacheKey);
    if (!cache) {
      cache = new Map();
      this.tileSaveCache.set(cacheKey, cache);
    }
    const complete = this.tileCacheComplete.has(cacheKey);
    let region: Rect | 'all' | null;
    if (!complete) region = 'all';
    else if (this.heightTilesVersion.get(layer.id) === version) region = null;
    else region = changed ?? 'all'; // a version change with no rect: assume anywhere
    if (region !== null) {
      const cols = Math.ceil(w / TILE_SIZE);
      const rows = Math.ceil(h / TILE_SIZE);
      let tx0 = 0, tx1 = cols, ty0 = 0, ty1 = rows;
      if (region !== 'all') {
        tx0 = Math.max(0, Math.floor(region.x / TILE_SIZE));
        ty0 = Math.max(0, Math.floor(region.y / TILE_SIZE));
        tx1 = Math.min(cols, Math.ceil((region.x + region.width) / TILE_SIZE));
        ty1 = Math.min(rows, Math.ceil((region.y + region.height) / TILE_SIZE));
      }
      const readW = Math.max(0, Math.min(w, tx1 * TILE_SIZE) - tx0 * TILE_SIZE);
      for (let ty = ty0; ty < ty1 && readW > 0; ty++) {
        const strip = { x: tx0 * TILE_SIZE, y: ty * TILE_SIZE, width: readW, height: Math.min(TILE_SIZE, h - ty * TILE_SIZE) };
        const r = this.heightRenderer.readFieldRegion(layer.id, strip);
        if (!r) return undefined; // float readback unsupported: as before, relief is not saved
        for (let tx = tx0; tx < tx1; tx++) {
          const key = packTile(tx, ty);
          const tw = Math.min(TILE_SIZE, w - tx * TILE_SIZE);
          const th = strip.height;
          const tile = new Float32Array(tw * th);
          const ox = (tx - tx0) * TILE_SIZE;
          let any = false;
          for (let y = 0; y < th; y++) {
            const row = r.subarray(y * readW + ox, y * readW + ox + tw);
            tile.set(row, y * tw);
            if (!any) for (let i = 0; i < tw; i++) if (row[i] > 0) { any = true; break; }
          }
          if (!any) {
            cache.delete(key);
            continue;
          }
          const hash = await tileHashSliced(tile, () => this.saveYield());
          if (cache.get(key)?.hash === hash) continue;
          const png = await encodeHeightPng(tile, tw, th);
          if (png) cache.set(key, { key, hash, png });
          else cache.delete(key);
          await this.saveYield();
        }
        await this.saveYield();
      }
      if (region === 'all') this.tileCacheComplete.add(cacheKey);
      this.heightTilesVersion.set(layer.id, version);
    }
    if (cache.size === 0) return undefined;
    return [...cache.values()].sort((a, b) => (a.key & 0xffff) - (b.key & 0xffff) || (a.key >>> 16) - (b.key >>> 16));
  }

  /**
   * Forget every encoded tile, so the next save re-encodes the whole drawing
   * from its pixels (v0.253.6). Called after a failed write: the cache holds
   * the tile files read back from storage at open, and re-writing those is
   * what an iPad refused for one drawing after a graphics crash (64 failed
   * autosaves, "IndexedDB write failed"; 2026-12-22), while freshly encoded
   * drawings saved fine. One full encode costs about what an open does.
   */
  forgetSaveCache(): void {
    this.tileSaveCache.clear();
    this.tileCacheComplete.clear();
    this.heightTilesVersion.clear();
  }

  /** Drop save-cache entries for layers that no longer exist. */
  private pruneTileSaveCache(): void {
    const live = new Set(flattenPaintLayers(this.doc.layers).map((l) => l.id));
    for (const id of this.tileSaveCache.keys()) {
      const owner = id.endsWith(':mask') ? id.slice(0, -5) : id.endsWith(':height') ? id.slice(0, -7) : id;
      if (!live.has(owner)) {
        this.tileSaveCache.delete(id);
        this.tileCacheComplete.delete(id);
      }
    }
    for (const id of this.heightTilesVersion.keys()) if (!live.has(id)) this.heightTilesVersion.delete(id);
  }

  /**
   * Snapshot the layer tree — pixels as non-empty 256² tiles (incremental:
   * unchanged tiles reuse their cached PNG) plus metadata — for IndexedDB
   * storage. Masks stay full-canvas PNGs.
   */
  async serializeLayers(opts: { full?: boolean; urgent?: boolean } = {}): Promise<SerializedNode[]> {
    if (!this.pixelsReadable) throw new EnginePixelsUnavailableError('serializeLayers');
    this.saveUrgent = !!opts.urgent;
    this.lastTileSaveStats = { encoded: 0, reused: 0, blank: 0, skipped: 0 };
    this.pruneTileSaveCache();
    // Take the change record now: edits landing while this save yields are
    // recorded afresh and picked up by the next save.
    const all = opts.full || this.saveDirtyAll;
    const dirty = this.saveDirty;
    this.saveDirty = new Map();
    this.saveDirtyAll = false;
    this.saveSliceStart = performance.now();
    const regionOf = (id: string): Rect | 'all' | null => (all ? 'all' : (dirty.get(id) ?? null));
    // Walk a frozen copy of the tree's shape: this loop yields, and layer ops
    // splice the live arrays (a delete mid-save skipped the layer after it).
    const snapshot = snapshotTree<LayerNode>(this.doc.layers);
    const walk = async ({ node, children: kids }: SnapNode<LayerNode>): Promise<SerializedNode> => {
      if (!isGroup(node)) return this.serializeLayer(node, regionOf(node.id));
      const children: SerializedNode[] = [];
      for (const child of kids ?? []) children.push(await walk(child));
      return {
        id: node.id,
        name: node.name,
        visible: node.visible,
        opacity: node.opacity,
        blendMode: node.blendMode,
        ...animMetaOf(node),
        ...panelMetaOf(node),
        ...labelMetaOf(node), ...psdMetaOf(node),
        styles: node.styles,
        children,
      };
    };
    try {
      const out: SerializedNode[] = [];
      for (const node of snapshot.root) out.push(await walk(node));
      // The tree changed shape while we yielded. A layer that left it may have
      // had its textures freed mid-read (merge, reload), and those read back
      // transparent — so this snapshot is not the document. Save again.
      if (!sameTree(snapshot, this.doc.layers)) throw new EngineSaveStaleError();
      return out;
    } catch (err) {
      this.saveDirtyAll = true; // this save's changes never landed — redo them all
      throw err;
    }
  }

  /**
   * Serialize the document for the native file: every paint layer cropped to its
   * non-transparent bounds (empty layers carry no pixels). The big size win over
   * serializeLayers(), which stores a full-canvas PNG per layer.
   */
  /**
   * `bakeFilters`: write each layer's smart-filtered pixels and no stack — for
   * PSD, which can't express our filters. `.happypaint` keeps the raw pixels
   * plus the stack (the default), so the filters stay editable.
   */
  /**
   * `keepStyles` (with `bakeFilters`): bake smart filters but leave layer styles
   * as recipes — PSD export writes them as live Photoshop effects (v0.196.5).
   */
  async serializeLayersForFile(opts: { bakeFilters?: boolean; keepStyles?: boolean } = {}): Promise<FileLayerData[]> {
    if (!this.pixelsReadable) throw new EnginePixelsUnavailableError('serializeLayersForFile');
    const { width: w, height: h } = this.doc;
    const walk = async (node: LayerNode): Promise<FileLayerData> => {
      if (isGroup(node)) {
        const children: FileLayerData[] = [];
        for (const c of node.children) children.push(await walk(c));
        return {
          id: node.id, name: node.name, visible: node.visible,
          opacity: node.opacity, blendMode: node.blendMode,
          // A TRACK is a group, so the animation fields ride on groups too —
          // without them a saved exposure sheet reopens as a flipbook. Panels
          // are group-only for the same structural reason.
          ...animMetaOf(node), ...panelMetaOf(node), ...labelMetaOf(node), ...psdMetaOf(node), styles: node.styles, children,
        };
      }
      const maskPng = await this.maskToBlob(node);
      const base: FileLayerData = {
        id: node.id, name: node.name, visible: node.visible, opacity: node.opacity,
        blendMode: node.blendMode, clipped: node.clipped, locked: node.locked,
        alphaLock: node.alphaLock, metallic: node.metallic, inheritAlpha: node.inheritAlpha, texts: node.texts, paths: node.paths, vectorTree: node.vectorTree,
        ...animMetaOf(node), ...labelMetaOf(node), ...lookMetaOf(node), ...psdMetaOf(node),
        adjustmentKind: node.adjustmentKind, adjustmentParams: node.adjustmentParams, filters: node.filters,
        styles: node.styles, maskPng,
        maskEnabled: node.maskEnabled,
      };
      // A PSD layer: are its pixels / mask still what was imported? (Smart
      // filters of ours change what it shows, so they count as an edit.)
      if (node.psd) {
        base.psdPixelsUnchanged = !node.filters?.length && this.psdSigMatches(node, node.psd.pixelSig);
        base.psdMaskUnchanged = hasMask(node) ? this.psdSigMatches(node, node.psd.maskSig, true) : !node.psd.maskSig;
      }
      // A fill layer exported for another app (PSD) goes out as its pixels:
      // nothing else can rebuild our gradient, and as a bare recipe it would
      // arrive as an empty layer. Its mask still travels as the layer mask.
      if (node.adjustmentKind && opts.bakeFilters && isFillKind(node.adjustmentKind)) {
        // Solid and gradient fills keep their recipe too: the PSD writer turns
        // it into a live Photoshop fill layer, with these pixels alongside for
        // readers that don't render fills (v0.193.0). A pattern goes as pixels.
        const live = node.adjustmentKind === 'solid-fill' || node.adjustmentKind === 'gradient-fill';
        const recipe = live ? {} : { adjustmentKind: undefined, adjustmentParams: undefined };
        const fill = this.renderFillPixels(node);
        const rect = fill ? contentBounds(fill, w, h) : null;
        if (!fill || !rect) return { ...base, ...recipe };
        const region = extractRegion(fill, w, rect);
        const png = await canvasToBlob(pixelsToCanvas(region, rect.width, rect.height), 'image/png');
        return { ...base, ...recipe, bbox: rect, png };
      }
      // Adjustment layers carry no pixels — persist just the recipe.
      if (node.adjustmentKind) return base;
      const baked = opts.bakeFilters ? this.readFilteredPixels(node, !opts.keepStyles) : null;
      if (baked) {
        base.filters = undefined;
        if (!opts.keepStyles) base.styles = undefined;
      }
      const pixels = baked ?? this.readLayerRegion(node, this.fullRect());
      const rect = contentBounds(pixels, w, h);
      if (!rect) return base; // empty layer — no bbox/png (mask, if any, still saved)
      const region = extractRegion(pixels, w, rect);
      const png = await canvasToBlob(pixelsToCanvas(region, rect.width, rect.height), 'image/png');
      return { ...base, bbox: rect, png };
    };
    const out: FileLayerData[] = [];
    for (const node of this.doc.layers) out.push(await walk(node));
    return out;
  }

  /** A brush or smudge stroke is drawing right now (pen down). Not modal
   *  sessions like Transform: a save waits out a stroke, not a session. */
  private get paintingNow(): boolean {
    return this.activeStroke !== null || this.smudgeState !== null;
  }

  /** The save must finish now, not smoothly (hidden or leaving page). */
  private saveRushing(): boolean {
    return saveMustRush(this.saveUrgent, typeof document === 'undefined' ? undefined : document.visibilityState);
  }

  /**
   * Read a layer's save strips in order without blocking on the GPU
   * (2026-12-11). Each strip is blitted to a private copy (from the layer's
   * texture, or from its atlas tiles when the layer is packed: 2026-12-12)
   * and queued into a pixel buffer; the next strip is queued while the caller
   * hashes the current one, and `next` copies it out once the GPU is calm.
   * A rushing save reads at once, as before.
   */
  private saveStripReader(layer: Layer, mask: boolean, strips: readonly Rect[]): {
    next(i: number): Promise<Uint8Array | Float32Array>;
    dispose(): void;
  } {
    const gl = this.gl;
    type Slot = { pixels: Uint8Array | Float32Array } | { read: PendingRead };
    const slots = new Map<number, Slot>();
    const issue = (i: number): void => {
      if (i >= strips.length || slots.has(i)) return;
      this.assertStillInDocument(layer);
      if (this.saveRushing()) {
        slots.set(i, { pixels: this.readLayerRegion(layer, strips[i], mask) });
        return;
      }
      // A packed (tiled) layer is copied out of the atlas the same way: its
      // per-tile readPixels held the page 140–190 ms a strip (2026-12-12).
      const surface = mask ? maskSurface(layer) : colorSurface(layer);
      const copy = surface?.isTiled
        ? surface.copyRegion(strips[i])
        : copyRegion(gl, mask ? layer.maskFramebuffer! : layer.framebuffer, strips[i]);
      const r = strips[i];
      const read = issueRead(gl, copy.framebuffer, { x: 0, y: 0, width: r.width, height: r.height }, isFloatColor(gl));
      freeCopy(gl, copy);
      gl.flush(); // start the copy now; waitForCalmGpu fences after it
      slots.set(i, { read });
    };
    const free = (slot: Slot): void => {
      if (!('read' in slot) || this.contextLost) return;
      freeRead(gl, slot.read);
    };
    const gone = () => (this.contextLost || this.isDisposed ? new EnginePixelsUnavailableError('serializeLayers') : null);
    return {
      next: async (i) => {
        issue(i);
        issue(i + 1); // queued while this one is waited for and hashed
        const slot = slots.get(i)!;
        if ('pixels' in slot) {
          slots.delete(i);
          return slot.pixels;
        }
        // Fetch only once the GPU has caught up (pixel-pack.ts): the copy-out
        // is a round trip that otherwise waits for every stroke in flight.
        if (!this.saveRushing()) {
          await waitForCalmGpu(gl, {
            busy: () => this.paintingNow,
            gone: () => gone() !== null || this.saveRushing(),
            maxMs: SAVE_CALM_MAX_MS,
          });
        }
        try {
          const err = gone();
          if (err) throw err;
          const pixels = fetchReadNow(gl, slot.read); // at once: see waitForCalmGpu
          // A context lost during the call reads zeros: never save those.
          const lost = gone();
          if (lost) throw lost;
          return pixels;
        } finally {
          slots.delete(i);
          free(slot);
        }
      },
      dispose: () => {
        for (const slot of slots.values()) free(slot);
        slots.clear();
      },
    };
  }

  /**
   * A save yields between strips, and a layer deleted, merged or reloaded in
   * one of those gaps has had its textures freed. Reading it then raised GL
   * errors ("glReadPixels: Invalid format and type combination") before the
   * end-of-save tree check discarded the snapshot anyway. Stop at the first
   * sign instead: the save is stale, and the caller saves again.
   */
  private assertStillInDocument(layer: Layer): void {
    if (this.findNode(layer.id)?.node !== layer) throw new EngineSaveStaleError();
  }

  private async serializeLayer(layer: Layer, region: Rect | 'all' | null = 'all'): Promise<SerializedNode> {
    this.assertStillInDocument(layer);
    if (region === null) this.lastTileSaveStats.skipped++;
    const tiles = layer.adjustmentKind ? undefined : await this.layerTiles(layer, false, region);
    const maskTiles = hasMask(layer) ? await this.layerTiles(layer, true, region) : undefined;
    const heightTiles = layer.adjustmentKind ? undefined : await this.layerHeightTiles(layer);
    return {
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      clipped: layer.clipped,
      locked: layer.locked,
      alphaLock: layer.alphaLock,
      metallic: layer.metallic,
      inheritAlpha: layer.inheritAlpha,
      ...animMetaOf(layer), ...labelMetaOf(layer), ...lookMetaOf(layer), ...psdMetaOf(layer),
      texts: layer.texts,
      paths: layer.paths,
      vectorTree: layer.vectorTree,
      adjustmentKind: layer.adjustmentKind,
      adjustmentParams: layer.adjustmentParams,
      filters: layer.filters,
      styles: layer.styles,
      tiles,
      maskTiles,
      maskEnabled: layer.maskEnabled,
      heightTiles,
      overflow: await this.overflowToStored(layer),
    };
  }

  /** Encode a layer's off-canvas pixels, once per (immutable) overflow, as
   *  256² tiles with signed grid indices (R7): PNG for an 8-bit drawing,
   *  exact float samples for a float one (review F07). No canvas bigger than
   *  one tile is made, whatever the overflow's size. */
  private overflowTileCache = new WeakMap<LayerOverflow, { tiles: StoredOverflowTile[]; fmt?: FloatTileFormat }>();
  private async overflowToStored(layer: Layer): Promise<StoredOverflow | undefined> {
    const ov = this.overflowOf(layer);
    if (!ov) return undefined;
    let enc = this.overflowTileCache.get(ov);
    if (!enc) {
      const T = OVERFLOW_TILE;
      const fmt = ov.pixels instanceof Float32Array ? this.floatTileFormat() : undefined;
      const tiles: StoredOverflowTile[] = [];
      for (const t of overflowToTiles(ov)) {
        const png = t.pixels instanceof Float32Array
          ? await encodeFloatTile(t.pixels, T, T, fmt!)
          : await canvasToBlob(pixelsToCanvas(t.pixels, T, T), 'image/png');
        tiles.push({ x: t.x, y: t.y, png });
      }
      enc = fmt ? { tiles, fmt } : { tiles };
      this.overflowTileCache.set(ov, enc);
    }
    return { rect: { ...ov.rect }, tiles: enc.tiles.map((t) => ({ ...t })), ...(enc.fmt ? { fmt: enc.fmt } : {}) };
  }

  /**
   * Serialize the document for the native file (format v7): each paint layer
   * as non-empty 256² tiles, sharing the same incremental save-cache as
   * serializeLayers. The encoder dedups identical tiles across the file by
   * their content hash. (PSD export and recordings keep the bbox form —
   * serializeLayersForFile.)
   */
  async serializeLayersTiled(): Promise<FileLayerData[]> {
    if (!this.pixelsReadable) throw new EnginePixelsUnavailableError('serializeLayersTiled');
    this.lastTileSaveStats = { encoded: 0, reused: 0, blank: 0, skipped: 0 };
    this.saveUrgent = false;
    this.saveSliceStart = performance.now();
    this.pruneTileSaveCache();
    // A layer unchanged since the last autosave is in the save cache already
    // (it is what the browser copy was built from), so it is not read back:
    // reading and hashing every float tile of a 17-layer 4961×3609 drawing
    // held the Save dialog for minutes (artist report 2026-12-24). Changes
    // still pending are read here but not consumed, so the next autosave
    // writes them too. layerTiles reads in full when its cache is incomplete.
    const pending = (id: string): Rect | 'all' | null => (this.saveDirtyAll ? 'all' : (this.saveDirty.get(id) ?? null));
    const walk = async (node: LayerNode): Promise<FileLayerData> => {
      if (isGroup(node)) {
        const children: FileLayerData[] = [];
        for (const c of node.children) children.push(await walk(c));
        return {
          id: node.id, name: node.name, visible: node.visible,
          opacity: node.opacity, blendMode: node.blendMode,
          // Same as above: the track group carries the row's identity, so it
          // has to survive the file or the timeline reopens flattened. Panels
          // ride the same branch.
          ...animMetaOf(node), ...panelMetaOf(node), ...labelMetaOf(node), ...psdMetaOf(node), styles: node.styles, children,
        };
      }
      const maskTiles = hasMask(node) ? await this.layerTiles(node, true, pending(node.id)) : undefined;
      const base: FileLayerData = {
        id: node.id, name: node.name, visible: node.visible, opacity: node.opacity,
        blendMode: node.blendMode, clipped: node.clipped, locked: node.locked,
        alphaLock: node.alphaLock, metallic: node.metallic, inheritAlpha: node.inheritAlpha, texts: node.texts, paths: node.paths, vectorTree: node.vectorTree,
        ...animMetaOf(node), ...labelMetaOf(node), ...lookMetaOf(node), ...psdMetaOf(node),
        adjustmentKind: node.adjustmentKind, adjustmentParams: node.adjustmentParams, filters: node.filters,
        styles: node.styles, maskTiles,
        maskEnabled: node.maskEnabled,
      };
      // Adjustment layers carry no pixels — persist just the recipe.
      if (node.adjustmentKind) return base;
      return {
        ...base,
        tiles: await this.layerTiles(node, false, pending(node.id)),
        // Tiled like browser storage (v0.241.34): a canvas-sized relief PNG
        // was re-read whole after any change and is past iPad image limits.
        heightTiles: await this.layerHeightTiles(node),
        overflow: await this.overflowToStored(node),
      };
    };
    const out: FileLayerData[] = [];
    for (const node of this.doc.layers) out.push(await walk(node));
    return out;
  }

  /** Full-canvas PNG of a layer's mask (grayscale coverage), or undefined. */
  private async maskToBlob(layer: Layer): Promise<Blob | undefined> {
    if (!hasMask(layer)) return undefined;
    const pixels = this.readLayerRegion(layer, this.fullRect(), true);
    return canvasToBlob(pixelsToCanvas(pixels, this.doc.width, this.doc.height, true), 'image/png');
  }

  /**
   * Flatten all visible layers to a 2D canvas (straight alpha).
   *
   * `surface` bakes in what makes the canvas look like a canvas — impasto
   * relief and the document paper's tooth — which every *image* export wants
   * (PNG/JPEG/TIFF/PPM/PSD/video) and every colour *sample* (eyedropper,
   * adjustment source) must not have. Off by default: sampling is the path
   * that breaks silently when it's wrong.
   */
  // ── Artboards (v0.228.0; engine/artboards.ts) ──
  // Document rectangles that export on their own. Kept here, not in a UI
  // store, so canvas resize, image scale and undo move them with the pixels.
  private artboards: Artboard[] = [];

  /** The document's artboards (copies). */
  artboardList(): Artboard[] {
    return this.artboards.map((b) => ({ ...b }));
  }

  private artboardsChanged(): void {
    this.options.onArtboardsChanged?.(this.artboardList());
  }

  /** Replace the artboards as one undo step (recorded for replay). */
  setArtboards(next: readonly Artboard[], label = 'Artboards'): void {
    const before = this.artboards;
    const after = sanitizeArtboards(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.record('setArtboards', { boards: after });
    this.artboards = after;
    this.history.push({
      bytes: 64 * (before.length + after.length + 1),
      undo: () => {
        this.artboards = before;
        this.artboardsChanged();
      },
      redo: () => {
        this.artboards = after;
        this.artboardsChanged();
      },
    }, label);
    this.artboardsChanged();
  }

  /**
   * Move (or, with `copy`, copy) the pixels inside `rect` by (dx, dy) on every
   * unlocked paint layer — the paint on an artboard going with it
   * (v0.228.8). Composited source-over at the destination (premultiplied, as
   * the layers are stored); with a move the source is cleared first. One
   * undo step; skipped layers (text, vector, adjustment, locked, or nothing
   * painted there) take no history. The bottom layer stays: it stands in for
   * the paper (as Canvas Size's new-area fill treats it), and moving it would
   * cut a hole in the background where the board was. Paint moves on and off
   * the canvas (v0.241.15): a board reaching past the edge carries the
   * layer's overflow there too, and paint it pushes past the edge is kept.
   */
  shiftPaintRegion(rect: Rect, dx: number, dy: number, copy = false, label = 'Move artboard'): void {
    if (this.contextLost || !this.pixelsReadable || (!dx && !dy)) return;
    dx = Math.round(dx);
    dy = Math.round(dy);
    const W = this.doc.width;
    const H = this.doc.height;
    const clip = (r: Rect): Rect | null => {
      const x0 = Math.max(0, Math.round(r.x));
      const y0 = Math.max(0, Math.round(r.y));
      const x1 = Math.min(W, Math.round(r.x + r.width));
      const y1 = Math.min(H, Math.round(r.y + r.height));
      return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
    };
    // Masks are canvas-sized with nothing kept outside: they move within the
    // canvas. Paint moves on and off it (shiftLayerRegion, v0.241.15).
    const src = clip(rect) ?? { x: 0, y: 0, width: 0, height: 0 };
    const dst = clip({ x: src.x + dx, y: src.y + dy, width: src.width, height: src.height });
    const ux0 = Math.min(src.x, dst?.x ?? src.x);
    const uy0 = Math.min(src.y, dst?.y ?? src.y);
    const ux1 = Math.max(src.x + src.width, dst ? dst.x + dst.width : 0);
    const uy1 = Math.max(src.y + src.height, dst ? dst.y + dst.height : 0);
    const U: Rect = { x: ux0, y: uy0, width: ux1 - ux0, height: uy1 - uy0 };
    const edits: { layer: Layer; before: Uint8Array | Float32Array; after: Uint8Array | Float32Array; mask?: boolean }[] = [];
    const paints: { layer: Layer; rect: Rect | null; before: Uint8Array | Float32Array | null; after: Uint8Array | Float32Array | null; ovBefore: LayerOverflow | null; ovAfter: LayerOverflow | null }[] = [];
    const paper = this.doc.layers[0];
    // A layer mask moves with the board too (v0.241.11): the board's mask
    // pixels replace the mask where it lands, and what it leaves goes back to
    // white (fully visible). Any layer kind's mask — text and vector layers'
    // content moves with the board in the canvas's own step.
    const moveMask = (n: Layer) => {
      if (!hasMask(n) || src.width <= 0) return;
      const before = this.readLayerRegion(n, U, true);
      const float = before instanceof Float32Array;
      const one = float ? 1 : 255;
      let any = false;
      for (let y = src.y; y < src.y + src.height && !any; y++) {
        for (let x = src.x; x < src.x + src.width; x++) {
          if (before[((y - U.y) * U.width + (x - U.x)) * 4] < one) { any = true; break; }
        }
      }
      if (!any) return; // all white there: nothing to carry
      const after = before.slice();
      if (!copy) {
        for (let y = src.y; y < src.y + src.height; y++) after.fill(one, ((y - U.y) * U.width + (src.x - U.x)) * 4, ((y - U.y) * U.width + (src.x - U.x + src.width)) * 4);
      }
      for (let y = src.y; y < src.y + src.height; y++) {
        const ty = y + dy;
        if (ty < U.y || ty >= U.y + U.height || ty < 0 || ty >= H) continue;
        for (let x = src.x; x < src.x + src.width; x++) {
          const tx = x + dx;
          if (tx < U.x || tx >= U.x + U.width || tx < 0 || tx >= W) continue;
          const si = ((y - U.y) * U.width + (x - U.x)) * 4;
          const di = ((ty - U.y) * U.width + (tx - U.x)) * 4;
          for (let c = 0; c < 4; c++) after[di + c] = before[si + c];
        }
      }
      edits.push({ layer: n, before, after, mask: true });
    };
    const walk = (nodes: LayerNode[]) => {
      for (const n of nodes) {
        if (isGroup(n)) { walk(n.children); continue; }
        if (n === paper || n.locked) continue;
        moveMask(n);
        if (isTextLayer(n) || isPathLayer(n) || isAdjustmentLayer(n)) continue;
        const r = shiftLayerRegion({ src: rect, dx, dy, copy, W, H, read: (q) => this.readLayerRegion(n, q), overflow: n.overflow ?? null });
        if (!r) continue;
        paints.push({ layer: n, rect: r.canvas?.rect ?? null, before: r.canvas?.before ?? null, after: r.canvas?.pixels ?? null, ovBefore: n.overflow ?? null, ovAfter: r.overflow });
      }
    };
    walk(this.doc.layers);
    if (!edits.length && !paints.length) return;
    this.record('shiftPaintRegion', { rect: { ...rect }, dx, dy, copy, label });
    const apply = (which: 'before' | 'after') => {
      const gl = this.gl;
      for (const e of edits) {
        if (e.mask) {
          // As the history's own mask writes do (history.ts).
          const px = e[which];
          gl.bindTexture(gl.TEXTURE_2D, e.layer.maskTexture!);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, U.x, U.y, U.width, U.height, gl.RGBA, px instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, px);
          gl.bindTexture(gl.TEXTURE_2D, null);
        } else this.writeLayerRegion(e.layer, U, e[which]);
        this.contentChanged(e.layer.id, U);
      }
      for (const p of paints) {
        const px = which === 'before' ? p.before : p.after;
        if (p.rect && px) this.writeLayerRegion(p.layer, p.rect, px);
        p.layer.overflow = which === 'before' ? p.ovBefore : p.ovAfter;
        if (p.rect) this.contentChanged(p.layer.id, p.rect);
        else this.contentChanged(p.layer.id);
      }
    };
    apply('after');
    this.history.push({
      bytes: edits.reduce((n, e) => n + e.before.byteLength + e.after.byteLength, 64)
        + paints.reduce((n, p) => n + (p.before?.byteLength ?? 0) + (p.after?.byteLength ?? 0) + overflowBytes(p.ovBefore) + overflowBytes(p.ovAfter), 0),
      undo: () => apply('before'),
      redo: () => apply('after'),
    }, label);
  }

  /** Restore a document's artboards (no undo step). */
  loadArtboards(stored: unknown): void {
    this.artboards = sanitizeArtboards(stored);
    this.artboardsChanged();
  }

  /** Artboards in their stored form; undefined when there are none. */
  artboardsForSave(): Artboard[] | undefined {
    return this.artboards.length ? this.artboardList() : undefined;
  }

  // ── Symbol library (v0.228.7; engine/vector/symbol-library.ts) ──
  // Each symbol's master artwork and name, kept apart from its instances so a
  // symbol outlives its last copy. Document data like the artboards.
  private symbolLib: SymbolDef[] = [];

  /** The library (deep copies). */
  symbolLibrary(): SymbolDef[] {
    return JSON.parse(JSON.stringify(this.symbolLib)) as SymbolDef[];
  }

  private symbolsChanged(): void {
    this.options.onSymbolsChanged?.(this.symbolLibrary());
  }

  /** Replace the library as one undo step (recorded for replay). */
  setSymbolLibrary(next: readonly SymbolDef[], label = 'Symbols'): void {
    const before = this.symbolLib;
    const after = sanitizeSymbolLibrary(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.record('setSymbolLibrary', { lib: after });
    this.symbolLib = after;
    this.history.push({
      bytes: JSON.stringify(after).length + JSON.stringify(before).length,
      undo: () => {
        this.symbolLib = before;
        this.symbolsChanged();
      },
      redo: () => {
        this.symbolLib = after;
        this.symbolsChanged();
      },
    }, label);
    this.symbolsChanged();
  }

  /**
   * Restore a document's library (no undo step), merged with the symbols its
   * shapes use: a drawing made before the library existed (or one whose
   * library lost an entry) gets one for every symbol it has copies of.
   */
  loadSymbols(stored: unknown): void {
    const vector: { paths?: PathSpec[] }[] = [];
    const walk = (nodes: LayerNode[]) => {
      for (const n of nodes) {
        if (isGroup(n)) walk(n.children);
        else if (n.paths?.length) vector.push({ paths: n.paths });
      }
    };
    walk(this.doc.layers);
    this.symbolLib = sanitizeSymbolLibrary(mergeLibrary(sanitizeSymbolLibrary(stored), vector));
    this.symbolsChanged();
  }

  /** The library in its stored form; undefined when empty. */
  symbolsForSave(): SymbolDef[] | undefined {
    return this.symbolLib.length ? this.symbolLibrary() : undefined;
  }

  // ── Global swatches (v0.245.0; engine/vector/global-swatches.ts) ──
  // Named colours shapes link to. Document data like the symbol library;
  // linked shapes keep their own colour, so this list never affects render.
  private swatchLib: GlobalSwatch[] = [];

  /** The global swatches (copies). */
  globalSwatches(): GlobalSwatch[] {
    return this.swatchLib.map((s) => ({ ...s, color: [...s.color] as GlobalSwatch['color'] }));
  }

  private swatchesChanged(): void {
    this.options.onSwatchesChanged?.(this.globalSwatches());
  }

  /** Replace the list as one undo step (recorded for replay). Recolouring
   *  the linked shapes is the caller's, in the same `batchHistory`. */
  setGlobalSwatches(next: readonly GlobalSwatch[], label = 'Swatches'): void {
    const before = this.swatchLib;
    const after = sanitizeSwatches(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.record('setGlobalSwatches', { lib: after });
    this.swatchLib = after;
    this.history.push({
      bytes: JSON.stringify(after).length + JSON.stringify(before).length,
      undo: () => {
        this.swatchLib = before;
        this.swatchesChanged();
      },
      redo: () => {
        this.swatchLib = after;
        this.swatchesChanged();
      },
    }, label);
    this.swatchesChanged();
  }

  /** Restore a document's swatches (no undo step). */
  loadSwatches(stored: unknown): void {
    this.swatchLib = sanitizeSwatches(stored);
    this.swatchesChanged();
  }

  /** The swatches in their stored form; undefined when there are none. */
  swatchesForSave(): GlobalSwatch[] | undefined {
    return this.swatchLib.length ? this.globalSwatches() : undefined;
  }

  // ── Art, scatter and pattern brushes (v0.265.0; engine/vector/art-brush.ts) ──
  // The drawing's own brushes, for picking. A stroke that uses one keeps its
  // own copy, so this list never affects how anything draws.
  private artLib: StrokeArt[] = [];

  /** The drawing's brushes (copies). */
  artBrushes(): StrokeArt[] {
    return JSON.parse(JSON.stringify(this.artLib)) as StrokeArt[];
  }

  private artBrushesChanged(): void {
    this.options.onArtBrushesChanged?.(this.artBrushes());
  }

  /** Replace the list as one undo step (recorded for replay). */
  setArtBrushes(next: readonly StrokeArt[], label = 'Brushes'): void {
    const before = this.artLib;
    const after = sanitizeArtList(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.record('setArtBrushes', { lib: after });
    this.artLib = after;
    this.history.push({
      bytes: JSON.stringify(after).length + JSON.stringify(before).length,
      undo: () => {
        this.artLib = before;
        this.artBrushesChanged();
      },
      redo: () => {
        this.artLib = after;
        this.artBrushesChanged();
      },
    }, label);
    this.artBrushesChanged();
  }

  /** Restore a document's brushes (no undo step). */
  loadArtBrushes(stored: unknown): void {
    this.artLib = sanitizeArtList(stored);
    this.artBrushesChanged();
  }

  /** The brushes in their stored form; undefined when there are none. */
  artBrushesForSave(): StrokeArt[] | undefined {
    return this.artLib.length ? this.artBrushes() : undefined;
  }

  // ── Fill patterns (v0.266.0; engine/vector/pattern-fill.ts) ──
  // The drawing's own patterns, for picking. A fill that uses one keeps its
  // own copy, so this list never affects how anything draws.
  private patternLib: PatternDef[] = [];

  /** The drawing's patterns (copies). */
  fillPatterns(): PatternDef[] {
    return JSON.parse(JSON.stringify(this.patternLib)) as PatternDef[];
  }

  private fillPatternsChanged(): void {
    this.options.onFillPatternsChanged?.(this.fillPatterns());
  }

  /** Replace the list as one undo step (recorded for replay). */
  setFillPatterns(next: readonly PatternDef[], label = 'Patterns'): void {
    const before = this.patternLib;
    const after = sanitizePatternList(next);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.record('setFillPatterns', { lib: after });
    this.patternLib = after;
    this.history.push({
      bytes: JSON.stringify(after).length + JSON.stringify(before).length,
      undo: () => {
        this.patternLib = before;
        this.fillPatternsChanged();
      },
      redo: () => {
        this.patternLib = after;
        this.fillPatternsChanged();
      },
    }, label);
    this.fillPatternsChanged();
  }

  /** Restore a document's patterns (no undo step). */
  loadFillPatterns(stored: unknown): void {
    this.patternLib = sanitizePatternList(stored);
    this.fillPatternsChanged();
  }

  /** The patterns in their stored form; undefined when there are none. */
  fillPatternsForSave(): PatternDef[] | undefined {
    return this.patternLib.length ? this.fillPatterns() : undefined;
  }

  // ── Saved selections (v0.194.0; Photoshop's Select › Save / Load Selection) ──
  // Named binary masks kept with the document. `rle` caches the stored form
  // (cleared when a canvas change rewrites the mask).
  private savedSelections: { id: string; name: string; mask: Uint8Array; rle?: string }[] = [];

  /** Names and ids, in save order (the UI list). */
  savedSelectionList(): { id: string; name: string }[] {
    return this.savedSelections.map(({ id, name }) => ({ id, name }));
  }

  private savedSelectionsChanged(): void {
    this.options.onSavedSelectionsChanged?.(this.savedSelectionList());
  }

  /**
   * Save the current selection under `name`. 'none' without a selection,
   * 'too-detailed' when it can't be stored compactly. One undo step.
   */
  saveSelection(name: string): 'ok' | 'none' | 'too-detailed' {
    if (!this.selectionBase || !maskHasContent(this.selectionBase)) return 'none';
    const rle = encodeMaskRle(this.selectionBase);
    if (rle === null) return 'too-detailed';
    const entry = { id: `sel-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, mask: this.selectionBase.slice(), rle };
    this.savedSelections = [...this.savedSelections, entry];
    this.history.push({
      bytes: entry.mask.byteLength,
      undo: () => {
        this.savedSelections = this.savedSelections.filter((s) => s.id !== entry.id);
        this.savedSelectionsChanged();
      },
      redo: () => {
        this.savedSelections = [...this.savedSelections, entry];
        this.savedSelectionsChanged();
      },
    }, 'Save selection');
    this.savedSelectionsChanged();
    return 'ok';
  }

  /** Delete a saved selection. One undo step. */
  deleteSavedSelection(id: string): void {
    const idx = this.savedSelections.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const entry = this.savedSelections[idx];
    this.savedSelections = this.savedSelections.filter((s) => s.id !== id);
    this.history.push({
      bytes: 64,
      undo: () => {
        const list = [...this.savedSelections];
        list.splice(Math.min(idx, list.length), 0, entry);
        this.savedSelections = list;
        this.savedSelectionsChanged();
      },
      redo: () => {
        this.savedSelections = this.savedSelections.filter((s) => s.id !== id);
        this.savedSelectionsChanged();
      },
    }, 'Delete saved selection');
    this.savedSelectionsChanged();
  }

  /** Load a saved selection, combined with the current one by `mode` (the
   *  selection strip's New / Add / Subtract / Intersect). One undo step. */
  loadSelection(id: string, mode: SelMode = 'replace'): boolean {
    const entry = this.savedSelections.find((s) => s.id === id);
    if (!entry || this.contextLost) return false;
    if (!entry.rle) entry.rle = encodeMaskRle(entry.mask) ?? undefined;
    return this.applySelectionRegion(entry.mask, mode, entry.rle);
  }

  /** Combine `region` (coverage, doc-sized) with the selection by `mode` and
   *  commit it as one undo step. Recorded with its run lengths so a replay
   *  doesn't depend on the saved list. */
  private applySelectionRegion(region: Uint8Array, mode: SelMode, rle?: string): boolean {
    const { width: w, height: h } = this.doc;
    if (region.length !== w * h) return false;
    const mask = combineCoverage(this.selectionBase, region, mode);
    const code = rle ?? encodeMaskRle(region);
    if (code) this.record('loadSelection', { rle: code, mode });
    const before = this.snapshotMask();
    if (maskHasContent(mask)) {
      this.selectionBase = mask;
      this.selectionWorking = null;
      this.uploadSelectionMask(mask, true);
      this.options.onSelectionChanged?.(true);
    } else {
      this.selectionBase = null;
      this.selectionWorking = null;
      this.options.onSelectionChanged?.(false);
    }
    this.pushSelectionHistory(before, this.snapshotMask(), 'Select');
    this.options.onNeedsRender?.();
    return true;
  }

  /** Saved selections in their stored form (document metadata). */
  savedSelectionsForSave(): StoredSavedSelection[] | undefined {
    if (this.savedSelections.length === 0) return undefined;
    const { width: w, height: h } = this.doc;
    const out: StoredSavedSelection[] = [];
    for (const s of this.savedSelections) {
      if (!s.rle) s.rle = encodeMaskRle(s.mask) ?? undefined;
      if (s.rle) out.push({ id: s.id, name: s.name, w, h, rle: s.rle });
    }
    return out;
  }

  /** Restore saved selections from a document (no undo step). Entries saved
   *  at another canvas size are skipped rather than misplaced. */
  setSavedSelections(stored: readonly StoredSavedSelection[] | undefined): void {
    const { width: w, height: h } = this.doc;
    this.savedSelections = [];
    for (const s of stored ?? []) {
      if (s.w !== w || s.h !== h) continue;
      const mask = decodeMaskRle(s.rle, w, h);
      if (mask) this.savedSelections.push({ id: s.id, name: s.name, mask, rle: s.rle });
    }
    this.savedSelectionsChanged();
  }

  /** The visible picture as raw pixels in the layer pixel format (premultiplied,
   *  doc orientation) — what the wand's "Sample all layers" matches against. */
  private readCompositePixels(surface = false): Uint8Array | Float32Array {
    this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, this.scratchFramebuffer, surface));
    return this.readFramebuffer(this.scratchFramebuffer, this.doc.width, this.doc.height);
  }

  compositeToCanvas(opts?: { surface?: boolean }): HTMLCanvasElement | null {
    if (this.contextLost) return null;
    this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, this.scratchFramebuffer, opts?.surface ?? false));
    const gl = this.gl;
    const n = this.doc.width * this.doc.height * 4;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scratchFramebuffer);
    let pixels: Uint8Array | Float32Array;
    if (isFloatColor(gl)) {
      pixels = new Float32Array(n);
      readFloat(gl, 0, 0, this.doc.width, this.doc.height, pixels);
    } else {
      pixels = new Uint8Array(n);
      gl.readPixels(0, 0, this.doc.width, this.doc.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return pixelsToCanvas(pixels, this.doc.width, this.doc.height);
  }

  /**
   * Capture a 128×128 coverage mask from the active layer to use as a custom
   * brush tip ("Capture brush"). Region = the current selection's bounds if any,
   * else the layer's content bbox. Coverage = alpha·(1−luminance) — dark marks
   * opaque, white/empty transparent — or alpha·luminance when `invert`. The
   * content is fit (aspect-preserved, centred) into the square. Returns null when
   * there's nothing to capture.
   */
  captureBrushTip(invert = false): { size: number; data: Uint8Array } | null {
    if (this.contextLost) return null;
    const layer = this.activeLayer();
    if (!layer) return null;

    const sel = this.selectionWorking ?? this.selectionBase;
    const region = sel
      ? this.maskBoundsRect(sel)
      : this.nonEmptyBounds(this.readLayerRegion(layer, this.fullRect()));
    const px = this.readLayerRegion(layer, region);
    const rw = region.width;
    const rh = region.height;

    // Per-pixel coverage from the premultiplied layer pixels (un-premultiply,
    // then dark = opaque). The shared util finds the bbox and fits it to 128².
    const cov = new Uint8Array(rw * rh);
    const aScale = px instanceof Float32Array ? 1 : 1 / 255; // float a is already 0..1
    for (let i = 0; i < rw * rh; i++) {
      const a = px[i * 4 + 3];
      if (a > 0) {
        const k = 1 / a; // un-premultiply (channel/alpha → 0..1 straight, any type)
        const r = px[i * 4] * k;
        const g = px[i * 4 + 1] * k;
        const b = px[i * 4 + 2] * k;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const a01 = a * aScale;
        cov[i] = Math.round((invert ? a01 * lum : a01 * (1 - lum)) * 255);
      }
    }
    const data = coverageToTipMask(cov, rw, rh);
    return data ? { size: TIP_SIZE, data } : null;
  }

  /**
   * Write stored float tiles (review F07) into a layer's texture at their grid
   * positions, rows as the GPU read them. On a device without float textures
   * the samples become the nearest premultiplied sRGB bytes.
   */
  private uploadFloatTiles(layer: Layer, tiles: NonNullable<InitialNode['floatTiles']>): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    // Raw samples: no flip, no premultiply (they are premultiplied already).
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const t of tiles) {
      const rect = tileKeyToRect(t.key, this.doc.width, this.doc.height);
      if (rect) this.writeFloatTile(t.pixels, rect.x, rect.y, rect.width, rect.height, false);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * One saved float tile (`w × h`, RGBA, premultiplied) into the bound
   * TEXTURE_2D at `(x, y)`, in the context's colour format: half bits as they
   * are, else widened to float, else the nearest 8-bit sRGB. False if the
   * tile's size does not match. `setStore`: set the unpack state around it
   * (callers writing many tiles set it once instead).
   */
  private writeFloatTile(pixels: Float32Array | Uint16Array, x: number, y: number, w: number, h: number, setStore = true): boolean {
    if (pixels.length !== w * h * 4) return false;
    const gl = this.gl;
    const float = isFloatColor(gl);
    const half = colorFormatOf(gl).type === gl.HALF_FLOAT;
    if (setStore) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    }
    if (float && half && pixels instanceof Uint16Array) {
      // Half bits into a half texture: exact, and no widened copy.
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.HALF_FLOAT, pixels);
    } else if (float) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.FLOAT, halvesToFloat(pixels));
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, floatToPremul8(pixels, linearToSrgb));
    }
    if (setStore) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return true;
  }

  /** Replace the default layers with the saved tree (constructor path). */
  /** Rebuild an overflow from what was saved: one image of the whole rect
   *  (files up to v0.241.28) or its 256² tiles (R7). Each image is uploaded
   *  exactly as layer pixels are (premultiply, linearize for float docs) and
   *  read back in the layer format; the result is re-trimmed against this
   *  canvas so the no-overlap invariant holds even for a hand-edited file. */
  private decodeOverflow(saved: NonNullable<InitialNode['overflow']>): LayerOverflow | null {
    const gl = this.gl;
    const { rect } = saved;
    if (!(rect.width > 0 && rect.height > 0)) return null;
    const float = isFloatColor(gl);
    let px: OverflowPixels | null;
    let region: Rect = rect;
    if (saved.tiles) {
      // Bounded by the GPU side, as every overflow is (clampRenderRect).
      const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      if (rect.width > maxTex || rect.height > maxTex) return null;
      const T = OVERFLOW_TILE;
      const pieces: Array<{ x: number; y: number; pixels: OverflowPixels }> = [];
      for (const t of saved.tiles) {
        const p = this.decodeOverflowImage(T, T, t);
        t.bitmap?.close?.(); // uploaded and read back: free it now, not at GC
        if (p) pieces.push({ x: t.x, y: t.y, pixels: p });
      }
      // Only the part of `rect` the tiles cover can hold pixels: a file that
      // claims a vast rect around one tile allocates no more than that tile.
      const cover = pieces.reduce<Rect | null>((u, t) => unionRects(u, { x: t.x * T, y: t.y * T, width: T, height: T }), null);
      const x0 = Math.max(rect.x, cover?.x ?? 0), y0 = Math.max(rect.y, cover?.y ?? 0);
      const x1 = cover ? Math.min(rect.x + rect.width, cover.x + cover.width) : x0;
      const y1 = cover ? Math.min(rect.y + rect.height, cover.y + cover.height) : y0;
      if (x1 <= x0 || y1 <= y0) return null;
      region = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      px = tilesToOverflowPixels(region, pieces, float);
    } else {
      px = this.decodeOverflowImage(rect.width, rect.height, saved);
    }
    if (!px) return null;
    const ov = overflowFromRegion(px, region, this.doc.width, this.doc.height);
    const r = ov?.rect;
    // Prime the save cache only when saving would write back exactly these
    // tiles: same rect after re-trim, and the stored format is this device's.
    if (ov && saved.stored && Boolean(saved.fmt) === float && r && r.x === rect.x && r.y === rect.y && r.width === rect.width && r.height === rect.height) {
      this.overflowTileCache.set(ov, saved.fmt ? { tiles: saved.stored, fmt: saved.fmt } : { tiles: saved.stored });
    }
    return ov;
  }

  /** One saved overflow image (`w×h`) in the layer format, or null. Exact
   *  float samples (review F07) are already in the layer format on a float
   *  device; an 8-bit one gets the nearest premultiplied sRGB bytes. A PNG
   *  goes through the GPU like a layer upload. */
  private decodeOverflowImage(w: number, h: number, src: { bitmap?: ImageBitmap; pixels?: Float32Array | Uint16Array }): OverflowPixels | null {
    const gl = this.gl;
    if (src.pixels) {
      if (src.pixels.length !== w * h * 4) return null;
      return isFloatColor(gl) ? halvesToFloat(src.pixels) : floatToPremul8(src.pixels, linearToSrgb);
    }
    const bitmap = src.bitmap;
    if (!bitmap || bitmap.width !== w || bitmap.height !== h) return null;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (w > maxTex || h > maxTex) return null;
    const tex = createTexture(gl, w, h);
    const fbo = createFramebuffer(gl, tex);
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, bitmap);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.compositor.linearizeUpload(fbo, w, h);
      return this.readFramebuffer(fbo, w, h);
    } finally {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
  }

  private restoreLayers(saved: InitialNode[]): void {
    const gl = this.gl;
    // iPhone/iPad keep loaded layers dense when they fit (gpu-profile.ts):
    // packing each one as it loads freed its page texture, and the first
    // frame re-made it — a full page freed and allocated per layer on open.
    const countLayers = (ns: InitialNode[]): number => ns.reduce((n, x) => n + (x.children ? countLayers(x.children) : 1), 0);
    const f = colorFormatOf(gl).internalFormat;
    const denseBytes = countLayers(saved) * this.doc.width * this.doc.height * (f === gl.RGBA32F ? 16 : f === gl.RGBA16F ? 8 : 4);
    const packOnLoad = sparseLayers.enabled && !(gpuProfile.holdMemory && denseBytes <= HOLD_DENSE_BYTES);
    for (const layer of flattenPaintLayers(this.doc.layers)) destroyLayer(gl, layer);
    // New pixels under the same ids: no cached tile set can be trusted whole
    // (a layer loaded empty keeps its old cache), so the next save reads all.
    this.tileCacheComplete.clear();
    this.saveDirty.clear();
    this.saveDirtyAll = true;
    const buildLayer = (s: InitialNode): Layer => {
      const layer = createLayer(gl, this.doc.width, this.doc.height, s.name, undefined, s.id);
      layer.visible = s.visible;
      layer.opacity = s.opacity;
      layer.blendMode = s.blendMode;
      layer.clipped = s.clipped ?? false;
      layer.locked = s.locked ?? false;
      layer.alphaLock = s.alphaLock ?? false;
      layer.metallic = s.metallic;
      layer.inheritAlpha = s.inheritAlpha ?? false;
      layer.colorLabel = s.colorLabel;
      Object.assign(layer, lookMetaOf(s));
      if (s.psd) layer.psd = { ...s.psd };
      layer.holdFrames = s.holdFrames;
      layer.animStart = s.animStart;
      layer.animRole = s.animRole;
      layer.animMotion = sanitizeMotion(s.animMotion);
      const texts = normalizeTexts(s);
      if (texts) layer.texts = texts;
      // Any paths list, even an empty one: an empty vector layer stays one.
      if (Array.isArray(s.paths)) {
        // Groups over the shapes (v0.233.0); every shape gets an id, and the
        // list is kept in the tree's order.
        const r = reconcileTree(Array.isArray(s.vectorTree) ? s.vectorTree : undefined, s.paths);
        const clean = sanitizeShapeMotions(r);
        layer.paths = clean.paths;
        layer.vectorTree = clean.tree;
      }
      if (s.adjustmentKind) {
        layer.adjustmentKind = s.adjustmentKind;
        layer.adjustmentParams = s.adjustmentParams ?? defaultParams(s.adjustmentKind);
      }
      if (s.filters && s.filters.length > 0) layer.filters = s.filters;
      if (s.styles && !s.adjustmentKind) layer.styles = sanitizeStyles(s.styles);
      if (s.tilePrime && s.tilePrime.length > 0) {
        // The loaded pixels came from exactly these tiles — prime the save
        // cache so the first autosave after open re-encodes nothing.
        this.tileSaveCache.set(layer.id, new Map(s.tilePrime.map((t) => [t.key, t])));
        this.tileSaveDims = `${this.doc.width}x${this.doc.height}`;
      }
      if (s.maskTilePrime && s.maskTilePrime.length > 0) {
        this.tileSaveCache.set(`${layer.id}:mask`, new Map(s.maskTilePrime.map((t) => [t.key, t])));
        this.tileSaveDims = `${this.doc.width}x${this.doc.height}`;
      }
      if (s.bitmap) {
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, s.bitmap);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.bindTexture(gl.TEXTURE_2D, null);
        // Saved pixels are 8-bit sRGB PNG; scene-linear docs decode to linear.
        this.compositor.linearizeUpload(layer.framebuffer, this.doc.width, this.doc.height);
      }
      if (s.bitmapTiles && s.bitmapTiles.length > 0) {
        // The same upload, tile by tile (v0.215.11): identical pixels, no
        // full-canvas image. Untouched areas stay the new layer's transparent.
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        for (const t of s.bitmapTiles) {
          const r = tileKeyToRect(t.key, this.doc.width, this.doc.height);
          if (r) gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x, r.y, gl.RGBA, colorFormatOf(gl).type, t.bitmap);
        }
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.bindTexture(gl.TEXTURE_2D, null);
        this.compositor.linearizeUpload(layer.framebuffer, this.doc.width, this.doc.height);
      }
      // After the linearize, which must not touch them: these are already
      // exactly what the texture holds.
      // Straight into the tile atlas when nothing below needs the layer
      // dense (v0.267.1): no full-size texture made and deleted per layer.
      const direct = packOnLoad && !!s.floatTiles?.length && !s.bitmap && !s.bitmapTiles?.length && !s.heightField && !s.psd
        && !!colorSurface(layer)?.fillTiles(this.doc.width, this.doc.height, s.floatTiles, (t, x, y, w, h) => this.writeFloatTile(t.pixels, x, y, w, h));
      if (!direct && s.floatTiles && s.floatTiles.length > 0) this.uploadFloatTiles(layer, s.floatTiles);
      if (s.maskBitmap) {
        // The mask is a coverage map (grayscale), not colour — upload raw, no
        // premultiply / linearize (its red channel is sampled directly).
        const tex = createTexture(gl, this.doc.width, this.doc.height);
        const fbo = createFramebuffer(gl, tex);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, s.maskBitmap);
        gl.bindTexture(gl.TEXTURE_2D, null);
        layer.maskTexture = tex;
        layer.maskFramebuffer = fbo;
        // A mask the artist switched OFF must come back off; absent = on.
        layer.maskEnabled = s.maskEnabled;
      } else if (s.maskBitmapTiles && s.maskBitmapTiles.length > 0) {
        // Per tile (v0.215.11); a stored mask keeps every tile, so this covers it.
        const tex = createTexture(gl, this.doc.width, this.doc.height);
        const fbo = createFramebuffer(gl, tex);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        for (const t of s.maskBitmapTiles) {
          const r = tileKeyToRect(t.key, this.doc.width, this.doc.height);
          if (r) gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x, r.y, gl.RGBA, colorFormatOf(gl).type, t.bitmap);
        }
        gl.bindTexture(gl.TEXTURE_2D, null);
        layer.maskTexture = tex;
        layer.maskFramebuffer = fbo;
        layer.maskEnabled = s.maskEnabled;
      }
      if (s.overflow && !layer.adjustmentKind && !isTextLayer(layer) && !isPathLayer(layer)) {
        layer.overflow = this.decodeOverflow(s.overflow);
      }
      if (s.heightField && s.heightField.length >= this.doc.width * this.doc.height) {
        // Restore the impasto relief so thick-paint lighting survives reload.
        this.heightRenderer.uploadField(layer.id, this.doc.width, this.doc.height, s.heightField);
        this.heightRenderer.trimToPaint(layer.id, layer.texture);
      }
      // A PSD layer's first load: remember its pixels, so export can tell an
      // untouched layer (written back as it came) from an edited one.
      if (layer.psd && !layer.psd.pixelSig) layer.psd.pixelSig = this.psdSig(layer);
      if (layer.psd && layer.psd.mappedSig === undefined) layer.psd.mappedSig = mappedSigOf(layer);
      if (layer.psd && hasMask(layer) && !layer.psd.maskSig) layer.psd.maskSig = this.psdSig(layer, true);
      // Pack as it loads (4c-3): one layer is dense at a time, so opening a
      // 50-layer drawing never holds every layer at full size. Last, after
      // everything above that reads the dense texture. The layer painted next
      // becomes dense again on first touch.
      if (packOnLoad) {
        colorSurface(layer)?.pack();
        maskSurface(layer)?.pack();
      }
      return layer;
    };
    const buildNode = (s: InitialNode): LayerNode => {
      if (!s.children) return buildLayer(s);
      const group = createGroup(s.name, s.id);
      if (s.styles) group.styles = sanitizeStyles(s.styles);
      group.visible = s.visible;
      group.opacity = s.opacity;
      group.blendMode = s.blendMode;
      group.holdFrames = s.holdFrames;
      group.animTrack = s.animTrack;
      group.animStart = s.animStart;
      group.animRole = s.animRole;
      group.animMotion = sanitizeMotion(s.animMotion);
      group.panel = s.panel;
      group.colorLabel = s.colorLabel;
      group.collapsed = s.collapsed;
      if (s.psd) group.psd = { ...s.psd };
      if (group.psd && group.psd.mappedSig === undefined) group.psd.mappedSig = mappedSigOf(group);
      group.children = s.children.map(buildNode); // groups nest
      return group;
    };
    this.doc.layers = saved.map(buildNode);
    const flat = flattenPaintLayers(this.doc.layers);
    this.activeLayerId = flat[flat.length - 1]?.id ?? null;
  }

  /**
   * Replace the live document's layers at runtime (replay: load a recording's
   * start state, then restore the user's work). Clears history and any
   * in-progress interaction. `activeId` sets the active layer if given.
   */
  loadLayers(saved: InitialNode[], activeId?: string | null): void {
    if (this.contextLost) return;
    this.activeStroke = null;
    this.restoreLayers(saved);
    if (activeId && this.findNode(activeId)) this.activeLayerId = activeId;
    this.history.clear();
    this.historyChanged();
    this.layersChanged();
    this.contentChanged();
    this.options.onNeedsRender?.();
  }

  // ── Layer op internals ──

  /** Resolve the active node as a paint layer (null if a group is active). */
  private activeLayer(): Layer | null {
    const node = this.findNode(this.activeLayerId)?.node;
    return node && !isGroup(node) ? node : null;
  }

  private paintLayerById(id: string): Layer | null {
    const node = this.findNode(id)?.node;
    return node && !isGroup(node) ? node : null;
  }

  /** Locate a node anywhere in the tree. Groups nest, so this recurses. */
  private findNode(id: string | null): NodeLoc | null {
    if (!id) return null;
    const walk = (container: LayerNode[], parent: LayerGroup | null): NodeLoc | null => {
      for (let i = 0; i < container.length; i++) {
        const node = container[i];
        if (node.id === id) return { node, container, index: i, parent };
        if (isGroup(node)) {
          const hit = walk(node.children, node);
          if (hit) return hit;
        }
      }
      return null;
    };
    return walk(this.doc.layers, null);
  }

  /** Container array for a parent id (null = top level); any depth. */
  private containerOf(parentId: string | null): LayerNode[] | null {
    if (!parentId) return this.doc.layers;
    const g = this.findNode(parentId)?.node;
    return g && isGroup(g) ? g.children : null;
  }

  /** Every group in the tree, outermost first. */
  private allGroups(nodes: LayerNode[] = this.doc.layers): LayerGroup[] {
    const out: LayerGroup[] = [];
    for (const n of nodes) {
      if (!isGroup(n)) continue;
      out.push(n);
      out.push(...this.allGroups(n.children));
    }
    return out;
  }

  /**
   * True ⇒ `destParentId` is the node itself or sits inside it. The cycle guard
   * for every move: dropping a group into its own subtree would detach that
   * whole branch from the document and leak its textures.
   */
  private isSelfOrDescendant(id: string, destParentId: string | null): boolean {
    if (!destParentId) return false; // the top level is inside nothing
    const loc = this.findNode(id);
    return !!loc && nodeContains(loc.node, destParentId);
  }

  private removeNode(id: string): void {
    const loc = this.findNode(id);
    if (!loc) return;
    loc.container.splice(loc.index, 1);
    this.fixActiveLayer();
    this.layersChanged();
  }

  /** If the active node vanished, fall back to the top-most paint layer. */
  private fixActiveLayer(): void {
    if (this.findNode(this.activeLayerId)) return;
    const flat = flattenPaintLayers(this.doc.layers);
    this.activeLayerId = flat[flat.length - 1]?.id ?? null;
  }

  /**
   * Give a (previously destroyed) layer fresh GPU resources — into the SAME
   * object so older history entries holding it stay valid.
   */
  private reviveLayer(
    layer: Layer,
    pixels: Uint8Array | Float32Array | null,
    maskPixels: Uint8Array | Float32Array | null = null,
  ): void {
    const fresh = createLayer(this.gl, this.doc.width, this.doc.height, layer.name);
    layer.texture = fresh.texture;
    layer.framebuffer = fresh.framebuffer;
    if (pixels) this.writeLayerRegion(layer, this.fullRect(), pixels);
    // `destroyLayer` frees the mask as well but leaves the handles on the node,
    // so a revived layer was pointing at a *deleted* texture: WebGL logs
    // INVALID_OPERATION on every bind and samples it as black, i.e. a mask that
    // hides everything, so the layer came back invisible. Clear the handles
    // unconditionally — a caller with no snapshot then gets a layer with no
    // mask, which is wrong but harmless, rather than a dangling one — and
    // rebuild for real when the caller kept the pixels. `maskActive` /
    // `maskEnabled` are plain fields and survive on their own.
    layer.maskTexture = undefined;
    layer.maskFramebuffer = undefined;
    if (maskPixels) this.materializeMask(layer, maskPixels);
  }

  /** Mask pixels of a layer that is about to be destroyed, or null if it has no
   *  mask — the companion snapshot to `reviveLayer`'s third argument. (Distinct
   *  from `snapshotMask`, which snapshots the *selection* mask.) */
  private snapshotLayerMask(layer: Layer): Uint8Array | Float32Array | null {
    return hasMask(layer) ? this.readLayerRegion(layer, this.fullRect(), true) : null;
  }

  /** Shallow snapshot of the tree shape (node refs, not pixels). Walks the
   *  whole tree, not just the top level: a nested group's children array is as
   *  much of the shape as a top-level one's. */
  private captureStructure(): {
    top: LayerNode[];
    groups: Array<{ group: LayerGroup; children: LayerNode[] }>;
    activeId: string | null;
  } {
    return {
      top: [...this.doc.layers],
      groups: this.allGroups().map((g) => ({ group: g, children: [...g.children] })),
      activeId: this.activeLayerId,
    };
  }

  private restoreStructure(s: ReturnType<PaintEngine['captureStructure']>): void {
    this.doc.layers = [...s.top];
    for (const { group, children } of s.groups) group.children = [...children];
    this.activeLayerId = s.activeId;
    this.syncPanelBorders();
    this.layersChanged();
  }

  /** Every node name in the tree, groups and layers, at any depth. */
  private *allNodeNames(nodes: LayerNode[] = this.doc.layers): Generator<string> {
    for (const n of nodes) {
      yield n.name;
      if (isGroup(n)) yield* this.allNodeNames(n.children);
    }
  }

  /** One past the highest "Layer N" in the drawing (layer-names.ts). */
  private nextLayerName(): string {
    return nextNumberedName('Layer', this.allNodeNames());
  }

  private nextGroupName(): string {
    return nextNumberedName('Group', this.allNodeNames());
  }

  private fullRect(): Rect {
    return { x: 0, y: 0, width: this.doc.width, height: this.doc.height };
  }

  private writeLayerRegion(layer: Layer, rect: Rect, pixels: Uint8Array | Float32Array): void {
    const gl = this.gl;
    const type = pixels instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.texSubImage2D(
      gl.TEXTURE_2D, 0, rect.x, rect.y, rect.width, rect.height,
      gl.RGBA, type, pixels,
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    // History undo/redo restores text-layer pixels here; the supersampled
    // display texture must regenerate so zoomed text isn't stale.
    if (layer.texts || layer.paths) layer.displayScale = undefined;
  }

  private emitLayers(): void {
    this.options.onLayersChanged?.(this.layersMeta(), this.activeLayerId);
  }

  private layersChanged(): void {
    this.emitLayers();
    this.contentChanged();
  }

  /**
   * `onlyLayer` (+ `rect`, doc space): the commit touched only that layer,
   * only inside `rect`. Without them, any pixel of any layer may have changed.
   * Both feed the autosave (`noteSaveDirty`) as well as the composite cache.
   */
  private contentChanged(onlyLayer?: string, rect?: Rect | null): void {
    const now = performance.now();
    if (onlyLayer) this.layerTouched.set(onlyLayer, now);
    else this.allTouched = now;
    this.noteSaveDirty(onlyLayer, rect);
    // Any pixel may have changed — smart-filter results are recomputed lazily
    // on the next composite (see Compositor.filteredTex).
    this.compositor.invalidateFilters();
    this.compositor.invalidateLayerCache(onlyLayer);
    this.options.onNeedsRender?.();
    this.options.onContentChanged?.();
    // A commit that touched only `onlyLayer` (a stroke, smudge or wet session
    // ending) lets the next frame keep the cached layers below it: armed
    // after onNeedsRender, which cancels it.
    this.cacheCarry = onlyLayer ?? null;
  }

  /** The layer whose commit the next frame may composite around (once). */
  private cacheCarry: string | null = null;
  /**
   * The layer the cache stays around between strokes (v0.253.5). Through
   * v0.253.4 the first idle frame after a stroke dropped the caches, so every
   * pen-down rebuilt everything below and above the layer: on a 600 dpi
   * 16-bit manga page with six clipped panels, a 0.4–0.6 s freeze at each
   * stroke's start (field review 2026-12-21, "inking lags zoomed in" — short
   * strokes, one freeze each). Kept from a scoped commit's carry frame until
   * the engine next asks for a render for any other reason (the carry's own
   * safety rule); the compositor's cache keys cover the view.
   */
  private cacheKeep: string | null = null;

  /**
   * The layer the compositor may cache around this frame (layer-cache.ts): the
   * one a stroke, a smudge or a Live wet session is changing, while nothing
   * else can change. Off for interactions that move other layers or change
   * the frame (transform, liquify, adjustment preview, colour drop).
   */
  private layerCacheTarget(): { id: string | null; exact: boolean } {
    const carry = this.cacheCarry;
    this.cacheCarry = null;
    if (this.transformState || this.liquifyState || this.adjustState || this.colorDrop) {
      this.cacheKeep = null;
      return { id: null, exact: false };
    }
    if (this.activeStroke) return { id: this.activeStroke.layerId, exact: false };
    if (this.smudgeState) return { id: this.smudgeState.layer.id, exact: false };
    if (this.wetSession) return { id: this.wetSession.layerId, exact: false };
    // The frame right after a scoped commit: the layers below are unchanged,
    // so draw them from the cache; draw the ones above exactly, because this
    // picture stays on screen while idle.
    if (carry) {
      this.cacheKeep = carry;
      return { id: carry, exact: true };
    }
    // Idle between strokes: below from the cache, above drawn exactly (this
    // picture stays on screen), both caches kept for the next pen-down.
    if (this.cacheKeep && this.paintLayerById(this.cacheKeep)) return { id: this.cacheKeep, exact: true };
    this.cacheKeep = null;
    return { id: null, exact: false };
  }

  /** Drop the in-progress stroke without flattening (e.g. gesture takeover). */
  cancelStroke(): void {
    const snap = this.activeStroke?.heightSnap;
    this.activeStroke = null;
    this.tailPreviewLive = false;
    this.brushEngine.end();
    if (snap) this.heightRenderer.restoreSnapshot(snap);
  }

  get strokeActive(): boolean {
    return this.activeStroke !== null;
  }

  /** Dip-ink mode: ink left on the nib by the current (or last) brush stroke;
   *  null when that stroke had endless ink. */
  get inkLeft(): number | null {
    return this.brushEngine.inkLeft;
  }

  /**
   * Can layer pixels be read back for real?
   *
   * False once the GL context is lost (the textures are gone until a restore
   * repopulates them) or once dispose() has deleted them. **Every persistence
   * path must check this**, because `readPixels` against a deleted or lost
   * framebuffer does not fail — it hands back transparent black, which a save
   * would then write over the artwork. That is exactly how a document comes
   * back empty after switching away from it (v0.171.3).
   */
  get pixelsReadable(): boolean {
    return !this.contextLost && !this.isDisposed;
  }

  /** True once dispose() has run. */
  get disposed(): boolean {
    return this.isDisposed;
  }

  /** True while any pointer interaction owns layer pixels (blocks autosave). */
  get interactionActive(): boolean {
    return (
      this.activeStroke !== null ||
      this.transformState !== null ||
      this.smudgeState !== null ||
      this.adjustState !== null ||
      this.liquifyState !== null ||
      this.colorDrop !== null
    );
  }

  /** The bit depth actually in use (after any GPU-capability downgrade). */
  get colorDepth(): ColorDepth {
    return this.activeColorDepth;
  }

  /** The colour space actually in use (after any downgrade to sRGB). */
  get colorSpace(): ColorSpace {
    return this.activeColorSpace;
  }

  // ── Liquify (forward-warp tool: push / twirl / pinch / expand) ──

  get liquifyActive(): boolean {
    return this.liquifyState !== null;
  }

  /** Begin a liquify session on the active layer. `size` is the brush diameter. */
  beginLiquify(point: { x: number; y: number }, mode: LiquifyMode, size: number, strength: number): void {
    if (this.contextLost || this.interactionActive) return;
    this.dryWet();
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked) return;
    const gl = this.gl;
    // GPU snapshot of the layer for the reconstruct mode.
    const origTexture = createTexture(gl, this.doc.width, this.doc.height);
    const origFbo = createFramebuffer(gl, origTexture);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, origFbo);
    gl.blitFramebuffer(
      0, 0, this.doc.width, this.doc.height, 0, 0, this.doc.width, this.doc.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.liquifyState = {
      layerId: layer.id,
      mode,
      radius: Math.max(2, size / 2),
      strength: Math.max(0, Math.min(1, strength)),
      before: this.readLayerRegion(layer, this.fullRect()),
      origTexture,
      origFbo,
      last: { x: point.x, y: point.y },
    };
    this.record('beginLiquify', { point, mode, size, strength });
  }

  /** Warp along the path since the last point (interpolated into dabs). */
  continueLiquify(points: { x: number; y: number }[]): void {
    const s = this.liquifyState;
    if (!s || this.contextLost) return;
    const layer = this.paintLayerById(s.layerId);
    if (!layer) return;
    if (this.recorder) this.record('continueLiquify', { points });
    const gl = this.gl;
    const spacing = Math.max(1, s.radius * 0.3);
    // Each dab only touches pixels within the radius; the read reaches back by
    // ~one dab spacing (push), so pad the worked region by radius + spacing and
    // blit / warp just that sub-rect instead of the whole document (iPad win).
    const pad = Math.ceil(s.radius + spacing + 2);
    for (const p of points) {
      const segLen = Math.hypot(p.x - s.last.x, p.y - s.last.y);
      const steps = Math.min(64, Math.max(1, Math.ceil(segLen / spacing)));
      for (let i = 1; i <= steps; i++) {
        const cx = s.last.x + ((p.x - s.last.x) * i) / steps;
        const cy = s.last.y + ((p.y - s.last.y) * i) / steps;
        const px = s.last.x + ((p.x - s.last.x) * (i - 1)) / steps;
        const py = s.last.y + ((p.y - s.last.y) * (i - 1)) / steps;
        const rx = Math.max(0, Math.floor(cx - pad));
        const ry = Math.max(0, Math.floor(cy - pad));
        const rx1 = Math.min(this.doc.width, Math.ceil(cx + pad));
        const ry1 = Math.min(this.doc.height, Math.ceil(cy + pad));
        if (rx1 <= rx || ry1 <= ry) continue; // dab is off-canvas
        // Copy just the worked region into scratch, then warp it back.
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.framebuffer);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scratchFramebuffer);
        gl.blitFramebuffer(rx, ry, rx1, ry1, rx, ry, rx1, ry1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this.liquifyRenderer.apply(
          this.scratchTexture, s.origTexture, layer.framebuffer, this.doc, s.mode,
          [cx, cy], [px, py], s.radius, s.strength,
          { x: rx, y: ry, w: rx1 - rx, h: ry1 - ry },
        );
      }
      s.last = { x: p.x, y: p.y };
    }
    this.contentChanged();
  }

  endLiquify(): void {
    const s = this.liquifyState;
    if (!s) return;
    this.record('endLiquify', {});
    const layer = this.paintLayerById(s.layerId);
    this.liquifyState = null;
    if (layer) {
      // Liquifying a text layer rasterizes it (one undo step with the warp).
      const rect = this.fullRect();
      const after = this.readLayerRegion(layer, rect);
      this.pushRasterizingEntry(layer, rect, s.before, after, 'Liquify');
    }
    this.freeLiquifyTargets(s);
    this.contentChanged();
  }

  /** Delete a Liquify session's canvas-sized snapshot. Idempotent per
   *  session; skipped on a lost context, whose objects are already gone. */
  private freeLiquifyTargets(s: NonNullable<PaintEngine['liquifyState']>): void {
    if (this.contextLost) return;
    this.gl.deleteFramebuffer(s.origFbo);
    this.gl.deleteTexture(s.origTexture);
  }

  cancelLiquify(): void {
    const s = this.liquifyState;
    if (!s) return;
    const layer = this.paintLayerById(s.layerId);
    this.liquifyState = null;
    if (layer) this.writeLayerRegion(layer, this.fullRect(), s.before);
    this.freeLiquifyTargets(s);
    this.contentChanged();
  }

  // ── Adjustments (layer filters: brightness/contrast, hue/sat, blur) ──

  /** True while an adjustment session is open (the layer holds a live preview). */
  get adjustmentActive(): boolean {
    return this.adjustState !== null;
  }

  /**
   * Open an adjustment session on the active layer. Snapshots the layer so the
   * preview always recomputes from the original (slider drags never compound),
   * then renders an identity preview. Returns the default params, or null if the
   * layer can't be adjusted (missing / hidden / locked / busy).
   */
  beginAdjustment(kind: AdjustmentKind): AdjustmentParams | null {
    if (this.contextLost || this.interactionActive) return null;
    this.dryWet();
    const layer = this.activeLayer();
    if (!layer || !layer.visible || layer.locked) return null;
    const gl = this.gl;
    const rect = this.fullRect();
    // GPU copy of the source to recompute previews from / restore on cancel.
    const originalTexture = createTexture(gl, this.doc.width, this.doc.height);
    const originalFbo = createFramebuffer(gl, originalTexture);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, originalFbo);
    gl.blitFramebuffer(
      0, 0, this.doc.width, this.doc.height,
      0, 0, this.doc.width, this.doc.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const params = defaultParams(kind);

    // Line art + procedural generators preview onto a fresh layer above the
    // source, leaving everything below intact (generators are non-destructive
    // by construction). Generators synthesize (no source read).
    const NEW_LAYER_KINDS = new Set<AdjustmentKind>(['line-art', 'clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lightning', 'lens-flare']);
    if (NEW_LAYER_KINDS.has(kind)) {
      const loc = this.findNode(this.activeLayerId);
      const parentId = loc?.parent?.id ?? null;
      const index = loc ? loc.index + 1 : this.doc.layers.length;
      const container = this.containerOf(parentId);
      if (!container || !this.layerRoom()) {
        gl.deleteFramebuffer(originalFbo);
        gl.deleteTexture(originalTexture);
        return null;
      }
      const GEN_NAMES: Partial<Record<AdjustmentKind, string>> = {
        clouds: 'Clouds', fog: 'Fog', smoke: 'Smoke', nebula: 'Nebula', starfield: 'Starfield', lightning: 'Lightning',
        'lens-flare': 'Lens Flare',
      };
      const newLayer = createLayer(gl, this.doc.width, this.doc.height, GEN_NAMES[kind] ?? 'Line art');
      // Light adds: a flare on a Screen layer can only brighten what is below,
      // like a real lens, and it can be moved or dimmed as a layer afterwards.
      if (kind === 'lens-flare') newLayer.blendMode = 'screen';
      container.splice(index, 0, newLayer);
      const sourceLayerId = layer.id;
      this.activeLayerId = newLayer.id;
      this.adjustState = {
        layerId: newLayer.id, kind, params, before: new Uint8Array(0),
        originalTexture, originalFbo, newLayer, newLayerCtx: { parentId, index }, sourceLayerId,
      };
      this.layersChanged();
      return params;
    }

    const before = this.readLayerRegion(layer, rect);
    this.adjustState = { layerId: layer.id, kind, params, before, originalTexture, originalFbo };
    return params;
  }

  /** Re-render the active adjustment preview into the layer with new params. */
  updateAdjustment(params: AdjustmentParams): void {
    const s = this.adjustState;
    if (!s || this.contextLost) return;
    s.params = params;
    const layer = this.paintLayerById(s.layerId);
    if (!layer) return;
    if (isIdentity(s.kind, params)) {
      // Restore the untouched original.
      this.blitTo(s.originalFbo, layer.framebuffer);
    } else if (s.kind === 'lightning') {
      // Geometry generator: draw the bolt on a 2D canvas (glow via shadowBlur)
      // and upload into the layer — no source shader. Selection masking is a
      // follow-up (bolts are thin; P3 fills the layer).
      // texImage2D replaces the whole texture (transparent bg + bolt) — no clear.
      const bolt = renderLightning(this.doc.width, this.doc.height, params);
      this.uploadCanvasToLayer(layer, bolt);
    } else {
      this.adjustRenderer.apply(
        s.kind, params, s.originalTexture, layer.framebuffer, this.doc, this.activeSelectionTexture(),
      );
    }
    this.contentChanged();
  }

  /** Commit the previewed adjustment, recording an undo entry. */
  commitAdjustment(): void {
    const s = this.adjustState;
    if (!s) return;

    // New-layer adjustment (line-art): keep the fresh layer, undo removes it.
    if (s.newLayer && s.newLayerCtx) {
      this.record('adjustment', { kind: s.kind, params: s.params });
      const { newLayer, newLayerCtx } = s;
      const { parentId, index } = newLayerCtx;
      const pixels = this.readLayerRegion(newLayer, this.fullRect());
      this.history.push({
        bytes: pixels.byteLength,
        undo: () => {
          destroyLayer(this.gl, newLayer);
          this.removeNode(newLayer.id);
        },
        redo: () => {
          this.reviveLayer(newLayer, pixels);
          this.containerOf(parentId)?.splice(index, 0, newLayer);
          this.activeLayerId = newLayer.id;
          this.layersChanged();
        },
      }, 'Adjustment');
      this.adjustState = null;
      this.gl.deleteFramebuffer(s.originalFbo);
      this.gl.deleteTexture(s.originalTexture);
      this.contentChanged();
      return;
    }

    this.record('adjustment', { kind: s.kind, params: s.params });
    const layer = this.paintLayerById(s.layerId);
    this.adjustState = null;
    this.liquifyState = null;
    if (layer) {
      // Adjusting a text layer rasterizes it (one undo step with the edit).
      const rect = this.fullRect();
      const after = this.readLayerRegion(layer, rect);
      this.pushRasterizingEntry(layer, rect, s.before, after, 'Adjustment');
    }
    this.gl.deleteFramebuffer(s.originalFbo);
    this.gl.deleteTexture(s.originalTexture);
    this.contentChanged();
  }

  /** Discard the preview, restoring the layer to its pre-session pixels. */
  cancelAdjustment(): void {
    const s = this.adjustState;
    if (!s) return;
    this.adjustState = null;
    this.liquifyState = null;

    // New-layer adjustment (line-art): drop the fresh layer, re-select the source.
    if (s.newLayer) {
      destroyLayer(this.gl, s.newLayer);
      this.removeNode(s.newLayer.id);
      if (s.sourceLayerId && this.findNode(s.sourceLayerId)) this.activeLayerId = s.sourceLayerId;
      this.gl.deleteFramebuffer(s.originalFbo);
      this.gl.deleteTexture(s.originalTexture);
      this.layersChanged();
      this.contentChanged();
      return;
    }

    const layer = this.paintLayerById(s.layerId);
    if (layer) this.blitTo(s.originalFbo, layer.framebuffer);
    this.gl.deleteFramebuffer(s.originalFbo);
    this.gl.deleteTexture(s.originalTexture);
    this.contentChanged();
  }

  /** Blit one framebuffer's colour into another (both doc-sized). */
  private blitTo(srcFbo: WebGLFramebuffer, dstFbo: WebGLFramebuffer): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(
      0, 0, this.doc.width, this.doc.height,
      0, 0, this.doc.width, this.doc.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Eyedropper: composite the visible document into the scratch buffer and
   * read the pixel at the given document point. Returns "#rrggbb" or null
   * (outside the document / fully transparent).
   *
   * Sampled WITH the surface lighting (`surface = true`) — impasto relief and
   * the paper's visible tooth — because an eyedropper must return the colour
   * the artist is looking at. Sampling the unshaded composite made picking off
   * one's own painting land somewhere else entirely (artist report): relief
   * shades a thick stroke by ±38% and the tooth darkens by up to 16%, so the
   * "same" colour came back visibly lighter than the pixel under the loupe.
   * Reference *images* picked fine, which is exactly the tell — they carry no
   * relief. Other samplers (adjustment sources, brush capture) still read the
   * unshaded document: they consume pixels, not what the eye sees.
   */
  pickColor(point: { x: number; y: number }, size = 1): string | null {
    if (this.contextLost) return null;
    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    if (x < 0 || y < 0 || x >= this.doc.width || y >= this.doc.height) return null;

    this.withPosedShapes(() => this.compositor.compositeDocument(this.doc, this.scratchFramebuffer, true));
    const gl = this.gl;
    const float = isFloatColor(gl);
    // Sample size (v0.240.4, Photoshop's "3 by 3 Average" …): the mean of a
    // square around the point, clipped to the canvas. On a textured paper a
    // single pixel can land on a fleck (khadi: up to ~16 % darker); the
    // average is the colour the eye blends there. Weighted by alpha — the
    // buffer is premultiplied, so summing it and dividing by summed alpha
    // keeps half-transparent edge pixels from greying the colour.
    const half = Math.max(0, Math.floor((Math.max(1, Math.round(size)) - 1) / 2));
    const x0 = Math.max(0, x - half);
    const y0 = Math.max(0, y - half);
    const w = Math.min(this.doc.width, x + half + 1) - x0;
    const h = Math.min(this.doc.height, y + half + 1) - y0;
    const px: Uint8Array | Float32Array = float ? new Float32Array(4 * w * h) : new Uint8Array(4 * w * h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scratchFramebuffer);
    if (float) readFloat(gl, x0, y0, w, h, px as Float32Array);
    else gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const avg = averagePremultiplied(px);
    if (!avg) return null;
    const [r, g, b, a] = avg;
    if (float) {
      // Scene-linear: un-premultiply (alpha 0..1), encode linear→sRGB for the hex.
      return rgbBytesToHex(linearToSrgb(r / a) * 255, linearToSrgb(g / a) * 255, linearToSrgb(b / a) * 255);
    }
    // 8-bit (sRGB) doc: un-premultiply to straight 0..255 bytes for the hex.
    const a01 = a / 255;
    return rgbBytesToHex(r / a01, g / a01, b / a01);
  }

  // ── Display ──

  /** Toggle the non-destructive grayscale (value-check) view. Affects only the
   *  on-screen present — layer pixels and exports stay in colour. */
  setGrayscale(on: boolean): void {
    this.compositor.grayscale = on;
  }

  /**
   * Outline view (v0.252.12; Illustrator's View ▸ Outline): vector (path)
   * layers are left out of the on-screen composite, and the canvas draws
   * every path as a thin line instead. Display only: exports, thumbnails,
   * saves and the layer list never see it (`render` hides the layers for its
   * own duration and puts them back before it returns).
   */
  private outlineView = false;
  get outlineViewOn(): boolean {
    return this.outlineView;
  }
  setOutlineView(on: boolean): void {
    if (this.outlineView === on) return;
    this.outlineView = on;
    this.compositor.invalidateLayerCache();
    this.options.onNeedsRender?.();
  }

  /** Hide the visible path layers for one render; returns the undo. */
  private hideForOutline(): () => void {
    if (!this.outlineView) return () => {};
    const hidden: LayerNode[] = [];
    const walk = (nodes: readonly LayerNode[]) => {
      for (const n of nodes) {
        if (isGroup(n)) walk(n.children);
        else if (n.visible && isPathLayer(n)) {
          n.visible = false;
          hidden.push(n);
        }
      }
    };
    walk(this.doc.layers);
    return () => {
      for (const n of hidden) n.visible = true;
    };
  }

  /** Toggle the non-destructive CMYK soft-proof (print preview) present.
   *  Like grayscale: only the on-screen present changes, never the pixels. */
  setSoftProof(on: boolean): void {
    this.compositor.softProof = on;
  }

  /** Set the stage (pasteboard) colour around the document — themed by the UI
   *  (dark theme keeps the classic near-black, light theme a neutral gray). */
  setStageColor(rgb: [number, number, number]): void {
    this.compositor.stageColor = rgb;
  }

  /**
   * Animation Assist (docs/animation-spec.md): present-only frame preview.
   * soloIds composite normally (the current frame); alwaysIds are the
   * background/foreground roles; ghosts are onion skins (opacity + tint).
   * Null restores normal compositing. Never touches layer state/history.
   */
  setAnimationPreview(
    p: {
      soloIds: string[];
      alwaysIds: string[];
      ghosts?: {
        id: string;
        opacity: number;
        tint?: [number, number, number] | null;
        peg?: { dx: number; dy: number; rot: number; scale: number } | null;
        /** Tracks: the sheet this ghost shows (`id` is then the track). */
        sheet?: string;
      }[];
      /** Draw the ghosts over the current frame instead of under it. */
      ghostsInFront?: boolean;
      /** Exposure sheet: the sheet each track group shows at this column. */
      sheets?: Record<string, string>;
      /** Keyframed motion at this moment, by node at any depth (A1). */
      motion?: Record<string, MotionAt>;
      /** The same for shapes and groups of vector layers, by
       *  `shapeMotionId` (A1 slice 7). */
      shapes?: Record<string, MotionAt>;
    } | null,
  ): void {
    this.shapeMoves = shapeMovesByLayer(p?.shapes);
    if (!p?.motion || Object.keys(p.motion).length === 0) this.compositor.freeMotionScratch();
    this.compositor.animPreview = p
      ? {
          solo: new Set(p.soloIds),
          always: new Set(p.alwaysIds),
          ghosts: new Map(
            (p.ghosts ?? []).map((g) => [
              g.id,
              { opacity: g.opacity, tint: g.tint ?? null, peg: g.peg ?? null, sheet: g.sheet },
            ]),
          ),
          ghostsInFront: p.ghostsInFront ?? false,
          sheets: new Map(Object.entries(p.sheets ?? {})),
          motion: new Map(Object.entries(p.motion ?? {})),
        }
      : null;
    this.options.onNeedsRender?.();
  }

  /**
   * Keyframed motion of a node (A1): live, no history — a field being
   * dragged. `commitNodeMotion` makes the undo step once the edit ends.
   * Never touches pixels: the compositor moves the picture.
   */
  setNodeMotion(id: string, motion: AnimMotion | null | undefined): void {
    const node = this.motionHolder(id);
    if (!node) return;
    node.set(motion);
    this.emitLayers();
    this.options.onMetaChanged?.();
    this.options.onNeedsRender?.();
  }

  /** Apply `after` and push one undo step back to `before` (skipped when they
   *  are the same). */
  commitNodeMotion(id: string, before: AnimMotion | null | undefined, after: AnimMotion | null | undefined, label = 'Keyframe'): void {
    this.commitMotionEdit([{ id, before, after }], label);
  }

  /**
   * One undo step over the motion of several nodes, and the holds that make
   * room for it (keys pasted past the last frame lengthen the timeline).
   * A hold is only put back while it is still what this step made it: holds
   * have no history of their own, so a later change to one must survive.
   */
  commitMotionEdit(edits: readonly MotionEdit[], label: string, holds: readonly { id: string; hold: number }[] = []): void {
    const moved = edits
      .filter((e) => this.motionHolder(e.id))
      .map((e) => ({ id: e.id, before: cloneMotion(e.before), after: cloneMotion(e.after) }));
    const held = holds.flatMap(({ id, hold }) => {
      const node = this.findNode(id)?.node;
      const to = Math.max(1, Math.min(MAX_HOLD, Math.round(hold)));
      return node && Number.isFinite(to) && to !== node.holdFrames ? [{ id, before: node.holdFrames, after: to }] : [];
    });
    const apply = (dir: 'before' | 'after') => {
      const from = dir === 'after' ? 'before' : 'after';
      for (const m of moved) this.motionHolder(m.id)?.set(m[dir]);
      for (const h of held) {
        const node = this.findNode(h.id)?.node;
        if (node && node.holdFrames === h[from]) node.holdFrames = h[dir];
      }
      this.emitLayers();
      this.options.onMetaChanged?.();
      this.options.onNeedsRender?.();
    };
    apply('after');
    const was = JSON.stringify(moved.map((m) => m.before ?? null));
    const now = JSON.stringify(moved.map((m) => m.after ?? null));
    if (was === now && !held.length) return;
    this.history.push({ bytes: 256 + was.length + now.length, undo: () => apply('before'), redo: () => apply('after') }, label);
  }

  /** Set a node's animation metadata (hold slots / background–foreground
   *  role); a role is exclusive — setting it clears the same role elsewhere. */
  setNodeAnimMeta(
    id: string,
    meta: {
      holdFrames?: number | null;
      animRole?: 'background' | 'foreground' | null;
      /** Mark a GROUP as an exposure-sheet track (its children are sheets). */
      animTrack?: boolean | null;
      /** Pin a sheet to a column; null ⇒ pack after the previous one. */
      animStart?: number | null;
    },
  ): void {
    const node = this.findNode(id)?.node;
    if (!node) return;
    if (meta.holdFrames !== undefined) {
      node.holdFrames = meta.holdFrames == null ? undefined : Math.max(1, Math.min(MAX_HOLD, Math.round(meta.holdFrames)));
    }
    if (meta.animRole !== undefined) {
      if (meta.animRole) {
        for (const other of this.doc.layers) if (other.id !== id && other.animRole === meta.animRole) other.animRole = undefined;
      }
      node.animRole = meta.animRole ?? undefined;
    }
    if (meta.animTrack !== undefined && isGroup(node)) node.animTrack = meta.animTrack ?? undefined;
    if (meta.animStart !== undefined) {
      node.animStart = meta.animStart == null ? undefined : Math.max(0, Math.round(meta.animStart));
    }
    this.layersChanged();
  }

  /**
   * Render ONE animation frame (solo node + role layers, NO onion ghosts) to
   * a fresh document-sized canvas — for export. Sets the present-only preview,
   * composites, then restores the caller's preview. Straight (unpremultiplied)
   * RGBA over transparency; the exporter composites onto its own background.
   */
  renderAnimationFrame(
    soloIds: string[],
    roleIds: string[],
    sheets?: Record<string, string>,
    motion?: Record<string, MotionAt>,
    shapes?: Record<string, MotionAt>,
  ): HTMLCanvasElement | null {
    if (this.contextLost) return null;
    const prev = this.compositor.animPreview;
    const prevMoves = this.shapeMoves;
    this.shapeMoves = shapeMovesByLayer(shapes);
    this.compositor.animPreview = {
      solo: new Set(soloIds),
      always: new Set(roleIds),
      ghosts: new Map(),
      ghostsInFront: false,
      sheets: new Map(Object.entries(sheets ?? {})),
      motion: new Map(Object.entries(motion ?? {})),
    };
    const canvas = this.compositeToCanvas();
    this.compositor.animPreview = prev;
    this.shapeMoves = prevMoves;
    return canvas;
  }

  // ── Shapes that move (A1 slice 7; engine/anim/shape-pose.ts) ──
  /** What moves now, by vector layer: shape or group id → its move. */
  private shapeMoves: ReadonlyMap<string, ReadonlyMap<string, MotionAt>> = new Map();
  /** Each such layer as it stands now: the layer seen through its posed
   *  shapes, with a picture of its own. The layer itself is never redrawn. */
  private readonly posedLayers = new Map<string, {
    source: Layer;
    view: Layer;
    dispose(): void;
    cache: PoseCache;
    paths?: readonly PathSpec[];
    tree?: readonly VectorNode[];
    moves?: ReadonlyMap<string, MotionAt>;
    size: string;
  }>();

  /**
   * Run `fn` (a composite) with every layer whose shapes are moving shown as
   * it stands now. The document it reads has those layers swapped for their
   * posed views, so sharp zoom, masks, styles and clipping all work on them.
   */
  private withPosedShapes<T>(fn: () => T): T {
    this.updatePosedLayers();
    if (!this.posedLayers.size) return fn();
    const real = this.doc;
    const swap = (nodes: LayerNode[]): LayerNode[] => {
      let changed = false;
      const out = nodes.map((n): LayerNode => {
        if (!isGroup(n)) {
          const view = this.posedLayers.get(n.id)?.view;
          if (view) changed = true;
          return view ?? n;
        }
        const children = swap(n.children);
        if (children === n.children) return n;
        changed = true;
        return { ...n, children };
      });
      return changed ? out : nodes;
    };
    this.doc = { ...real, layers: swap(real.layers) };
    try {
      return fn();
    } finally {
      this.doc = real;
    }
  }

  private dropPosedLayer(id: string): void {
    const p = this.posedLayers.get(id);
    if (!p) return;
    this.posedLayers.delete(id);
    if (this.contextLost) return;
    if (p.view.displayTexture) this.gl.deleteTexture(p.view.displayTexture);
    if (p.view.regionDisplay) this.gl.deleteTexture(p.view.regionDisplay.tex);
    p.dispose();
  }

  /** Draw the posed picture of each layer whose shapes moved since the last
   *  composite, and free those of layers that no longer move. */
  private updatePosedLayers(): void {
    if (!this.shapeMoves.size && !this.posedLayers.size) return;
    const size = `${this.doc.width}x${this.doc.height}`;
    for (const [id, p] of this.posedLayers) {
      if (!this.shapeMoves.has(id) || p.size !== size || this.paintLayerById(id) !== p.source) this.dropPosedLayer(id);
    }
    for (const [id, moves] of this.shapeMoves) {
      const source = this.paintLayerById(id);
      if (!source || !isPathLayer(source) || !source.paths?.length) {
        this.dropPosedLayer(id);
        continue;
      }
      let p = this.posedLayers.get(id);
      if (!p) {
        const view = Object.create(source) as Layer;
        const texture = createTexture(this.gl, this.doc.width, this.doc.height);
        const own = attachOwnPicture(this.gl, view, source, texture, createFramebuffer(this.gl, texture));
        Object.assign(view, { displayTexture: undefined, displayScale: undefined, regionDisplay: undefined });
        p = { source, view, dispose: own.dispose, cache: new Map(), size };
        this.posedLayers.set(id, p);
      }
      if (p.paths === source.paths && p.tree === source.vectorTree && p.moves === moves) continue;
      const drawn = p.paths ? p.view.paths! : null;
      const own = shapeMotions(source.paths, source.vectorTree) ?? {};
      const now = poseShapes(source.paths, source.vectorTree, (sid) => movedAbout(moves.get(sid), own[sid]), p.cache);
      Object.assign(p, { paths: source.paths, tree: source.vectorTree, moves });
      const had = this.groupFades.get(p.view);
      if (now.fades) this.groupFades.set(p.view, now.fades);
      else this.groupFades.delete(p.view);
      // A shape whose group fades further is to be drawn again too.
      const fadeChanged = (sid: string | undefined): boolean => !!sid && (!!had || !!now.fades) && JSON.stringify(had?.get(sid)) !== JSON.stringify(now.fades?.get(sid));
      p.view.paths = now.paths;
      p.view.vectorTree = now.tree;
      // Redraw only around the shapes that moved, as a drag does.
      const same = !!drawn && drawn.length === now.paths.length && now.paths.every((q, i) => q.id === drawn[i].id);
      const pieces = same
        ? now.paths.flatMap((q, i) => (q === drawn![i] && !fadeChanged(q.id) ? [] : [growRect(unionRects(vectorSpecBounds(drawn![i]), vectorSpecBounds(q)), REGION_AA)]))
        : null;
      if (pieces && !pieces.length) continue;
      if (!pieces || !this.renderPathRegion(p.view, mergeDamage(pieces))) this.renderPathLayerPixels(p.view);
      this.compositor.invalidateFilters();
    }
  }

  /** What a motion edit works on: a layer, a group of layers, or a shape or
   *  group of shapes inside a vector layer. Null when it is not there. */
  private motionHolder(id: string): { set(motion: AnimMotion | null | undefined): void } | null {
    const at = splitShapeId(id);
    if (!at) {
      const node = this.findNode(id)?.node;
      return node ? { set: (m) => { node.animMotion = cloneMotion(m); } } : null;
    }
    const layer = this.paintLayerById(at.layerId);
    if (!layer?.paths || !shapeMotionOf(layer.paths, layer.vectorTree, at.id)) return null;
    return {
      set: (m) => {
        const next = withShapeMotion({ paths: layer.paths!, tree: layer.vectorTree }, at.id, m);
        layer.paths = next.paths;
        layer.vectorTree = next.tree;
      },
    };
  }

  /** Press proof LUT: the baked sRGB → printed-sRGB + gamut-ΔE table of the
   *  active press (built-in model or a loaded ICC profile). Display-only —
   *  never recorded (doesn't affect the artwork). */
  setPressProofLut(data: Uint8Array | null, grid: number): void {
    this.compositor.setProofLut(data, grid);
  }

  /** Soft-proof display options: the linear black/white the print is
   *  normalised against (paper-white / black-ink simulation) and the gamut
   *  warning threshold (LUT-encoded ΔE; 0 = off). */
  setProofOptions(lo: [number, number, number], hi: [number, number, number], gamutWarn: number): void {
    this.compositor.setProofOptions(lo, hi, gamutWarn);
  }

  /** Resize the drawing buffer to CSS size × devicePixelRatio. */
  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /**
   * Composite the document to screen. viewSize in CSS px; timeSec drives ants.
   *
   * `antsOnly`: nothing changed since the last render but the marching ants'
   * clock, so present the stage composited then and redraw the ants over it.
   * Re-compositing every layer each frame just to crawl the ants made every
   * brush lag while a selection was active (Shriraj, round 41).
   */
  render(viewport: ViewportState, viewSize: Size, timeSec = 0, antsOnly = false): void {
    if (this.contextLost) return;
    glStep('frame');
    const restore = this.hideForOutline();
    try {
      this.withPosedShapes(() => this.renderNow(viewport, viewSize, timeSec, antsOnly));
    } finally {
      restore();
    }
  }

  private renderNow(viewport: ViewportState, viewSize: Size, timeSec: number, antsOnly: boolean): void {
    this.viewScale = viewport.scale;
    const ss = this.computeSuperSample(viewport.scale, viewSize);
    const selection = this.activeSelectionTexture();
    if (antsOnly && selection && this.compositor.stageReusable(this.doc, ss)) {
      this.compositor.render(this.doc, viewport, viewSize, undefined, { texture: selection, time: timeSec }, ss, true);
      return;
    }
    // Wet paint settles INTO the layer every frame without a content change;
    // a smart-filtered wet layer must re-filter as it settles.
    if (this.wetSession) this.compositor.invalidateFilters();
    // Impasto relief, shaded per owning layer while compositing (display only).
    // Drop stale fields first if the document was resized since they were built.
    this.heightRenderer.prune(this.doc.width, this.doc.height);
    this.panelRenderer.prune(this.doc.width, this.doc.height);
    this.compositor.heights = this.heightRenderer.active
      ? (layerId) => this.heightRenderer.get(layerId)
      : null;
    // Panel clip masks, derived from each group's outline. Built on demand and
    // cached until the outline, gutter or document size changes.
    this.compositor.panels = (groupId) => {
      const node = this.findNode(groupId)?.node;
      if (!node || !isGroup(node)) return null;
      return this.panelRenderer.get(groupId, node.panel, this.doc.width, this.doc.height);
    };
    // Screentone context. `toneViewScale` is raised HERE and nowhere else: the
    // export/flatten paths keep the compositor's 0 default, which the tone
    // shader reads as "real output" and screens true dots for.
    this.compositor.adjustDpi = this.docDpi;
    this.compositor.toneViewScale = viewport.scale;
    // Zoomed in on a document that qualifies: a region stage at screen
    // resolution (v0.229.0), so object layers stay sharp at any zoom.
    const strokeState = this.strokeOverlay();
    const region = this.computeRegionStage(viewport, viewSize, strokeState);
    this.ensureTextDisplay(region ? 1 : ss);
    if (region) this.ensureRegionDisplays(region);
    else this.dropRegionDisplays();
    const selTexture = this.activeSelectionTexture();
    const cache = this.layerCacheTarget();
    this.compositor.layerCacheFor = cache.id;
    this.compositor.layerCacheExact = cache.exact;
    this.compositor.render(
      this.doc,
      viewport,
      viewSize,
      strokeState,
      selTexture ? { texture: selTexture, time: timeSec } : undefined,
      region ? 1 : ss,
      false,
      this.stageFrame(viewport, viewSize),
      region,
    );
    this.scheduleIdleRelease();
  }

  // ── Region stage (v0.229.0; Compositor.regionEligible) ──
  /** Bumped when every region display goes stale (a document resize). */
  private regionEpoch = 0;
  /** The region the last frame used, and when it last changed. */
  private regionView: RegionStage | null = null;
  private regionViewKey = '';
  private regionViewAt = 0;
  private regionSettleTimer: ReturnType<typeof setTimeout> | null = null;
  /** Reused canvas for whole-region rasters. */
  private regionFullCanvas: HTMLCanvasElement | null = null;

  /**
   * The region stage for this frame, or null for the whole-document stage:
   * zoomed in past 1.25 device px per doc px, a sharp object layer visible,
   * no interaction whose preview is not region-aware, a tree the compositor
   * can composite in a region, and a stage that fits.
   */
  private computeRegionStage(viewport: ViewportState, viewSize: Size, stroke: ActiveStrokeState | undefined): RegionStage | null {
    if (!partialComposite.regionStage) return null;
    const dpr = this.canvas.width / Math.max(1, viewSize.width);
    const scale = viewport.scale * dpr;
    if (scale <= 1.25) return null;
    if (this.transformState || this.liquifyState || this.adjustState || this.colorDrop || this.smudgeState || this.wetSession) return null;
    if (partialComposite.regionStage !== 'force' && !flattenPaintLayers(this.doc.layers).some((l) => l.visible && this.isCrisp(l))) return null;
    if (!this.compositor.regionEligible(this.doc, stroke)) return null;
    const seen = this.visibleDocRect(viewport, viewSize);
    if (!seen) return null;
    // Grown by what positional adjustments read past the view (v0.240.3).
    const reach = this.compositor.regionReach(this.doc);
    const v = reach > 0 ? growRectInDoc(seen, reach, this.doc) : seen;
    const r: RegionStage = { x: v.x, y: v.y, width: v.width, height: v.height, scale, epoch: this.regionEpoch };
    const st = regionStageSize(r);
    const max = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number;
    // A rotated view's bounding box is larger than the screen; past 4× its
    // pixels (or the texture limit) the whole-document stage is cheaper.
    if (st.width > max || st.height > max || st.width * st.height > 4 * this.canvas.width * this.canvas.height) return null;
    return r;
  }

  /** Content bounds of an object layer (doc px), or null when empty. */
  private objectBounds(layer: Layer): Rect | null {
    let u: Rect | null = null;
    if (isTextLayer(layer)) for (const t of layer.texts ?? []) u = unionRects(u, paddedTextBounds(t));
    else for (const p of layer.paths ?? []) u = unionRects(u, vectorSpecBounds(p));
    return u;
  }

  /**
   * Keep each visible object layer that meets the region rasterized for it
   * at the region's scale. While the view is moving the region changes every
   * frame; rasterizing then would cost a screen-sized redraw per layer per
   * frame, so a layer waits until the view has been still for
   * REGION_SETTLE_MS, drawing from its normal-resolution texture meanwhile
   * (sharpening a moment after a zoom or pan, as other editors do).
   */
  private ensureRegionDisplays(region: RegionStage): void {
    const key = regionKeyOf(region);
    const now = performance.now();
    if (key !== this.regionViewKey) {
      this.regionViewKey = key;
      this.regionViewAt = now;
    }
    this.regionView = region;
    const settled = now - this.regionViewAt >= REGION_SETTLE_MS;
    // Vector masks (v0.241.3) and layer-style fields (v0.241.5) follow the
    // same rule inside the compositor: rebuilt at screen resolution once the
    // view rests, so one more render is due then.
    this.compositor.regionSettled = settled;
    let waiting = !settled && flattenPaintLayers(this.doc.layers).some((l) => l.visible && (vectorMaskActive(l.vectorMask) || hasActiveStyles(l.styles)));
    for (const layer of flattenPaintLayers(this.doc.layers)) {
      if (!layer.visible || !this.isCrisp(layer)) continue;
      if (layer.regionDisplay?.key === key) continue;
      const b = this.objectBounds(layer);
      const meets = !!b && b.x < region.x + region.width && b.x + b.width > region.x && b.y < region.y + region.height && b.y + b.height > region.y;
      if (!meets) continue; // its normal texture shows nothing here
      if (!settled) {
        waiting = true;
        continue;
      }
      this.rasterizeRegionDisplay(layer, region, key);
    }
    if (waiting && !this.regionSettleTimer) {
      this.regionSettleTimer = setTimeout(() => {
        this.regionSettleTimer = null;
        this.options.onNeedsRender?.();
      }, REGION_SETTLE_MS + 10);
    }
  }

  /** Draw an object layer's content at document coordinates (for region rasters). */
  private drawObjectLayer(layer: Layer, ctx: CanvasRenderingContext2D): void {
    if (isTextLayer(layer)) drawTextSpecs(ctx, this.visibleTexts(layer));
    else this.drawShapes(ctx, layer, layer.paths ?? [], this.clipsOf(layer));
  }

  private rasterizeRegionDisplay(layer: Layer, region: RegionStage, key: string): void {
    const gl = this.gl;
    const st = regionStageSize(region);
    const c = this.regionFullCanvas ?? (this.regionFullCanvas = document.createElement('canvas'));
    if (c.width !== st.width || c.height !== st.height) {
      c.width = st.width;
      c.height = st.height;
    }
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, st.width, st.height);
    ctx.setTransform(region.scale, 0, 0, region.scale, -region.x * region.scale, -region.y * region.scale);
    ctx.save();
    this.drawObjectLayer(layer, ctx);
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    let rd = layer.regionDisplay;
    if (!rd || rd.w !== st.width || rd.h !== st.height || !gl.isTexture(rd.tex)) {
      if (rd && gl.isTexture(rd.tex)) gl.deleteTexture(rd.tex);
      const tex = createTexture(gl, st.width, st.height);
      this.compositor.registerRegionTexture(tex);
      rd = { tex, key: '', w: st.width, h: st.height };
    }
    const fbo = createFramebuffer(gl, rd.tex);
    this.compositor.uploadCanvasRegion(rd.tex, fbo, c, { x: 0, y: 0, width: st.width, height: st.height });
    gl.deleteFramebuffer(fbo);
    layer.regionDisplay = { ...rd, key };
  }

  /**
   * Keep a current region display in step with an edit: redraw the part of
   * `rect` inside the region at the region's scale, instead of rasterizing
   * the whole region again (that would be a screen-sized redraw per frame).
   */
  private updateRegionDisplay(layer: Layer, rect: Rect, draw: (ctx: CanvasRenderingContext2D) => void): void {
    const rd = layer.regionDisplay;
    const r = this.regionView;
    if (!rd || !r || rd.key !== this.regionViewKey || !this.gl.isTexture(rd.tex)) return;
    const s = r.scale;
    // The piece in stage px, clamped to the region texture.
    const x0 = Math.max(0, Math.floor((rect.x - r.x) * s));
    const y0 = Math.max(0, Math.floor((rect.y - r.y) * s));
    const x1 = Math.min(rd.w, Math.ceil((rect.x + rect.width - r.x) * s));
    const y1 = Math.min(rd.h, Math.ceil((rect.y + rect.height - r.y) * s));
    if (x1 <= x0 || y1 <= y0) return;
    const M = REGION_MARGIN;
    const w = x1 - x0 + 2 * M;
    const h = y1 - y0 + 2 * M;
    const c = this.regionCanvas ?? (this.regionCanvas = document.createElement('canvas'));
    if (c.width < w || c.height < h) {
      c.width = Math.max(c.width, w);
      c.height = Math.max(c.height, h);
    }
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      rd.key = '';
      return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // Stage px (x0, y0) sits at canvas (M, M): doc → stage is s·(p − r) .
    ctx.setTransform(s, 0, 0, s, M - x0 - r.x * s, M - y0 - r.y * s);
    ctx.save();
    draw(ctx);
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fbo = createFramebuffer(this.gl, rd.tex);
    this.compositor.uploadCanvasRegion(rd.tex, fbo, c, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, { x: M, y: M });
    this.gl.deleteFramebuffer(fbo);
  }

  /** Free every region display (the whole-document stage is in use). */
  private dropRegionDisplays(): void {
    if (!this.regionView) return;
    this.regionView = null;
    this.regionViewKey = '';
    for (const layer of flattenPaintLayers(this.doc.layers)) {
      if (layer.regionDisplay) {
        if (this.gl.isTexture(layer.regionDisplay.tex)) this.gl.deleteTexture(layer.regionDisplay.tex);
        layer.regionDisplay = undefined;
      }
    }
  }

  // ── Partial compositing during a brush stroke (partial-composite.ts) ──
  /** Bumped by every render request other than the stroke's own dabs. */
  private renderGen = 0;
  /** The brush stroke whose damage is being tracked (beginStroke). The
   *  gradient tool reuses `activeStroke` and repaints anywhere, so only this
   *  exact object counts. */
  private damageStroke: object | null = null;
  /** Everything the stroke texture has held this stroke, in doc px: grows
   *  only, so pixels a later redraw removed are still re-composited. */
  private strokeDamage: Rect | null = null;
  /** The state the stage was last composited in. */
  private lastFrame: { stroke: object | null; gen: number } | null = null;

  /**
   * What the compositor needs to plan this frame's stage (partial-composite.ts):
   * the doc-space area on screen, whether anything changed since the last
   * composite besides a plain brush stroke's pixels, and that stroke's
   * damage. "Unchanged" is the engine's to say: every edit to the pixels or
   * the tree asks for a render (`renderGen`), and any other interaction —
   * transform, liquify, smudge, adjustment preview, colour drop, gradient, wet
   * paint settling, an impasto stroke — counts as a change every frame.
   */
  private stageFrame(viewport: ViewportState, viewSize: Size): StageFrame {
    const s = this.activeStroke;
    const tracked = s !== null && s === this.damageStroke && !s.heightSnap;
    if (tracked) {
      const b = this.brushEngine.strokeBounds;
      const tail = this.tailPreviewLive ? this.tailPreviewRect : null;
      this.strokeDamage = unionRects(unionRects(this.strokeDamage, b ? this.clampToDoc(b) : null), tail);
    }
    const last = this.lastFrame;
    this.lastFrame = { stroke: s, gen: this.renderGen };
    const quiet = (s === null ? !this.interactionActive : tracked && !this.smudgeState) && !this.wetSession;
    // An object edit (v0.228.9) is a change, but a bounded one: when it is the
    // only thing since the last composite, composite just its rect.
    const od = this.objectDamage;
    this.objectDamage = null;
    const objectOnly = !!od && quiet && s === null && !!last && last.stroke === null && last.gen === od.before && od.after === this.renderGen;
    const unchanged = objectOnly || (quiet && !!last && last.stroke === s && last.gen === this.renderGen);
    return {
      visible: this.visibleDocRect(viewport, viewSize),
      unchanged,
      damage: tracked ? this.strokeDamage : objectOnly ? od!.rect : null,
    };
  }

  /** Bounding box, in doc px, of the document area the view shows (clamped
   *  to the document; null when none of it is on screen). */
  private visibleDocRect(viewport: ViewportState, viewSize: Size): Rect | null {
    const doc = { width: this.doc.width, height: this.doc.height };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [cx, cy] of [[0, 0], [viewSize.width, 0], [0, viewSize.height], [viewSize.width, viewSize.height]]) {
      const p = screenToDocument({ x: cx, y: cy }, viewport, viewSize, doc);
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    const x = Math.max(0, Math.floor(x0));
    const y = Math.max(0, Math.floor(y0));
    const w = Math.min(doc.width, Math.ceil(x1)) - x;
    const h = Math.min(doc.height, Math.ceil(y1)) - y;
    return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
  }

  /**
   * The stage's render factor. Zoomed out, a level of detail below 1 (see the
   * first branch). Zoomed in, a supersample for crisp text: ~the integer zoom, capped
   * so the compositor's (and text layers') larger buffers stay within a VRAM
   * budget — big documents fall back to 1 (no supersample) rather than risk OOM.
   * Only when a visible text layer exists: the stage is the whole document at
   * ss² the pixels, every frame, and a document without text gains nothing
   * from it (artist report 2026-11-03: every brush lagged once zoomed in past
   * 125% to ink small details — GPU fill per frame tripled).
   */
  private computeSuperSample(scale: number, viewSize: Size): number {
    if (scale < 1) {
      // Zoomed out: a level of detail (v0.215.3, partial-composite.ts). The
      // stage keeps at least one pixel per device pixel, so the screen shows
      // what it showed before while every composite touches 4× or 16× fewer.
      if (!partialComposite.lod) return 1;
      const dpr = this.canvas.width / Math.max(1, viewSize.width);
      const f = lodFactor(scale, dpr);
      return f < 1 && treeAllowsLod(this.doc.layers) ? f : 1;
    }
    if (scale <= 1.25) return 1;
    if (!flattenPaintLayers(this.doc.layers).some((l) => l.visible && this.isCrisp(l))) return 1;
    const area = this.doc.width * this.doc.height;
    const budget = 512 * 1024 * 1024; // ~6 doc-buffers worth at the chosen ss
    let ss = Math.min(3, Math.ceil(scale - 1e-3));
    while (ss > 1 && 6 * ss * ss * area * 4 > budget) ss--;
    return ss;
  }

  /**
   * An all-vector path layer drawn by the 2D canvas at `ss`× (fills and plain
   * strokes, in order): its sharp display texture when zoomed in, the way a
   * text layer gets one. Null when the canvas cannot be made.
   */
  private drawVectorLayer(layer: Layer, ss: number): HTMLCanvasElement | null {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(this.doc.width * ss));
    canvas.height = Math.max(1, Math.round(this.doc.height * ss));
    // CPU raster (see renderPathRect): region redraws must match it exactly.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.scale(ss, ss);
    this.drawShapes(ctx, layer, layer.paths ?? [], this.clipsOf(layer));
    return canvas;
  }

  /**
   * Keep each text layer's display texture (a supersampled render of its specs)
   * in sync with `ss` — regenerate when the factor or the text changed; free it
   * at ss=1 or for non-text layers. The compositor samples it for crisp zoom.
   */
  private ensureTextDisplay(ss: number): void {
    const gl = this.gl;
    const drop = (l: Layer) => {
      if (l.displayTexture) {
        gl.deleteTexture(l.displayTexture);
        l.displayTexture = undefined;
        l.displayScale = undefined;
      }
    };
    for (const layer of flattenPaintLayers(this.doc.layers)) {
      if (ss <= 1 || !this.isCrisp(layer)) {
        drop(layer);
        continue;
      }
      if (layer.displayScale === ss && layer.displayTexture) continue;
      const canvas = isTextLayer(layer)
        ? rasterizeTexts(layer.texts ?? [], this.doc.width, this.doc.height, ss).canvas
        : this.drawVectorLayer(layer, ss);
      if (!canvas) {
        drop(layer);
        continue;
      }
      if (!layer.displayTexture) layer.displayTexture = createTexture(gl, canvas.width, canvas.height);
      gl.bindTexture(gl.TEXTURE_2D, layer.displayTexture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, colorFormatOf(gl).internalFormat, gl.RGBA, colorFormatOf(gl).type, canvas);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, null);
      // Scene-linear docs: decode the sRGB raster to linear (transient FBO, since
      // the display texture has no persistent render target of its own).
      if (isFloatColor(gl)) {
        const fbo = createFramebuffer(gl, layer.displayTexture);
        this.compositor.linearizeUpload(fbo, canvas.width, canvas.height);
        gl.deleteFramebuffer(fbo);
      }
      layer.displayScale = ss;
    }
  }

  dispose(): void {
    if (this.isDisposed) return; // idempotent: a double-dispose would double-delete
    this.isDisposed = true;
    if (debugHooks.liveEngine === this) debugHooks.liveEngine = null;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    if (!this.contextLost) {
      if (this.transformState) {
        this.disposeTransformTargets(this.transformState);
        this.transformState = null;
      }
      if (this.adjustState) {
        this.gl.deleteFramebuffer(this.adjustState.originalFbo);
        this.gl.deleteTexture(this.adjustState.originalTexture);
        this.adjustState = null;
      }
      // A Liquify session open at teardown (review F26): its snapshot was
      // only freed by end/cancel, so it outlived the engine.
      if (this.liquifyState) {
        this.freeLiquifyTargets(this.liquifyState);
        this.liquifyState = null;
      }
      for (const [surface, p] of this.pendingPacks) surface.cancelPack(p.pack);
      this.pendingPacks.clear();
      for (const id of [...this.posedLayers.keys()]) this.dropPosedLayer(id);
      destroyDocument(this.gl, this.doc);
      // Layers freed their tiles above; drop the (now empty) pages and program.
      atlasFor(this.gl).dispose();
      resetAtlas(this.gl);
      disposeGpuPool(this.gl);
      this.compositor.dispose();
      this.adjustRenderer.dispose();
      this.liquifyRenderer.dispose();
      this.brushEngine.dispose();
      this.smudgeRenderer.dispose();
      this.settleRenderer.dispose();
      this.wetRenderer.dispose();
      this.freeSnapshot(this.wetBefore);
      this.freeSnapshot(this.smudgeBefore);
      this.wetBefore = this.smudgeBefore = null;
      this.releaseThumbnails(true);
      this.heightRenderer.dispose();
      this.panelRenderer.dispose();
      this.gl.deleteFramebuffer(this.strokeFramebuffer);
      this.gl.deleteTexture(this.strokeTexture);
      this.dropPreciseStroke();
      this.scratchTarget.release();
      if (this.idleTimer !== null) clearTimeout(this.idleTimer);
      this.idleTimer = null;
      this.dropTailPreview();
      if (this.selectionTexture) this.gl.deleteTexture(this.selectionTexture);
    }
    // Hand the context back now (v0.241.11). WebKit (every iPad browser)
    // keeps a context, and its GPU memory, until the canvas is garbage
    // collected; a few drawings opened in a row piled them up until the
    // device reset graphics and the next drawing failed to compile its
    // shaders ("gl.createShader returned null"). A context lost for real is
    // handed back too (v0.267.0): it still counted as live, and the next
    // drawing waits for none to be live (`whenEditorReleased`).
    releaseGl(this.gl);
  }

  private strokeOverlay(): ActiveStrokeState | undefined {
    // Wet paint preview: the suspended pigment (still moving in the sim, not
    // yet settled into the layer) composites like a live stroke over its
    // layer. A real active stroke wins the single overlay slot; suspended
    // paint reappears on lift (rare to overlap, and settle keeps running).
    if (!this.activeStroke) {
      // Preview = suspended paint + the wet-paper veil (display only).
      // Only the active rect can hold suspended paint (see applyWetExtent).
      const active = this.wetSession ? this.clampToDoc(this.wetSession.bounds) : null;
      const suspended = this.wetSession ? this.wetRenderer.previewTexture(active ?? undefined) : null;
      if (this.wetSession && suspended) {
        return {
          texture: suspended,
          opacity: 1,
          erase: false,
          blendMode: 'normal',
          layerId: this.wetSession.layerId,
          // Wet-rect allocation: the suspended texture covers only this
          // doc-space rect — the compositor positions it with a sub-rect
          // matrix instead of assuming doc alignment.
          rect: this.wetRenderer.suspendedRect,
        };
      }
      return undefined;
    }
    return {
      texture:
        this.tailPreviewLive && this.tailPreview
          ? this.tailPreview.texture
          : this.activeStroke.buffer?.texture ?? this.strokeTexture,
      opacity: this.activeStroke.opacity,
      erase: this.activeStroke.erase,
      blendMode: this.activeStroke.blendMode,
      layerId: this.activeStroke.layerId,
      maskTarget: this.activeStroke.maskTarget,
      key: this.activeStroke,
    };
  }

  /** Clamp stroke bounds to the document, padded and integer-aligned. */
  private clampToDoc(b: { minX: number; minY: number; maxX: number; maxY: number }): Rect | null {
    const pad = 2;
    const x = Math.max(0, Math.floor(b.minX - pad));
    const y = Math.max(0, Math.floor(b.minY - pad));
    const x2 = Math.min(this.doc.width, Math.ceil(b.maxX + pad));
    const y2 = Math.min(this.doc.height, Math.ceil(b.maxY + pad));
    if (x2 <= x || y2 <= y) return null;
    return { x, y, width: x2 - x, height: y2 - y };
  }

  /**
   * Build the history entry for a region snapshot, tile-diffed (tile-history
   * phases 2–3): the region is split along the 256² grid and only *changed*
   * tiles are retained, so a small edit inside a huge dirty rect (a fill's
   * bbox, a transform's full-doc rect) costs its tiles, not the rect. Falls
   * back to the plain region entry when changed tiles cover ≥75% of the rect.
   * Drop-in shape for the composite entries (text/path/rasterize wrappers).
   */
  private buildRegionEntry(
    layer: Layer,
    rect: Rect,
    before: Uint8Array | Float32Array,
    after: Uint8Array | Float32Array,
    mask = false,
  ): HistoryEntry {
    const tiles = diffRegionTiles(rect, before, after);
    const read = this.historyReader(layer, mask);
    if (tiles) return createTileSnapshotEntry(this.gl, layer, tiles, read, () => this.contentChanged(), mask);
    return createLayerRegionEntry(this.gl, layer, rect, before, after, read, () => this.contentChanged(), mask);
  }

  /**
   * How a history entry reads a layer's current pixels back to patch its
   * changed-pixel delta on undo/redo. Null for text/path layers: they
   * re-render outside history (e.g. while a text object is being edited), so
   * their entries keep full before/after snapshots instead.
   */
  private historyReader(layer: Layer, mask = false): ((rect: Rect) => Uint8Array | Float32Array) | null {
    if (!mask && (isTextLayer(layer) || isPathLayer(layer))) return null;
    return (rect) => this.readLayerRegion(layer, rect, mask);
  }

  /** Read a layer region. Returns Float32Array (0..1) on float color buffers,
   *  else Uint8Array (0..255) — readPixels can't return bytes from a float FBO. */
  /** A layer's pixels with its smart filters applied (full canvas), or null
   *  when it has none to run. */
  private readFilteredPixels(layer: Layer, withStyles = true): Uint8Array | Float32Array | null {
    const styled = withStyles && hasActiveStyles(layer.styles);
    if (!layer.filters?.length && !styled) return null;
    const gl = this.gl;
    const tex = createTexture(gl, this.doc.width, this.doc.height);
    const fbo = createFramebuffer(gl, tex);
    try {
      // Styles are drawn around the filtered pixels, so their bake covers both.
      const ok = styled
        ? this.compositor.bakeStylesInto(layer, this.doc, fbo)
        : this.compositor.bakeFilteredInto(layer, this.doc, fbo);
      if (!ok) return null;
      return this.readFramebufferRegion(fbo, this.fullRect());
    } finally {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
  }

  /** Pattern fill layers in the document (their params), visible or not. */
  private patternFillParams(): AdjustmentParams[] {
    return flattenPaintLayers(this.doc.layers)
      .filter((l) => l.adjustmentKind === 'pattern-fill')
      .map((l) => l.adjustmentParams ?? {});
  }

  /** Every pattern fill's image decoded? Bakes and exports wait for this:
   *  before then a pattern renders as nothing. */
  fillsReady(): boolean {
    return this.patternFillParams().every((p) => this.adjustRenderer.isPatternReady(p));
  }

  /** Resolve once every pattern fill's image has decoded (starts the decodes). */
  async patternsReady(): Promise<void> {
    await this.adjustRenderer.patternsReady(this.patternFillParams());
  }

  /** A fill layer's own pixels (no mask, full opacity), in the layer pixel
   *  format — for exporting it to formats that can't carry the recipe. */
  private renderFillPixels(layer: Layer): Uint8Array | Float32Array | null {
    if (!layer.adjustmentKind || !isFillKind(layer.adjustmentKind)) return null;
    const gl = this.gl;
    const tex = createTexture(gl, this.doc.width, this.doc.height);
    const fbo = createFramebuffer(gl, tex);
    try {
      this.adjustRenderer.apply(layer.adjustmentKind, layer.adjustmentParams ?? {}, tex, fbo, this.doc, null);
      return this.readFramebuffer(fbo, this.doc.width, this.doc.height);
    } finally {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
  }

  /** Read a whole off-screen framebuffer (`w×h`) in the layer pixel format. */
  private readFramebuffer(framebuffer: WebGLFramebuffer, w: number, h: number): Uint8Array | Float32Array {
    return this.readLayerRegion({ framebuffer } as Layer, { x: 0, y: 0, width: w, height: h });
  }

  /** Bytes of Photoshop data the layers and groups carry (psd-meta.ts). */
  psdDataBytes(): number {
    let bytes = 0;
    this.forEachPsdNode((n) => (bytes += n.psd!.raw.size));
    return bytes;
  }

  /**
   * Drop every layer's and group's Photoshop data (Image ▸ Remove Photoshop
   * data, v0.241.24); returns the bytes freed. Pixels and everything else stay;
   * PSD export then writes these layers as a new file would. The next save
   * stores the nodes without it (each save re-reads `psd` from the layers).
   */
  dropPsdData(): number {
    let bytes = 0;
    this.forEachPsdNode((n) => {
      bytes += n.psd!.raw.size;
      delete n.psd;
    });
    return bytes;
  }

  /**
   * How a path stroke without its own brush copy finds one (R5): exactly as
   * before v0.241.26 — the built-in presets, else the first one, which is
   * what such a path was always drawn with (a library brush's id included).
   * A preset whose look changed since resolves as it was (getPresetAsBefore).
   */
  private readonly resolveBrush: BrushResolver = getPresetAsBefore;

  /** The first font a text layer uses that is missing here, or null (R5). */
  private missingFontIn(layer: Layer): string | null {
    const missing = this.options.fontMissing;
    if (!missing || !layer.texts) return null;
    for (const t of layer.texts) {
      if (missing(t.fontFamily)) return t.fontFamily;
      for (const r of t.runs ?? []) if (r.fontFamily && missing(r.fontFamily)) return r.fontFamily;
    }
    return null;
  }

  /**
   * Fonts arrived or went (the app calls this when the browser finishes
   * loading fonts): re-check missing fonts for the Layers panel, and let the
   * crisp zoom display redraw text whose font is now here. The stored pixels
   * stay until the text is edited.
   */
  fontsChanged(): void {
    for (const layer of flattenPaintLayers(this.doc.layers)) {
      if (!layer.texts) continue;
      layer.displayScale = undefined;
      if (layer.regionDisplay) layer.regionDisplay.key = '';
    }
    this.layersChanged();
    this.options.onNeedsRender?.();
  }

  /** The font a text layer is missing here (it shows its stored pixels), or null. */
  missingFontOf(id: string): string | null {
    const layer = this.paintLayerById(id);
    return layer ? this.missingFontIn(layer) : null;
  }

  /** Refuse an edit of a text layer whose font is missing; tells the app. */
  private refuseMissingFont(layer: Layer): boolean {
    const family = this.missingFontIn(layer);
    if (!family) return false;
    this.options.onMissingFont?.(family, layer.id);
    return true;
  }

  /** Drawn crisp from its objects at zoom — unless its font is missing (R5). */
  private isCrisp(layer: Layer): boolean {
    return isCrispObjectLayer(layer) && !this.missingFontIn(layer);
  }

  /** Every font family the drawing's text uses (objects and runs), for saving its fonts (R5). */
  usedFontFamilies(): string[] {
    const out = new Set<string>();
    for (const layer of flattenPaintLayers(this.doc.layers)) {
      for (const t of layer.texts ?? []) {
        out.add(t.fontFamily);
        for (const r of t.runs ?? []) if (r.fontFamily) out.add(r.fontFamily);
      }
    }
    return [...out];
  }

  /** Every path spec in the drawing: path layers and symbol masters. */
  private allPathSpecs(): PathSpec[] {
    const out: PathSpec[] = [];
    for (const layer of flattenPaintLayers(this.doc.layers)) if (layer.paths) out.push(...layer.paths);
    for (const def of this.symbolLib) out.push(...def.master);
    return out;
  }

  /**
   * Freeze every path saved before paths kept their brush (R5,
   * stroke/path-brush.ts) to the brush it was drawn with; returns how many
   * changed, so the caller can save them. No undo step and no redraw: a
   * frozen path draws exactly as it did (the same lookup, now kept).
   */
  freezePathBrushes(): number {
    let n = 0;
    const resolve = this.resolveBrush;
    const freeze = (specs: PathSpec[]): PathSpec[] =>
      specs.map((spec) => {
        const f = freezeStroke(spec, resolve);
        if (!f) return spec;
        n++;
        return f;
      });
    for (const layer of flattenPaintLayers(this.doc.layers)) if (layer.paths?.length) layer.paths = freeze(layer.paths);
    this.symbolLib = this.symbolLib.map((def) => ({ ...def, master: freeze(def.master) }));
    return n;
  }

  /**
   * The custom brush tips and grains the drawing must carry so it redraws
   * the same where they are not installed (R5): those its paths' brushes
   * use, plus the paper's grain. As base64 of their raw bytes; an id not
   * registered here (nothing to copy) is left out.
   */
  brushAssetsForSave(paperGrainId?: string): { kind: 'tip' | 'grain'; id: string; name?: string; data: string }[] {
    const { tips, grains } = customAssetIds(this.allPathSpecs(), isBuiltinTip, isBuiltinGrain);
    if (paperGrainId && !isBuiltinGrain(paperGrainId)) grains.add(paperGrainId);
    const out: { kind: 'tip' | 'grain'; id: string; name?: string; data: string }[] = [];
    for (const id of [...tips].sort()) {
      const data = customTipData(id);
      if (data) out.push({ kind: 'tip', id, data });
    }
    for (const id of [...grains].sort()) {
      const g = customGrainData(id);
      if (g) out.push({ kind: 'grain', id, name: g.name, data: g.data });
    }
    return out;
  }

  /**
   * Layers whose Photoshop record is still stored in full (imported before
   * v0.241.24), for compacting in the background (storage/psd/compact-old.ts).
   * `plain`: a raster layer, so its pixels came from decoding that record.
   * Groups are left out: their records carry no pixels.
   */
  psdCompactTargets(): { id: string; raw: Blob; plain: boolean }[] {
    const out: { id: string; raw: Blob; plain: boolean }[] = [];
    this.forEachPsdNode((n) => {
      if (isGroup(n) || n.psd!.compact || n.psd!.raw.size === 0) return;
      out.push({ id: n.id, raw: n.psd!.raw, plain: !n.adjustmentKind && !isTextLayer(n) && !isPathLayer(n) });
    });
    return out;
  }

  /**
   * Swap in a layer's compacted record — only if the layer is still here with
   * the very record that was compacted (an edit, an undo or Remove Photoshop
   * data in between wins). The signatures stay: they describe the pixels.
   */
  replacePsdRecord(id: string, was: Blob, raw: Blob, slim: boolean): boolean {
    const node = this.findNode(id)?.node;
    if (!node?.psd || node.psd.raw !== was) return false;
    node.psd = { ...node.psd, raw, compact: true, ...(slim ? { slim: true as const } : {}) };
    return true;
  }

  private forEachPsdNode(fn: (n: LayerNode) => void): void {
    const walk = (nodes: LayerNode[]) => {
      for (const n of nodes) {
        if (n.psd) fn(n);
        if (isGroup(n)) walk(n.children);
      }
    };
    walk(this.doc.layers);
  }

  /** A layer's (or its mask's) pixels as saved, hashed — see psd-meta.ts. */
  private psdSig(layer: Layer, mask = false): string {
    const raw = this.readLayerRegion(layer, this.fullRect(), mask);
    // 8-bit: the premultiplied bytes are what a save → reload gives back
    // exactly, so they are hashed as read (converting them was most of the
    // cost of opening a big PSD). Float: hashed as a save writes them.
    const px = raw instanceof Float32Array ? pixelsToStraight8(raw, mask) : raw;
    return `${PSD_SIG_V}${wordHash(px)}`;
  }

  /** Does `layer` still match a stored fingerprint? Fingerprints from before
   *  the fast hash (no version prefix) are checked the old way. */
  private psdSigMatches(layer: Layer, sig: string | undefined, mask = false): boolean {
    if (!sig) return false;
    if (sig.startsWith(PSD_SIG_V)) return this.psdSig(layer, mask) === sig;
    const px = pixelsToStraight8(this.readLayerRegion(layer, this.fullRect(), mask), mask);
    return tileHash(new Uint8Array(px.buffer, px.byteOffset, px.byteLength)) === sig;
  }

  private readLayerRegion(layer: Layer, rect: Rect, mask = false): Uint8Array | Float32Array {
    // A tiled layer is read from its tiles: saves, undo and CPU tools never
    // make it dense (layer-surface.ts).
    const surface = mask ? maskSurface(layer) : colorSurface(layer);
    if (surface?.isTiled) return surface.readRegion(rect);
    return this.readFramebufferRegion(mask ? layer.maskFramebuffer! : layer.framebuffer, rect);
  }

  /** readPixels of `rect` from any framebuffer, in the colour format's type. */
  private readFramebufferRegion(framebuffer: WebGLFramebuffer, rect: Rect): Uint8Array | Float32Array {
    const gl = this.gl;
    const n = rect.width * rect.height * 4;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    let pixels: Uint8Array | Float32Array;
    if (isFloatColor(gl)) {
      pixels = new Float32Array(n);
      readFloat(gl, rect.x, rect.y, rect.width, rect.height, pixels);
    } else {
      pixels = new Uint8Array(n);
      gl.readPixels(rect.x, rect.y, rect.width, rect.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return pixels;
  }

  private clearStrokeBuffer(framebuffer: WebGLFramebuffer = this.strokeFramebuffer): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Rebuild all GPU resources after a restored context. Pixel contents are
   * lost — once persistence lands (Phase 8) this will reload from the saved
   * document instead of starting blank. */
  private reinitialize(): void {
    const gl = createGl(this.canvas, this.options.offscreen ? 'offscreen-engine' : 'editor');
    if (!gl) return;
    this.gl = gl;
    installGlErrorAssert(gl);
    this.activeColorDepth = configureColorFormat(gl, this.options.colorDepth ?? DEFAULT_COLOR_DEPTH).depth;
    // Old entries reference textures from the lost context.
    this.history.clear();
    this.selectionBase = null;
    this.selectionWorking = null;
    this.selectionTexture = null;
    this.transformState = null;
    this.smudgeState = null;
    this.mixerLoadedKey = null; // the reservoir texture went with the context
    this.mixerPatchReady = false; // …and so did the loaded patch
    this.gradientActive = false;
    this.adjustState = null;
    this.liquifyState = null;
    this.compositor = new Compositor(gl);
    this.adjustRenderer = new AdjustmentRenderer(gl);
    // An imported fill pattern decodes asynchronously: redraw when it lands.
    this.adjustRenderer.onAsyncReady = () => this.options.onNeedsRender?.();
    // Let the compositor run adjustment-layer passes through the same renderer.
    this.compositor.adjust = this.adjustRenderer;
    this.activeColorSpace = applyColorSpace(gl, this.options.colorSpace ?? DEFAULT_COLOR_SPACE);
    this.compositor.displayP3 = this.activeColorSpace === 'display-p3';
    this.liquifyRenderer = new LiquifyRenderer(gl);
    this.brushEngine = new BrushEngine(gl);
    this.smudgeRenderer = new SmudgeRenderer(gl);
    this.settleRenderer = new SettleRenderer(gl);
    this.wetRenderer = new WetRenderer(gl);
    this.applyPigmentModel(); // the new renderers start on model 1
    this.wetBefore = this.smudgeBefore = null; // their handles died with the old context
    this.releaseThumbnails(false);
    primeFloatReads(gl); // once per context, never per read (v0.253.3)
    this.heightRenderer = new HeightRenderer(gl);
    // Panel masks are derived, so a lost context needs no recovery — just a
    // fresh cache. They rebuild from each group's outline on the next frame.
    this.panelRenderer = new PanelRenderer(gl);
    // Rebuild at the size the document HAD, not the constructor's: a resize or
    // image scale since opening changed it, and `options.docWidth/Height` never
    // follow (a resized drawing came back at its opening size).
    const { width, height } = this.doc;
    resetAtlas(gl); // the lost context took the tile pages with it
    resetGpuPool(gl); // and the pooled copies (v0.253.5)
    this.doc = createDocument(gl, width, height, this.backgroundFill());
    this.strokeTexture = createTexture(gl, width, height);
    this.strokeFramebuffer = createFramebuffer(gl, this.strokeTexture);
    // The lost context took the old scratch and preview: forget them, don't delete.
    this.scratchTarget = new LazyTarget(gl, () => ({ width: this.doc.width, height: this.doc.height }));
    this.preciseStroke = null;
    this.tailPreview = null;
    this.tailPreviewLive = false;
    this.tailPreviewRect = null;
    this.clearStrokeBuffer();
    this.activeLayerId = this.doc.layers[1]?.id ?? this.doc.layers[0]?.id ?? null;
    this.emitLayers();
  }
}

// ── Module helpers ──

/** Tight bounds of the non-transparent pixels, or null if fully transparent. */
function contentBounds(pixels: Uint8Array | Float32Array, w: number, h: number): Rect | null {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pixels[(y * w + x) * 4 + 3] !== 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Copy a rect of tightly packed RGBA rows out of a full-width pixel buffer. */
/**
 * Thumbnail readback → straight-alpha sRGB bytes for ImageData. Divisor is
 * 255/a at both depths: float a∈[0,1] & rgb∈[0,1], byte a∈[0,255] &
 * rgb∈[0,255] both give 255·rgb/a.
 */
function thumbnailPixels(pixels: Uint8Array | Float32Array, float: boolean): Uint8ClampedArray {
  const scale = float ? 255 : 1;
  const out = new Uint8ClampedArray(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    const k = a > 0 ? 255 / a : 0;
    if (float && a > 0) {
      // Scene-linear documents store linear light; ImageData is sRGB. Before
      // v0.197.0 the thumbnail skipped this, so every float-document
      // thumbnail was darker than the canvas in the midtones. The table
      // version gives the same bytes, without three Math.pow per pixel.
      out[i] = linearToSrgbByte(pixels[i] / a);
      out[i + 1] = linearToSrgbByte(pixels[i + 1] / a);
      out[i + 2] = linearToSrgbByte(pixels[i + 2] / a);
    } else {
      out[i] = pixels[i] * k;
      out[i + 1] = pixels[i + 1] * k;
      out[i + 2] = pixels[i + 2] * k;
    }
    out[i + 3] = a * scale;
  }
  return out;
}

function extractRegion<T extends Uint8Array | Float32Array>(
  pixels: T,
  fullWidth: number,
  rect: Rect,
): T {
  const out = (pixels instanceof Float32Array
    ? new Float32Array(rect.width * rect.height * 4)
    : new Uint8Array(rect.width * rect.height * 4)) as T;
  for (let row = 0; row < rect.height; row++) {
    const src = ((rect.y + row) * fullWidth + rect.x) * 4;
    out.set(pixels.subarray(src, src + rect.width * 4), row * rect.width * 4);
  }
  return out;
}

/** Un-premultiply GPU pixels into a 2D canvas (doc orientation). Accepts byte
 *  (0..255) or float (0..1) RGBA; emits 8-bit ImageData either way.
 *
 *  `raw` (masks): dump the buffer verbatim (just ×255 for floats) — no
 *  un-premultiply, no linear→sRGB. Masks are COVERAGE, not colour, and their
 *  load path re-uploads the bytes raw; the save transform must be the exact
 *  inverse or every save/load cycle drifts the mask (pre-v0.134.5 bug: float
 *  docs sRGB-encoded coverage on save but uploaded it raw, brightening the
 *  mask on every reopen-edit-save cycle). */
/** A GPU readback → 8-bit straight RGBA, exactly as a save writes it (so a
 *  hash of this is stable across save → reload). `raw` = a mask (no colour). */
/** Version prefix of a PSD layer fingerprint (psdSig); unprefixed = v0.201.0's. */
const PSD_SIG_V = 'w1:';

function pixelsToStraight8(pixels: Uint8Array | Float32Array, raw = false): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length);
  const float = pixels instanceof Float32Array; // float is 0..1 linear-light
  const scale = float ? 255 : 1;
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3]; // 0..255 (byte) or 0..1 (float)
    if (raw) {
      out[i] = pixels[i] * scale;
      out[i + 1] = pixels[i + 1] * scale;
      out[i + 2] = pixels[i + 2] * scale;
    } else if (float) {
      // Scene-linear: un-premultiply, then encode linear→sRGB for the 8-bit image.
      const inv = a > 0 ? 1 / a : 0;
      out[i] = linearToSrgb(pixels[i] * inv) * 255;
      out[i + 1] = linearToSrgb(pixels[i + 1] * inv) * 255;
      out[i + 2] = linearToSrgb(pixels[i + 2] * inv) * 255;
    } else {
      const k = a > 0 ? 255 / a : 0; // un-premultiply → straight 0..255 (byte a is 0..255)
      out[i] = pixels[i] * k;
      out[i + 1] = pixels[i + 1] * k;
      out[i + 2] = pixels[i + 2] * k;
    }
    out[i + 3] = a * scale;
  }
  return out;
}

function pixelsToCanvas(
  pixels: Uint8Array | Float32Array,
  width: number,
  height: number,
  raw = false,
): HTMLCanvasElement {
  const out = pixelsToStraight8(pixels, raw);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for export');
  ctx.putImageData(new ImageData(out, width, height), 0, 0);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('canvas.toBlob returned null'))),
      type,
      quality,
    );
  });
}

/** A transform that leaves every pixel where it was. */
function isIdentityTransform(t: DocTransform): boolean {
  return t.dx === 0 && t.dy === 0 && t.scale === 1 && t.rotation === 0 && (t.scaleY === undefined || t.scaleY === 1);
}

/** Panel borders keep a copy of the Millipen they are drawn with (R5). */
function millipenCopy(): { brush: BrushSettings } {
  return { brush: snapshotBrush(getPreset('manga-millipen')) };
}

/**
 * Layers redrawn sharp at the current zoom from their specs (a supersampled
 * display texture): text, and path layers drawn entirely as vector — fills and
 * plain strokes. A path with a brush stroke is pixels from the brush engine,
 * so its layer keeps the plain texture.
 */
function isCrispObjectLayer(layer: Layer): boolean {
  if (isTextLayer(layer)) return true;
  return isPathLayer(layer) && (layer.paths ?? []).every(isVectorSpec);
}

/** `r` grown by `m` on every side. */
function growRect(r: Rect | null, m: number): Rect | null {
  return r && { x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m };
}

/** Moves given by `shapeMotionId`, sorted into their layers. */
function shapeMovesByLayer(shapes: Record<string, MotionAt> | undefined): Map<string, Map<string, MotionAt>> {
  const out = new Map<string, Map<string, MotionAt>>();
  for (const [key, move] of Object.entries(shapes ?? {})) {
    const at = splitShapeId(key);
    if (!at) continue;
    const own = out.get(at.layerId) ?? new Map<string, MotionAt>();
    out.set(at.layerId, own.set(at.id, move));
  }
  return out;
}

/** `r` grown by `m` doc px on every side, kept inside the document. */
function growRectInDoc(r: Rect, m: number, doc: Size): Rect {
  const x = Math.max(0, r.x - m);
  const y = Math.max(0, r.y - m);
  return { x, y, width: Math.min(doc.width, r.x + r.width + m) - x, height: Math.min(doc.height, r.y + r.height + m) - y };
}

/**
 * Mean of premultiplied RGBA pixels (`px` = n×4), or null when every pixel is
 * fully transparent. Premultiplied, so the colour of the mean is alpha
 * weighted: un-premultiplying it gives the colour the pixels show, not one
 * greyed by transparent ones.
 */
export function averagePremultiplied(px: ArrayLike<number>): [number, number, number, number] | null {
  const n = Math.floor(px.length / 4);
  let r = 0, g = 0, b = 0, a = 0;
  for (let i = 0; i < n * 4; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; a += px[i + 3]; }
  if (n === 0 || a <= 0) return null;
  return [r / n, g / n, b / n, a / n];
}
