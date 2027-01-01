import { CURRENT_PIGMENT_MODEL, pigmentModelOf, storedPigmentModel } from '../../engine/color/pigment-model';
import { CURRENT_ADD_MODEL, addModelOf, storedAddModel } from '../../engine/color/add-model';
import { cloneMotion, type AnimMotion } from '../../engine/anim/motion';
import { handleRouteKey, routePoint, routeShown } from '../../state/animation-route';
import { createPivotTool } from './pivot-tool';
import { createRouteTool } from './route-tool';
import { drawInSpace, editSpace, REST_SPACE, respace, shapeInLayer, shownPaths, type EditSpace } from './shape-pose-view';
import { motionTarget, restoreMotion, setPositionAtPlayhead, targetMotion, targetSpace, valueAtPlayhead } from '../../state/animation-motion';
import { bindPigmentModel } from '../../state/pigment-mixing';
import { bindAddModel } from '../../state/add-blending';
import { drawingSounds } from '../../audio/drawing-sounds';
import { hideTextHint, textHintShown, textHintWords } from '../../state/text-hint';
import { strokeSound } from '../../state/drawing-sounds-store';
import { dipInkFor, dipNib, setInkLevel } from '../../state/dip-ink-store';
import { glContextSummary, glOf, releaseGlOf, releasedOnPurpose } from '../../engine/renderer/gl-contexts';
import { logHealth, lossDetail } from '../../utils/diagnostics';
import { checkStorage, describeStorage, requestPersistentStorage, warningOnce } from '../../storage/storage-health';
import { createStallMonitor, stallDetail } from '../../utils/stall-monitor';
import { isIdentity as isEachIdentity, transformEach, type TransformEachOptions } from '../../engine/vector/transform-each';
import { againMap, isIdentityMap, type AgainStep } from '../../engine/vector/transform-again';
import { SAME_KINDS, selectSame as sameAs } from '../../engine/vector/select-same';
import { mergeNotice } from '../../engine/vector/merge-vectors';
import { deleteSelectedText, noteTextEditorOpen, setTextEditorHooks } from '../../state/text-delete-action';
import { rng as rngFrom } from '../../engine/vector/effects';
import { boxFrame, envelopeOf, flatEnvelope, latticeLines, relattice, withEnvelope, withoutEnvelope, type EnvelopeEffect } from '../../engine/vector/envelope';
import { addPin as addPuppetPin, movePin as movePuppetPin, newPuppet, pinsOnPage, puppetGrid, puppetOf, removePin as removePuppetPin, resetPins, storedPuppet, withPuppet, withoutPuppet, MAX_PINS, type PuppetEffect } from '../../engine/vector/puppet';
import { dabDiameterAt } from '../../engine/brush/brush-engine';
import { requireFeature, requireLayerRoom } from '../../state/features';
import type { Component } from 'solid-js';
import { createEffect, createSignal, For, on, onCleanup, onMount, Show, untrack } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { registerThumbnailer } from '../../state/navigator-store';
import { withoutTaper } from '../../engine/brush/brush-presets';
import { brushAssetsToStored } from '../../storage/brush-assets';
import { bindEmbedFonts, firstFamily, fontMissing, fontsForSave } from '../../state/drawing-fonts';
import { fillForNewPath, loadVectorStyle, recolorSpec, registerArtEditor, registerStyleEditor, restyleSpec, sameSpec, strokeForNewPath, styleFromSpec, vectorStyle, withArtOptions } from '../../state/vector-style-store';
import { shapeToSubpath } from '../../engine/vector/shape-paths';
import { drawVectorSpecs, type VectorContext } from '../../engine/vector/vector-paths';
import { hitTestSpecs, nextSelection, nodeAt, type NodeHit } from '../../engine/vector/hit-test';
import { attachPoints, closestPair, endPoint, isConnector, lanesUnder, nearestAttach, nearestTo, routeSubpath, toggleGlue, type ConnectorEnd } from '../../engine/vector/connectors';
import { expandToInstances, instanceMaster, instanceParts, makeSymbol, placeInstance, redefineSymbol, reinstance, soleInstance, unlinked } from '../../engine/vector/symbols';
import { deleteSymbol, libraryMaster, nextSymbolName, renameSymbol, symbolEntries, upsertSymbol } from '../../engine/vector/symbol-library';
import { adoptSymbols, registerSymbolLibrarySetter, setSymbolLibraryView } from '../../state/symbol-store';
import { setGlobalSwatchesView } from '../../state/swatch-store';
import { setArtBrushesView, setSelectedArtView } from '../../state/art-brush-store';
import { setPatternsView, setSelectedPatternView } from '../../state/pattern-store';
import { hasPattern, patternFromShapes, withPatternFill, withPlacement } from '../../engine/vector/pattern-fill';
import { expandPatternFill } from '../../engine/vector/pattern-expand';
import { PATTERN_PRESETS, patternPreset } from '../../engine/vector/pattern-presets';
import { collectColors, remapColors } from '../../engine/vector/recolor-artwork';
import { cleanWidths, locateOnStroke, pointAlong, removeWidthPoint, setWidthPoint, widthAt, withWidths, WIDTH_PROFILES } from '../../engine/vector/stroke-width';
import { allCorners, bakeCorners, centreDistance, cornerInfo, geometryOf, radiusAtDistance, setCornerRadius, type CornerInfo } from '../../engine/vector/live-corners';
import { applySwatch as applySwatchTo, linkedSwatch, newSwatchId, nextSwatchName, recolorLinked, sameColor, type GlobalSwatch } from '../../engine/vector/global-swatches';
import { objectsInRect } from '../../engine/vector/object-ops';
import { clipInfo, expandToUnits, flattenIds, groupAbove, inScope, listGroups, lockedShapeIds, scopeItems, unitGroupOf, unitsOf, type VectorNode } from '../../engine/vector/vector-tree';
import { blendOf, spineWalk } from '../../engine/vector/blend';
import { repeatOf, type RepeatOptions } from '../../engine/vector/repeat';
import { DEFAULT_LIVE_PAINT, faceAt, liveFaces, livePaintAt, livePaintFaceCount, livePaintOf, type LiveFace } from '../../engine/vector/live-paint';
import { dragView, profileIdsOf, solidFaceCount, solidFaces, solidOf, type SolidOptions } from '../../engine/vector/solid3d';
import { gridCamera, gridPlaneLines, onPlane, placeOnPlane, planeAtDepth, planeName, planeRect, PLANE_AXES, slideOnPlane, type Camera, type PlaneAxis, type PlaneMark } from '../../engine/vector/perspective-grid';
import { duplicateTree } from '../../engine/vector/duplicate-tree';
import type { VectorGroupInfo } from '../../engine/vector/vector-tree';
import { makeCompound, releaseCompound } from '../../engine/vector/compound';
import { buildSnapTargets, NO_HINT, snapMove, snapPoint, snapRotation, straightEdges, type Edge, type SnapHint, type SnapTargets } from '../../engine/vector/smart-snap';
import { geometryBox, handleAt, handlePoints, rotateAbout, rotateMap, scaleMap, sideShearMap, type Box, type HandleId as VselHandle } from '../../engine/vector/selection-transform';
import { widthModeLayer, startWidthMode, endWidthMode, fieldPointIndex, setFieldPointIndex, livePaintClear } from '../../state/vector-selection-store';
import { cutModeLayer, endCutMode, selectedAnchors, setSelectedAnchors, startCutMode, clearVectorSelection, enterIsolation, enterSymbolIsolation, exitIsolation, isolationScope, symbolEditScope, vectorIsolation, endGradientEdit, endNodeEdit, endShapeBuilder, gradientEditTarget, liveVectorSelection, nodeEditTarget, registerVectorSelectionActions, setVectorSelection, shapeBuilderLayer, startGradientEdit, startNodeEdit, startShapeBuilder, vectorSelection, vectorSelectionActions } from '../../state/vector-selection-store';
import { aimSpecGradient, gradientHandles, recolorGradient, withFillKind, invertAffine } from '../../engine/vector/gradient';
import { buildShapes, DIVIDE_MAX, pathfinder, pointInRegion, shapeFaces, type ShapeFace } from '../../engine/vector/pathfinder';
import { offsetSpec, outlineStrokeSpecs } from '../../engine/vector/offset';
import { canExpand, expandAppearance, expandDropsShadow, paintsOf, stackOf, withAppearance } from '../../engine/vector/appearance';
import { artFromShapes, hasArt, type ArtBrushKind } from '../../engine/vector/art-brush';
import { anchorCount, simplifySpec } from '../../engine/vector/simplify';
import { roundSpecCorners } from '../../engine/vector/round-corners';
import { closeSpec, joinSpecs } from '../../engine/vector/join';
import { anchorsInRect, averageAnchors, convertNode, deleteAnchors, deleteNode, dragNode, insertNode, joinAnchors, moveAnchors, nextAnchorSelection, type AnchorRef } from '../../engine/vector/node-edit';
import { cutSpecAt, knifeSpec, locateOnSpec, thinPolyline } from '../../engine/vector/cut';
import { fitFreehand } from '../../engine/vector/pencil';
import { blobMerge, blobShape, brushPressure, pressureMul, pressureProfile, type BlobPaint } from '../../engine/vector/blob-brush';
import type { WidthPoint } from '../../engine/vector/stroke-width';
import { useNavigate } from '@solidjs/router';
import { hexToRgb01, type Rgb, rgbBytesToHex, rgbToLinear } from '../../engine/color/color';
import { addFreeformPoint, fieldPointAt, fieldPointsDoc, hasField, meshLines, moveFieldPoint, removeFreeformPoint, resizeMesh, SPREAD_MAX, SPREAD_MIN, withFieldPoint } from '../../engine/vector/color-field';
import type { TextSpec } from '../../engine/text/text-renderer';
import { setConnectorLabel } from '../../state/connector-label-action';
import type { DocTransform, InitialNode, LayerMeta, SmudgeDab } from '../../engine/paint-engine';
import { docTransformAffine, EnginePixelsUnavailableError, EngineSaveStaleError, PaintEngine } from '../../engine/paint-engine';
import { initialPixelsReleased, releaseInitialPixels } from '../../engine/initial-pixels';
import { panelAt, panelOf, panelStrokeTarget } from '../../engine/panel/panel-target';
import type { ColorDepth, ColorSpace } from '../../engine/renderer/gl-utils';
import { GraphicsLostError } from '../../engine/renderer/gl-utils';
import { glTrail } from '../../engine/renderer/gl-trail';
import { circleThrough, drawGuides, guidesActive, RULER_PX, VP_HANDLE_RADIUS } from './guides-overlay';
import {
  addGuide,
  guidesForSave,
  setGuidesEditing,
  setMeasuring,
  toggleGuidesEditing,
  toggleMeasuring,
  toggleRulers,
  guidesState,
  moveGuide,
  moveVanishingPoint,
  beginGuideEdit,
  commitGuideEdit,
  pruneGuidesOutside,
  reframeGuides,
  removeGuide,
  registerGuideHistory,
  setGuideAngle,
  setPerspectiveEditing,
  perspectiveOrigin,
  setPerspectiveOrigin,
  setSymmetryCenter,
  toggleSymmetry,
  toggleSymmetryEditing,
} from '../../state/guides-store';
import {
  GUIDE_HIT_PX,
  angleThrough,
  formatLength,
  guideAngleDeg,
  guideSnapCandidates,
  snapGuideAngle,
  measureBetween,
  nearestGuide,
  pinnedRulerBandAt,
  rulersPinned,
  snapPointToGuides,
} from '../../state/guide-lines';
import { applyTransform, buildSymmetryTransforms } from '../../engine/brush/symmetry';
import {
  clipboardNode,
  clipboardRegion,
  keysCopiedLast,
  pasteSource,
  setClipboardNode,
  setClipboardShapes,
  takeClipboardShapes,
  registerClipboardHandler,
  setClipboardRegion,
} from '../../state/clipboard-store';
import { clipLayerCount } from '../../engine/node-clip';
import { selectedLayerIds, selectedPanelMoveIds, selectedTransformableIds } from '../../state/layer-selection';
import {
  boundsCorners,
  boundsEdgeMids,
  drawHandleBox,
  drawTransformBox,
  HANDLE_HIT_PX,
  ROT_OFFSET_PX,
  transformGeometry,
  drawCanvasResizeBox,
} from './transform-overlay';
import { drawFilterHandles } from './filter-handles-overlay';
import {
  dragFilterHandle,
  hasHandles,
  hitFilterHandle,
  pressEmpty,
  removePin,
  type HandleId,
} from '../../engine/adjustments/filter-handles';
import type { AdjustmentKind, AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';
import type { SmartFilter } from '../../engine/layer';
import {
  applyM,
  applyScaleDrag,
  beginScaleDrag,
  normT,
  resolveScaleMods,
  type ScaleDrag,
  type ScaleKind,
  type ScaleMods,
} from './transform-drag';
import { applyTransformFields, readTransformFields } from './transform-numeric';
import { transformRef } from '../../state/transform-ref-store';
import {
  distanceToPolygonEdge,
  nearestVertex,
  translateOutline,
} from '../../engine/panel/panel-geometry';
import type { SelMode, SelPoint } from '../../engine/selection/selection';
import { ellipsePolygon, rectPolygon, resolveSelMode } from '../../engine/selection/selection';
import { clearDocumentPsd, getDocumentMeta, getDocumentPsd, putDocument, replaceDocumentPsdShell, updateDocumentPaper, updateDocumentWorkspace, updateDocumentDpi } from '../../storage/document-db';
import { saveLastUsed } from '../../state/last-used';
import { activePressProfile, restorePressProfile, warmBuiltinPressProfile } from '../../state/press-profile-store';
import { DELTA_E_SCALE, PROOF_GRID } from '../../engine/color/press-profile';
import type { StoredDocData, StoredDocMeta, StoredWorkspace } from '../../storage/document-db';
import { DocumentConflictError, NewerWriterError, keepConflictCopy } from '../../storage/doc-revision';
import { formatBytes, GpuMemoryError } from '../../engine/memory-budget';
import { deviceHistoryBudget, deviceLayerLimitFor, deviceMemoryBudget } from '../../utils/device-memory';
import { referenceForSave } from '../../state/reference-store';
import { encodeHappyPaint } from '../../storage/happypaint-file';
import { guidesToPsd } from '../../storage/psd-file';
import { isNetpbmName, netpbmToBitmap, NETPBM_EXTS } from '../../storage/netpbm';
import type { GestureSink, PaintSink } from '../../input/pointer-router';
import { createPointerRouter } from '../../input/pointer-router';
import type { PressureProvider } from '../../input/pressure';
import { createPressureProvider } from '../../input/pressure';
import { createIdleHold } from '../../input/idle-hold';
import { debugHooks } from '../../engine/debug-hooks';
import {
  brushState,
  effectiveBrush,
  setSize,
  setTipAngleDeg,
  toolBrushes,
  toolOpacities,
  toolSizes,
} from '../../state/brush-store';
import { tipAngleRadOf, tipRoundnessOf } from '../../engine/brush/tip-form';
import { DIAL_SNAP_DEG } from '../../utils/angle-dial';
import { getTip } from '../../engine/brush/brush-tips';
import { tipOutlinePath } from '../../engine/brush/tip-outline';
import { backgroundHex, currentHex, pushRecent, resetColors, setHex, swapColors } from '../../state/color-store';
import { togglePanel } from '../../state/panel-toggle';
import { revealPropertiesPanel } from '../../state/reveal-color-panel';
import {
  applyCanvasResize,
  cancelCanvasResize,
  canvasResizeState,
  setCanvasResizeRect,
} from '../../state/canvas-resize-store';
import { canvasHandlePoints, dragCanvasRect, type CanvasHandle, type CanvasRect } from '../../utils/canvas-resize';
import { resolveStops, reverseStops } from '../../utils/gradient';
import { defaultEnds, fillParamsFromTool, MIN_RAMP_PX, rampLength } from '../../utils/gradient-fill';
import { gradientState } from '../../state/gradient-store';
import {
  activeLayerClearBlock,
  addPathObject,
  addPathObjects,
  replacePathObjects,
  setPathObjects,
  addTextObject,
  beginPathEdit,
  bumpContentVersion,
  cancelPathEdit,
  commitPathEdit,
  createPathLayer,
  createTextLayer,
  createVectorLayer,
  documentState,
  previewPathObject,
  previewPathObjects,
  removePathObject,
  batchHistory,
  arrangePathObjects,
  groupPathObjects,
  ungroupPathObjects,
  makeClippingMask,
  blendOp,
  repeatOp,
  livePaintOp,
  solidOp,
  releaseClippingMask,
  updatePathObject,
  findLayerMeta,
  registerDocumentHandler,
  removeTextObject,
  setActiveColorDepth,
  setActiveColorSpace,
  setActiveLayer,
  textLayerAt,
  setLayersMeta,
  setSaveStatus,
  setTransformPending,
  publishTransformFields,
  updateTextObject,
  setDocumentSize,
  previewAdjustmentParams,
  commitAdjustmentParams,
  createFillLayer,
  settleAdjustmentParams,
} from '../../state/document-store';
import { allFonts, ensureFontReady, setTextStyle, textState } from '../../state/text-store';
import { htmlToRuns, plainToHtml, runsToHtml } from '../../utils/rich-text-html';
import { handleKeyShortcut, pasteKeys } from '../animation-bar/key-actions';
import {
  motionOnCanvas,
  addFrameAfterCurrent,
  addMarkerAtPlayhead,
  animationMetaForSave,
  animationState,
  currentFrame,
  firstFrame,
  gotoFrame,
  gotoMarker,
  lastFrame,
  onionGhosts,
  pegFor,
  previewForColumn,
  registerFrameRenderer,
  setPeg,
  setAnimationEnabled,
  setMarkIn,
  setMarkOut,
  setPlaying,
  syncActiveToPlayhead,
  syncPlayheadToActive,
  tick,
  toggleOnion,
} from '../../state/animation-store';
import type { RunBaseStyle } from '../../utils/rich-text-html';
import {
  redo,
  registerHistoryHandler,
  setHistoryAvailability,
  undo,
} from '../../state/history-store';
import {
  registerRecordingToggle,
  registerScreenCaptureToggle,
  registerUiActionRecorder,
  setRecording,
  setRecordingCount,
  setScreenCapturing,
} from '../../state/recording-store';
import { getRecording, putRecording, putScreenRecording } from '../../storage/recording-db';
import type { RecInteraction } from '../../engine/recording/recorder';
import { isScreenCaptureSupported, startScreenCapture, type ScreenCaptureHandle } from '../../storage/screen-capture';
import type { RecordingMeta } from '../../storage/recording-db';
import { fileLayersToInitial, prepareCommands } from '../../storage/recording-replay';
import { canExportMp4, ExportAborted, renderToGif, renderToMp4, renderToWebm } from '../../storage/video-export';
import { askWhereToSave, fallbackNote } from '../../storage/save-file';
import { patchReplay, registerReplayController, replayState } from '../../state/replay-store';
import { registerSelectionHandler, setSavedSelectionList, setSelectionActive } from '../../state/selection-store';
import {
  adjustmentsState,
  applySampledColor,
  registerAdjustmentHandler,
  setAdjustmentParam,
  setAdjustmentSampling,
} from '../../state/adjustments-store';
import { createAltKey, isAltPress, releaseWasLost } from '../../input/alt-key';
import { createArtboardTool } from './artboard-tool';
import { drawSmartHint } from './smart-guides-overlay';
import { createOutlinesHere } from '../../state/text-outlines-action';
import { artboardAt, fitCanvasToArtboards, MIN_ARTBOARD, moveArtboard, newArtboardId, nextArtboardName, nextArtboardSpot, type Artboard } from '../../engine/artboards';
import { artboardList, registerArtboardActions, selectArtboard, selectedArtboardId, setArtboardList, artboardMovesArt } from '../../state/artboard-store';
import { activeIsVectorLayer, EXTRA_NAMES, offerPaintLayer, offerVectorLayer, pickTool } from '../../state/tool-dock';
import { endOneShotEyedropper, isSelectTool, setActiveText, setFillTolerance, setMixerPatch, setMixerSampleArmed, leaveTextTool, setShapeKind, setTool, setVselectMode, toolAvailable, type Tool, toggleFillShapeMode, toolState, washFillOptions } from '../../state/tool-store';
import { textObjectQuad, textSpecBounds, scaleRunSizes, sameBalloon, drawTextSpecs, pathTextGlyphs, textSpecContains } from '../../engine/text/text-renderer';
import { docTextPath, nearestLength, pathCaret, pathOffsetAt, pointAtLength, textPathEndPoint, textPathStartPoint, toTextPath } from '../../engine/text/text-on-path';
import { registerColorDropHandler, setColorDropHud } from '../../state/color-drop';
import { flashNotice, setBrushPanelOpen, setLayersPanelOpen, toggleChrome, toggleCommandPalette, toggleCopyPaste, toggleGrayscale, toggleOutlineView, toggleHelp, toggleSettings, toggleSmartGuides, uiState } from '../../state/ui-store';
import { applyUiAction } from '../../state/ui-actions';
import {
  clearPointerReadout,
  pointerReadout,
  setMeasureReadout,
  setPointerReadout,
  setViewSize,
} from '../../state/pointer-readout';
import { createSaveQueue } from '../../state/save-queue';
import { isTextEntryTarget } from '../../utils/text-entry';
import { actionForEvent, autosaveMinutes, docBrushSize, settingsState } from '../../state/settings-store';
import { pictureFromEngine } from '../../storage/drawing-picture';
import { sparseLayers } from '../../engine/layer-surface';
import { registerActionRunner } from '../../state/action-runner';
import { type ActionId, browserZoomAction } from '../../input/keybindings';
import {
  fitToView,
  panBy,
  resetRotation,
  resetViewport,
  restoreViewport,
  rotateAt,
  rotateStep,
  snapRotationDelta,
  snapAbsoluteRotation,
  viewportState,
  toggleFlip,
  zoomAt,
} from '../../state/viewport-store';
import { documentToScreen, mirrorAngle, screenToDocument } from '../../utils/coords';
import { addPressureSample, newPressureProfile, pathPressures, type PressureProfile } from '../../engine/stroke/pressure-profile';
import { holdDragShape, moveHandle, recognizeShape, samplePath, shapeHandles } from '../../engine/stroke/quick-shape';
import { dragShape, isExtraShapeKind, isFreehandKind } from '../../engine/stroke/shape-tool';
import { extraShapePaths, type ExtraKind } from '../../engine/vector/shape-extra';
import { objectsInLasso } from '../../engine/vector/lasso-select';
import { eraseAlong, joinEnds, openEndNear, smoothAlong } from '../../engine/vector/path-brushes';
import { reflectToolMap, rotateToolMap, scaleToolMap } from '../../engine/vector/transform-tools';
import { shapeContains, translateShape } from '../../engine/stroke/quick-shape';
import type { QuickShape } from '../../engine/stroke/quick-shape';
import type { StampPoint } from '../../engine/stroke/stroke';
import {
  catmullRomAnchors,
  closestSegment,
  constrainHandleVec,
  deleteAnchor,
  flattenSubpath,
  insertAnchorAtSegment,
  moveAnchor,
  setHandle,
  toggleAnchorKind,
  cutOutHandle,
  setOutHandleOnly,
  simulatedPressure,
  affinePathSpec,
  composeAffine,
  pathSpecsBounds,
} from '../../engine/stroke/bezier-path';
import type { Affine, PathAnchor, PathSpec, Subpath } from '../../engine/stroke/bezier-path';
import { registerPathOpsHandler, setPathMenuAt, type StrokePathTool } from '../../state/path-ops-store';
import CanvasScrollbars from './canvas-scrollbars';
import { randomSeed } from '../../engine/util/rng';
import { apiEnabled, createPaintingApi, installPaintingApi } from '../../api/painting-api';
import { routeBrush } from '../../engine/brush/brush-route';

/** How long after opening a drawing its stored PSD data is compacted (older imports). */
const PSD_COMPACT_DELAY_MS = 8000;

/** Said when a bake or export is asked for before an imported fill pattern
 *  has decoded (it would bake as nothing). */
const PATTERN_LOADING = 'A pattern fill is still loading — try again in a moment';

/**
 * PaintCanvas — mounts the display <canvas>, owns the render loop, and wires
 * navigation input to the viewport store.
 *
 * Rendering is on-demand: a dirty flag + requestAnimationFrame, so we redraw
 * at most once per frame and not at all when nothing changed.
 *
 * All pointer input flows through input/pointer-router.ts: pen and mouse
 * paint directly (with palm rejection armed by pen proximity); touch goes to
 * the gesture recognizer (Procreate vocabulary — paint, pinch zoom/rotate,
 * two-finger pan, taps for undo/redo, hold-eyedropper, four-finger tap UI
 * toggle). Coalesced events keep stroke fidelity; pressure is normalized per
 * device by input/pressure.ts.
 *
 * Wheel navigation:
 *   wheel            pan   (trackpad two-finger scroll)
 *   ctrl/cmd + wheel zoom about the cursor (trackpad pinch sends ctrl+wheel)
 *   shift + wheel    rotate about the cursor
 * Keyboard: +/- zoom, 0 fit, 1 100% · B brush, E eraser, [ ] size ·
 *   Ctrl+Z undo, Ctrl+Shift+Z redo.
 */

interface PaintCanvasProps {
  docWidth: number;
  docHeight: number;
  /** Print resolution (pixels per inch); metadata persisted on save. */
  dpi: number;
  /** Document bit depth (8-bit / 16-bit float / 32-bit float). */
  depth: ColorDepth;
  /** Document display colour space (sRGB / Display-P3). */
  colorSpace: ColorSpace;
  /** Document paper for the wet sim (v0.135.1); undefined = smooth. */
  paper?: { grainId: string; scale?: number; strength: number };
  /** Live-watercolour physics (v0.199.0): 2 = paper absorbs. */
  wetModel?: number;
  /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
  pigmentModel?: number;
  /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
  addModel?: number;
  /** New-doc background: hex or 'transparent'; only used when initialLayers
   *  is empty (the engine then creates the default layer set). */
  background?: string;
  /** Persistence identity; strokes autosave to this IndexedDB document. */
  documentId: string;
  initialLayers?: InitialNode[];
  /** The document's saved selections (v0.194.0), restored after the engine starts. */
  savedSelections?: import('../../engine/selection/saved-selection').StoredSavedSelection[];
  /** The document's artboards (v0.228.0), restored after the engine starts. */
  artboards?: import('../../engine/artboards').Artboard[];
  /** The document's symbol library (v0.228.7), restored after the engine starts. */
  symbols?: import('../../engine/vector/symbol-library').SymbolDef[];
  /** The document's global swatches (v0.245.0), restored after the engine starts. */
  swatches?: import('../../engine/vector/global-swatches').GlobalSwatch[];
  /** The drawing's art, scatter and pattern brushes (v0.265.0). */
  artBrushes?: import('../../engine/vector/art-brush').StrokeArt[];
  /** The drawing's fill patterns (v0.266.0). */
  fillPatterns?: import('../../engine/vector/pattern-fill').PatternDef[];
  /** Whether the drawing carries its fonts (R5; false = off). */
  embedFonts?: boolean;
  /** Fired after a canvas resize so the editor can reflow its size props. */
  onDocResized?: (width: number, height: number) => void;
  /**
   * Re-read this document's layers from persistence (IndexedDB autosave). Used
   * to recover the artwork after a WebGL context loss/restore wipes the GPU
   * textures. Returns null if nothing is stored; `width`/`height` are the
   * stored copy's size.
   */
  onRequestReloadLayers?: () => Promise<{ layers: InitialNode[]; width: number; height: number } | null>;
  /** The stored revision this drawing was loaded at (review F11); absent = 0. */
  storedRev?: number;
  /**
   * Another tab saved this drawing since it was loaded here, so this tab's
   * version was kept as a new gallery drawing (`copy`) and saving here stopped.
   */
  onSaveConflict?: (copy: { id: string; name: string }, deleted: boolean, newer?: string) => void;
  /** Saved working state to restore on open (viewport, active layer). */
  workspace?: StoredWorkspace;
}

const AUTOSAVE_DELAY_MS = 2000;

/** Panel-tool handle grab radius, in SCREEN px — converted to document px at
 *  the live zoom so a corner stays the same size to the finger at any scale. */
const PANEL_GRAB_PX = 12;
/** Below this (document px) a panel drag is a tap: it commits nothing. */
const PANEL_MIN_DRAG = 4;

/** Build an engine; if construction throws, free the canvas's context first. */
/** How long (visible time) a lost graphics context may take to come back
 *  before the error screen replaces the blank canvas (v0.253.1). */
export const LOST_GIVE_UP_MS = 6000;
function throwGraphicsGone(): never {
  throw new GraphicsLostError('the browser did not give the graphics back after a reset');
}

/** A vector freehand sample's pressure (v0.252.15): a pen's own, else an even
 *  0.5 — so a mouse or finger never makes a width profile. */
function penPressure(e: PointerEvent): number {
  return e.pointerType === 'pen' && Number.isFinite(e.pressure) ? e.pressure : 0.5;
}

function constructEngine(canvas: HTMLCanvasElement, make: () => PaintEngine): PaintEngine {
  try {
    return make();
  } catch (err) {
    releaseGlOf(canvas);
    throw err;
  }
}

const PaintCanvas: Component<PaintCanvasProps> = (props) => {
  const navigate = useNavigate();
  let canvasRef: HTMLCanvasElement | undefined;
  let overlayRef: HTMLCanvasElement | undefined;

  // ── Text tool: an HTML <textarea> overlay gives a native caret/IME while
  // typing; on commit we rasterize into an editable text layer. ──
  // `layerId`/`objIndex` identify the text object being edited (both null ⇒ new).
  interface TextEdit {
    x: number;
    y: number;
    layerId: string | null;
    objIndex: number | null;
    baseSpec: TextSpec;
  }
  const [textEdit, setTextEdit] = createSignal<TextEdit | null>(null);
  /** Touch-first screen (no Esc key at hand): the text hint words it for touch. */
  const coarsePointer = (): boolean =>
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  let textEditEl: HTMLDivElement | undefined;
  /** Set while a press on type on a path moves the caret: the blur it causes is not a commit. */
  let keepPathEditorFocus = false;
  /** Base style the editor's runs diff against (the object-level fields). */
  const editBaseStyle = (): RunBaseStyle => {
    const st = textState.style;
    return { bold: st.bold, italic: st.italic, color: currentHex(), fontSizePx: st.fontSizePx, fontFamily: st.fontFamily };
  };
  // ── Selection formatting (rich text P2): execCommand on the contenteditable.
  // Toolbar buttons preventDefault their pointerdown so the selection stays.
  const applyFormat = (cmd: string, val?: string) => {
    textEditEl?.focus();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      /* older engines */
    }
    document.execCommand(cmd, false, val);
  };
  /**
   * Scale the selection's font size by `factor`. Manual wrapping, NOT
   * execCommand('fontSize'): Chrome's command SETS a size (absorbing any
   * existing sized span), so repeated steps didn't compose — holding A+
   * netted a single step. Here each intersecting text node is trimmed to
   * the selection (splitText) and wrapped at its own computed px × factor,
   * so steps multiply smoothly and mixed sizes scale proportionally.
   */
  const stepSelectionSize = (factor: number) => {
    const el = textEditEl;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (range.intersectsNode(n)) nodes.push(n as Text);
    }
    const wrapped: HTMLElement[] = [];
    for (let node of nodes) {
      // Trim boundary nodes to the selected portion (split parts keep the
      // same parent, so the computed size read below stays correct).
      if (node === range.endContainer && range.endOffset < node.length) node.splitText(range.endOffset);
      if (node === range.startContainer && range.startOffset > 0) node = node.splitText(range.startOffset);
      if (!node.textContent || !node.parentElement) continue;
      const px = parseFloat(getComputedStyle(node.parentElement).fontSize);
      if (!Number.isFinite(px)) continue;
      const span = document.createElement('span');
      span.style.fontSize = `${Math.max(2, Math.round(px * factor * 100) / 100)}px`;
      node.parentNode?.insertBefore(span, node);
      span.appendChild(node);
      wrapped.push(span);
    }
    // Re-select the wrapped spans so the next step (or command) has a target.
    if (wrapped.length > 0) {
      const r = document.createRange();
      r.setStartBefore(wrapped[0]);
      r.setEndAfter(wrapped[wrapped.length - 1]);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  };
  // Smooth size stepping: gentle 10% steps, and holding the button repeats.
  let sizeRepeatTimer: ReturnType<typeof setInterval> | null = null;
  const stopSizeRepeat = () => {
    if (sizeRepeatTimer !== null) {
      clearInterval(sizeRepeatTimer);
      sizeRepeatTimer = null;
    }
  };
  const startSizeRepeat = (factor: number) => {
    stopSizeRepeat();
    stepSelectionSize(factor);
    sizeRepeatTimer = setInterval(() => {
      // Safety: a missed pointerup (finger slid off, editor closed mid-hold)
      // must not leave a runaway interval mutating whatever opens next.
      if (!textEdit() || !textEditEl) {
        stopSizeRepeat();
        return;
      }
      stepSelectionSize(factor);
    }, 140);
  };
  // Native <select>/<input> steal focus (and the selection with it) — save/restore.
  let savedSelection: Range | null = null;
  const saveSelection = () => {
    const sel = window.getSelection();
    savedSelection = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null;
  };
  const restoreSelection = () => {
    textEditEl?.focus();
    if (savedSelection) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedSelection);
    }
  };
  const applyFontToSelection = (family: string) => {
    restoreSelection();
    applyFormat('fontName', family);
  };
  const applyColorToSelection = (hex: string) => {
    restoreSelection();
    applyFormat('foreColor', hex);
    saveSelection(); // keep live-updating while the picker drags
  };
  const docSize = () => ({ width: props.docWidth, height: props.docHeight });
  /** Screen px the ruler bars need kept clear when fitting the view. */
  const rulerReserve = () => (guidesState.rulers ? RULER_PX : 0);
  const viewSz = () => ({ width: pointerReadout.viewWidth, height: pointerReadout.viewHeight });

  /** Open the editor: edits the text object hit at `at` if any, else a new one there. */
  const openTextEditor = (at: { x: number; y: number }) => {
    // Click ON an existing text object → edit it; click on empty space → new text.
    const hit = textLayerAt(at);
    if (hit) {
      const s = hit.spec;
      setActiveLayer(hit.id);
      setTextStyle({
        fontFamily: s.fontFamily, fontSizePx: s.fontSizePx, align: s.align,
        lineHeight: s.lineHeight, bold: s.bold, italic: s.italic, letterSpacing: s.letterSpacing,
        bgColor: s.bgColor, balloon: s.balloon, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor,
        underline: s.underline,
      });
      setHex(s.color);
      setTextEdit({ x: s.x, y: s.y, layerId: hit.id, objIndex: hit.index, baseSpec: s });
    } else {
      // Empty space → a new text object. If the active layer is already a text
      // layer, add to it (multiple text objects per layer); otherwise the commit
      // spins up a fresh text layer. `objIndex: null` marks "new object".
      const st = textState.style;
      const spec: TextSpec = { ...st, text: '', color: currentHex(), x: at.x, y: at.y, rotation: 0 };
      const activeId = documentState.activeLayerId;
      const intoLayer = activeId && findLayerMeta(activeId)?.texts?.length ? activeId : null;
      setTextEdit({ x: at.x, y: at.y, layerId: intoLayer, objIndex: null, baseSpec: spec });
    }
    queueMicrotask(() => {
      const el = textEditEl;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      // Editing existing text: the caret goes where you clicked, like any text
      // editor (round-43 follow-up). It used to select ALL the text, so the
      // first key typed to fix a typo replaced the whole object. A new, empty
      // object has nothing to place it in.
      // Type on a path: the editor is hidden, so the glyphs say where.
      if (hit?.spec.onPath) {
        const k = pathOffsetAtDoc(hit.spec, at);
        if (k !== null) {
          setEditorOffsets(k, k);
          return;
        }
      }
      const caret = hit ? caretRangeAt(el, at) : null;
      const range = caret ?? document.createRange();
      if (!caret) {
        range.selectNodeContents(el);
        if (hit) range.collapse(false); // no hit point found: caret at the end
      }
      sel?.removeAllRanges();
      sel?.addRange(range);
    });
  };

  /** The character of type on a path at document point `p`, or null. */
  const pathOffsetAtDoc = (spec: TextSpec, p: { x: number; y: number }): number | null => {
    const L = spec.text.length ? pathTextGlyphs(spec) : null;
    if (!L) return null;
    const dx = p.x - spec.x;
    const dy = p.y - spec.y;
    const cos = Math.cos(spec.rotation);
    const sin = Math.sin(spec.rotation);
    return pathOffsetAt(L.placed, { x: dx * cos + dy * sin, y: -dx * sin + dy * cos });
  };

  /** A collapsed range at document point `at` inside the editor, or null. */
  const caretRangeAt = (el: HTMLElement, at: { x: number; y: number }): Range | null => {
    const host = el.offsetParent?.getBoundingClientRect();
    if (!host) return null;
    const p = documentToScreen(at, viewportState, viewSz(), docSize());
    const cx = host.left + p.x;
    const cy = host.top + p.y;
    let range: Range | null = null;
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    if (doc.caretPositionFromPoint) {
      const pos = doc.caretPositionFromPoint(cx, cy);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
      }
    } else if (doc.caretRangeFromPoint) {
      range = doc.caretRangeFromPoint(cx, cy);
    }
    if (!range || !el.contains(range.startContainer)) return null;
    range.collapse(true);
    return range;
  };

  /**
   * Select a text object for the transform box and sync the toolbar style + colour
   * to it, so the font / size / bold / italic / spacing controls reflect (and then
   * edit) that object live — not just when the editor is open.
   */
  const selectTextObject = (layerId: string, objIndex: number, spec: TextSpec) => {
    setActiveText({ layerId, objIndex });
    setTextStyle({
      fontFamily: spec.fontFamily,
      fontSizePx: spec.fontSizePx,
      align: spec.align,
      lineHeight: spec.lineHeight,
      bold: spec.bold,
      italic: spec.italic,
      letterSpacing: spec.letterSpacing,
      bgColor: spec.bgColor,
      // The balloon too: leaving it out kept the PREVIOUS object's balloon in
      // the panel, which the next commit then wrote onto this one (round 36).
      balloon: spec.balloon,
      outlineWidth: spec.outlineWidth,
      outlineColor: spec.outlineColor,
      underline: spec.underline,
    });
    setHex(spec.color);
  };

  /** Commit the editor's text into a new/updated text object. */
  const commitTextEditor = async () => {
    stopSizeRepeat();
    const ed = textEdit();
    if (!ed) return;
    const parsed = textEditEl ? htmlToRuns(textEditEl, editBaseStyle()) : { runs: undefined, text: '' };
    const value = parsed.text;
    setTextEdit(null);
    const editingExisting = ed.layerId !== null && ed.objIndex !== null;
    if (!value.trim()) {
      // Clearing an existing object's text deletes it; an empty new one is a no-op.
      if (editingExisting) removeTextObject(ed.layerId!, ed.objIndex!);
      setActiveText(null); // indices may shift on delete — drop the box
      return;
    }
    const spec = editorSpecFrom(ed, parsed);
    await ensureFontReady(spec);
    if (editingExisting) {
      updateTextObject(ed.layerId!, ed.objIndex!, spec);
      setActiveText({ layerId: ed.layerId!, objIndex: ed.objIndex! });
    } else if (ed.layerId !== null) {
      const at = findLayerMeta(ed.layerId)?.texts?.length ?? 0; // appended at the end
      addTextObject(ed.layerId, spec); // new object on the active text layer
      setActiveText({ layerId: ed.layerId, objIndex: at });
      pushRecent(spec.color);
    } else {
      const newId = createTextLayer(spec); // new text layer
      if (newId) setActiveText({ layerId: newId, objIndex: 0 });
      pushRecent(spec.color);
    }
  };

  // Tools that lay down pixels on the active layer — blocked on text layers.
  const isPaintTool = (tool: string) =>
    tool === 'brush' || tool === 'eraser' || tool === 'smudge' || tool === 'mixer' ||
    tool === 'fill' || tool === 'gradient' || tool === 'shape';
  // The layer last drawn on in each manga panel (panel group id → layer id),
  // for a stroke that comes back to that panel (engine/panel/panel-target.ts).
  const panelLastUsed = new Map<string, string>();
  createEffect(() => {
    const id = documentState.activeLayerId;
    if (!id) return;
    const holder = untrack(() => panelOf(documentState.layers, id));
    if (holder && holder.id !== id) panelLastUsed.set(holder.id, id);
  });
  /** Make the panel under `pt` the stroke's target, if it is another panel
   *  (Settings ▸ Brush ▸ "Draw in the panel under the pen"). */
  const retargetToPanelAt = (pt: { x: number; y: number }): void => {
    if (!settingsState.panelAutoTarget) return;
    const next = panelStrokeTarget(documentState.layers, documentState.activeLayerId, pt, panelLastUsed);
    if (!next) return;
    setActiveLayer(next);
    const panelName = panelAt(documentState.layers, pt)?.id;
    const p = panelName ? findLayerMeta(panelName) : null;
    const l = findLayerMeta(next);
    if (p && l) flashNotice(`Drawing in ${p.name} ▸ ${l.name}`, 1600);
  };
  const activeIsTextLayer = () => {
    const id = documentState.activeLayerId;
    return !!id && !!findLayerMeta(id)?.texts?.length;
  };
  const activeIsPathLayer = () => {
    const id = documentState.activeLayerId;
    // A vector layer, even an empty one (v0.219.0).
    return !!id && !!findLayerMeta(id)?.paths;
  };
  const activeIsAdjustmentLayer = () => {
    const id = documentState.activeLayerId;
    return !!id && !!findLayerMeta(id)?.adjustmentKind;
  };
  /**
   * Whose on-canvas filter handles are live, if anyone's: an open filter
   * session with a place on the picture (Blur Gallery, Light Rays, a twirl's
   * centre…), or else a selected, visible adjustment layer of such a kind —
   * unless its mask is the paint target, when presses belong to the brush.
   * `layerId` null means the session owns the params.
   */
  const filterTarget = (): { kind: AdjustmentKind; params: AdjustmentParams; layerId: string | null } | null => {
    const kind = adjustmentsState.activeKind;
    if (kind) return hasHandles(kind) ? { kind, params: adjustmentsState.params, layerId: null } : null;
    const id = documentState.activeLayerId;
    const m = id ? findLayerMeta(id) : undefined;
    if (!id || !m?.adjustmentKind || !m.visible || !hasHandles(m.adjustmentKind)) return null;
    if (m.maskActive && m.hasMask) return null;
    return { kind: m.adjustmentKind, params: m.adjustmentParams ?? {}, layerId: id };
  };

  // ── Brush-size cursor ring (mouse/pen, brushy tools): a circle matching the
  // brush diameter so you can gauge size before painting. ──
  // tiltX/tiltY are the raw PointerEvent degrees (0 for mouse); moveAngle is the
  // hover travel direction in screen radians (null until the cursor has moved). Both
  // feed cursorTransform() so the cursor can preview an angled chisel/flat dab.
  const [cursor, setCursor] = createSignal<{
    x: number;
    y: number;
    tiltX: number;
    tiltY: number;
    moveAngle: number | null;
    /** A pen hovering (v0.241.12): the ring shows the dab at its usual pressure. */
    pen?: boolean;
  } | null>(null);
  /**
   * The pressure this artist's pen strokes usually run at (v0.241.12): the
   * median of the last pen stroke's samples, as the brush engine received
   * them (after the app's pen curve). The hover ring is sized at it — at
   * full pressure (as before) it was often several times the real dab, and
   * with a big brush larger than the canvas (tester report 2026-12-05).
   */
  /** The smallest ring drawn (px): a 1–2 px ring under a pen tip is invisible. */
  const CURSOR_MIN_D = 6;
  const [typicalPenPressure, setTypicalPenPressure] = createSignal(0.5);
  /** How much one stroke moves the usual pressure (the rest is the past). */
  const USUAL_PRESSURE_WEIGHT = 0.25;
  /** The drawing's graphics were lost and the browser has not given them
   *  back (v0.253.1): the error screen takes over, instead of a blank canvas
   *  that answers nothing (iPad, 2026-12-20). */
  const [graphicsGone, setGraphicsGone] = createSignal(false);
  let strokePenPressures: number[] | null = null;
  const settleStrokePressure = () => {
    const ps = strokePenPressures;
    strokePenPressures = null;
    if (!ps || ps.length < 4) return;
    const sorted = [...ps].sort((a, b) => a - b);
    // Averaged over recent strokes (v0.258.3): one light stroke shrank the
    // ring to a dot and one hard stroke grew it (XP-Pen, user 2026-12-26).
    const median = Math.min(1, Math.max(0.05, sorted[sorted.length >> 1]));
    setTypicalPenPressure((prev) => prev + (median - prev) * USUAL_PRESSURE_WEIGHT);
  };
  // Hover-travel tracking for the drawing-angle preview (below). Kept as plain refs
  // — only the committed angle needs to be reactive (it rides on the cursor signal).
  let prevCursorPos: { x: number; y: number } | null = null;
  let hoverAngle: number | null = null;
  const MOVE_EPS = 1.5; // px — ignore sub-pixel jitter so the angle stays stable
  // True while the pointer is over the editable shape — drives the move cursor,
  // which is the only hint that the shape can be dragged at all.
  const [overShape, setOverShape] = createSignal(false);
  const cursorTool = () =>
    (toolState.tool === 'brush' || toolState.tool === 'eraser' || toolState.tool === 'smudge' ||
      toolState.tool === 'mixer') &&
    !panMode();

  // ── Pan (hand) ──
  // Space held with ANY tool = temporary pan (Photoshop/Krita muscle memory);
  // it never disturbs a stroke already in flight, only the next interaction.
  const [spacePan, setSpacePan] = createSignal(false);
  // True only while a pan drag is actually in progress (drives grab/grabbing).
  const [panning, setPanning] = createSignal(false);
  // ── Hold-to-erase ──
  // Tap the eraser key = latch to the eraser (unchanged). HOLD it = a temporary
  // eraser that springs back to the tool you were drawing with on release —
  // rough sketching alternates pencil/eraser constantly, and round-tripping
  // through two keypresses per correction is the thing that breaks the flow
  // (artist report). Same shape as Space-pan above, and the same blur caveat.
  let eraserHoldFrom: Tool | null = null;
  let eraserHoldCode: string | null = null;
  let eraserHoldAt = 0;
  let eraserHoldDrew = false;
  /** Below this, a press reads as a tap (latch); above it, as a hold (spring back). */
  const ERASER_HOLD_MS = 250;
  const panMode = () => toolState.tool === 'pan' || spacePan();
  // Square-tipped brushes (Flat Brush, Chisel Marker, the Square tip) stamp a
  // square dab, so the size cursor should be square too rather than a circle.
  const cursorSquare = () => {
    // Smudge / Mixer dabs are discs (or the tip, turned to the stroke), not stamps.
    if (toolState.tool === 'smudge' || toolState.tool === 'mixer') return false;
    const tip = getTip(brushState.tipId);
    return tip.kind === 'auto' && tip.shape === 'square';
  };
  // Photoshop's "Normal Brush Tip" cursor: for an image tip, outline the shape
  // the brush actually stamps instead of a generic circle. Null (⇒ the plain
  // ring/square above) for procedural tips, smudge, or a mask too busy to read.
  const cursorShape = () => {
    if (toolState.tool === 'smudge' || toolState.tool === 'mixer' || !settingsState.cursorTipShape) return null;
    return tipOutlinePath(brushState.tipId);
  };
  // Angled dab preview — mirrors the engine's per-dab orient + squash (brush-engine
  // tiltShape / rotation dynamics) so the hover cursor matches what the brush stamps:
  //   • squash (ellipse aspect) comes from pen-tilt magnitude regardless of source
  //     (mouse ⇒ no tilt ⇒ round);
  //   • orientation depends on the rotation source —
  //       'tilt' (default): the pen's tilt azimuth (+ view rotation), pen-only;
  //       'angle' (Flat Brush etc.): the hover *travel* direction, measured in screen
  //         space directly (already includes view rotation) — so it works with a MOUSE,
  //         matching Krita's drawing-angle outline;
  //       'none': no orientation.
  //   • the tip's static Angle / Roundness (tip-form) ride on top: the angle adds to
  //     that orientation (doc space, so + view rotation), roundness thins the
  //     minor axis while the major stays at the brush size.
  // The stamp shader puts the major axis on local X, so the CSS is rotate·scale in
  // that order. Returns a CSS transform string.
  const cursorTransform = () => {
    const base = 'translate(-50%, -50%)';
    if (toolState.tool === 'smudge' || toolState.tool === 'mixer') return base;
    const c = cursor();
    if (!c) return base;
    const eb = effectiveBrush();
    const src = eb.dynamics?.rotation?.source; // undefined ⇒ default 'tilt'

    const txN = Math.max(-1, Math.min(1, c.tiltX / 90));
    const tyN = Math.max(-1, Math.min(1, c.tiltY / 90));
    const mag = Math.min(1, Math.hypot(txN, tyN));
    const MIN_ASPECT = 0.3; // matches brush-engine tiltShape
    const tilted = eb.tiltStrength > 0 && mag >= 1e-4;
    const aspect = tilted ? 1 - mag * eb.tiltStrength * (1 - MIN_ASPECT) : 1;

    const roundness = tipRoundnessOf(eb);
    const tipAngle = tipAngleRadOf(eb);
    const formed = roundness < 1 || tipAngle !== 0;

    let theta: number | null = null;
    if (src === undefined || src === 'tilt') {
      if (tilted) theta = Math.atan2(tyN, txN) + viewportState.rotation;
    } else if (src === 'angle') {
      theta = c.moveAngle; // null until the cursor has actually moved
    }
    if (formed) theta = (theta ?? viewportState.rotation) + tipAngle;
    // Mirror canvas: tilt and a screen-fixed nib are screen angles; seen
    // through the mirror they land mirrored in the document (v0.240.5).
    if (theta !== null && src !== 'angle' && (viewportState.flipX || viewportState.flipY)) {
      theta = mirrorAngle(theta, viewportState);
    }

    if (theta === null && aspect === 1) return base;
    const sc = Math.sqrt(aspect); // major axis along local X (1/sc), minor along Y (sc)
    return `${base} rotate(${theta ?? 0}rad) scale(${(1 / sc).toFixed(4)}, ${(sc * roundness).toFixed(4)})`;
  };
  const updateCursor = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || !cursorTool() || !canvasRef) {
      setCursor(null);
      prevCursorPos = null;
      hoverAngle = null;
      return;
    }
    const r = canvasRef.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (prevCursorPos) {
      const dx = x - prevCursorPos.x;
      const dy = y - prevCursorPos.y;
      if (Math.hypot(dx, dy) >= MOVE_EPS) hoverAngle = Math.atan2(dy, dx);
    }
    prevCursorPos = { x, y };
    // A hover after a stroke: that stroke's pressures are in.
    if (e.buttons === 0 && strokePenPressures) settleStrokePressure();
    setCursor({ x, y, tiltX: e.tiltX, tiltY: e.tiltY, moveAngle: hoverAngle, pen: e.pointerType === 'pen' });
  };

  // Wet-engine UI: controls shown while the drying simulation runs; actions
  // are bound inside onMount (where the engine lives).
  const [wetUi, setWetUi] = createSignal(false);
  const [tiltUi, setTiltUi] = createSignal({ x: 0, y: 0 });
  let dryWetAction: () => void = () => {};
  let wetTiltAction: (x: number, y: number) => void = () => {};

  /** The object the editor would commit, from its parsed content. */
  const editorSpecFrom = (ed: TextEdit, parsed: { runs: TextSpec['runs']; text: string }): TextSpec => ({
    ...textState.style,
    text: parsed.text,
    runs: parsed.runs,
    color: currentHex(),
    x: ed.x,
    y: ed.y,
    rotation: ed.baseSpec.rotation,
    boxWidth: ed.baseSpec.boxWidth,
    // Type on a path keeps its path. Its anchor is the path's origin, so
    // x, y above (the editor's spot) stay right too.
    onPath: ed.baseSpec.onPath,
  });

  // ── Editing type on a path in place (v0.241.14) ──
  // The rich-text editor still takes the typing (keys, IME, B / I / U, the
  // Properties ▸ Text), but it is hidden: the overlay draws the text on its path as
  // it will commit, with the caret and selection on the glyphs. Offsets are
  // characters (code points) of the editor's text, which on a path has no
  // line breaks, so the DOM's text nodes and the renderer's glyphs line up.
  const [pathEditTick, setPathEditTick] = createSignal(0);
  const bumpPathEdit = () => setPathEditTick((n) => n + 1);
  const pathEditing = () => !!textEdit()?.baseSpec.onPath;
  /** The live spec while editing type on a path, or null. */
  const pathEditorSpec = (): TextSpec | null => {
    const ed = textEdit();
    if (!ed?.baseSpec.onPath || !textEditEl) return null;
    return editorSpecFrom(ed, htmlToRuns(textEditEl, editBaseStyle()));
  };
  /** The editor's selection as character offsets (anchor, focus), or null. */
  const editorOffsets = (): { anchor: number; focus: number } | null => {
    const el = textEditEl;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !sel.anchorNode || !sel.focusNode) return null;
    if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return null;
    const at = (node: Node, offset: number) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.setEnd(node, offset);
      return Array.from(r.toString()).length;
    };
    return { anchor: at(sel.anchorNode, sel.anchorOffset), focus: at(sel.focusNode, sel.focusOffset) };
  };
  /** Select characters `anchor`..`focus` of the editor (collapsed when equal). */
  const setEditorOffsets = (anchor: number, focus: number) => {
    const el = textEditEl;
    const sel = window.getSelection();
    if (!el || !sel) return;
    const locate = (k: number): [Node, number] => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let left = k;
      let last: Text | null = null;
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const cps = Array.from(n.data);
        if (left <= cps.length) return [n, cps.slice(0, left).join('').length];
        left -= cps.length;
        last = n;
      }
      return last ? [last, last.data.length] : [el, el.childNodes.length];
    };
    const [an, ao] = locate(anchor);
    const [fn, fo] = locate(focus);
    sel.setBaseAndExtent(an, ao, fn, fo);
    bumpPathEdit();
  };

  const cancelTextEditor = () => {
    stopSizeRepeat();
    setTextEdit(null);
  };
  // The Text tool's trash button and Delete key (state/text-delete-action.ts)
  // close the editor without committing through this.
  setTextEditorHooks({ cancel: cancelTextEditor });
  createEffect(() => noteTextEditorOpen(textEdit() !== null));
  onCleanup(() => {
    setTextEditorHooks(null);
    noteTextEditorOpen(false);
  });
  const onTextKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Esc keeps what was typed and stops editing (v0.267.0), as Photoshop
      // and Figma do; it used to throw the text away with no warning. ✕ on
      // the bar cancels. A second Esc leaves the Text tool (onKeyDown).
      e.preventDefault();
      e.stopPropagation();
      void commitTextEditor();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      void commitTextEditor();
    } else if (e.key === 'Enter') {
      // Keep lines as <br> (not <div> blocks) so the DOM→runs walk stays flat.
      // Type on a path has one line: Enter adds nothing there.
      e.preventDefault();
      if (!pathEditing()) document.execCommand('insertLineBreak');
    }
  };

  onMount(() => {
    const canvas = canvasRef;
    if (!canvas) return;
    const overlayCtx = overlayRef?.getContext('2d') ?? null;

    let dirty = true;
    // Guide/measure drag state (docs/rulers-guides-spec.md). Declared up here
    // with the other render-loop state, NOT beside the handlers that use them:
    // `frame()` reads `measureDrag` on the first animation frame, which can fire
    // before the rest of this function body has run, and a `let` declared later
    // is still in its temporal dead zone then — a crash that only shows up when
    // the rAF wins the race.
    /**
     * The guide gesture in flight.
     *   move   — slide the guide, angle untouched (a ruler drag, or a plain grab)
     *   rotate — swing it about its own anchor (Alt-grab, or the tail of a
     *            free-angle creation, which becomes a rotation once the guide
     *            exists)
     */
    let guideDrag: { kind: 'move' | 'rotate'; id: string } | null = null;
    /**
     * A free-angle creation that has not produced a guide yet: the press point,
     * held until the drag is long enough to mean a direction. Nothing is added
     * to the store before then, so a tap on empty canvas in guides-edit mode
     * leaves no phantom guide to undo.
     */
    let guidePending: { x: number; y: number } | null = null;
    /**
     * The dragged guide is over a ruler bar: dropping it there deletes it, as in
     * Photoshop. Needed since the bars were pinned (round 23) — zoomed in, a bar
     * lies over the document, so "dragged off the canvas" no longer covers it.
     */
    let guideOverRuler = false;
    /** Live measure drag in doc space; drawn by the overlay, read by the status bar. */
    let measureDrag: { ax: number; ay: number; bx: number; by: number } | null = null;
    // Canvas-resize session: which edge/corner is being dragged, the rect it
    // started from, and where the press landed (doc space).
    let canvasResizeDrag: { handle: CanvasHandle; from: SelPoint; base: CanvasRect } | null = null;
    // A filter-handle drag. `cur` is the params as dragged so far — each move
    // is computed from it, since one handle's meaning can depend on another's
    // (tilt-shift's falloff sits beyond its focus). `before` is the adjustment
    // layer's params at press, for its single undo step.
    let filterDrag: {
      layerId: string | null;
      handle: HandleId;
      cur: AdjustmentParams;
      before: AdjustmentParams;
      /** The Gradient tool's Fill-layer mode made this layer on press: its
       *  creation is the undo step, so the release settles, not commits. */
      created?: boolean;
    } | null = null;
    const applyFilterPatch = (patch: Partial<AdjustmentParams>) => {
      if (!filterDrag) return;
      filterDrag.cur = { ...filterDrag.cur, ...patch };
      if (filterDrag.layerId) previewAdjustmentParams(filterDrag.layerId, filterDrag.cur);
      else setAdjustmentParam(patch);
      markDirty();
    };

    /** The resize handle under a screen point, if any (screen-space hit radius,
     *  so a handle stays grabbable at every zoom level). */
    const hitCanvasResizeHandle = (clientX: number, clientY: number): CanvasHandle | null => {
      if (!canvasResizeState.active) return null;
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const v = viewSize();
      const doc = docSize();
      let best: CanvasHandle | null = null;
      let bestDist = HANDLE_HIT_PX;
      for (const h of canvasHandlePoints(canvasResizeState.rect)) {
        const p = documentToScreen(h, viewportState, v, doc);
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d <= bestDist) {
          bestDist = d;
          best = h.id;
        }
      }
      return best;
    };
    let rafId = 0;
    const markDirty = () => {
      dirty = true;
    };
    // Selecting the Move tool arms a transform session immediately (the box shows
    // right away, Procreate-style), which flags the engine `interactionActive` and
    // makes layer ops like Clear silently no-op. Layer-menu actions call this
    // first to discard any pending, un-dragged move so the op can proceed. Set by
    // the pointer effect once its transform helpers exist.
    let finalizeMoveSession: (() => void) | null = null;

    /**
     * True between a GPU context restore and the artwork being read back in.
     * The engine rebuilds itself **blank** on restore and asks us to reload the
     * pixels from IndexedDB; a save landing in that window would write the
     * blank over the very copy the reload is reading. Stays true if the reload
     * fails, deliberately: never saving again is recoverable ("reopen from the
     * gallery"), overwriting the last good copy is not.
     */
    let restoringPixels = false;
    /**
     * Graphics memory (review F15): warn once when the drawing's canvas-sized
     * textures pass this device's likely budget, and again only after it has
     * dropped back under. A warning, not a refusal — the budget is a guess;
     * an allocation the GPU actually refuses is caught as GpuMemoryError.
     */
    let overBudget = false;
    const checkMemoryBudget = () => {
      if (disposing) return;
      const bytes = engine.gpuResidentBytes();
      const budget = deviceMemoryBudget();
      if (bytes > budget && !overBudget) {
        overBudget = true;
        logHealth('memory-over-budget', `${formatBytes(bytes)} needed, budget ${formatBytes(budget)}`);
        flashNotice(
          `This drawing now needs about ${formatBytes(bytes)} of graphics memory — more than this device is likely to have. If it slows down or the graphics reset, merge or delete layers, or use a smaller canvas.`,
          9000,
        );
      } else if (bytes <= budget * 0.9) {
        overBudget = false;
      }
    };

    let restoringSavedSelections = false;
    // Compact layer storage (Settings ▸ Documents): set before the engine is
    // built, because it packs the layers it restores as it loads them.
    sparseLayers.enabled = settingsState.compactLayers;
    // Health log (v0.241.13): graphics resets explain many later failures.
    // v0.252.14: with what was going on, so a report shows what triggers the
    // FIRST loss (the iPad logs so far only said that one happened).
    const openedAt = performance.now();
    let engineRef: PaintEngine | undefined;
    let lossNoted = false;
    const onLost = (silent: boolean) => {
      // The app giving the context back (closing the drawing) is not a loss.
      if (releasedOnPurpose(canvas) || lossNoted) return;
      lossNoted = true;
      let detail = '';
      try {
        const all = (l: readonly { children?: readonly unknown[] }[]): number =>
          l.reduce((n, x) => n + 1 + all((x.children ?? []) as { children?: readonly unknown[] }[]), 0);
        detail = lossDetail({
          width: documentState.docWidth,
          height: documentState.docHeight,
          depth: engineRef?.colorDepth,
          layers: all(documentState.layers),
          gpuBytes: engineRef?.gpuResidentBytes(),
          tool: toolState.tool,
          openFor: (performance.now() - openedAt) / 1000,
          hidden: document.visibilityState === 'hidden',
          contexts: glContextSummary(),
          trail: glTrail(),
        });
      } catch {
        /* best-effort: the loss itself is still logged */
      }
      if (silent) detail = `[no loss event: found by the 1 s check] ${detail}`;
      logHealth('gl-context-lost', detail || undefined);
      watchForRestore();
    };
    canvas.addEventListener('webglcontextlost', () => onLost(false));
    // v0.253.3: an iPad lost the drawing's graphics without ever firing
    // webglcontextlost (2026-12-21: black canvas, no recovery screen). While
    // the page is visible, look once a second.
    const silentCheck = window.setInterval(() => {
      if (lossNoted || document.visibilityState !== 'visible') return;
      if (glOf(canvas)?.isContextLost()) onLost(true);
    }, 1000);
    onCleanup(() => window.clearInterval(silentCheck));
    // Give the browser LOST_GIVE_UP_MS of visible time to restore the
    // graphics (a backgrounded page may wait as long as it likes); after that
    // say so, with Reload, instead of leaving a dead blank canvas.
    let lostWatch: number | undefined;
    const stopWatch = () => {
      if (lostWatch !== undefined) window.clearInterval(lostWatch);
      lostWatch = undefined;
    };
    const watchForRestore = () => {
      stopWatch();
      let visibleMs = 0;
      lostWatch = window.setInterval(() => {
        if (document.visibilityState === 'visible') visibleMs += 500;
        if (visibleMs >= LOST_GIVE_UP_MS) {
          stopWatch();
          setGraphicsGone(true);
        }
      }, 500);
    };
    canvas.addEventListener('webglcontextrestored', () => {
      stopWatch();
      lossNoted = false;
    });
    onCleanup(stopWatch);
    canvas.addEventListener('webglcontextrestored', () => logHealth('gl-context-restored'));
    // Built from a list whose pixels were already let go (initial-pixels.ts):
    // it would open blank and autosave the blank layers over the drawing.
    // Never expected; reload the page, which decodes the drawing afresh.
    if (initialPixelsReleased(props.initialLayers)) {
      logHealth('error', 'canvas built from released layers: reloaded');
      location.reload();
      throw new Error('This drawing must be read again; reloading.');
    }
    // A constructor that throws (born lost, a shader the GPU refused) leaves no
    // engine to dispose, so its context is released here (v0.252.7).
    const engine = constructEngine(canvas, () => new PaintEngine(canvas, {
      // Read ONCE, at construction — this engine belongs to this document for
      // its whole life, and every save addresses `engine.documentId`. See the
      // field's comment for the data-loss bug that motivated it.
      documentId: props.documentId,
      docWidth: props.docWidth,
      docHeight: props.docHeight,
      colorDepth: props.depth,
      colorSpace: props.colorSpace,
      historyBudgetBytes: deviceHistoryBudget(),
      dpi: props.dpi,
      paper: props.paper,
      wetModel: props.wetModel,
      pigmentModel: props.pigmentModel,
      addModel: props.addModel,
      initialLayers: props.initialLayers,
      // A text layer whose font is missing keeps its stored pixels (R5).
      fontMissing,
      onMissingFont: (family) =>
        flashNotice(
          `This text uses the font “${firstFamily(family)}”, which isn’t on this device, so it can’t be edited or moved without changing its look. Add the font (Properties ▸ Text ▸ Fonts), or convert the layer to a paint layer.`,
          7000,
        ),
      background:
        props.background === 'transparent'
          ? null
          : props.background
            ? ([...hexToRgb01(props.background), 1] as [number, number, number, number])
            : undefined,
      onNeedsRender: markDirty,
      onHistoryChange: setHistoryAvailability,
      onLayersChanged: (layers, activeId) => {
        setLayersMeta(layers, activeId);
        // Deferred: this also fires while the engine is still being built.
        queueMicrotask(checkMemoryBudget);
      },
      // Metadata-only edits (rename, lock, hide, opacity, colour label, group
      // collapse) never bump `contentVersion`, so nothing scheduled a save for
      // them and they were lost on reload. Schedule one directly — deliberately
      // not via `bumpContentVersion`, which would re-render every thumbnail.
      onMetaChanged: () => scheduleSave(),
      onContentChanged: bumpContentVersion,
      onContextRestored: () => {
        // The GPU context was lost (tab backgrounded, driver reset) then
        // restored — every layer texture is gone and the engine rebuilt a blank
        // document. Reload the artwork from the IndexedDB autosave so the user
        // doesn't silently lose their drawing. Autosave also flushes on
        // visibilitychange-hidden, which is the usual context-loss trigger, so
        // recovery is typically complete.
        setMixerPatch(null); // the Mixer's loaded patch went with the context
        if (replayActive || replayState.exporting) return;
        flashNotice('Graphics were reset — restoring your drawing…', 4000);
        // Bar autosave until the pixels are actually back. The engine rebuilt
        // itself blank; a save firing here would write that blank over the
        // stored copy we are in the middle of reading.
        restoringPixels = true;
        void (async () => {
          // The stored copy is the drawing now, at the size it was saved at: a
          // resize that had not been saved yet is undone with the rest of the
          // unsaved work (review F04 — this used to refuse, and the drawing
          // stayed blank until reopened). Undo history cannot come back: its
          // steps point at the textures the reset destroyed.
          const ok = await reloadFromStorage(documentState.activeLayerId);
          flashNotice(
            ok
              ? 'Graphics were reset — your drawing is back from its last save. Undo history was cleared.'
              : 'Could not restore after a graphics reset — reopen the drawing from the gallery.',
            ok ? 5000 : 8000,
          );
        })();
      },
      onSelectionChanged: setSelectionActive,
      onSavedSelectionsChanged: (list) => {
        setSavedSelectionList(list);
        if (!restoringSavedSelections) scheduleSave();
      },
      // The device's layer limit (iPad/iPhone and small devices; Procreate-
      // style, memory-budget.ts), then the limit without a licence
      // (state/features.ts). A drawing already over the device limit keeps
      // its layers; only adding more is refused.
      canAddLayers: (adding, current) => {
        const limit = deviceLayerLimitFor(engine.width, engine.height, engine.colorDepth);
        if (limit !== null && current + adding > limit) {
          flashNotice(
            `This device allows up to ${limit} layers at this canvas size and depth. Merge or delete layers to add more, or use a smaller canvas or a lower bit depth.`,
            8000,
          );
          return false;
        }
        return requireLayerRoom(current, adding);
      },
      // Guide lines move with the artwork on Canvas Size / Crop / Image Size.
      onReframe: (sx, sy, dx, dy) => (guidesState.lines.length ? reframeGuides(sx, sy, dx, dy) : undefined),
      onSymbolsChanged: (lib) => {
        setSymbolLibraryView(lib);
        markDirty();
        if (!restoringSavedSelections) scheduleSave();
      },
      onSwatchesChanged: (lib) => {
        setGlobalSwatchesView(lib);
        markDirty();
        if (!restoringSavedSelections) scheduleSave();
      },
      onArtBrushesChanged: (lib) => {
        setArtBrushesView(lib);
        markDirty();
        if (!restoringSavedSelections) scheduleSave();
      },
      onFillPatternsChanged: (lib) => {
        setPatternsView(lib);
        markDirty();
        if (!restoringSavedSelections) scheduleSave();
      },
      onArtboardsChanged: (boards) => {
        setArtboardList(boards);
        markDirty();
        if (!restoringSavedSelections) scheduleSave();
      },
      onDocSizeChanged: (w, h) => {
        // Bubble the new dimensions up so the editor reflows its size props
        // (status bar, overlays, save meta), then re-fit the reframed canvas.
        setDocumentSize(w, h); // keep the store's copy in step for page-fitting features
        props.onDocResized?.(w, h);
        fitToView(viewSize(), { width: w, height: h }, rulerReserve());
      },
    }));
    // The engine has every layer on the GPU now: drop the decoded copy the
    // editor still holds (on iPad the page and the GPU share one memory).
    if (props.initialLayers) releaseInitialPixels(props.initialLayers);
    engineRef = engine;
    registerHistoryHandler({ undo: () => engine.undo(), redo: () => engine.redo(), step: (n) => engine.stepHistory(n) });
    // A layer or mask the GPU refused to allocate (review F15) fails before
    // anything is inserted, so the drawing is unchanged — say why, instead of
    // an uncaught error.
    const onGpuMemory = (err: unknown): boolean => {
      if (!(err instanceof GpuMemoryError)) return false;
      flashNotice(`${err.message}. Merge or delete layers, or use a smaller canvas or bit depth.`, 8000);
      return true;
    };
    const onWindowError = (e: ErrorEvent) => {
      if (onGpuMemory(e.error)) e.preventDefault();
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (onGpuMemory(e.reason)) e.preventDefault();
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onRejection);
    onCleanup(() => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onRejection);
    });
    // Saved selections come back with the document; restoring them is not an
    // edit, so it must not schedule a save.
    restoringSavedSelections = true;
    engine.setSavedSelections(props.savedSelections);
    engine.loadArtboards(props.artboards);
    engine.loadSymbols(props.symbols);
    engine.loadSwatches(props.swatches);
    engine.loadArtBrushes(props.artBrushes);
    engine.loadFillPatterns(props.fillPatterns);
    // Paths saved before v0.241.26 keep their brush from now on (R5); saved
    // once the save machinery is up (below).
    const frozenPaths = engine.freezePathBrushes();
    registerSymbolLibrarySetter((next, label) => engine.setSymbolLibrary(next, label));
    onCleanup(() => registerSymbolLibrarySetter(null));
    restoringSavedSelections = false;

    setActiveColorDepth(engine.colorDepth);
    onCleanup(() => setActiveColorDepth(null));

    // Tell the artist if the GPU couldn't honor the requested bit depth (the
    // document keeps its chosen depth in metadata; it just runs downgraded here).
    if (engine.colorDepth !== props.depth) {
      const label = (d: ColorDepth) =>
        d === '32-bit-float' ? '32-bit float' : d === '16-bit-float' ? '16-bit float' : '8-bit';
      flashNotice(`${label(props.depth)} not supported here — using ${label(engine.colorDepth)}`, 3000);
    }
    // Tell the artist if Display-P3 couldn't be tagged here (falls back to sRGB).
    if (props.colorSpace === 'display-p3' && engine.colorSpace !== 'display-p3') {
      flashNotice('Display-P3 not supported here — using sRGB', 3000);
    }
    setActiveColorSpace(engine.colorSpace);
    onCleanup(() => setActiveColorSpace(null));

    // ── Image insert + clipboard ──
    // The copied pixels live in the clipboard STORE, not here: this closure dies
    // with the canvas on every document switch, and a clipboard that dies with
    // it cannot carry anything between drawings.

    const insertBitmap = (bmp: ImageBitmap) => {
      engine.insertImage(bmp);
      markDirty();
    };
    const insertImageFromFile = (file: File | null | undefined) => {
      if (!file) return;
      // Netpbm has no browser decoder — parse it ourselves, then insert as usual.
      if (isNetpbmName(file.name)) {
        void file
          .arrayBuffer()
          .then(netpbmToBitmap)
          .then(insertBitmap)
          .catch((e) => flashNotice(`Couldn't insert image: ${(e as Error).message}`, 4000));
        return;
      }
      if (!file.type.startsWith('image/')) return;
      void createImageBitmap(file).then(insertBitmap).catch(() => {});
    };
    const insertImageFromBlob = (blob: Blob) => {
      void createImageBitmap(blob).then(insertBitmap).catch(() => {});
    };
    const pickImageFile = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = `image/*,${NETPBM_EXTS.join(',')}`;
      input.onchange = () => insertImageFromFile(input.files?.[0]);
      input.click();
    };
    // Load an image from a (usually cross-origin) URL and insert it as a layer.
    // Tries fetch first; on a CORS/network failure falls back to an <img> load,
    // which still rejects via createImageBitmap if the host serves no CORS
    // headers (tainted). Returns whether an image was inserted.
    const insertImageFromUrl = async (url: string): Promise<boolean> => {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (res.ok) {
          const blob = await res.blob();
          if (blob.type.startsWith('image/')) {
            insertImageFromBlob(blob);
            return true;
          }
        }
      } catch {
        // fall through to the <img> path
      }
      return await new Promise<boolean>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () =>
          void createImageBitmap(img)
            .then((bmp) => {
              insertBitmap(bmp);
              resolve(true);
            })
            .catch(() => resolve(false));
        img.onerror = () => resolve(false);
        img.src = url;
      });
    };
    // Pull the first http(s) image URL out of the clipboard's text payloads —
    // Safari often copies an image as a link/HTML (e.g. from Pinterest) rather
    // than as a raw bitmap.
    const imageUrlFromClipboard = async (items: ClipboardItem[]): Promise<string | null> => {
      const firstUrl = (text: string): string | null =>
        text
          .split(/[\r\n]+/)
          .map((l) => l.trim())
          .find((l) => /^https?:\/\//i.test(l)) ?? null;
      for (const item of items) {
        if (item.types.includes('text/uri-list')) {
          const url = firstUrl(await (await item.getType('text/uri-list')).text());
          if (url) return url;
        }
      }
      for (const item of items) {
        if (item.types.includes('text/html')) {
          const html = await (await item.getType('text/html')).text();
          const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
          if (m && /^https?:\/\//i.test(m[1])) return m[1];
        }
      }
      for (const item of items) {
        if (item.types.includes('text/plain')) {
          const text = (await (await item.getType('text/plain')).text()).trim();
          if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp|avif|bmp)(\?|#|$)/i.test(text)) return text;
        }
      }
      return null;
    };
    // Touch-only paste: read an image straight off the system clipboard via the
    // async Clipboard API (iPadOS Safari supports this without a Cmd+V or an
    // editable field). Handles a raw bitmap *or* a copied image link/HTML, and
    // shows a notice (rather than silently opening the file picker) when the
    // clipboard holds no usable image.
    const pasteImageFromSystem = async () => {
      try {
        const clip = navigator.clipboard as Clipboard & {
          read?: () => Promise<ClipboardItem[]>;
        };
        if (typeof clip?.read !== 'function') {
          flashNotice('Clipboard paste is not supported here — use the Insert image button', 3500);
          return;
        }
        const items = await clip.read();
        // 1) A raw image blob on the clipboard.
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            insertImageFromBlob(await item.getType(imgType));
            return;
          }
        }
        // 2) A copied image link / HTML (common from Pinterest & web galleries).
        const url = await imageUrlFromClipboard(items);
        if (url) {
          if (await insertImageFromUrl(url)) return;
          flashNotice("Couldn't load that image (the site may block cross-site access) — save it to Photos, then Insert image", 4500);
          return;
        }
        flashNotice('No image on the clipboard — copy an image first, or use the Insert image button', 4000);
      } catch {
        flashNotice('Clipboard access was blocked — use the Insert image button instead', 3500);
      }
    };
    const doCopy = () => {
      if (copyVSelection(false)) return; // Select Shape: the shapes, not pixels
      const r = engine.copyRegion();
      setClipboardRegion(r ? { ...r, sourceDocumentId: engine.documentId } : null);
    };
    const doCut = () => {
      if (copyVSelection(true)) return;
      const r = engine.copyRegion();
      if (!r) return;
      setClipboardRegion({ ...r, sourceDocumentId: engine.documentId });
      if (documentState.activeLayerId) {
        finalizeMoveSession?.(); // else an armed Move session blocks the clear
        engine.clearLayer(documentState.activeLayerId);
      }
      markDirty();
    };
    const doCopyLayer = (id: string) => {
      const clip = engine.copyNode(id);
      if (!clip) return;
      setClipboardNode(clip);
      const n = clipLayerCount(clip.root);
      flashNotice(
        clip.root.kind === 'group' ? `Copied group (${n} layer${n === 1 ? '' : 's'}) — Paste to place it` : 'Copied layer — Paste to place it',
        2200,
      );
    };
    const doSelectionToLayer = (cut: boolean) => {
      // Select Shape: Ctrl+J duplicates the selected shapes on their layer.
      if (!cut && duplicateVSelection()) return;
      if (!engine.hasSelection) {
        if (!cut && documentState.activeLayerId) {
          engine.duplicateLayer(documentState.activeLayerId);
          markDirty();
        }
        return;
      }
      finalizeMoveSession?.(); // an armed Move session blocks the clear
      if (engine.selectionToLayer(cut)) markDirty();
      else flashNotice(cut ? 'Nothing selected to cut on this layer' : 'Nothing selected to copy on this layer', 2200);
    };
    const doPaste = () => {
      const src = pasteSource();
      if (src === 'shapes') {
        pasteShapes();
        return;
      }
      if (src === 'node') {
        const clip = clipboardNode()!;
        if (!engine.pasteNode(clip)) return;
        if (clip.sourceDocumentId && clip.sourceDocumentId !== engine.documentId) {
          flashNotice('Pasted from another drawing', 2200);
        }
        markDirty();
        return;
      }
      const clip = clipboardRegion();
      if (!clip) return;
      engine.pasteRegion(clip);
      if (clip.sourceDocumentId && clip.sourceDocumentId !== engine.documentId) {
        flashNotice('Pasted from another drawing', 2200);
      }
      markDirty();
    };
    registerFrameRenderer((p) => engine.renderAnimationFrame(p.soloIds, p.alwaysIds, p.sheets, p.motion, p.shapes));
    // Guides are undoable through the same stack as everything else (see
    // PaintEngine.pushExternalHistory) — an accidental nudge should answer to
    // Ctrl+Z like any other edit.
    registerGuideHistory((entry) => engine.pushExternalHistory(entry, 'Guide'));
    registerClipboardHandler({
      insertImageFile: pickImageFile,
      insertImageBlob: insertImageFromBlob,
      pasteImageFromSystem: () => void pasteImageFromSystem(),
      copy: doCopy,
      cut: doCut,
      paste: doPaste,
      copyLayer: doCopyLayer,
      selectionToLayer: doSelectionToLayer,
      hasClipboard: () => pasteSource() !== null,
    });

    // System clipboard / Ctrl+V: prefer a pasted image, else the internal region.
    const onPaste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const items = e.clipboardData?.items;
      if (items) {
        for (const it of items) {
          if (it.type.startsWith('image/')) {
            const file = it.getAsFile();
            if (file) {
              e.preventDefault();
              insertImageFromFile(file);
              return;
            }
          }
        }
      }
      // Motion keys copied last: they go in at the playhead, not on the canvas.
      if (keysCopiedLast() && animationState.enabled) {
        e.preventDefault();
        pasteKeys();
        return;
      }
      if (pasteSource()) {
        e.preventDefault();
        doPaste();
      }
    };
    window.addEventListener('paste', onPaste);

    // Drag & drop an image file onto the canvas.
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      const file = e.dataTransfer?.files?.[0];
      // `.ppm` & friends often arrive with an empty/odd MIME type — match the name too.
      if (file && (file.type.startsWith('image/') || isNetpbmName(file.name))) {
        e.preventDefault();
        insertImageFromFile(file);
      }
    };
    canvas.addEventListener('dragover', onDragOver);
    canvas.addEventListener('drop', onDrop);
    onCleanup(() => {
      registerClipboardHandler(null);
      registerPathOpsHandler(null);
      registerFrameRenderer(null);
      window.removeEventListener('paste', onPaste);
      canvas.removeEventListener('dragover', onDragOver);
      canvas.removeEventListener('drop', onDrop);
    });

    registerSelectionHandler({
      selectAll: () => engine.selectAll(),
      invert: () => engine.invertSelection(),
      feather: (px) => engine.setSelectionFeather(px),
      grow: (deltaPx) => engine.growSelection(deltaPx),
      smooth: (px) => engine.smoothSelection(px),
      clear: () => engine.deselect(),
      save: (name) => engine.saveSelection(name),
      load: (id, mode) => {
        engine.loadSelection(id, mode);
        markDirty();
      },
      deleteSaved: (id) => engine.deleteSavedSelection(id),
    });
    // ── Recording mode: start/stop the engine's command log; persist on stop. ──
    let recPollTimer: ReturnType<typeof setInterval> | undefined;
    const stopRecPoll = () => {
      if (recPollTimer) clearInterval(recPollTimer);
      recPollTimer = undefined;
    };
    const onRecordToggle = () => {
      if (engine.isRecording) {
        stopRecPoll();
        const rec = engine.stopRecording();
        setRecording(false);
        if (rec && rec.commands.length > 0) {
          void putRecording(
            {
              id: crypto.randomUUID(),
              docId: engine.documentId,
              name: `Recording ${new Date().toLocaleString()}`,
              createdAt: Date.now(),
              durationMs: rec.durationMs,
              commandCount: rec.commands.length,
            },
            rec,
          ).catch(() => {});
          flashNotice(`Recording saved · ${rec.commands.length} steps — open Replays to play/download`);
        } else {
          flashNotice('Recording discarded (empty)');
        }
      } else {
        void engine.startRecording().then(() => {
          setRecording(true, 0);
          recPollTimer = setInterval(() => setRecordingCount(engine.recordedCount), 600);
          flashNotice('Recording…');
        });
      }
    };
    registerRecordingToggle(onRecordToggle);

    // ── Full-UI screencast capture (getDisplayMedia) — the Procreate-style
    // "record everything you see" option, parallel to the command log. ──
    let screenHandle: ScreenCaptureHandle | null = null;
    const saveScreenRecording = (blob: Blob, mime: string) => {
      setScreenCapturing(false);
      screenHandle = null;
      if (!blob.size) {
        flashNotice('Screen capture was empty');
        return;
      }
      void putScreenRecording(
        {
          id: crypto.randomUUID(),
          docId: engine.documentId,
          name: `Screen capture ${new Date().toLocaleString()}`,
          createdAt: Date.now(),
          durationMs: 0,
          commandCount: 0,
          kind: 'screen',
          mime,
        },
        blob,
      ).catch(() => {});
      flashNotice('Screen capture saved — open Replays to play/download');
    };
    const onScreenToggle = () => {
      if (screenHandle) {
        const h = screenHandle;
        void h.stop().then((blob) => saveScreenRecording(blob, h.mime));
        return;
      }
      if (!isScreenCaptureSupported()) {
        flashNotice('Screen capture is not supported in this browser');
        return;
      }
      void startScreenCapture((blob) => {
        // User stopped sharing via the browser's own UI.
        const mime = screenHandle?.mime ?? blob.type;
        saveScreenRecording(blob, mime);
      })
        .then((handle) => {
          screenHandle = handle;
          setScreenCapturing(true);
          flashNotice('Screen capture started — draw, then stop to save');
        })
        .catch(() => {
          // User dismissed the picker, or permission denied.
          setScreenCapturing(false);
          flashNotice('Screen capture cancelled');
        });
    };
    registerScreenCaptureToggle(onScreenToggle);

    // Store setters (tool pick, panel toggle) call recordUiAction → here → the
    // engine's interaction track, so replay can re-issue them on the real UI.
    registerUiActionRecorder((action, payload) =>
      engine.recordInteraction({ kind: 'ui', action, payload }),
    );

    // ── Replay: rebuild the recording's start state in the live engine and step
    // the command log; snapshot/restore the user's document around it. ──
    let replayRaf = 0;
    let replayCmds: import('../../engine/recording/recorder').RecCommand[] = [];
    let replayCursor = 0;
    dryWetAction = () => {
      engine.dryWet();
      markDirty();
    };
    wetTiltAction = (x, y) => {
      engine.setWetTilt(x, y);
      markDirty();
    };
    let replayActive = false;
    let replayPlaying = false;
    let replaySpeed = 4;
    let replayElapsed = 0; // playback ms consumed so far
    let replayClock = 0; // performance.now() at last resume
    let replayDuration = 0;
    let savedActive: string | null = null;
    /**
     * Before a replay or video export swaps the recording into the engine,
     * write everything: the stored copy is then the drawing to come back to
     * (review F05). It used to snapshot through `serializeLayersForFile`,
     * which drops off-canvas pixels and impasto relief, and restore through a
     * converter that drops PSD metadata — the open path keeps all of them.
     */
    const saveBeforeReplay = async (): Promise<boolean> => {
      const wasWet = engine.wetActive;
      engine.dryWet();
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      await saveQueue.settled();
      if (unsaved || wasWet || saveQueue.takePending() || documentState.saveStatus !== 'saved') {
        await doSave();
      }
      if (documentState.saveStatus === 'saved') return true;
      flashNotice("Couldn't save your drawing first, so that didn't start — try again in a moment.", 6000);
      retrySoon();
      return false;
    };
    /**
     * Load the stored drawing back into the engine — after a replay/export,
     * and after a GPU reset (review F04). Saves stay barred
     * (`restoringPixels`) and the canvas takes no input until it is back, so
     * nothing can write a blank or replayed engine over the drawing in
     * between; on failure they stay barred (the stored copy is intact). The
     * canvas takes the stored size first: a recording can resize it, and a
     * resize may not have been saved before a reset. Call it BEFORE clearing
     * `replayActive`/`exporting`, so there is no gap. True when restored.
     */
    const reloadFromStorage = async (activeId: string | null): Promise<boolean> => {
      restoringPixels = true;
      canvas.style.pointerEvents = 'none';
      try {
        const stored = await props.onRequestReloadLayers?.();
        if (stored && stored.layers.length > 0 && engine.pixelsReadable) {
          if (stored.width !== engine.width || stored.height !== engine.height) {
            engine.resizeCanvas(stored.width, stored.height, 0, 0, null);
          }
          engine.loadLayers(stored.layers, activeId);
          restoringPixels = false;
          markDirty();
          return true;
        }
        console.warn('[restore] nothing usable to reload', stored ? `${stored.layers.length} layers` : 'no stored copy');
        return false;
      } catch (err) {
        console.error('[restore] reload failed', err);
        return false;
      } finally {
        if (!left) canvas.style.pointerEvents = '';
      }
    };
    const restoreAfterReplay = async (activeId: string | null): Promise<void> => {
      if (!(await reloadFromStorage(activeId))) {
        flashNotice("Couldn't bring your drawing back after the replay — reopen it from the gallery.", 8000);
      }
    };
    // The loaded recording's start state, kept so "replay again" can reload it.
    let replayInit: import('../../engine/paint-engine').InitialNode[] | null = null;
    let replayInitActive: string | null = null;
    // Interaction track for the active replay: the ghost cursor traces these.
    let replayInteractions: RecInteraction[] = [];
    let replayGhost: { x: number; y: number; down: boolean } | null = null;
    // UI-action playback cursor + the user's UI state, restored when replay ends.
    let replayUiIdx = 0;
    let savedUi: { tool: typeof toolState.tool; layers: boolean; brush: boolean } | null = null;
    // Dispatch UI actions (tool/panel) due at-or-before `ms` to the real stores.
    const applyUiUpTo = (ms: number) => {
      while (replayUiIdx < replayInteractions.length) {
        const it = replayInteractions[replayUiIdx];
        if (it.t > ms) break;
        if (it.kind === 'ui' && it.action) applyUiAction(it.action, it.payload);
        replayUiIdx++;
      }
    };
    const restoreUi = () => {
      if (!savedUi) return;
      if (toolAvailable(savedUi.tool)) setTool(savedUi.tool);
      setLayersPanelOpen(savedUi.layers);
      setBrushPanelOpen(savedUi.brush);
      savedUi = null;
    };
    // The last pointer sample at-or-before `ms` (document space), or null.
    const cursorAt = (ms: number): { x: number; y: number; down: boolean } | null => {
      let found: RecInteraction | null = null;
      for (const it of replayInteractions) {
        if (it.kind !== 'pointer') continue;
        if (it.t > ms) break;
        found = it;
      }
      return found ? { x: found.x ?? 0, y: found.y ?? 0, down: !!found.down } : null;
    };
    // Draw the ghost cursor onto the overlay (screen space) during replay.
    const drawReplayCursor = (ctx: CanvasRenderingContext2D) => {
      if (!replayActive || !replayGhost) return;
      const s = documentToScreen(replayGhost, viewportState, viewSize(), docSize());
      const r = replayGhost.down ? 9 : 7;
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.fillStyle = replayGhost.down ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fill();
      ctx.restore();
    };

    const replayStop = () => {
      if (replayRaf) cancelAnimationFrame(replayRaf);
      replayRaf = 0;
      replayPlaying = false;
    };
    const replayTick = () => {
      replayRaf = 0;
      if (!replayActive || !replayPlaying) return;
      const now = performance.now();
      replayElapsed += (now - replayClock) * replaySpeed;
      replayClock = now;
      while (replayCursor < replayCmds.length && replayCmds[replayCursor].t <= replayElapsed) {
        engine.applyCommand(replayCmds[replayCursor]);
        replayCursor++;
      }
      replayGhost = cursorAt(replayElapsed);
      applyUiUpTo(replayElapsed);
      markDirty();
      patchReplay({
        index: replayCursor,
        elapsedMs: Math.min(replayElapsed, replayDuration),
        playing: replayCursor < replayCmds.length,
      });
      if (replayCursor >= replayCmds.length) {
        replayPlaying = false; // reached the end (paused at last frame)
      } else {
        replayRaf = requestAnimationFrame(replayTick);
      }
    };
    // Active video-export abort handle (user cancel or stall watchdog).
    let exportAbort: AbortController | null = null;
    const replayController = {
      play: (meta: RecordingMeta) => {
        void (async () => {
          if (engine.isRecording) {
            flashNotice('Stop recording before replaying');
            return;
          }
          if (restoringPixels) return; // the drawing isn't back yet
          // First entry: write everything (the stored copy is what comes back
          // afterwards), and let a running save finish — loadLayers frees the
          // textures it reads, and those read back blank.
          if (!replayActive && !(await saveBeforeReplay())) return;
          const rec = await getRecording(meta.id);
          if (!rec) return;
          if (!replayActive) {
            // First entry: remember the user's layer + UI to restore.
            savedActive = documentState.activeLayerId;
            savedUi = {
              tool: toolState.tool,
              layers: uiState.layersPanelOpen,
              brush: uiState.brushPanelOpen,
            };
          }
          await prepareCommands(rec.commands); // decode any inserted-image payloads
          const init = await fileLayersToInitial(rec.docInit.layers, rec.docInit.width, rec.docInit.height);
          replayInit = init;
          replayInitActive = rec.docInit.activeLayerId;
          replayStop(); // cancel any prior loop BEFORE we arm this one
          engine.loadLayers(init, rec.docInit.activeLayerId);
          replayCmds = rec.commands;
          replayInteractions = rec.interactions ?? [];
          replayGhost = cursorAt(0);
          replayUiIdx = 0;
          applyUiUpTo(0);
          replayCursor = 0;
          replayElapsed = 0;
          // Timeline ends at the last action, not the idle gap before Stop.
          replayDuration = replayCmds.length ? replayCmds[replayCmds.length - 1].t : rec.durationMs;
          replaySpeed = replayState.speed;
          replayActive = true;
          replayPlaying = true;
          replayClock = performance.now();
          markDirty();
          patchReplay({
            active: meta, playing: true, index: 0, total: replayCmds.length,
            elapsedMs: 0, durationMs: replayDuration,
          });
          replayRaf = requestAnimationFrame(replayTick);
        })();
      },
      pause: () => {
        replayStop();
        patchReplay({ playing: false });
      },
      resume: () => {
        if (!replayActive) return;
        if (replayCursor >= replayCmds.length) return; // at the end
        replayPlaying = true;
        replayClock = performance.now();
        patchReplay({ playing: true });
        replayRaf = requestAnimationFrame(replayTick);
      },
      setSpeed: (s: number) => {
        replaySpeed = s;
        patchReplay({ speed: s });
      },
      seek: (ms: number) => {
        if (!replayActive || !replayInit) return;
        const t = Math.max(0, Math.min(replayDuration, ms));
        // Rewinding can't be done forward — reload the start state and re-apply.
        if (t < replayElapsed) {
          engine.loadLayers(replayInit, replayInitActive);
          replayCursor = 0;
          replayUiIdx = 0; // UI actions re-applied from the start (idempotent)
        }
        while (replayCursor < replayCmds.length && replayCmds[replayCursor].t <= t) {
          engine.applyCommand(replayCmds[replayCursor]);
          replayCursor++;
        }
        applyUiUpTo(t);
        // Scrubbing pauses playback; press play to resume from here.
        replayStop();
        replayPlaying = false;
        replayElapsed = t;
        replayGhost = cursorAt(t);
        markDirty();
        patchReplay({ index: replayCursor, elapsedMs: t, playing: false });
      },
      restart: () => {
        if (!replayActive || !replayInit) return;
        replayStop(); // cancel any prior loop BEFORE we arm this one
        engine.loadLayers(replayInit, replayInitActive);
        replayCursor = 0;
        replayElapsed = 0;
        replayGhost = cursorAt(0);
        replayUiIdx = 0;
        applyUiUpTo(0);
        replaySpeed = replayState.speed;
        replayPlaying = true;
        replayClock = performance.now();
        markDirty();
        patchReplay({ playing: true, index: 0, elapsedMs: 0 });
        replayRaf = requestAnimationFrame(replayTick);
      },
      branch: () => {
        // "Continue from here" as a NEW document — the original is preserved
        // (restored here), the replayed-to-here state is saved as a fresh doc we
        // navigate to. Avoids overwriting the open document.
        if (!replayActive) return;
        replayStop();
        // Bar saves before replay ends: the engine still holds the replay, and
        // the navigation below leaves without saving it (`leaveDocument`).
        restoringPixels = true;
        replayActive = false;
        replayInteractions = [];
        replayGhost = null;
        restoreUi();
        void (async () => {
          // The replayed-to-here state (a full read: the save cache belongs to
          // the drawing, not the replay).
          const layers = await engine.serializeLayers({ full: true });
          const composite = engine.compositeToCanvas();
          let thumbnail: Blob | null = null;
          if (composite) {
            const scale = Math.min(1, 320 / composite.width, 240 / composite.height);
            const tc = document.createElement('canvas');
            tc.width = Math.max(1, Math.round(composite.width * scale));
            tc.height = Math.max(1, Math.round(composite.height * scale));
            tc.getContext('2d')?.drawImage(composite, 0, 0, tc.width, tc.height);
            thumbnail = await new Promise<Blob | null>((r) => tc.toBlob(r, 'image/jpeg', 0.8));
          }
          const newId = crypto.randomUUID();
          await putDocument(
            {
              id: newId,
              name: `${documentState.documentName || 'Drawing'} (branch)`,
              width: engine.width,
              height: engine.height,
              dpi: ownMeta.dpi,
              depth: ownMeta.depth,
              colorSpace: ownMeta.colorSpace,
              wetModel: ownMeta.wetModel,
              pigmentModel: storedPigmentModel(ownMeta.pigmentModel),
              addModel: storedAddModel(ownMeta.addModel),
              updatedAt: Date.now(),
              thumbnail,
            },
            { id: newId, layers, reference: referenceForSave() ?? undefined },
          );
          // The original stays as stored; open the new branch doc.
          patchReplay({ active: null, playing: false });
          flashNotice('Branched to a new document');
          navigate(`/editor/${newId}`);
        })();
      },
      exit: () => {
        if (!replayActive) return;
        replayStop();
        // Restore first (it bars saves synchronously), then end replay.
        void restoreAfterReplay(savedActive);
        replayActive = false;
        replayInteractions = [];
        replayGhost = null;
        restoreUi();
        patchReplay({ active: null, playing: false });
      },
      exportVideo: (meta: RecordingMeta, format: 'webm' | 'mp4' | 'gif') => {
        void (async () => {
          if (replayActive || replayState.exporting || engine.isRecording || restoringPixels) return;
          const w = engine.width;
          const h = engine.height;
          // GIF is far heavier per pixel and frame, so cap it smaller + slower.
          const fps = format === 'gif' ? 12 : 30;
          const longCap = format === 'gif' ? 640 : 1280;
          const even = format !== 'gif'; // H.264 needs even dimensions; GIF doesn't
          const k = Math.min(1, longCap / Math.max(w, h));
          const round = (n: number) => (even ? Math.max(2, Math.round(n / 2) * 2) : Math.max(1, Math.round(n)));
          const ow = round(w * k);
          const oh = round(h * k);
          // The file type decides the name, so settle MP4-or-WebM, then ask
          // where to save before the long setup and render below.
          const mp4Codec = format === 'mp4' ? await canExportMp4(ow, oh) : null;
          const ext = format === 'gif' ? 'gif' : mp4Codec ? 'mp4' : 'webm';
          const pending = await askWhereToSave(`${meta.name}.${ext}`, {
            description: ext === 'gif' ? 'GIF animation' : `${ext.toUpperCase()} video`,
            mime: ext === 'gif' ? 'image/gif' : `video/${ext}`,
            ext: `.${ext}`,
          });
          if (!pending) return;
          if (replayActive || replayState.exporting || engine.isRecording || restoringPixels) return;
          // Write everything first: the stored copy is what comes back (see play).
          if (!(await saveBeforeReplay())) return;
          const rec = await getRecording(meta.id);
          if (!rec) return;
          await prepareCommands(rec.commands); // decode any inserted-image payloads
          const snapActive = documentState.activeLayerId;
          const init = await fileLayersToInitial(rec.docInit.layers, w, h);
          // Exporting from here on: no save may write the recording's state.
          patchReplay({ exporting: true, exportPct: 0 });
          engine.loadLayers(init, rec.docInit.activeLayerId);

          const cap = document.createElement('canvas');
          cap.width = ow;
          cap.height = oh;
          const cctx = cap.getContext('2d', { willReadFrequently: format === 'gif' });
          // Map the timelapse to the last action, not the idle gap before Stop.
          const effDur = rec.commands.length ? rec.commands[rec.commands.length - 1].t : rec.durationMs;
          const durSec = Math.min(20, Math.max(3, Math.round(effDur / 1000) || 3));
          const totalFrames = Math.max(2, durSec * fps);
          let cursor = 0;
          const exportInteractions = rec.interactions ?? [];
          // Last pointer sample at-or-before `ms`, mapped into export space.
          const exportCursorAt = (ms: number): { x: number; y: number; down: boolean } | null => {
            let found: RecInteraction | null = null;
            for (const it of exportInteractions) {
              if (it.kind !== 'pointer') continue;
              if (it.t > ms) break;
              found = it;
            }
            return found ? { x: (found.x ?? 0) * (ow / w), y: (found.y ?? 0) * (oh / h), down: !!found.down } : null;
          };
          const renderFrame = (f: number) => {
            const t = (f / (totalFrames - 1)) * effDur;
            while (cursor < rec.commands.length && rec.commands[cursor].t <= t) {
              engine.applyCommand(rec.commands[cursor++]);
            }
            // Don't markDirty here — the on-screen render could run at a zoom
            // supersample factor and thrash the compositor buffers against the
            // doc-res export composite. The progress bar shows status instead.
            const composite = engine.compositeToCanvas({ surface: true });
            if (cctx) {
              cctx.fillStyle = '#fff';
              cctx.fillRect(0, 0, ow, oh);
              if (composite) cctx.drawImage(composite, 0, 0, ow, oh);
              const gc = exportCursorAt(t);
              if (gc) {
                const r = (gc.down ? 9 : 7) * (ow / w);
                cctx.lineWidth = 2 * (ow / w);
                cctx.strokeStyle = 'rgba(0,0,0,0.85)';
                cctx.fillStyle = gc.down ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.5)';
                cctx.beginPath();
                cctx.arc(gc.x, gc.y, r, 0, Math.PI * 2);
                cctx.fill();
                cctx.stroke();
              }
            }
          };
          // Abort handle for user cancel + a stall watchdog: if progress hasn't
          // advanced for STALL_MS (a wedged encoder), auto-abort so the UI can't
          // get pinned in the export state with a frozen bar.
          const abort = new AbortController();
          exportAbort = abort;
          const STALL_MS = 30_000;
          let lastTick = Date.now();
          const onProgress = (p: number) => {
            lastTick = Date.now();
            patchReplay({ exportPct: p });
          };
          const watchdog = setInterval(() => {
            if (Date.now() - lastTick > STALL_MS) abort.abort('stalled');
          }, 2_000);

          patchReplay({ exporting: true, exportPct: 0 });
          try {
            if (!cctx) throw new Error('no 2d context');
            const sig = abort.signal;
            const blob =
              format === 'gif'
                ? await renderToGif(cap, fps, totalFrames, renderFrame, onProgress, sig)
                : mp4Codec
                  ? await renderToMp4(cap, fps, totalFrames, renderFrame, onProgress, mp4Codec, sig)
                  : await renderToWebm(cap, fps, totalFrames, renderFrame, onProgress, sig);
            const out = await pending.write(blob);
            const note = fallbackNote(out);
            flashNotice(
              note ??
                (format === 'mp4' && ext === 'webm'
                  ? 'mp4 unsupported here — exported .webm'
                  : `${ext === 'gif' ? 'GIF' : 'Video'} exported (.${ext})`),
              note ? 6000 : undefined,
            );
          } catch (e) {
            // Distinguish a deliberate/stalled abort from a genuine failure.
            flashNotice(
              e instanceof ExportAborted
                ? abort.signal.reason === 'stalled'
                  ? 'Export stalled — cancelled'
                  : 'Export cancelled'
                : 'Export not supported in this browser',
            );
          } finally {
            clearInterval(watchdog);
            if (exportAbort === abort) exportAbort = null;
            // Restore the user's document (bars saves until it is back).
            const restored = restoreAfterReplay(snapActive);
            patchReplay({ exporting: false, exportPct: 0 });
            await restored;
          }
        })();
      },
      cancelExport: () => exportAbort?.abort(),
    };
    registerReplayController(replayController);

    onCleanup(() => {
      stopRecPoll();
      replayStop();
      registerRecordingToggle(null);
      registerScreenCaptureToggle(null);
      registerUiActionRecorder(null);
      registerReplayController(null);
      // Tear down any in-flight screencast so its display stream is released.
      if (screenHandle) void screenHandle.stop().catch(() => {});
      screenHandle = null;
      setScreenCapturing(false);
      setRecording(false);
    });

    registerAdjustmentHandler({
      begin: (kind) => engine.beginAdjustment(kind),
      update: (params) => {
        engine.updateAdjustment(params);
        markDirty();
      },
      commit: () => {
        // Committing an adjustment on a text layer rasterizes it.
        if (activeIsTextLayer()) flashNotice('Text layer rasterized by adjustment');
        engine.commitAdjustment();
        markDirty();
      },
      cancel: () => {
        engine.cancelAdjustment();
        markDirty();
      },
      addSmartFilter: (kind, params) => {
        const id = documentState.activeLayerId;
        const added = id ? engine.addSmartFilter(id, kind, params) : null;
        if (!added) flashNotice('Smart filters go on a paint, text or path layer — not a group or an adjustment layer', 3200);
        markDirty();
        return !!added;
      },
      smartPreview: (layerId, filterId, params) => {
        engine.previewSmartFilters(layerId, withFilterParams(layerId, filterId, params));
        markDirty();
      },
      smartCommit: (layerId, filterId, params) => {
        engine.setSmartFilters(layerId, withFilterParams(layerId, filterId, params));
        markDirty();
      },
      smartCancel: (layerId) => {
        engine.cancelSmartFilterPreview(layerId);
        markDirty();
      },
    });
    /** The layer's stack (from the store — previews don't update it, so it is
     *  the pre-edit list) with one filter's params replaced. Plain JSON: the
     *  store's copy is a proxy. */
    const withFilterParams = (layerId: string, filterId: string, params: AdjustmentParams): SmartFilter[] => {
      const list = (JSON.parse(JSON.stringify(findLayerMeta(layerId)?.filters ?? [])) as SmartFilter[]);
      return list.map((f) => (f.id === filterId ? { ...f, params: JSON.parse(JSON.stringify(params)) as AdjustmentParams } : f));
    };
    /**
     * This document's own metadata, for every save and export. Captured from
     * the props at mount — when they certainly describe this document — and
     * changed only by this canvas's own DPI/paper handlers below. Never read
     * live from props at save time: once the editor loads the next drawing
     * they describe that one, and a late save stamped its size/DPI/depth onto
     * this one (the crop-on-reopen report, 2026-09-29). Width and height come
     * from the engine itself (`engine.width/height`).
     */
    const ownMeta = {
      dpi: props.dpi,
      depth: props.depth,
      colorSpace: props.colorSpace,
      paper: props.paper,
      wetModel: props.wetModel,
      pigmentModel: pigmentModelOf(props.pigmentModel) as number,
      addModel: addModelOf(props.addModel) as number,
      embedFonts: props.embedFonts !== false,
    };
    // Document properties ▸ Fonts: carry the fonts or not (R5). Saved with the
    // next save; the switch speaks for this canvas only while it is mounted.
    /** What a save stores beside the layers: brush tips and grains (R5), and fonts unless switched off. */
    const drawingAssetsForSave = () => {
      const brush = brushAssetsToStored(engine.brushAssetsForSave(ownMeta.paper?.grainId)) ?? [];
      const fonts = fontsForSave(engine.usedFontFamilies(), ownMeta.embedFonts);
      const all = [...brush, ...(fonts.assets ?? [])];
      return {
        brushAssets: all.length ? all : undefined,
        fontLinks: fonts.links,
        embedFonts: ownMeta.embedFonts ? undefined : (false as const),
      };
    };
    bindEmbedFonts(ownMeta.embedFonts, (on) => {
      ownMeta.embedFonts = on;
      markDirty();
    });
    onCleanup(() => bindEmbedFonts(true, null));
    // Document properties ▸ Pigment mixing (v0.257.0): the model this drawing's
    // wet paint, mixer brushes and Pigment Glaze mix with. Saved with the next
    // save; strokes already made keep the colours they were painted with.
    bindPigmentModel(pigmentModelOf(ownMeta.pigmentModel), (model) => {
      ownMeta.pigmentModel = model;
      engine.setPigmentModel(model);
      markDirty();
    });
    onCleanup(() => bindPigmentModel(CURRENT_PIGMENT_MODEL, null));
    // Document properties ▸ Add blending (v0.272.5): the whole drawing redraws.
    bindAddModel(addModelOf(ownMeta.addModel), (model) => {
      ownMeta.addModel = model;
      engine.setAddModel(model);
      markDirty();
    });
    onCleanup(() => bindAddModel(CURRENT_ADD_MODEL, null));
    // A font that arrives (added, or a slow web font) clears its warnings.
    const onFontsLoaded = () => engine.fontsChanged();
    document.fonts.addEventListener('loadingdone', onFontsLoaded);
    onCleanup(() => document.fonts.removeEventListener('loadingdone', onFontsLoaded));
    // Debounced paper persistence — see setDocumentPaper. Flushed on unmount so
    // a change made just before leaving the editor still lands.
    let paperPersistTimer: number | null = null;
    let paperPending: { grainId: string; scale?: number; strength: number } | undefined;
    let paperDirty = false;
    const flushPaper = () => {
      if (paperPersistTimer !== null) {
        clearTimeout(paperPersistTimer);
        paperPersistTimer = null;
      }
      if (!paperDirty) return;
      paperDirty = false;
      void updateDocumentPaper(engine.documentId, paperPending).catch(() => {});
    };
    onCleanup(flushPaper);

    registerDocumentHandler({
      setActiveLayer: (id) => engine.setActiveLayer(id),
      setLayerProps: (id, props_) => engine.setLayerProps(id, props_),
      commitLayerProps: (id, before, after) => engine.commitLayerProps(id, before, after),
      addLayer: () => engine.addLayer(),
      deleteLayer: (id) => engine.deleteLayer(id),
      batchHistory: (fn) => engine.batchHistory(fn),
      duplicateLayer: (id) => engine.duplicateLayer(id),
      moveLayer: (id, delta) => engine.moveLayer(id, delta),
      moveNodeTo: (id, parentId, index) => engine.moveNodeTo(id, parentId, index),
      moveNodesTo: (ids, parentId, index) => engine.moveNodesTo(ids, parentId, index),
      mergeDown: (id) => {
        if (!engine.fillsReady()) return flashNotice(PATTERN_LOADING);
        // One notice for every way in (Layers menu, main menu, palette,
        // multi-merge), and for either layer being the object layer.
        const plan = engine.mergeDownPlan(id);
        engine.mergeDown(id);
        const note = plan && mergeNotice(plan);
        if (note) flashNotice(note);
      },
      clearLayer: (id) => {
        finalizeMoveSession?.(); // else an armed Move session blocks the clear
        engine.clearLayer(id);
      },
      fillBackground: (hex) => {
        const id = engine.backgroundLayerId();
        if (!id) return false;
        finalizeMoveSession?.();
        engine.fillLayerSolid(id, hexToRgb01(hex));
        markDirty();
        return true;
      },
      groupLayer: (id) => engine.groupLayer(id),
      groupLayers: (ids) => engine.groupLayers(ids),
      ungroupLayer: (id) => engine.ungroupLayer(id),
      toggleClipped: (id) => engine.toggleClipped(id),
      toggleAlphaLock: (id) => engine.toggleAlphaLock(id),
      toggleMetallic: (id) => {
        engine.toggleMetallic(id);
        markDirty();
      },
      setLayerMetallic: (id, strength) => {
        engine.setLayerMetallic(id, strength);
        markDirty();
      },
      bevelFromAlpha: (id, opts) => {
        engine.bevelFromAlpha(id, opts);
        markDirty();
      },
      hasRelief: (id) => engine.hasRelief(id),
      clearBevel: (id) => {
        engine.clearBevel(id);
        markDirty();
      },
      setDocumentPaper: (paper) => {
        ownMeta.paper = paper;
        engine.setPaper(paper ?? null);
        // The Texture scale slider fires this per drag tick; the engine side is
        // cheap (cached grain tile + uniforms) but the IndexedDB write is not.
        paperPending = paper;
        paperDirty = true;
        if (paperPersistTimer !== null) clearTimeout(paperPersistTimer);
        paperPersistTimer = window.setTimeout(flushPaper, 250);
        markDirty();
      },
      setDocumentDpi: (dpi) => {
        // Mostly metadata (print size) — the editor's effectiveDpi() feeds
        // autosave/exports/status bar. But the engine needs it too: a
        // screentone's cell is `dpi / lpi` doc px, so changing DPI re-screens
        // every tone rather than leaving them at the resolution they were made at.
        engine.setDocDpi(dpi);
        ownMeta.dpi = dpi;
        markDirty();
        void updateDocumentDpi(engine.documentId, dpi).catch(() => {});
      },
      setNodeAnimMeta: (id, meta) => {
        engine.setNodeAnimMeta(id, meta);
        markDirty();
      },
      setNodeMotion: (id, motion) => {
        engine.setNodeMotion(id, motion);
        markDirty();
      },
      commitNodeMotion: (id, before, after, label) => {
        engine.commitNodeMotion(id, before, after, label);
        markDirty();
      },
      commitMotionEdit: (edits, label, holds) => {
        engine.commitMotionEdit(edits, label, holds);
        markDirty();
      },
      toggleInheritAlpha: (id) => engine.toggleInheritAlpha(id),
      addMask: (id) => engine.addMask(id),
      deleteMask: (id) => engine.deleteMask(id),
      toggleMaskActive: (id) => engine.toggleMaskActive(id),
      toggleMaskEnabled: (id) => engine.toggleMaskEnabled(id),
      setLayerLook: (id, look) => engine.setLayerLook(id, look),
      commitLayerLook: (id, before, after) => engine.commitLayerLook(id, before, after),
      invertMask: (id) => engine.invertMask(id),
      maskFromSelection: (id) => engine.maskFromSelection(id),
      selectFromMask: (id, mode) => engine.selectFromMask(id, mode),
      selectLayerOpaque: (id, mode) => engine.selectFromLayerAlpha(id, mode),
      layerStraightPixels: (id) => engine.layerStraightPixels(id),
      layerThumbnail: (id, w, h, mask) => engine.layerThumbnail(id, w, h, mask),
      requestLayerThumbnail: (id, w, h, mask) => engine.requestLayerThumbnail(id, w, h, mask),
      setGroupCollapsed: (id, collapsed) => engine.setGroupCollapsed(id, collapsed),
      compositeToCanvas: (opts) => engine.compositeToCanvas(opts),
      fillsReady: () => engine.fillsReady(),
      captureBrushTip: (invert) => engine.captureBrushTip(invert),
      createTextLayer: (spec) => engine.createTextLayer(spec),
      addTextObject: (id, spec) => engine.addTextObject(id, spec),
      updateTextObject: (id, index, spec) => engine.updateTextObject(id, index, spec),
      removeTextObject: (id, index) => engine.removeTextObject(id, index),
      textLayerAt: (p) => engine.textLayerAt(p),
      rasterizeTextLayer: (id) => engine.rasterizeTextLayer(id),
      createPathLayer: (spec, name) => engine.createPathLayer(spec, undefined, name),
      createVectorLayer: () => engine.createVectorLayer(),
      arrangePathObjects: (id, indices, dir, scope) => engine.arrangePathObjects(id, indices, dir, scope),
      groupPathObjects: (id, indices, scope) => engine.groupPathObjects(id, indices, undefined, scope),
      ungroupPathObjects: (id, indices, scope) => engine.ungroupPathObjects(id, indices, scope),
      makeClippingMask: (id, indices, scope) => engine.makeClippingMask(id, indices, scope),
      blendOp: (id, op) => engine.blendOp(id, op),
      repeatOp: (id, op) => engine.repeatOp(id, op),
      livePaintOp: (id, op) => engine.livePaintOp(id, op),
      solidOp: (id, op) => engine.solidOp(id, op),
      releaseClippingMask: (id, indices, scope) => engine.releaseClippingMask(id, indices, scope),
      renameVectorGroup: (id, groupId, name) => engine.renameVectorGroup(id, groupId, name),
      setVectorGroupFlags: (id, groupId, flags) => engine.setVectorGroupFlags(id, groupId, flags),
      moveVectorNode: (id, key, target, where) => engine.moveVectorNode(id, key, target, where),
      setShapeFlags: (id, shapeId, flags) => engine.setShapeFlags(id, shapeId, flags),
      createPanelGrid: (rows, cols, gutter) => {
        const ids = engine.createPanelGrid(rows, cols, gutter);
        markDirty();
        return ids;
      },
      addPathObject: (id, spec) => engine.addPathObject(id, spec),
      addPathObjects: (id, specs, tree) => engine.addPathObjects(id, specs, tree),
      replacePathObjects: (id, indices, specs, at) => engine.replacePathObjects(id, indices, specs, at),
      setPathObjects: (id, specs) => engine.setPathObjects(id, specs),
      updatePathObject: (id, index, spec) => engine.updatePathObject(id, index, spec),
      removePathObject: (id, index) => engine.removePathObject(id, index),
      rasterizePathLayer: (id) => engine.rasterizePathLayer(id),
      beginPathEdit: (id) => engine.beginPathEdit(id),
      previewPathObject: (id, index, spec) => engine.previewPathObject(id, index, spec),
      previewPathObjects: (id, changes) => engine.previewPathObjects(id, changes),
      commitPathEdit: (id, index) => engine.commitPathEdit(id, index),
      cancelPathEdit: (id) => engine.cancelPathEdit(id),
      stampVisible: () => {
        if (!engine.fillsReady()) {
          flashNotice(PATTERN_LOADING);
          return null;
        }
        const id = engine.stampVisible();
        markDirty();
        return id;
      },
      flattenImage: () => {
        if (!engine.fillsReady()) {
          flashNotice(PATTERN_LOADING);
          return null;
        }
        const id = engine.flattenImage();
        markDirty();
        return id;
      },
      createAdjustmentLayer: (kind) => {
        const id = engine.createAdjustmentLayer(kind);
        markDirty();
        return id;
      },
      createFillLayer: (kind, params) => {
        const id = engine.createFillLayer(kind, params);
        markDirty();
        return id;
      },
      settleAdjustmentParams: (id, params) => {
        engine.settleAdjustmentParams(id, params);
        markDirty();
      },
      previewAdjustmentParams: (id, params) => {
        engine.previewAdjustmentParams(id, params);
        markDirty();
      },
      commitAdjustmentParams: (id, before, after) => {
        engine.commitAdjustmentParams(id, before, after);
        markDirty();
      },
      setSmartFilters: (id, filters) => {
        engine.setSmartFilters(id, filters);
        markDirty();
      },
      bakeSmartFilters: (id) => {
        engine.bakeSmartFilters(id);
        markDirty();
      },
      setLayerStyles: (id, styles, light) => {
        engine.setLayerStyles(id, styles, light);
        markDirty();
      },
      previewLayerStyles: (id, styles) => engine.previewLayerStyles(id, styles),
      cancelLayerStylePreview: (id) => engine.cancelLayerStylePreview(id),
      bakeLayerStyles: (id) => {
        engine.bakeLayerStyles(id);
        markDirty();
      },
      flushSaves: async () => {
        // Same order as teardown: let a save already in flight finish before
        // starting another, or the second reads textures the first is using.
        if (saveTimer !== null) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        await saveQueue.settled();
        await doSave();
        return documentState.saveStatus === 'saved';
      },
      leaveDocument: async () => {
        // Called by the editor BEFORE it loads the next document into the
        // global stores (tool, brush, colour, guides, reference, animation).
        // Every save of this document reads those stores, so this is the last
        // moment one can be written correctly — after it, a teardown save
        // stamped the page you left with the page you opened, and the pending
        // stroke could be cut off (artist feedback round 21). So: write now,
        // then take no more saves. `disposing` does exactly that (and writes a
        // mid-stroke layer rather than waiting for a "later" there isn't).
        if (disposing || conflicted) return true;
        if (restoringPixels) {
          // The GPU reset and the artwork is not back (the reload is still
          // running, or it failed). What is on screen is a blank rebuild, and
          // the stored copy is the drawing — there is nothing here to save,
          // so a failed "save" must not hold the artist on this blank page.
          disposing = true;
          left = true;
          canvas.style.pointerEvents = 'none';
          if (saveTimer !== null) clearTimeout(saveTimer);
          saveTimer = null;
          if (wsTimer !== null) clearTimeout(wsTimer);
          wsTimer = null;
          await saveQueue.settled();
          return true;
        }
        // Wet paint (oils never dry by themselves) is still settling into the
        // layer; a save now would catch the stroke half-deposited — "appears
        // cut off". Dry it first, the way undo and export already do.
        const wasWet = engine.wetActive;
        engine.dryWet();
        if (saveTimer !== null) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        const pending = saveQueue.takePending() || wasWet || documentState.saveStatus !== 'saved';
        disposing = true;
        left = true;
        // Nothing drawn from here on would be saved, so don't take it: the
        // canvas stays on screen until the next drawing has loaded.
        canvas.style.pointerEvents = 'none';
        if (wsTimer !== null) {
          clearTimeout(wsTimer);
          wsTimer = null;
        }
        await saveQueue.settled();
        if (pending && !(replayActive || replayState.exporting)) {
          await doSave();
          if (documentState.saveStatus !== 'saved') {
            await doSave(); // one immediate retry: a transient failure shouldn't cost the work
          }
          if (documentState.saveStatus !== 'saved') {
            // The editor stays on this drawing rather than dispose the only
            // copy of those changes (stayOnDocument re-arms autosave).
            flashNotice(`Couldn't save “${ownName}”, so it stayed open — your changes are still here. Try again in a moment.`, 6000);
            return false;
          }
        } else {
          // Nothing to re-encode, but the view/tool you're leaving it in is
          // still worth keeping.
          const ws = captureWorkspace();
          saveLastUsed(ws);
          await updateDocumentWorkspace(engine.documentId, ws).catch(() => {});
        }
        return true;
      },
      stayOnDocument: () => {
        // The switch didn't happen after all: autosave back on.
        if (!left || conflicted) return;
        left = false;
        disposing = false;
        canvas.style.pointerEvents = '';
        // A save that failed during the leave had no retry armed (`disposing`
        // blocks it) — arm one now, with a fresh retry budget (the leave's
        // attempts used it up), or the work waits for the next edit.
        if (documentState.saveStatus !== 'saved') {
          saveFailures = 0;
          retrySoon();
        }
      },
      exportHappyPaint: async () => {
        // After a GPU reset that has not been restored the canvas is a blank
        // rebuild that still reads as "readable" — exporting it would write
        // an empty drawing over the artist's file.
        if (restoringPixels) throw new EnginePixelsUnavailableError('exportHappyPaint');
        const nodes = await engine.serializeLayersTiled();
        const composite = engine.compositeToCanvas();
        let thumbnail: Blob | null = null;
        if (composite) {
          const scale = Math.min(1, 320 / composite.width, 240 / composite.height);
          const tc = document.createElement('canvas');
          tc.width = Math.max(1, Math.round(composite.width * scale));
          tc.height = Math.max(1, Math.round(composite.height * scale));
          tc.getContext('2d')?.drawImage(composite, 0, 0, tc.width, tc.height);
          thumbnail = await new Promise<Blob | null>((r) => tc.toBlob(r, 'image/jpeg', 0.8));
        }
        const stored = await getDocumentMeta(engine.documentId);
        // The full-size picture (review R4): what File ▸ Export PNG makes —
        // paper tooth and relief included, DPI and colour profile embedded —
        // so the file stays viewable without our renderer. Settings ▸
        // Documents ▸ Save a full-size picture turns it off.
        const picture = settingsState.savePicture ? await pictureFromEngine(engine, ownMeta.dpi, ownMeta.colorSpace) : null;
        return encodeHappyPaint(
          {
            id: engine.documentId,
            name: ownName,
            width: engine.width,
            height: engine.height,
            dpi: ownMeta.dpi,
            depth: ownMeta.depth,
            colorSpace: ownMeta.colorSpace,
            paper: ownMeta.paper,
            wetModel: ownMeta.wetModel,
            pigmentModel: storedPigmentModel(ownMeta.pigmentModel),
            addModel: storedAddModel(ownMeta.addModel),
            animation: animationMetaForSave(),
            guides: guidesForSave(),
            savedSelections: engine.savedSelectionsForSave(),
            artboards: engine.artboardsForSave(),
            symbols: engine.symbolsForSave(),
            swatches: engine.swatchesForSave(),
            artBrushes: engine.artBrushesForSave(),
            fillPatterns: engine.fillPatternsForSave(),
            ...drawingAssetsForSave(),
            psd: stored?.psd ?? undefined,
            // Not stored yet ⇒ the drawing was made in this session, by this version.
            createdWith: stored ? stored.createdWith ?? undefined : __APP_VERSION__,
            updatedAt: Date.now(),
          },
          nodes,
          thumbnail,
          __APP_VERSION__,
          picture,
        );
      },
      exportSvg: async () => {
        if (restoringPixels) throw new EnginePixelsUnavailableError('exportSvg'); // see exportHappyPaint
        await engine.patternsReady();
        // Filters and styles bake into a layer's pixels (no SVG reader runs ours).
        const nodes = await engine.serializeLayersForFile({ bakeFilters: true, keepStyles: false });
        const { buildSvg, exportsAsPaths } = await import('../../storage/svg-export');
        type SvgNode = Parameters<typeof buildSvg>[0]['nodes'][number];
        const dataUrl = (b: Blob) =>
          new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.onerror = () => reject(r.error);
            r.readAsDataURL(b);
          });
        const convert = async (n: (typeof nodes)[number]): Promise<SvgNode> => {
          const base = {
            name: n.name,
            visible: n.visible,
            opacity: n.opacity,
            blendMode: n.blendMode,
            ...(n.maskPng && n.maskEnabled !== false ? { maskHref: await dataUrl(n.maskPng) } : {}),
          };
          if (n.children) return { ...base, kind: 'group', children: await Promise.all(n.children.map(convert)) };
          // Fills and plain strokes go as real paths; anything else as pixels.
          if (n.paths && exportsAsPaths(n.paths)) return { ...base, kind: 'vector', specs: n.paths, ...(n.vectorTree ? { tree: n.vectorTree } : {}) };
          if (n.png && n.bbox) return { ...base, kind: 'image', ...n.bbox, href: await dataUrl(n.png) };
          return { ...base, kind: 'empty' };
        };
        const svg = buildSvg({ width: engine.width, height: engine.height, nodes: await Promise.all(nodes.map(convert)) });
        return new Blob([svg], { type: 'image/svg+xml' });
      },
      exportPdfNodes: async () => {
        if (restoringPixels) throw new EnginePixelsUnavailableError('exportPdfNodes'); // see exportHappyPaint
        await engine.patternsReady();
        // The same tree SVG export writes: filters and styles bake into pixels.
        const nodes = await engine.serializeLayersForFile({ bakeFilters: true, keepStyles: false });
        const { exportsAsPaths } = await import('../../storage/svg-export');
        const { pdfTextParts } = await import('../../state/pdf-text');
        const { hasActiveStyles } = await import('../../engine/styles/layer-styles');
        type PdfNode = import('../../utils/pdf-vector').PdfNode;
        type Raster = import('../../utils/pdf-vector').Raster;
        const decode = async (png: Blob, rect: { x: number; y: number; width: number; height: number }): Promise<Raster | null> => {
          try {
            const bmp = await createImageBitmap(png);
            const c = document.createElement('canvas');
            c.width = bmp.width;
            c.height = bmp.height;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (!ctx) return null;
            ctx.drawImage(bmp, 0, 0);
            bmp.close();
            return { ...rect, pxWidth: c.width, pxHeight: c.height, rgba: ctx.getImageData(0, 0, c.width, c.height).data };
          } catch {
            return null;
          }
        };
        const full = { x: 0, y: 0, width: engine.width, height: engine.height };
        const convert = async (n: (typeof nodes)[number]): Promise<PdfNode> => {
          const mask = n.maskPng && n.maskEnabled !== false ? await decode(n.maskPng, full) : null;
          const base = { visible: n.visible, opacity: n.opacity, blendMode: n.blendMode, ...(mask ? { mask } : {}) };
          if (n.children) return { ...base, kind: 'group', children: await Promise.all(n.children.map(convert)) };
          if (n.paths && exportsAsPaths(n.paths)) return { ...base, kind: 'vector', specs: n.paths, ...(n.vectorTree ? { tree: n.vectorTree } : {}) };
          // Text as live text (v0.241.17), when every object's font can be
          // embedded and nothing was baked into its pixels (a smart filter,
          // a layer style); otherwise as pixels, as before.
          if (n.texts?.length) {
            const meta = findLayerMeta(n.id);
            if (!meta?.filters?.length && !hasActiveStyles(meta?.styles)) {
              const parts = await pdfTextParts(n.texts);
              if (parts) return { ...base, kind: 'text', parts };
            }
          }
          if (n.png && n.bbox) {
            const raster = await decode(n.png, n.bbox);
            if (raster) return { ...base, kind: 'image', raster };
          }
          return { kind: 'empty' };
        };
        return Promise.all(nodes.map(convert));
      },
      psdDataBytes: async () => engine.psdDataBytes() + ((await getDocumentPsd(engine.documentId))?.shell.size ?? 0),
      removePsdData: async () => {
        // The layers first, then the stored shell, then a save at once (any
        // auto-save setting): the save stores the nodes without their records.
        // Waited for, so "removed" is said once it is so on disk. A save
        // already running may have read the layers before the drop, and a
        // request made during it only re-arms the debounce — so let it finish,
        // then save. Any save that starts after the drop stores no records.
        // A failed save is retried as usual; the engine holds none either way.
        const freed = engine.dropPsdData() + (await clearDocumentPsd(engine.documentId));
        await saveQueue.settled();
        await doSave().catch(() => {});
        return freed;
      },
      exportPsd: async () => {
        if (restoringPixels) throw new EnginePixelsUnavailableError('exportPsd'); // see exportHappyPaint
        // Pattern fills are written as pixels: wait for imported images.
        await engine.patternsReady();
        // Smart filters bake (Photoshop can't run ours); layer styles go out as
        // live Photoshop effects (storage/psd-effects.ts).
        const nodes = await engine.serializeLayersForFile({ bakeFilters: true, keepStyles: true });
        const flat = engine.compositeToCanvas({ surface: true });
        const composite = flat?.getContext('2d')?.getImageData(0, 0, flat.width, flat.height).data ?? null;
        // Our own writer (storage/psd/): a PSD-born document goes back around
        // its original file, untouched layers byte for byte.
        const { exportPsd } = await import('../../storage/psd/export');
        return exportPsd({
          width: engine.width,
          height: engine.height,
          dpi: engine.dpi,
          guides: guidesToPsd(guidesState.lines),
          nodes,
          composite,
          psd: await getDocumentPsd(engine.documentId),
          decodePng: async (png) => {
            const bmp = await createImageBitmap(png, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
            const c = document.createElement('canvas');
            c.width = bmp.width;
            c.height = bmp.height;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(bmp, 0, 0);
            bmp.close?.();
            return { data: ctx.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height };
          },
        });
      },
      transformRotate: (d) => {
        const t = ensureXform();
        if (!t) return;
        t.rotation += d;
        pushXform();
      },
      transformScale: (f) => {
        const t = ensureXform();
        if (!t) return;
        const sign = t.scale < 0 ? -1 : 1;
        t.scale = sign * Math.min(20, Math.max(0.05, Math.abs(t.scale) * f));
        if (t.scaleY !== undefined) {
          const signY = t.scaleY < 0 ? -1 : 1;
          t.scaleY = signY * Math.min(20, Math.max(0.05, Math.abs(t.scaleY) * f));
        }
        pushXform();
      },
      transformFlip: (axis) => {
        const t = ensureXform();
        if (!t) return;
        // Mirror = negate one axis scale. `scaleY` is optional (undefined means
        // "same as scale"), so materialize it before flipping X, or a horizontal
        // flip would silently mirror both axes.
        if (t.scaleY === undefined) t.scaleY = t.scale;
        if (axis === 'x') t.scale = -t.scale;
        else t.scaleY = -t.scaleY;
        pushXform();
      },
      transformSetFields: (patch, lockAspect) => {
        // Typing into the Transform panel is a transform: it arms the Move tool
        // (whose effect opens the session) so the box shows and Enter/Apply or
        // leaving the tool commits it, exactly as after a handle drag.
        if (toolState.tool !== 'move') setTool('move');
        const t = ensureXform();
        const b = engine.transformBounds;
        if (!t || !b || engine.distortActive || engine.warpActive) return false;
        xform = applyTransformFields(b, t, docSize(), patch, lockAspect, untrack(transformRef));
        pushXform();
        return true;
      },
      transformApply: () => applyXform(),
      transformCancel: () => cancelXform(),
      resizeCanvas: (w, h, dx, dy, extend) => engine.resizeCanvas(w, h, dx, dy, extend),
      trimToArtwork: () => engine.trimToArtwork(),
      artworkBounds: () => engine.artworkBounds(),
      layerContentBounds: (ids) => engine.layerContentBounds(ids),
      selectionBounds: () => engine.selectionBounds(),
      alignLayers: (offsets) => engine.alignLayers(offsets),
      scaleImage: (w, h) => engine.scaleImage(w, h),
    });
    // Opt-in scripting API (`?api=1`): window.happypaint, see docs/painting-api-spec.md.
    if (apiEnabled()) onCleanup(installPaintingApi(createPaintingApi({ engine, markDirty })));

    // ── Autosave: debounce content/name changes; flush when tab hides ──
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let saving = false;
    let saveFailures = 0;
    /** Changes not yet written. Not the same as a pending timer: with interval
     *  or Manual auto-save there may be no timer, and every leave path must
     *  still know there is work to write. */
    let unsaved = false;
    let savedOnce = false;
    /** Set once cleanup starts — no new save may be scheduled after this. */
    let disposing = false;
    /** Set by `leaveDocument`: the stores are about to describe another
     *  document, so nothing here may read them into a save or workspace. */
    let left = false;
    /**
     * The stored revision this tab last loaded or wrote (review F11). Every
     * autosave expects it; a save refused because another tab wrote in between
     * keeps this tab's version as a conflict copy and sets `conflicted`, after
     * which nothing more is saved to this drawing from here.
     */
    let storedRev = props.storedRev ?? 0;
    let conflicted = false;
    /**
     * Is a save allowed to *write* right now? A read from a lost or disposed GL
     * context comes back transparent rather than failing, so persisting one
     * silently empties the document — the "artwork gets cleared when switching
     * files" report (artist feedback round 8, fixed v0.171.3).
     */
    const pixelsTrustworthy = () => engine.pixelsReadable && !restoringPixels;

    /**
     * Working state saved with the document ("pick up where you left off").
     *
     * Flattened to plain JSON before it leaves: several fields are assembled
     * from solid stores, whose nested values are **proxies**, and IndexedDB's
     * structured clone throws `DataCloneError` on a Proxy — which kills the
     * whole save, not just the workspace (v0.152.0 fix; it slipped through
     * v0.151.0 because the offending fields are null on an unedited brush).
     * The workspace is metadata only — no Blobs — so a round-trip is safe here.
     * Do NOT do this to the document meta: that carries the thumbnail Blob.
     */
    const captureWorkspace = (): StoredWorkspace => {
      const ws: StoredWorkspace = {
        viewport: {
          scale: viewportState.scale,
          rotation: viewportState.rotation,
          offsetX: viewportState.offsetX,
          offsetY: viewportState.offsetY,
          ...(viewportState.flipX ? { flipX: true } : {}),
          ...(viewportState.flipY ? { flipY: true } : {}),
        },
        tool: toolState.tool,
        activeLayerId: documentState.activeLayerId ?? undefined,
        brush: {
          presetId: brushState.presetId,
          settings: effectiveBrush() as unknown as Record<string, unknown>,
        },
        colorHex: currentHex(),
        sizeByTool: toolSizes(toolState.tool),
        opacityByTool: toolOpacities(toolState.tool),
        brushByTool: toolBrushes(toolState.tool),
      };
      try {
        return JSON.parse(JSON.stringify(ws)) as StoredWorkspace;
      } catch {
        return ws; // a save with a stale workspace beats no save at all
      }
    };

    /**
     * The gallery thumbnail (≤320×240 JPEG). Downscaled on the GPU and read
     * back asynchronously: reading the full composite back and shrinking it on
     * a 2D canvas was a freeze of its own on every save. The GPU pass renders
     * at twice the size and the 2D canvas halves it, for a smoother result
     * than one bilinear step from full size.
     */
    const documentThumbnail = async (): Promise<Blob | null> => {
      const scale = Math.min(1, 320 / engine.width, 240 / engine.height);
      const tw = Math.max(1, Math.round(engine.width * scale));
      const th = Math.max(1, Math.round(engine.height * scale));
      const rw = Math.min(engine.width, tw * 2);
      const rh = Math.min(engine.height, th * 2);
      const px = await engine.requestDocumentThumbnail(rw, rh, { now: disposing });
      if (!px) return null;
      const src = document.createElement('canvas');
      src.width = rw;
      src.height = rh;
      src.getContext('2d')?.putImageData(new ImageData(px, rw, rh), 0, 0);
      const tc = document.createElement('canvas');
      tc.width = tw;
      tc.height = th;
      const ctx = tc.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, tw, th);
      return new Promise<Blob | null>((r) => tc.toBlob(r, 'image/jpeg', 0.8));
    };

    /**
     * Write this tab's version of a drawing another tab has since saved as a
     * new gallery drawing, and stop saving here (review F11). False if even
     * the copy could not be written — then nothing changes and the next save
     * tries again.
     */
    const keepConflictVersion = async (version: { meta: StoredDocMeta; data: StoredDocData }, deleted: boolean, newer?: string): Promise<boolean> => {
      try {
        const copy = await keepConflictCopy(version, {
          put: putDocument,
          newId: () => crypto.randomUUID(),
          now: () => Date.now(),
        });
        conflicted = true;
        left = true;
        disposing = true;
        canvas.style.pointerEvents = 'none';
        if (saveTimer !== null) clearTimeout(saveTimer);
        saveTimer = null;
        if (wsTimer !== null) clearTimeout(wsTimer);
        wsTimer = null;
        setSaveStatus('saved');
        flashNotice(
          newer
            ? `“${ownName}” was saved meanwhile by a newer happypaint (v${newer}). Your version is kept in the gallery as “${copy.name}”.`
            : `“${ownName}” was ${deleted ? 'deleted' : 'saved'} from another tab meanwhile. Your version is kept in the gallery as “${copy.name}”.`,
          8000,
        );
        props.onSaveConflict?.(copy, deleted, newer);
        return true;
      } catch (err) {
        console.error('[save] conflict copy failed:', err);
        logHealth('save-failed', `conflict copy: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    };

    // Stalls while the editor is open go to the health log with what was
    // running (artist round 49: "stops responding for a few moments").
    const stalls = createStallMonitor((ms, tags) => {
      const depth = documentState.activeColorDepth ?? '?';
      logHealth('stall', stallDetail(ms, tags, `${documentState.docWidth}×${documentState.docHeight} · ${depth} · ${documentState.layers.length} layers`));
    });
    onCleanup(() => stalls.stop());

    // After a save: keep the storage from being cleared when the disk runs
    // low, and say when it is filling up (storage/storage-health.ts).
    const noteStorage = async () => {
      await requestPersistentStorage();
      const r = await checkStorage();
      const w = r && warningOnce(r);
      if (w) flashNotice(w, 10000);
    };

    const runSave = async () => {
      if (saving || conflicted) return;
      if (replayActive || replayState.exporting) {
        // The engine holds the recording's state, not this document. A retry
        // armed before replay began must not write it over the real drawing;
        // leaving replay reloads the document and schedules its own save.
        setSaveStatus('dirty');
        return;
      }
      if (!pixelsTrustworthy()) {
        // Context lost / restoring / disposed: whatever we read now is blank.
        // Leave the document dirty and let the restore (or the next edit)
        // re-arm the save — never write an unreadable engine to storage.
        setSaveStatus('dirty');
        return;
      }
      if (engine.interactionActive && !disposing) {
        // Mid-stroke/move: layer pixels are in flux — try again shortly.
        // Not during teardown: there is no "shortly" left, and a mid-stroke
        // layer still holds real paint — writing it beats writing nothing.
        retrySoon();
        return;
      }
      saving = true;
      const saveDone = stalls.busy('save');
      setSaveStatus('saving');
      // Changes from here on are the next save's (scheduleSave sets it again).
      unsaved = false;
      let wrote = false;
      let toWrite: { meta: StoredDocMeta; data: StoredDocData } | null = null;
      try {
        // Reads only the layers changed since the last save. The last save
        // before leaving reads everything, so a change that slipped past the
        // engine's change record can never stay unsaved past the session.
        // A leave also skips the yields: the canvas is already off, and the
        // wait is the artist's (review N2).
        const layers = await engine.serializeLayers({ full: disposing, urgent: disposing });
        // Diagnostics for the incremental tile save (also read by E2E tests).
        const ts = engine.lastTileSaveStats;
        console.debug(`[tile-save] encoded=${ts.encoded} reused=${ts.reused} blank=${ts.blank} skipped=${ts.skipped}`);
        const thumbnail = await documentThumbnail();
        // Re-check after the awaits: serializing a big document takes hundreds
        // of ms, and a document switch (or a context loss) inside that window
        // would have left `layers` full of transparent tiles.
        if (!pixelsTrustworthy()) {
          console.warn('[save] engine went unreadable mid-save — discarding this snapshot');
          setSaveStatus('dirty');
          return;
        }
        // A replay/export that started mid-save swapped the recording in.
        if (replayActive || replayState.exporting) {
          setSaveStatus('dirty');
          return;
        }
        toWrite = {
          meta: {
            id: engine.documentId,
            name: ownName,
            width: engine.width,
            height: engine.height,
            dpi: ownMeta.dpi,
            depth: ownMeta.depth,
            colorSpace: ownMeta.colorSpace,
            paper: ownMeta.paper,
            wetModel: ownMeta.wetModel,
            pigmentModel: storedPigmentModel(ownMeta.pigmentModel),
            addModel: storedAddModel(ownMeta.addModel),
            updatedAt: Date.now(),
            thumbnail,
            animation: animationMetaForSave(),
            guides: guidesForSave(),
            savedSelections: engine.savedSelectionsForSave(),
            artboards: engine.artboardsForSave(),
            symbols: engine.symbolsForSave(),
            swatches: engine.swatchesForSave(),
            artBrushes: engine.artBrushesForSave(),
            fillPatterns: engine.fillPatternsForSave(),
            ...drawingAssetsForSave(),
            workspace: captureWorkspace(),
          },
          data: { id: engine.documentId, layers, reference: referenceForSave() ?? undefined },
        };
        // Only if no other tab has written this drawing since (review F11).
        storedRev = await putDocument(toWrite.meta, toWrite.data, { expectRev: storedRev });
        setSaveStatus(unsaved ? 'dirty' : 'saved');
        saveFailures = 0;
        wrote = true;
        void noteStorage();
      } catch (err) {
        // The engine refusing to serialize is not a save failure — it is the
        // engine telling us the pixels are gone. Retrying would only produce
        // the same blank read, so leave the document dirty and stop.
        if (err instanceof EnginePixelsUnavailableError) {
          console.warn('[save] skipped:', err.message);
          setSaveStatus('dirty');
          return;
        }
        // A layer op landed while the save yielded: nothing failed, the
        // snapshot is just out of date. Save again shortly (a leave retries
        // at once on its own).
        if (err instanceof EngineSaveStaleError) {
          console.debug('[save] tree changed mid-save — saving again');
          setSaveStatus('dirty');
          retrySoon();
          return;
        }
        // Another tab saved this drawing since this one loaded it (review
        // F11). Writing would replace that tab's artwork with this one's, so
        // keep this version as its own drawing and stop saving here.
        if (err instanceof DocumentConflictError && toWrite) {
          console.warn('[save] refused:', err.message);
          if (await keepConflictVersion(toWrite, err.storedRev === null, err instanceof NewerWriterError ? err.writtenBy : undefined)) {
            wrote = true;
            return;
          }
          setSaveStatus('error');
          return;
        }
        // Never swallow the cause — "Save failed" was undiagnosable in the
        // field. Log it, call out the one user-fixable case (storage quota),
        // and retry a bounded number of times so a transient failure doesn't
        // leave the document unsaved until the next edit.
        console.error('[save] autosave failed:', err);
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        // Write the next attempt from freshly encoded tiles, not the files
        // read back from storage at open: re-writing those failed on every
        // autosave of one iPad drawing after a crash (v0.253.6).
        // Not for a full disk: encoding again cannot make room, and on a big
        // 16-bit drawing it repeated minutes of work on every retry.
        const full = /quota/i.test(msg);
        if (!full) engine.forgetSaveCache();
        logHealth('save-failed', `autosave: ${msg}${full ? ' · storage full' : ' · next save re-encodes every tile'}`);
        if (/quota/i.test(msg)) {
          const r = await checkStorage();
          flashNotice(
            `Save failed — browser storage is full${r ? ` (${describeStorage(r)})` : ''}. Save to a file (File ▸ Save), then delete drawings you no longer need or free disk space.`,
            12000,
          );
        }
        setSaveStatus('error');
        if (++saveFailures <= 3 && saveTimer === null && !disposing) {
          saveTimer = setTimeout(() => {
            saveTimer = null;
            void doSave();
          }, 8000);
        }
      } finally {
        saveDone();
        saving = false;
        if (!wrote) unsaved = true;
      }
    };

    /**
     * One save at a time, with a request that lands mid-save remembered rather
     * than dropped, and `settled()` for teardown to wait on before disposing
     * the textures the running save is reading. See `state/save-queue.ts`.
     */
    // A save asked for while one ran (a timer, Ctrl+S) is owed soon, whatever
    // the auto-save setting — it was already requested once.
    const saveQueue = createSaveQueue({ save: runSave, rearm: () => retrySoon() });
    const doSave = () => saveQueue.request();

    // A drawing imported from PSD before v0.241.24 kept Photoshop's data in
    // full; compact it in the background once the editor has settled
    // (storage/psd/compact-old.ts, v0.241.25). Lossless, one worker, and every
    // result is dropped if the drawing changed under it.
    let psdCompactGone = false;
    const psdCompactTimer = setTimeout(() => {
      void (async () => {
        const docId = engine.documentId;
        const targets = engine.psdCompactTargets();
        const shell = await getDocumentPsd(docId);
        if (!shell || (shell.compact && targets.length === 0)) return;
        const { compactOldPsdData } = await import('../../storage/psd/compact-old');
        const live = () => !psdCompactGone && !restoringPixels && !replayActive && engine.documentId === docId;
        const done = await compactOldPsdData({
          shell,
          targets,
          replaceRecord: (id, was, raw, slim) => live() && engine.replacePsdRecord(id, was, raw, slim),
          replaceShell: (wasSize, next) => replaceDocumentPsdShell(docId, wasSize, next),
          stillCurrent: live,
        });
        // The swapped records reach storage with the next save; ask for it.
        if (done.records > 0 && live()) {
          await saveQueue.settled();
          await doSave().catch(() => {});
        }
      })().catch((err) => console.warn('[psd] compacting stored Photoshop data failed', err));
    }, PSD_COMPACT_DELAY_MS);
    onCleanup(() => {
      psdCompactGone = true;
      clearTimeout(psdCompactTimer);
    });

    const armSaveTimer = (ms: number) => {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void doSave();
      }, ms);
    };
    /** A save that could not run yet (mid-stroke, a failed leave): shortly,
     *  regardless of the auto-save setting. */
    const retrySoon = () => {
      if (disposing) return;
      if (saveTimer !== null) clearTimeout(saveTimer);
      armSaveTimer(AUTOSAVE_DELAY_MS);
    };

    /** Something changed: mark it unsaved and arm a save per the setting. */
    const scheduleSave = () => {
      // Teardown (or a switch) owns the last write from here on. Checked
      // before the status: once the store describes the incoming document,
      // marking it "Unsaved" for a change to this one is wrong.
      if (disposing) return;
      setSaveStatus('dirty');
      unsaved = true;
      const mode = settingsState.autosave;
      if (mode === 'manual') return; // Ctrl+S, or leaving, writes it
      const minutes = autosaveMinutes(mode);
      if (minutes === null) {
        // 'pause': a couple of seconds after the last change.
        if (saveTimer !== null) clearTimeout(saveTimer);
        armSaveTimer(AUTOSAVE_DELAY_MS);
      } else if (saveTimer === null) {
        // Interval: timed from the FIRST unsaved change and not pushed back
        // by later ones, or drawing without a break would never save.
        armSaveTimer(minutes * 60_000);
      }
    };
    // Old paths frozen to their brush on opening (above): store that, unless
    // saving is manual — then it goes with the next save, and opening a
    // drawing does not mark it unsaved.
    if (frozenPaths > 0 && settingsState.autosave !== 'manual') scheduleSave();

    createEffect(
      on(
        () => settingsState.compactLayers,
        (on) => engine.setCompactLayers(on),
        { defer: true },
      ),
    );

    // Switching the setting with unsaved work re-arms it under the new rule
    // (to Manual: drop the timer; to a shorter interval: start counting now).
    createEffect(
      on(
        () => settingsState.autosave,
        () => {
          if (disposing || !unsaved) return;
          if (saveTimer !== null) clearTimeout(saveTimer);
          saveTimer = null;
          scheduleSave();
        },
        { defer: true },
      ),
    );

    // Closing the tab cannot wait for a save to finish, so with anything
    // unwritten — in every auto-save mode, including the default "pause",
    // whose debounce is a real window (review F12) — start the save and ask
    // before letting the work go. Staying gives the save time to land.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (left || replayActive || replayState.exporting) return;
      if (!unsaved && !saving && saveTimer === null) return;
      flushSave();
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    onCleanup(() => window.removeEventListener('beforeunload', onBeforeUnload));

    // The desktop app: closing its window does not wait on beforeunload, so a
    // save still running (minutes on a big 16-bit drawing) was cut off and the
    // layers it had not reached were lost (artist report 2026-12-24). With a
    // close-requested listener Tauri waits for it: finish the save, then let
    // the window close; if the save fails, keep the window open.
    type CloseEvent = { preventDefault(): void };
    const desktopWindow = (globalThis as {
      __TAURI__?: { window?: { getCurrentWindow?: () => { onCloseRequested?(h: (e: CloseEvent) => Promise<void>): Promise<() => void> } } };
    }).__TAURI__?.window?.getCurrentWindow?.();
    if (desktopWindow?.onCloseRequested) {
      let offClose: (() => void) | undefined;
      let closed = false;
      onCleanup(() => {
        closed = true;
        offClose?.();
      });
      void desktopWindow
        .onCloseRequested(async (e) => {
          if (left || replayActive || replayState.exporting) return;
          if (!unsaved && !saving && saveTimer === null) return;
          flashNotice('Saving your drawing before closing…', 600000);
          if (saveTimer !== null) {
            clearTimeout(saveTimer);
            saveTimer = null;
          }
          await saveQueue.settled();
          if (unsaved) await doSave();
          if (documentState.saveStatus !== 'saved') {
            e.preventDefault();
            flashNotice("Couldn't save the drawing, so the window stays open — try File ▸ Save, then close.", 10000);
          }
        })
        .then(
          (off) => (closed ? off() : (offClose = off)),
          (err) => console.warn('[window] close guard unavailable:', err),
        );
    }

    /**
     * This document's name, as of the last moment the global store was still
     * describing THIS document.
     *
     * The store is global and switches to the incoming document as soon as it
     * loads, while the outgoing canvas is still finishing its teardown save —
     * so reading `documentState.documentName` there stamped the page you just
     * left with the name of the page you just opened. In a book that renamed
     * page 1 to "Page 2" the first time you turned (v0.176.0); with tabs it was
     * the same bug, just rarer and harder to notice.
     */
    let ownName = documentState.documentName;
    createEffect(() => {
      const n = documentState.documentName;
      if (documentState.documentId === engine.documentId) ownName = n;
    });

    createEffect(() => {
      void documentState.contentVersion;
      void documentState.documentName;
      if (!savedOnce) {
        savedOnce = true; // skip the initial mount run
        return;
      }
      // Don't autosave a replay/export state over the user's real document.
      if (replayActive || replayState.exporting) return;
      scheduleSave();
    });

    // Set by the workspace autosave below (it owns the debounce timer).
    let flushWorkspace = (): void => {};
    const flushSave = () => {
      if (saveTimer !== null || unsaved) {
        if (saveTimer !== null) clearTimeout(saveTimer);
        saveTimer = null;
        void doSave();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      flushSave();
      flushWorkspace();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Light workspace autosave: viewport pans, tool/brush/color switches and
    // layer selection don't dirty pixels, so they patch just the document's
    // meta (debounced) instead of re-encoding every layer like doSave.
    let wsTimer: number | null = null;
    let wsFirstRun = true;
    const writeWorkspace = () => {
      wsTimer = null;
      const ws = captureWorkspace();
      saveLastUsed(ws); // app-level defaults for the NEXT new document
      void updateDocumentWorkspace(engine.documentId, ws).catch(() => {});
    };
    // Hiding the tab inside the debounce (switching apps on a tablet, where
    // the OS may then discard the tab) must not lose a layer picked a moment
    // ago (artist round 34): write it now.
    flushWorkspace = () => {
      if (wsTimer === null || left || replayActive || replayState.exporting) return;
      clearTimeout(wsTimer);
      writeWorkspace();
    };
    createEffect(() => {
      void viewportState.scale;
      void viewportState.rotation;
      void viewportState.offsetX;
      void viewportState.offsetY;
      void viewportState.flipX; // Mirror canvas: a flip alone can change only these
      void viewportState.flipY;
      void toolState.tool;
      void brushState.presetId;
      void brushState.size;
      void brushState.opacity;
      void documentState.activeLayerId;
      void currentHex();
      if (wsFirstRun) {
        wsFirstRun = false; // skip the initial mount run
        return;
      }
      if (replayActive || replayState.exporting || left) return;
      if (wsTimer !== null) clearTimeout(wsTimer);
      wsTimer = window.setTimeout(writeWorkspace, 1500);
    });
    onCleanup(() => {
      if (wsTimer !== null) clearTimeout(wsTimer);
      // Already written by `leaveDocument`, and the stores now hold the next
      // document's tool and brush — writing them here would hand them to this one.
      if (left) return;
      // Best-effort final patch so closing the editor keeps the last state.
      const ws = captureWorkspace();
      saveLastUsed(ws);
      void updateDocumentWorkspace(engine.documentId, ws).catch(() => {});
    });

    const viewSize = () => ({
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    });
    const docSize = () => ({ width: props.docWidth, height: props.docHeight });
    // The Navigator panel's overview picture (state/navigator-store.ts).
    registerThumbnailer((w, h) => engine.requestDocumentThumbnail(w, h));

    // Eyedropper loupe (touch-and-hold / drag): Procreate-style split circle that
    // floats above the finger — top half = colour under the crosshair (live),
    // bottom half = the colour that was active before the pick started. `previous`
    // is captured once at the start of the hold so it stays the "before" colour.
    let loupe: { x: number; y: number; current: string; previous: string } | null = null;
    // Mouse/pen eyedropper drag: Alt+press starts it, moving the pointer keeps
    // sampling live (loupe follows), release commits. Touch uses the hold gesture
    // instead. While true, the orphan-clearing move listener leaves the loupe be.
    let eyedropDrag = false;
    /** Physical Alt, from the keyboard — see input/alt-key.ts for why a
     *  pointer event's own altKey can't be trusted alone. */
    const altKey = createAltKey();
    /** Finish a mouse/pen eyedropper drag. `commit` files the colour under
     *  Recents (a deliberate lift); a cancel just drops the loupe. */
    const endEyedropDrag = (commit: boolean) => {
      eyedropDrag = false;
      loupe = null;
      if (commit) {
        pushRecent(currentHex());
        endOneShotEyedropper(); // the side-bar square's single pick
      }
      markDirty();
    };
    /** Out-of-pegs drag: the ghost being slid, and where it started. */
    let pegDrag: { id: string; doc: { x: number; y: number }; dx: number; dy: number } | null = null;
    /** Motion route (v0.274.0): drawn and edited on the canvas. */
    const routeTool = createRouteTool({
      // A part's route is drawn in the space of what holds it, which may move.
      toDoc: (x, y) => targetSpace().to(toDocRaw(x, y)),
      scale: () => viewportState.scale * targetSpace().scale,
      redraw: () => markDirty(),
    });
    const pivotTool = createPivotTool({ toDoc: (x, y) => toDocRaw(x, y), redraw: () => markDirty() });
    /** Motion (A1) "Move on canvas": the drag keys the track's X / Y at the
     *  playhead; `before` is the motion it started from (one undo step). */
    let motionDragState: {
      /** Canvas → the space the target moves in, and the press there. */
      space: ReturnType<typeof targetSpace>;
      doc: { x: number; y: number };
      x: number;
      y: number;
      before: AnimMotion | undefined;
      to: { x: number; y: number } | null;
    } | null = null;
    // Pan drag (Pan tool / held Space / middle mouse button): the last pointer
    // position in CSS px. The viewport offset is screen-space, so each move pans
    // by the raw screen delta — correct at any zoom or canvas rotation, and the
    // document never changes (no stroke, no history entry).
    let panDrag: { x: number; y: number } | null = null;
    /** Zoom tool (v0.259.1): the press point (kept fixed on screen) and the
     *  scale and x at press; `moved` once the drag passed a few pixels. */
    let zoomDrag: { at: { x: number; y: number }; x0: number; scale0: number; out: boolean; moved: boolean } | null = null;

    const drawEyedropperLoupe = (ctx: CanvasRenderingContext2D) => {
      if (!loupe) return;
      const v = viewSize();
      const R = 30; // circle radius, CSS px
      const GAP = 46; // how far above the finger the loupe floats
      // Float above the touch point so the finger doesn't cover it; flip below
      // when near the top edge, and clamp horizontally to stay on-canvas.
      const cx = Math.max(R + 2, Math.min(v.width - R - 2, loupe.x));
      let cy = loupe.y - GAP;
      if (cy - R < 2) cy = loupe.y + GAP;
      ctx.save();
      // Drop shadow on the disc.
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();
      ctx.save();
      // Top half = newly sampled colour (PI→2PI sweeps over the top in y-down space).
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.arc(cx, cy, R, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = loupe.current;
      ctx.fill();
      // Bottom half = previous colour.
      ctx.beginPath();
      ctx.moveTo(cx + R, cy);
      ctx.arc(cx, cy, R, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = loupe.previous;
      ctx.fill();
      // Divider + double ring (white over dark) so it reads on any background.
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.stroke();
      ctx.restore();
    };

    // ── Render loop ──
    const frame = () => {
      // Airbrush: while a stroke is held, spray dabs on a clock (no-op unless the
      // active brush is an airbrush). Marks dirty so the new dabs composite.
      if (engine.airbrushTick(performance.now())) dirty = true;
      // Wet engine: advance the drying simulation in fixed steps (paused
      // during replay — the command log drives the sim there).
      if (!replayActive && engine.wetTick(performance.now())) dirty = true;
      if (engine.wetActive !== wetUi()) setWetUi(engine.wetActive);
      // A live selection animates its marching ants — render every frame, but
      // a frame where only the ants moved re-presents the last composite
      // instead of compositing every layer again (brush lag with a selection,
      // 2026-11-27).
      if (dirty || engine.hasSelection) {
        const antsOnly = !dirty;
        dirty = false;
        drawFrame(antsOnly);
      }
      rafId = requestAnimationFrame(frame);
    };
    /** Composite the document and draw the overlay, now. */
    const drawFrame = (antsOnly: boolean) => {
        engine.render(viewportState, viewSize(), performance.now() / 1000, antsOnly);
        if (overlayCtx) {
          const v = viewSize();
          overlayCtx.clearRect(0, 0, v.width, v.height);
          if (guidesActive() && guidesState.visible) {
            drawGuides(overlayCtx, v, viewportState, docSize(), {
              dpi: props.dpi,
              measure: measureDrag,
            });
          }
          if (documentState.transformPending && xform) {
            if (engine.warpActive) {
              drawWarpBox(overlayCtx);
            } else if (engine.distortActive) {
              drawDistortBox(overlayCtx);
            } else {
              const b = engine.transformBounds;
              if (b) {
                drawTransformBox(
                  overlayCtx, b, xform, viewportState, v, docSize(),
                  ROT_OFFSET_PX / viewportState.scale,
                );
              }
            }
          }
          artTool.draw(overlayCtx, toolState.tool === 'artboard');
          drawPolyDraft(overlayCtx);
          drawPanelDraft(overlayCtx);
          drawFillDraft(overlayCtx);
          drawShapeFillDraft(overlayCtx);
          drawVectorShapeDraft(overlayCtx);
          if (uiState.outlineView) drawVectorOutlines(overlayCtx);
          if (toolState.tool === 'vselect') {
            drawShown(overlayCtx, vselSpace(true), () => drawVselDrags(overlayCtx!));
            if (lpHover && lpHoverSpace && toolState.vselectMode === 'livepaint') {
              const face = lpHover;
              drawShown(overlayCtx, lpHoverSpace, () => drawLiveHover(overlayCtx!, face));
            }
            drawShown(overlayCtx, vselMarkSpace(), () => drawVSelection(overlayCtx!));
          }
          drawSmartHint(overlayCtx, smartHint, (q) => documentToScreen(q, viewportState, v, docSize()), docSize());
          drawIsolation(overlayCtx);
          drawDragLabel(overlayCtx);
          drawWorkPaths(overlayCtx);
          drawPenDraft(overlayCtx);
          drawPenEdit(overlayCtx);
          drawShapeHandles(overlayCtx);
          drawTextTransformBox(overlayCtx);
          drawPathTextEditor(overlayCtx);
          if (canvasResizeState.active) {
            drawCanvasResizeBox(overlayCtx, canvasResizeState.rect, viewportState, v, docSize());
          }
          if (!replayActive && animationState.enabled) {
            const onScreen = (q: { x: number; y: number }) => documentToScreen(q, viewportState, v, docSize());
            if (routeShown()) {
              const space = targetSpace();
              routeTool.draw(overlayCtx, (q) => onScreen(space.from(q)));
            }
            pivotTool.draw(overlayCtx, onScreen);
          }
          const ft = filterTarget();
          if (ft && !replayActive) drawFilterHandles(overlayCtx, ft.kind, ft.params, viewportState, v, docSize());
          drawEyedropperLoupe(overlayCtx);
          drawReplayCursor(overlayCtx);
        }
    };
    rafId = requestAnimationFrame(frame);

    // Filter handles follow their params (sliders, undo) → redraw the overlay.
    createEffect(() => {
      const ft = filterTarget();
      if (ft) JSON.stringify(ft.params); // track every nested field
      markDirty();
    });

    // The motion route follows its panel, its track, the playhead and edits.
    createEffect(on(
      () => routeShown() && [motionTarget()?.id, animationState.routeMode, animationState.pivotMode, animationState.slot, animationState.playing, routePoint(), JSON.stringify(targetMotion() ?? null)].join(),
      () => markDirty(),
      { defer: true },
    ));

    // Mixer "Clean" button → the next Keep-colour stroke loads fresh paint;
    // the engine drops a loaded patch with it, so the swatch goes too.
    createEffect(on(() => toolState.mixerCleanTick, () => {
      engine.cleanMixer();
      setMixerPatch(null);
    }, { defer: true }));
    // Picking a new colour loads the brush with it (the rule Keep colour
    // already follows), so it replaces a loaded patch.
    createEffect(on(currentHex, () => {
      if (!toolState.mixerPatch) return;
      engine.clearMixerPatch();
      setMixerPatch(null);
    }, { defer: true }));
    // Leaving the Mixer disarms a pending "tap to load".
    createEffect(on(() => toolState.tool, (t) => {
      if (t !== 'mixer' && toolState.mixerSampleArmed) setMixerSampleArmed(false);
    }, { defer: true }));

    // Any viewport change → redraw next frame.
    createEffect(() => {
      void viewportState.scale;
      void viewportState.rotation;
      void viewportState.offsetX;
      void viewportState.offsetY;
      void viewportState.flipX; // Mirror canvas: a flip alone can change only these
      void viewportState.flipY;
      markDirty();
    });

    // Any guide change → repaint the overlay next frame.
    createEffect(() => {
      void guidesState.grid.enabled;
      void guidesState.grid.size;
      void guidesState.grid.subdivisions;
      void guidesState.grid.color;
      void guidesState.symmetry.mode;
      void guidesState.symmetry.radialCount;
      void guidesState.symmetry.cx;
      void guidesState.symmetry.cy;
      void guidesState.symmetry.angle;
      void guidesState.symmetry.editing;
      void guidesState.perspective.enabled;
      void guidesState.perspective.points;
      void guidesState.perspective.editing;
      void guidesState.perspective.curved;
      void guidesState.perspective.density;
      void guidesState.perspective.color;
      void guidesState.snapHV;
      void guidesState.visible;
      void guidesState.rulers;
      void guidesState.units;
      void guidesState.linesEditing;
      void guidesState.lineColor;
      void guidesState.measuring;
      // Reading `.length` alone would miss a guide being *moved*, which changes
      // no count — touch each line's fields so a drag repaints too.
      for (const l of guidesState.lines) {
        void l.x;
        void l.y;
        void l.angle;
        void l.locked;
      }
      markDirty();
    });

    // The Perspective Grid's plane, origin and points → repaint (v0.270.0).
    createEffect(() => {
      void toolState.perspectivePlane;
      void toolState.vselectMode;
      void guidesState.perspective.origin;
      for (const q of guidesState.perspective.points) {
        void q.x;
        void q.y;
      }
      markDirty();
    });
    // Entering/leaving a transform session toggles the box → repaint the overlay.
    createEffect(() => {
      void documentState.transformPending;
      markDirty();
    });

    // The canvas-resize overlay is driven from the store (the toolbar and the
    // Document-properties dialog both start/stop the session), so redraw on
    // every change to it — not just on the drags this component handles.
    // A pending rect is measured against the document size it started from, so
    // if the document changes underneath it (an undo, a scale, switching tabs)
    // the session is stale — drop it rather than apply a rect for a canvas that
    // no longer exists.
    createEffect(() => {
      void canvasResizeState.rect.x;
      void canvasResizeState.rect.y;
      void canvasResizeState.rect.width;
      void canvasResizeState.rect.height;
      const doc = docSize();
      if (
        canvasResizeState.active &&
        (canvasResizeState.base.width !== doc.width || canvasResizeState.base.height !== doc.height)
      ) {
        canvasResizeDrag = null;
        cancelCanvasResize();
      }
      markDirty();
    });

    // Undo/redo step cap (Settings → History) → push it to the engine's stack.
    // Runs on mount too, so a saved preference applies to a fresh document.
    createEffect(() => {
      engine.setMaxHistorySteps(settingsState.maxHistorySteps);
    });

    // Grayscale (value-check) view → push the flag to the engine and repaint.
    createEffect(() => {
      engine.setGrayscale(uiState.grayscale);
      markDirty();
    });
    // Outline view (v0.252.12): the engine leaves vector layers out of the
    // screen composite; drawVectorOutlines draws their paths instead.
    createEffect(() => {
      engine.setOutlineView(uiState.outlineView);
      markDirty();
    });

    // Stage (pasteboard) colour follows the UI theme — Photoshop/Krita
    // convention: neutral light gray in light theme, near-black in dark.
    // (Was a hardcoded engine constant; light theme never reached it.)
    createEffect(() => {
      engine.setStageColor(uiState.theme === 'light' ? [0.72, 0.72, 0.72] : [0.1, 0.1, 0.1]);
      markDirty();
    });

    // Animation Assist: push the present-only frame preview to the engine —
    // the current frame solo + always-on role layers (onion ghosts join in
    // P3). Reacts to mode, slot, and layer-structure changes.
    createEffect(() => {
      if (!animationState.enabled) {
        engine.setAnimationPreview(null);
        markDirty();
        return;
      }
      // One shape for both models: a flipbook sends its current frame + role
      // layers, an exposure sheet sends every track plus the sheet each shows.
      const p = previewForColumn();
      engine.setAnimationPreview({
        soloIds: p.soloIds,
        alwaysIds: p.alwaysIds,
        sheets: p.sheets,
        motion: p.motion,
        shapes: p.shapes,
        ghosts: onionGhosts(),
        ghostsInFront: animationState.settings.onionFront,
      });
      markDirty();
    });

    // Draw on the frame you're looking at: the playhead owns the selection
    // while animation mode is on. Skipped mid-stroke so a stroke started on
    // frame 3 can't finish on frame 4 (the lift handler catches up).
    createEffect(
      on(
        () => (animationState.enabled ? (currentFrame()?.id ?? null) : null),
        (id) => {
          if (id && !engine.strokeActive) syncActiveToPlayhead();
        },
      ),
    );

    // The inverse: picking a frame's layer in the Layers panel moves the
    // playhead onto it, so the solo preview shows the layer you just selected
    // instead of leaving you painting on something invisible.
    createEffect(
      on(
        () => (animationState.enabled ? documentState.activeLayerId : null),
        (id) => {
          if (id) syncPlayheadToActive();
        },
      ),
    );

    // Animation settings, markers and the play range live in the store, not in
    // layer content — persist them by scheduling a save when they change
    // (deferred: loading a doc seeds the store and must not mark a fresh
    // document dirty). Tracking the saved payload itself means a new field can
    // never be added to the save without also triggering one.
    createEffect(
      on(
        () => JSON.stringify(animationMetaForSave() ?? null),
        () => scheduleSave(),
        { defer: true },
      ),
    );

    // Guides live in their own store, not in layer content — same deal as the
    // animation settings above: persist them by scheduling a save when the
    // saved payload changes, deferred so restoring a document's guides on open
    // does not immediately mark it dirty.
    createEffect(
      on(
        () => JSON.stringify(guidesForSave() ?? null),
        () => scheduleSave(),
        { defer: true },
      ),
    );

    // Leaving measure mode clears the measurement — a stale line and a stale
    // number in the status bar are worse than none.
    createEffect(
      on(
        () => guidesState.measuring,
        (on_) => {
          if (!on_) clearMeasure();
        },
        { defer: true },
      ),
    );

    // Playback clock: advance one timeline slot per 1000/fps ms while
    // playing (holds occupy several slots, so a constant tick is correct).
    createEffect(() => {
      if (!animationState.enabled || !animationState.playing) return;
      const iv = setInterval(() => tick(), 1000 / animationState.settings.fps);
      onCleanup(() => clearInterval(iv));
    });

    // CMYK soft-proof (print preview) → same non-destructive present flag.
    createEffect(() => {
      engine.setSoftProof(uiState.softProof);
      markDirty();
    });

    // Press profile: keep the compositor's proof LUT in sync with the active
    // press — a loaded ICC profile (restored lazily from localStorage) or the
    // built-in model, baked on idle so the first Print preview is instant.
    restorePressProfile();
    warmBuiltinPressProfile();
    createEffect(() => {
      const p = activePressProfile();
      engine.setPressProofLut(p ? p.proofLut : null, PROOF_GRID);
      markDirty();
    });

    // Proof display options: what the absolute print is normalised against
    // (paper white / ink black) and the non-printable-colour threshold.
    createEffect(() => {
      const p = activePressProfile();
      // Simulating a press feature = leaving it in the picture, i.e. NOT
      // normalising it away: paper white stays hi = the press's own white.
      const lo: Rgb = p && !uiState.proofBlackInk ? rgbToLinear(p.black) : [0, 0, 0];
      const hi: Rgb = p && !uiState.proofPaperWhite ? rgbToLinear(p.white) : [1, 1, 1];
      engine.setProofOptions(lo, hi, uiState.proofGamutWarn * DELTA_E_SCALE);
      markDirty();
    });

    // Switching tools commits any open QuickShape edit, and bakes (or drops) an
    // in-progress Pen path so it isn't left dangling on the overlay.
    createEffect(
      on(
        () => toolState.tool,
        () => {
          if (shapeDrag) {
            engine.cancelStroke();
            resetShapeState();
          }
          vecShapeDrag = null;
          endSmart(); // a switch mid-drag leaves no guide lines behind
          if (shapeEdit) commitShapeEdit();
          if (penEditDrag) {
            cancelPathEdit(penEditActiveId());
            penEditDrag = null;
            penEditBase = null;
            penEditPreview = null;
          }
          if (penCommittable()) penCommit(false);
          else if (penBuilding()) penReset();
          markDirty(); // show/hide the pen edit overlay for the new tool
        },
        { defer: true },
      ),
    );

    // Hide the object being edited from the layer texture while its editor is
    // open (the textarea is the single on-screen copy) — restore on close/commit.
    createEffect(() => {
      const ed = textEdit();
      if (ed && ed.layerId !== null && ed.objIndex !== null) {
        engine.setEditingText(ed.layerId, ed.objIndex);
      } else {
        engine.setEditingText(null, -1);
      }
      markDirty();
    });

    // While a text object is selected (box shown, not editing), live-apply the
    // toolbar's font / size / style / colour to it — so those controls work on a
    // selected object, not only inside the editor. The equality check makes
    // *selecting* an object (which syncs the toolbar FROM it) a no-op, so this
    // fires only on a real style change.
    createEffect(() => {
      const s = textState.style;
      const hex = currentHex();
      const sel = toolState.activeText;
      if (!sel || textEdit()) return;
      const spec = engine.textObjectSpec(sel.layerId, sel.objIndex);
      if (!spec) return;
      if (
        spec.fontFamily === s.fontFamily &&
        spec.fontSizePx === s.fontSizePx &&
        spec.align === s.align &&
        spec.lineHeight === s.lineHeight &&
        spec.bold === s.bold &&
        spec.italic === s.italic &&
        spec.letterSpacing === s.letterSpacing &&
        spec.bgColor === s.bgColor &&
        sameBalloon(spec.balloon, s.balloon) &&
        spec.outlineWidth === s.outlineWidth &&
        spec.outlineColor === s.outlineColor &&
        spec.underline === s.underline &&
        spec.color === hex
      ) {
        return;
      }
      // bgColor / balloon are named explicitly: the store DELETES a key set to
      // undefined, so `...s` alone never cleared them — background "None" left
      // the old colour on the object (artist round 36).
      updateTextObject(sel.layerId, sel.objIndex, { ...spec, ...s, bgColor: s.bgColor, balloon: s.balloon, color: hex });
    });

    // ── Sizing (CSS px × devicePixelRatio) ──
    let resizeReady = false;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w0 = canvas.width, h0 = canvas.height;
      engine.resize(canvas.clientWidth, canvas.clientHeight, dpr);
      if (overlayRef && overlayCtx) {
        overlayRef.width = Math.round(canvas.clientWidth * dpr);
        overlayRef.height = Math.round(canvas.clientHeight * dpr);
        overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS px
      }
      setViewSize(canvas.clientWidth, canvas.clientHeight);
      // A new size clears the canvas. ResizeObserver runs after this frame's
      // requestAnimationFrame, so waiting for the next one presents the
      // cleared canvas: the drawing flickered while a docked panel was
      // resized (user, 2026-12-27). Draw now instead.
      // (Not on the first call, below: later parts of this setup, which the
      // overlay drawing reads, are not declared yet.)
      if (resizeReady && (canvas.width !== w0 || canvas.height !== h0)) {
        try {
          drawFrame(false);
          dirty = false;
        } catch {
          markDirty(); // the next frame draws it, as before
        }
      } else markDirty();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    resize();
    resizeReady = true;
    fitToView(viewSize(), docSize(), rulerReserve());
    // Workspace restore: reopen the document exactly as it was left — the
    // saved view wins over the default fit, and the active layer comes back
    // (only if it still exists; imports/deletes can invalidate the id).
    // Asked of the ENGINE, which built the tree in its constructor: the store's
    // layer list is still empty at this point, so checking it with
    // `findLayerMeta` silently skipped the restore on every open (artist
    // round 34: "it always opens on Layer 1"). The engine ignores unknown ids.
    if (props.workspace?.viewport) restoreViewport(props.workspace.viewport);
    if (props.workspace?.activeLayerId) engine.setActiveLayer(props.workspace.activeLayerId);

    // ── Input: all pointer handling goes through the router ──
    let pressureOf: PressureProvider | null = null;

    const clientToLocal = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    const toDocPoint = (
      clientX: number,
      clientY: number,
      timeStamp: number,
      raw: number,
      tiltX = 0,
      tiltY = 0,
      twist = 0,
    ) => {
      const p = screenToDocument(clientToLocal(clientX, clientY), viewportState, viewSize(), docSize());
      const pressure = pressureOf ? pressureOf(clientX, clientY, timeStamp, raw) : 0.5;
      if (strokePenPressures && raw > 0 && strokePenPressures.length < 4096) strokePenPressures.push(pressure);
      return {
        ...p,
        pressure,
        // Normalize raw tilt (±90°) to a unit-ish vector for the brush dynamics.
        tiltX: Math.max(-1, Math.min(1, tiltX / 90)),
        tiltY: Math.max(-1, Math.min(1, tiltY / 90)),
        // Barrel rotation in degrees (0..360); brush dynamics map it to rotation.
        twist: ((twist % 360) + 360) % 360,
        t: timeStamp,
      };
    };

    const toDocRaw = (clientX: number, clientY: number) =>
      screenToDocument(clientToLocal(clientX, clientY), viewportState, viewSize(), docSize());

    // ── Transform session (move tool) ──
    // One session can span several drags/pinches/button presses; it commits
    // on Apply/Enter/tool-switch and cancels on Esc. With a selection, the
    // engine lifts only the selected pixels.
    let xform: DocTransform | null = null;
    let dragBase: DocTransform | null = null;
    let moveStartDoc: { x: number; y: number } | null = null;
    /**
     * Move tool (v0.241.12): where the press landed on screen, until the
     * pointer has travelled far enough to mean a drag. A pen tap jitters a
     * pixel or two between down and up, and that nudged the layer (tester
     * report 2026-12-05). Null once the drag is under way.
     */
    let moveSlop: { x: number; y: number; px: number } | null = null;
    /** Screen px a Move-tool press must travel before the layer moves. */
    const moveSlopPx = (e: PointerEvent): number => (e.pointerType === 'touch' ? 8 : e.pointerType === 'pen' ? 6 : 3);
    // Active transform-handle drag. Corners scale uniformly (aspect-locked);
    // edges stretch one axis (Shift keeps the aspect); Alt pins the box centre
    // instead of the opposite side; rotate spins about the centre. null = plain
    // move. The math itself lives in `transform-drag.ts` (unit tested).
    type Pt = { x: number; y: number };
    type HandleDrag = ScaleDrag | { kind: 'rotate'; cb: Pt; pc: Pt; a0: number; t0: Required<DocTransform> };
    let handleDrag: HandleDrag | null = null;
    /** Last pointer doc position of the live transform drag, so pressing or
     *  releasing Shift/Alt mid-drag re-applies without waiting for a move. */
    let lastDragDoc: Pt | null = null;
    /** Physical Shift/Alt state, remembered because a second finger landing
     *  brings no event of its own to read them from. */
    let modShift = false;
    let modAlt = false;
    const noteMods = (shift: boolean, alt: boolean) => {
      modShift = shift;
      modAlt = alt;
    };

    /** Hit-test the transform handles at doc point `p` (no state change). */
    const hitTransformHandle = (p: Pt): HandleDrag | null => {
      if (!xform) return null;
      const b = engine.transformBounds;
      if (!b) return null;
      const doc = docSize();
      const hitR = HANDLE_HIT_PX / viewportState.scale;
      const geom = transformGeometry(b, xform, doc, ROT_OFFSET_PX / viewportState.scale);
      const near = (q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) <= hitR;

      if (near(geom.rotate)) {
        return {
          kind: 'rotate',
          cb: geom.center,
          pc: { x: b.x + b.width / 2, y: b.y + b.height / 2 },
          a0: Math.atan2(p.y - geom.center.y, p.x - geom.center.x),
          t0: normT(xform),
        };
      }
      // A scale drag pins the opposite corner/edge (or the centre) and tracks
      // the dragged one.
      const bc = boundsCorners(b);
      for (let i = 0; i < 4; i++) {
        if (near(geom.corners[i])) {
          return beginScaleDrag('corner', b, xform, doc, bc[(i + 2) % 4], geom.corners[i]);
        }
      }
      const be = boundsEdgeMids(b); // top, right, bottom, left
      for (let i = 0; i < 4; i++) {
        if (near(geom.edges[i])) {
          const kind: ScaleKind = i % 2 === 0 ? 'edgeY' : 'edgeX';
          return beginScaleDrag(kind, b, xform, doc, be[(i + 2) % 4], geom.edges[i]);
        }
      }
      return null;
    };

    /** True if `p` is on a transform handle — used to keep Alt+press on a
     *  handle (scale from centre) out of the Alt-eyedropper shortcut. */
    const overTransformHandle = (p: Pt): boolean => hitTransformHandle(p) !== null;

    /** Begin a scale/rotate drag if the pointer is on a handle. */
    const grabTransformHandle = (p: Pt): boolean => {
      handleDrag = hitTransformHandle(p);
      if (!handleDrag) return false;
      lastDragDoc = p;
      return true;
    };

    /** Apply the active handle drag for pointer doc position `p`. */
    const dragTransformHandle = (p: Pt, mods: ScaleMods) => {
      if (!xform || !handleDrag) return;
      const doc = docSize();
      const d = handleDrag;
      lastDragDoc = p;
      if (d.kind === 'rotate') {
        const C = { x: doc.width / 2, y: doc.height / 2 };
        const { t0, cb, pc, a0 } = d;
        const newRot = t0.rotation + (Math.atan2(p.y - cb.y, p.x - cb.x) - a0);
        const m = applyM(t0.scale, t0.scaleY, newRot, pc.x - C.x, pc.y - C.y);
        xform = { scale: t0.scale, scaleY: t0.scaleY, rotation: newRot, dx: cb.x - C.x - m.x, dy: cb.y - C.y - m.y };
        pushXform();
        return;
      }
      xform = applyScaleDrag(d, p, mods, doc);
      pushXform();
    };

    /** Move the whole transform by the drag delta; Shift snaps the move to the
     *  nearest 45° ray from where the drag started (Photoshop/Krita). */
    const dragTransformBody = (p: Pt, shift: boolean) => {
      if (!xform || !dragBase || !moveStartDoc) return;
      lastDragDoc = p;
      const q = shift ? constrainTo45(moveStartDoc, p) : p;
      xform.dx = dragBase.dx + (q.x - moveStartDoc.x);
      xform.dy = dragBase.dy + (q.y - moveStartDoc.y);
      pushXform();
    };

    /** The scale modifiers in force: the Move tool's sticky toggles, inverted by
     *  Shift/Alt (or by a second finger resting while a pen drags — the
     *  keyboard-free stand-in for Shift the marquee already uses). */
    const scaleModsNow = (shift: boolean, alt: boolean): ScaleMods => {
      noteMods(shift, alt);
      return resolveScaleMods(
        { uniform: toolState.transformUniform, fromCenter: toolState.transformFromCenter },
        { shift, alt, secondFinger: touchConstrain },
      );
    };

    /** Re-apply the live transform drag when Shift/Alt is pressed or released
     *  (or a second finger lands) while the pointer is standing still. */
    const refreshTransformMods = (shift: boolean, alt: boolean) => {
      noteMods(shift, alt);
      if (!lastDragDoc) return;
      if (handleDrag) dragTransformHandle(lastDragDoc, scaleModsNow(shift, alt));
      else if (dragBase && moveStartDoc) dragTransformBody(lastDragDoc, shift || touchConstrain);
    };

    // ── Free 4-corner distort (Move tool → Distort) ──
    let distortDrag: number | null = null;
    const grabDistortCorner = (p: Pt): boolean => {
      const corners = engine.distortCorners;
      if (!corners) return false;
      const hitR = HANDLE_HIT_PX / viewportState.scale;
      for (let i = 0; i < 4; i++) {
        if (Math.hypot(p.x - corners[i].x, p.y - corners[i].y) <= hitR) {
          distortDrag = i;
          return true;
        }
      }
      return false;
    };
    const dragDistortCorner = (p: Pt) => {
      const corners = engine.distortCorners;
      if (distortDrag == null || !corners) return;
      const next = corners.map((c) => ({ x: c.x, y: c.y }));
      next[distortDrag] = { x: p.x, y: p.y };
      engine.setDistortCorners(next);
      markDirty();
    };
    const drawDistortBox = (ctx: CanvasRenderingContext2D) => {
      const corners = engine.distortCorners;
      if (!corners) return;
      const v = viewSize();
      const doc = docSize();
      const pts = corners.map((c) => documentToScreen(c, viewportState, v, doc));
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.rect(pts[i].x - 5, pts[i].y - 5, 10, 10);
        ctx.fillStyle = i === distortDrag ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };

    // ── Mesh warp (Move tool → Warp) ──
    let warpDrag: number | null = null;
    const WARP_N = 4;
    const grabWarpPoint = (p: Pt): boolean => {
      const pts = engine.warpPoints;
      if (!pts) return false;
      const hitR = HANDLE_HIT_PX / viewportState.scale;
      for (let i = 0; i < pts.length; i++) {
        if (Math.hypot(p.x - pts[i].x, p.y - pts[i].y) <= hitR) {
          warpDrag = i;
          return true;
        }
      }
      return false;
    };
    const dragWarpPoint = (p: Pt) => {
      const pts = engine.warpPoints;
      if (warpDrag == null || !pts) return;
      const next = pts.map((c) => ({ x: c.x, y: c.y }));
      next[warpDrag] = { x: p.x, y: p.y };
      engine.setWarpPoints(next);
      markDirty();
    };
    const drawWarpBox = (ctx: CanvasRenderingContext2D) => {
      const pts = engine.warpPoints;
      if (!pts) return;
      const v = viewSize();
      const doc = docSize();
      const sp = pts.map((c) => documentToScreen(c, viewportState, v, doc));
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(80,160,255,0.6)';
      for (let r = 0; r < WARP_N; r++) {
        ctx.beginPath();
        for (let c = 0; c < WARP_N; c++) {
          const s = sp[r * WARP_N + c];
          if (c === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        }
        ctx.stroke();
      }
      for (let c = 0; c < WARP_N; c++) {
        ctx.beginPath();
        for (let r = 0; r < WARP_N; r++) {
          const s = sp[r * WARP_N + c];
          if (r === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        }
        ctx.stroke();
      }
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      for (let i = 0; i < sp.length; i++) {
        ctx.beginPath();
        ctx.arc(sp[i].x, sp[i].y, 4, 0, Math.PI * 2);
        ctx.fillStyle = i === warpDrag ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };

    const ensureXform = (): DocTransform | null => {
      if (!xform) {
        // The Layers panel's multi-selection moves as one; an empty or
        // all-ineligible selection falls back to the active layer.
        // A selected manga panel brings its frame (v0.256.4) — unless a
        // marquee is live: then the gesture moves the selected pixels only.
        engine.beginTransform(selectedTransformableIds(), false, engine.hasSelection ? [] : selectedPanelMoveIds());
        if (!engine.moveActive) return null; // e.g. hidden layer
        xform = { dx: 0, dy: 0, scale: 1, rotation: 0 };
        setTransformPending(true);
        publishXformFields();
      }
      return xform;
    };
    /** Tell the Transform panel what the box is now (null: no affine box). */
    const publishXformFields = () => {
      const b = engine.transformBounds;
      publishTransformFields(
        xform && b && !engine.distortActive && !engine.warpActive ? readTransformFields(b, xform, docSize(), untrack(transformRef)) : null,
      );
    };
    // The reference point changes what X / Y read. Untracked above (this runs
    // inside the tool-switch effects, which must not re-run on a ref change),
    // so republish here, once per change.
    createEffect(on(transformRef, () => publishXformFields(), { defer: true }));
    const pushXform = () => {
      if (xform) {
        engine.setTransformParams(xform);
        markDirty();
      }
      publishXformFields();
    };
    const applyXform = () => {
      if (!xform) return;
      // Neither a non-uniform stretch nor a mirror can be a font size, so both
      // bake the text to pixels (the engine makes the same call in endTransform).
      if (activeIsTextLayer()) {
        const mirrored = xform.scale < 0 || (xform.scaleY ?? xform.scale) < 0;
        const stretched =
          xform.scaleY !== undefined && Math.abs(xform.scaleY - xform.scale) > 1e-4;
        if (mirrored) flashNotice('Text layer rasterized (flipped)');
        else if (stretched) flashNotice('Text layer rasterized (non-uniform scale)');
      }
      engine.endTransform();
      xform = null;
      dragBase = null;
      setTransformPending(false);
      publishXformFields();
      markDirty();
    };
    const cancelXform = () => {
      if (!xform) return;
      engine.cancelTransform();
      xform = null;
      dragBase = null;
      setTransformPending(false);
      publishXformFields();
      markDirty();
    };
    // A layer op (Clear, etc.) invoked while Move is armed: discard the pending
    // move (restoring the pixels + any lifted selection) so the op isn't blocked
    // by `interactionActive`. A subsequent drag re-arms the box via ensureXform.
    finalizeMoveSession = () => {
      if (xform) cancelXform();
      else if (engine.moveActive) engine.cancelTransform();
    };

    // Entering move shows the box immediately; leaving commits the pending
    // transform (Procreate-style). A no-op session commits without history.
    createEffect(
      on(
        () => toolState.tool,
        (tool, prev) => {
          if (prev === 'move' && tool !== 'move') applyXform();
          else if (tool === 'move') {
            ensureXform();
            markDirty();
          }
        },
        { defer: true },
      ),
    );

    // Toggling Distort (toolbar, during a move session) switches the box to free
    // 4-corner mode; the engine seeds the quad from the current bounds.
    createEffect(
      on(
        () => documentState.distortMode,
        (dm) => {
          if (dm && engine.moveActive && !engine.distortActive) {
            engine.beginDistort();
            markDirty();
            publishXformFields();
          }
        },
        { defer: true },
      ),
    );

    // Toggling Warp switches the box to a draggable mesh lattice.
    createEffect(
      on(
        () => documentState.warpMode,
        (wm) => {
          if (wm && engine.moveActive && !engine.warpActive) {
            engine.beginWarp();
            markDirty();
            publishXformFields();
          }
        },
        { defer: true },
      ),
    );

    // The move tool always targets the *current* layer (Procreate/Photoshop).
    // Switching the active layer mid-move re-targets the box: commit a transform
    // the user has already dragged, else cancel the untouched session (restoring
    // any consumed selection) so the fresh session lifts the new layer through it.
    createEffect(
      on(
        () => documentState.activeLayerId,
        () => {
          if (toolState.tool !== 'move') return;
          const moved =
            !!xform &&
            (xform.dx !== 0 || xform.dy !== 0 || xform.scale !== 1 ||
              xform.rotation !== 0 || (xform.scaleY !== undefined && xform.scaleY !== 1));
          if (moved) applyXform();
          else cancelXform();
          ensureXform();
          markDirty();
        },
        { defer: true },
      ),
    );

    // ── Gradient state ──
    let gradStart: { x: number; y: number } | null = null;

    // ── Fill mode (Alchemy-style): collect the brush path, draw a live filled
    // silhouette preview on the overlay, then commit a solid fill on release. ──
    let fillStroke:
      | {
          pts: { x: number; y: number }[];
          color: ReturnType<typeof hexToRgb01>;
          sym: ReturnType<typeof strokeSymmetry>;
          opacity: number;
          /** Lasso Erase (Fill tool method, or the Eraser in Fill mode). */
          erase?: boolean;
          /** Off: a hard pixel edge (Lasso Fill / Erase option). */
          antialias?: boolean;
        }
      | null = null;
    /** Set by Esc mid-lasso: the pointerup that follows commits nothing. */
    let fillCancelled = false;

    // ── Text drag (Text tool): press on a text layer to move it; a tap (no
    // meaningful drag) opens the editor instead. ──
    let textDragStart: {
      id: string;
      doc: { x: number; y: number };
      moved: boolean;
      /** Smart guides (v0.241.10): which object, and its box at the start. */
      index?: number;
      box?: Box | null;
    } | null = null;

    // ── Per-object text transform box (Text tool): scale via a corner, rotate
    // via the top knob. The session is held on the engine (begin/preview/end);
    // this just tracks which handle is grabbed + the pinned geometry. ──
    type Pt2 = { x: number; y: number };
    let textHandleDrag:
      | { kind: 'corner'; opp: Pt2; corner0: Pt2; base: TextSpec }
      | { kind: 'rotate'; center: Pt2; a0: number; base: TextSpec }
      | { kind: 'width'; origin: Pt2; ux: number; uy: number; pad: number; base: TextSpec }
      | { kind: 'start'; base: TextSpec }
      | { kind: 'end'; base: TextSpec }
      | null = null;
    const MIN_BOX_WIDTH = 8; // doc px — keep the wrap column from collapsing to 0
    /** Screen px the text box stands off the glyphs, so its handles don't sit
     *  on the letters (it hugged them: the right handle covered the last one). */
    const TEXT_BOX_PAD_PX = 6;
    /**
     * The quad grown by `TEXT_BOX_PAD_PX` along the text's own axes (so it
     * stays right when rotated). What the box draws and what its handles are
     * grabbed on; the text's geometry itself is untouched.
     */
    const paddedTextQuad = (quad: { corners: Pt2[]; center: Pt2 }): { corners: Pt2[]; center: Pt2 } => {
      const pad = TEXT_BOX_PAD_PX / viewportState.scale;
      const [c0, c1, , c3] = quad.corners;
      const ul = Math.hypot(c1.x - c0.x, c1.y - c0.y) || 1;
      const vl = Math.hypot(c3.x - c0.x, c3.y - c0.y) || 1;
      const u = { x: (c1.x - c0.x) / ul, y: (c1.y - c0.y) / ul };
      const v = { x: (c3.x - c0.x) / vl, y: (c3.y - c0.y) / vl };
      const sign = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      return {
        corners: quad.corners.map((c, i) => ({
          x: c.x + (sign[i][0] * u.x + sign[i][1] * v.x) * pad,
          y: c.y + (sign[i][0] * u.y + sign[i][1] * v.y) * pad,
        })),
        center: quad.center,
      };
    };
    /** Right-edge midpoint of a text quad — the box-width (wrap) handle. */
    const textWidthPoint = (quad: { corners: Pt2[] }): Pt2 => ({
      x: (quad.corners[1].x + quad.corners[2].x) / 2,
      y: (quad.corners[1].y + quad.corners[2].y) / 2,
    });

    /** Rotate-handle position for a text object's quad (matches drawHandleBox). */
    const textRotatePoint = (quad: { corners: Pt2[]; center: Pt2 }): Pt2 => {
      const topMid = {
        x: (quad.corners[0].x + quad.corners[1].x) / 2,
        y: (quad.corners[0].y + quad.corners[1].y) / 2,
      };
      let nx = topMid.x - quad.center.x;
      let ny = topMid.y - quad.center.y;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      const off = ROT_OFFSET_PX / viewportState.scale;
      return { x: topMid.x + nx * off, y: topMid.y + ny * off };
    };

    /** If a handle of the active text object's box is under `p`, grab it. */
    const grabTextHandle = (p: Pt2): boolean => {
      const sel = toolState.activeText;
      if (!sel) return false;
      const base = engine.textObjectSpec(sel.layerId, sel.objIndex);
      if (!base) return false;
      const raw = textObjectQuad(base);
      if (!raw) return false;
      // Handles are drawn (and grabbed) on the padded box. A corner scales
      // about the padded opposite corner, so a drag starts at exactly 1×.
      const quad = paddedTextQuad(raw);
      const hitR = HANDLE_HIT_PX / viewportState.scale;
      const near = (q: Pt2) => Math.hypot(p.x - q.x, p.y - q.y) <= hitR;
      // Type on a path: the start marker slides the text along its path.
      const startPt = base.onPath ? textPathStartPoint(base) : null;
      if (startPt && near(startPt)) {
        if (!engine.beginTextObjectEdit(sel.layerId, sel.objIndex)) return false;
        textHandleDrag = { kind: 'start', base };
        return true;
      }
      // The end bracket: where the text stops. On a closed path it starts on
      // the start marker (a full lap), which wins; the Text section's End
      // slider pulls it apart.
      const endPt = base.onPath ? textPathEndPoint(base) : null;
      if (endPt && near(endPt)) {
        if (!engine.beginTextObjectEdit(sel.layerId, sel.objIndex)) return false;
        textHandleDrag = { kind: 'end', base };
        return true;
      }
      if (near(textRotatePoint(quad))) {
        if (!engine.beginTextObjectEdit(sel.layerId, sel.objIndex)) return false;
        textHandleDrag = {
          kind: 'rotate',
          center: quad.center,
          a0: Math.atan2(p.y - quad.center.y, p.x - quad.center.x),
          base,
        };
        return true;
      }
      for (let i = 0; i < 4; i++) {
        if (near(quad.corners[i])) {
          if (!engine.beginTextObjectEdit(sel.layerId, sel.objIndex)) return false;
          textHandleDrag = { kind: 'corner', opp: quad.corners[(i + 2) % 4], corner0: quad.corners[i], base };
          return true;
        }
      }
      // Right-edge handle → set the wrap width (boxWidth). Projects onto the text's
      // local x-axis, so dragging it left/right narrows/widens the column.
      // Text on a path has no column to wrap.
      if (!base.onPath && near(textWidthPoint(quad))) {
        if (!engine.beginTextObjectEdit(sel.layerId, sel.objIndex)) return false;
        textHandleDrag = {
          kind: 'width',
          origin: { x: base.x, y: base.y },
          pad: TEXT_BOX_PAD_PX / viewportState.scale, // grabbed that far right of the text
          ux: Math.cos(base.rotation),
          uy: Math.sin(base.rotation),
          base,
        };
        return true;
      }
      return false;
    };

    /** Apply the in-progress text handle drag to a doc-space pointer point. */
    const dragTextHandle = (p: Pt2): void => {
      const d = textHandleDrag;
      if (!d) return;
      const base = d.base;
      if (d.kind === 'rotate') {
        const da = Math.atan2(p.y - d.center.y, p.x - d.center.x) - d.a0;
        const cos = Math.cos(da);
        const sin = Math.sin(da);
        const rx = base.x - d.center.x;
        const ry = base.y - d.center.y;
        engine.previewTextObjectSpec({
          ...base,
          x: d.center.x + cos * rx - sin * ry,
          y: d.center.y + sin * rx + cos * ry,
          rotation: base.rotation + da,
        });
      } else if (d.kind === 'start') {
        const path = docTextPath(base);
        if (path && path.poly.length > 0) {
          const start = Math.min(1, Math.max(0, nearestLength(path.poly, p) / path.poly.length));
          engine.previewTextObjectSpec({ ...base, onPath: { ...base.onPath!, start } });
        }
      } else if (d.kind === 'end') {
        const path = docTextPath(base);
        if (path && path.poly.length > 0) {
          // Measured along the text's direction, as the start is. An open
          // path's end can't pass the start; dragged to the path's end it
          // goes back to "the end" (absent).
          let end = Math.min(1, Math.max(0, nearestLength(path.poly, p) / path.poly.length));
          if (!path.poly.closed) end = Math.max(end, base.onPath!.start ?? 0);
          engine.previewTextObjectSpec({ ...base, onPath: { ...base.onPath!, end: end >= 0.999 ? undefined : end } });
        }
      } else if (d.kind === 'width') {
        // Project the pointer onto the local x-axis from the block origin → column width.
        const w = (p.x - d.origin.x) * d.ux + (p.y - d.origin.y) * d.uy - d.pad;
        engine.previewTextObjectSpec({ ...base, boxWidth: Math.max(MIN_BOX_WIDTH, w) });
      } else {
        const l0 = Math.hypot(d.corner0.x - d.opp.x, d.corner0.y - d.opp.y) || 1;
        const k = Math.max(0.05, Math.hypot(p.x - d.opp.x, p.y - d.opp.y) / l0);
        engine.previewTextObjectSpec({
          ...base,
          x: d.opp.x + k * (base.x - d.opp.x),
          y: d.opp.y + k * (base.y - d.opp.y),
          fontSizePx: base.fontSizePx * k,
          runs: scaleRunSizes(base.runs, k),
          letterSpacing: base.letterSpacing * k,
          boxWidth: base.boxWidth !== undefined ? base.boxWidth * k : undefined,
        });
      }
      markDirty();
    };

    // ── QuickShape (draw-and-hold to snap, then edit handles) ──
    // Works for brush/eraser strokes and the smudge/wet pickup path.
    // Hold time and on/off come from Settings ▸ QuickShape (v0.258.1).
    const holdMs = () => settingsState.quickShapeHoldMs;
    type ShapeCtx =
      | {
          kind: 'brush';
          eb: ReturnType<typeof effectiveBrush>;
          color: ReturnType<typeof hexToRgb01>;
          erase: boolean;
          sym: ReturnType<typeof strokeSymmetry>;
        }
      | {
          kind: 'smudge';
          size: number;
          /** Master dab coverage (smudge-tool strength or the brush's opacity). */
          opacity: number;
          color: ReturnType<typeof hexToRgb01> | null;
          /** Wet-brush mixing (absent = pure smudge tool). */
          wet?: {
            mix: number;
            load: number;
            pigment?: boolean;
            wetness?: number;
            sizePressure?: number;
            flowPressure?: number;
            tipId?: string;
            blend?: number;
            keep?: boolean;
            hardness?: number;
            spacing?: number;
          };
          /** The smudge tool's brush shape (absent for a wet brush). */
          dab?: SmudgeDab;
          sym: ReturnType<typeof strokeSymmetry>;
        };
    let shapePts: { x: number; y: number }[] = [];
    // The freehand stroke's pressure by arc length, so QuickShape and the Hard
    // perspective line re-draw at the hand's pressure, not full (round 45).
    // Null for the Shape tool, which has no stroke to copy.
    let shapePressure: PressureProfile | null = null;
    const notePressure = (x: number, y: number, pressure: number) => {
      if (shapePressure) addPressureSample(shapePressure, x, y, pressure);
    };
    const startPressure = (x: number, y: number, pressure: number) => {
      shapePressure = newPressureProfile();
      addPressureSample(shapePressure, x, y, pressure);
    };
    // Idle is judged from the moves' own timestamps, so a long frame mid-stroke
    // can't pass for a hold (see input/idle-hold.ts).
    const shapeHold = createIdleHold(holdMs, () => fireQuickShape());
    let lastShift = false;
    // Last collected client position — quick-shape snaps after the pointer goes
    // idle (no re-arm) for HOLD_MS. A mouse held still emits no moves; a stylus
    // keeps emitting jittery moves, which would re-arm forever and never snap.
    // So we ignore sub-threshold movement and let the hold timer run out.
    let shapeLastClient: { x: number; y: number } | null = null;
    const SHAPE_MOVE_EPS = 3; // CSS px dead-zone for pen jitter
    let shapeCtx: ShapeCtx | null = null;
    // Shape tool: the live drag — press point, latest cursor, the shape those
    // two currently make, and the fill baked at press. Null under every other
    // tool; QuickShape never sets it.
    let shapeDrag: {
      origin: { x: number; y: number };
      last: { x: number; y: number };
      constrain: boolean;
      fromCenter: boolean;
      shape: QuickShape | null;
      fill: { color: ReturnType<typeof hexToRgb01>; opacity: number } | null;
    } | null = null;
    // After a snap + lift, the shape stays editable until committed. `fill` is
    // baked at drag start (like the brush) and carried here rather than re-read
    // from the store at commit, because the commit can happen after the tool has
    // already changed — a tool switch is one of the things that commits.
    let shapeEdit: {
      shape: QuickShape;
      ctx: ShapeCtx;
      fill: { color: ReturnType<typeof hexToRgb01>; opacity: number } | null;
    } | null = null;
    let shapeDragHandle: string | null = null;
    // Dragging the shape itself (not a handle) slides it. `base` is the shape as
    // it was at press, so the move is always an absolute offset from there and
    // can't drift; `moved` keeps a tap distinct from a drag.
    let shapeMove: { from: { x: number; y: number }; base: QuickShape; moved: boolean } | null = null;
    // The pen is still down when a QuickShape snaps, and what it does next
    // reshapes the snap (Procreate): a line's end follows it, a closed shape
    // scales and turns about its centre. `client` is the pen at the snap; the
    // drag only goes `live` once the pen leaves the slop around it, so the hand
    // that just held still to trigger the snap can't smear what it snapped to.
    let shapeHoldDrag: {
      client: { x: number; y: number };
      from: { x: number; y: number };
      base: QuickShape;
      live: boolean;
    } | null = null;
    const HOLD_DRAG_SLOP = 8; // CSS px
    // The press that accepted a snapped QuickShape, kept until it is known to be
    // a stroke or a tap (v0.275.2): past the slop it is replayed as the next
    // stroke, pressure and all; lifted before that, it only accepted the shape.
    let strokeAfterShape: { press: PointerEvent; moves: PointerEvent[] } | null = null;
    const STROKE_AFTER_SHAPE_SLOP = 4; // CSS px, as a tap on the shape itself
    // Where the pointer last was during a live shape drag (hold-drag or handle),
    // with the Shift state it carried. A modifier that changes under a pointer
    // standing still gets no move event, so the key handlers replay from here.
    let shapeDragAt: { p: { x: number; y: number }; shift: boolean } | null = null;

    const clearShapeHold = () => shapeHold.clear();
    const resetShapeState = () => {
      clearShapeHold();
      shapeHoldDrag = null;
      shapeDragAt = null;
      shapePts = [];
      shapePressure = null;
      shapeCtx = null;
      shapeLastClient = null;
      shapeDrag = null;
    };
    const armShapeHold = (at = performance.now()) => shapeHold.arm(at);
    /** The device the shape stroke began with: a trackpad reports 'mouse'. A
     *  trackpad drag often pauses while the finger is repositioned with the
     *  click held, which reads as a hold (user, 2026-12-26). */
    let shapePointerType = '';
    /** Collect a quick-shape sample, re-arming the idle timer — but only when the
     * pointer has actually moved past the jitter dead-zone, so a held stylus can
     * still go "idle" and snap (a mouse just stops emitting moves). */
    const noteShapePoint = (e: PointerEvent) => {
      if (!shapeCtx) return;
      lastShift = e.shiftKey;
      if (
        shapeLastClient &&
        Math.hypot(e.clientX - shapeLastClient.x, e.clientY - shapeLastClient.y) < SHAPE_MOVE_EPS
      ) {
        return; // within jitter — let the existing hold timer run out
      }
      shapeLastClient = { x: e.clientX, y: e.clientY };
      shapePts.push(toDocRaw(e.clientX, e.clientY));
      armShapeHold(e.timeStamp);
    };
    /** Re-stroke an arbitrary sampled path through the brush/smudge engine
     *  (fresh each call — cancels any in-progress stroke first). */
    const restrokePath = (path: { x: number; y: number }[], ctx: ShapeCtx, closed = false) => {
      if (path.length < 2) return;
      // The hand's pressure at the same fraction of the length (full for the
      // Shape tool, which has no freehand stroke behind it).
      const pr = pathPressures(path, shapePressure);
      const rest = path.slice(1).map((p, i) => ({ x: p.x, y: p.y, pressure: pr[i + 1] }));
      if (ctx.kind === 'brush') {
        engine.cancelStroke();
        // A closed outline starts and ends at the same point: a tapering brush
        // (G-pen) thinned both ends there and left a notch in the circle's
        // edge and the rectangle's corner. A loop has no ends to taper.
        const eb = closed ? withoutTaper(ctx.eb) : ctx.eb;
        engine.beginStroke({ ...path[0], pressure: pr[0] }, eb, ctx.color, ctx.erase, ctx.sym);
        engine.continueStroke(rest);
      } else {
        engine.cancelSmudge();
        engine.beginSmudge({ ...path[0], pressure: pr[0] }, ctx.size, ctx.opacity, ctx.color, ctx.sym, ctx.wet, undefined, ctx.dab);
        engine.continueSmudge(rest);
      }
    };
    /** Re-stroke an ideal QuickShape's path through the brush/smudge engine. */
    const restrokeShape = (shape: QuickShape, ctx: ShapeCtx) => {
      restrokePath(samplePath(shape, 2), ctx, shape.kind !== 'line');
    };
    /** Shape tool: rebuild the ideal shape from the current drag and re-stroke it.
     *  Called on every move, and again whenever a modifier changes under a
     *  stationary pointer (a second finger landing, on a tablet). */
    const rebuildShapeDrag = () => {
      if (!shapeDrag || !shapeCtx) return;
      const shape = dragShape(toolState.shapeKind, shapeDrag.origin, shapeDrag.last, {
        constrain: shapeDrag.constrain,
        fromCenter: shapeDrag.fromCenter,
        sides: toolState.shapeSides,
        inner: toolState.shapeInner,
      });
      shapeDrag.shape = shape;
      // Below the minimum drag there is no shape yet — drop the preview stroke
      // rather than leaving the last one frozen on screen.
      if (shape) restrokeShape(shape, shapeCtx);
      else engine.cancelStroke();
      markDirty();
    };
    /** The shape + fill awaiting commit (mid-drag, or lifted and still editable),
     *  or null when nothing is pending a fill. Lines enclose no area. */
    const pendingShapeFill = () => {
      const from = shapeEdit
        ? { shape: shapeEdit.shape, fill: shapeEdit.fill, ctx: shapeEdit.ctx }
        : shapeDrag?.shape
          ? { shape: shapeDrag.shape, fill: shapeDrag.fill, ctx: shapeCtx }
          : null;
      if (!from || !from.fill || !from.ctx || from.ctx.kind !== 'brush') return null;
      if (from.shape.kind === 'line') return null;
      return { shape: from.shape, fill: from.fill, sym: from.ctx.sym };
    };
    const shapeStrokeActive = () => engine.strokeActive || engine.smudgeActive;
    function fireQuickShape(): void {
      if (!shapeCtx || shapeEdit || !shapeStrokeActive() || !debugHooks.quickShapeHold || !settingsState.quickShape) return;
      if (shapePointerType === 'mouse' && !settingsState.quickShapeMouse) return;
      const shape = recognizeShape(shapePts, lastShift);
      if (!shape) return;
      // The stroke became a shape: moving or resizing it is not drawing.
      drawingSounds.end();
      restrokeShape(shape, shapeCtx);
      shapeEdit = { shape, ctx: shapeCtx, fill: null }; // becomes editable after lift
      if (shapeLastClient) {
        shapeHoldDrag = {
          client: { ...shapeLastClient },
          from: toDocRaw(shapeLastClient.x, shapeLastClient.y),
          base: shape,
          live: false,
        };
      }
      markDirty();
    }
    /** Reshape the editable shape for a live drag with the pointer at `p`: the
     *  hold-drag that follows a QuickShape snap, or a grabbed handle. */
    const applyShapeDrag = (p: { x: number; y: number }, shift: boolean) => {
      if (!shapeEdit) return;
      const constrain = shift || touchConstrain;
      let shape: QuickShape;
      if (shapeHoldDrag?.live) shape = holdDragShape(shapeHoldDrag.base, shapeHoldDrag.from, p, constrain);
      else if (shapeDragHandle) shape = moveHandle(shapeEdit.shape, shapeDragHandle, p, constrain);
      else return;
      shapeDragAt = { p, shift };
      shapeEdit = { ...shapeEdit, shape };
      restrokeShape(shape, shapeEdit.ctx);
      markDirty();
    };
    /** Shift (or the second finger) changed under a stationary pointer. */
    const refreshShapeDrag = (shift = shapeDragAt?.shift ?? false) => {
      if (shapeDragAt) applyShapeDrag(shapeDragAt.p, shift);
    };
    /** Handles for the editable shape. The rotate knob is offset in SCREEN px
     *  (like the transform + text boxes), so it stays reachable when zoomed out
     *  — a doc-px offset put it under the vertex handle at low zoom. */
    const editHandles = () =>
      shapeEdit ? shapeHandles(shapeEdit.shape, ROT_OFFSET_PX / viewportState.scale) : [];
    /** Grab slack for handles and for the shape's own outline, in doc px. */
    const grabSlack = () => 13 / viewportState.scale;
    const hitShapeHandle = (p: { x: number; y: number }): string | null => {
      if (!shapeEdit) return null;
      const r = grabSlack();
      for (const h of editHandles()) {
        if (Math.hypot(p.x - h.x, p.y - h.y) < r) return h.id;
      }
      return null;
    };
    /** Begin a Shape-tool drag at this press. Called for a fresh press, and again
     *  by the press that commits a previous shape — see `begin`. */
    /**
     * Panel tool (docs/manga-spec.md P6). One tool, four gestures, all decided
     * by **what you grabbed** rather than by a modifier — which is what lets a
     * frame be drawn, reshaped, moved and cut without leaving the tool:
     *
     *  - a corner handle  → reshape that corner,
     *  - the frame line   → move the whole frame,
     *  - inside a frame   → cut it in two along the drag,
     *  - bare page        → draw a new frame from the drag's rectangle.
     *
     * Corners are tested before edges because a corner lies on two edges and
     * reshaping is the commoner intent there; edges before the interior for the
     * same reason. Create and split commit on release; reshape and move apply
     * live and push ONE undo entry for the gesture.
     */
    type PanelMode =
      | { kind: 'create' }
      | { kind: 'split'; id: string }
      | { kind: 'vertex'; id: string; index: number; before: { x: number; y: number }[] }
      | { kind: 'move'; id: string; before: { x: number; y: number }[] };

    const [panelDrag, setPanelDrag] = createSignal<
      { from: { x: number; y: number }; to: { x: number; y: number }; mode: PanelMode } | null
    >(null);

    /** Grab radius in DOCUMENT px, so a handle stays the same size on screen
     *  however far you are zoomed in or out. */
    const panelGrab = () => PANEL_GRAB_PX / Math.max(viewportState.scale, 0.01);

    const startPanelDrag = (e: PointerEvent) => {
      const at = toDocRaw(e.clientX, e.clientY);
      const grab = panelGrab();
      const frames = engine.panelFrames();
      let mode: PanelMode | null = null;
      // Topmost first, matching panelAt: the frame you see on top is the one
      // you grab.
      for (let i = frames.length - 1; i >= 0 && !mode; i--) {
        const idx = nearestVertex(frames[i].outline, at, grab);
        if (idx >= 0) mode = { kind: 'vertex', id: frames[i].id, index: idx, before: frames[i].outline };
      }
      for (let i = frames.length - 1; i >= 0 && !mode; i--) {
        if (distanceToPolygonEdge(frames[i].outline, at) <= grab)
          mode = { kind: 'move', id: frames[i].id, before: frames[i].outline };
      }
      if (!mode) {
        const id = engine.panelAt(at);
        mode = id ? { kind: 'split', id } : { kind: 'create' };
      }
      setPanelDrag({ from: at, to: at, mode });
    };

    const movePanelDrag = (e: PointerEvent) => {
      const d = panelDrag();
      if (!d) return;
      const at = toDocRaw(e.clientX, e.clientY);
      setPanelDrag({ ...d, to: at });
      // Bind the mode once: a discriminated union narrows on a const, not on a
      // property read through the signal's value.
      const m = d.mode;
      if (m.kind === 'vertex') {
        engine.setPanelOutline(
          m.id,
          m.before.map((q, i) => (i === m.index ? { ...at } : { ...q })),
        );
      } else if (m.kind === 'move') {
        engine.setPanelOutline(m.id, translateOutline(m.before, at.x - d.from.x, at.y - d.from.y));
      }
      markDirty();
    };

    const endPanelDrag = () => {
      const d = panelDrag();
      setPanelDrag(null);
      if (!d) return;
      const moved = Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y);
      if (d.mode.kind === 'vertex' || d.mode.kind === 'move') {
        // A tap on a handle changed nothing, so there is nothing to undo — but
        // the live outline may still hold a sub-threshold nudge, so put the
        // original back rather than leaving it slightly off.
        if (moved < PANEL_MIN_DRAG) engine.setPanelOutline(d.mode.id, d.mode.before);
        else {
          const m = d.mode;
          const after =
            m.kind === 'vertex'
              ? m.before.map((q, i) => (i === m.index ? { ...d.to } : { ...q }))
              : translateOutline(m.before, d.to.x - d.from.x, d.to.y - d.from.y);
          engine.commitPanelOutline(m.id, m.before, after);
        }
      } else if (moved >= PANEL_MIN_DRAG) {
        if (d.mode.kind === 'split') engine.splitPanel(d.mode.id, d.from, d.to);
        else engine.createPanel(d.from, d.to);
      }
      markDirty();
    };

    // ── Shape tool on a vector layer: the shape becomes a vector object ──
    // (docs/pro-vector-roadmap.md). The drag previews the exact path on the
    // overlay; lifting adds it to the layer as one undo step. It stays
    // editable with the Pen afterwards (anchors, handles).
    let vecShapeDrag: {
      layerId: string;
      origin: Pt;
      last: Pt;
      constrain: boolean;
      fromCenter: boolean;
      shape: QuickShape | null;
      /** The Pencil (v0.244.0): the pointer's path so far, document px. */
      pts?: Pt[];
      /** Pen pressure at each of `pts` (v0.252.15); 0.5 for a mouse or finger. */
      press?: number[];
      /** The Blob Brush (v0.252.15): what it paints, baked at press. */
      blob?: BlobPaint;
      /** The Connector (v0.254.0): the shapes under the press and the pointer. */
      conn?: { from: ConnHit | null; to: ConnHit | null };
      /** Arc, Spiral, Rectangular Grid (v0.259.1): the subpaths so far. */
      extra?: Subpath[] | null;
    } | null = null;
    /** A shape a connector end is over: its index, and the attach point it is
     *  on when the pointer is near one (else the end is picked on release). */
    type ConnHit = { index: number; spec: PathSpec; precise: ConnectorEnd | null };
    /** The shape under `p` for a connector end (connectors themselves are
     *  not targets): one the pointer is inside or on, or whose attach point
     *  is within reach. */
    const connectorHit = (layerId: string, p: Pt, not = -1): ConnHit | null => {
      const paths = findLayerMeta(layerId)?.paths ?? [];
      const reach = 12 / viewportState.scale;
      const pickable = paths.map((sp, i) => (i === not || isConnector(sp) || sp.labelFor || sp.hidden || sp.locked ? { ...sp, subpaths: [] } : sp));
      // An attach point within reach wins: it is what the pointer aims at.
      let best: ConnHit | null = null;
      let bd = reach;
      pickable.forEach((sp, i) => {
        if (!sp.subpaths.length) return;
        const a = nearestAttach(sp, sp.id ?? '', p, bd);
        if (a) {
          bd = Math.hypot(a.p.x - p.x, a.p.y - p.y);
          best = { index: i, spec: paths[i], precise: a.end };
        }
      });
      if (best) return best;
      const i = hitTestSpecs(pickable, p, 6 / viewportState.scale);
      return i >= 0 ? { index: i, spec: paths[i], precise: null } : null;
    };
    /**
     * The connector a drag makes: each end on the shape it is over (the
     * attach point it is on, else the closest pair of attach points between
     * the two shapes, TraceDraw's rule), a free end where the pointer is.
     * `ids` gives the shapes ids for the links (null while previewing).
     */
    const connectorDraft = (d: NonNullable<typeof vecShapeDrag>, ids: ((h: ConnHit) => string | null) | null): PathSpec | null => {
      const A = d.conn?.from ?? null;
      const B = d.conn?.to ?? null;
      if (!A && !B && Math.hypot(d.last.x - d.origin.x, d.last.y - d.origin.y) * viewportState.scale < 4) return null;
      const idA = A ? (ids ? ids(A) : 'a') : null;
      const idB = B ? (ids ? ids(B) : 'b') : null;
      let ea = A && idA ? (A.precise ? { ...A.precise, id: idA } : null) : null;
      let eb = B && idB ? (B.precise ? { ...B.precise, id: idB } : null) : null;
      if (A && B && idA && idB && !ea && !eb) [ea, eb] = closestPair(A.spec, idA, B.spec, idB) ?? [null, null];
      if (A && idA && !ea) ea = nearestTo(A.spec, idA, eb && B ? endPoint(B.spec, eb)?.p ?? d.last : d.last);
      if (B && idB && !eb) eb = nearestTo(B.spec, idB, ea && A ? endPoint(A.spec, ea)?.p ?? d.origin : d.origin);
      const pa = A && ea ? endPoint(A.spec, ea) : null;
      const pb = B && eb ? endPoint(B.spec, eb) : null;
      const paths = findLayerMeta(d.layerId)?.paths ?? [];
      const own = new Set([A?.spec.id, B?.spec.id].filter((x): x is string => !!x));
      const route = toolState.connectorRoute;
      const p0 = pa?.p ?? d.origin;
      const p1 = pb?.p ?? d.last;
      // A new connector goes on top: it keeps off every connector's lanes.
      const lanes = route === 'elbow' ? lanesUnder(paths, p0, p1) : [];
      const sub = routeSubpath(route, p0, p1, pa?.n ?? null, pb?.n ?? null, { all: paths, own, radius: toolState.connectorRadius, lanes });
      const spec = vectorPathSpec(sub, false);
      if (spec.stroke && spec.stroke.kind !== 'plain' && !ids) spec.stroke = { ...spec.stroke, kind: 'plain', cap: 'round', join: 'round' };
      spec.connector = {
        route,
        ...(ea ? { from: ea } : {}),
        ...(eb ? { to: eb } : {}),
        ...(route === 'elbow' && toolState.connectorRadius > 0 ? { radius: toolState.connectorRadius } : {}),
      };
      return spec;
    };
    /** The path object a vector shape commits as: the Pen's vector style
     *  (Brush or Plain stroke), the Shape tool's Fill toggle. */
    const vectorShapeSpec = (shape: QuickShape): PathSpec => vectorPathSpec(shapeToSubpath(shape), shape.kind !== 'line');
    /** One subpath as a new vector object in the current style; `fillable`
     *  says whether the Fill toggle applies (not to a line or an open pencil
     *  stroke). */
    const vectorPathSpec = (subpath: Subpath, fillable: boolean): PathSpec => {
      const eb = effectiveBrush();
      const rgb = hexToRgb01(currentHex());
      const fill = fillForNewPath(vectorStyle, toolState.shapeFill && fillable, rgb, hexToRgb01(backgroundHex()), eb.opacity);
      return {
        subpaths: [subpath],
        stroke: strokeForNewPath(
          vectorStyle,
          { brushId: brushState.presetId, size: eb.size, opacity: eb.opacity, seed: Math.floor(Math.random() * 0x7fffffff), settings: eb },
          rgb,
        ),
        ...(fill ? { fill } : {}),
      };
    };
    /** The topmost shape whose outline (or glue point) is under `p` on the
     *  active vector layer, for an Alt-click glue point (v0.255.0); -1: none. */
    const glueTargetAt = (p: Pt, layerId = activeVector()?.id): number => {
      const paths = layerId ? findLayerMeta(layerId)?.paths ?? [] : [];
      const r = 8 / viewportState.scale;
      for (let i = paths.length - 1; i >= 0; i--) {
        const sp = paths[i];
        if (isConnector(sp) || sp.labelFor || sp.hidden || sp.locked) continue;
        if (toggleGlue(sp, p, r)) return i;
      }
      return -1;
    };
    const startVectorShapeDrag = (e: PointerEvent, layerId: string) => {
      if (!requireFeature('vector-shapes')) return;
      let origin = toDocRaw(e.clientX, e.clientY);
      if (toolState.shapeKind === 'connector') {
        const gi = e.altKey ? glueTargetAt(origin, layerId) : -1;
        if (gi >= 0) {
          // Alt-click (v0.255.0): a glue point on the outline under the
          // pointer, or off again on one the shape has. One undo step.
          const sp = findLayerMeta(layerId)!.paths![gi];
          const out = toggleGlue(structuredClone(unwrap(sp)), origin, 8 / viewportState.scale);
          if (out) {
            updatePathObject(layerId, gi, out);
            flashNotice((out.glue?.length ?? 0) > (sp.glue?.length ?? 0) ? 'Glue point added — connector ends can attach there' : 'Glue point removed', 2000);
            markDirty();
          }
          return;
        }
        // A connector: from the shape under the press (or a free point).
        const from = connectorHit(layerId, origin);
        vecShapeDrag = { layerId, origin, last: { ...origin }, constrain: false, fromCenter: false, shape: null, conn: { from, to: null } };
        markDirty();
        return;
      }
      if (isFreehandKind(toolState.shapeKind)) {
        // Freehand: no snapping; every point the pointer passes is kept, with
        // its pen pressure (a mouse or finger counts as an even 0.5).
        const eb = effectiveBrush();
        const blob = toolState.shapeKind === 'blob' ? { size: eb.size, color: hexToRgb01(currentHex()), opacity: eb.opacity } : undefined;
        vecShapeDrag = { layerId, origin, last: { ...origin }, constrain: false, fromCenter: false, shape: null, pts: [origin], press: [penPressure(e)], blob };
        markDirty();
        return;
      }
      if (smartOn(e)) {
        // Smart guides include the grid when grid snapping is on.
        snapTargets = buildSmartTargets();
        const r = snapPoint(snapTargets, origin, smartTol());
        origin = r.p;
        smartHint = r.hint;
      } else if (gridSnapOn()) {
        const n = snapToGridNode(origin);
        origin.x = n.x;
        origin.y = n.y;
      }
      vecShapeDrag = { layerId, origin, last: { ...origin }, constrain: e.shiftKey || touchConstrain, fromCenter: e.altKey, shape: null };
      markDirty();
    };
    const moveVectorShapeDrag = (e: PointerEvent) => {
      if (!vecShapeDrag) return;
      const pts = vecShapeDrag.pts;
      if (pts) {
        // Every coalesced sample: a fast stroke keeps its shape.
        const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        for (const ce of evs.length ? evs : [e]) {
          const p = toDocRaw(ce.clientX, ce.clientY);
          const q = pts[pts.length - 1];
          if (Math.hypot(p.x - q.x, p.y - q.y) * viewportState.scale >= 0.5) {
            pts.push(p);
            vecShapeDrag.press?.push(penPressure(ce));
          }
        }
        vecShapeDrag.last = pts[pts.length - 1];
        markDirty();
        return;
      }
      if (vecShapeDrag.conn) {
        const p = toDocRaw(e.clientX, e.clientY);
        vecShapeDrag.last = p;
        vecShapeDrag.conn.to = connectorHit(vecShapeDrag.layerId, p, vecShapeDrag.conn.from?.index ?? -1);
        markDirty();
        return;
      }
      let cur = toDocRaw(e.clientX, e.clientY);
      if (smartOn(e)) {
        snapTargets ??= buildSmartTargets();
        const r = snapPoint(snapTargets, cur, smartTol());
        cur = r.p;
        smartHint = r.hint;
      } else {
        smartHint = NO_HINT;
        if (gridSnapOn()) {
          const n = snapToGridNode(cur);
          cur.x = n.x;
          cur.y = n.y;
        }
      }
      vecShapeDrag.last = cur;
      vecShapeDrag.constrain = e.shiftKey || touchConstrain;
      vecShapeDrag.fromCenter = e.altKey;
      if (isExtraShapeKind(toolState.shapeKind)) {
        vecShapeDrag.extra = extraShapePaths(toolState.shapeKind as ExtraKind, vecShapeDrag.origin, cur, {
          constrain: vecShapeDrag.constrain,
          fromCenter: vecShapeDrag.fromCenter,
          spiralSegments: toolState.spiralSegments,
          spiralDecay: toolState.spiralDecay,
          gridCols: toolState.gridCols,
          gridRows: toolState.gridRows,
        });
        markDirty();
        return;
      }
      vecShapeDrag.shape = dragShape(toolState.shapeKind, vecShapeDrag.origin, cur, {
        constrain: vecShapeDrag.constrain,
        fromCenter: vecShapeDrag.fromCenter,
        sides: toolState.shapeSides,
        inner: toolState.shapeInner,
      });
      markDirty();
    };
    /** Arc, Spiral or Grid subpaths as one new object (never filled: the arc
     *  and spiral are open, and a grid's fill would hide its lines). */
    const extraShapeSpec = (sps: Subpath[]): PathSpec => ({ ...vectorPathSpec(sps[0], false), subpaths: sps });
    const endVectorShapeDrag = () => {
      const d = vecShapeDrag;
      vecShapeDrag = null;
      endSmart();
      if (d?.conn) {
        // The shapes get ids for the links (one they have, or a new one).
        const spec = connectorDraft(d, (h) => (h.spec.id ? h.spec.id : engine.linkShape(d.layerId, h.index)));
        if (spec) {
          addPathObject(d.layerId, spec);
          pushRecent(currentHex());
        }
        markDirty();
        return;
      }
      if (d?.pts) {
        // Fit the stroke to within the Pencil's smoothing (screen px → doc);
        // ends within 10 screen px close it.
        const scale = viewportState.scale;
        // A blob is always a swept line: it never closes into a ring.
        const sp = fitFreehand(d.pts, toolState.pencilSmooth / scale, { closeDist: d.blob ? 0 : 10 / scale });
        // Pen pressure → a width profile (v0.252.15); none when it was flat.
        const prof = sp && toolState.pencilPressure && d.press ? pressureProfile(d.pts, d.press, sp) : undefined;
        const widths = prof?.map((q) => ({ t: q.t, w: +pressureMul(q.p).toFixed(3) }));
        if (sp && d.blob) {
          commitBlob(d.layerId, sp, d.blob, widths);
        } else if (sp) {
          const spec = vectorPathSpec(sp, sp.closed);
          // A Plain stroke gets a width profile; a Brush stroke keeps the
          // pressure itself, for its brush's own dynamics (v0.253.0).
          if (widths && spec.stroke?.kind === 'plain') spec.stroke = { ...spec.stroke, widths };
          else if (prof && spec.stroke) spec.stroke = { ...spec.stroke, pressure: brushPressure(prof) };
          addWithSymmetry(d.layerId, spec);
          pushRecent(currentHex());
        }
        markDirty();
        return;
      }
      if (d?.extra?.length) {
        addWithSymmetry(d.layerId, extraShapeSpec(d.extra));
        pushRecent(currentHex());
      } else if (d?.shape) {
        addWithSymmetry(d.layerId, vectorShapeSpec(d.shape));
        pushRecent(currentHex());
      }
      markDirty();
    };
    /** The Blob Brush's stroke as a filled shape, merged with the same-colour
     *  shapes it overlaps (one undo step), or added on top. */
    const commitBlob = (layerId: string, line: Subpath, paint: BlobPaint, widths: WidthPoint[] | undefined) => {
      const shape = blobShape(line, paint, widths);
      if (!shape) return;
      const one = (sh: PathSpec) => {
        const meta = findLayerMeta(layerId);
        const m = meta?.paths ? blobMerge(meta.paths, meta.vectorTree, sh) : null;
        if (m) replacePathObjects(layerId, m.indices, [m.spec], 'front');
        else addPathObject(layerId, sh);
      };
      // Symmetry on (v0.264.0): each mirrored stroke merges too; one undo step.
      const maps = vectorSymmetryMaps();
      if (maps.length) engine.batchHistory(() => [shape, ...maps.map((m) => affinePathSpec(shape, m))].forEach(one));
      else one(shape);
      pushRecent(currentHex());
    };
    /**
     * Vector Symmetry (v0.264.0): with symmetry on in the Guides panel, the
     * maps that copy a new shape — mirrored across the axis, four ways, or
     * turned round the centre. The shape as drawn stays where it was put;
     * the copies are the other symmetry instances relative to it, so a
     * tilted radial gives the same set as a brush stroke does.
     */
    const vectorSymmetryMaps = (): Affine[] => {
      const tfs = strokeSymmetry();
      if (!tfs || tfs.length < 2) return [];
      const toA = (t: { m00: number; m01: number; m10: number; m11: number; cx: number; cy: number }): Affine => ({
        a: t.m00,
        b: t.m10,
        c: t.m01,
        d: t.m11,
        e: t.cx - t.m00 * t.cx - t.m01 * t.cy,
        f: t.cy - t.m10 * t.cx - t.m11 * t.cy,
      });
      const inv0 = invertAffine(toA(tfs[0]));
      if (!inv0) return [];
      return tfs.slice(1).map((t) => composeAffine(toA(t), inv0));
    };
    /** Add a new shape and, with symmetry on, its copies: one undo step. */
    const addWithSymmetry = (layerId: string, spec: PathSpec) => {
      const maps = vectorSymmetryMaps();
      if (!maps.length) return void addPathObject(layerId, spec);
      engine.batchHistory(() => {
        addPathObject(layerId, spec);
        for (const m of maps) addPathObject(layerId, affinePathSpec(spec, m));
      });
    };
    /** The vector shape being dragged, drawn exactly on the overlay. A brush
     *  stroke previews as a plain line of the brush's size (only the brush
     *  engine can draw the real one, on lift). */
    const drawVectorShapeDraft = (ctx: CanvasRenderingContext2D) => {
      const pts = vecShapeDrag?.pts;
      if (vecShapeDrag?.conn) {
        drawConnectorDraft(ctx, vecShapeDrag);
        return;
      }
      const extra = vecShapeDrag?.extra;
      if (!vecShapeDrag?.shape && !extra?.length && !(pts && pts.length > 1)) return;
      // The Pencil previews the raw stroke (the fit happens on release).
      const spec = pts
        ? vectorPathSpec({ closed: false, anchors: pts.map((p) => ({ x: p.x, y: p.y, kind: 'corner' as const })) }, false)
        : extra?.length
          ? extraShapeSpec(extra)
          : vectorShapeSpec(vecShapeDrag!.shape!);
      if (spec.stroke && spec.stroke.kind !== 'plain') spec.stroke = { ...spec.stroke, kind: 'plain', cap: 'round', join: 'round' };
      // The Blob Brush previews its fill colour at its width, with no fill.
      const bp = vecShapeDrag?.blob;
      if (bp && spec.stroke) {
        spec.stroke = { ...spec.stroke, kind: 'plain', size: bp.size, color: bp.color, opacity: bp.opacity, cap: 'round', join: 'round' };
        delete spec.fill;
      }
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      // The document → screen map of utils/coords.ts, as a canvas transform.
      ctx.translate(v.width / 2 + viewportState.offsetX, v.height / 2 + viewportState.offsetY);
      ctx.rotate(viewportState.rotation);
      ctx.scale(viewportState.scale * (viewportState.flipX ? -1 : 1), viewportState.scale * (viewportState.flipY ? -1 : 1));
      ctx.translate(-doc.width / 2, -doc.height / 2);
      // Symmetry on (v0.264.0): the copies preview too.
      drawVectorSpecs(ctx as unknown as VectorContext, [spec, ...vectorSymmetryMaps().map((m) => affinePathSpec(spec, m))]);
      ctx.restore();
    };

    /** The connector being dragged, and the attach points of the shapes its
     *  ends are over (diamonds; the one in use filled). */
    const drawConnectorDraft = (ctx: CanvasRenderingContext2D, d: NonNullable<typeof vecShapeDrag>) => {
      const v = viewSize();
      const doc = docSize();
      const spec = connectorDraft(d, null);
      ctx.save();
      ctx.translate(v.width / 2 + viewportState.offsetX, v.height / 2 + viewportState.offsetY);
      ctx.rotate(viewportState.rotation);
      ctx.scale(viewportState.scale * (viewportState.flipX ? -1 : 1), viewportState.scale * (viewportState.flipY ? -1 : 1));
      ctx.translate(-doc.width / 2, -doc.height / 2);
      if (spec) drawVectorSpecs(ctx as unknown as VectorContext, [spec]);
      ctx.restore();
      const used = new Set<string>();
      if (spec?.connector?.from) used.add(`a:${spec.connector.from.sub}:${spec.connector.from.seg}:${spec.connector.from.t}`);
      if (spec?.connector?.to) used.add(`b:${spec.connector.to.sub}:${spec.connector.to.seg}:${spec.connector.to.t}`);
      const marks = (h: ConnHit | null, tag: string) => {
        if (!h) return;
        for (const ap of attachPoints(h.spec, '')) {
          const q = documentToScreen(ap.p, viewportState, v, doc);
          const on = used.has(`${tag}:${ap.end.sub}:${ap.end.seg}:${ap.end.t}`);
          const r = on ? 6 : 4.5;
          ctx.beginPath();
          ctx.moveTo(q.x, q.y - r);
          ctx.lineTo(q.x + r, q.y);
          ctx.lineTo(q.x, q.y + r);
          ctx.lineTo(q.x - r, q.y);
          ctx.closePath();
          // A glue point the user added (v0.255.0) shows amber.
          ctx.fillStyle = on ? '#2f7bf6' : ap.glue ? '#f2a33a' : 'rgba(255, 255, 255, 0.9)';
          ctx.fill();
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = '#2f7bf6';
          ctx.stroke();
        }
      };
      marks(d.conn?.from ?? null, 'a');
      marks(d.conn?.to ?? null, 'b');
    };

    // ── Select Shape tool (A): pick, move and delete objects on a vector layer ──
    // (docs/pro-vector-roadmap.md). Selection lives in vector-selection-store;
    // a move previews through previewPathObject and commits ONE undo step for
    // every moved object (beginPathEdit / commitPathEdit).
    /** A drag on selected shapes. `copy` (Alt held at press): on release the
     *  originals go back and moved copies are added instead, one undo step. */
    let vselMove: { layerId: string; from: Pt; base: { index: number; spec: PathSpec }[]; moved: boolean; copy?: boolean; last?: Pt; box?: Box | null } | null = null;
    /** A marquee dragged from empty canvas: picks every object it touches
     *  (Shift adds them to what was selected). */
    let vselMarquee: { layerId: string; from: Pt; to: Pt; base: number[]; shift: boolean } | null = null;
    /** Lasso (v0.259.1): the loop drawn so far; shapes it takes are selected live. */
    let vselLasso: { layerId: string; pts: Pt[]; base: number[]; shift: boolean } | null = null;
    /** Smooth, Path Eraser and Join (v0.259.1): the drag in document space and
     *  its brush radius in screen px. */
    let vselBrush: { layerId: string; mode: 'smooth' | 'erase' | 'join'; pts: Pt[]; r: number } | null = null;
    /** Rotate / Scale / Reflect (v0.259.1): the reference point a click set,
     *  for the selection it was set on (`key`); else the selection's centre. */
    let vselOrigin: { layerId: string; key: string; p: Pt } | null = null;
    /** A scale / rotate drag on the selection's handles. */
    let vselXform: {
      layerId: string;
      handle: VselHandle;
      box: Box;
      start: Pt;
      base: { index: number; spec: PathSpec }[];
      moved: boolean;
      /** Rotating (v0.241.10): the turn so far, and the edges it can line up. */
      angle?: number;
      rot?: { own: Edge[]; targets: Edge[] };
      /** The map the drag shows now (for Transform Again). */
      map?: Affine;
      /** Rotate / Scale / Reflect tools (v0.259.1): which, and about where. */
      tool?: 'rotate' | 'scale' | 'reflect';
      origin?: Pt;
    } | null = null;
    /** Distort (v0.261.0): a drag on one lattice point of the selection's
     *  envelope. `env` is what the drag shows now. */
    let vselDistort: {
      layerId: string;
      pt: number;
      start: Pt;
      env0: EnvelopeEffect;
      env: EnvelopeEffect;
      base: { index: number; spec: PathSpec }[];
      moved: boolean;
    } | null = null;
    /** Puppet Warp (v0.263.0): a drag on one pin of the selection's warp
     *  (`added`: the press put the pin there). */
    let vselPuppet: {
      layerId: string;
      pin: number;
      start: Pt;
      from: Pt;
      w0: PuppetEffect;
      w: PuppetEffect;
      base: { index: number; spec: PathSpec }[];
      moved: boolean;
      added: boolean;
    } | null = null;
    /** The picked pin, for Remove pin and Delete (for that selection only). */
    const [puppetPick, setPuppetPick] = createSignal<{ layerId: string; key: string; pin: number } | null>(null);
    /** Transform Again (Ctrl+D, v0.252.11): the last transform of the selection. */
    let againStep: AgainStep | null = null;
    const rememberMap = (map: Affine, base: { spec: PathSpec }[], copy: boolean): void => {
      const box = geometryBox(base.map((b) => b.spec));
      againStep = box && !isIdentityMap(map) ? { kind: 'map', map, box, copy } : againStep;
    };
    /**
     * The selected objects as the current move / scale / rotate drag shows
     * them. The store copy of the layer is updated only when the drag ends
     * (a store update per pointermove would be far too slow), so the outlines
     * and the handle box read this while a drag is live, or they would stay
     * behind until release.
     */
    let vselLive: Map<number, PathSpec> | null = null;
    const livePath = (v: { paths: PathSpec[] }, i: number): PathSpec => vselLive?.get(i) ?? v.paths[i];

    // ── Smart guides (v0.230.0) ─────────────────────────────────────────────
    /** What the current drag snaps to: built on its first move (a click costs
     *  nothing), dropped when it ends. */
    let snapTargets: SnapTargets | null = null;
    /** What the current drag lined up with (drawn by the overlay). */
    let smartHint: SnapHint = NO_HINT;
    const SMART_SNAP_PX = 6;
    const smartTol = () => SMART_SNAP_PX / viewportState.scale;
    /** Snapping for this pointer move: on, and Ctrl/⌘ not held (it suspends). */
    const smartOn = (e: { ctrlKey: boolean; metaKey: boolean }) =>
      uiState.smartGuides && !e.ctrlKey && !e.metaKey &&
      // A shape that shows moved is edited in a space of its own, where nothing
      // else lines up: no snapping to places that cannot be seen.
      (toolState.tool !== 'vselect' || vselSpace().rest);
    const endSmart = () => {
      snapTargets = null;
      smartHint = NO_HINT;
    };
    /**
     * Everything a drag can line up with: the shapes on visible vector layers
     * (their boxes and anchors) except `skip` (what the drag moves: indices
     * on layer `skipLayer`; `keepAnchors` keeps those shapes' anchors, minus
     * one, for point editing), text boxes, artboards, the document,
     * axis-aligned guides when guide snapping is on, and the grid when grid
     * snapping is on.
     */
    const buildSmartTargets = (
      skipLayer?: string,
      skip?: ReadonlySet<number>,
      keepAnchors?: { index: number; sub: number; anchor: number },
      /** A text object being dragged (v0.241.10): not a target for itself. */
      skipText?: { layerId: string; index: number },
    ): SnapTargets => {
      const boxes: Box[] = [];
      const anchors: { x: number; y: number }[] = [];
      const walk = (ls: readonly LayerMeta[]) => {
        for (const l of ls) {
          if (!l.visible) continue;
          if (l.children) walk(l.children);
          // Where the shapes show, if an animation moves them or their layer.
          const on = l.paths ? editSpace(l.id, 'layer') : null;
          (l.paths ? shownPaths({ id: l.id, paths: l.paths, tree: l.vectorTree }) : []).forEach((own, i) => {
            const spec = on ? respace(own, on, REST_SPACE) : own;
            const skipped = l.id === skipLayer && skip?.has(i);
            if (skipped && keepAnchors?.index !== i) return;
            if (!skipped) {
              const b = geometryBox([spec]);
              if (b) boxes.push(b);
            }
            spec.subpaths.forEach((sp, si) =>
              sp.anchors.forEach((a, ai) => {
                if (skipped && si === keepAnchors!.sub && ai === keepAnchors!.anchor) return;
                anchors.push({ x: a.x, y: a.y });
              }),
            );
          });
          for (const [ti, t] of (l.texts ?? []).entries()) {
            if (skipText && skipText.layerId === l.id && skipText.index === ti) continue;
            const q = textObjectQuad(t);
            if (!q) continue;
            const xs = q.corners.map((c) => c.x);
            const ys = q.corners.map((c) => c.y);
            const x0 = Math.min(...xs);
            const y0 = Math.min(...ys);
            boxes.push({ x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 });
          }
        }
      };
      walk(documentState.layers);
      for (const b of artboardList()) boxes.push(b);
      const ds = docSize();
      boxes.push({ x: 0, y: 0, width: ds.width, height: ds.height });
      const guides: ({ x: number } | { y: number })[] = [];
      if (guideSnapOn()) {
        for (const g of guidesState.lines) {
          if (Math.abs(Math.sin(g.angle)) < 1e-6) guides.push({ y: g.y });
          else if (Math.abs(Math.cos(g.angle)) < 1e-6) guides.push({ x: g.x });
        }
      }
      const gs = guidesState.grid;
      const grid = gridSnapOn() ? Math.max(1, gs.size / Math.max(1, gs.subdivisions)) : 0;
      return buildSnapTargets({ boxes, anchors, guides, grid });
    };
    /** How near (radians) a turn must come to an edge's direction to snap. */
    const ROT_SNAP = (2 * Math.PI) / 180;
    /**
     * What a rotation can line up with (v0.241.10): the straight edges of the
     * shapes on visible vector layers it is not turning, and the document's
     * horizontal and vertical — drawn, when matched, through the selection.
     */
    const rotationTargets = (skipLayer: string, skip: ReadonlySet<number>, box: Box): Edge[] => {
      const specs: PathSpec[] = [];
      const walk = (ls: readonly LayerMeta[]) => {
        for (const l of ls) {
          if (!l.visible) continue;
          if (l.children) walk(l.children);
          (l.paths ?? []).forEach((spec, i) => {
            if (!(l.id === skipLayer && skip.has(i)) && !spec.hidden) specs.push(spec);
          });
        }
      };
      walk(documentState.layers);
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const r = Math.max(box.width, box.height) * 0.75 + 20;
      return [
        ...straightEdges(specs),
        { angle: 0, a: { x: cx - r, y: cy }, b: { x: cx + r, y: cy } },
        { angle: Math.PI / 2, a: { x: cx, y: cy - r }, b: { x: cx, y: cy + r } },
      ];
    };
    /** Dragging one point of the object being point-edited. */
    /** A point being dragged while editing points; `refs` when several
     *  selected anchors move together (v0.243.0). */
    let vselNodeDrag: { layerId: string; index: number; hit: NodeHit; base: PathSpec; preview: PathSpec | null; refs?: AnchorRef[] } | null = null;
    /** A box being dragged round anchors while editing points (v0.243.0). */
    let vselAnchorBox: { layerId: string; index: number; from: Pt; to: Pt; base: AnchorRef[]; shift: boolean; moved: boolean } | null = null;
    /** Cut mode's drag (v0.243.0): the points of the drag (document px), and
     *  whether it went far enough to be a Knife cut rather than a Scissors click. */
    let vselCut: { layerId: string; pts: Pt[]; down: Pt; far: boolean; straight: boolean } | null = null;
    /** The selected anchors that exist in `spec` (an undo can remove some). */
    const liveAnchors = (spec: PathSpec): AnchorRef[] =>
      selectedAnchors().filter((r) => !!spec.subpaths[r.subIdx]?.anchors[r.anchorIdx]);
    /** Width mode's layer when it is on for the active one, or null. */
    const activeWidth = (): { id: string; paths: PathSpec[]; tree?: VectorNode[] } | null => {
      if (toolState.tool !== 'vselect') return null;
      const v = activeVector();
      return v && widthModeLayer() === v.id ? v : null;
    };
    /** The shapes Width mode works on: the selection, or every shape, with a
     *  plain stroke (indexes on the active layer). */
    const widthTargets = (v: { id: string; paths: PathSpec[] }): number[] => {
      const sel = selectedNow();
      const pool = sel.length ? sel : v.paths.map((_, i) => i);
      return pool.filter((i) => {
        const s = v.paths[i]?.stroke;
        return !!s && s.kind === 'plain' && s.size > 0 && !v.paths[i].hidden;
      });
    };
    /** Width points of a stroke as screen spots: on the path, and the two ends
     *  of its width there. */
    const widthMarkers = (spec: PathSpec) => {
      const s = spec.stroke!;
      const ws = cleanWidths(s.widths) ?? [];
      const out: { k: number; t: number; sub: number; on: Pt; ends: [Pt, Pt] }[] = [];
      spec.subpaths.forEach((_, si) => {
        ws.forEach((wp, k) => {
          const at = pointAlong(spec, si, wp.t);
          if (!at) return;
          const h = (s.size / 2) * wp.w;
          out.push({ k, t: wp.t, sub: si, on: at.point, ends: [{ x: at.point.x + at.normal.x * h, y: at.point.y + at.normal.y * h }, { x: at.point.x - at.normal.x * h, y: at.point.y - at.normal.y * h }] });
        });
      });
      return out;
    };
    /** A Width-mode drag: one width point of one stroke. */
    let vselWidthDrag: { layerId: string; index: number; base: PathSpec; t: number; on: Pt; preview: PathSpec | null } | null = null;
    /** Cut mode's layer when it is on for the active one, or null. */
    const activeCut = (): { id: string; paths: PathSpec[]; tree?: VectorNode[] } | null => {
      if (toolState.tool !== 'vselect') return null;
      const v = activeVector();
      return v && cutModeLayer() === v.id ? v : null;
    };
    /** The last plain click (no Shift, no drag), to spot a double-click on a
     *  shape (point editing). */
    let vselLastTap: { t: number; at: Pt; hit: number } | null = null;
    /** The second press of a double-click: point editing starts on release,
     *  unless the press turns into a drag (a quick click-then-drag moves). */
    let vselDblPending: { layerId: string; index: number } | null = null;
    const VSEL_DBLCLICK_MS = 400;
    /** A drag while aiming a gradient: one of its ends, or a new aim from
     *  `from` (a press off the handles). */
    let vselGradDrag: { layerId: string; index: number; which: 'start' | 'end' | 'new' | 'point'; from: Pt; base: PathSpec; preview: PathSpec | null; point?: number } | null = null;
    /** The object whose gradient is being aimed on the active layer, or null. */
    const activeGradTarget = (): { id: string; index: number; spec: PathSpec } | null => {
      const g = gradientEditTarget();
      const v = activeVector();
      if (!g || !v || g.layerId !== v.id || g.index >= v.paths.length) return null;
      const f = v.paths[g.index].fill;
      if (!f?.gradient && !hasField(f)) return null;
      return { id: v.id, index: g.index, spec: v.paths[g.index] };
    };
    // ── Shape Builder (Shift+M): drag across the pieces the selected shapes'
    // outlines make to merge them; Alt to delete them. ──
    /** The pieces of the current selection, cached by the specs' CONTENT: the
     *  store updates objects in place (reconcile), so the same object can hold
     *  new geometry after an edit, and an identity check kept stale pieces. */
    let sbCache: { key: string; faces: ShapeFace[] } | null = null;
    let sbHover = -1;
    let sbDrag: { layerId: string; picked: Set<number>; remove: boolean } | null = null;
    /** Shape Builder's layer, selection and pieces, or null when it is off. */
    const activeBuilder = (): { id: string; sel: number[]; specs: PathSpec[]; faces: ShapeFace[] } | null => {
      if (toolState.tool !== 'vselect') return null;
      const v = activeVector();
      const sel = selectedNow();
      if (!v || shapeBuilderLayer() !== v.id || sel.length < 2) return null;
      const specs = sel.map((i) => v.paths[i]);
      const key = JSON.stringify(specs.map((sp) => sp.subpaths));
      if (!sbCache || sbCache.key !== key) {
        const plain = specs.map((sp) => JSON.parse(JSON.stringify(sp)) as PathSpec);
        const f = shapeFaces(plain);
        sbCache = { key, faces: f.failed || f.tooMany ? [] : f.faces };
      }
      return { id: v.id, sel, specs, faces: sbCache.faces };
    };
    /** The piece under `p` (the last match, if pieces nest), or -1. */
    const sbFaceAt = (faces: readonly ShapeFace[], p: Pt): number => {
      let best = -1;
      for (let k = 0; k < faces.length; k++) if (pointInRegion(faces[k].region, p.x, p.y)) best = k;
      return best;
    };
    /** The object being point-edited on the active layer, or null. */
    const activeNodeTarget = (): { id: string; index: number; spec: PathSpec } | null => {
      const n = nodeEditTarget();
      const v = activeVector();
      if (!n || !v || n.layerId !== v.id || n.index >= v.paths.length) return null;
      return { id: v.id, index: n.index, spec: v.paths[n.index] };
    };
    /** Handle grab radius and knob distance, in screen px. */
    const VSEL_HANDLE_PX = 8;
    // ── Live corners (v0.247.0; engine/vector/live-corners.ts) ──
    /** How far into a sharp corner its widget sits, screen px. */
    const CORNER_WIDGET_PX = 16;
    /** Each roundable corner of `spec` with its widget's place (doc px). */
    const cornerWidgets = (spec: PathSpec) => {
      const out: { subIdx: number; anchorIdx: number; info: CornerInfo; at: Pt; r: number }[] = [];
      const min = CORNER_WIDGET_PX / viewportState.scale;
      spec.subpaths.forEach((sp, si) => sp.anchors.forEach((a, ai) => {
        const info = cornerInfo(sp, ai);
        if (!info) return;
        const r = a.radius ?? 0;
        const d = Math.max(min, centreDistance(r, info.alpha));
        out.push({ subIdx: si, anchorIdx: ai, info, at: { x: a.x + info.inward.x * d, y: a.y + info.inward.y * d }, r });
      }));
      return out;
    };
    /** A corner-widget drag: the corners it sets, from where it was grabbed. */
    let vselCornerDrag: {
      layerId: string;
      index: number;
      base: PathSpec;
      refs: AnchorRef[];
      anchor: Pt;
      info: CornerInfo;
      /** Centre distance at the press, and the pointer's distance then. */
      d0: number;
      p0: number;
      preview: PathSpec | null;
    } | null = null;
    const VSEL_KNOB_PX = 26;
    /** Is `p` on one of the selection's handles? */
    const overVselHandle = (p: Pt): boolean => {
      const box = vselBox();
      return !!box && !!handleAt(box, vselSpace().to(p), VSEL_HANDLE_PX / viewportState.scale, VSEL_KNOB_PX / viewportState.scale);
    };
    /** Is `p` on a shape of the active vector layer? (Alt there duplicates.) */
    const overVselShape = (p: Pt): boolean => {
      const v = activeVector();
      return !!v && hitTestSpecs(shownPaths(v), vselSpace(true).to(p), 6 / viewportState.scale) >= 0;
    };
    /** The selected objects' box, or null. */
    const vselBox = (): Box | null => {
      const v = activeVector();
      const sel = selectedNow();
      return v && sel.length ? geometryBox(sel.map((i) => livePath(v, i))) : null;
    };
    /** The active vector layer's id and objects, or null. */
    const activeVector = (): { id: string; paths: PathSpec[]; tree?: VectorNode[] } | null => {
      const id = documentState.activeLayerId;
      const m = id ? findLayerMeta(id) : null;
      return id && m?.paths ? { id, paths: m.paths, tree: m.vectorTree } : null;
    };
    /** Indices grown to what selects as one: whole symbol copies, then whole
     *  groups (a click on any shape of a group takes the group). */
    const selectableUnits = (v: { id: string; paths: PathSpec[]; tree?: VectorNode[] }, indices: readonly number[]): number[] => {
      // Shapes in a locked or hidden group are not picked on the canvas.
      const off = unpickable(v);
      // Editing a symbol (v0.241.9): only its copy's parts, one at a time.
      const se = symbolEditScope(v.id);
      if (se) return indices.filter((i) => v.paths[i]?.symbol?.instance === se.instance && !off.has(v.paths[i]?.id ?? ''));
      const units = expandToUnits(v.tree, v.paths, expandToInstances(v.paths, indices.filter((i) => !off.has(v.paths[i]?.id ?? ''))), isolationScope(v.id));
      return units.filter((i) => !off.has(v.paths[i]?.id ?? ''));
    };
    /** Group Select (v0.259.1): the selection a plain click on `hit` makes.
     *  First the shape alone; clicked again while it is the selection, the
     *  smallest group holding it; again, that group's parent, and so on. */
    const groupSelectNext = (v: { id: string; paths: PathSpec[]; tree?: VectorNode[] }, before: readonly number[], hit: number): number[] => {
      const off = unpickable(v);
      if (off.has(v.paths[hit]?.id ?? '')) return [...before];
      if (!before.includes(hit)) return [hit];
      const grown = groupAbove(v.tree, v.paths, before);
      return grown ? grown.filter((i) => !off.has(v.paths[i]?.id ?? '')) : [...before];
    };
    /** Rotate / Scale / Reflect: the reference point a click set for this
     *  selection, or the centre of its box. */
    const transformOrigin = (layerId: string, sel: readonly number[], box: Box): Pt =>
      vselOrigin && vselOrigin.layerId === layerId && vselOrigin.key === sel.join(',')
        ? vselOrigin.p
        : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    /**
     * Distort (v0.261.0): the lattice the selection shows. The selected
     * shapes' shared envelope (all with the same one, or one group), else a
     * new flat one over their undistorted box in the toolbar's mode, not
     * stored until a point is dragged.
     */
    const distortLattice = (): { layerId: string; sel: number[]; env: EnvelopeEffect; stored: boolean } | null => {
      const v = activeVector();
      const sel = v ? selectedNow() : [];
      if (!v || !sel.length) return null;
      if (vselDistort && vselDistort.layerId === v.id) return { layerId: v.id, sel, env: vselDistort.env, stored: true };
      const specs = sel.map((i) => livePath(v, i));
      const envs = specs.map((sp) => envelopeOf(sp));
      const first = envs[0];
      const same = (e: EnvelopeEffect | null) =>
        !!e && !!first && (e === first || (!!first.group && e.group === first.group) || JSON.stringify([e.frame, e.pts, e.mode]) === JSON.stringify([first.frame, first.pts, first.mode]));
      if (first && envs.every(same)) return { layerId: v.id, sel, env: first, stored: true };
      const box = geometryBox(specs.map(withoutEnvelope));
      if (!box) return null;
      const frame = boxFrame({ x: box.x, y: box.y, w: box.width, h: box.height });
      return { layerId: v.id, sel, env: flatEnvelope(frame, toolState.distortMode, toolState.distortRows, toolState.distortCols), stored: false };
    };
    /**
     * Puppet Warp (v0.263.0): the warp the selection shows. The selected
     * shapes' shared warp (all the same, or one group), else a new one with
     * no pins, not stored until a pin is put.
     */
    const puppetTarget = (): { layerId: string; sel: number[]; w: PuppetEffect; stored: boolean } | null => {
      const v = activeVector();
      const sel = v ? selectedNow() : [];
      if (!v || !sel.length) return null;
      if (vselPuppet && vselPuppet.layerId === v.id) return { layerId: v.id, sel, w: vselPuppet.w, stored: true };
      const ws = sel.map((i) => storedPuppet(livePath(v, i)));
      const first = ws[0];
      const same = (w: PuppetEffect | null) =>
        !!w && !!first && (w === first || (!!first.group && w.group === first.group) || JSON.stringify([w.frame, w.pins, w.stretch]) === JSON.stringify([first.frame, first.pins, first.stretch]));
      if (first && ws.every(same)) return { layerId: v.id, sel, w: first, stored: true };
      return { layerId: v.id, sel, w: newPuppet(), stored: false };
    };
    /** The picked pin of `t`'s warp, or -1. */
    const pickedPin = (t: { layerId: string; sel: number[]; w: PuppetEffect }): number => {
      const pk = puppetPick();
      return pk && pk.layerId === t.layerId && pk.key === t.sel.join(',') && pk.pin < t.w.pins.length ? pk.pin : -1;
    };
    /** The selection's warp replaced by `next` (one undo step). */
    const setSelectionPuppet = (t: { sel: number[] }, next: PuppetEffect | null): boolean =>
      editVSelectionAt(t.sel, (spec) => (next ? withPuppet(spec, next) : storedPuppet(spec) ? withoutPuppet(spec) : spec));
    const unpickable = (v: { tree?: VectorNode[]; paths: PathSpec[] }): Set<string> => {
      const out = lockedShapeIds(v.tree);
      for (const id of clipInfo(v.tree)?.hiddenIds ?? []) out.add(id);
      for (const p of v.paths) if ((p.hidden || p.locked) && p.id) out.add(p.id); // single shapes (v0.239.7)
      return out;
    };
    /**
     * Redefine Symbol from the copy made of `sel` on layer `layerId`: every
     * other copy is rebuilt from it, and the library's master follows. Path ▾
     * ▸ Redefine Symbol, and leaving symbol-editing mode (v0.241.9, which
     * passes the copy's parts and `fromEdit`).
     */
    const redefineFrom = (layerId: string, sel: number[], fromEdit = false): void => {
      const paths = findLayerMeta(layerId)?.paths;
      const v = paths ? { id: layerId, paths } : null;
      if (!v || !soleInstance(v.paths, sel)) {
        if (!fromEdit) flashNotice('Select one symbol instance (all of it) to redefine from', 2400);
        return;
      }
      const layers = allVectorLayers();
      const changed = redefineSymbol(layers, v.paths, sel);
      const master = instanceMaster(v.paths, sel);
      if (!changed || !master) return void flashNotice('That instance is squashed flat — it cannot redefine the symbol', 2400);
      if ([...changed.keys()].some((li) => findLayerMeta(layers[li].id)?.locked)) return void flashNotice('A layer with copies is locked', 2400);
      endNodeEdit();
      endGradientEdit();
      const src = v.paths[sel[0]].symbol!;
      const lib = symbolEntries(engine.symbolLibrary(), layers).map(({ instances: _n, ...d }) => d);
      batchHistory(() => {
        for (const [li, ps] of changed) setPathObjects(layers[li].id, ps);
        // The library's master follows too, so Place makes the new version.
        engine.setSymbolLibrary(upsertSymbol(lib, { id: src.id, name: lib.find((d) => d.id === src.id)?.name ?? src.name, master }), 'Redefine Symbol');
      });
      if (!fromEdit) setVectorSelection(v.id, sel);
      const copies = new Set<string>();
      for (const ps of changed.values()) for (const p of ps) if (p.symbol?.id === src.id && p.symbol.instance !== src.instance) copies.add(p.symbol.instance);
      const n = copies.size;
      flashNotice(n ? `${src.name}: updated ${n} cop${n === 1 ? 'y' : 'ies'}` : `${src.name} updated — Place makes the new version`, 2000);
      markDirty();
    };
    /**
     * Symbol-editing mode (v0.241.9): what the copy looked like on the way in;
     * on the way out, if it changed, every other copy is redefined from it.
     */
    let symbolEntry: { layerId: string; instance: string; json: string } | null = null;
    const copyParts = (layerId: string, instance: string): number[] =>
      (findLayerMeta(layerId)?.paths ?? []).flatMap((p, i) => (p.symbol?.instance === instance ? [i] : []));
    const copyJson = (layerId: string, parts: number[]): string => {
      const paths = findLayerMeta(layerId)?.paths ?? [];
      return JSON.stringify(parts.map((i) => paths[i]));
    };
    createEffect(
      on(vectorIsolation, (iso) => {
        const was = symbolEntry;
        if (was && (!iso?.symbol || iso.symbol.instance !== was.instance || iso.layerId !== was.layerId)) {
          symbolEntry = null;
          const parts = copyParts(was.layerId, was.instance);
          if (!parts.length) flashNotice('The symbol copy was deleted — the other copies stay as they were', 2600);
          else if (copyJson(was.layerId, parts) !== was.json) untrack(() => redefineFrom(was.layerId, parts, true));
        }
        if (iso?.symbol && !symbolEntry) {
          const parts = copyParts(iso.layerId, iso.symbol.instance);
          symbolEntry = { layerId: iso.layerId, instance: iso.symbol.instance, json: copyJson(iso.layerId, parts) };
        }
      }),
    );
    /** Every vector layer in the document (nested ones too), id and objects. */
    const allVectorLayers = (): { id: string; paths: PathSpec[] }[] => {
      const out: { id: string; paths: PathSpec[] }[] = [];
      const walk = (ls: readonly LayerMeta[]) => {
        for (const l of ls) {
          if (l.paths) out.push({ id: l.id, paths: l.paths });
          if (l.children) walk(l.children);
        }
      };
      walk(documentState.layers);
      return out;
    };
    /** Blend tool (v0.262.0): the first shape tapped, waiting for the second. */
    let blendPick: { layerId: string; id: string } | null = null;
    const selectedNow = (): number[] => {
      const v = activeVector();
      return v ? liveVectorSelection(v.id, v.paths.length) : [];
    };
    /** Blend (v0.262.0): the blend group the selection is in, with its ends. */
    const selectedBlend = () => {
      const v = activeVector();
      if (!v?.tree) return null;
      const sel = new Set(selectedNow().map((i) => v.paths[i]?.id).filter(Boolean));
      if (!sel.size) return null;
      for (const g of listGroups(v.tree)) {
        const options = blendOf(g.group);
        if (!options || !g.ids.some((id) => sel.has(id))) continue;
        const byId = new Map(v.paths.map((p) => [p.id, p]));
        const ends = g.ids.map((id) => byId.get(id)).filter((p): p is PathSpec => !!p && !p.blendStep && p.id !== options.spine);
        const steps = g.ids.filter((id) => byId.get(id)?.blendStep).length;
        return { group: g.group, options, ids: g.ids, ends, steps, spine: options.spine ? byId.get(options.spine) : undefined };
      }
      return null;
    };
    /** Repeat (v0.264.0): the repeat group the selection is in (the
     *  innermost one holding a selected shape). */
    const selectedRepeat = () => {
      const v = activeVector();
      if (!v?.tree) return null;
      const sel = new Set(selectedNow().map((i) => v.paths[i]?.id).filter(Boolean));
      if (!sel.size) return null;
      let best: { group: VectorGroupInfo; options: RepeatOptions; ids: string[]; depth: number } | null = null;
      for (const g of listGroups(v.tree)) {
        const options = repeatOf(g.group);
        if (!options || !g.ids.some((id) => sel.has(id))) continue;
        if (!best || g.depth > best.depth) best = { group: g.group, options, ids: g.ids, depth: g.depth };
      }
      if (!best) return null;
      const byId = new Map(v.paths.map((p) => [p.id, p]));
      const copies = best.ids.filter((id) => byId.get(id)?.repeatCopy?.repeat === best!.group.id).length;
      return { ...best, copies, sources: best.ids.length - copies };
    };
    /** Live Paint (v0.269.0): the Live Paint group the selection is in. */
    const selectedLivePaint = () => {
      const v = activeVector();
      if (!v?.tree) return null;
      const sel = new Set(selectedNow().map((i) => v.paths[i]?.id).filter(Boolean));
      let best: { group: VectorGroupInfo; gap: number; ids: string[]; depth: number } | null = null;
      const last = lpLast();
      for (const g of listGroups(v.tree)) {
        const o = livePaintOf(g.group);
        if (!o) continue;
        // With nothing selected, the bucket's options follow the group it
        // last painted.
        const hit = sel.size ? g.ids.some((id) => sel.has(id)) : toolState.vselectMode === 'livepaint' && last?.layer === v.id && last.group === g.group.id;
        if (!hit) continue;
        if (!best || g.depth > best.depth) best = { group: g.group, gap: o.gap, ids: g.ids, depth: g.depth };
      }
      return best;
    };
    /**
     * What the Live Paint Bucket would colour at `p`: an area of a Live Paint
     * group, or an area the selection's lines (or, with nothing selected,
     * the layer's ungrouped shapes) enclose, which a tap first makes a Live
     * Paint group of. Null when no lines enclose `p`.
     */
    const livePaintTarget = (v: { paths: PathSpec[]; tree?: VectorNode[] }, p: Pt, scope: string | null): { group?: string; make?: number[]; face: LiveFace } | null => {
      const hit = livePaintAt(v.tree, v.paths, p.x, p.y);
      if (hit) return { group: hit.group, face: hit.face };
      const made = (q: PathSpec | undefined) => !q || !!q.blendStep || !!q.repeatCopy || !!q.livePaintFace || !!q.solidFace || !!q.hidden || !!q.locked;
      let cand = selectedNow().filter((i) => !made(v.paths[i]));
      if (!cand.length && !scope) {
        const top = new Set((v.tree ?? v.paths.map((q) => ({ kind: 'shape' as const, id: q.id ?? '' }))).flatMap((n) => (n.kind === 'shape' ? [n.id] : [])));
        cand = v.paths.flatMap((q, i) => (q.id && top.has(q.id) && !made(q) ? [i] : []));
      }
      if (!cand.length) return null;
      const faces = liveFaces(cand.map((i) => v.paths[i]), DEFAULT_LIVE_PAINT.gap);
      const f = faces && faceAt(faces, p.x, p.y);
      return f ? { make: cand, face: f } : null;
    };
    /** The same at a point of the canvas, where shapes may be moving: a painted
     *  group is looked at where it shows, other shapes among the selection. */
    const livePaintAtCanvas = (v: { id: string; paths: PathSpec[]; tree?: VectorNode[] }, p: Pt, scope: string | null) => {
      for (const g of [...listGroups(v.tree)].reverse()) {
        if (!livePaintOf(g.group)) continue;
        const i = v.paths.findIndex((q) => !!q.id && g.ids.includes(q.id) && !!q.livePaintFace);
        const space = editSpace(v.id, i < 0 ? 'layer' : i);
        if (space.rest) continue;
        const pt = space.to(p);
        const t = livePaintTarget(v, pt, scope);
        if (t?.group === g.group.id) return { t, pt, space };
      }
      const space = vselSpace();
      const pt = space.to(p);
      const t = livePaintTarget(v, pt, scope);
      return t ? { t, pt, space } : null;
    };
    /** The area under the pointer with the Live Paint Bucket, for its highlight. */
    let lpHover: LiveFace | null = null;
    let lpHoverSpace: EditSpace | null = null;
    /** The Live Paint group the bucket last painted (its options show in the bar). */
    const [lpLast, setLpLast] = createSignal<{ layer: string; group: string } | null>(null);
    // ── Perspective Grid (v0.270.0, engine/vector/perspective-grid.ts) ──
    /** The grid in document px (the Guides panel's vanishing points and the
     *  grid origin), or why there is none. */
    const perspGrid = (): { cam: Camera; kind: number } | { why: string } => {
      const g = guidesState.perspective;
      if (g.curved) return { why: 'The Perspective Grid needs straight perspective: turn Fish-eye off in Guides' };
      const k = g.points.length;
      if (k < 1 || k > 3) return { why: 'The Perspective Grid works with 1, 2 or 3 vanishing points: pick 1P, 2P or 3P' };
      const { width: dw, height: dh } = docSize();
      const o = perspectiveOrigin();
      const cam = gridCamera(
        g.points.map((q) => ({ x: q.x * dw, y: q.y * dh })),
        { x: o.x * dw, y: o.y * dh },
      );
      return cam ? { cam, kind: k } : { why: 'The grid origin sits on a vanishing point: drag it away' };
    };
    /** The grid's handles in document px: each vanishing point and the origin. */
    const perspHandles = (): { kind: 'vp' | 'origin'; index: number; p: Pt }[] => {
      const { width: dw, height: dh } = docSize();
      const o = perspectiveOrigin();
      return [
        ...guidesState.perspective.points.map((q, index) => ({ kind: 'vp' as const, index, p: { x: q.x * dw, y: q.y * dh } })),
        { kind: 'origin' as const, index: -1, p: { x: o.x * dw, y: o.y * dh } },
      ];
    };
    /** A made shape (blend step, repeat copy, Live Paint area): not moved on its own. */
    const madeShape = (q: PathSpec | undefined) => !q || !!q.blendStep || !!q.repeatCopy || !!q.livePaintFace || !!q.solidFace || !!q.locked || !!q.hidden;
    /** The selected shapes' shared plane, when they all sit on one. */
    const planeOfSpecs = (specs: readonly PathSpec[]): { env: EnvelopeEffect; mark: PlaneMark } | null => {
      let first: { env: EnvelopeEffect; mark: PlaneMark } | null = null;
      for (const sp of specs) {
        const env = envelopeOf(sp);
        const mark = onPlane(env);
        if (!env || !mark) return null;
        if (!first) first = { env, mark };
        else if (JSON.stringify(env.pts) !== JSON.stringify(first.env.pts) || JSON.stringify(env.frame) !== JSON.stringify(first.env.frame)) return null;
      }
      return first;
    };
    /** `indices` put on `axis` where they show, as one piece (one envelope). */
    const attachSpecs = (paths: readonly PathSpec[], indices: number[], cam: Camera, axis: PlaneAxis): Map<number, PathSpec> | null => {
      const flat = indices.map((i) => withoutEnvelope(structuredClone(unwrap(paths[i]))));
      const box = geometryBox(flat);
      if (!box) return null;
      const group = indices.length > 1 ? (crypto.randomUUID?.() ?? `env-${Math.random().toString(36).slice(2, 10)}`) : undefined;
      const env = placeOnPlane(cam, axis, { x: box.x, y: box.y, w: box.width, h: box.height }, 0, group);
      if (!env) return null;
      return new Map(indices.map((i, k) => [i, withEnvelope(flat[k], env)]));
    };
    /** The Perspective tool's drag: a grid handle, shapes sliding on their
     *  plane, or a rectangle being drawn on the active plane. */
    let vselPersp:
      | { kind: 'handle'; layerId: string; which: { kind: 'vp' | 'origin'; index: number }; start: Pt; moved: boolean }
      | { kind: 'slide'; layerId: string; base: { index: number; spec: PathSpec }[]; env: EnvelopeEffect; mark: PlaneMark; start: Pt; moved: boolean; attached: boolean }
      | { kind: 'rect'; layerId: string; cam: Camera; axis: PlaneAxis; start: Pt; cur: Pt; moved: boolean }
      | null = null;
    // ── 3D Extrude / Revolve (v0.271.0, engine/vector/solid3d.ts) ──
    /** The innermost solid holding `ids` (any of them) on layer `v`. */
    const solidHolding = (v: { tree?: VectorNode[]; paths: PathSpec[] }, ids: ReadonlySet<string>): { group: VectorGroupInfo; o: SolidOptions; ids: string[] } | null => {
      let best: { group: VectorGroupInfo; o: SolidOptions; ids: string[]; depth: number } | null = null;
      for (const g of listGroups(v.tree)) {
        const o = solidOf(g.group);
        if (!o || !g.ids.some((id) => ids.has(id))) continue;
        if (!best || g.depth > best.depth) best = { group: g.group, o, ids: g.ids, depth: g.depth };
      }
      return best;
    };
    /** The solid the selection is in. */
    const selectedSolid = () => {
      const v = activeVector();
      if (!v?.tree) return null;
      return solidHolding(v, new Set(selectedNow().map((i) => v.paths[i]?.id).filter((id): id is string => !!id)));
    };
    /** The profile shapes of solid `groupId` on layer `v`. */
    const solidSources = (v: { tree?: VectorNode[]; paths: PathSpec[] }, groupId: string): PathSpec[] => {
      const find = (ns: readonly VectorNode[]): Extract<VectorNode, { kind: 'group' }> | null => {
        for (const n of ns) {
          if (n.kind !== 'group') continue;
          if (n.group.id === groupId) return n;
          const d = find(n.children);
          if (d) return d;
        }
        return null;
      };
      const g = v.tree ? find(v.tree) : null;
      if (!g) return [];
      const byId = new Map(v.paths.filter((p) => p.id).map((p) => [p.id!, p]));
      return profileIdsOf(g, byId).map((id) => byId.get(id)!);
    };
    /** The 3D tool's drag: turning a solid (previewed, one undo step on release). */
    let vselSolid: { layerId: string; group: string; o: SolidOptions; view: { rx: number; ry: number; rz: number }; start: Pt; moved: boolean; preview: PathSpec[] | null } | null = null;
    /** The index of the source a repeat copy was made from (its id ends
     *  `~r<instance>~<source>`), or `i` itself for any other shape. */
    const repeatSourceOf = (v: { paths: readonly PathSpec[]; tree?: readonly VectorNode[] }, i: number): number => {
      const byId = new Map(v.paths.map((q, k) => [q.id, k]));
      // A copy of a copy (a repeat inside a repeat) goes back to the first source.
      for (let hop = 0; hop < 8; hop++) {
        const p = v.paths[i];
        const gid = p?.repeatCopy?.repeat;
        const m = gid && p.id ? /~r\d+~(\d+)$/.exec(p.id) : null;
        const g = m ? listGroups(v.tree).find((x) => x.group.id === gid) : undefined;
        if (!m || !g) return i;
        const sources = g.ids.filter((id) => v.paths[byId.get(id) ?? -1]?.repeatCopy?.repeat !== gid);
        const k = byId.get(sources[+m[1]] ?? '');
        if (k === undefined) return i;
        i = k;
      }
      return i;
    };
    // ── Shapes that are moving (animation): picked and dragged where they
    //    show, edited where they were drawn (shape-pose-view.ts) ──
    const vselSpace = (layerOnly = false): EditSpace => {
      const id = documentState.activeLayerId ?? '';
      if (layerOnly || vselMarquee || vselLasso || vselCut || vselBrush) return editSpace(id, 'layer');
      // One shape's points, gradient or width: that shape's, whatever is selected.
      return editSpace(id, vselWidthDrag?.index ?? activeNodeTarget()?.index ?? activeGradTarget()?.index ?? 'selection');
    };
    /** Where the shapes' own marks go, also while a box or a cut is dragged. */
    const vselMarkSpace = (): EditSpace => {
      const id = documentState.activeLayerId ?? '';
      if (activeWidth()) return editSpace(id, 'layer'); // each stroke maps itself
      return editSpace(id, activeNodeTarget()?.index ?? activeGradTarget()?.index ?? 'selection');
    };
    /** Draw marks made for shapes as drawn where those shapes show. */
    const drawShown = (ctx: CanvasRenderingContext2D, space: EditSpace, draw: () => void) => {
      const v = viewSize();
      drawInSpace(ctx, space, (q) => screenToDocument(q, viewportState, v, docSize()), (q) => documentToScreen(q, viewportState, v, docSize()), draw);
    };
    /** The pointer among the selected shapes, as they were drawn. */
    const vselAt = (e: PointerEvent): Pt => vselSpace().to(toDocRaw(e.clientX, e.clientY));
    /** The pointer on the layer, whose shapes show as `shownPaths` has them. */
    const vselLayerAt = (e: PointerEvent): Pt => vselSpace(true).to(toDocRaw(e.clientX, e.clientY));
    const startVSelect = (e: PointerEvent) => {
      const v = activeVector();
      if (!v) {
        flashNotice('Select shape works on a vector layer — pick one, or make one with the vector button in Layers', 3200);
        return;
      }
      const at = vselAt(e);
      const locked = !!findLayerMeta(v.id)?.locked;
      // Width mode (v0.248.0): a press on a plain stroke, or on one of its
      // width points, sets the width there; Alt+click removes a point.
      if (activeWidth()) {
        if (locked) return void flashNotice('Layer is locked', 2000);
        const tol = VSEL_HANDLE_PX / viewportState.scale;
        const targets = widthTargets(v);
        // Each stroke as it was drawn, and the press where it meets that one.
        const on = vselLayerAt(e);
        const spaces = new Map(targets.map((i) => [i, shapeInLayer(v.id, i)]));
        // A width point (its dot or either end of its width line).
        for (const i of [...targets].reverse()) {
          const at = spaces.get(i)!.to(on);
          const spec = JSON.parse(JSON.stringify(v.paths[i])) as PathSpec;
          const m = widthMarkers(spec).find((q) => [q.on, ...q.ends].some((p) => Math.hypot(p.x - at.x, p.y - at.y) <= tol));
          if (!m) continue;
          if (e.altKey) {
            updatePathObject(v.id, i, { ...spec, stroke: removeWidthPoint(spec.stroke!, m.k) });
            markDirty();
            return;
          }
          beginPathEdit(v.id);
          vselWidthDrag = { layerId: v.id, index: i, base: spec, t: m.t, on: m.on, preview: null };
          markDirty();
          return;
        }
        // On a stroke: a new width point there.
        let best: { i: number; spot: NonNullable<ReturnType<typeof locateOnStroke>> } | null = null;
        for (const i of targets) {
          const spec = v.paths[i];
          const spot = locateOnStroke(spec, spaces.get(i)!.to(on));
          if (!spot) continue;
          const reach = (spec.stroke!.size / 2) * widthAt(cleanWidths(spec.stroke!.widths) ?? [], spot.t) + tol;
          if (spot.dist <= reach && (!best || spot.dist < best.spot.dist)) best = { i, spot };
        }
        if (!best) {
          const brush = v.paths.some((p) => p.stroke && p.stroke.kind !== 'plain');
          flashNotice(brush ? 'Width works on plain strokes — set the stroke to Plain to shape its width' : 'Width: drag on a stroke to make it wider or thinner there · Alt+click a width point to remove it · Esc to finish', 3000);
          return;
        }
        const spec = JSON.parse(JSON.stringify(v.paths[best.i])) as PathSpec;
        beginPathEdit(v.id);
        vselWidthDrag = { layerId: v.id, index: best.i, base: spec, t: best.spot.t, on: best.spot.point, preview: null };
        markDirty();
        return;
      }
      // Cut mode (v0.243.0): every press starts a cut — a click is Scissors,
      // a drag is the Knife (Alt: a straight cut). Release does the cutting.
      if (activeCut()) {
        if (locked) return void flashNotice('Layer is locked', 2000);
        vselCut = { layerId: v.id, pts: [vselLayerAt(e)], down: { x: e.clientX, y: e.clientY }, far: false, straight: e.altKey };
        markDirty();
        return;
      }
      // Shape Builder: every press collects pieces; release merges or deletes them.
      const sb = activeBuilder();
      if (sb && !locked) {
        const f = sbFaceAt(sb.faces, at);
        sbDrag = { layerId: sb.id, picked: new Set(f >= 0 ? [f] : []), remove: e.altKey };
        markDirty();
        return;
      }
      // Aiming a gradient: every press is a gradient drag — on an end to move
      // it, anywhere else to draw a new aim (Illustrator's Gradient tool).
      const gt = activeGradTarget();
      // A freeform gradient or mesh (v0.268.0): a press on a colour point
      // picks it and drags it; on a freeform shape's empty part it adds a
      // point in the current colour; anywhere else it drops the pick.
      const gf = gt && !locked ? gt.spec.fill?.field : undefined;
      if (gt && gf) {
        const r = (e.pointerType === 'touch' ? 22 : VSEL_HANDLE_PX) / viewportState.scale;
        const hit = fieldPointAt(gf, at, r);
        const base = JSON.parse(JSON.stringify(gt.spec)) as PathSpec;
        if (hit >= 0) {
          pickFieldPoint(gt.spec, hit);
          beginPathEdit(gt.id);
          vselGradDrag = { layerId: gt.id, index: gt.index, which: 'point', from: at, base, preview: null, point: hit };
        } else if (gf.kind === 'freeform' && hitTestSpecs([gt.spec], at, 2 / viewportState.scale) === 0) {
          const added = addFreeformPoint(base, at, hexToRgb01(currentHex()));
          beginPathEdit(gt.id);
          previewPathObject(gt.id, gt.index, added.spec);
          commitPathEdit(gt.id, gt.index);
          setFieldPointIndex(added.index);
        } else setFieldPointIndex(-1);
        markDirty();
        return;
      }
      if (gt && !locked) {
        const ends = gradientHandles(gt.spec.fill!.gradient!);
        const r = VSEL_HANDLE_PX / viewportState.scale;
        const near = (p: Pt) => Math.hypot(at.x - p.x, at.y - p.y) < r;
        const which = near(ends.end) ? 'end' : near(ends.start) ? 'start' : 'new';
        beginPathEdit(gt.id);
        vselGradDrag = { layerId: gt.id, index: gt.index, which, from: at, base: JSON.parse(JSON.stringify(gt.spec)) as PathSpec, preview: null };
        markDirty();
        return;
      }
      // The vector toolbox's Select modes (v0.259.1).
      const mode = toolState.vselectMode;
      if (mode === 'lasso') {
        const before = selectedNow();
        if (!e.shiftKey) setVectorSelection(v.id, []);
        vselLasso = { layerId: v.id, pts: [vselLayerAt(e)], base: before, shift: e.shiftKey };
        markDirty();
        return;
      }
      if (mode === 'smooth' || mode === 'erase' || mode === 'join') {
        if (locked) return void flashNotice('Layer is locked', 2000);
        const touch = e.pointerType === 'touch';
        const r = mode === 'smooth' ? (touch ? 22 : 14) : mode === 'erase' ? (touch ? 12 : 6) : touch ? 22 : 12;
        vselBrush = { layerId: v.id, mode, pts: [vselLayerAt(e)], r };
        markDirty();
        return;
      }
      if (mode === '3d') {
        // 3D (v0.271.0): drag a solid to turn it; tap a flat shape to make it
        // a solid (Extrude or Revolve, the options bar's pick).
        if (locked) return void flashNotice('Layer is locked', 2000);
        const hit = hitTestSpecs(shownPaths(v), vselLayerAt(e), (e.pointerType === 'touch' ? 10 : 6) / viewportState.scale);
        const hid = hit >= 0 ? v.paths[hit]?.id : undefined;
        const solid = hid ? solidHolding(v, new Set([hid])) : selectedSolid();
        if (solid && (hid || selectedSolid())) {
          setVectorSelection(v.id, v.paths.flatMap((p, i) => (p.id && solid.ids.includes(p.id) ? [i] : [])));
          vselSolid = { layerId: v.id, group: solid.group.id, o: solid.o, view: { rx: solid.o.rx, ry: solid.o.ry, rz: solid.o.rz }, start: at, moved: false, preview: null };
          markDirty();
          return;
        }
        if (hit >= 0 && !madeShape(v.paths[hit])) {
          const units = expandToUnits(v.tree, v.paths, [hit], isolationScope(v.id)).filter((i) => !madeShape(v.paths[i]));
          const members = solidOp(v.id, { kind: 'make', indices: units, scope: isolationScope(v.id), options: { kind: toolState.solidKind } });
          if (members) {
            setVectorSelection(v.id, members);
            flashNotice(`${toolState.solidKind === 'revolve' ? 'Revolved' : 'Extruded'} — drag it to turn it; the options bar sets depth, light and more`, 2800);
          }
          markDirty();
          return;
        }
        flashNotice('3D: tap a shape to extrude (or revolve) it, then drag the solid to turn it', 2800);
        return;
      }
      if (mode === 'perspective') {
        // Perspective Grid (v0.270.0): a grid handle moves the grid; a shape
        // goes on the active plane (if it is not on one) and slides along
        // its plane; empty canvas draws a rectangle on the active plane.
        const g = perspGrid();
        if ('why' in g) return void flashNotice(g.why, 3200);
        const touch = e.pointerType === 'touch';
        const hr = ((touch ? 22 : 10) + 4) / viewportState.scale;
        let hb: { kind: 'vp' | 'origin'; index: number } | null = null;
        let hd = Infinity;
        for (const h of perspHandles()) {
          const dd = Math.hypot(h.p.x - at.x, h.p.y - at.y);
          if (dd <= hr && dd < hd) {
            hd = dd;
            hb = { kind: h.kind, index: h.index };
          }
        }
        if (hb) {
          vselPersp = { kind: 'handle', layerId: v.id, which: hb, start: at, moved: false };
          markDirty();
          return;
        }
        if (locked) return void flashNotice('Layer is locked', 2000);
        const hit = hitTestSpecs(shownPaths(v), vselLayerAt(e), (touch ? 10 : 6) / viewportState.scale);
        if (hit >= 0 && !madeShape(v.paths[hit])) {
          const units = expandToUnits(v.tree, v.paths, [hit], isolationScope(v.id)).filter((i) => !madeShape(v.paths[i]));
          if (!units.length) return;
          setVectorSelection(v.id, units);
          beginPathEdit(v.id);
          const cur = units.map((i) => structuredClone(unwrap(v.paths[i])) as PathSpec);
          const on = planeOfSpecs(cur);
          if (on) {
            vselPersp = { kind: 'slide', layerId: v.id, base: units.map((index, k) => ({ index, spec: cur[k] })), env: on.env, mark: on.mark, start: at, moved: false, attached: false };
            markDirty();
            return;
          }
          const put = attachSpecs(v.paths, units, g.cam, toolState.perspectivePlane);
          const env = put && envelopeOf(put.values().next().value as PathSpec);
          const mark = onPlane(env);
          if (!put || !env || !mark) {
            cancelPathEdit(v.id);
            flashNotice(`It cannot go on the ${planeName(toolState.perspectivePlane, g.kind)} plane there: it is past the plane's horizon. Pick another plane, or move it first`, 3600);
            markDirty();
            return;
          }
          vselLive = put;
          previewPathObjects(v.id, put);
          vselPersp = { kind: 'slide', layerId: v.id, base: units.map((index) => ({ index, spec: put.get(index)! })), env, mark, start: at, moved: false, attached: true };
          markDirty();
          return;
        }
        if (!requireFeature('vector-shapes')) return;
        setVectorSelection(v.id, []);
        vselPersp = { kind: 'rect', layerId: v.id, cam: g.cam, axis: toolState.perspectivePlane, start: at, cur: at, moved: false };
        markDirty();
        return;
      }
      if (mode === 'livepaint') {
        // Live Paint Bucket (v0.269.0): tap an area between lines to colour
        // it; Alt (or the Clear switch) takes the colour out.
        if (locked) return void flashNotice('Layer is locked', 2000);
        const scope = isolationScope(v.id);
        const found = livePaintAtCanvas(v, toDocRaw(e.clientX, e.clientY), scope);
        const t = found?.t;
        lpHover = null;
        if (!t) {
          flashNotice('Live Paint: tap inside an area that lines close in (the Gap setting closes small openings)', 3000);
          markDirty();
          return;
        }
        const clear = e.altKey || livePaintClear();
        const members = livePaintOp(v.id, {
          kind: 'paint',
          group: t.group,
          make: t.make ? { indices: t.make, scope } : undefined,
          pt: found.pt,
          fill: clear ? null : { color: hexToRgb01(currentHex()), opacity: 1 },
        });
        if (members) {
          // The group it painted (the new one, when it made one).
          const made = activeVector();
          const gid = t.group ?? listGroups(made?.tree).find((g) => livePaintOf(g.group) && t.make!.every((i) => g.ids.includes(v.paths[i]?.id ?? '')))?.group.id;
          if (gid) setLpLast({ layer: v.id, group: gid });
          if (t.make) flashNotice(`Made a Live Paint group of ${t.make.length} shape${t.make.length === 1 ? '' : 's'}`, 2200);
        } else if (clear) flashNotice('That area has no colour to take out', 1800);
        markDirty();
        return;
      }
      if (mode === 'blend') {
        // Blend tool (v0.262.0): tap one shape, then another — they blend.
        if (locked) return void flashNotice('Layer is locked', 2000);
        const hit = hitTestSpecs(shownPaths(v), vselLayerAt(e), (e.pointerType === 'touch' ? 10 : 6) / viewportState.scale);
        const spec = hit >= 0 ? v.paths[hit] : undefined;
        if (!spec?.id || spec.blendStep) {
          blendPick = null;
          flashNotice('Blend: tap one shape, then the shape to blend it to', 2400);
          markDirty();
          return;
        }
        const first = blendPick && blendPick.layerId === v.id ? v.paths.findIndex((p) => p.id === blendPick!.id) : -1;
        if (first < 0 || first === hit) {
          blendPick = { layerId: v.id, id: spec.id };
          setVectorSelection(v.id, [hit]);
          flashNotice('Now tap the shape to blend to', 2000);
          markDirty();
          return;
        }
        blendPick = null;
        setVectorSelection(v.id, [first, hit]);
        vectorSelectionActions()?.makeBlend();
        return;
      }
      if (mode === 'puppet') {
        // Puppet Warp (v0.263.0): a press on a pin drags it (Alt removes
        // it); a press on a selected shape puts a pin there and drags it;
        // anywhere else selects as Select Shape does.
        const t = puppetTarget();
        if (t && !locked) {
          const r = (VSEL_HANDLE_PX * (e.pointerType === 'touch' ? 2 : 1.25)) / viewportState.scale;
          const pins = pinsOnPage(t.w);
          let best = -1;
          let bd = Infinity;
          pins.forEach((p, k) => {
            const dd = Math.hypot(p.at.x - at.x, p.at.y - at.y);
            if (dd <= r && dd < bd) {
              bd = dd;
              best = k;
            }
          });
          const key = t.sel.join(',');
          if (best >= 0 && e.altKey) {
            setSelectionPuppet(t, removePuppetPin(t.w, best));
            setPuppetPick(null);
            return;
          }
          let w0 = t.w;
          let pin = best;
          let added = false;
          if (pin < 0 && t.sel.some((i) => hitTestSpecs([livePath(v, i)], at, 6 / viewportState.scale) >= 0)) {
            const grown = addPuppetPin(t.w, at);
            if (!grown) {
              flashNotice(`Puppet Warp: ${MAX_PINS} pins at most`, 2400);
              return;
            }
            w0 = grown;
            pin = grown.pins.length - 1;
            added = true;
          }
          if (pin >= 0) {
            beginPathEdit(v.id);
            const group = w0.group ?? (t.sel.length > 1 ? (crypto.randomUUID?.() ?? `pup-${Math.random().toString(36).slice(2, 10)}`) : undefined);
            w0 = { ...w0, ...(group ? { group } : {}), frame: { ...w0.frame }, pins: w0.pins.map((q) => ({ ...q })) };
            const base = t.sel.map((index) => ({ index, spec: structuredClone(unwrap(v.paths[index])) as PathSpec }));
            vselPuppet = { layerId: v.id, pin, start: at, from: pinsOnPage(w0)[pin].at, w0, w: w0, base, moved: false, added };
            setPuppetPick({ layerId: v.id, key, pin });
            if (added) {
              vselLive = new Map(base.map((b) => [b.index, withPuppet(b.spec, w0)]));
              previewPathObjects(v.id, vselLive);
            }
            markDirty();
            return;
          }
        } else if (!t && hitTestSpecs(shownPaths(v), vselLayerAt(e), 6 / viewportState.scale) < 0) {
          flashNotice('Puppet Warp: select shapes first, then tap on them to add pins', 2600);
        }
      }
      if (mode === 'distort') {
        // Distort (v0.261.0): a press on a lattice point bends the selection;
        // anywhere else selects as Select Shape does.
        const t = distortLattice();
        if (t && !locked) {
          const r = (VSEL_HANDLE_PX * (e.pointerType === 'touch' ? 2 : 1.25)) / viewportState.scale;
          let best = -1;
          let bd = Infinity;
          t.env.pts.forEach((p, k) => {
            const dd = Math.hypot(p.x - at.x, p.y - at.y);
            if (dd <= r && dd < bd) {
              bd = dd;
              best = k;
            }
          });
          if (best >= 0) {
            beginPathEdit(v.id);
            const group = t.env.group ?? (t.sel.length > 1 ? (crypto.randomUUID?.() ?? `env-${Math.random().toString(36).slice(2, 10)}`) : undefined);
            const env0: EnvelopeEffect = { ...t.env, ...(group ? { group } : {}), pts: t.env.pts.map((p) => ({ x: p.x, y: p.y })), frame: { ...t.env.frame } };
            vselDistort = {
              layerId: v.id,
              pt: best,
              start: at,
              env0,
              env: env0,
              base: t.sel.map((index) => ({ index, spec: structuredClone(unwrap(v.paths[index])) })),
              moved: false,
            };
            markDirty();
            return;
          }
        } else if (!t && hitTestSpecs(shownPaths(v), vselLayerAt(e), 6 / viewportState.scale) < 0) {
          flashNotice('Distort: select shapes first, then drag a point of the grid over them', 2600);
        }
      }
      if (mode === 'rotate' || mode === 'scale' || mode === 'reflect') {
        const sel = selectedNow();
        if (!sel.length) {
          flashNotice(`${mode === 'rotate' ? 'Rotate' : mode === 'scale' ? 'Scale' : 'Reflect'}: select shapes first (Select or Lasso), then drag here`, 2600);
          return;
        }
        if (locked) return void flashNotice('Layer is locked', 2000);
        const box = vselBox();
        if (!box) return;
        beginPathEdit(v.id);
        vselXform = {
          layerId: v.id,
          handle: 'rot',
          box,
          start: at,
          base: sel.map((index) => ({ index, spec: structuredClone(unwrap(v.paths[index])) })),
          moved: false,
          tool: mode,
          origin: transformOrigin(v.id, sel, box),
        };
        return;
      }
      if (mode === 'typepath') {
        const hit = hitTestSpecs(shownPaths(v), vselLayerAt(e), 6 / viewportState.scale);
        if (hit < 0 || isConnector(v.paths[hit])) {
          flashNotice('Type on a path: click the outline of a shape or a line to put text along it', 2600);
          return;
        }
        setVectorSelection(v.id, [hit]);
        vectorSelectionActions()?.typeOnPath();
        markDirty();
        return;
      }
      // Point editing: the object's anchors and handle tips come first.
      // Ctrl/⌘ on an anchor deletes it, Alt converts it corner ⇄ smooth, Alt
      // on the outline adds one (the Pen's keys; on a tablet, the Pen's edit
      // mode picker does the same with a plain tap). A press elsewhere on the
      // object still moves it; anywhere else ends point editing.
      const nt = activeNodeTarget();
      if (nt && !locked) {
        const r = VSEL_HANDLE_PX / viewportState.scale;
        const spec = JSON.parse(JSON.stringify(nt.spec)) as PathSpec; // a store proxy: plain copy
        const node = nodeAt(spec, at, r);
        if (node && node.target === 'anchor' && (e.metaKey || e.ctrlKey || toolState.penEditMode === 'delete')) {
          const next = deleteNode(spec, node.subIdx, node.anchorIdx);
          if (next !== spec) {
            updatePathObject(nt.id, nt.index, next);
            setSelectedAnchors([]); // the indexes moved
          } else flashNotice('A path keeps at least two points', 2400);
          markDirty();
          return;
        }
        if (node && node.target === 'anchor' && (e.altKey || toolState.penEditMode === 'convert')) {
          updatePathObject(nt.id, nt.index, convertNode(spec, node.subIdx, node.anchorIdx));
          markDirty();
          return;
        }
        // Points select (v0.243.0): Shift+click adds or drops one; a plain
        // press on an unselected point selects just it. Dragging a selected
        // point moves every selected one.
        if (node && node.target === 'anchor' && e.shiftKey) {
          setSelectedAnchors(nextAnchorSelection(liveAnchors(spec), [{ subIdx: node.subIdx, anchorIdx: node.anchorIdx }], true));
          markDirty();
          return;
        }
        // A corner widget (live corners): drag it into the corner to round it.
        if (!node) {
          const w = cornerWidgets(spec).find((c) => Math.hypot(c.at.x - at.x, c.at.y - at.y) <= r);
          if (w) {
            if (!requireFeature('vector-path-ops')) return;
            const a = spec.subpaths[w.subIdx].anchors[w.anchorIdx];
            const sel = liveAnchors(spec);
            const mine = sel.some((q) => q.subIdx === w.subIdx && q.anchorIdx === w.anchorIdx);
            // Its selected points round together; otherwise just this corner.
            const refs = mine && sel.length > 1 ? sel : [{ subIdx: w.subIdx, anchorIdx: w.anchorIdx }];
            const p0 = (at.x - a.x) * w.info.inward.x + (at.y - a.y) * w.info.inward.y;
            beginPathEdit(nt.id);
            vselCornerDrag = { layerId: nt.id, index: nt.index, base: spec, refs, anchor: { x: a.x, y: a.y }, info: w.info, d0: centreDistance(w.r, w.info.alpha), p0, preview: null };
            markDirty();
            return;
          }
        }
        if (node) {
          let refs: AnchorRef[] | undefined;
          if (node.target === 'anchor') {
            const cur = liveAnchors(spec);
            const mine = cur.some((q) => q.subIdx === node.subIdx && q.anchorIdx === node.anchorIdx);
            if (!mine) setSelectedAnchors([{ subIdx: node.subIdx, anchorIdx: node.anchorIdx }]);
            else if (cur.length > 1) refs = cur;
          }
          beginPathEdit(nt.id);
          vselNodeDrag = { layerId: nt.id, index: nt.index, hit: node, base: spec, preview: null, refs };
          markDirty();
          return;
        }
        if (e.altKey || toolState.penEditMode === 'insert') {
          const added = insertNode(spec, at, r);
          if (added) {
            updatePathObject(nt.id, nt.index, added);
            setSelectedAnchors([]); // the indexes moved
            markDirty();
            return;
          }
        }
        // Off every shape: a drag boxes points; a click (no drag) ends point
        // editing on release, as a click on nothing always has. A press on
        // another shape still selects it (below).
        if (hitTestSpecs(shownPaths(v), vselLayerAt(e), 6 / viewportState.scale) < 0) {
          vselAnchorBox = { layerId: nt.id, index: nt.index, from: at, to: at, base: liveAnchors(spec), shift: e.shiftKey, moved: false };
          markDirty();
          return;
        }
      }
      // A few screen pixels of slack, so a hairline is still easy to click.
      // Shapes in a locked or hidden group let the click through.
      const off = unpickable(v);
      // A repeat's copy (v0.264.0) stands for its source: pick that instead.
      const hit = repeatSourceOf(v, off.size ? hitTestSpecs(shownPaths(v).map((p) => (off.has(p.id ?? '') ? { ...p, subpaths: [] } : p)), vselLayerAt(e), 6 / viewportState.scale) : hitTestSpecs(shownPaths(v), vselLayerAt(e), 6 / viewportState.scale));
      // Isolation: a click on a shape outside the group leaves it.
      const iso = isolationScope(v.id);
      if (iso && hit >= 0 && !inScope(v.tree, v.paths[hit]?.id ?? '', iso)) exitIsolation();
      // Editing a symbol: a click on any other shape leaves (and redefines).
      const se = symbolEditScope(v.id);
      if (se && hit >= 0 && v.paths[hit]?.symbol?.instance !== se.instance) exitIsolation();
      // A double-click on a shape edits its points (Illustrator's way in).
      // Spotted here, before the scale handles that sit on the shape's edges
      // claim the press; it takes effect on release if the press did not drag.
      const last = vselLastTap;
      vselLastTap = e.shiftKey ? null : { t: e.timeStamp, at, hit };
      vselDblPending =
        hit >= 0 &&
        !locked &&
        !e.shiftKey &&
        hit !== nt?.index &&
        // Direct Select: one click is enough (v0.259.1).
        (toolState.vselectMode === 'direct' ||
          (!!last &&
            last.hit === hit &&
            e.timeStamp - last.t < VSEL_DBLCLICK_MS &&
            // A finger lands less exactly than a mouse (v0.259.1: 8 → 24 px).
            Math.hypot(at.x - last.at.x, at.y - last.at.y) * viewportState.scale < (e.pointerType === 'touch' ? 24 : 8)))
          ? { layerId: v.id, index: hit }
          : null;
      if (vselDblPending) vselLastTap = null;
      // The selection's handles: scale from a corner or an edge, or rotate
      // from the knob. Hidden while its points are being edited.
      const box = nt || mode === 'distort' ? null : vselBox();
      if (box && !locked) {
        const handle = handleAt(box, at, VSEL_HANDLE_PX / viewportState.scale, VSEL_KNOB_PX / viewportState.scale);
        if (handle) {
          beginPathEdit(v.id);
          vselXform = {
            layerId: v.id,
            handle,
            box,
            start: at,
            base: selectedNow().map((index) => ({ index, spec: structuredClone(unwrap(v.paths[index])) })),
            moved: false,
          };
          return;
        }
      }
      if (nt && hit !== nt.index) endNodeEdit();
      const before = selectedNow();
      // A symbol instance selects as one: a click on any part takes them all,
      // and a Shift-click that drops a part drops the whole instance.
      const toggled = nextSelection(before, hit, e.shiftKey);
      const parts = hit >= 0 ? selectableUnits(v, instanceParts(v.paths, hit)) : [];
      // Group Select (v0.259.1): a click takes the one shape inside its group;
      // a click on it again takes the whole group (and its parents', after).
      const groupPick = toolState.vselectMode === 'group' && hit >= 0 && !e.shiftKey;
      const next = groupPick
        ? groupSelectNext(v, before, hit)
        : e.shiftKey && hit >= 0 && !toggled.includes(hit)
          ? toggled.filter((i) => !parts.includes(i))
          : selectableUnits(v, toggled);
      setVectorSelection(v.id, next);
      if (hit < 0) {
        vselMarquee = { layerId: v.id, from: vselLayerAt(e), to: vselLayerAt(e), base: before, shift: e.shiftKey };
        markDirty();
        return;
      }
      const m = findLayerMeta(v.id);
      if (hit >= 0 && next.includes(hit) && !m?.locked) {
        beginPathEdit(v.id);
        vselMove = {
          layerId: v.id,
          // Where the press is among the shapes just picked.
          from: vselAt(e),
          base: next.map((index) => ({ index, spec: structuredClone(unwrap(v.paths[index])) })),
          moved: false,
          copy: e.altKey,
        };
      }
      markDirty();
    };
    const moveVSelect = (e: PointerEvent) => {
      if (sbDrag) {
        const sb = activeBuilder();
        const f = sb ? sbFaceAt(sb.faces, vselAt(e)) : -1;
        if (f >= 0 && !sbDrag.picked.has(f)) {
          sbDrag.picked.add(f);
          markDirty();
        }
        return;
      }
      if (vselGradDrag?.which === 'point') {
        const d = vselGradDrag;
        const at = vselAt(e);
        if (!d.preview && Math.hypot(at.x - d.from.x, at.y - d.from.y) * viewportState.scale < 3) return;
        d.preview = moveFieldPoint(d.base, d.point ?? -1, at);
        previewPathObject(d.layerId, d.index, d.preview);
        markDirty();
        return;
      }
      if (vselGradDrag) {
        const d = vselGradDrag;
        const at = vselAt(e);
        if (d.which === 'new' && Math.hypot(at.x - d.from.x, at.y - d.from.y) * viewportState.scale < 3) return;
        const ends = gradientHandles(d.base.fill!.gradient!);
        // The fixed end, and the moving one; Shift snaps the aim to 45°.
        const fixed = d.which === 'start' ? ends.end : d.which === 'end' ? ends.start : d.from;
        let v = { x: at.x - fixed.x, y: at.y - fixed.y };
        if (e.shiftKey || touchConstrain) v = constrainHandleVec(v.x, v.y);
        const moving = { x: fixed.x + v.x, y: fixed.y + v.y };
        d.preview = d.which === 'start' ? aimSpecGradient(d.base, moving, fixed) : aimSpecGradient(d.base, fixed, moving);
        previewPathObject(d.layerId, d.index, d.preview);
        markDirty();
        return;
      }
      if (vselCut) {
        const c = vselCut;
        const p = vselAt(e);
        if (!c.far && Math.hypot(e.clientX - c.down.x, e.clientY - c.down.y) > 4) c.far = true;
        if (e.altKey) c.straight = true;
        const last = c.pts[c.pts.length - 1];
        // Half a screen pixel between kept points: the drag stays light.
        if (Math.hypot(p.x - last.x, p.y - last.y) * viewportState.scale >= 0.5) c.pts.push(p);
        markDirty();
        return;
      }
      if (vselAnchorBox) {
        const b = vselAnchorBox;
        b.to = vselAt(e);
        if (!b.moved && Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y) * viewportState.scale > 3) b.moved = true;
        const nt = activeNodeTarget();
        if (b.moved && nt && nt.id === b.layerId && nt.index === b.index) {
          const inBox = anchorsInRect(nt.spec, b.from, b.to);
          setSelectedAnchors(b.shift ? nextAnchorSelection(b.base, inBox.filter((r) => !b.base.some((q) => q.subIdx === r.subIdx && q.anchorIdx === r.anchorIdx)), true) : inBox);
        }
        markDirty();
        return;
      }
      if (vselNodeDrag?.refs) {
        // Several selected points move together, by the grabbed one's move
        // (which snaps like a single point does).
        const d = vselNodeDrag;
        const refs = d.refs!;
        let np = vselAt(e);
        if (smartOn(e)) {
          snapTargets ??= buildSmartTargets(d.layerId, new Set([d.index]), { index: d.index, sub: d.hit.subIdx, anchor: d.hit.anchorIdx });
          const r = snapPoint(snapTargets, np, smartTol());
          np = r.p;
          smartHint = r.hint;
        } else smartHint = NO_HINT;
        const a0 = d.base.subpaths[d.hit.subIdx].anchors[d.hit.anchorIdx];
        let dx = np.x - a0.x;
        let dy = np.y - a0.y;
        if (e.shiftKey || touchConstrain) ({ x: dx, y: dy } = constrainHandleVec(dx, dy));
        d.preview = moveAnchors(d.base, refs, dx, dy);
        previewPathObject(d.layerId, d.index, d.preview);
        markDirty();
        return;
      }
      if (vselWidthDrag) {
        const d = vselWidthDrag;
        const p = vselAt(e);
        const s = d.base.stroke!;
        const w = Math.min(20, (2 * Math.hypot(p.x - d.on.x, p.y - d.on.y)) / Math.max(s.size, 1e-6));
        const wr = Math.round(w * 100) / 100;
        d.preview = { ...d.base, stroke: setWidthPoint(s, d.t, wr, 0.004) };
        previewPathObject(d.layerId, d.index, d.preview);
        flashNotice(`Width ${Math.round(s.size * wr * 10) / 10} px`, 900);
        markDirty();
        return;
      }
      if (vselCornerDrag) {
        const c = vselCornerDrag;
        const p = vselAt(e);
        const along = (p.x - c.anchor.x) * c.info.inward.x + (p.y - c.anchor.y) * c.info.inward.y;
        const r = radiusAtDistance(Math.max(0, c.d0 + (along - c.p0)), c.info.alpha);
        // Below half a pixel on screen it is no rounding at all.
        const radius = r * viewportState.scale < 0.5 ? 0 : Math.round(r * 10) / 10;
        c.preview = setCornerRadius(c.base, c.refs, radius);
        previewPathObject(c.layerId, c.index, c.preview);
        flashNotice(`Corner radius ${radius ? `${radius} px` : 'none'}`, 900);
        markDirty();
        return;
      }
      if (vselNodeDrag) {
        const d = vselNodeDrag;
        let np = vselAt(e);
        if (d.hit.target === 'anchor' && smartOn(e)) {
          snapTargets ??= buildSmartTargets(d.layerId, new Set([d.index]), { index: d.index, sub: d.hit.subIdx, anchor: d.hit.anchorIdx });
          const r = snapPoint(snapTargets, np, smartTol());
          np = r.p;
          smartHint = r.hint;
        } else smartHint = NO_HINT;
        d.preview = dragNode(d.base, d.hit, np, {
          constrain: e.shiftKey || touchConstrain,
          breakSmooth: e.altKey,
        });
        previewPathObject(d.layerId, d.index, d.preview);
        markDirty();
        return;
      }
      if (vselPuppet) {
        const d = vselPuppet;
        const p = vselAt(e);
        const dx = p.x - d.start.x;
        const dy = p.y - d.start.y;
        if (!d.moved && Math.hypot(dx, dy) * viewportState.scale < 2) return;
        d.moved = true;
        d.w = movePuppetPin(d.w0, d.pin, { x: d.from.x + dx, y: d.from.y + dy });
        vselLive = new Map(d.base.map((b) => [b.index, withPuppet(b.spec, d.w)]));
        previewPathObjects(d.layerId, vselLive);
        markDirty();
        return;
      }
      if (vselSolid) {
        const d = vselSolid;
        const p = vselAt(e);
        // Screen px, so the turn feels the same at any zoom.
        const dx = (p.x - d.start.x) * viewportState.scale;
        const dy = (p.y - d.start.y) * viewportState.scale;
        if (!d.moved && Math.hypot(dx, dy) < 2) return;
        d.moved = true;
        d.view = dragView({ rx: d.o.rx, ry: d.o.ry, rz: d.o.rz }, dx, dy);
        const v = activeVector();
        d.preview = v ? solidFaces(solidSources(v, d.group), { ...d.o, ...d.view }) : null;
        markDirty();
        return;
      }
      if (vselPersp) {
        const d = vselPersp;
        const p = vselAt(e);
        if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) * viewportState.scale < 2) return;
        d.moved = true;
        if (d.kind === 'handle') {
          const { width: dw, height: dh } = docSize();
          if (d.which.kind === 'vp') moveVanishingPoint(d.which.index, p.x / dw, p.y / dh);
          else setPerspectiveOrigin(p.x / dw, p.y / dh);
        } else if (d.kind === 'slide') {
          const next = slideOnPlane(d.env, d.mark, d.start, p);
          if (next) {
            vselLive = new Map(d.base.map((b) => [b.index, withEnvelope(b.spec, next)]));
            previewPathObjects(d.layerId, vselLive);
          }
        } else d.cur = p;
        markDirty();
        return;
      }
      if (vselDistort) {
        const d = vselDistort;
        const p = vselAt(e);
        const dx = p.x - d.start.x;
        const dy = p.y - d.start.y;
        if (!d.moved && Math.hypot(dx, dy) * viewportState.scale < 2) return;
        d.moved = true;
        d.env = { ...d.env0, pts: d.env0.pts.map((q, k) => (k === d.pt ? { x: q.x + dx, y: q.y + dy } : q)) };
        vselLive = new Map(d.base.map((b) => [b.index, withEnvelope(b.spec, d.env)]));
        previewPathObjects(d.layerId, vselLive);
        markDirty();
        return;
      }
      if (vselXform) {
        let at = vselAt(e);
        const x = vselXform;
        if (x.handle !== 'rot' && smartOn(e)) {
          snapTargets ??= buildSmartTargets(x.layerId, new Set(x.base.map((b) => b.index)));
          const sides = { x: /[ew]/.test(x.handle), y: /[ns]/.test(x.handle) };
          const r = snapPoint(snapTargets, at, smartTol(), sides);
          at = r.p;
          smartHint = r.hint;
        } else smartHint = NO_HINT;
        let map;
        if (x.tool && x.origin) {
          // Rotate / Scale / Reflect about the reference point (v0.259.1).
          const raw = vselAt(e);
          if (x.tool === 'rotate') {
            const r = rotateToolMap(x.origin, x.start, raw, e.shiftKey);
            map = r.map;
            x.angle = r.angle;
          } else if (x.tool === 'scale') map = scaleToolMap(x.origin, x.start, raw, e.shiftKey).map;
          else map = reflectToolMap(x.origin, raw, e.shiftKey).map;
          smartHint = NO_HINT;
        } else if (x.handle === 'rot') {
          const turn = rotateMap(x.box, x.start, at, e.shiftKey);
          map = turn.map;
          x.angle = turn.angle;
          // Smart guides (v0.241.10): a straight edge of the selection comes
          // parallel to a straight edge of another shape, or level / upright,
          // within ROT_SNAP. Shift's 15° steps win.
          if (!e.shiftKey && smartOn(e)) {
            x.rot ??= { own: straightEdges(x.base.map((b) => b.spec)), targets: rotationTargets(x.layerId, new Set(x.base.map((b) => b.index)), x.box) };
            const r = snapRotation(x.rot.own, x.rot.targets, turn.angle, ROT_SNAP);
            if (r) {
              x.angle = r.angle;
              map = rotateAbout(x.box, r.angle);
              smartHint = { lines: [], points: [], segs: [{ a: r.target.a, b: r.target.b }] };
            } else smartHint = NO_HINT;
          } else smartHint = NO_HINT;
        } else if (toolState.vselectMode === 'free' && (x.handle === 'n' || x.handle === 'e' || x.handle === 's' || x.handle === 'w')) {
          // Free Transform (v0.259.1): a side handle scales and shears.
          map = sideShearMap(x.box, x.handle, vselAt(e), { fromCenter: e.altKey, constrain: e.shiftKey });
          smartHint = NO_HINT;
        } else map = scaleMap(x.box, x.handle, at, { fromCenter: e.altKey, keepAspect: e.shiftKey });
        x.moved = true;
        x.map = map;
        const held = vselSpace().held(map);
        vselLive = new Map(x.base.map((b) => [b.index, affinePathSpec(b.spec, held)]));
        previewPathObjects(x.layerId, vselLive);
        markDirty();
        return;
      }
      if (vselBrush) {
        const p = vselAt(e);
        const q = vselBrush.pts[vselBrush.pts.length - 1];
        if (Math.hypot(p.x - q.x, p.y - q.y) * viewportState.scale >= 2) vselBrush.pts.push(p);
        markDirty();
        return;
      }
      if (vselLasso) {
        const p = vselAt(e);
        const q = vselLasso.pts[vselLasso.pts.length - 1];
        if (Math.hypot(p.x - q.x, p.y - q.y) * viewportState.scale >= 3) {
          vselLasso.pts.push(p);
          const v = activeVector();
          if (v && v.id === vselLasso.layerId) {
            const took = selectableUnits(v, objectsInLasso(shownPaths(v), vselLasso.pts));
            setVectorSelection(v.id, vselLasso.shift ? [...new Set([...vselLasso.base, ...took])] : took);
          }
        }
        markDirty();
        return;
      }
      if (vselMarquee) {
        vselMarquee.to = vselAt(e);
        const v = activeVector();
        if (v && v.id === vselMarquee.layerId) {
          const inRect = selectableUnits(v, objectsInRect(shownPaths(v), vselMarquee.from, vselMarquee.to));
          setVectorSelection(v.id, vselMarquee.shift ? [...vselMarquee.base, ...inRect] : inRect);
        }
        markDirty();
        return;
      }
      if (!vselMove) return;
      const at = vselAt(e);
      const dx = at.x - vselMove.from.x;
      const dy = at.y - vselMove.from.y;
      if (!vselMove.moved && Math.hypot(dx, dy) * viewportState.scale < 3) return;
      vselMove.moved = true;
      let sdx = dx;
      let sdy = dy;
      if (smartOn(e)) {
        // A copy (Alt) also lines up with its originals: they stay put.
        snapTargets ??= buildSmartTargets(vselMove.layerId, vselMove.copy ? undefined : new Set(vselMove.base.map((b) => b.index)));
        vselMove.box ??= geometryBox(vselMove.base.map((b) => b.spec));
        const b = vselMove.box;
        if (b) {
          const r = snapMove(snapTargets, { x: b.x + dx, y: b.y + dy, width: b.width, height: b.height }, smartTol());
          sdx += r.dx;
          sdy += r.dy;
          smartHint = r.hint;
        }
      } else smartHint = NO_HINT;
      vselMove.last = { x: vselMove.from.x + sdx, y: vselMove.from.y + sdy };
      const m = { a: 1, b: 0, c: 0, d: 1, e: sdx, f: sdy };
      const held = vselSpace().held(m);
      vselLive = new Map(vselMove.base.map((b) => [b.index, affinePathSpec(b.spec, held)]));
      previewPathObjects(vselMove.layerId, vselLive);
      markDirty();
    };
    /** Cut mode's release: Scissors for a click, the Knife for a drag. */
    const endCut = (c: NonNullable<typeof vselCut>): void => {
      const v = activeVector();
      if (!v || v.id !== c.layerId || findLayerMeta(v.id)?.locked) return;
      // What can be cut: the selection if there is one, else every shape that
      // can be picked (not in a locked or hidden group, not locked or hidden).
      const off = unpickable(v);
      const sel = selectedNow();
      const pool = (sel.length ? sel : v.paths.map((_, i) => i)).filter((i) => !off.has(v.paths[i]?.id ?? ''));
      const plain = (i: number) => JSON.parse(JSON.stringify(v.paths[i])) as PathSpec;
      if (!c.far) {
        // Scissors: the frontmost outline under the click.
        const tol = 6 / viewportState.scale;
        for (let k = pool.length - 1; k >= 0; k--) {
          const i = pool[k];
          const spec = plain(i);
          const sp = shapeInLayer(v.id, i);
          const loc = locateOnSpec(spec, sp.to(c.pts[0]), tol / sp.scale);
          if (!loc) continue;
          const pieces = cutSpecAt(spec, loc);
          if (!pieces) return void flashNotice('That is the end of the path — cut it between its ends', 2400);
          const added = replacePathObjects(v.id, [i], pieces, 'front');
          // With nothing selected the next cut still reaches every shape;
          // with a selection, the pieces carry it on.
          if (added && sel.length) setVectorSelection(v.id, added);
          else clearVectorSelection();
          return;
        }
        flashNotice('Click on a path’s outline to cut it there · drag across closed shapes to cut them', 2800);
        return;
      }
      // Knife: every closed shape the drag crosses all the way.
      const last = c.pts[c.pts.length - 1];
      const line = c.straight ? [c.pts[0], last] : thinPolyline(c.pts, 0.5 / viewportState.scale);
      const cuts: { i: number; pieces: PathSpec[] }[] = [];
      for (const i of pool) {
        const pieces = knifeSpec(plain(i), line.map(shapeInLayer(v.id, i).to));
        if (pieces) cuts.push({ i, pieces });
      }
      if (!cuts.length) return void flashNotice('Drag all the way across a closed shape to cut it', 2400);
      // Back to front, so the indexes still to replace stay put.
      batchHistory(() => {
        for (const { i, pieces } of [...cuts].reverse()) replacePathObjects(v.id, [i], pieces, 'front');
      });
      // Each shape's pieces sit where it was; earlier cuts shift later ones.
      const picked: number[] = [];
      let shift = 0;
      for (const { i, pieces } of cuts) {
        for (let k = 0; k < pieces.length; k++) picked.push(i + shift + k);
        shift += pieces.length - 1;
      }
      // As for Scissors: a selection carries on to the pieces; none stays none.
      if (sel.length) setVectorSelection(v.id, picked);
      else clearVectorSelection();
      const n = cuts.reduce((t, x) => t + x.pieces.length, 0);
      flashNotice(cuts.length === 1 ? `Cut into ${n} pieces` : `Cut ${cuts.length} shapes into ${n} pieces`, 1800);
    };
    /** Smooth, Path Eraser and Join on release (v0.259.1). They work on the
     *  selection if there is one, else on every shape that can be picked. */
    const endPathBrush = (b: NonNullable<typeof vselBrush>): void => {
      const v = activeVector();
      if (!v || v.id !== b.layerId || findLayerMeta(v.id)?.locked) return;
      const off = unpickable(v);
      const sel = selectedNow();
      const pool = (sel.length ? sel : v.paths.map((_, i) => i)).filter((i) => !off.has(v.paths[i]?.id ?? ''));
      const plain = (i: number) => JSON.parse(JSON.stringify(v.paths[i])) as PathSpec;
      const r = b.r / viewportState.scale;
      const line = thinPolyline(b.pts, 0.5 / viewportState.scale);
      endNodeEdit();
      if (b.mode === 'join') {
        // The ends where they show; the result is drawn where the first was.
        const shown = shownPaths(v);
        const specs = pool.map((index) => ({ index, spec: JSON.parse(JSON.stringify(shown[index])) as PathSpec }));
        const first = openEndNear(specs, b.pts[0], r);
        const second = first && openEndNear(specs, b.pts[b.pts.length - 1], r, first);
        if (!first || !second) return void flashNotice('Join: drag from one open end of a path to another (or to the same path’s other end to close it)', 3000);
        const a = plain(first.index);
        if (first.index === second.index) {
          const closed = joinEnds(a, first.atStart, null, false);
          if (!closed) return;
          const added = replacePathObjects(v.id, [first.index], [closed], 'front');
          if (added) setVectorSelection(v.id, added);
          return void flashNotice('Closed the path', 1600);
        }
        const front = first.index > second.index ? 'a' : 'b';
        const into = shapeInLayer(v.id, first.index);
        const joined = joinEnds(a, first.atStart, respace(plain(second.index), shapeInLayer(v.id, second.index), into), second.atStart, front);
        if (!joined) return;
        // One path now: it moves as the one the drag began on.
        if (a.motion) joined.motion = a.motion;
        else delete joined.motion;
        const added = replacePathObjects(v.id, [first.index, second.index], [joined], 'front');
        if (added) setVectorSelection(v.id, added);
        return void flashNotice('Joined', 1600);
      }
      if (b.mode === 'smooth') {
        const done: { i: number; spec: PathSpec }[] = [];
        for (const i of pool) {
          const sp = shapeInLayer(v.id, i);
          const rr = r / sp.scale;
          const out = smoothAlong(plain(i), line.map(sp.to), rr, rr / 6, rr / 2);
          if (out) done.push({ i, spec: out });
        }
        if (!done.length) return void flashNotice('Smooth: drag along a path’s outline to smooth it (again for smoother)', 2600);
        batchHistory(() => {
          for (const d of done) updatePathObject(v.id, d.i, d.spec);
        });
        return;
      }
      const cuts: { i: number; pieces: PathSpec[] }[] = [];
      for (const i of pool) {
        const sp = shapeInLayer(v.id, i);
        const pieces = eraseAlong(plain(i), line.map(sp.to), r / sp.scale);
        if (pieces) cuts.push({ i, pieces });
      }
      if (!cuts.length) return void flashNotice('Path Eraser: drag across a path’s outline to erase that part', 2600);
      batchHistory(() => {
        for (const { i, pieces } of [...cuts].reverse()) replacePathObjects(v.id, [i], pieces, 'front');
      });
      if (sel.length) {
        const picked: number[] = [];
        let shift = 0;
        for (const { i, pieces } of cuts) {
          for (let k = 0; k < pieces.length; k++) picked.push(i + shift + k);
          shift += pieces.length - 1;
        }
        setVectorSelection(v.id, picked);
      }
    };
    const endVSelect = () => {
      if (vselCut) {
        const c = vselCut;
        vselCut = null;
        endCut(c);
        markDirty();
        return;
      }
      if (vselAnchorBox) {
        const b = vselAnchorBox;
        vselAnchorBox = null;
        // A click on nothing ends point editing, and drops the selection
        // unless Shift is held — what it did before points could be boxed.
        if (!b.moved) {
          endNodeEdit();
          if (!b.shift) clearVectorSelection();
        }
        markDirty();
        return;
      }
      // A drag is not a click: neither half of a double-click.
      const dragged = !!(vselMove?.moved || vselXform?.moved || vselMarquee || vselLasso || vselBrush);
      if (dragged) vselLastTap = null;
      const dbl = dragged ? null : vselDblPending;
      vselDblPending = null;
      if (sbDrag) {
        const d = sbDrag;
        sbDrag = null;
        const sb = activeBuilder();
        if (sb && d.picked.size) {
          const plain = sb.specs.map((sp) => JSON.parse(JSON.stringify(sp)) as PathSpec);
          const r = buildShapes(plain, sb.faces, [...d.picked], d.remove);
          if (r.failed) flashNotice('Shape Builder could not compute that — nothing was changed', 3000);
          else if (!r.specs.length) {
            // Everything deleted: remove the shapes and leave the mode.
            batchHistory(() => {
              for (const i of [...sb.sel].reverse()) removePathObject(sb.id, i);
            });
            clearVectorSelection();
          } else {
            const added = replacePathObjects(sb.id, sb.sel, r.specs, 'front');
            if (added) {
              setVectorSelection(sb.id, added); // keep building on the result
              if (added.length >= 2) startShapeBuilder(sb.id);
            }
          }
        }
        markDirty();
        return;
      }
      if (vselGradDrag) {
        const d = vselGradDrag;
        vselGradDrag = null;
        if (d.preview) commitPathEdit(d.layerId, d.index);
        else {
          cancelPathEdit(d.layerId);
          if (d.which === 'new') endGradientEdit(); // a click, not a drag: done aiming
        }
        markDirty();
        return;
      }
      if (dbl) {
        if (vselMove) cancelPathEdit(vselMove.layerId);
        if (vselXform) cancelPathEdit(vselXform.layerId);
        if (vselDistort) cancelPathEdit(vselDistort.layerId);
        vselDistort = null;
        if (vselPersp?.kind === 'slide') cancelPathEdit(vselPersp.layerId);
        vselPersp = null;
        vselSolid = null;
        if (vselPuppet) cancelPathEdit(vselPuppet.layerId);
        vselPuppet = null;
        vselMove = null;
        vselLive = null;
        endSmart();
        vselXform = null;
        // A grouped shape: into its group (isolation); a shape of its own: its points.
        const dv = activeVector();
        const part = dv && dv.id === dbl.layerId ? dv.paths[dbl.index] : null;
        const se = dv ? symbolEditScope(dv.id) : null;
        const g = dv && part && !se ? unitGroupOf(dv.tree, part.id ?? '', isolationScope(dv.id)) : null;
        if (se && part?.symbol?.instance === se.instance) startNodeEdit(dbl.layerId, dbl.index);
        else if (dv && g) {
          enterIsolation(dv.id, g.id, g.name);
          setVectorSelection(dv.id, selectableUnits(dv, [dbl.index]));
          flashNotice(`Inside ${g.name} — Esc to leave`, 2000);
        } else if (dv && part?.symbol) {
          // Into the symbol (v0.241.9): its parts select one by one; leaving
          // updates every copy (Illustrator's symbol-editing mode).
          enterSymbolIsolation(dv.id, { id: part.symbol.id, instance: part.symbol.instance }, part.symbol.name);
          setVectorSelection(dv.id, [dbl.index]);
          flashNotice(`Editing ${part.symbol.name} — every copy updates when you leave (Esc)`, 2600);
        } else startNodeEdit(dbl.layerId, dbl.index);
        markDirty();
        return;
      }
      if (vselWidthDrag) {
        const d = vselWidthDrag;
        vselWidthDrag = null;
        if (d.preview) commitPathEdit(d.layerId, d.index);
        else cancelPathEdit(d.layerId);
        markDirty();
        return;
      }
      if (vselCornerDrag) {
        const c = vselCornerDrag;
        vselCornerDrag = null;
        if (c.preview && c.preview !== c.base) commitPathEdit(c.layerId, c.index);
        else cancelPathEdit(c.layerId);
        markDirty();
        return;
      }
      if (vselNodeDrag) {
        const d = vselNodeDrag;
        vselNodeDrag = null;
        endSmart();
        if (d.preview) commitPathEdit(d.layerId, d.index);
        else {
          cancelPathEdit(d.layerId); // a click on a point: nothing to undo
          // A click (no drag) on one of several selected points selects just it.
          if (d.refs) setSelectedAnchors([{ subIdx: d.hit.subIdx, anchorIdx: d.hit.anchorIdx }]);
        }
        markDirty();
        return;
      }
      if (vselLasso) {
        vselLasso = null; // the selection was kept up to date while drawing
        markDirty();
        return;
      }
      if (vselBrush) {
        const b = vselBrush;
        vselBrush = null;
        endPathBrush(b);
        markDirty();
        return;
      }
      if (vselPuppet) {
        const d = vselPuppet;
        vselPuppet = null;
        vselLive = null;
        // A new pin is an edit even if it was not dragged.
        if (d.moved || d.added) commitPathEdit(d.layerId, d.base.map((b) => b.index));
        else cancelPathEdit(d.layerId);
        markDirty();
        return;
      }
      if (vselSolid) {
        const d = vselSolid;
        vselSolid = null;
        if (d.moved) {
          const members = solidOp(d.layerId, { kind: 'options', group: d.group, patch: d.view });
          if (members) setVectorSelection(d.layerId, members);
        }
        markDirty();
        return;
      }
      if (vselPersp) {
        const d = vselPersp;
        vselPersp = null;
        vselLive = null;
        if (d.kind === 'slide') {
          if (d.moved || d.attached) commitPathEdit(d.layerId, d.base.map((b) => b.index));
          else cancelPathEdit(d.layerId);
        } else if (d.kind === 'rect' && d.moved) {
          const r = planeRect(d.cam, d.axis, d.start, d.cur);
          if (r) {
            const { x, y, w, h } = r.box;
            const sub: Subpath = {
              closed: true,
              anchors: [
                { x, y, kind: 'corner' },
                { x: x + w, y, kind: 'corner' },
                { x: x + w, y: y + h, kind: 'corner' },
                { x, y: y + h, kind: 'corner' },
              ],
            };
            const spec = vectorPathSpec(sub, true);
            addPathObject(d.layerId, { ...spec, effects: [r.env] });
            pushRecent(currentHex());
          } else flashNotice('Draw below the plane\'s horizon, where the grid shows', 2600);
        }
        markDirty();
        return;
      }
      if (vselDistort) {
        const d = vselDistort;
        vselDistort = null;
        vselLive = null;
        if (d.moved) commitPathEdit(d.layerId, d.base.map((b) => b.index));
        else cancelPathEdit(d.layerId);
        markDirty();
        return;
      }
      if (vselXform) {
        const x = vselXform;
        vselXform = null;
        vselLive = null;
        endSmart();
        if (x.tool && !x.moved) {
          // A click with Rotate / Scale / Reflect sets the reference point.
          cancelPathEdit(x.layerId);
          vselOrigin = { layerId: x.layerId, key: x.base.map((b) => b.index).join(','), p: x.start };
          markDirty();
          return;
        }
        if (x.moved) {
          commitPathEdit(x.layerId, x.base.map((b) => b.index));
          if (x.map) rememberMap(x.map, x.base, false);
        } else cancelPathEdit(x.layerId);
        markDirty();
        return;
      }
      if (vselMarquee) {
        vselMarquee = null; // the selection was kept up to date while dragging
        markDirty();
        return;
      }
      const m = vselMove;
      vselMove = null;
      vselLive = null;
      endSmart();
      if (!m) return;
      if (m.moved && m.copy && m.last) {
        // Alt-drag: the originals stay, the moved copies are new objects.
        cancelPathEdit(m.layerId);
        const dx = m.last.x - m.from.x;
        const dy = m.last.y - m.from.y;
        addShapes(m.layerId, m.base.map((b) => affinePathSpec(b.spec, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy })));
        rememberMap({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, m.base, true);
        markDirty();
        return;
      }
      if (m.moved && m.last) rememberMap({ a: 1, b: 0, c: 0, d: 1, e: m.last.x - m.from.x, f: m.last.y - m.from.y }, m.base, false);
      if (m.moved) commitPathEdit(m.layerId, m.base.map((b) => b.index));
      else cancelPathEdit(m.layerId); // a click, not a drag: nothing to undo
      markDirty();
    };
    /** Add `specs` on top of layer `id` (one undo step) and select them. */
    const addShapes = (id: string, specs: PathSpec[]): void => {
      const meta = findLayerMeta(id);
      const n0 = meta?.paths?.length ?? 0;
      // Their groups come along (v0.264.0): a whole group copied is a new
      // group — a duplicated blend or repeat is a second one, not more ends
      // or sources of the first — and a shape copied alone goes in at the top.
      // It reads the originals' ids, then gives every copy a fresh one (so a
      // link target stays with the original).
      const d0 = duplicateTree(meta?.vectorTree, specs);
      // Copies of a symbol instance are new instances of the same symbol.
      const d = { tree: d0.tree, specs: reinstance(d0.specs).map((s, k) => ({ ...s, id: d0.specs[k].id })) };
      batchHistory(() => {
        addPathObjects(id, d.specs, d.tree);
        adoptSymbols(d.specs); // from another drawing: into this one's library
      });
      // The copies, and any steps or copies their blends and repeats made.
      const n1 = findLayerMeta(id)?.paths?.length ?? n0;
      setVectorSelection(id, Array.from({ length: Math.max(0, n1 - n0) }, (_, k) => n0 + k));
    };
    /** Plain copies of the selected objects (store proxies unwrapped). */
    const selectedSpecs = (): PathSpec[] | null => {
      const v = activeVector();
      const sel = selectedNow();
      if (toolState.tool !== 'vselect' || !v || !sel.length) return null;
      return sel.map((i) => JSON.parse(JSON.stringify(v.paths[i])) as PathSpec);
    };
    /** Copy (or cut) the selected shapes to the shapes clipboard. */
    const copyVSelection = (cut: boolean): boolean => {
      const specs = selectedSpecs();
      if (!specs) return false;
      if (cut && findLayerMeta(activeVector()!.id)?.locked) {
        flashNotice('Layer is locked', 2000);
        return true;
      }
      setClipboardShapes(specs, cut);
      if (cut) deleteVSelection();
      flashNotice(`${cut ? 'Cut' : 'Copied'} ${specs.length} shape${specs.length === 1 ? '' : 's'} — Paste to place ${specs.length === 1 ? 'it' : 'them'}`, 2000);
      return true;
    };
    /** Duplicate the selected shapes a step along, on their layer, selected. */
    const duplicateVSelection = (): boolean => {
      const specs = selectedSpecs();
      const v = activeVector();
      if (!specs || !v) return false;
      if (findLayerMeta(v.id)?.locked) {
        flashNotice('Layer is locked', 2000);
        return true;
      }
      addShapes(v.id, specs.map((sp) => affinePathSpec(sp, { a: 1, b: 0, c: 0, d: 1, e: 10, f: 10 })));
      markDirty();
      return true;
    };
    /**
     * Paste copied shapes onto the active vector layer, or onto a new one when
     * the active layer is not a vector layer (or is locked), and select them
     * with Select Shape. A cut pastes in place first; each further paste (and
     * a copy's first) lands 10 px further along, so copies do not hide.
     */
    const pasteShapes = (): void => {
      const clip = takeClipboardShapes();
      if (!clip) return;
      const k = 10 * clip.pastes;
      // Pasted symbol instances are new instances (addShapes does it again; harmless).
      const specs = reinstance(clip.specs.map((sp) => (k ? affinePathSpec(sp, { a: 1, b: 0, c: 0, d: 1, e: k, f: k }) : JSON.parse(JSON.stringify(sp)) as PathSpec)));
      const v = activeVector();
      const target = v && !findLayerMeta(v.id)?.locked ? v.id : null;
      setTool('vselect');
      if (target) addShapes(target, specs);
      else {
        let id: string | null = null;
        batchHistory(() => {
          id = createVectorLayer();
          if (id) addPathObjects(id, specs);
          adoptSymbols(specs);
        });
        if (id) setVectorSelection(id, specs.map((_, i) => i));
      }
      flashNotice(`Pasted ${specs.length} shape${specs.length === 1 ? '' : 's'}`, 1600);
      markDirty();
    };
    /** Delete the selected objects, highest index first so the rest keep theirs. */
    const deleteVSelection = (): boolean => {
      const v = activeVector();
      const sel = selectedNow();
      if (!v || !sel.length) return false;
      batchHistory(() => {
        for (const i of [...sel].reverse()) removePathObject(v.id, i);
      });
      clearVectorSelection();
      markDirty();
      return true;
    };
    /**
     * Change every selected object in one undo step: `edit` maps each spec to
     * its new form (restyle, recolour). Locked layers are left alone.
     */
    const editVSelection = (edit: (spec: PathSpec) => PathSpec): boolean => {
      const v = activeVector();
      const sel = selectedNow();
      if (!v || !sel.length || findLayerMeta(v.id)?.locked) return false;
      beginPathEdit(v.id);
      previewPathObjects(v.id, new Map(sel.map((i) => [i, edit(structuredClone(unwrap(v.paths[i])))])));
      commitPathEdit(v.id, sel);
      markDirty();
      return true;
    };
    /** Change objects `indices` of the active layer in one undo step. */
    const editVSelectionAt = (indices: number[], edit: (spec: PathSpec, index: number) => PathSpec): boolean => {
      const v = activeVector();
      if (!v || !indices.length || findLayerMeta(v.id)?.locked) return false;
      const next = new Map<number, PathSpec>();
      for (const i of indices) {
        const base = structuredClone(unwrap(v.paths[i]));
        const out = edit(base, i);
        if (out !== base) next.set(i, out);
      }
      if (!next.size) return false;
      beginPathEdit(v.id);
      previewPathObjects(v.id, next);
      commitPathEdit(v.id, [...next.keys()]);
      markDirty();
      return true;
    };
    /**
     * The corners the Corner field acts on: the selected points while editing
     * points (all the shape's corners when none is selected), else every corner
     * of every selected shape. Null when there is none.
     */
    const cornerTargets = (): { items: { index: number; spec: PathSpec; refs: AnchorRef[] }[]; count: number } | null => {
      const v = activeVector();
      if (!v) return null;
      const nt = activeNodeTarget();
      const items: { index: number; spec: PathSpec; refs: AnchorRef[] }[] = [];
      if (nt && nt.id === v.id) {
        const spec = v.paths[nt.index];
        if (!spec) return null;
        const corners = allCorners(spec);
        const sel = liveAnchors(spec).filter((r) => corners.some((c) => c.subIdx === r.subIdx && c.anchorIdx === r.anchorIdx));
        const refs = sel.length ? sel : corners;
        if (refs.length) items.push({ index: nt.index, spec, refs });
      } else {
        for (const i of selectedNow()) {
          const spec = v.paths[i];
          const refs = spec ? allCorners(spec) : [];
          if (refs.length) items.push({ index: i, spec, refs });
        }
      }
      const count = items.reduce((n, it) => n + it.refs.length, 0);
      return count ? { items, count } : null;
    };
    // The options bar edits the selection while the Select Shape tool is on.
    registerStyleEditor((style, patch) => {
      // Only stroke settings restyle; Fill FG / BG just picks a swatch for
      // Recolour and Fill, and must not push an empty undo step.
      const strokeKeys = ['stroke', 'width', 'cap', 'join', 'dash', 'startHead', 'endHead', 'headScale', 'startScale', 'endScale', 'startOffset', 'endOffset', 'startFlip', 'endFlip', 'art'] as const;
      if (toolState.tool === 'vselect' && strokeKeys.some((k) => k in patch)) {
        // Only shapes the restyle changes: a field committed twice (Enter,
        // then its change event) must not push an empty undo step.
        editVSelectionAt(selectedNow(), (spec) => {
          const out = restyleSpec(spec, style);
          return sameSpec(out, spec) ? spec : out;
        });
      }
    });
    // Brush options (v0.265.0): the selected shapes' brush copies take the
    // change, and so does the drawing's brush of the same id (so the next
    // strokes draw with it too) — one undo step.
    registerArtEditor((patch) => {
      const named = typeof patch.name === 'string' && patch.name.trim() ? { name: patch.name.trim().slice(0, 64) } : {};
      const sel = toolState.tool === 'vselect' ? selectedNow() : [];
      const v = activeVector();
      if (!v || !sel.length) {
        // Nothing selected: the drawing's brush picked for new lines.
        const lib = engine.artBrushes();
        if (lib.some((b) => b.id === vectorStyle.art)) engine.setArtBrushes(lib.map((b) => (b.id === vectorStyle.art ? { ...withArtOptions(b, patch), ...named } : b)), 'Brush Options');
        return;
      }
      const ids = new Set<string>();
      engine.batchHistory(() => {
        editVSelectionAt(sel, (spec) => {
          const s = spec.stroke;
          if (!hasArt(s)) return spec;
          ids.add(s.art.id);
          const art = withArtOptions(s.art, patch);
          return sameSpec(art, s.art) ? spec : { ...spec, stroke: { ...s, art } };
        });
        const lib = engine.artBrushes();
        if (lib.some((b) => ids.has(b.id))) {
          engine.setArtBrushes(lib.map((b) => (ids.has(b.id) ? { ...withArtOptions(b, patch), ...named } : b)), 'Brush Options');
        }
      }, 'Brush Options');
      markDirty();
    });
    // ── Artboards (v0.228.0; components/canvas/artboard-tool.ts) ──
    const artTool = createArtboardTool({
      boards: artboardList,
      selected: selectedArtboardId,
      select: selectArtboard,
      movesArt: artboardMovesArt,
      docSize,
      toScreen: (p) => documentToScreen(p, viewportState, viewSize(), docSize()),
      scale: () => viewportState.scale,
      setArtboards: (next, label) => engine.setArtboards(next, label),
      resizeCanvas: (w, h, dx, dy) => engine.resizeCanvas(w, h, dx, dy),
      batch: batchHistory,
      objectLayers: () => {
        const out: { id: string; locked: boolean; paths?: readonly PathSpec[]; texts?: readonly TextSpec[] }[] = [];
        const walk = (ls: readonly LayerMeta[]) => {
          for (const l of ls) {
            if (l.paths || l.texts?.length) out.push({ id: l.id, locked: !!l.locked, paths: l.paths, texts: l.texts });
            if (l.children) walk(l.children);
          }
        };
        walk(documentState.layers);
        return out;
      },
      setPathObjects: (id, specs) => void setPathObjects(id, specs),
      updateTextObject: (id, i, spec) => updateTextObject(id, i, spec),
      addTextObject: (id, spec) => addTextObject(id, spec),
      shiftPaint: (rect, dx, dy, copy, label) => engine.shiftPaintRegion(rect, dx, dy, copy, label),
      shapeBoxes: () => {
        if (!uiState.smartGuides) return [];
        const out: Box[] = [];
        const walk = (ls: readonly LayerMeta[]) => {
          for (const l of ls) {
            if (!l.visible) continue;
            if (l.children) walk(l.children);
            for (const p of l.paths ?? []) {
              const b = geometryBox([p]);
              if (b) out.push(b);
            }
          }
        };
        walk(documentState.layers);
        return out;
      },
      textBounds: textSpecBounds,
      notice: (m) => flashNotice(m, 2400),
      markDirty,
    });
    const artboardActionsImpl = {
      add: (width: number, height: number) => {
        const boards = artboardList();
        const spot = nextArtboardSpot(boards, Math.max(MIN_ARTBOARD, Math.round(width)), Math.max(MIN_ARTBOARD, Math.round(height)));
        const board: Artboard = { id: newArtboardId(), name: nextArtboardName(boards), ...spot };
        artTool.commit([...boards, board], 'New artboard');
        selectArtboard(board.id);
      },
      update: (id: string, patch: Partial<Omit<Artboard, 'id'>>) => {
        const boards = artboardList();
        const next = boards.map((b) => {
          if (b.id !== id) return b;
          const n = { ...b, ...patch };
          n.width = Math.max(MIN_ARTBOARD, Math.round(Number(n.width) || b.width));
          n.height = Math.max(MIN_ARTBOARD, Math.round(Number(n.height) || b.height));
          n.x = Math.round(Number(n.x) || 0);
          n.y = Math.round(Number(n.y) || 0);
          n.name = (n.name ?? '').trim() || b.name;
          return n;
        });
        artTool.commit(next, 'Change artboard');
      },
      remove: (id: string) => {
        artTool.commit(artboardList().filter((b) => b.id !== id), 'Delete artboard');
        selectArtboard(null);
      },
      duplicate: (id: string) => {
        const boards = artboardList();
        const b = boards.find((x) => x.id === id);
        if (!b) return;
        const spot = nextArtboardSpot(boards, b.width, b.height);
        const dup: Artboard = { ...b, id: newArtboardId(), name: `${b.name} copy`.slice(0, 60), x: spot.x, y: spot.y };
        artTool.commit([...boards, dup], 'Duplicate artboard', artboardMovesArt() ? { board: b, dx: spot.x - b.x, dy: spot.y - b.y, copy: true } : undefined);
        selectArtboard(dup.id);
      },
      reorder: (id: string, dir: -1 | 1) => {
        const boards = artboardList();
        const i = boards.findIndex((b) => b.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= boards.length) return;
        const next = [...boards];
        [next[i], next[j]] = [next[j], next[i]];
        artTool.commit(next, 'Reorder artboards');
      },
      moveTo: (id: string, index: number) => {
        const next = moveArtboard(artboardList(), id, index);
        if (next) artTool.commit(next, 'Reorder artboards');
      },
      reveal: (id: string) => {
        const b = artboardList().find((x) => x.id === id);
        if (!b) return;
        selectArtboard(id);
        const c = documentToScreen({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, viewportState, viewSize(), docSize());
        panBy(viewSize().width / 2 - c.x, viewSize().height / 2 - c.y);
        markDirty();
      },
      fitCanvas: () => {
        const f = fitCanvasToArtboards(artboardList(), 40);
        if (!f) return void flashNotice('Make an artboard first', 2000);
        engine.resizeCanvas(f.width, f.height, f.dx, f.dy);
        markDirty();
      },
    };
    registerArtboardActions(artboardActionsImpl);
    onCleanup(() => registerArtboardActions(null));

    /** An open Recolour Artwork: the shapes as they were, by index. */
    let recolorSession: { layerId: string; indices: number[]; base: PathSpec[]; changed: boolean } | null = null;
    /** Transform Each (v0.252.0): the shapes as they were, grouped into the
     *  objects that move as one, while the dialog previews. */
    let eachSession: { layerId: string; indices: number[]; units: number[][]; base: PathSpec[]; preview: Map<number, PathSpec> | null; options?: TransformEachOptions; seed?: number } | null = null;
    registerVectorSelectionActions({
      recolor: () => {
        const fg = hexToRgb01(currentHex());
        const fill = vectorStyle.fillFrom === 'bg' ? hexToRgb01(backgroundHex()) : fg;
        // A gradient fill takes foreground → background, keeping its aim.
        const bg = hexToRgb01(backgroundHex());
        editVSelection((spec) =>
          spec.fill?.gradient ? recolorGradient(recolorSpec(spec, fg, undefined), fg, bg) : recolorSpec(spec, fg, spec.fill ? fill : undefined),
        );
      },
      toggleFill: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return;
        // Any selected object without a fill → fill them all; else remove.
        const add = sel.some((i) => !v.paths[i].fill);
        const color = vectorStyle.fillFrom === 'bg' ? hexToRgb01(backgroundHex()) : hexToRgb01(currentHex());
        editVSelection((spec) => recolorSpec(spec, undefined, add ? color : null));
      },
      remove: () => void deleteVSelection(),
      setFillKind: (kind) => {
        const from = hexToRgb01(currentHex());
        const to = hexToRgb01(backgroundHex());
        // A new pattern fill takes the first built-in (v0.266.0).
        editVSelection((spec) => withFillKind(spec, kind, from, to, PATTERN_PRESETS[0]));
        if (kind === 'none' || kind === 'solid' || kind === 'pattern') endGradientEdit();
        // A freeform gradient or mesh shows its points at once (v0.268.0).
        const v = activeVector();
        const sel = selectedNow();
        if ((kind === 'freeform' || kind === 'mesh') && v && sel.length === 1 && v.paths[sel[0]]?.fill?.field) startGradientEdit(v.id, sel[0]);
        markDirty();
      },
      setMeshSize: (rows, cols) => {
        editVSelection((spec) => {
          const f = spec.fill?.field;
          return spec.fill && f?.kind === 'mesh' ? { ...spec, fill: { ...spec.fill, field: resizeMesh(f, rows, cols) } } : spec;
        });
        setFieldPointIndex(-1);
        markDirty();
      },
      setFieldSpread: (spread) => {
        const k = fieldPointIndex();
        if (k < 0) return void flashNotice('Pick a colour point first', 2000);
        const sp = Math.min(SPREAD_MAX, Math.max(SPREAD_MIN, spread));
        editVSelection((spec) => (spec.fill?.field?.kind === 'freeform' ? withFieldPoint(spec, k, { spread: sp }) : spec));
        markDirty();
      },
      offsetPath: (d) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to offset', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const picked = new Set(sel);
        const out: PathSpec[] = [];
        const added: number[] = [];
        let failed = false;
        v.paths.forEach((p, i) => {
          const spec = JSON.parse(JSON.stringify(p)) as PathSpec;
          if (!picked.has(i)) return void out.push(spec);
          const r = offsetSpec(spec, d);
          failed ||= r.failed;
          // Illustrator's order: an outward offset sits behind its shape, an
          // inward one in front of it.
          if (r.spec && d > 0) added.push(out.push(r.spec) - 1);
          out.push(spec);
          if (r.spec && d < 0) added.push(out.push(r.spec) - 1);
        });
        if (!added.length) {
          flashNotice(failed ? 'Offset Path could not be computed — nothing was changed' : d < 0 ? 'Nothing is left that far inside' : 'Nothing to offset', 2800);
          return;
        }
        endNodeEdit();
        endGradientEdit();
        if (setPathObjects(v.id, out)) setVectorSelection(v.id, added);
        markDirty();
      },
      outlineStroke: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select stroked shapes to outline', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const picked = new Set(sel);
        const out: PathSpec[] = [];
        const added: number[] = [];
        let changed = false;
        let failed = false;
        v.paths.forEach((p, i) => {
          const spec = JSON.parse(JSON.stringify(p)) as PathSpec;
          if (!picked.has(i)) return void out.push(spec);
          const r = outlineStrokeSpecs(spec);
          failed ||= r.failed;
          if (!r.specs.length) {
            added.push(out.push(spec) - 1);
            return;
          }
          changed = true;
          for (const s of r.specs) added.push(out.push(s) - 1);
        });
        if (!changed) {
          flashNotice(failed ? 'Outline Stroke could not be computed — nothing was changed' : 'No stroke to outline', 2600);
          return;
        }
        endNodeEdit();
        endGradientEdit();
        if (setPathObjects(v.id, out)) setVectorSelection(v.id, added);
        markDirty();
      },
      simplify: (tolerance) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to simplify', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        // Computed once up front: the notice reports the saving, and a shape
        // that cannot get simpler pushes no undo step.
        const done = new Map<number, PathSpec>();
        let before = 0;
        let after = 0;
        for (const i of sel) {
          const spec = unwrap(v.paths[i]);
          const s = simplifySpec(spec, tolerance);
          before += anchorCount(spec);
          after += anchorCount(s);
          if (s !== spec) done.set(i, s);
        }
        if (!done.size) return void flashNotice('Already as simple as it gets at this precision', 2600);
        endNodeEdit();
        endGradientEdit();
        // Only the shapes that changed, as one undo step.
        beginPathEdit(v.id);
        previewPathObjects(v.id, new Map([...done].map(([i, s]) => [i, structuredClone(s)])));
        commitPathEdit(v.id, [...done.keys()]);
        flashNotice(`Simplified: ${before} → ${after} points`, 2400);
        markDirty();
      },
      roundCorners: (radius) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to round', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const done = new Map<number, PathSpec>();
        for (const i of sel) {
          const spec = unwrap(v.paths[i]);
          const s = roundSpecCorners(spec, radius);
          if (s !== spec) done.set(i, s);
        }
        if (!done.size) return void flashNotice('No corners to round', 2000);
        endNodeEdit();
        endGradientEdit();
        beginPathEdit(v.id);
        previewPathObjects(v.id, new Map([...done].map(([i, s]) => [i, structuredClone(s)])));
        commitPathEdit(v.id, [...done.keys()]);
        markDirty();
      },
      join: () => {
        // Editing points with points picked (v0.243.0): join those two ends.
        const nt = activeNodeTarget();
        const picked = nt ? liveAnchors(nt.spec) : [];
        if (nt && picked.length) {
          if (picked.length !== 2) return void flashNotice('Select two end points (Shift+click) to join them', 2400);
          if (findLayerMeta(nt.id)?.locked) return void flashNotice('Layer is locked', 2000);
          const r = joinAnchors(structuredClone(unwrap(nt.spec)) as PathSpec, picked[0], picked[1]);
          if (!r.ok) return void flashNotice(r.reason, 2400);
          updatePathObject(nt.id, nt.index, r.spec);
          setSelectedAnchors([]);
          markDirty();
          return;
        }
        const v = activeVector();
        const sel = [...selectedNow()].sort((a, b) => a - b);
        if (!v || !sel.length || sel.length > 2) return void flashNotice('Select one open path to close, or two to join', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const specs = sel.map((i) => structuredClone(unwrap(v.paths[i])) as PathSpec);
        const r = specs.length === 1 ? closeSpec(specs[0]) : joinSpecs(specs[0], specs[1]);
        if (!r.ok) return void flashNotice(r.reason, 2400);
        endNodeEdit();
        endGradientEdit();
        const added = replacePathObjects(v.id, sel, [r.spec], 'front');
        if (added) setVectorSelection(v.id, added);
        markDirty();
      },
      toggleCut: () => {
        if (cutModeLayer()) {
          endCutMode();
          markDirty();
          return;
        }
        const v = activeVector();
        if (!v) return void flashNotice('Cut works on a vector layer — pick one in Layers', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        if (toolState.tool !== 'vselect') setTool('vselect');
        startCutMode(v.id);
        flashNotice('Cut: click an outline to cut the path there · drag across closed shapes to cut them (Alt: straight) · Esc to finish', 3600);
        markDirty();
      },
      average: (axis) => {
        const nt = activeNodeTarget();
        const picked = nt ? liveAnchors(nt.spec) : [];
        if (!nt || picked.length < 2) return void flashNotice('Edit a shape’s points and select two or more of them (Shift+click, or drag a box) to average them', 3000);
        if (findLayerMeta(nt.id)?.locked) return void flashNotice('Layer is locked', 2000);
        updatePathObject(nt.id, nt.index, averageAnchors(structuredClone(unwrap(nt.spec)) as PathSpec, picked, axis));
        markDirty();
      },
      newSymbol: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to make a symbol', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const lib = engine.symbolLibrary();
        const name = nextSymbolName(symbolEntries(lib, allVectorLayers()));
        const made = makeSymbol(sel.map((i) => v.paths[i]), name);
        const picked = new Set(sel);
        let k = 0;
        const out = v.paths.map((p, i) => (picked.has(i) ? made[k++] : JSON.parse(JSON.stringify(p)) as PathSpec));
        endNodeEdit();
        endGradientEdit();
        // The shapes and the library entry change in one undo step (v0.228.7):
        // the library keeps the symbol even once every copy is deleted.
        let ok = false;
        batchHistory(() => {
          ok = setPathObjects(v.id, out);
          if (ok) engine.setSymbolLibrary(upsertSymbol(lib, { id: made[0].symbol!.id, name, master: made }), 'New Symbol');
        });
        if (ok) setVectorSelection(v.id, sel);
        flashNotice(`${name} made — copy, duplicate or Place it; Redefine Symbol updates every copy`, 3000);
        markDirty();
      },
      redefineSymbol: () => {
        const v = activeVector();
        if (!v) return;
        redefineFrom(v.id, selectedNow());
      },
      breakSymbolLink: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.some((i) => v.paths[i].symbol)) return void flashNotice('Select a symbol instance', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const picked = new Set(sel);
        const out = v.paths.map((p, i) => {
          const c = JSON.parse(JSON.stringify(p)) as PathSpec;
          return picked.has(i) ? unlinked(c) : c;
        });
        if (setPathObjects(v.id, out)) setVectorSelection(v.id, sel);
        markDirty();
      },
      placeSymbol: (id) => {
        const master = libraryMaster(engine.symbolLibrary(), allVectorLayers(), id);
        if (!master?.length) return;
        // Centred in the view.
        const c = screenToDocument({ x: viewSize().width / 2, y: viewSize().height / 2 }, viewportState, viewSize(), docSize());
        const b = pathSpecsBounds(master);
        const m = { a: 1, b: 0, c: 0, d: 1, e: c.x - (b ? b.x + b.width / 2 : 0), f: c.y - (b ? b.y + b.height / 2 : 0) };
        const specs = placeInstance(master, m);
        const v = activeVector();
        setTool('vselect');
        if (v && !findLayerMeta(v.id)?.locked) addShapes(v.id, specs);
        else {
          let nid: string | null = null;
          batchHistory(() => {
            nid = createVectorLayer();
            if (nid) addPathObjects(nid, specs);
          });
          if (nid) setVectorSelection(nid, specs.map((_, i) => i));
        }
        markDirty();
      },
      editSymbol: (id) => {
        // A copy to edit through: on the active layer if it has one, else the
        // first in the drawing; never on a locked layer or a locked or hidden
        // copy, which the canvas would not let you pick either.
        const active = documentState.activeLayerId;
        const layers = allVectorLayers().sort((a, b) => Number(b.id === active) - Number(a.id === active));
        for (const l of layers) {
          if (findLayerMeta(l.id)?.locked) continue;
          const index = l.paths.findIndex((p) => p.symbol?.id === id && !!p.symbol.instance && !p.locked && !p.hidden);
          if (index < 0) continue;
          const sym = l.paths[index].symbol!;
          setActiveLayer(l.id);
          setTool('vselect');
          const b = pathSpecsBounds(l.paths.filter((p) => p.symbol?.instance === sym.instance));
          if (b) {
            const c = documentToScreen({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, viewportState, viewSize(), docSize());
            panBy(viewSize().width / 2 - c.x, viewSize().height / 2 - c.y);
          }
          enterSymbolIsolation(l.id, { id, instance: sym.instance }, sym.name);
          setVectorSelection(l.id, [index]);
          flashNotice(`Editing ${sym.name} — every copy updates when you leave (Esc)`, 2600);
          markDirty();
          return;
        }
        flashNotice('No copy to edit — Place one first', 2400);
      },
      renameSymbol: (id, name) => {
        const layers = allVectorLayers();
        const r = renameSymbol(engine.symbolLibrary(), layers, id, name);
        if ([...r.layers.keys()].some((li) => findLayerMeta(layers[li].id)?.locked)) return void flashNotice('A layer with copies is locked', 2400);
        batchHistory(() => {
          for (const [li, paths] of r.layers) setPathObjects(layers[li].id, paths);
          engine.setSymbolLibrary(r.lib, 'Rename Symbol');
        });
        markDirty();
      },
      deleteSymbol: (id) => {
        const layers = allVectorLayers();
        const next = deleteSymbol(symbolEntries(engine.symbolLibrary(), layers).map(({ instances: _n, ...d }) => d), layers, id);
        if (!next) return void flashNotice('Delete or Break Link on its copies first — a symbol in use stays in the library', 2800);
        engine.setSymbolLibrary(next, 'Delete Symbol');
        markDirty();
      },
      // ── Global swatches (v0.245.0; engine/vector/global-swatches.ts) ──
      newSwatch: (opts) => {
        const lib = engine.globalSwatches();
        const color = hexToRgb01(opts?.hex ?? currentHex());
        const sw: GlobalSwatch = { id: newSwatchId(), name: opts?.name?.trim() || nextSwatchName(lib), color };
        const v = activeVector();
        const sel = selectedNow();
        const link = opts?.link && v && sel.length && !findLayerMeta(v.id)?.locked ? opts.link : null;
        batchHistory(() => {
          engine.setGlobalSwatches([...lib, sw], 'New Swatch');
          if (link) editVSelection((spec) => applySwatchTo(spec, link, sw));
        });
        markDirty();
        return sw.id;
      },
      applySwatch: (id, part) => {
        const sw = engine.globalSwatches().find((x) => x.id === id);
        if (!sw) return;
        const v = activeVector();
        if (!v || !selectedNow().length) return void flashNotice('Select shapes with Select Shape (A) to paint them with a swatch', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 1800);
        if (part === 'stroke' && !selectedNow().some((i) => v.paths[i]?.stroke)) return void flashNotice('The selection has no stroke — pick Fill, or give it a stroke first', 2600);
        editVSelection((spec) => applySwatchTo(spec, part, sw));
      },
      editSwatch: (id, hex) => {
        const lib = engine.globalSwatches();
        const at = lib.findIndex((x) => x.id === id);
        if (at < 0) return;
        const from = lib[at].color;
        const to = hexToRgb01(hex);
        if (sameColor(from, to)) return;
        const next = lib.map((x, i) => (i === at ? { ...x, color: to } : x));
        let lockedLeft = 0;
        batchHistory(() => {
          engine.setGlobalSwatches(next, 'Edit Swatch');
          for (const l of allVectorLayers()) {
            const paths = recolorLinked(l.paths, id, from, to);
            if (!paths) continue;
            if (findLayerMeta(l.id)?.locked) lockedLeft++;
            else setPathObjects(l.id, paths);
          }
          // Symbol masters too, so a symbol's copies and master agree.
          const syms = engine.symbolLibrary();
          let symChanged = false;
          const nextSyms = syms.map((d) => {
            const m = recolorLinked(d.master, id, from, to);
            if (!m) return d;
            symChanged = true;
            return { ...d, master: m };
          });
          if (symChanged) engine.setSymbolLibrary(nextSyms, 'Edit Swatch');
        });
        if (lockedLeft) flashNotice(`Shapes on ${lockedLeft} locked layer${lockedLeft === 1 ? '' : 's'} kept their colour and are no longer linked`, 3200);
        markDirty();
      },
      renameSwatch: (id, name) => {
        const lib = engine.globalSwatches();
        const clean = name.trim().slice(0, 60);
        if (!clean || !lib.some((x) => x.id === id)) return;
        engine.setGlobalSwatches(lib.map((x) => (x.id === id ? { ...x, name: clean } : x)), 'Rename Swatch');
        markDirty();
      },
      deleteSwatch: (id) => {
        const lib = engine.globalSwatches();
        const sw = lib.find((x) => x.id === id);
        if (!sw) return;
        batchHistory(() => {
          engine.setGlobalSwatches(lib.filter((x) => x.id !== id), 'Delete Swatch');
          // Linked shapes keep their colour; only the link goes. A locked
          // layer keeps a link to nothing, which is ignored (no swatch).
          for (const l of allVectorLayers()) {
            const paths = recolorLinked(l.paths, id, sw.color, null);
            if (paths && !findLayerMeta(l.id)?.locked) setPathObjects(l.id, paths);
          }
          const syms = engine.symbolLibrary();
          let symChanged = false;
          const nextSyms = syms.map((d) => {
            const m = recolorLinked(d.master, id, sw.color, null);
            if (!m) return d;
            symChanged = true;
            return { ...d, master: m };
          });
          if (symChanged) engine.setSymbolLibrary(nextSyms, 'Delete Swatch');
        });
        markDirty();
      },
      // ── Recolour Artwork (v0.246.0; engine/vector/recolor-artwork.ts) ──
      recolorBegin: () => {
        if (recolorSession) cancelPathEdit(recolorSession.layerId);
        recolorSession = null;
        const v = activeVector();
        const refuse = (msg: string, ms: number) => {
          flashNotice(msg, ms);
          return null;
        };
        if (!v) return refuse('Recolour Artwork works on a vector layer — pick one', 2400);
        if (findLayerMeta(v.id)?.locked) return refuse('Layer is locked', 1800);
        const sel = selectedNow();
        const indices = sel.length ? sel : v.paths.map((_, i) => i);
        const base = indices.map((i) => structuredClone(unwrap(v.paths[i])));
        const rows = collectColors(base);
        if (!rows.length) return refuse(sel.length ? 'The selection has no colours to change' : 'No shapes with colour on this layer', 2400);
        beginPathEdit(v.id);
        recolorSession = { layerId: v.id, indices, base, changed: false };
        return rows;
      },
      recolorPreview: (map) => {
        const r = recolorSession;
        if (!r) return;
        const next = remapColors(r.base, map);
        r.changed = next.some((s, k) => s !== r.base[k]);
        previewPathObjects(r.layerId, new Map(r.indices.map((i, k) => [i, next[k]])));
        markDirty();
      },
      recolorEnd: (commit) => {
        const r = recolorSession;
        recolorSession = null;
        if (!r) return;
        if (commit && r.changed) commitPathEdit(r.layerId, r.indices);
        else cancelPathEdit(r.layerId);
        markDirty();
      },
      // ── Transform Each (v0.252.0; engine/vector/transform-each.ts) ──
      transformEachBegin: () => {
        if (eachSession) cancelPathEdit(eachSession.layerId);
        eachSession = null;
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) {
          flashNotice('Select the shapes to transform, with Select Shape (A)', 2400);
          return null;
        }
        if (findLayerMeta(v.id)?.locked) {
          flashNotice('Layer is locked', 1800);
          return null;
        }
        const base = v.paths.map((p) => structuredClone(unwrap(p)));
        const units = unitsOf(v.tree, base, sel, isolationScope(v.id));
        beginPathEdit(v.id);
        eachSession = { layerId: v.id, indices: [...sel], units, base, preview: null };
        return units.length;
      },
      transformEachPreview: (o, seed) => {
        const s = eachSession;
        if (!s) return;
        const rand = rngFrom(seed);
        s.options = { ...o };
        s.seed = seed;
        s.preview = isEachIdentity(o) ? null : transformEach(s.base, s.units, o, rand);
        previewPathObjects(s.layerId, s.preview ?? new Map(s.indices.map((i) => [i, s.base[i]])));
        markDirty();
      },
      transformEachEnd: (commit, copy) => {
        const s = eachSession;
        eachSession = null;
        if (!s) return;
        if (!commit || !s.preview) {
          cancelPathEdit(s.layerId);
        } else if (copy) {
          // The originals stay; the transformed copies go on top, selected.
          cancelPathEdit(s.layerId);
          addShapes(s.layerId, [...s.preview.keys()].sort((a, b) => a - b).map((i) => s.preview!.get(i)!));
        } else commitPathEdit(s.layerId, [...s.preview.keys()]);
        if (commit && s.preview && s.options) againStep = { kind: 'each', options: s.options, seed: s.seed ?? 0, copy };
        markDirty();
      },
      // ── Transform Again (Ctrl+D, v0.252.11; engine/vector/transform-again.ts) ──
      transformAgain: () => {
        const step = againStep;
        const v = activeVector();
        const sel = selectedNow();
        if (!step) {
          flashNotice('Nothing to repeat yet: move, scale, turn or Transform Each the selection first', 2800);
          return false;
        }
        if (!v || !sel.length) {
          flashNotice('Select the shapes to transform, with Select Shape (A)', 2400);
          return false;
        }
        if (findLayerMeta(v.id)?.locked) {
          flashNotice('Layer is locked', 1800);
          return false;
        }
        const base = v.paths.map((p) => structuredClone(unwrap(p)));
        let out: Map<number, PathSpec>;
        if (step.kind === 'each') {
          out = transformEach(base, unitsOf(v.tree, base, sel, isolationScope(v.id)), step.options, rngFrom(step.seed));
        } else {
          const now = geometryBox(sel.map((i) => base[i]));
          if (!now) return false;
          const m = againMap(step.map, step.box, now);
          out = new Map(sel.map((i) => [i, affinePathSpec(base[i], m)]));
          step.box = now; // the next repeat measures from here
        }
        if (!out.size) return false;
        if (step.copy) {
          addShapes(v.id, [...out.keys()].sort((a, b) => a - b).map((i) => out.get(i)!));
        } else {
          beginPathEdit(v.id);
          previewPathObjects(v.id, out);
          commitPathEdit(v.id, [...out.keys()]);
        }
        markDirty();
        return true;
      },
      // ── Connectors (v0.254.0): route and corner radius of the selected ones;
      // the layer's settle step routes them again on commit.
      setConnectorRoute: (route, radius) => {
        editVSelectionAt(selectedNow(), (spec) => {
          if (!isConnector(spec)) return spec;
          const c = { ...spec.connector!, route };
          if (radius !== undefined) {
            if (radius > 0) c.radius = radius;
            else delete c.radius;
          }
          return sameSpec(c, spec.connector) ? spec : { ...spec, connector: c };
        });
      },
      setConnectorJumps: (on) => {
        editVSelectionAt(selectedNow(), (spec) => {
          if (!isConnector(spec) || !!spec.connector!.jumps === on) return spec;
          const c = { ...spec.connector! };
          if (on) c.jumps = true;
          else delete c.jumps;
          return { ...spec, connector: c };
        });
      },
      setConnectorLabel: (text, size) => {
        const v = activeVector();
        if (!v || findLayerMeta(v.id)?.locked) return;
        const conn = selectedNow()
          .map((i) => v.paths[i])
          .find((p) => p && isConnector(p) && p.id);
        if (conn?.id) void setConnectorLabel(v.id, conn.id, text, size).then((ok) => ok && markDirty());
      },
      // ── Width (v0.248.0) ──
      toggleWidth: () => {
        if (widthModeLayer()) {
          endWidthMode();
          markDirty();
          return;
        }
        const v = activeVector();
        if (!v) return void flashNotice('Width works on a vector layer — pick one in Layers', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        if (toolState.tool !== 'vselect') setTool('vselect');
        startWidthMode(v.id);
        flashNotice('Width: drag on a stroke to make it wider or thinner there · Alt+click a width point to remove it · Esc to finish', 3600);
        markDirty();
      },
      applyWidthProfile: (profile) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes with a plain stroke to give them a width profile', 2400);
        const plain = sel.filter((i) => v.paths[i]?.stroke?.kind === 'plain');
        if (!plain.length) return void flashNotice('Width profiles work on plain strokes — set the stroke to Plain first', 2600);
        const widths = WIDTH_PROFILES[profile]?.widths;
        editVSelectionAt(plain, (spec) => {
          const s = spec.stroke!;
          const next = withWidths(s, widths);
          return JSON.stringify(next.widths) === JSON.stringify(s.widths) ? spec : { ...spec, stroke: next };
        });
      },
      // ── Appearance stack (v0.250.0) ──
      editEffects: (edit) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to change their effects', 2200);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        editVSelectionAt(sel, (spec) => {
          const next = edit([...(spec.effects ?? [])], spec);
          if (!next) return spec;
          if (JSON.stringify(next) === JSON.stringify(spec.effects ?? [])) return spec;
          const { effects: _e, ...rest } = spec;
          void _e;
          return next.length ? { ...rest, effects: next } : rest;
        });
      },
      editAppearance: (edit) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to change their appearance', 2200);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        editVSelectionAt(sel, (spec) => {
          const next = edit(stackOf(spec), spec);
          if (!next) return spec;
          const out = withAppearance(spec, next);
          return JSON.stringify(out.appearance ?? null) === JSON.stringify(spec.appearance ?? null) ? spec : out;
        });
      },
      expandAppearance: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to expand their appearance', 2200);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
        const picked = new Set(sel);
        const out: PathSpec[] = [];
        const added: number[] = [];
        let changed = false;
        let droppedShadow = false;
        let tooFine = false;
        let failed = false;
        v.paths.forEach((p, i) => {
          const spec = JSON.parse(JSON.stringify(p)) as PathSpec;
          if (!picked.has(i) || !canExpand(spec)) {
            if (picked.has(i)) added.push(out.length);
            out.push(spec);
            return;
          }
          if (expandDropsShadow(spec)) droppedShadow = true;
          // A pattern fill (v0.266.0) becomes its tiles' shapes, cut to the shape.
          const parts: PathSpec[] = [];
          let fine = true;
          for (const s of expandAppearance(spec)) {
            const r = expandPatternFill(s);
            if (!r) parts.push(s);
            else if (r.tooMany) fine = false;
            else {
              failed ||= r.failed;
              parts.push(...r.specs);
            }
          }
          if (!fine) {
            tooFine = true;
            added.push(out.push(spec) - 1);
            return;
          }
          changed = true;
          for (const s of parts) added.push(out.push(s) - 1);
        });
        if (!changed) return void flashNotice(tooFine ? 'The pattern is too fine to expand — scale it up first' : 'No extra fills, strokes or roughen to expand', 2600);
        endNodeEdit();
        endGradientEdit();
        if (setPathObjects(v.id, out)) setVectorSelection(v.id, added);
        markDirty();
        if (droppedShadow) flashNotice('Expanded. The drop shadow cannot be a shape and was removed (undo to keep it)', 3600);
        else if (tooFine) flashNotice('Expanded — a pattern too fine to expand was left as it is', 3200);
        else if (failed) flashNotice('Expanded — some pattern pieces could not be cut and were left out', 3200);
      },
      // ── Live corners (v0.247.0) ──
      cornerRadius: () => {
        const t = cornerTargets();
        if (!t) return null;
        let r: number | null | undefined;
        for (const { spec, refs } of t.items) {
          for (const ref of refs) {
            const v = spec.subpaths[ref.subIdx]?.anchors[ref.anchorIdx]?.radius ?? 0;
            if (r === undefined) r = v;
            else if (Math.abs(r! - v) > 1e-6) return { value: null, count: t.count };
          }
        }
        return { value: r ?? 0, count: t.count };
      },
      setCornerRadius: (radius) => {
        const t = cornerTargets();
        const v = activeVector();
        if (!t || !v) return void flashNotice('Select shapes with corners, or corner points while editing points', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 1800);
        const byIndex = new Map(t.items.map((it) => [it.index, it.refs]));
        editVSelectionAt([...byIndex.keys()], (spec, i) => setCornerRadius(spec, byIndex.get(i)!, radius));
      },
      selectSame: (kind) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select a shape first: Select Same picks the shapes that match it', 2400);
        const off = unpickable(v);
        const hits = sameAs(v.paths, sel, kind, (i) => off.has(v.paths[i]?.id ?? ''));
        const label = SAME_KINDS.find((k) => k.kind === kind)?.label.toLowerCase() ?? kind;
        if (!hits.length) return void flashNotice(`The selection has no ${label} to match`, 2200);
        const next = selectableUnits(v, hits);
        setVectorSelection(v.id, next);
        flashNotice(`${next.length} shape${next.length === 1 ? '' : 's'} with the same ${label}`, 1800);
        markDirty();
      },
      selectSwatchUsers: (id) => {
        const lib = engine.globalSwatches();
        const v = activeVector();
        if (!v) return void flashNotice('Pick a vector layer to select its shapes', 2000);
        const hits = v.paths.flatMap((spec, i) =>
          linkedSwatch(spec, 'fill', lib)?.id === id || linkedSwatch(spec, 'stroke', lib)?.id === id ? [i] : [],
        );
        if (!hits.length) return void flashNotice('No shape on this layer uses that swatch', 2000);
        if (toolState.tool !== 'vselect') setTool('vselect');
        setVectorSelection(v.id, hits);
        markDirty();
      },
      typeOnPath: async () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || sel.length !== 1) return void flashNotice('Select one shape to put type on', 2000);
        const sub = geometryOf(v.paths[sel[0]]).find((s) => s.anchors.length >= 2);
        if (!sub) return void flashNotice('That shape has no path to follow', 2000);
        // The text's anchor is the path's first point; the path is stored
        // relative to it, in ems (engine/text/text-on-path.ts).
        const origin = { x: sub.anchors[0].x, y: sub.anchors[0].y };
        const st = textState.style;
        // Linked to the shape (v0.228.6): editing the shape moves the text.
        const shapeId = engine.linkShape(v.id, sel[0]);
        const spec: TextSpec = {
          ...st,
          bgColor: undefined,
          balloon: undefined,
          text: 'Type on a path',
          color: currentHex(),
          x: origin.x,
          y: origin.y,
          rotation: 0,
          onPath: {
            path: toTextPath(sub, origin, st.fontSizePx),
            start: 0,
            ...(shapeId ? { source: { layer: v.id, shape: shapeId } } : {}),
          },
        };
        await ensureFontReady(spec);
        endNodeEdit();
        endGradientEdit();
        const id = createTextLayer(spec); // a new text layer above the shapes
        if (!id) return;
        setTool('text');
        setActiveText({ layerId: id, objIndex: 0 });
        revealPropertiesPanel(); // its Path row: start, Flip, Release
        // Straight into typing, the placeholder selected so the first key replaces it.
        setTextEdit({ x: spec.x, y: spec.y, layerId: id, objIndex: 0, baseSpec: spec });
        queueMicrotask(() => {
          const el = textEditEl;
          if (!el) return;
          el.focus();
          const range = document.createRange();
          range.selectNodeContents(el);
          const s = window.getSelection();
          s?.removeAllRanges();
          s?.addRange(range);
        });
        markDirty();
      },
      setShapeLook: (patch) =>
        editVSelectionAt(selectedNow(), (spec) => {
          const out = { ...spec };
          if (patch.opacity !== undefined) {
            const o = Math.max(0, Math.min(1, patch.opacity));
            if (o >= 1) delete out.opacity;
            else out.opacity = o;
          }
          if (patch.blend !== undefined) {
            if (patch.blend === 'normal') delete out.blend;
            else out.blend = patch.blend;
          }
          return out.opacity === spec.opacity && out.blend === spec.blend ? spec : out;
        }),
      distortInfo: () => {
        void documentState.layers; // track edits
        const t = distortLattice();
        return t?.stored ? { mode: t.env.mode, rows: t.env.rows, cols: t.env.cols } : null;
      },
      relatticeDistort: (mode, rows, cols) => {
        const t = distortLattice();
        if (!t?.stored) return false;
        const next = relattice(t.env, mode, rows, cols);
        return editVSelectionAt(t.sel, (spec) => (envelopeOf(spec) ? withEnvelope(spec, next) : spec));
      },
      resetDistort: () => editVSelectionAt(selectedNow(), (spec) => withoutEnvelope(spec)),
      puppetInfo: () => {
        void documentState.layers; // track edits
        const t = puppetTarget();
        return t?.stored ? { pins: t.w.pins.length, picked: pickedPin(t), stretch: !!t.w.stretch } : null;
      },
      setPuppetStretch: (on) => {
        const t = puppetTarget();
        if (!t?.stored || !!t.w.stretch === on) return false;
        const { stretch: _s, ...rest } = t.w;
        void _s;
        return setSelectionPuppet(t, on ? { ...rest, stretch: true } : rest);
      },
      puppetCommand: (kind) => {
        const t = puppetTarget();
        if (!t?.stored) return false;
        if (kind === 'remove-pin') {
          const k = pickedPin(t);
          if (k < 0) return false;
          setPuppetPick(null);
          return setSelectionPuppet(t, removePuppetPin(t.w, k));
        }
        if (kind === 'reset') return setSelectionPuppet(t, resetPins(t.w));
        setPuppetPick(null);
        if (kind === 'remove') return setSelectionPuppet(t, null);
        // Expand: the outline as drawn becomes the points (corners, Roughen
        // and any envelope under the warp are made real with it).
        return editVSelectionAt(t.sel, (spec) => (puppetOf(spec) ? bakeCorners(spec) : storedPuppet(spec) ? withoutPuppet(spec) : spec));
      },
      perspectiveInfo: () => {
        void documentState.layers; // track edits
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return null;
        const specs = sel.map((i) => v.paths[i]).filter(Boolean);
        const marks = specs.map((sp) => onPlane(envelopeOf(sp)));
        const on = marks.filter((m): m is PlaneMark => !!m);
        const same = on.length === specs.length && on.every((m) => m.axis === on[0].axis && m.offset === on[0].offset);
        return { onPlane: on.length, selected: specs.length, axis: same ? on[0].axis : null, depth: same ? on[0].offset : null };
      },
      attachToPlane: () => {
        const v = activeVector();
        const g = perspGrid();
        if ('why' in g) {
          flashNotice(g.why, 3200);
          return false;
        }
        if (!v || findLayerMeta(v.id)?.locked) return false;
        const sel = selectedNow().filter((i) => !madeShape(v.paths[i]));
        if (!sel.length) return false;
        // Each selected unit (a group, or a shape) goes on as one piece.
        const next = new Map<number, PathSpec>();
        let missed = 0;
        for (const unit of unitsOf(v.tree, v.paths, sel, isolationScope(v.id))) {
          const put = attachSpecs(v.paths, unit, g.cam, toolState.perspectivePlane);
          if (put) for (const [i, sp] of put) next.set(i, sp);
          else missed++;
        }
        if (missed) flashNotice(`${missed === 1 ? 'One piece is' : `${missed} pieces are`} past the ${planeName(toolState.perspectivePlane, g.kind)} plane's horizon and stayed off it`, 3200);
        if (!next.size) return false;
        beginPathEdit(v.id);
        previewPathObjects(v.id, next);
        commitPathEdit(v.id, [...next.keys()]);
        markDirty();
        return true;
      },
      setPlaneDepth: (depth) => {
        if (!Number.isFinite(depth)) return false;
        let refused = false;
        const ok = editVSelectionAt(selectedNow(), (spec) => {
          const env = envelopeOf(spec);
          const mark = onPlane(env);
          if (!env || !mark || mark.offset === depth) return spec;
          const next = planeAtDepth(env, mark, depth);
          if (!next) {
            refused = true;
            return spec;
          }
          return withEnvelope(spec, next);
        });
        if (refused) flashNotice('That depth takes it past the horizon', 2400);
        return ok;
      },
      releasePerspective: () =>
        // The outline as drawn becomes the points (as Distort's Expand does).
        editVSelectionAt(selectedNow(), (spec) => (onPlane(envelopeOf(spec)) ? bakeCorners(spec) : spec)),
      expandDistort: () =>
        editVSelectionAt(selectedNow(), (spec) => {
          if (!envelopeOf(spec)) return spec;
          // The outline as drawn becomes the points: live corners and Roughen
          // are under the envelope, so they are made real with it.
          return bakeCorners(spec);
        }),
      transformShapes: (map) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length || findLayerMeta(v.id)?.locked) return false;
        if (isIdentityMap(map)) return false;
        const base = sel.map((i) => ({ index: i, spec: structuredClone(unwrap(v.paths[i])) as PathSpec }));
        beginPathEdit(v.id);
        previewPathObjects(v.id, new Map(base.map((b) => [b.index, affinePathSpec(structuredClone(b.spec), map)])));
        commitPathEdit(v.id, sel);
        rememberMap(map, base, false);
        markDirty();
        return true;
      },
      moveShapes: (offsets) => {
        const v = activeVector();
        if (!v || findLayerMeta(v.id)?.locked) return false;
        const moves = [...offsets].filter(([i, d]) => i >= 0 && i < v.paths.length && (Math.abs(d.dx) > 1e-9 || Math.abs(d.dy) > 1e-9));
        if (!moves.length) return false;
        beginPathEdit(v.id);
        previewPathObjects(v.id, new Map(moves.map(([i, d]) => [i, affinePathSpec(JSON.parse(JSON.stringify(v.paths[i])) as PathSpec, { a: 1, b: 0, c: 0, d: 1, e: d.dx, f: d.dy })])));
        commitPathEdit(v.id, moves.map(([i]) => i));
        markDirty();
        return true;
      },
      toggleShapeBuilder: () => {
        const v = activeVector();
        if (activeBuilder()) endShapeBuilder();
        else if (v && selectedNow().length >= 2) {
          if (findLayerMeta(v.id)?.locked) return void flashNotice('Layer is locked', 2000);
          const f = shapeFaces(selectedNow().map((i) => JSON.parse(JSON.stringify(v.paths[i])) as PathSpec));
          if (f.tooMany) return void flashNotice(`Shape Builder takes up to ${DIVIDE_MAX} shapes at a time`, 2800);
          startShapeBuilder(v.id);
        } else flashNotice('Select two or more shapes (Shift+click) for Shape Builder', 2400);
        markDirty();
      },
      pathfinder: (op) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || sel.length < 2) {
          flashNotice('Select two or more shapes (Shift+click) for Pathfinder', 2400);
          return;
        }
        if (findLayerMeta(v.id)?.locked) {
          flashNotice('Layer is locked', 2000);
          return;
        }
        const specs = sel.map((i) => JSON.parse(JSON.stringify(v.paths[i])) as PathSpec);
        const r = pathfinder(specs, op);
        if (r.failed) {
          flashNotice('Pathfinder could not combine these shapes — nothing was changed', 3200);
          return;
        }
        if (r.tooMany) {
          flashNotice(`Divide takes up to ${DIVIDE_MAX} shapes at a time`, 2800);
          return;
        }
        if (!r.specs.length) {
          flashNotice(op === 'intersect' ? 'These shapes do not overlap — nothing to keep' : 'Nothing would be left — nothing was changed', 2800);
          return;
        }
        endNodeEdit();
        endGradientEdit();
        const added = replacePathObjects(v.id, sel, r.specs, op === 'subtract' ? 'back' : 'front');
        if (added) setVectorSelection(v.id, added);
        markDirty();
      },
      toggleGradient: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (activeGradTarget()) endGradientEdit();
        else if (v && sel.length === 1 && (v.paths[sel[0]].fill?.gradient || hasField(v.paths[sel[0]].fill))) startGradientEdit(v.id, sel[0]);
        else flashNotice('Select one shape with a gradient fill to aim it', 2400);
        markDirty();
      },
      toggleNodes: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (activeNodeTarget()) endNodeEdit();
        else if (v && sel.length === 1) startNodeEdit(v.id, sel[0]);
        else flashNotice('Select one shape to edit its points', 2400);
        markDirty();
      },
      arrange: (dir) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return;
        const moved = arrangePathObjects(v.id, sel, dir, isolationScope(v.id));
        if (moved) setVectorSelection(v.id, moved); // the selection follows its shapes
        markDirty();
      },
      group: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to group', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = groupPathObjects(v.id, sel, isolationScope(v.id));
        if (members) {
          setVectorSelection(v.id, members);
          flashNotice(`Grouped ${members.length} shape${members.length === 1 ? '' : 's'}`, 1600);
        }
        markDirty();
      },
      ungroup: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return;
        if (!ungroupPathObjects(v.id, sel, isolationScope(v.id))) flashNotice('No group in the selection', 2000);
        markDirty();
      },
      makeClip: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || sel.length < 2) return void flashNotice('Select a shape on top and what it should clip', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = makeClippingMask(v.id, sel, isolationScope(v.id));
        if (members) setVectorSelection(v.id, members);
        else flashNotice('The topmost selected item must be a single shape (the clip path)', 3000);
        markDirty();
      },
      releaseClip: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return;
        if (!releaseClippingMask(v.id, sel, isolationScope(v.id))) flashNotice('No clipping mask in the selection', 2000);
        markDirty();
      },
      blendInfo: () => {
        // Tracked: re-read when the shapes or groups change.
        void documentState.layers;
        const b = selectedBlend();
        if (!b) return null;
        return { group: b.group.id, name: b.group.name, options: b.options, ends: b.ends.length, steps: b.steps };
      },
      makeBlend: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || sel.length < 2) return void flashNotice('Select two or more shapes to blend between them', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = blendOp(v.id, { kind: 'make', indices: sel, scope: isolationScope(v.id) });
        if (members) setVectorSelection(v.id, members);
        else flashNotice('Blend needs two or more single shapes (not groups or steps of another blend)', 3000);
        markDirty();
      },
      setBlendOptions: (patch) => {
        const v = activeVector();
        const b = selectedBlend();
        if (!v || !b) return;
        const members = blendOp(v.id, { kind: 'options', group: b.group.id, patch });
        if (members) setVectorSelection(v.id, members);
        markDirty();
      },
      blendCommand: (kind) => {
        const v = activeVector();
        const b = selectedBlend();
        if (!v || !b) return void flashNotice('Select a blend first', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        if (kind === 'spine') {
          const inBlend = new Set(b.ids);
          const path = selectedNow().find((i) => v.paths[i]?.id && !inBlend.has(v.paths[i].id!));
          if (path === undefined) return void flashNotice('Replace Spine: select the blend and the path its steps should follow', 3000);
          const members = blendOp(v.id, { kind: 'spine', group: b.group.id, index: path });
          if (members) setVectorSelection(v.id, members);
          markDirty();
          return;
        }
        const members = blendOp(v.id, { kind, group: b.group.id });
        if (!members) {
          if (kind === 'straight') flashNotice('The blend already runs in a straight line', 2000);
          return;
        }
        if (kind === 'release' || kind === 'expand') {
          const kept = new Set(b.ends.map((e) => e.id));
          setVectorSelection(v.id, kind === 'release' ? members.filter((i) => kept.has(v.paths[i]?.id)) : members);
          flashNotice(kind === 'release' ? 'Blend released — the steps are gone, the ends stay grouped' : 'Blend expanded — the steps are plain shapes now', 2400);
        } else setVectorSelection(v.id, members);
        markDirty();
      },
      makeArtBrush: (kind: ArtBrushKind) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select the artwork for the brush first', 2400);
        // The shapes as drawn, each paint its own part (stacks, arrowheads,
        // other brushes and live corners made plain). Textured Brush
        // strokes are left out: a brush's art is vector.
        const parts = sel.flatMap((i) => {
          const spec = v.paths[i];
          if (!spec || spec.hidden) return [];
          return paintsOf(bakeCorners(spec)).filter((p) => p.fill || p.stroke?.kind === 'plain');
        });
        const label = kind === 'art' ? 'Art Brush' : kind === 'scatter' ? 'Scatter Brush' : 'Pattern Brush';
        const lib = engine.artBrushes();
        let n = 1;
        while (lib.some((b) => b.name === `${label} ${n}`)) n++;
        const art = artFromShapes(parts, kind, `${label} ${n}`, `b-${Math.random().toString(36).slice(2, 10)}`);
        if (!art) return void flashNotice('A brush needs shapes with a fill or a plain stroke', 2600);
        engine.setArtBrushes([...lib, art], 'New Brush');
        // Picked for the next strokes; the selection itself is not restyled.
        loadVectorStyle({ stroke: 'plain', art: art.id });
        flashNotice(`Made “${art.name}” — draw a line with it, or pick it in Brush for a selected line`, 3200);
        markDirty();
      },
      setFillPattern: (id) => {
        const def = patternPreset(id) ?? engine.fillPatterns().find((p) => p.id === id);
        if (!def) return;
        const from = hexToRgb01(currentHex());
        editVSelection((spec) => withPatternFill(spec, def, from));
        endGradientEdit();
      },
      setPatternPlacement: (patch) => {
        editVSelection((spec) => (hasPattern(spec.fill) ? { ...spec, fill: withPlacement(spec.fill, patch) } : spec));
      },
      setPatternColorize: (tintOn) => {
        editVSelection((spec) => {
          const f = spec.fill;
          if (!hasPattern(f)) return spec;
          const { colorize: _c, ...rest } = f.pattern;
          void _c;
          return { ...spec, fill: { ...f, pattern: tintOn ? { ...rest, colorize: 'tint' } : rest } };
        });
      },
      makePattern: (gap = 0) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select the artwork for the pattern first', 2400);
        // The shapes as drawn, each paint its own part, as for a brush.
        const parts = sel.flatMap((i) => {
          const spec = v.paths[i];
          if (!spec || spec.hidden) return [];
          return paintsOf(bakeCorners(spec)).filter((p) => p.fill || p.stroke?.kind === 'plain');
        });
        const lib = engine.fillPatterns();
        let n = 1;
        while (lib.some((b) => b.name === `Pattern ${n}`)) n++;
        const def = patternFromShapes(parts, `Pattern ${n}`, `p-${Math.random().toString(36).slice(2, 10)}`, gap);
        if (!def) return void flashNotice('A pattern needs shapes with a fill or a plain stroke', 2600);
        engine.setFillPatterns([...lib, def], 'New Pattern');
        flashNotice(`Made “${def.name}” — pick it in Fill: Pattern for a selected shape`, 3200);
        markDirty();
      },
      renamePattern: (id, name) => {
        const clean = name.trim().slice(0, 64);
        const lib = engine.fillPatterns();
        if (!clean || !lib.some((p) => p.id === id)) return;
        const sel = selectedNow();
        engine.batchHistory(() => {
          if (sel.length) {
            editVSelection((spec) => (hasPattern(spec.fill) && spec.fill.pattern.id === id ? { ...spec, fill: { ...spec.fill, pattern: { ...spec.fill.pattern, name: clean } } } : spec));
          }
          engine.setFillPatterns(lib.map((p) => (p.id === id ? { ...p, name: clean } : p)), 'Rename Pattern');
        }, 'Rename Pattern');
        markDirty();
      },
      deletePattern: (id) => {
        const lib = engine.fillPatterns();
        if (!lib.some((p) => p.id === id)) return;
        engine.setFillPatterns(lib.filter((p) => p.id !== id), 'Delete Pattern');
        flashNotice('Pattern deleted — shapes filled with it keep their copy', 2400);
        markDirty();
      },
      deleteArtBrush: (id) => {
        const lib = engine.artBrushes();
        if (!lib.some((b) => b.id === id)) return;
        engine.setArtBrushes(lib.filter((b) => b.id !== id), 'Delete Brush');
        if (vectorStyle.art === id) loadVectorStyle({ art: 'none' });
        flashNotice('Brush deleted — lines drawn with it keep their copy', 2400);
        markDirty();
      },
      repeatInfo: () => {
        void documentState.layers;
        const r = selectedRepeat();
        if (!r) return null;
        return { group: r.group.id, name: r.group.name, options: r.options, sources: r.sources, copies: r.copies };
      },
      makeRepeat: (kind) => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select shapes to repeat first', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        // A selection inside a repeat changes that repeat's layout.
        const r = selectedRepeat();
        if (r && sel.every((i) => r.ids.includes(v.paths[i]?.id ?? ''))) {
          const members = repeatOp(v.id, { kind: 'options', group: r.group.id, patch: { kind } });
          if (members) setVectorSelection(v.id, members);
          markDirty();
          return;
        }
        const members = repeatOp(v.id, { kind: 'make', indices: sel, scope: isolationScope(v.id), options: { kind } });
        if (members) setVectorSelection(v.id, members);
        else flashNotice('Repeat needs shapes (not steps of a blend or copies of another repeat)', 3000);
        markDirty();
      },
      setRepeatOptions: (patch) => {
        const v = activeVector();
        const r = selectedRepeat();
        if (!v || !r) return;
        const members = repeatOp(v.id, { kind: 'options', group: r.group.id, patch });
        if (members) setVectorSelection(v.id, members);
        markDirty();
      },
      repeatCommand: (kind) => {
        const v = activeVector();
        const r = selectedRepeat();
        if (!v || !r) return void flashNotice('Select a repeat first', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const sources = new Set(r.ids.filter((id) => !v.paths.find((p) => p.id === id)?.repeatCopy));
        const members = repeatOp(v.id, { kind, group: r.group.id });
        if (!members) return;
        setVectorSelection(v.id, kind === 'release' ? members.filter((i) => sources.has(v.paths[i]?.id ?? '')) : members);
        flashNotice(kind === 'release' ? 'Repeat released — the copies are gone, the shapes stay grouped' : 'Repeat expanded — the copies are plain shapes now', 2400);
        markDirty();
      },
      livePaintInfo: () => {
        void documentState.layers;
        const r = selectedLivePaint();
        const v = activeVector();
        if (!r || !v) return null;
        return { group: r.group.id, name: r.group.name, gap: r.gap, areas: livePaintFaceCount(v.paths, r.group.id) };
      },
      solidInfo: () => {
        void documentState.layers; // track edits
        const r = selectedSolid();
        const v = activeVector();
        if (!r || !v) return null;
        return { group: r.group.id, name: r.group.name, options: r.o, faces: solidFaceCount(v.paths, r.group.id) };
      },
      makeSolid: (kind) => {
        const v = activeVector();
        const sel = selectedNow().filter((i) => v && !madeShape(v.paths[i]));
        if (!v || !sel.length) return void flashNotice('Select shapes to make 3D first', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = solidOp(v.id, { kind: 'make', indices: sel, scope: isolationScope(v.id), options: { kind } });
        if (members) setVectorSelection(v.id, members);
        else flashNotice('3D needs shapes (not made ones: blend steps, copies or areas)', 3000);
        markDirty();
      },
      setSolidOptions: (patch) => {
        const v = activeVector();
        const r = selectedSolid();
        if (!v || !r) return;
        const members = solidOp(v.id, { kind: 'options', group: r.group.id, patch });
        if (members) setVectorSelection(v.id, members);
        markDirty();
      },
      solidCommand: (kind) => {
        const v = activeVector();
        const r = selectedSolid();
        if (!v || !r) return void flashNotice('Select a 3D solid first', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = solidOp(v.id, { kind, group: r.group.id });
        if (!members) return;
        setVectorSelection(v.id, members);
        flashNotice(kind === 'release' ? '3D released — the flat shapes are back' : '3D expanded — the faces are plain shapes now', 2600);
        markDirty();
      },
      makeLivePaint: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return void flashNotice('Select the lines to paint first', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = livePaintOp(v.id, { kind: 'make', indices: sel, scope: isolationScope(v.id) });
        if (members) {
          setVectorSelection(v.id, members);
          flashNotice('Live Paint group made — tap an area with the Live Paint Bucket to colour it', 2800);
        } else flashNotice('Live Paint needs shapes (not made ones: blend steps, copies or areas)', 3000);
        markDirty();
      },
      setLivePaintGap: (gap) => {
        const v = activeVector();
        const r = selectedLivePaint();
        if (!v || !r) return;
        const members = livePaintOp(v.id, { kind: 'options', group: r.group.id, patch: { gap } });
        if (members) setVectorSelection(v.id, members);
        markDirty();
      },
      livePaintCommand: (kind) => {
        const v = activeVector();
        const r = selectedLivePaint();
        if (!v || !r) return void flashNotice('Select a Live Paint group first', 2000);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const members = livePaintOp(v.id, { kind, group: r.group.id });
        if (!members) return;
        setVectorSelection(v.id, members);
        flashNotice(kind === 'release' ? 'Live Paint released — the colour is gone, the lines stay grouped' : 'Live Paint expanded — the coloured areas are plain shapes now', 2600);
        markDirty();
      },
      makeCompound: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || sel.length < 2) return void flashNotice('Select two or more shapes to make a compound path', 2400);
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        const spec = makeCompound(sel.map((i) => JSON.parse(JSON.stringify(v.paths[i])) as PathSpec));
        if (!spec) return;
        const added = replacePathObjects(v.id, sel, [spec], 'front');
        if (added) setVectorSelection(v.id, added);
        markDirty();
      },
      releaseCompound: () => {
        const v = activeVector();
        const sel = selectedNow();
        if (!v || !sel.length) return;
        if (findLayerMeta(v.id)?.locked) return void flashNotice('The layer is locked', 2000);
        // Each compound in place, in one undo step.
        let changed = false;
        const next: PathSpec[] = [];
        const picked = new Set(sel);
        v.paths.forEach((p, i) => {
          const pieces = picked.has(i) ? releaseCompound(JSON.parse(JSON.stringify(p)) as PathSpec) : null;
          if (pieces) {
            changed = true;
            next.push(...pieces);
          } else next.push(JSON.parse(JSON.stringify(p)) as PathSpec);
        });
        if (!changed) return void flashNotice('No compound path in the selection', 2000);
        if (setPathObjects(v.id, next)) clearVectorSelection();
        markDirty();
      },
    });
    onCleanup(() => {
      registerStyleEditor(null);
      registerArtEditor(null);
      registerVectorSelectionActions(null);
    });
    // Picking an object shows its style in the bar (Illustrator does the same),
    // without writing it back.
    // The style is read field by field, so an undo of a restyle puts the bar
    // back: the layer list updates in place, so the object is the same one.
    createEffect(
      on(
        () => {
          const sel = vectorSelection();
          const v = activeVector();
          const spec = sel && v && sel.layerId === v.id ? v.paths[sel.indices[0]] : undefined;
          return spec ? JSON.stringify(styleFromSpec(spec)) : '';
        },
        (style) => {
          if (style) loadVectorStyle(JSON.parse(style));
        },
      ),
    );
    // The first selected shape's fill pattern, for the Fill pickers (v0.266.0).
    createEffect(
      on(
        () => {
          const sel = vectorSelection();
          const v = activeVector();
          const f = sel && v && sel.layerId === v.id && toolState.tool === 'vselect' ? v.paths[sel.indices[0]]?.fill : undefined;
          return hasPattern(f) ? JSON.stringify(f.pattern) : '';
        },
        (p) => setSelectedPatternView(p ? JSON.parse(p) : null),
      ),
    );
    // The first selected shape's brush, for the bar's Brush options (v0.265.0).
    createEffect(
      on(
        () => {
          const sel = vectorSelection();
          const v = activeVector();
          const s = sel && v && sel.layerId === v.id && toolState.tool === 'vselect' ? v.paths[sel.indices[0]]?.stroke : undefined;
          return hasArt(s) ? JSON.stringify(s.art) : '';
        },
        (art) => setSelectedArtView(art ? JSON.parse(art) : null),
      ),
    );
    // Another layer, or another tool, ends the selection.
    createEffect(
      on(
        () => [documentState.activeLayerId, toolState.tool] as const,
        ([id, tool]) => {
          const sel = untrack(vectorSelection);
          if (sel && (sel.layerId !== id || tool !== 'vselect')) clearVectorSelection();
          const iso = untrack(vectorIsolation);
          if (iso && (iso.layerId !== id || tool !== 'vselect')) exitIsolation();
          const cl = untrack(cutModeLayer);
          if (cl && (cl !== id || tool !== 'vselect')) endCutMode();
          const wl = untrack(widthModeLayer);
          if (wl && (wl !== id || tool !== 'vselect')) endWidthMode();
        },
        { defer: true },
      ),
    );

    /** Dashed boxes round the selected objects (overlay, screen space), and
     *  the marquee while it is dragged. */
    /**
     * While moving or resizing shapes: how far they moved (Δx, Δy) or their new
     * size (W × H), in the Guides panel's units — Illustrator's measurement
     * label (v0.239.5). Next to the live selection box, screen aligned.
     */
    const drawDragLabel = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'vselect') return;
      const fmt = (v: number) => `${v < 0 ? '−' : ''}${formatLength(Math.abs(v), guidesState.units, props.dpi)}`;
      let text = '';
      if (vselMove?.moved && vselMove.last) {
        text = `Δx ${fmt(vselMove.last.x - vselMove.from.x)}   Δy ${fmt(vselMove.last.y - vselMove.from.y)}`;
      } else if (vselXform?.moved && vselXform.handle !== 'rot') {
        const b = vselBox();
        if (b) text = `W ${fmt(b.width)}   H ${fmt(b.height)}`;
      } else if (vselXform?.moved && vselXform.handle === 'rot' && vselXform.angle !== undefined) {
        // The turn, in degrees, −180…180 (v0.241.10).
        let d = (vselXform.angle * 180) / Math.PI;
        d = ((((d + 180) % 360) + 360) % 360) - 180;
        text = `${d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}°`;
      }
      if (!text) return;
      const b = vselBox();
      if (!b) return;
      const view = viewSize();
      const doc = docSize();
      const corners = [
        { x: b.x, y: b.y },
        { x: b.x + b.width, y: b.y },
        { x: b.x + b.width, y: b.y + b.height },
        { x: b.x, y: b.y + b.height },
      ].map((p) => documentToScreen(vselMarkSpace().from(p), viewportState, view, doc));
      // Below the box on screen, whatever the view's rotation.
      const x = Math.max(...corners.map((c) => c.x));
      const y = Math.max(...corners.map((c) => c.y)) + 10;
      ctx.save();
      ctx.font = '12px system-ui, sans-serif';
      const w = ctx.measureText(text).width + 12;
      const left = Math.min(x - w / 2, view.width - w - 4);
      ctx.fillStyle = 'rgba(20, 20, 24, 0.85)';
      ctx.fillRect(left, y, w, 19);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, left + 6, y + 14);
      ctx.restore();
    };
    /** Isolation mode: the group being worked inside, outlined and named. */
    const drawIsolation = (ctx: CanvasRenderingContext2D) => {
      const iso = vectorIsolation();
      const v = activeVector();
      if (!iso || toolState.tool !== 'vselect' || !v || v.id !== iso.layerId) return;
      // A symbol copy (v0.241.9): its parts; a group: the shapes inside it.
      let inside: PathSpec[];
      const shown = shownPaths(v);
      const space = vselSpace(true);
      if (iso.symbol) inside = shown.filter((p) => p.symbol?.instance === iso.symbol!.instance);
      else {
        if (!v.tree) return;
        const ids = new Set(flattenIds(scopeItems(v.tree, iso.groupId) ?? []));
        inside = shown.filter((p) => p.id && ids.has(p.id));
      }
      const b = geometryBox(inside);
      if (!b) return;
      const pad = 6 / viewportState.scale;
      const view = viewSize();
      const doc = docSize();
      const pts = [
        { x: b.x - pad, y: b.y - pad },
        { x: b.x + b.width + pad, y: b.y - pad },
        { x: b.x + b.width + pad, y: b.y + b.height + pad },
        { x: b.x - pad, y: b.y + b.height + pad },
      ].map((p) => documentToScreen(space.from(p), viewportState, view, doc));
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 150, 40, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '12px system-ui, sans-serif';
      const label = iso.symbol ? `Symbol: ${iso.name} — Esc to leave, every copy updates` : `${iso.name} — Esc to leave`;
      const w = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(255, 150, 40, 0.95)';
      ctx.fillRect(pts[0].x, pts[0].y - 18, w, 17);
      ctx.fillStyle = '#1a1a1a';
      ctx.fillText(label, pts[0].x + 5, pts[0].y - 5);
      ctx.restore();
    };
    /** A selecting box: a rectangle in the space it was dragged in. */
    const drawVselBox = (ctx: CanvasRenderingContext2D, rect: { from: Pt; to: Pt }) => {
      // A rectangle in document space: four mapped corners, so it turns with
      // a rotated canvas.
      const { from: f, to: t } = rect;
      const quad = [
        { x: f.x, y: f.y },
        { x: t.x, y: f.y },
        { x: t.x, y: t.y },
        { x: f.x, y: t.y },
      ].map((p) => documentToScreen(p, viewportState, viewSize(), docSize()));
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      ctx.fillStyle = 'rgba(80,160,255,0.08)';
      ctx.beginPath();
      quad.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    /** What is being drawn across the layer: a cut, a box, a brush's track, a
     *  lasso. In the layer's space, apart from the shapes' own marks. */
    const drawVselDrags = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'vselect') return;
      if (vselCut && vselCut.far) {
        // The cut so far: a red line (straight with Alt), drawn over everything.
        const c = vselCut;
        const pts = (c.straight ? [c.pts[0], c.pts[c.pts.length - 1]] : c.pts).map((p) => documentToScreen(p, viewportState, viewSize(), docSize()));
        ctx.save();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(235,60,60,0.95)';
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
        ctx.restore();
      }
      if (vselMarquee) drawVselBox(ctx, vselMarquee);
      // Smooth / Path Eraser: the brush's track; Join: the line between ends.
      if (vselBrush) {
        const pts = vselBrush.pts.map((p) => documentToScreen(p, viewportState, viewSize(), docSize()));
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (vselBrush.mode === 'join') {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = 'rgba(80,160,255,0.95)';
          ctx.lineWidth = 1.5;
        } else {
          ctx.strokeStyle = vselBrush.mode === 'erase' ? 'rgba(255,90,90,0.35)' : 'rgba(80,160,255,0.3)';
          ctx.lineWidth = vselBrush.r * 2;
        }
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (pts.length === 1) ctx.lineTo(pts[0].x + 0.01, pts[0].y);
        ctx.stroke();
        ctx.restore();
      }
      // The Lasso's loop as it is drawn (v0.259.1).
      if (vselLasso && vselLasso.pts.length > 1) {
        const pts = vselLasso.pts.map((p) => documentToScreen(p, viewportState, viewSize(), docSize()));
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(80,160,255,0.95)';
        ctx.fillStyle = 'rgba(80,160,255,0.08)';
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    };
    const drawVSelection = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'vselect') return;
      if (vselAnchorBox?.moved) drawVselBox(ctx, vselAnchorBox);
      // Rotate / Scale / Reflect: the reference point, as Illustrator's
      // crosshair (and, while reflecting, the mirror line).
      const xm = toolState.tool === 'vselect' ? toolState.vselectMode : null;
      if (xm === 'rotate' || xm === 'scale' || xm === 'reflect') {
        const v = activeVector();
        const sel = v ? selectedNow() : [];
        const box = v && sel.length ? vselBox() : null;
        if (v && box) {
          const o = vselXform?.origin ?? transformOrigin(v.id, sel, box);
          const q = documentToScreen(o, viewportState, viewSize(), docSize());
          ctx.save();
          const mark = () => {
            ctx.beginPath();
            ctx.arc(q.x, q.y, 6, 0, Math.PI * 2);
            ctx.moveTo(q.x - 11, q.y);
            ctx.lineTo(q.x + 11, q.y);
            ctx.moveTo(q.x, q.y - 11);
            ctx.lineTo(q.x, q.y + 11);
            ctx.stroke();
          };
          // A white outline under the blue, so it shows on any colour.
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          mark();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(40,120,240,1)';
          mark();
          ctx.restore();
        }
      }
      // Width mode draws with or without a selection (it works on every
      // stroke when none is selected).
      const wv = activeWidth();
      if (wv) {
        // Width mode: each target stroke's width points, as a dot on the path
        // and a line across the stroke's width there.
        const view = viewSize();
        const doc = docSize();
        ctx.save();
        for (const i of widthTargets(wv)) {
          const spec = vselWidthDrag?.index === i && vselWidthDrag.preview ? vselWidthDrag.preview : wv.paths[i];
          if (!spec) continue;
          drawShown(ctx, shapeInLayer(wv.id, i), () => {
          drawPathOutline(ctx, spec);
          for (const m of widthMarkers(spec)) {
            const [a, b] = m.ends.map((p) => documentToScreen(p, viewportState, view, doc));
            const o = documentToScreen(m.on, viewportState, view, doc);
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(80,160,255,0.95)';
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            for (const q of [a, b, o]) {
              ctx.beginPath();
              ctx.arc(q.x, q.y, q === o ? 4 : 3, 0, Math.PI * 2);
              ctx.fillStyle = q === o ? 'rgba(255,255,255,0.95)' : 'rgba(80,160,255,1)';
              ctx.fill();
              ctx.strokeStyle = 'rgba(40,110,220,1)';
              ctx.stroke();
            }
          }
          });
        }
        ctx.restore();
        return;
      }
      const v = activeVector();
      if (v && toolState.tool === 'vselect' && toolState.vselectMode === 'perspective') drawPerspectiveGrid(ctx);
      if (v && vselSolid?.preview) drawSolidPreview(ctx, vselSolid.preview);
      const sel = selectedNow();
      if (!v || !sel.length) return;
      const sb = activeBuilder();
      if (sb) {
        drawBuilderFaces(ctx, sb.faces);
        return;
      }
      const gt = activeGradTarget();
      if (gt) {
        const spec = vselGradDrag?.preview ?? gt.spec;
        drawPathOutline(ctx, spec);
        if (spec.fill?.field) drawFieldHandles(ctx, spec);
        else drawGradientHandles(ctx, spec);
        return;
      }
      const nt = activeNodeTarget();
      if (nt) {
        // Mid-drag the store is a move behind: draw what the engine shows.
        const spec = vselNodeDrag?.preview ?? vselCornerDrag?.preview ?? nt.spec;
        drawPathOutline(ctx, spec);
        drawAnchors(ctx, spec, new Set(liveAnchors(spec).map((r) => `${r.subIdx}:${r.anchorIdx}`)));
        drawCornerWidgets(ctx, spec);
        return;
      }
      // Blend (v0.262.0): the path its steps follow — its spine, or the
      // straight line through its ends' centres — dashed, under the box.
      if (toolState.tool === 'vselect' && toolState.vselectMode !== 'distort') {
        const b = selectedBlend();
        if (b && b.ends.length >= 2) {
          const view = viewSize();
          const doc = docSize();
          const toS = (p: Pt) => documentToScreen(p, viewportState, view, doc);
          let line: Pt[] = [];
          const walk = b.spine ? spineWalk(b.spine) : null;
          if (walk) for (let k = 0; k <= 64; k++) line.push(walk.at(k / 64));
          else
            line = b.ends.map((e) => {
              const bx = geometryBox([e]);
              return bx ? { x: bx.x + bx.width / 2, y: bx.y + bx.height / 2 } : null;
            }).filter((p): p is Pt => !!p);
          if (line.length >= 2) {
            ctx.save();
            ctx.lineWidth = 1;
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = 'rgba(80,160,255,0.9)';
            ctx.beginPath();
            line.map(toS).forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      // Puppet Warp (v0.263.0): a faint grid bent as the warp bends it, and
      // the pins (the picked one filled).
      if (toolState.tool === 'vselect' && toolState.vselectMode === 'puppet' && !vselMove?.moved) {
        const t = puppetTarget();
        if (t && t.w.pins.length && !findLayerMeta(v.id)?.locked) {
          const view = viewSize();
          const doc = docSize();
          const toS = (p: Pt) => documentToScreen(p, viewportState, view, doc);
          ctx.save();
          const box = geometryBox(t.sel.map((i) => withoutPuppet(livePath(v, i))));
          if (box) {
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(80,160,255,0.35)';
            for (const line of puppetGrid(t.w, box)) {
              ctx.beginPath();
              line.map(toS).forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
              ctx.stroke();
            }
          }
          const picked = pickedPin(t);
          const hr = matchMedia('(pointer: coarse)').matches ? 7 : 5;
          pinsOnPage(t.w).forEach((p, k) => {
            const q = toS(p.at);
            ctx.beginPath();
            ctx.arc(q.x, q.y, hr, 0, Math.PI * 2);
            ctx.fillStyle = k === picked ? 'rgba(40,110,220,1)' : 'rgba(255,255,255,0.95)';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(40,110,220,1)';
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(q.x, q.y, 1.5, 0, Math.PI * 2);
            ctx.fillStyle = k === picked ? '#fff' : 'rgba(40,110,220,1)';
            ctx.fill();
          });
          ctx.restore();
          return;
        }
      }
      // Distort (v0.261.0): the lattice over the selection, its lines bent
      // as the warp bends them, a handle on each point.
      if (toolState.tool === 'vselect' && toolState.vselectMode === 'distort' && !vselMove?.moved) {
        const t = distortLattice();
        if (t && !findLayerMeta(v.id)?.locked) {
          const view = viewSize();
          const doc = docSize();
          const toS = (p: Pt) => documentToScreen(p, viewportState, view, doc);
          ctx.save();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(80,160,255,0.95)';
          if (!t.stored) ctx.setLineDash([4, 3]);
          for (const line of latticeLines(t.env)) {
            ctx.beginPath();
            line.map(toS).forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.stroke();
          }
          ctx.setLineDash([]);
          const hr = 4;
          for (const p of t.env.pts.map(toS)) {
            ctx.beginPath();
            ctx.rect(p.x - hr, p.y - hr, hr * 2, hr * 2);
            ctx.fillStyle = 'rgba(255,255,255,0.95)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(40,110,220,1)';
            ctx.stroke();
          }
          ctx.restore();
          return;
        }
      }
      // Alt-drag: the originals stay put; show where they are.
      if (vselMove?.copy && vselMove.moved) for (const b of vselMove.base) drawPathOutline(ctx, b.spec);
      const view = viewSize();
      const doc = docSize();
      ctx.save();
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      const profileSet = clipInfo(v.tree)?.profileIds ?? new Set<string>();
      for (const i of sel) {
        // A blend's steps (v0.262.0) and a repeat's copies (v0.264.0) are
        // made, not edited: no box each.
        if (v.paths[i]?.blendStep || v.paths[i]?.repeatCopy) continue;
        // A solid's faces and its (undrawn) profile (v0.271.0): one solid, no box each.
        if (v.paths[i]?.solidFace || (v.paths[i]?.id && profileSet.has(v.paths[i].id!))) continue;
        const b = pathSpecsBounds([livePath(v, i)]);
        if (!b) continue;
        const corners = [
          { x: b.x, y: b.y },
          { x: b.x + b.width, y: b.y },
          { x: b.x + b.width, y: b.y + b.height },
          { x: b.x, y: b.y + b.height },
        ].map((p) => documentToScreen(p, viewportState, view, doc));
        ctx.beginPath();
        corners.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
      // The selection's box, its eight handles and the rotate knob (not in
      // Cut mode, where a press cuts rather than scales).
      // Rotate / Scale / Reflect / Lasso / Type on a path (v0.259.1) take
      // every press, so the handles would only mislead.
      const handleFree = ['rotate', 'scale', 'reflect', 'lasso', 'typepath', 'smooth', 'erase', 'join', 'distort', 'blend', 'puppet', 'livepaint', 'perspective', '3d'].includes(toolState.vselectMode);
      const box = vselMarquee || vselLasso || activeCut() || activeWidth() || handleFree ? null : vselBox();
      if (!box || findLayerMeta(v.id)?.locked) return;
      const toS = (p: Pt) => documentToScreen(p, viewportState, view, doc);
      const hp = handlePoints(box, VSEL_KNOB_PX / viewportState.scale);
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      ctx.beginPath();
      [hp.nw, hp.ne, hp.se, hp.sw].map(toS).forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      const top = toS(hp.n);
      const knob = toS(hp.rot);
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(knob.x, knob.y);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      for (const id of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const) {
        const p = toS(hp[id]);
        ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
        ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
      }
      ctx.beginPath();
      ctx.arc(knob.x, knob.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    const startShapeDrag = (e: PointerEvent) => {
      if (toolState.shapeKind === 'connector') {
        flashNotice('Connectors join shapes on a vector layer — pick one or add one (Layers ▸ New vector layer)', 3600);
        return;
      }
      if (isFreehandKind(toolState.shapeKind)) {
        // The Pencil and Blob Brush make editable shapes; a paint layer has the Brush.
        flashNotice(`The ${toolState.shapeKind === 'blob' ? 'Blob Brush draws editable shapes' : 'Pencil draws editable paths'} on a vector layer — pick one or add one (Layers ▸ New vector layer), or use the Brush here`, 3600);
        return;
      }
      if (isExtraShapeKind(toolState.shapeKind)) {
        offerVectorLayer(EXTRA_NAMES[toolState.shapeKind as ExtraKind]);
        return;
      }
      const hex = currentHex();
      // Bake the brush at press, exactly like a freehand stroke: nudging a
      // slider mid-drag must not change what commits.
      const eb0 = effectiveBrush();
      const ebSize = docBrushSize(eb0.size, viewportState.scale);
      const eb = ebSize === eb0.size ? eb0 : { ...eb0, size: ebSize };
      const origin = toDocRaw(e.clientX, e.clientY);
      if (gridSnapOn()) {
        const n = snapToGridNode(origin);
        origin.x = n.x;
        origin.y = n.y;
      }
      const color = hexToRgb01(hex);
      resetShapeState();
      shapeCtx = { kind: 'brush', eb, color, erase: false, sym: strokeSymmetry() };
      shapeDrag = {
        origin,
        last: { ...origin },
        constrain: e.shiftKey || touchConstrain,
        fromCenter: e.altKey,
        shape: null,
        fill: toolState.shapeFill ? { color, opacity: brushState.opacity } : null,
      };
      markDirty();
    };

    const commitShapeEdit = () => {
      if (!shapeEdit) return;
      const { shape, ctx, fill } = shapeEdit;
      shapeEdit = null;
      shapeDragHandle = null;
      shapeMove = null;
      setOverShape(false);
      resetShapeState();
      if (ctx.kind !== 'brush') {
        engine.endSmudge();
      } else if (fill && shape.kind !== 'line') {
        // The fill has to land UNDER the outline, and `fillShape` refuses to run
        // while a stroke is live — so drop the preview stroke, fill, then lay the
        // outline back on top. `batchHistory` folds the two into one undo step,
        // because a filled shape is one thing the artist drew.
        const contour = samplePath(shape, 2);
        engine.batchHistory(() => {
          engine.cancelStroke();
          engine.fillShape(contour, fill.color, ctx.sym, fill.opacity);
          restrokeShape(shape, ctx);
          engine.endStroke();
        });
      } else {
        engine.endStroke();
      }
      markDirty();
    };
    const cancelShapeEdit = () => {
      if (!shapeEdit) return;
      const kind = shapeEdit.ctx.kind;
      shapeEdit = null;
      shapeDragHandle = null;
      shapeMove = null;
      setOverShape(false);
      resetShapeState();
      if (kind === 'brush') engine.cancelStroke();
      else engine.cancelSmudge();
      markDirty();
    };

    // ── Selection tool state ──
    let selMode: SelMode = 'replace';
    let selDragStart: SelPoint | null = null; // rect/ellipse anchor
    let lassoPoints: SelPoint[] = []; // freehand lasso path
    let polyPoints: SelPoint[] = []; // polygon vertices (across taps)
    let selLastDoc: SelPoint | null = null; // last marquee end (doc space) for re-render
    let selShift = false; // keyboard Shift held during the marquee drag
    // Procreate-style: a second finger added during a pen/mouse marquee drag
    // toggles circle/square constrain (no keyboard on a bare tablet). Set by the
    // pointer-router's secondaryContact signal; only consulted mid-marquee.
    let touchConstrain = false;
    let polyCursor: SelPoint | null = null; // live cursor for the rubber-band edge

    // ── Pen tool (vector bezier path; phase 2: build a path, commit as a stroke) ──
    // Anchors are in document space; handles are relative offsets (bezier-path).
    let penAnchors: PathAnchor[] = [];
    let penCursor: SelPoint | null = null; // rubber-band cursor (doc space)
    let penDragIdx = -1; // anchor whose out-handle is being dragged (pointer held), -1 = none
    // The drag moves the out-handle alone (no mirrored in-handle): pressed on
    // the anchor just drawn, as in Photoshop. Alt held mid-drag does the same.
    let penOutOnly = false;
    // Phase 5 — Curvature mode: click-through points fitted to a smooth curve.
    let penCurvePoints: Pt[] = [];
    // Phase 4 — editing a committed path: which handle/anchor is being dragged,
    // and a clone of the path spec captured at drag start (the drag base).
    type PenHit = { pathIdx: number; subIdx: number; anchorIdx: number; target: 'anchor' | 'in' | 'out' };
    let penEditDrag: PenHit | null = null;
    let penEditBase: PathSpec | null = null;
    // The spec the live drag is previewing. `previewPathObject` re-rasterizes the
    // path in the engine but deliberately doesn't emit layer metadata (that would
    // churn the store every pointermove), so the overlay would otherwise keep
    // drawing the pre-drag anchors/handles while the curve moved under them.
    let penEditPreview: { pathIdx: number; spec: PathSpec } | null = null;
    /** Constrain handles to 45° — Shift, a held second finger, or the on-screen toggle. */
    const penConstrainOn = (shift: boolean) => shift || touchConstrain || toolState.penConstrain;
    // Double-tap detection so a path can be finished without the keyboard (Enter)
    // — essential on a tablet. Two quick taps in roughly the same spot end the
    // in-progress path as an OPEN curve; tapping the first point still closes it.
    let penLastTapT = 0;
    let penLastTapPt: Pt | null = null;
    const PEN_DBLTAP_MS = 350;
    const penDoubleTap = (e: PointerEvent, sp: Pt): boolean => {
      if (!penLastTapPt) return false;
      const dt = e.timeStamp - penLastTapT;
      const near = Math.hypot(sp.x - penLastTapPt.x, sp.y - penLastTapPt.y) < 12 / viewportState.scale;
      return near && dt > 0 && dt < PEN_DBLTAP_MS;
    };
    const penRecordTap = (e: PointerEvent, sp: Pt) => {
      penLastTapT = e.timeStamp;
      penLastTapPt = sp;
    };
    const penReset = () => {
      penAnchors = [];
      penCurvePoints = [];
      penCursor = null;
      penDragIdx = -1;
      penOutOnly = false;
      penLastTapPt = null;
    };
    /** Is a new path being built right now (either mode)? */
    const penBuilding = () =>
      toolState.penMode === 'curvature' ? penCurvePoints.length > 0 : penAnchors.length > 0;
    /** Enough placed to commit a path? */
    const penCommittable = () =>
      toolState.penMode === 'curvature' ? penCurvePoints.length >= 2 : penAnchors.length >= 2;
    /** The anchors for the in-progress path (Curvature = Catmull-Rom through the
     *  clicked points; Pen = the placed anchors). `withCursor` adds a live point. */
    const penBuildAnchors = (withCursor: boolean): PathAnchor[] => {
      if (toolState.penMode === 'curvature') {
        const pts = withCursor && penCursor ? [...penCurvePoints, penCursor] : penCurvePoints;
        return catmullRomAnchors(pts, false);
      }
      return withCursor && penCursor && penDragIdx < 0
        ? [...penAnchors, { x: penCursor.x, y: penCursor.y, kind: 'corner' as const }]
        : penAnchors;
    };

    // ── Path editing helpers (operate on the active path layer's specs from meta) ──
    /** The active path layer's PathSpec[] (null if the active layer isn't one). */
    const activePathSpecs = (): PathSpec[] | null => {
      if (!activeIsPathLayer()) return null;
      return findLayerMeta(documentState.activeLayerId ?? '')?.paths ?? null;
    };
    const replaceSub = (spec: PathSpec, subIdx: number, sub: Subpath): PathSpec => ({
      ...spec,
      subpaths: spec.subpaths.map((s, i) => (i === subIdx ? sub : s)),
    });
    /** Hit-test the active path's handles/anchors (out → in → anchor order). */
    const hitPenEditTarget = (p: SelPoint): PenHit | null => {
      const specs = activePathSpecs();
      if (!specs) return null;
      const r = 8 / viewportState.scale;
      for (const target of ['out', 'in', 'anchor'] as const) {
        for (let pi = 0; pi < specs.length; pi++) {
          const subs = specs[pi].subpaths;
          for (let si = 0; si < subs.length; si++) {
            const anchors = subs[si].anchors;
            for (let ai = 0; ai < anchors.length; ai++) {
              const a = anchors[ai];
              let hx = a.x;
              let hy = a.y;
              if (target === 'out') {
                if (a.outX === undefined) continue;
                hx = a.x + a.outX;
                hy = a.y + (a.outY ?? 0);
              } else if (target === 'in') {
                if (a.inX === undefined) continue;
                hx = a.x + a.inX;
                hy = a.y + (a.inY ?? 0);
              }
              if (Math.hypot(p.x - hx, p.y - hy) < r) return { pathIdx: pi, subIdx: si, anchorIdx: ai, target };
            }
          }
        }
      }
      return null;
    };
    /** Nearest path segment to `p` (for Alt-insert), or null. */
    const hitPenSegment = (p: SelPoint): { pathIdx: number; subIdx: number; seg: number; t: number } | null => {
      const specs = activePathSpecs();
      if (!specs) return null;
      const tol = 8 / viewportState.scale;
      for (let pi = 0; pi < specs.length; pi++) {
        const subs = specs[pi].subpaths;
        for (let si = 0; si < subs.length; si++) {
          const hit = closestSegment(subs[si], p.x, p.y, tol);
          if (hit) return { pathIdx: pi, subIdx: si, seg: hit.seg, t: hit.t };
        }
      }
      return null;
    };
    const penEditActiveId = () => documentState.activeLayerId ?? '';
    // ── Stroking a path through the real tools (Stroke Path, Pixels mode) ──
    /**
     * Stroke `subpaths` onto `targetId` with a tool, exactly as if the pointer
     * had traced them: the same `beginStroke` / `beginSmudge` /
     * `beginWetStroke` entry points, routed by the same `routeBrush` the
     * pointer uses (v0.211.2 — Brush mode used to paint wet and live brushes
     * as dry dabs), so brush dynamics, wet media, the eraser, smudge and the
     * Mixer all behave as they do by hand. The current brush is used (Photoshop gives each tool its own; ours
     * share one). Smoothing is off so the brush follows the curve exactly, and
     * `simulate` feeds a taper profile in as pen pressure — the brush's own
     * pressure settings decide what that changes, as in Photoshop.
     * The caller wraps it in one history transaction.
     */
    const strokeSubpathsOnto = (
      targetId: string,
      subpaths: Subpath[],
      tool: StrokePathTool,
      simulate: boolean,
    ) => {
      engine.setActiveLayer(targetId);
      const eb0 = effectiveBrush();
      const eb = { ...eb0, size: docBrushSize(eb0.size, viewportState.scale), smoothing: 0, stabilizer: undefined };
      const hex = currentHex();
      const color = hexToRgb01(hex);
      for (const sub of subpaths) {
        const poly = flattenSubpath(sub, 2);
        if (poly.length < 2) continue;
        const pr = simulate ? simulatedPressure(poly) : poly.map(() => 1);
        const pts = poly.map((p, i) => ({ x: p.x, y: p.y, pressure: pr[i] }));
        if (tool === 'eraser') {
          engine.beginStroke(pts[0], eb, color, true);
          if (!engine.strokeActive) return;
          engine.continueStroke(pts.slice(1));
          engine.endStroke();
        } else if (tool === 'smudge') {
          const dab: SmudgeDab = {
            hardness: eb.hardness,
            tipId: eb.tipId,
            sizePressure: eb.forceSizePressure ? 1 : eb.sizePressure,
            flowPressure: eb.forceFlowPressure ? 1 : eb.flowPressure,
            spacing: eb.spacing,
          };
          engine.beginSmudge(pts[0], eb.size, toolState.smudgeStrength, null, undefined, undefined, undefined, dab);
          if (!engine.smudgeActive) return;
          engine.continueSmudge(pts.slice(1));
          engine.endSmudge();
        } else {
          // Brush or Mixer: fluid, wet or dry, exactly as the pointer routes it.
          const route = routeBrush(eb, {
            fluid: tool === 'brush' && engine.wetSupported,
            mixer:
              tool === 'mixer'
                ? {
                    mix: toolState.mixerMix,
                    load: toolState.mixerLoad,
                    wetness: toolState.mixerWet,
                    keep: toolState.mixerKeep,
                    seed: randomSeed(),
                  }
                : null,
          });
          if (route.kind === 'fluid') {
            engine.beginWetStroke(pts[0], eb.size, route.fluid, color, undefined, route.impasto, route.tip);
            if (!engine.wetStrokeActive) return;
            engine.continueWetStroke(pts.slice(1));
            engine.endWetStroke();
          } else if (route.kind === 'wet') {
            engine.beginSmudge(pts[0], eb.size, route.strength, color, undefined, route.wet, route.impasto);
            if (!engine.smudgeActive) return;
            engine.continueSmudge(pts.slice(1));
            engine.endSmudge();
          } else {
            engine.beginStroke(pts[0], eb, color, false);
            if (!engine.strokeActive) return;
            engine.continueStroke(pts.slice(1));
            engine.endStroke();
          }
        }
      }
      if (tool === 'brush' || tool === 'mixer') pushRecent(hex);
    };
    /** A plain paint layer can take pixels; a path/text/adjustment/group can't. */
    const isPaintTarget = (id: string | null | undefined): id is string => {
      const m = id ? findLayerMeta(id) : null;
      return !!m && m.kind === 'layer' && !m.paths && !m.texts?.length && !m.adjustmentKind && !m.locked;
    };
    /** The active path layer's specs, detached from the store. */
    const activePathsCopy = (): { id: string; specs: PathSpec[] } | null => {
      const id = documentState.activeLayerId;
      const specs = activePathSpecs();
      if (!id || !specs?.length) return null;
      return { id, specs: JSON.parse(JSON.stringify(specs)) as PathSpec[] };
    };
    const needPath = () => flashNotice('Pick a path layer first — the path operations act on its paths', 2800);
    registerPathOpsHandler({
      makeSelection: () => {
        const cur = activePathsCopy();
        if (!cur) return needPath();
        if (!engine.selectFromPaths(cur.id)) flashNotice('That path encloses no area', 2200);
        markDirty();
      },
      fillPath: () => {
        const cur = activePathsCopy();
        if (!cur) return needPath();
        const hex = currentHex();
        engine.batchHistory(() => {
          let target = engine.pathOpTarget(cur.id);
          if (!target) {
            // Nothing to paint on under the path: give the fill its own layer.
            target = crypto.randomUUID();
            engine.addLayer(target);
            engine.setActiveLayer(cur.id);
          }
          if (!engine.fillPathsOnto(cur.id, target, hexToRgb01(hex), brushState.opacity)) {
            flashNotice('That path encloses no area (or the layer below is locked)', 2600);
          }
        });
        pushRecent(hex);
        markDirty();
      },
      strokePath: (tool, simulate) => {
        const cur = activePathsCopy();
        if (!cur) return needPath();
        let target = engine.pathOpTarget(cur.id);
        if (!target && tool !== 'brush') {
          flashNotice(`Stroke Path with the ${tool === 'mixer' ? 'Mixer' : tool === 'eraser' ? 'Eraser' : 'Smudge'} needs a paint layer directly below the path`, 3200);
          return;
        }
        if (target && !isPaintTarget(target)) {
          flashNotice('The layer below the path is locked', 2400);
          return;
        }
        engine.batchHistory(() => {
          if (!target) {
            target = crypto.randomUUID();
            engine.addLayer(target);
          }
          strokeSubpathsOnto(target, cur.specs.flatMap((sp) => geometryOf(sp)), tool, simulate);
          engine.setActiveLayer(cur.id);
        });
        markDirty();
      },
      vectorMask: () => {
        const cur = activePathsCopy();
        if (!cur) return needPath();
        const target = engine.pathOpTarget(cur.id);
        if (!target) {
          flashNotice('Create Vector Mask masks the paint layer directly below the path — there isn’t one', 3000);
          return;
        }
        if (!engine.maskFromPaths(cur.id, target)) flashNotice('That path encloses no area', 2200);
        markDirty();
      },
      deletePath: () => {
        const cur = activePathsCopy();
        if (!cur) return needPath();
        engine.deleteLayer(cur.id);
        markDirty();
      },
      transformPath: () => {
        if (!activePathsCopy()) return needPath();
        setTool('move');
      },
      targetName: () => {
        const id = documentState.activeLayerId;
        if (!id || !activeIsPathLayer()) return null;
        const t = engine.pathOpTarget(id);
        return t ? findLayerMeta(t)?.name ?? null : null;
      },
    });

    /** Commit the path per the Pen's output mode (round 21): **Shape** — an
     *  editable object with the brush's stroke (and fill) on a vector path
     *  layer, new or the active one; **Path** — the same object with no stroke
     *  or fill, a bare path for the path operations; **Pixels** — stroked (and
     *  filled) straight onto the active paint layer, like a hand stroke. */
    const penCommit = (closed: boolean) => {
      const anchors = penBuildAnchors(false);
      if (anchors.length >= 2) {
        const hex = currentHex();
        const eb = effectiveBrush();
        const output = toolState.penOutput;
        // Filling needs a closed contour, so turning Fill on implies closing —
        // except for a bare path, which has no fill.
        const fillOn = toolState.penFill && output !== 'path';
        const doClose = closed || fillOn;
        const rgb = hexToRgb01(hex);
        // Fill in the foreground (as before) or the background swatch.
        const fillRgb = vectorStyle.fillFrom === 'bg' ? hexToRgb01(backgroundHex()) : rgb;
        const sub: Subpath = { anchors, closed: doClose };
        const activeId = documentState.activeLayerId;
        if (output === 'pixels') {
          if (!isPaintTarget(activeId)) {
            flashNotice('Pixels mode paints on the active layer — pick a paint layer (not a path, text or adjustment layer)', 3200);
            penReset();
            markDirty();
            return;
          }
          engine.batchHistory(() => {
            if (fillOn) {
              const contour = flattenSubpath(sub, 2);
              if (contour.length >= 3) engine.fillShape(contour, fillRgb, undefined, eb.opacity);
            }
            strokeSubpathsOnto(activeId, [sub], 'brush', false);
          });
        } else {
          const spec: PathSpec =
            output === 'path'
              ? { subpaths: [sub] }
              : {
                  subpaths: [sub],
                  // Brush (textured, as before) or plain (exact vector), from
                  // the Pen's vector style (state/vector-style-store.ts).
                  stroke: strokeForNewPath(
                    vectorStyle,
                    { brushId: brushState.presetId, size: eb.size, opacity: eb.opacity, seed: Math.floor(Math.random() * 0x7fffffff), settings: eb },
                    rgb,
                  ),
                  ...(fillOn
                    ? { fill: { color: fillRgb, opacity: eb.opacity } }
                    : {}),
                };
          // Add to the active path layer when it is the same kind — a bare path
          // joins a work path, a shape joins a shape layer — so a styled shape
          // and an invisible work path never share a layer.
          const activePaths = activeId ? findLayerMeta(activeId)?.paths : undefined;
          const activeIsWork = !!activePaths?.length && activePaths.every((sp) => !sp.stroke && !sp.fill);
          // An empty vector layer takes shapes (it is no work path).
          const intoPathLayer = activePaths && activeIsWork === (output === 'path') ? activeId : null;
          // Symmetry on (v0.264.0): the mirrored copies join it, one undo step.
          if (intoPathLayer) addWithSymmetry(intoPathLayer, spec);
          else {
            const maps = vectorSymmetryMaps();
            engine.batchHistory(() => {
              const nid = createPathLayer(spec, output === 'path' ? 'Work path' : undefined);
              if (nid) for (const m of maps) addPathObject(nid, affinePathSpec(spec, m));
            });
          }
          if (output !== 'path') pushRecent(hex);
        }
      }
      penReset();
      markDirty();
    };
    const penBegin = (e: PointerEvent) => {
      const p = toDocRaw(e.clientX, e.clientY);
      // ── Curvature mode: each click adds a through-point (no path editing) ──
      if (toolState.penMode === 'curvature') {
        const sp = penSnapPoint(p, e);
        // Click back on the first point (≥3 placed) → close + commit the curve.
        const cFirst = penCurvePoints[0];
        if (
          cFirst &&
          penCurvePoints.length >= 3 &&
          Math.hypot(sp.x - cFirst.x, sp.y - cFirst.y) < 12 / viewportState.scale
        ) {
          penCommit(true);
          return;
        }
        // Double-tap (keyboard-free finish, esp. tablet) → end as an open curve.
        if (penCommittable() && penDoubleTap(e, sp)) {
          penCommit(false);
          return;
        }
        penCurvePoints = [...penCurvePoints, { x: sp.x, y: sp.y }];
        penCursor = sp;
        penRecordTap(e, sp);
        markDirty();
        return;
      }
      // ── Edit an existing path (only when not mid-build) ──
      if (penAnchors.length === 0) {
        const specs = activePathSpecs();
        if (specs && specs.length) {
          const id = penEditActiveId();
          const hit = hitPenEditTarget(p);
          if (hit) {
            const spec = specs[hit.pathIdx];
            const sub = spec.subpaths[hit.subIdx];
            // Cmd/Ctrl-click an anchor → delete it (keeps ≥2 per subpath). The
            // tablet "delete" edit-mode does the same with a plain tap.
            if (
              (e.metaKey || e.ctrlKey || toolState.penEditMode === 'delete') &&
              hit.target === 'anchor'
            ) {
              const next = deleteAnchor(sub, hit.anchorIdx);
              if (next !== sub) updatePathObject(id, hit.pathIdx, replaceSub(spec, hit.subIdx, next));
              markDirty();
              return;
            }
            // Alt-click an anchor → toggle corner ↔ smooth. The tablet "convert"
            // edit-mode does the same with a plain tap.
            if ((e.altKey || toolState.penEditMode === 'convert') && hit.target === 'anchor') {
              const anchors = toggleAnchorKind(sub.anchors, hit.anchorIdx);
              updatePathObject(id, hit.pathIdx, replaceSub(spec, hit.subIdx, { ...sub, anchors }));
              markDirty();
              return;
            }
            // Otherwise start dragging this anchor/handle (live preview). JSON
            // clone — `spec` is a Solid store proxy that structuredClone rejects.
            penEditBase = JSON.parse(JSON.stringify(spec)) as PathSpec;
            penEditDrag = hit;
            beginPathEdit(id);
            markDirty();
            return;
          }
          // Alt-click a segment → insert an anchor (de Casteljau split). The
          // tablet "insert" edit-mode does the same with a plain tap.
          if (e.altKey || toolState.penEditMode === 'insert') {
            const seg = hitPenSegment(p);
            if (seg) {
              const spec = specs[seg.pathIdx];
              const next = insertAnchorAtSegment(spec.subpaths[seg.subIdx], seg.seg, seg.t);
              updatePathObject(id, seg.pathIdx, replaceSub(spec, seg.subIdx, next));
              markDirty();
              return;
            }
          }
          // else: empty space → fall through to start a NEW path on this layer.
        }
      }
      // ── Build a new path ──
      // Click within ~12px (screen) of the first anchor closes + commits the path.
      const first = penAnchors[0];
      if (first && penAnchors.length >= 2 && Math.hypot(p.x - first.x, p.y - first.y) < 12 / viewportState.scale) {
        penCommit(true);
        return;
      }
      const sp = penSnapPoint(p, e);
      // Double-tap (keyboard-free finish, esp. tablet) → end as an open path.
      if (penCommittable() && penDoubleTap(e, sp)) {
        penCommit(false);
        return;
      }
      // Press on the anchor just drawn (Alt optional, as in Photoshop) → cut its
      // out-handle, so the next segment leaves it straight rather than carrying
      // the curve on; dragging from there pulls a new out-handle on its own,
      // leaving the curve already drawn alone. Before, this stacked a duplicate
      // anchor on the same spot (artist round 32).
      const lastIdx = penAnchors.length - 1;
      const last = penAnchors[lastIdx];
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 12 / viewportState.scale) {
        penAnchors = cutOutHandle(penAnchors, lastIdx);
        penDragIdx = lastIdx;
        penOutOnly = true;
        penCursor = { x: last.x, y: last.y };
        markDirty();
        return;
      }
      penAnchors = [...penAnchors, { x: sp.x, y: sp.y, kind: 'corner' }];
      penDragIdx = penAnchors.length - 1; // a drag now curves this anchor
      penCursor = sp;
      penRecordTap(e, sp);
      markDirty();
    };
    const penDrag = (e: PointerEvent) => {
      // Curvature mode is click-only: just track the cursor for the live fit.
      if (toolState.penMode === 'curvature') {
        penCursor = toDocRaw(e.clientX, e.clientY);
        markDirty();
        return;
      }
      // Dragging a committed path's anchor/handle (live preview).
      if (penEditDrag && penEditBase) {
        const p = toDocRaw(e.clientX, e.clientY);
        const { pathIdx, subIdx, anchorIdx, target } = penEditDrag;
        const sub = penEditBase.subpaths[subIdx];
        let anchors: PathAnchor[];
        if (target === 'anchor') {
          anchors = moveAnchor(sub.anchors, anchorIdx, p.x, p.y);
        } else {
          const a = sub.anchors[anchorIdx];
          let hx = p.x - a.x;
          let hy = p.y - a.y;
          if (penConstrainOn(e.shiftKey)) {
            const c = constrainHandleVec(hx, hy);
            hx = c.x;
            hy = c.y;
          }
          anchors = setHandle(sub.anchors, anchorIdx, target, hx, hy);
        }
        const next = replaceSub(penEditBase, subIdx, { ...sub, anchors });
        penEditPreview = { pathIdx, spec: next };
        previewPathObject(penEditActiveId(), pathIdx, next);
        markDirty();
        return;
      }
      if (penDragIdx < 0) return;
      const p = toDocRaw(e.clientX, e.clientY);
      const a = penAnchors[penDragIdx];
      let ox = p.x - a.x;
      let oy = p.y - a.y;
      if (penConstrainOn(e.shiftKey)) {
        const c = constrainHandleVec(ox, oy);
        ox = c.x;
        oy = c.y;
      }
      // Drag = smooth anchor: out-handle follows the cursor, in-handle mirrors.
      // From the last anchor, or with Alt held, the out-handle moves alone.
      penAnchors =
        penOutOnly || e.altKey
          ? setOutHandleOnly(penAnchors, penDragIdx, ox, oy)
          : penAnchors.map((an, i) =>
              i === penDragIdx ? { ...an, outX: ox, outY: oy, inX: -ox, inY: -oy, kind: 'smooth' as const } : an,
            );
      penCursor = p;
      markDirty();
    };
    const penEnd = () => {
      if (penEditDrag) {
        commitPathEdit(penEditActiveId(), penEditDrag.pathIdx);
        penEditDrag = null;
        penEditBase = null;
        penEditPreview = null;
        markDirty();
        return;
      }
      penDragIdx = -1;
      penOutOnly = false;
      markDirty();
    };
    const penBackspace = () => {
      if (toolState.penMode === 'curvature') {
        if (penCurvePoints.length === 0) return;
        penCurvePoints = penCurvePoints.slice(0, -1);
        markDirty();
        return;
      }
      if (penAnchors.length === 0) return;
      penAnchors = penAnchors.slice(0, -1);
      penDragIdx = -1;
      markDirty();
    };

    /** Live filled-silhouette preview for fill mode (Alchemy). Drawn each frame
     * while dragging; the real opaque fill commits to the layer on release. */
    const drawFillDraft = (ctx: CanvasRenderingContext2D) => {
      if (!fillStroke || fillStroke.pts.length < 2) return;
      const v = viewSize();
      const doc = docSize();
      const [r, g, b] = fillStroke.color;
      // Replicate the silhouette through the active symmetry transforms (mirror /
      // mandala) so the preview matches what commits; no symmetry = one copy.
      const copies =
        fillStroke.sym && fillStroke.sym.length > 0
          ? fillStroke.sym.map((tf) => fillStroke!.pts.map((p) => applyTransform(tf, p.x, p.y)))
          : [fillStroke.pts];
      ctx.save();
      // WYSIWYG: preview at the opacity the fill will actually commit at.
      ctx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${fillStroke.opacity})`;
      for (const copy of copies) {
        const pts = copy.map((p) => documentToScreen(p, viewportState, v, doc));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        if (fillStroke.erase) {
          // Lasso Erase: a light veil and a dashed outline show the area that
          // goes, without painting a colour over it.
          ctx.fillStyle = `rgba(255, 255, 255, ${0.35 * fillStroke.opacity})`;
          ctx.fill('evenodd');
          ctx.lineWidth = 1;
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
          ctx.stroke();
          ctx.lineDashOffset = 4.5;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.stroke();
        } else {
          ctx.fill('evenodd');
        }
      }
      ctx.restore();
    };

    /**
     * Panel tool overlay: the frames' corner handles, plus the drag in flight.
     *
     * The handles are drawn whenever the tool is active, unconditionally. A
     * resize you cannot see is a resize nobody finds — which is exactly how the
     * panel-layouts control shipped invisible in v0.174.7 — and a panel border
     * is drawn ink, so without them there is nothing on screen to say the frame
     * is draggable at all.
     *
     * The drag itself has to distinguish its two *committing* gestures before
     * they commit, or you cannot tell a frame you are about to draw from a cut
     * you are about to make. Reshape and move need no preview: they apply live.
     */
    const drawPanelDraft = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'panel') return;
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      for (const f of engine.panelFrames()) {
        for (const q of f.outline) {
          const p = documentToScreen(q, viewportState, v, doc);
          ctx.beginPath();
          ctx.rect(p.x - 4, p.y - 4, 8, 8);
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(0,0,0,0.55)';
          ctx.stroke();
        }
      }
      const d = panelDrag();
      if (d && (d.mode.kind === 'create' || d.mode.kind === 'split')) {
        const a = documentToScreen(d.from, viewportState, v, doc);
        const b = documentToScreen(d.to, viewportState, v, doc);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(80,160,255,0.95)';
        ctx.setLineDash([6, 4]);
        if (d.mode.kind === 'split') {
          // Extend the cut well past the drag so it reads as a line through the
          // panel rather than a stub between two points.
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const far = Math.max(v.width, v.height) * 2;
          ctx.beginPath();
          ctx.moveTo(a.x - (dx / len) * far, a.y - (dy / len) * far);
          ctx.lineTo(a.x + (dx / len) * far, a.y + (dy / len) * far);
          ctx.stroke();
        } else {
          ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    };

    /** Draw the in-progress polygon (edges + rubber-band + vertices) on the
     * overlay, so it's visible from the first click — the rasterised selection
     * mask only shows area once there are 3+ points. */
    const drawPolyDraft = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'select-poly' || polyPoints.length === 0) return;
      const v = viewSize();
      const doc = docSize();
      const pts = polyPoints.map((p) => documentToScreen(p, viewportState, v, doc));
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (polyCursor) {
        const c = documentToScreen(polyCursor, viewportState, v, doc);
        ctx.lineTo(c.x, c.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const closeable = polyPoints.length > 2;
      for (let i = 0; i < pts.length; i++) {
        const first = i === 0;
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, first && closeable ? 5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = first ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.stroke();
      }
      ctx.restore();
    };

    /** Draw the in-progress Pen path (bezier preview line + rubber-band, control
     *  handles, anchor squares) on the overlay until it's committed. */
    const drawPenDraft = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'pen' || !penBuilding()) return;
      const v = viewSize();
      const doc = docSize();
      const curvature = toolState.penMode === 'curvature';
      // The preview line is the in-progress path (Curvature = the live fit, Pen =
      // the placed anchors), plus the rubber-band to the cursor.
      const poly = flattenSubpath({ anchors: penBuildAnchors(true), closed: false }, 2).map((p) =>
        documentToScreen(p, viewportState, v, doc),
      );
      ctx.save();
      if (poly.length > 1) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(80,160,255,0.95)';
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
        ctx.stroke();
      }
      if (curvature) {
        // Curvature: the clicked through-points as dots. The first grows + tints
        // once the curve can close (≥3), signalling "tap here to close".
        const cCloseable = penCurvePoints.length >= 3;
        penCurvePoints.forEach((p, i) => {
          const s = documentToScreen(p, viewportState, v, doc);
          const r = i === 0 && cCloseable ? 5 : 3.5;
          ctx.beginPath();
          ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
          ctx.fillStyle = i === 0 ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(0,0,0,0.5)';
          ctx.stroke();
        });
        ctx.restore();
        return;
      }
      // Pen: control handles (leader + circle) for any anchor that has them.
      for (const a of penAnchors) {
        const s = documentToScreen(a, viewportState, v, doc);
        const handle = (hx?: number, hy?: number) => {
          if (hx === undefined || hy === undefined) return;
          const h = documentToScreen({ x: a.x + hx, y: a.y + hy }, viewportState, v, doc);
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(80,160,255,0.6)';
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(h.x, h.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(h.x, h.y, 3, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(80,160,255,1)';
          ctx.fill();
        };
        handle(a.inX, a.inY);
        handle(a.outX, a.outY);
      }
      // Anchor squares; the first is larger + tinted once the path can close.
      const closeable = penAnchors.length >= 2;
      penAnchors.forEach((a, i) => {
        const s = documentToScreen(a, viewportState, v, doc);
        const r = i === 0 && closeable ? 4.5 : 3;
        ctx.fillStyle = i === 0 ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(s.x - r, s.y - r, 2 * r, 2 * r);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    };

    /**
     * The outline of the active layer's paths that have no stroke or fill —
     * work paths (Pen ▸ Path mode, round 21). They put no pixels on the
     * canvas, so without this they would be invisible whenever the Pen tool
     * isn't editing them — including while you pick a brush to Stroke Path
     * with. Drawn twice (dark under light) so it reads on any artwork, and
     * through the live Move transform so Free Transform Path shows the path.
     */
    const drawWorkPaths = (ctx: CanvasRenderingContext2D) => {
      const specs = activePathSpecs();
      if (!specs || !specs.length) return;
      const bare = specs.filter((sp) => !sp.stroke && !sp.fill);
      if (!bare.length) return;
      const v = viewSize();
      const doc = docSize();
      const m = documentState.transformPending && xform ? docTransformAffine(xform, doc.width, doc.height) : null;
      const map = (p: Pt) => (m ? { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f } : p);
      ctx.save();
      for (const [width, colour] of [[3, 'rgba(0,0,0,0.55)'], [1, 'rgba(120,190,255,0.95)']] as const) {
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        for (const spec of bare) {
          for (const sub of geometryOf(spec)) {
            const poly = flattenSubpath(sub, 2);
            if (poly.length < 2) continue;
            ctx.beginPath();
            poly.forEach((p, i) => {
              const sp = documentToScreen(map(p), viewportState, v, doc);
              if (i === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            });
            if (sub.closed) ctx.closePath();
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    };

    /** Anchors (white square = corner, blue = smooth) and handles of `spec`,
     *  on the overlay in screen space (Pen editing, Select Shape points). */
    /** A path's anchors and handles; `selected` ("sub:anchor" keys) are
     *  drawn larger with an orange ring (point editing's selection, v0.243.0). */
    /** Live-corner widgets: a ring inside each corner, filled when rounded. */
    const drawCornerWidgets = (ctx: CanvasRenderingContext2D, spec: PathSpec) => {
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      for (const w of cornerWidgets(spec)) {
        const s = documentToScreen(w.at, viewportState, v, doc);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.stroke();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(80,160,255,1)';
        ctx.stroke();
        if (w.r > 0) {
          ctx.fillStyle = 'rgba(80,160,255,0.9)';
          ctx.fill();
        }
      }
      ctx.restore();
    };
    const drawAnchors = (ctx: CanvasRenderingContext2D, spec: PathSpec, selected?: ReadonlySet<string>) => {
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      spec.subpaths.forEach((sub, si) => {
        for (const a of sub.anchors) {
          const s = documentToScreen(a, viewportState, v, doc);
          const handle = (hx?: number, hy?: number) => {
            if (hx === undefined || hy === undefined) return;
            const h = documentToScreen({ x: a.x + hx, y: a.y + hy }, viewportState, v, doc);
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(80,160,255,0.6)';
            ctx.beginPath();
            ctx.moveTo(s.x, s.y);
            ctx.lineTo(h.x, h.y);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(h.x, h.y, 3, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(80,160,255,1)';
            ctx.fill();
          };
          handle(a.inX, a.inY);
          handle(a.outX, a.outY);
        }
        sub.anchors.forEach((a, ai) => {
          const s = documentToScreen(a, viewportState, v, doc);
          const on = !!selected?.has(`${si}:${ai}`);
          const r = on ? 4.5 : 3.5;
          ctx.fillStyle = a.kind === 'smooth' ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
          ctx.strokeStyle = on ? 'rgba(255,140,30,1)' : 'rgba(0,0,0,0.55)';
          ctx.lineWidth = on ? 2 : 1;
          ctx.beginPath();
          ctx.rect(s.x - r, s.y - r, 2 * r, 2 * r);
          ctx.fill();
          ctx.stroke();
        });
      });
      ctx.restore();
    };
    /** Shape Builder's pieces: thin outlines, the one under the pointer
     *  tinted, the ones a drag has collected filled (red when deleting). */
    const drawBuilderFaces = (ctx: CanvasRenderingContext2D, faces: readonly ShapeFace[]) => {
      const v = viewSize();
      const doc = docSize();
      const trace = (f: ShapeFace) => {
        ctx.beginPath();
        for (const poly of f.region) {
          for (const ring of poly) {
            ring.forEach(([x, y], k) => {
              const q = documentToScreen({ x, y }, viewportState, v, doc);
              if (k) ctx.lineTo(q.x, q.y);
              else ctx.moveTo(q.x, q.y);
            });
            ctx.closePath();
          }
        }
      };
      ctx.save();
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(80,160,255,0.9)';
      for (const f of faces) {
        trace(f);
        ctx.stroke();
      }
      // The hovered / collected pieces on top: a strong tint and a white
      // outline, so they read over dark and light artwork alike.
      ctx.setLineDash([]);
      faces.forEach((f, k) => {
        const picked = sbDrag?.picked.has(k);
        if (!picked && (sbDrag || k !== sbHover)) return;
        trace(f);
        ctx.fillStyle = picked && sbDrag?.remove ? 'rgba(255,70,70,0.55)' : 'rgba(80,160,255,0.5)';
        ctx.fill('evenodd');
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.stroke();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      });
      ctx.restore();
    };
    /** The Live Paint Bucket's area under the pointer (v0.269.0): tinted in
     *  the colour it would take, with a dark-and-white outline. */
    /** The Perspective Grid (v0.270.0): the three planes (the active one
     *  stronger), the horizon, the handles, and a rectangle being drawn. */
    const drawPerspectiveGrid = (ctx: CanvasRenderingContext2D) => {
      const g = perspGrid();
      if ('why' in g) return;
      const view = viewSize();
      const doc = docSize();
      const S = (p: Pt) => documentToScreen(p, viewportState, view, doc);
      const cell = Math.max(8, guidesState.grid.size);
      const active = toolState.perspectivePlane;
      const tint: Record<PlaneAxis, string> = { x: '64,140,255', z: '255,120,60', y: '60,190,110' };
      ctx.save();
      for (const axis of PLANE_AXES) {
        const on = axis === active;
        ctx.lineWidth = on ? 1.1 : 0.8;
        ctx.strokeStyle = `rgba(${tint[axis]},${on ? 0.7 : 0.28})`;
        ctx.beginPath();
        for (const [a, b] of gridPlaneLines(g.cam, axis, cell, 40)) {
          const p = S(a);
          const q = S(b);
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
      }
      // The horizon (through the first two points; 1P: level through its point).
      const pts = perspHandles().filter((h) => h.kind === 'vp');
      if (pts.length) {
        const a = S(pts[0].p);
        const b = pts.length > 1 ? S(pts[1].p) : { x: a.x + 1, y: a.y };
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l = Math.hypot(dx, dy) || 1;
        const far = 1e5;
        // Dark under light, so it shows on white paper and on a dark one.
        ctx.beginPath();
        ctx.moveTo(a.x - (dx / l) * far, a.y - (dy / l) * far);
        ctx.lineTo(a.x + (dx / l) * far, a.y + (dy / l) * far);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const d = vselPersp;
      if (d?.kind === 'rect' && d.moved) {
        const r = planeRect(d.cam, d.axis, d.start, d.cur);
        if (r) {
          // pts are 0 1 / 2 3: draw the ring 0 1 3 2.
          ctx.beginPath();
          for (const k of [0, 1, 3, 2]) {
            const q = S(r.env.pts[k]);
            if (k === 0) ctx.moveTo(q.x, q.y);
            else ctx.lineTo(q.x, q.y);
          }
          ctx.closePath();
          ctx.globalAlpha = 0.25;
          ctx.fillStyle = currentHex();
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = `rgba(${tint[d.axis]},1)`;
          ctx.stroke();
        }
      }
      const touch = coarsePointer();
      for (const h of perspHandles()) {
        const q = S(h.p);
        const r = h.kind === 'origin' ? (touch ? 9 : 6) : touch ? 10 : 7;
        ctx.beginPath();
        if (h.kind === 'origin') ctx.rect(q.x - r, q.y - r, r * 2, r * 2);
        else ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
        ctx.fillStyle = h.kind === 'origin' ? 'rgba(255,255,255,0.95)' : guidesState.perspective.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.stroke();
      }
      ctx.restore();
    };
    /** A solid being turned (v0.271.0): its faces as they will be, painted
     *  over the canvas back to front. */
    const drawSolidPreview = (ctx: CanvasRenderingContext2D, faces: readonly PathSpec[]) => {
      const v = viewSize();
      const doc = docSize();
      const tol = 2 / Math.max(viewportState.scale, 0.01);
      ctx.save();
      for (const f of faces) {
        ctx.beginPath();
        for (const sub of f.subpaths) {
          const pts = flattenSubpath(sub, tol).map((p) => documentToScreen(p, viewportState, v, doc));
          if (pts.length < 2) continue;
          pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
        }
        const c = f.fill?.color ?? [0.5, 0.5, 0.5];
        const css = `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${f.fill?.opacity ?? 1})`;
        ctx.fillStyle = css;
        ctx.fill(f.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
        ctx.lineWidth = 0.8 * viewportState.scale + 0.3;
        ctx.strokeStyle = css;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.restore();
    };
    const drawLiveHover = (ctx: CanvasRenderingContext2D, f: LiveFace) => {
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      ctx.beginPath();
      for (const poly of f.region)
        for (const ring of poly) {
          ring.forEach(([x, y], k) => {
            const q = documentToScreen({ x, y }, viewportState, v, doc);
            if (k) ctx.lineTo(q.x, q.y);
            else ctx.moveTo(q.x, q.y);
          });
          ctx.closePath();
        }
      const clear = livePaintClear();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = clear ? '#ffffff' : currentHex();
      ctx.fill('evenodd');
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.setLineDash(clear ? [4, 3] : []);
      ctx.strokeStyle = clear ? '#ff5050' : '#fff';
      ctx.stroke();
      ctx.restore();
    };
    /** A freeform gradient's or mesh's colour points (v0.268.0), each a dot
     *  in its colour, the picked one ringed; a mesh also shows its lines. */
    const drawFieldHandles = (ctx: CanvasRenderingContext2D, spec: PathSpec) => {
      const f = spec.fill?.field;
      if (!f) return;
      const v = viewSize();
      const doc = docSize();
      const scr = (p: Pt) => documentToScreen(p, viewportState, v, doc);
      ctx.save();
      if (f.kind === 'mesh') {
        for (const line of meshLines(f)) {
          ctx.beginPath();
          line.forEach((p, k) => {
            const q = scr(p);
            if (k) ctx.lineTo(q.x, q.y);
            else ctx.moveTo(q.x, q.y);
          });
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = 'rgba(0,0,0,0.35)';
          ctx.stroke();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(80,160,255,0.95)';
          ctx.stroke();
        }
      }
      const picked = fieldPointIndex();
      const touch = !!window.matchMedia?.('(pointer: coarse)').matches;
      fieldPointsDoc(f).forEach((p, k) => {
        const q = scr(p);
        const c = f.points[k].color;
        const rad = (touch ? 9 : 6) + (k === picked ? 2 : 0);
        ctx.beginPath();
        ctx.arc(q.x, q.y, rad, 0, Math.PI * 2);
        ctx.fillStyle = `rgb(${c.map((x) => Math.round(x * 255)).join(',')})`;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.stroke();
        ctx.lineWidth = k === picked ? 2 : 1.5;
        ctx.strokeStyle = k === picked ? '#ffd23f' : '#fff';
        ctx.stroke();
      });
      ctx.restore();
    };
    /** Pick colour point `k` of `spec`'s field: the Colour panel shows its
     *  colour, and recolours it from then on (see the effect below). */
    const pickFieldPoint = (spec: PathSpec, k: number) => {
      const p = spec.fill?.field?.points[k];
      if (!p) return setFieldPointIndex(-1);
      setFieldPointIndex(k);
      fieldColorFrom = rgbBytesToHex(Math.round(p.color[0] * 255), Math.round(p.color[1] * 255), Math.round(p.color[2] * 255)).toLowerCase();
      setHex(fieldColorFrom);
    };
    /** The colour the picked point had when picked (or last recoloured), so
     *  the picker setting it does not count as a change. */
    let fieldColorFrom = '';
    /** A run of picker changes is one undo step: the edit stays open until
     *  the colour rests for a moment. */
    let fieldColorEdit: { layerId: string; index: number; timer: number } | null = null;
    const endFieldColorEdit = () => {
      if (!fieldColorEdit) return;
      clearTimeout(fieldColorEdit.timer);
      commitPathEdit(fieldColorEdit.layerId, fieldColorEdit.index);
      fieldColorEdit = null;
    };
    createEffect(() => {
      const hex = currentHex().toLowerCase();
      const k = fieldPointIndex();
      untrack(() => {
        const gt = activeGradTarget();
        const f = gt?.spec.fill?.field;
        if (!gt || !f || k < 0 || k >= f.points.length || hex === fieldColorFrom) return;
        if (findLayerMeta(gt.id)?.locked) return;
        fieldColorFrom = hex;
        if (!fieldColorEdit || fieldColorEdit.layerId !== gt.id || fieldColorEdit.index !== gt.index) {
          endFieldColorEdit();
          beginPathEdit(gt.id);
          fieldColorEdit = { layerId: gt.id, index: gt.index, timer: 0 };
        }
        clearTimeout(fieldColorEdit.timer);
        fieldColorEdit.timer = window.setTimeout(endFieldColorEdit, 500);
        previewPathObject(gt.id, gt.index, withFieldPoint(JSON.parse(JSON.stringify(gt.spec)) as PathSpec, k, { color: hexToRgb01(hex) }));
        markDirty();
      });
    });
    // Leaving the edit (or picking another point) closes a colour run.
    createEffect(on([gradientEditTarget, fieldPointIndex], () => endFieldColorEdit(), { defer: true }));
    onCleanup(endFieldColorEdit);
    /** A gradient's aim: a line from its start (a circle in the first colour)
     *  to its end (a square in the last), on the overlay. */
    const drawGradientHandles = (ctx: CanvasRenderingContext2D, spec: PathSpec) => {
      const g = spec.fill?.gradient;
      if (!g) return;
      const v = viewSize();
      const doc = docSize();
      const { start, end } = gradientHandles(g);
      const a = documentToScreen(start, viewportState, v, doc);
      const b = documentToScreen(end, viewportState, v, doc);
      const css = (c: readonly number[]) => `rgb(${c.map((x) => Math.round(x * 255)).join(',')})`;
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(80,160,255,1)';
      ctx.fillStyle = css(g.stops[0].color);
      ctx.beginPath();
      ctx.arc(a.x, a.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = css(g.stops[g.stops.length - 1].color);
      ctx.fillRect(b.x - 5.5, b.y - 5.5, 11, 11);
      ctx.strokeRect(b.x - 5.5, b.y - 5.5, 11, 11);
      ctx.restore();
    };
    /** Outline view (v0.252.12): each path's geometry, flattened once per
     *  shape object (the store gives an edited shape a new object). */
    const outlineCache = new WeakMap<object, Pt[][]>();
    const outlineOf = (spec: PathSpec): Pt[][] => {
      let out = outlineCache.get(spec);
      if (!out) {
        out = geometryOf(spec).map((sub) => {
          const pts = flattenSubpath(sub, 0.5);
          return sub.closed && pts.length > 2 ? [...pts, pts[0]] : pts;
        });
        outlineCache.set(spec, out);
      }
      return out;
    };
    /** Every visible vector layer's paths as thin lines: a dark line on a
     *  light halo, so it reads over any paint. */
    const drawVectorOutlines = (ctx: CanvasRenderingContext2D): void => {
      const v = viewSize();
      const doc = docSize();
      const lines: Pt[][] = [];
      const walk = (nodes: readonly LayerMeta[]) => {
        for (const n of nodes) {
          if (!n.visible) continue;
          if (n.children) walk(n.children);
          else if (Array.isArray(n.paths)) {
            for (const spec of n.paths) {
              if (spec.hidden) continue;
              // On pixel centres, so a 1 px line is crisp, not a grey 2 px smear.
              for (const pts of outlineOf(spec)) {
                if (pts.length < 2) continue;
                lines.push(pts.map((p) => {
                  const q = documentToScreen(p, viewportState, v, doc);
                  return { x: Math.round(q.x) + 0.5, y: Math.round(q.y) + 0.5 };
                }));
              }
            }
          }
        }
      };
      walk(documentState.layers);
      if (!lines.length) return;
      ctx.save();
      ctx.lineJoin = 'round';
      for (const [w, c] of [[3, 'rgba(255,255,255,0.55)'], [1, 'rgba(25,25,25,0.95)']] as const) {
        ctx.lineWidth = w;
        ctx.strokeStyle = c;
        ctx.beginPath();
        for (const pts of lines) {
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };
    /** A thin outline of `spec`'s geometry (Select Shape points), so the path
     *  shows under a thick or dashed stroke. */
    const drawPathOutline = (ctx: CanvasRenderingContext2D, spec: PathSpec) => {
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(80,160,255,0.95)';
      for (const sub of geometryOf(spec)) {
        const pts = flattenSubpath(sub, 2 / Math.max(viewportState.scale, 0.01)).map((p) => documentToScreen(p, viewportState, v, doc));
        if (pts.length < 2) continue;
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (sub.closed) ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    };

    /** Editable anchors + handles of the active path layer (Pen tool, not mid-build),
     *  so a committed path can be re-shaped by dragging. */
    const drawPenEdit = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'pen' || toolState.penMode === 'curvature' || penBuilding()) return;
      const specs = activePathSpecs();
      if (!specs || !specs.length) return;
      for (let pi = 0; pi < specs.length; pi++) {
        // Mid-drag the store's copy is one pointermove behind — draw the spec the
        // engine is actually rasterizing so anchors and handles track the curve.
        drawAnchors(ctx, penEditPreview && penEditPreview.pathIdx === pi ? penEditPreview.spec : specs[pi]);
      }
    };

    /** Shape tool: live preview of the fill. The outline is a real GL stroke, but
     *  the fill only exists once committed, so it is drawn here. Like fill mode's
     *  draft it lands ABOVE the outline on the overlay where the committed fill
     *  goes below it — the same colour by default, so the difference only shows
     *  at the brush's soft edge. */
    const drawShapeFillDraft = (ctx: CanvasRenderingContext2D) => {
      const pending = pendingShapeFill();
      if (!pending) return;
      const v = viewSize();
      const doc = docSize();
      const [r, g, b] = pending.fill.color;
      const contour = samplePath(pending.shape, 2);
      // Mirror the contour through the active symmetry transforms so the preview
      // matches what commits; no symmetry = one copy.
      const copies =
        pending.sym && pending.sym.length > 0
          ? pending.sym.map((tf) => contour.map((p) => applyTransform(tf, p.x, p.y)))
          : [contour];
      ctx.save();
      ctx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${pending.fill.opacity})`;
      for (const copy of copies) {
        const pts = copy.map((p) => documentToScreen(p, viewportState, v, doc));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fill('evenodd');
      }
      ctx.restore();
    };

    /** QuickShape edit handles (drawn while a snapped shape is editable). */
    const drawShapeHandles = (ctx: CanvasRenderingContext2D) => {
      if (!shapeEdit) return;
      const v = viewSize();
      const doc = docSize();
      ctx.save();
      for (const h of editHandles()) {
        const s = documentToScreen({ x: h.x, y: h.y }, viewportState, v, doc);
        ctx.beginPath();
        if (h.id === 'rot') {
          ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
        } else {
          ctx.rect(s.x - 5, s.y - 5, 10, 10);
        }
        ctx.fillStyle = h.id === shapeDragHandle ? 'rgba(80,160,255,1)' : 'rgba(255,255,255,0.95)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(80,160,255,0.95)';
        ctx.stroke();
      }
      ctx.restore();
    };

    // Per-object text transform box (Text tool): corners (uniform scale) + a
    // rotate knob, hugging the selected object's glyphs at any rotation.
    /** The path a type-on-path object follows, dashed, with its start marker. */
    const drawTextPathGuide = (ctx: CanvasRenderingContext2D, spec: TextSpec) => {
      const path = docTextPath(spec);
      const start = textPathStartPoint(spec);
      if (!path || !start || path.poly.pts.length < 2) return;
      const scr = (q: Pt2) => documentToScreen(q, viewportState, viewSize(), docSize());
      ctx.save();
      ctx.beginPath();
      path.poly.pts.forEach((q, i) => {
        const s = scr(q);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.stroke();
      ctx.lineDashOffset = 4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.stroke();
      ctx.setLineDash([]);
      // The end marker (end bracket): a square, drawn under the round start
      // marker where the two meet (a closed path's full lap).
      const end = textPathEndPoint(spec);
      if (end) {
        const e = scr(end);
        ctx.beginPath();
        ctx.rect(e.x - 4.5, e.y - 4.5, 9, 9);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#2f7bf6';
        ctx.stroke();
      }
      // The start marker: a round knob on the path.
      const s = scr(start);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#2f7bf6';
      ctx.stroke();
      ctx.restore();
    };

    /** A press-and-drag selecting along type on a path in the editor. */
    let pathCaretDrag: { anchor: number } | null = null;
    /** The selection a press or drag on type on a path last asked for. */
    let pathSel = { anchor: 0, focus: 0 };
    /**
     * Put the editor's selection at `anchor`..`focus`. A press (`press`) on
     * the canvas takes the focus from the editor once its handler returns,
     * so the blur is told to leave the editor open, and the focus and the
     * selection come back on the next tick.
     */
    const placePathCaret = (anchor: number, focus: number, press = false) => {
      const el = textEditEl;
      if (!el) return;
      pathSel = { anchor, focus };
      if (press) {
        keepPathEditorFocus = true;
        setTimeout(() => {
          keepPathEditorFocus = false;
          if (textEditEl !== el || !textEdit()) return;
          if (document.activeElement !== el) el.focus();
          setEditorOffsets(pathSel.anchor, pathSel.focus);
          markDirty();
        }, 0);
      }
      setEditorOffsets(anchor, focus);
      markDirty();
    };

    /** The document → screen map of the view, as a canvas transform. */
    const docToScreenTransform = (ctx: CanvasRenderingContext2D) => {
      const v = viewSize();
      const d = docSize();
      const sc = viewportState.scale;
      const fx = viewportState.flipX ? -1 : 1;
      const fy = viewportState.flipY ? -1 : 1;
      const cos = Math.cos(viewportState.rotation);
      const sin = Math.sin(viewportState.rotation);
      const a = cos * sc * fx;
      const b = sin * sc * fx;
      const c = -sin * sc * fy;
      const dd = cos * sc * fy;
      ctx.transform(a, b, c, dd, v.width / 2 + viewportState.offsetX - a * d.width / 2 - c * d.height / 2, v.height / 2 + viewportState.offsetY - b * d.width / 2 - dd * d.height / 2);
    };

    /**
     * Type on a path being edited (v0.241.14): the text as it will commit,
     * on its path, with the selection and caret on the glyphs. The editor
     * itself is hidden (see `.text-editor--on-path`).
     */
    const drawPathTextEditor = (ctx: CanvasRenderingContext2D) => {
      if (!pathEditing()) return;
      const spec = pathEditorSpec();
      if (!spec) return;
      drawTextPathGuide(ctx, spec);
      ctx.save();
      docToScreenTransform(ctx);
      if (spec.text.length) drawTextSpecs(ctx, [spec]);
      ctx.translate(spec.x, spec.y);
      if (spec.rotation) ctx.rotate(spec.rotation);
      const L = spec.text.length ? pathTextGlyphs(spec) : null;
      const off = editorOffsets();
      const px = 1 / viewportState.scale;
      if (L && off && off.anchor !== off.focus) {
        const lo = Math.min(off.anchor, off.focus);
        const hi = Math.max(off.anchor, off.focus);
        ctx.fillStyle = 'rgba(47, 123, 246, 0.3)';
        for (const g of L.placed) {
          if (g.index < lo || g.index >= hi) continue;
          const w = L.widths[g.index];
          const size = L.sizes[g.index];
          ctx.save();
          ctx.translate(g.x, g.y);
          ctx.rotate(g.angle);
          ctx.fillRect(-w / 2, -size * 0.95, w, size * 1.25);
          ctx.restore();
        }
      } else if (off || !spec.text.length) {
        // The caret: a bar across the baseline at the glyph edge, or at the
        // start of the path while there is no text yet.
        let at = L && off ? pathCaret(L.placed, L.widths, off.focus) : null;
        let size = at && L ? L.sizes[at.index] : spec.fontSizePx;
        if (!at) {
          const local = docTextPath({ ...spec, x: 0, y: 0, rotation: 0 });
          if (local && local.poly.length > 0) {
            const s0 = (spec.onPath!.start ?? 0) * local.poly.length;
            const p = pointAtLength(local.poly, s0);
            const q = pointAtLength(local.poly, s0 + 1);
            at = { x: p.x, y: p.y, angle: Math.atan2(q.y - p.y, q.x - p.x), index: 0 };
            size = spec.fontSizePx;
          }
        }
        if (at) {
          ctx.translate(at.x, at.y);
          ctx.rotate(at.angle);
          ctx.fillStyle = '#2f7bf6';
          ctx.fillRect(-px, -size * 0.95, 2 * px, size * 1.25);
        }
      }
      ctx.restore();
    };

    const drawTextTransformBox = (ctx: CanvasRenderingContext2D) => {
      if (toolState.tool !== 'text' || textEdit()) return;
      const sel = toolState.activeText;
      if (!sel) return;
      const spec = engine.textObjectSpec(sel.layerId, sel.objIndex);
      if (!spec) return;
      const raw = textObjectQuad(spec);
      if (!raw) return;
      const quad = paddedTextQuad(raw);
      const topMid = {
        x: (quad.corners[0].x + quad.corners[1].x) / 2,
        y: (quad.corners[0].y + quad.corners[1].y) / 2,
      };
      let nx = topMid.x - quad.center.x;
      let ny = topMid.y - quad.center.y;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      const off = ROT_OFFSET_PX / viewportState.scale;
      const rotate = { x: topMid.x + nx * off, y: topMid.y + ny * off };
      // The single right-edge handle sets the wrap width (boxWidth); pass it as the
      // only edge midpoint so drawHandleBox renders it alongside the corner handles.
      // Text on a path has no wrap width; it shows its path and start marker.
      if (spec.onPath) drawTextPathGuide(ctx, spec);
      drawHandleBox(ctx, quad.corners, spec.onPath ? [] : [textWidthPoint(quad)], rotate, viewportState, viewSize(), docSize(), {
        edges: true,
      });
    };

    /**
     * Push the live gradient to the engine: the Colour panel's shape and stops
     * (Fg/Bg stops resolved against the header swatches now), and the toolbar's
     * Reverse. Reverse mirrors the stops rather than swapping the endpoints, so
     * a radial's centre stays where the drag started (see `utils/gradient.ts`).
     */
    const paintGradient = (from: SelPoint, to: SelPoint) => {
      const stops = toolState.gradientReverse ? reverseStops(gradientState.stops) : gradientState.stops;
      engine.updateGradient(from, to, gradientState.shape, resolveStops(stops, currentHex(), backgroundHex()));
    };

    /**
     * Fill the selection — or the whole layer when nothing is selected — with a
     * flat colour (Photoshop's Alt/Ctrl+Backspace). Routed through `fillShape`
     * over the canvas rectangle, so it inherits that path's rules for free:
     * clipped to the selection, obeys alpha lock, one undo step, recorded for
     * replay. Blocked layers get the same explanation the clear key gives them
     * rather than a silent no-op.
     */
    const fillActiveLayer = (hex: string) => {
      const block = activeLayerClearBlock();
      if (block) {
        flashNotice(block);
        return;
      }
      const { width, height } = docSize();
      engine.fillShape(rectPolygon({ x: 0, y: 0 }, { x: width, y: height }), hexToRgb01(hex));
      pushRecent(hex);
      markDirty();
    };

    // The toolbar's sticky mode, with Shift/Alt still overriding it per-gesture
    // (see `resolveSelMode`). A pen-only tablet has no modifiers, which is why
    // the sticky mode exists at all.
    const selModeFrom = (e: PointerEvent): SelMode =>
      resolveSelMode(toolState.selectMode, e.shiftKey, e.altKey);

    /** Snap `to` onto a 45° ray from `from` (Photoshop polygonal-lasso Shift). */
    const constrainTo45 = (from: SelPoint, to: SelPoint): SelPoint => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy);
      if (dist === 0) return { x: to.x, y: to.y };
      const step = Math.PI / 4;
      const ang = Math.round(Math.atan2(dy, dx) / step) * step;
      return { x: from.x + Math.cos(ang) * dist, y: from.y + Math.sin(ang) * dist };
    };

    /** Constrain a marquee end-point so the box is a perfect square (rect) /
     *  circle (ellipse) — anchored at the drag start, sized to the larger axis. */
    const constrainSquare = (from: SelPoint, to: SelPoint): SelPoint => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const s = Math.max(Math.abs(dx), Math.abs(dy));
      return {
        x: from.x + (dx < 0 ? -s : s),
        y: from.y + (dy < 0 ? -s : s),
      };
    };

    /** Anti-alias the committed edge? Never for the rectangle marquee (round 35). */
    const selAntiAlias = () => toolState.tool !== 'select-rect' && toolState.selectAntiAlias;

    const commitPoly = () => {
      if (polyPoints.length > 2) {
        engine.setSelectionPreview(polyPoints, selMode, selAntiAlias());
        engine.commitSelectionPreview();
      } else {
        engine.cancelSelectionPreview();
      }
      polyPoints = [];
      polyCursor = null;
      markDirty();
    };

    const resetSelectionDrafts = () => {
      selDragStart = null;
      lassoPoints = [];
      polyPoints = [];
      polyCursor = null;
    };

    const selectionBegin = (e: PointerEvent) => {
      const tool = toolState.tool;
      const p = toDocRaw(e.clientX, e.clientY);
      if (tool === 'select-wand') {
        // Magic wand: one tap selects the matching colour region on the active
        // layer. Shift/Alt add/subtract via the same modifier rules as marquees.
        engine.selectByColor(p, toolState.selectTolerance, selModeFrom(e), toolState.selectContiguous, toolState.selectSampleAll);
        markDirty();
        return;
      }
      if (tool === 'select-poly') {
        // The boolean mode is locked from the modifiers at the first vertex; for
        // later vertices Shift instead constrains the segment to 45° increments.
        if (polyPoints.length === 0) selMode = selModeFrom(e);
        // Tapping near the first vertex closes the polygon (uses the raw point).
        const first = polyPoints[0];
        const closeDist = 12 / viewportState.scale;
        if (first && polyPoints.length > 2 && Math.hypot(p.x - first.x, p.y - first.y) < closeDist) {
          commitPoly();
          return;
        }
        const last = polyPoints[polyPoints.length - 1];
        polyPoints.push(last && e.shiftKey ? constrainTo45(last, p) : p);
        engine.setSelectionPreview(polyPoints, selMode, selAntiAlias());
        markDirty();
        return;
      }
      selMode = selModeFrom(e);
      if (tool === 'select-lasso') {
        lassoPoints = [p];
      } else {
        selDragStart = p;
      }
      engine.setSelectionPreview(
        tool === 'select-lasso' ? lassoPoints : rectPolygon(p, p),
        selMode,
        selAntiAlias(),
      );
      markDirty();
    };

    const selectionExtend = (e: PointerEvent) => {
      const tool = toolState.tool;
      if (tool === 'select-poly') return; // vertices are placed on taps
      const p = toDocRaw(e.clientX, e.clientY);
      if (tool === 'select-lasso') {
        if (lassoPoints.length === 0) return;
        lassoPoints.push(p);
        engine.setSelectionPreview(lassoPoints, selMode, selAntiAlias());
      } else if (selDragStart) {
        selLastDoc = p;
        selShift = e.shiftKey;
        pushMarquee(p);
      }
      markDirty();
    };

    /** Render the rect/ellipse marquee preview for the given end-point. Shift
     * (keyboard) or a second finger (touch) constrains to a square / circle.
     * The add/subtract mode was locked at pointer-down, so reusing Shift here is
     * unambiguous. Shared by drag-extend and the secondary-contact toggle. */
    const pushMarquee = (rawEnd: SelPoint) => {
      if (!selDragStart) return;
      const end = selShift || touchConstrain ? constrainSquare(selDragStart, rawEnd) : rawEnd;
      const poly =
        toolState.tool === 'select-ellipse'
          ? ellipsePolygon(selDragStart, end)
          : rectPolygon(selDragStart, end);
      engine.setSelectionPreview(poly, selMode, selAntiAlias());
    };

    const selectionEnd = (cancel: boolean) => {
      // Poly commits on close; the wand commits immediately on tap (no drag).
      if (toolState.tool === 'select-poly' || toolState.tool === 'select-wand') return;
      if (cancel) engine.cancelSelectionPreview();
      else engine.commitSelectionPreview(); // anti-aliases per the last preview's flag
      selDragStart = null;
      selLastDoc = null;
      lassoPoints = [];
      markDirty();
    };

    // ── Symmetry guide: axis dragging (edit mode) ──
    let symAxisDragging = false;
    /** Update the symmetry centre/axis to the pointer, constrained per mode. */
    const dragSymmetryAxis = (e: PointerEvent) => {
      const p = toDocRaw(e.clientX, e.clientY);
      const { width: dw, height: dh } = docSize();
      const sym = guidesState.symmetry;
      const cx = sym.mode === 'horizontal' ? sym.cx : p.x / dw;
      const cy = sym.mode === 'vertical' ? sym.cy : p.y / dh;
      setSymmetryCenter(cx, cy);
      markDirty();
    };

    // ── Perspective guide: VP dragging (edit mode) + stroke snapping ──
    let vpDragIndex: number | null = null;
    // Snap line for the active stroke: origin (doc) + chosen unit direction.
    let snapLine: { ox: number; oy: number; dx: number; dy: number } | null = null;
    let snapOrigin: { x: number; y: number } | null = null; // pending until first move
    // Fish-eye: a chosen arc (circle through a pole-pair) or radial line to snap to.
    type FisheyeCurve =
      | { kind: 'circle'; cx: number; cy: number; r: number }
      | { kind: 'line'; ox: number; oy: number; dx: number; dy: number };
    let snapCurve: FisheyeCurve | null = null; // SOFT curved snap target

    /** In edit mode, start dragging the VP under the pointer; returns true if grabbed. */
    const tryGrabVanishingPoint = (e: PointerEvent): boolean => {
      const persp = guidesState.perspective;
      if (!persp.enabled || !persp.editing) return false;
      const p = toDocRaw(e.clientX, e.clientY);
      const { width: dw, height: dh } = docSize();
      const hitR = (VP_HANDLE_RADIUS + 6) / viewportState.scale;
      let best = -1;
      let bestD = hitR;
      persp.points.forEach((vpp, i) => {
        const d = Math.hypot(vpp.x * dw - p.x, vpp.y * dh - p.y);
        if (d <= bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best < 0) return true; // editing consumes the event even on a miss (no paint)
      vpDragIndex = best;
      return true;
    };

    /** Guide grab radius in doc px — constant on screen at any zoom. */
    const guideHitDoc = () => GUIDE_HIT_PX / viewportState.scale;

    /**
     * Which ruler band, if any, a doc-space point falls in.
     *
     * Unrotated, the bars are pinned to the view's edges (round 23), so the
     * test is in screen space. Rotated, the bands hug the OUTSIDE of the
     * document's top and left edges, so a press there can never be a brush
     * stroke. The corner square belongs to neither band (Photoshop puts the
     * origin control there; we just ignore it rather than guessing which axis
     * was meant).
     */
    const rulerBandAt = (p: { x: number; y: number }): 'top' | 'left' | null => {
      if (!guidesState.rulers) return null;
      if (rulersPinned(viewportState.rotation)) {
        const s = documentToScreen(p, viewportState, viewSize(), docSize());
        return pinnedRulerBandAt(s, viewSize(), RULER_PX);
      }
      const w = RULER_PX / viewportState.scale;
      const { width: dw, height: dh } = docSize();
      if (p.y >= -w && p.y <= 0 && p.x >= 0 && p.x <= dw) return 'top';
      if (p.x >= -w && p.x <= 0 && p.y >= 0 && p.y <= dh) return 'left';
      return null;
    };

    /**
     * Drag a new guide out of a ruler bar; true if the press was on one.
     *
     * Checked near the top of `begin`, ahead of every tool: a pinned bar can
     * lie over the artwork when zoomed in, and a press on the ruler is always
     * a ruler press, never a stroke or a text box.
     */
    const tryRulerPull = (e: PointerEvent): boolean => {
      const p = toDocRaw(e.clientX, e.clientY);
      const band = rulerBandAt(p);
      if (!band) return false;
      // A guide is created immediately and then dragged, so it follows the
      // pointer out of the ruler the way every app with rulers behaves.
      beginGuideEdit();
      const id = band === 'top' ? addGuide(p.x, p.y, 0) : addGuide(p.x, p.y, Math.PI / 2);
      guideDrag = { kind: 'move', id };
      guideOverRuler = true; // a tap that never leaves the bar leaves no guide
      markDirty();
      return true;
    };

    /**
     * Grab an existing guide while the guides edit mode is on; true if it
     * consumed the event. Edit mode is what makes guides reachable with the
     * rulers hidden, and lets a guide be dragged from anywhere along it.
     */
    const tryGuideInteraction = (e: PointerEvent): boolean => {
      const p = toDocRaw(e.clientX, e.clientY);
      if (guidesState.linesEditing) {
        const hit = nearestGuide(guidesState.lines, p, guideHitDoc());
        beginGuideEdit();
        if (hit) {
          // Alt swings the guide about its anchor instead of sliding it — the
          // only way to reach an angle other than the two the rulers make.
          guideDrag = { kind: e.altKey ? 'rotate' : 'move', id: hit.id };
        } else {
          // A drag on empty canvas draws a new guide along the drag: press where
          // you want it anchored, pull in the direction you want it to run.
          guidePending = { x: p.x, y: p.y };
        }
        markDirty();
        return true; // edit mode consumes the event even on a miss (never paints)
      }
      return false;
    };

    /** Minimum drag before a press on empty canvas means a direction, screen px. */
    const GUIDE_CREATE_PX = 10;

    /** Live angle feedback while swinging a guide, in the status bar's readout —
     *  setting an angle you cannot see the value of is guesswork. */
    const showGuideAngle = (from: { x: number; y: number }, to: { x: number; y: number }, angle: number) => {
      setMeasureReadout({
        length: formatLength(Math.hypot(to.x - from.x, to.y - from.y), guidesState.units, props.dpi),
        angleDeg: guideAngleDeg(angle),
      });
    };

    const dragGuide = (e: PointerEvent): void => {
      const p = toDocRaw(e.clientX, e.clientY);
      // Shift locks to 15° steps, so "exactly 30°" is reachable by hand.
      const aim = (from: { x: number; y: number }) => {
        const raw = angleThrough(from, p);
        return e.shiftKey ? snapGuideAngle(raw) : raw;
      };

      // A pending creation becomes a real guide once the drag says a direction.
      if (guidePending) {
        const start = guidePending;
        const moved = Math.hypot(p.x - start.x, p.y - start.y) * viewportState.scale;
        if (moved < GUIDE_CREATE_PX) return;
        const angle = aim(start);
        guideDrag = { kind: 'rotate', id: addGuide(start.x, start.y, angle) };
        guidePending = null;
        showGuideAngle(start, p, angle);
        markDirty();
        return;
      }
      if (!guideDrag) return;
      guideOverRuler = guideDrag.kind === 'move' && rulerBandAt(p) !== null;
      if (guideDrag.kind === 'rotate') {
        const g = guidesState.lines.find((l) => l.id === guideDrag!.id);
        if (!g) return;
        const angle = aim(g);
        setGuideAngle(g.id, angle);
        showGuideAngle(g, p, angle);
      } else {
        moveGuide(guideDrag.id, p.x, p.y);
      }
      markDirty();
    };

    /**
     * Finish a guide drag. Dropping one clear of the canvas deletes it — the
     * universal gesture — and `pruneGuidesOutside` is the single rule that does
     * it, so a guide orphaned by a document resize goes the same way.
     */
    const endGuideDrag = (): void => {
      if (!guideDrag && !guidePending) return;
      if (guideDrag && guideOverRuler) removeGuide(guideDrag.id); // inside the transaction
      guideOverRuler = false;
      guideDrag = null;
      guidePending = null; // a press too short to be a direction simply does nothing
      setMeasureReadout(null);
      const { width: dw, height: dh } = docSize();
      pruneGuidesOutside(dw, dh); // inside the transaction: a guide dragged off
      commitGuideEdit();          // the canvas undoes back into place
      markDirty();
    };

    const beginMeasure = (e: PointerEvent): void => {
      const p = toDocRaw(e.clientX, e.clientY);
      measureDrag = { ax: p.x, ay: p.y, bx: p.x, by: p.y };
      setMeasureReadout(null);
      markDirty();
    };

    const extendMeasure = (e: PointerEvent): void => {
      if (!measureDrag) return;
      const p = toDocRaw(e.clientX, e.clientY);
      measureDrag = { ...measureDrag, bx: p.x, by: p.y };
      const m = measureBetween(
        { x: measureDrag.ax, y: measureDrag.ay },
        { x: p.x, y: p.y },
        guidesState.units,
        props.dpi,
      );
      setMeasureReadout({ length: m.length, angleDeg: m.angleDeg });
      markDirty();
    };

    /** The measurement stays on screen after release — you took it to read it. */
    const endMeasure = (): void => {
      markDirty();
    };

    /** Clear a finished measurement (Escape, or leaving measure mode). */
    const clearMeasure = (): void => {
      measureDrag = null;
      setMeasureReadout(null);
      markDirty();
    };

    /** Pick the VP most collinear with the initial stroke direction, set the snap line. */
    // Direction-read thresholds (doc px). Read the axis once the stroke has
    // moved a little, but keep *re-choosing* it until the stroke is clearly
    // underway, then lock — so a jittery/sideways lead-in (common with a stylus,
    // worse when zoomed out) can't permanently bend the whole line.
    const SNAP_READ_MIN = 6;
    const SNAP_COMMIT = 24;
    // Candidate snap directions from `origin`: one per VP (the stroke line passes
    // *through* the VP) when `includeVP`, plus horizontal/vertical axes from the
    // H/V or grid toggles. 1- and 2-point perspective have no vertical VP, yet
    // verticals stay vertical there — so add an upright axis too (unless H/V
    // already supplies it, or a VP already runs near-vertical and should own it).
    const buildSnapCandidates = (origin: { x: number; y: number }, includeVP: boolean) => {
      const persp = guidesState.perspective;
      const hvSnap = guidesState.snapHV;
      const { width: dw, height: dh } = docSize();
      const cands: { dx: number; dy: number }[] = [];
      if (includeVP && persp.enabled) {
        for (const vpp of persp.points) {
          const vx = vpp.x * dw - origin.x;
          const vy = vpp.y * dh - origin.y;
          const vlen = Math.hypot(vx, vy);
          if (vlen < 1e-3) continue;
          cands.push({ dx: vx / vlen, dy: vy / vlen });
        }
        const VERT_TOL = 0.94; // a VP within ~20° of vertical already owns "up"
        if (!hvSnap && !cands.some((c) => Math.abs(c.dy) > VERT_TOL)) {
          cands.push({ dx: 0, dy: 1 });
        }
      }
      if (hvSnap || gridSnapOn()) {
        cands.push({ dx: 1, dy: 0 });
        cands.push({ dx: 0, dy: 1 });
      }
      // A guide contributes its own direction, so a stroke can run parallel to
      // an angled guide — the reason guides carry an angle rather than an axis.
      if (guideSnapOn()) cands.push(...guideSnapCandidates(guidesState.lines));
      return cands;
    };
    const pickAxis = (cands: { dx: number; dy: number }[], dx: number, dy: number) => {
      let best: { dx: number; dy: number } | null = null;
      let bestScore = -1;
      for (const c of cands) {
        const score = Math.abs(dx * c.dx + dy * c.dy);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      return best;
    };
    /** Best snap axis through `origin` for the current drag direction (hard line:
     *  re-evaluated every move, never locked). */
    const bestSnapAxis = (origin: { x: number; y: number }, cur: { x: number; y: number }) => {
      let dx = cur.x - origin.x;
      let dy = cur.y - origin.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) return null;
      dx /= len;
      dy /= len;
      return pickAxis(buildSnapCandidates(origin, true), dx, dy);
    };
    const initSnapLine = (cur: { x: number; y: number }) => {
      if (!snapOrigin) return;
      const persp = guidesState.perspective;
      const perspSnap = persp.enabled && persp.snap === 'soft' && !persp.editing;
      let dx = cur.x - snapOrigin.x;
      let dy = cur.y - snapOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len < SNAP_READ_MIN) return; // wait for enough movement to read a direction
      dx /= len;
      dy /= len;
      // Fish-eye SOFT: snap to the nearest arc/radial instead of a straight line.
      if (perspSnap && curvedPerspActive()) {
        snapCurve = pickFisheyeCurve(snapOrigin, cur);
        snapLine = null;
      } else {
        const best = pickAxis(buildSnapCandidates(snapOrigin, perspSnap), dx, dy);
        if (best) snapLine = { ox: snapOrigin.x, oy: snapOrigin.y, dx: best.dx, dy: best.dy };
      }
      // Keep re-evaluating (snapOrigin stays set) until the stroke is long
      // enough to trust; then lock the axis for the rest of the stroke.
      if (len >= SNAP_COMMIT) snapOrigin = null;
    };

    /** Symmetry transforms for a new stroke (undefined = symmetry off). */
    const strokeSymmetry = () =>
      guidesState.symmetry.mode !== 'off'
        ? buildSymmetryTransforms(
            guidesState.symmetry.mode,
            docSize(),
            guidesState.symmetry.cx,
            guidesState.symmetry.cy,
            guidesState.symmetry.radialCount,
            guidesState.symmetry.angle,
          )
        : undefined;

    /** Nearest grid intersection (finest drawn step = size / subdivisions). */
    const snapToGridNode = (p: { x: number; y: number }) => {
      const g = guidesState.grid;
      const step = Math.max(1, g.size / Math.max(1, g.subdivisions));
      return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
    };
    const gridSnapOn = () => guidesState.grid.enabled && guidesState.grid.snap;
    const guideSnapOn = () => guidesState.snapGuides && guidesState.lines.length > 0;
    /** Pull a doc point onto a nearby guide (the *position* half of guide
     *  snapping; `buildSnapCandidates` supplies the *direction* half). */
    const snapToGuide = (p: { x: number; y: number }) =>
      guideSnapOn() ? snapPointToGuides(guidesState.lines, p, GUIDE_HIT_PX / viewportState.scale) : p;

    /** Snap a doc point for the Pen tool (gated by `toolState.penSnap`): pull to
     *  the nearest grid intersection (when a grid is shown), align H/V with the
     *  previous anchor (when H/V snap is on), and snap onto a nearby existing
     *  anchor so paths can share points cleanly. */
    const penSnapPoint = (p: { x: number; y: number }, e?: PointerEvent): { x: number; y: number } => {
      // Smart guides: a new anchor lands on other shapes' anchors, or lines
      // up with their edges, centres and anchors (built per click: a click is
      // rare enough to afford it). The magnet below still adds its own.
      if (e && smartOn(e)) {
        const r = snapPoint(buildSmartTargets(), p, smartTol());
        if (r.snapped) p = r.p;
      }
      if (!toolState.penSnap) return p;
      let out = { x: p.x, y: p.y };
      if (guidesState.grid.enabled) out = snapToGridNode(out);
      out = snapToGuide(out);
      // H/V align to the previous build anchor (axis-lock when within tolerance).
      const prev = penAnchors[penAnchors.length - 1];
      if (guidesState.snapHV && prev) {
        const tol = 8 / viewportState.scale;
        if (Math.abs(out.x - prev.x) < tol) out.x = prev.x;
        if (Math.abs(out.y - prev.y) < tol) out.y = prev.y;
      }
      // Snap onto a nearby existing anchor (current build + committed paths).
      const tol = 10 / viewportState.scale;
      let best: { x: number; y: number } | null = null;
      let bestD = tol;
      const consider = (a: { x: number; y: number }) => {
        const d = Math.hypot(a.x - out.x, a.y - out.y);
        if (d < bestD) {
          bestD = d;
          best = { x: a.x, y: a.y };
        }
      };
      for (let i = 0; i < penAnchors.length - 1; i++) consider(penAnchors[i]);
      const specs = activePathSpecs();
      if (specs) for (const s of specs) for (const sub of s.subpaths) for (const a of sub.anchors) consider(a);
      return best ?? out;
    };

    /** Arm line snapping (perspective VPs, H/V, and/or grid) for a stroke
     * starting at doc point `o`; the axis is chosen on the first moves. Grid
     * snap anchors the line to the nearest grid intersection. */
    // Freehand live snap is armed only for SOFT perspective (HARD uses the
    // preview-commit line below; OFF doesn't snap) plus H/V and grid.
    const softPerspActive = () => {
      const p = guidesState.perspective;
      return p.enabled && p.snap === 'soft' && !p.editing;
    };
    /** How far a SOFT-snapped point is pulled toward the line (0 = freehand, 1 = hard). */
    const SOFT_SNAP_STRENGTH = 0.7;
    const armSnap = (o: { x: number; y: number }) => {
      if (softPerspActive() || guidesState.snapHV || gridSnapOn() || guideSnapOn()) {
        // Grid first, then guides: a guide is placed deliberately against this
        // drawing, so it should win over the lattice when both are in reach.
        snapOrigin = snapToGuide(gridSnapOn() ? snapToGridNode(o) : { x: o.x, y: o.y });
        snapLine = null;
        snapCurve = null;
      }
    };

    /** Project a doc point onto the active snap line. SOFT perspective only pulls
     *  partway toward the line, so the stroke stays sketchy/wobbly. */
    const applySnap = (p: { x: number; y: number }) => {
      if (snapOrigin) initSnapLine(p);
      const proj = snapCurve
        ? projectToCurve(snapCurve, p)
        : snapLine
          ? (() => {
              const t = (p.x - snapLine.ox) * snapLine.dx + (p.y - snapLine.oy) * snapLine.dy;
              return { x: snapLine.ox + t * snapLine.dx, y: snapLine.oy + t * snapLine.dy };
            })()
          : null;
      if (!proj) return p;
      if (softPerspActive()) {
        return {
          x: p.x + (proj.x - p.x) * SOFT_SNAP_STRENGTH,
          y: p.y + (proj.y - p.y) * SOFT_SNAP_STRENGTH,
        };
      }
      return proj;
    };

    // ── Hard perspective line: a preview that re-aims to the nearest VP as you
    // drag and only commits on release (reuses QuickShape's restroke machinery). ──
    let perspLine: { origin: { x: number; y: number } } | null = null;
    const hardPerspActive = () => {
      const p = guidesState.perspective;
      return p.enabled && p.snap === 'hard' && !p.editing;
    };
    /** Project the cursor onto the best VP axis → the line's far endpoint. */
    const perspLineEnd = (cur: { x: number; y: number }) => {
      if (!perspLine) return cur;
      const axis = bestSnapAxis(perspLine.origin, cur);
      if (!axis) return cur;
      const t = (cur.x - perspLine.origin.x) * axis.dx + (cur.y - perspLine.origin.y) * axis.dy;
      return { x: perspLine.origin.x + t * axis.dx, y: perspLine.origin.y + t * axis.dy };
    };

    // ── Fish-eye (5-point spherical) snapping: strokes follow circular arcs (the
    // L/R and T/B pole families) or straight radial lines through the centre. The
    // curve is fixed by the stroke's anchor; the family is chosen by drag direction. ──
    let perspArc: { origin: { x: number; y: number } } | null = null;
    // ── Shift+click straight line (Photoshop) ──
    // Brush / Eraser: Shift+press joins the end of the last stroke to the press
    // with a straight line; dragging before release re-aims the end, and the
    // line's own end is where the next Shift+click chains from. Smoothing, the
    // stabilizer and taper are off for it, or the EMA would bow the line and
    // stop it short of the press. Remembered per document — a point from another
    // drawing means nothing here.
    let strokeEndDoc: { x: number; y: number } | null = null; // pointer's latest point, this dry stroke
    /** Dip ink: the nib's ink when the current brush stroke began (null = endless ink). */
    let inkStroke: { start: number } | null = null;
    let lastStrokeEnd: { x: number; y: number; docId: string | null } | null = null;
    let shiftLine: {
      from: { x: number; y: number };
      eb: ReturnType<typeof effectiveBrush>;
      color: [number, number, number];
      erase: boolean;
      sym: ReturnType<typeof strokeSymmetry>;
    } | null = null;
    /** Re-stroke the Shift+click line out to `to` (one stroke, so one undo). */
    const restrokeShiftLine = (to: StampPoint) => {
      if (!shiftLine) return;
      if (engine.strokeActive) engine.cancelStroke();
      const { from, eb, color, erase, sym } = shiftLine;
      // Both ends take the press's pressure and tilt: no time stamps, so speed
      // dynamics see a steady line rather than a 0 ms jump.
      const pen = { pressure: to.pressure, tiltX: to.tiltX, tiltY: to.tiltY, twist: to.twist };
      engine.beginStroke({ x: from.x, y: from.y, ...pen }, eb, color, erase, sym);
      if (engine.strokeActive) engine.continueStroke([{ x: to.x, y: to.y, ...pen }]);
      strokeEndDoc = { x: to.x, y: to.y };
    };
    const curvedPerspActive = () => {
      const p = guidesState.perspective;
      return p.enabled && p.curved && !p.editing && p.points.length >= 5;
    };
    const fisheyePoles = () => {
      if (!curvedPerspActive()) return null;
      const { width: dw, height: dh } = docSize();
      const pts = guidesState.perspective.points;
      const s = (i: number) => ({ x: pts[i].x * dw, y: pts[i].y * dh });
      return { L: s(0), R: s(1), T: s(2), B: s(3), O: s(4) };
    };
    const unit = (x: number, y: number) => {
      const l = Math.hypot(x, y);
      return l < 1e-6 ? null : { x: x / l, y: y / l };
    };
    /** Pick the fish-eye curve through `anchor` whose tangent best matches the
     *  drag direction: arc through L/R, arc through T/B, or the radial line. */
    const pickFisheyeCurve = (anchor: { x: number; y: number }, cur: { x: number; y: number }): FisheyeCurve | null => {
      const poles = fisheyePoles();
      if (!poles) return null;
      const d = unit(cur.x - anchor.x, cur.y - anchor.y);
      if (!d) return null;
      const cands: { curve: FisheyeCurve; tx: number; ty: number }[] = [];
      const addArc = (a: { x: number; y: number }, b: { x: number; y: number }) => {
        const c = circleThrough(a, b, anchor);
        if (c) {
          const t = unit(-(anchor.y - c.cy), anchor.x - c.cx); // tangent ⊥ radius
          if (t) cands.push({ curve: { kind: 'circle', cx: c.cx, cy: c.cy, r: c.r }, tx: t.x, ty: t.y });
        } else {
          const u = unit(b.x - a.x, b.y - a.y); // collinear → straight line through anchor
          if (u) cands.push({ curve: { kind: 'line', ox: anchor.x, oy: anchor.y, dx: u.x, dy: u.y }, tx: u.x, ty: u.y });
        }
      };
      addArc(poles.L, poles.R);
      addArc(poles.T, poles.B);
      const rad = unit(poles.O.x - anchor.x, poles.O.y - anchor.y); // radial line through centre
      if (rad) cands.push({ curve: { kind: 'line', ox: anchor.x, oy: anchor.y, dx: rad.x, dy: rad.y }, tx: rad.x, ty: rad.y });
      let best: FisheyeCurve | null = null;
      let score = -1;
      for (const c of cands) {
        const s = Math.abs(d.x * c.tx + d.y * c.ty);
        if (s > score) {
          score = s;
          best = c.curve;
        }
      }
      return best;
    };
    const projectToCurve = (curve: FisheyeCurve, p: { x: number; y: number }) => {
      if (curve.kind === 'circle') {
        const dx = p.x - curve.cx;
        const dy = p.y - curve.cy;
        const l = Math.hypot(dx, dy);
        if (l < 1e-6) return p;
        return { x: curve.cx + (dx / l) * curve.r, y: curve.cy + (dy / l) * curve.r };
      }
      const t = (p.x - curve.ox) * curve.dx + (p.y - curve.oy) * curve.dy;
      return { x: curve.ox + t * curve.dx, y: curve.oy + t * curve.dy };
    };
    /** Sample the path from `origin` to `end` along the curve (hard arc → polyline). */
    const sampleCurve = (curve: FisheyeCurve, origin: { x: number; y: number }, end: { x: number; y: number }) => {
      if (curve.kind === 'line') return [origin, end];
      const { cx, cy, r } = curve;
      const a0 = Math.atan2(origin.y - cy, origin.x - cx);
      const a1 = Math.atan2(end.y - cy, end.x - cx);
      let d = a1 - a0;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const n = Math.max(2, Math.ceil((Math.abs(d) * r) / 4)); // ~4 doc-px steps
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + (d * i) / n;
        pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
      return pts;
    };

    // ── ColorDrop (drag a colour swatch onto the canvas to flood-fill) ──
    // Positioning: while dragging over the canvas the fill previews under the
    // pointer. Pause ~300ms → the seed locks and horizontal sliding tunes the
    // threshold (Procreate "ColorDrop, continue to adjust"). Release commits.
    {
      const CD_LOCK_MS = 300;
      const CD_MOVE_EPS = 5; // px of jitter tolerated while waiting to lock
      const CD_TOL_PER_PX = 1 / 400; // horizontal px → threshold (full range ≈ 400px)
      let cdHex = '#000000';
      let cdActive = false; // engine session started
      let cdLocked = false;
      let cdSeedDoc: { x: number; y: number } | null = null;
      let cdLockX = 0;
      let cdBaseTol = 0;
      let cdHoldTimer: ReturnType<typeof setTimeout> | null = null;
      let cdLast = { x: 0, y: 0 };
      const cdColor = () => hexToRgb01(cdHex);
      const overCanvas = (cx: number, cy: number) => {
        const r = canvas.getBoundingClientRect();
        return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
      };
      const cdClearHold = () => {
        if (cdHoldTimer) clearTimeout(cdHoldTimer);
        cdHoldTimer = null;
      };
      const cdArmHold = () => {
        cdClearHold();
        cdHoldTimer = setTimeout(() => {
          if (!cdActive || cdLocked) return;
          cdLocked = true;
          cdSeedDoc = toDocRaw(cdLast.x, cdLast.y);
          cdLockX = cdLast.x;
          cdBaseTol = toolState.fillTolerance;
          setColorDropHud(true, cdBaseTol);
        }, CD_LOCK_MS);
      };
      const cdReset = () => {
        cdClearHold();
        cdActive = false;
        cdLocked = false;
        cdSeedDoc = null;
        setColorDropHud(false, 0);
      };
      registerColorDropHandler({
        start: (cx, cy, hex) => {
          cdHex = hex;
          cdLocked = false;
          cdActive = false;
          cdLast = { x: cx, y: cy };
          if (overCanvas(cx, cy)) {
            cdActive = engine.beginColorDrop(toDocRaw(cx, cy), cdColor(), toolState.fillTolerance, toolState.fillGrow, toolState.fillCloseGap);
            markDirty();
            cdArmHold();
          }
        },
        move: (cx, cy) => {
          const moved = Math.hypot(cx - cdLast.x, cy - cdLast.y);
          cdLast = { x: cx, y: cy };
          if (!overCanvas(cx, cy)) {
            // Left the canvas — drop the preview but keep the drag alive to re-enter.
            if (cdActive) {
              engine.cancelColorDrop();
              cdReset();
              markDirty();
            }
            return;
          }
          if (cdLocked && cdSeedDoc) {
            const tol = Math.min(1, Math.max(0, cdBaseTol + (cx - cdLockX) * CD_TOL_PER_PX));
            setFillTolerance(tol);
            setColorDropHud(true, tol);
            engine.updateColorDrop(cdSeedDoc, cdColor(), tol, toolState.fillGrow, toolState.fillCloseGap);
            markDirty();
            return;
          }
          // Positioning: seed follows the pointer.
          const p = toDocRaw(cx, cy);
          if (!cdActive) cdActive = engine.beginColorDrop(p, cdColor(), toolState.fillTolerance, toolState.fillGrow, toolState.fillCloseGap);
          else engine.updateColorDrop(p, cdColor(), toolState.fillTolerance, toolState.fillGrow, toolState.fillCloseGap);
          markDirty();
          // Real movement keeps positioning (re-arm the lock timer); holding still
          // lets the timer fire and lock the seed for threshold adjustment.
          if (moved >= CD_MOVE_EPS) cdArmHold();
        },
        commit: () => {
          if (cdActive) {
            engine.commitColorDrop();
            pushRecent(cdHex);
          }
          cdReset();
          markDirty();
        },
        cancel: () => {
          if (cdActive) engine.cancelColorDrop();
          cdReset();
          markDirty();
        },
      });
    }

    // ── Pan drag helpers, shared by the Pan tool / Space-pan (which arrive
    // through the paint sink) and the middle-mouse-button shortcut (which
    // bypasses the router — it only begins strokes on the left button). ──
    const beginPan = (x: number, y: number) => {
      panDrag = { x, y };
      setPanning(true);
    };
    const movePan = (x: number, y: number) => {
      if (!panDrag) return;
      panBy(x - panDrag.x, y - panDrag.y);
      panDrag = { x, y };
    };
    const endPan = () => {
      if (!panDrag) return;
      panDrag = null;
      setPanning(false);
    };
    // ── Zoom tool (v0.259.1), as Photoshop's and Illustrator's: a click zooms
    // in a step about the click (Alt: out), a drag right zooms in smoothly and
    // left zooms out, about the press point. ──
    const ZOOM_STEP = 2;
    const ZOOM_DRAG_PX = 4;
    const canvasPoint = (x: number, y: number) => {
      const r = canvasRef?.getBoundingClientRect();
      return r ? { x: x - r.left, y: y - r.top } : { x, y };
    };
    const beginZoom = (e: PointerEvent) => {
      zoomDrag = { at: canvasPoint(e.clientX, e.clientY), x0: e.clientX, scale0: viewportState.scale, out: e.altKey, moved: false };
    };
    const moveZoom = (e: PointerEvent) => {
      const z = zoomDrag;
      if (!z) return;
      const dx = e.clientX - z.x0;
      if (!z.moved && Math.abs(dx) < ZOOM_DRAG_PX) return;
      z.moved = true;
      // 200 px right doubles the scale; left halves it.
      const want = z.scale0 * Math.pow(2, dx / 200);
      zoomAt(z.at, want / viewportState.scale, viewSize());
      markDirty();
    };
    const endZoom = () => {
      const z = zoomDrag;
      zoomDrag = null;
      if (!z || z.moved) return;
      zoomAt(z.at, z.out ? 1 / ZOOM_STEP : ZOOM_STEP, viewSize());
      markDirty();
    };

    const paintSink: PaintSink = {
      // The pen lifted into the router's end-grace window (a possible tip-pressure
      // dip during slow tracing). Pause QuickShape's idle timer: a real
      // draw-and-hold keeps the tip down (never defers), so this only suppresses
      // an accidental shape snap during a dip. A genuine resume re-arms the timer
      // via the next noteShapePoint; a real end resets it.
      strokeDeferred() {
        clearShapeHold();
      },
      begin(e) {
        strokeAfterShape = null;
        if (replayActive || replayState.exporting) return; // disabled during replay/export
        // Any fresh interaction clears a leftover eyedropper loupe — self-heals if
        // a hold ever ends without its holdEnd reaching us.
        if (loupe) {
          loupe = null;
          markDirty();
        }
        // A press while an eyedropper drag is still open means its release
        // never reached us (field video 2026-11-12): finish it, so this press
        // is read afresh instead of sampling colour.
        if (eyedropDrag) endEyedropDrag(true);
        // An adjustment's eyedropper is armed: this click samples the target
        // colour from the canvas (composited doc) and feeds it to the
        // adjustment, which decides where it lands (single target, or one row
        // of a Selective Colour+ stack).
        if (adjustmentsState.sampling) {
          const hex = engine.pickColor(toDocRaw(e.clientX, e.clientY), toolState.eyedropperSample);
          if (hex) applySampledColor(hexToRgb01(hex));
          setAdjustmentSampling(false);
          return;
        }
        // Pan tool (or Space held): this interaction only moves the view. Claim
        // it before any tool branch so nothing paints, selects or opens an
        // editor — panning is legal on every layer kind, including text/path
        // layers where painting is blocked.
        if (panMode()) {
          beginPan(e.clientX, e.clientY);
          return;
        }
        if (toolState.tool === 'zoom') {
          beginZoom(e);
          return;
        }
        // A press on a ruler bar pulls out a guide, whatever the tool.
        if (tryRulerPull(e)) return;
        // Filter handles (Blur Gallery, Light Rays, a twirl's centre…). An open
        // session owns every press — nothing paints under a filter preview —
        // and a press off the handles moves the centre or adds a Field Blur
        // pin. A selected adjustment layer only claims presses that hit a
        // handle (or, for Field Blur, add a pin), leaving the rest to the tool.
        const ft = filterTarget();
        if (ft) {
          const at = toDocRaw(e.clientX, e.clientY);
          const dps = 1 / viewportState.scale;
          const hit = hitFilterHandle(ft.kind, ft.params, docSize(), at, HANDLE_HIT_PX * dps, dps);
          // Alt-click a Field Blur pin: remove it (the last one stays).
          if (hit?.startsWith('pin:') && e.altKey) {
            const patch = removePin(ft.params, Number(hit.slice(4)));
            if (patch) {
              if (ft.layerId) commitAdjustmentParams(ft.layerId, { ...ft.params }, { ...ft.params, ...patch });
              else setAdjustmentParam(patch);
              markDirty();
            }
            return;
          }
          // A selected Gradient fill under the Gradient tool re-drags its ramp
          // from an empty press (Photoshop's live gradient), as Field Blur adds a pin.
          const claimsEmpty = ft.kind === 'field-blur' || (ft.kind === 'gradient-fill' && toolState.tool === 'gradient');
          const empty = hit ? null : ft.layerId && !claimsEmpty ? null : pressEmpty(ft.kind, ft.params, docSize(), at);
          const handle = hit ?? empty?.handle;
          if (handle) {
            filterDrag = { layerId: ft.layerId, handle, cur: { ...ft.params }, before: { ...ft.params } };
            if (empty) applyFilterPatch(empty.patch);
            return;
          }
          if (!ft.layerId) return;
        }
        // Resizing the canvas by its edges: the session owns every press on the
        // canvas — a handle starts a drag, anywhere else is simply inert. Same
        // rule as a pending transform: nothing paints until it's applied.
        if (canvasResizeState.active) {
          const h = hitCanvasResizeHandle(e.clientX, e.clientY);
          if (h) {
            canvasResizeDrag = {
              handle: h,
              from: toDocRaw(e.clientX, e.clientY),
              base: { ...canvasResizeState.rect },
            };
          }
          return;
        }
        // Out of pegs: this drag slides the selected onion GHOST around, not
        // the drawing. Claim it before every tool branch — the point of the
        // mode is that nothing paints while it's on.
        if (animationState.pegMode && animationState.pegTarget) {
          const p = pegFor(animationState.pegTarget) ?? { dx: 0, dy: 0, rot: 0, scale: 1 };
          pegDrag = { id: animationState.pegTarget, doc: toDocRaw(e.clientX, e.clientY), dx: p.dx, dy: p.dy };
          return;
        }
        // Motion route: this press draws it, or takes hold of it.
        if (routeTool.begin(e) || pivotTool.begin(e)) return;
        // Motion (A1): this drag moves the whole track you are on and keys its
        // position at the playhead. Claimed before every tool, like out of
        // pegs: nothing paints while the mode is on.
        if (animationState.enabled && animationState.motionDrag && motionTarget()) {
          const space = targetSpace();
          motionDragState = {
            space,
            doc: space.to(toDocRaw(e.clientX, e.clientY)),
            x: valueAtPlayhead('x'),
            y: valueAtPlayhead('y'),
            before: cloneMotion(targetMotion()),
            to: null,
          };
          return;
        }
        const tool = toolState.tool;
        // Editing type on a path in place: a press on the type places the
        // caret there (Shift extends the selection); a drag selects.
        if (tool === 'text' && pathEditing()) {
          const spec = pathEditorSpec();
          const at = toDocRaw(e.clientX, e.clientY);
          const L = spec && spec.text.length ? pathTextGlyphs(spec) : null;
          if (spec && L && textSpecContains(spec, at, HANDLE_HIT_PX / viewportState.scale)) {
            const offset = pathOffsetAtDoc(spec, at) ?? 0;
            const anchor = e.shiftKey ? (editorOffsets()?.anchor ?? offset) : offset;
            pathCaretDrag = { anchor };
            placePathCaret(anchor, offset, true);
            return;
          }
        }
        // A text editor is open. With the Text tool, a click elsewhere on the
        // canvas commits the current text and immediately starts a new one at
        // that point (or edits a text layer there) — one gesture, not the old
        // commit-then-click-again two-step. For any other tool, just let the
        // textarea's blur commit and ignore the canvas input.
        if (textEdit()) {
          if (tool === 'text') {
            const at = toDocRaw(e.clientX, e.clientY);
            void commitTextEditor().then(() => openTextEditor(at));
          }
          return;
        }
        if (tool === 'text') {
          const at = toDocRaw(e.clientX, e.clientY);
          // Grab a transform handle of the selected object's box first (scale /
          // rotate), so handles win over the move/edit fall-through.
          if (grabTextHandle(at)) {
            markDirty();
            return;
          }
          // Press on an existing text layer → select it + start a potential
          // drag-to-move; a tap that doesn't move opens the editor (handled in
          // `end`). Press on empty space → new text immediately.
          const hit = engine.textLayerAt(at);
          if (hit && engine.beginTextMove(hit.id, hit.index)) {
            setActiveLayer(hit.id);
            selectTextObject(hit.id, hit.index, hit.spec);
            const q = textObjectQuad(hit.spec);
            const qx = q?.corners.map((c) => c.x) ?? [];
            const qy = q?.corners.map((c) => c.y) ?? [];
            const box = q ? { x: Math.min(...qx), y: Math.min(...qy), width: Math.max(...qx) - Math.min(...qx), height: Math.max(...qy) - Math.min(...qy) } : null;
            textDragStart = { id: hit.id, doc: at, moved: false, index: hit.index, box };
          } else {
            openTextEditor(at);
          }
          return;
        }
        // Editing a shape: grab a handle, drag the shape itself to move it, or
        // commit by tapping off it.
        if (shapeEdit) {
          const at = toDocRaw(e.clientX, e.clientY);
          const h = hitShapeHandle(at);
          if (h) {
            shapeDragHandle = h;
            return;
          }
          // On the shape: a drag slides it, a tap still commits (handled in
          // `end`) — so "tap to commit" keeps working anywhere on the canvas.
          if (shapeContains(shapeEdit.shape, at, grabSlack())) {
            shapeMove = { from: at, base: shapeEdit.shape, moved: false };
            return;
          }
          commitShapeEdit();
          // With the Shape tool, the press that commits must ALSO start the next
          // shape — otherwise every other drag is eaten by the shape still on
          // screen, and you have to tap once to clear it before each new one.
          // (Same one-gesture rule the Text tool uses to commit-and-start.) A
          // tap that never travels still just commits, because a zero-length
          // drag makes no shape. A painting tool does the same, but its press
          // would leave a dot, so it waits for the pointer to travel.
          if (toolState.tool === 'shape') startShapeDrag(e);
          else strokeAfterShape = { press: e, moves: [] };
          return;
        }
        // Measuring suspends painting: the drag is a measurement, not a mark.
        if (guidesState.measuring) {
          beginMeasure(e);
          return;
        }
        // Guides: grab one in edit mode (ruler pulls were claimed above).
        if (tryGuideInteraction(e)) return;
        // Editing a guide suspends painting (drag the axis / VP handles instead).
        if (guidesState.symmetry.editing && guidesState.symmetry.mode !== 'off') {
          symAxisDragging = true;
          dragSymmetryAxis(e);
          return;
        }
        if (tryGrabVanishingPoint(e)) {
          markDirty();
          return;
        }
        if (isSelectTool(tool)) {
          selectionBegin(e);
          return;
        }
        if (tool === 'pen') {
          penBegin(e);
          return;
        }
        // Mixer load (round 20): Alt-click — Photoshop's gesture — or a press
        // after arming the strip's swatch (no Alt on a tablet) loads the brush
        // with the brush-sized area under the cursor instead of one colour.
        // Before the Alt-eyedropper, which would otherwise take this press.
        if (tool === 'mixer' && (isAltPress(e, altKey) || toolState.mixerSampleArmed)) {
          setMixerSampleArmed(false);
          loadMixerPatchAt(e.clientX, e.clientY);
          return;
        }
        // Eyedropper: either the dedicated tool (a press/drag anywhere samples —
        // no modifier, so it works on a tablet) or Alt+drag from any tool, like
        // every desktop paint app. Sample on press and keep sampling live as the
        // pointer drags (loupe follows), commit on release.
        // Alt on a transform handle means "scale from the centre", so it must
        // not be eaten by the eyedropper.
        if (
          (isAltPress(e, altKey) &&
            !(tool === 'move' && xform && overTransformHandle(toDocRaw(e.clientX, e.clientY))) &&
            // Alt on a Select Shape handle is "scale from the centre"; while
            // a shape's points are edited, Alt converts and adds points.
            // In Cut mode Alt makes the cut straight.
            !(tool === 'vselect' && (overVselHandle(toDocRaw(e.clientX, e.clientY)) || activeNodeTarget() || activeGradTarget() || activeBuilder() || activeCut() || activeWidth() || overVselShape(toDocRaw(e.clientX, e.clientY)))) &&
            // Alt+drag on an artboard duplicates it (Illustrator).
            !(tool === 'artboard' && artboardAt(artboardList(), toDocRaw(e.clientX, e.clientY))) &&
            // Alt-click with the Connector on a shape's outline is a glue point.
            !(tool === 'shape' && toolState.shapeKind === 'connector' && glueTargetAt(toDocRaw(e.clientX, e.clientY)) >= 0)) ||
          tool === 'eyedropper'
        ) {
          eyedropDrag = true;
          pickAt({ x: e.clientX, y: e.clientY });
          return;
        }
        // Manga panels (v0.267.2): a stroke that starts inside another panel
        // draws there — on the layer last drawn on in it, else its top paint
        // layer — instead of on the picked layer, whose frame would clip the
        // whole stroke away. The Shape tool keeps the picked layer: on a
        // vector layer it draws shapes, which a paint layer cannot hold.
        if (isPaintTool(tool) && tool !== 'shape') retargetToPanelAt(toDocRaw(e.clientX, e.clientY));
        // Painting is disabled on text (vector) layers — they must be converted
        // to a paint layer first. Liquify/adjustments instead auto-rasterize.
        if (isPaintTool(tool) && activeIsTextLayer()) {
          flashNotice('Text layer — “Convert to paint layer” to draw on it');
          return;
        }
        if (isPaintTool(tool) && activeIsPathLayer()) {
          // The Shape tool draws vector shapes on a vector layer; painting
          // tools need a paint layer.
          const id = documentState.activeLayerId;
          const m = id ? findLayerMeta(id) : null;
          if (tool === 'shape' && id && m && !m.locked) {
            startVectorShapeDrag(e, id);
            return;
          }
          if (m?.locked) flashNotice('Layer is locked', 3200);
          else offerPaintLayer(tool as Tool);
          return;
        }
        // Adjustment layers hold no pixels — block painting unless the mask is
        // the active target (you CAN paint an adjustment layer's mask).
        if (isPaintTool(tool) && activeIsAdjustmentLayer()) {
          const m = findLayerMeta(documentState.activeLayerId ?? '');
          if (!(m?.maskActive && m?.hasMask)) {
            flashNotice('Adjustment layer — add & select its mask, or pick a paint layer');
            return;
          }
        }
        // Shape tool: drag out an ideal line / ellipse / rect / regular polygon.
        // Nothing is stroked on press — the shape has no extent yet, so a tap
        // that never moves leaves the canvas untouched.
        if (tool === 'shape') {
          startShapeDrag(e);
          return;
        }
        if (tool === 'panel') {
          startPanelDrag(e);
          return;
        }
        if (tool === 'vselect') {
          startVSelect(e);
          return;
        }
        if (tool === 'artboard') {
          artTool.start(toDocRaw(e.clientX, e.clientY), { copy: e.altKey });
          return;
        }
        if (tool === 'fill') {
          fillCancelled = false;
          // Lasso Fill / Lasso Erase (v0.258.0): draw a freehand shape; on
          // release the inside fills with the colour (or is erased), one undo.
          // The same silhouette fill as the brush's Fill mode.
          if (toolState.fillMethod !== 'bucket') {
            const erase = toolState.fillMethod === 'lasso-erase';
            if (erase && findLayerMeta(documentState.activeLayerId ?? '')?.alphaLock) {
              flashNotice('Alpha lock is on — Lasso Erase cannot erase this layer.');
              return;
            }
            const hex = currentHex();
            fillStroke = {
              pts: [toDocRaw(e.clientX, e.clientY)],
              color: hexToRgb01(hex),
              sym: strokeSymmetry(),
              opacity: toolState.lassoOpacity,
              erase,
              antialias: toolState.lassoAntialias,
            };
            if (!erase) pushRecent(hex);
            markDirty();
            return;
          }
          // Tone mode: deposit a screentone layer masked to the region rather
          // than paint. Same click, tolerance and grow — it is a bucket fill in
          // every way that matters, so it rides the Fill tool.
          if (toolState.fillTone) {
            engine.toneBucket(toDocRaw(e.clientX, e.clientY), toolState.fillTolerance, undefined, toolState.fillGrow, toolState.fillCloseGap);
            markDirty();
            return;
          }
          // Wash mode (v0.198.0): flood a watercolour wash into the live wet
          // sim. Finding the region is synchronous and takes a moment on a big
          // canvas, so say so first and do it on the next frame.
          if (toolState.fillWash) {
            if (!engine.wetSupported) {
              flashNotice('Wash needs float textures, which this device’s GPU does not offer.');
              return;
            }
            const at = toDocRaw(e.clientX, e.clientY);
            const hex = currentHex();
            const { width, height } = docSize();
            const big = width * height > 4_000_000;
            if (big) flashNotice('Finding the area…');
            const run = () => {
              if (!engine.beginWashFill(at, hexToRgb01(hex), washFillOptions())) {
                flashNotice(engine.wetStrokeActive ? 'Wait for the stroke to finish' : 'Nothing to fill here — this layer can’t take a wash, or the area is too small.');
                return;
              }
              if (!toolState.wash.waterOnly) pushRecent(hex);
              markDirty();
            };
            if (big) setTimeout(run, 30);
            else run();
            return;
          }
          const hex = currentHex();
          engine.floodFill(toDocRaw(e.clientX, e.clientY), hexToRgb01(hex), toolState.fillTolerance, toolState.fillGrow, toolState.fillCloseGap);
          pushRecent(hex);
          markDirty();
          return;
        }
        if (tool === 'move') {
          const t = ensureXform();
          if (!t) return;
          noteMods(e.shiftKey, e.altKey);
          const p = toDocRaw(e.clientX, e.clientY);
          // Warp: drag the mesh control points.
          if (engine.warpActive) {
            grabWarpPoint(p);
            markDirty();
            return;
          }
          // Distort: only the 4 corner handles act (drag each freely).
          if (engine.distortActive) {
            grabDistortCorner(p);
            markDirty();
            return;
          }
          // Grab a corner (scale) or rotate handle if the pointer is on one;
          // otherwise drag anywhere to move.
          if (grabTransformHandle(p)) {
            markDirty();
            return;
          }
          dragBase = { ...t };
          moveStartDoc = p;
          moveSlop = { x: e.clientX, y: e.clientY, px: moveSlopPx(e) };
          return;
        }
        if (tool === 'liquify') {
          // Liquify is allowed on a text layer but rasterizes it (on commit).
          if (activeIsTextLayer()) flashNotice('Text layer rasterized for Liquify');
          engine.beginLiquify(
            toDocRaw(e.clientX, e.clientY),
            toolState.liquifyMode,
            docBrushSize(brushState.size, viewportState.scale),
            toolState.liquifyStrength,
          );
          markDirty();
          return;
        }
        if (tool === 'smudge') {
          pressureOf = createPressureProvider(e.pointerType, { ...settingsState.penPressure });
          const fp = toDocPoint(e.clientX, e.clientY, e.timeStamp, e.pressure, e.tiltX, e.tiltY, e.twist);
          const p = { x: fp.x, y: fp.y };
          const sym = strokeSymmetry();
          const strength = toolState.smudgeStrength;
          const smSize = docBrushSize(brushState.size, viewportState.scale);
          // The smudge tool smears with its own brush (it keeps one, like the
          // eraser): hardness sets the smear's edge, an image tip textures it,
          // and pressure drives size / strength like the brush it is.
          const eb = effectiveBrush();
          const dab: SmudgeDab = {
            hardness: eb.hardness,
            tipId: eb.tipId,
            sizePressure: eb.forceSizePressure ? 1 : eb.sizePressure,
            flowPressure: eb.forceFlowPressure ? 1 : eb.flowPressure,
            spacing: eb.spacing,
          };
          engine.beginSmudge(fp, smSize, strength, null, sym, undefined, undefined, dab);
          armSnap(p);
          if (engine.smudgeActive) {
            resetShapeState();
            lastShift = e.shiftKey;
            shapeCtx = { kind: 'smudge', size: smSize, opacity: strength, color: null, dab, sym };
            shapePts = [p];
            startPressure(fp.x, fp.y, fp.pressure);
            shapePointerType = e.pointerType;
            armShapeHold();
          }
          markDirty();
          return;
        }
        if (tool === 'gradient' && toolState.gradientOutput === 'fill') {
          // Fill-layer mode: the press makes a Gradient fill layer from the
          // tool's shape and stops, and the drag sets its end — the same
          // handle drag that edits it afterwards.
          const at = toDocRaw(e.clientX, e.clientY);
          const params = fillParamsFromTool(
            { shape: gradientState.shape, stops: gradientState.stops, reverse: toolState.gradientReverse },
            currentHex(), backgroundHex(), at, at, docSize(),
          );
          const id = createFillLayer('gradient-fill', params);
          if (id) {
            const cur = JSON.parse(JSON.stringify(params)) as AdjustmentParams;
            filterDrag = { layerId: id, handle: 'end', cur, before: cur, created: true };
            pushRecent(currentHex());
          }
          markDirty();
          return;
        }
        if (tool === 'gradient') {
          gradStart = toDocRaw(e.clientX, e.clientY);
          const hex = currentHex();
          engine.beginGradient(brushState.opacity);
          paintGradient(gradStart, gradStart);
          pushRecent(hex);
          markDirty();
          return;
        }
        // Fill mode (Alchemy-style): a brush stroke becomes a solid filled
        // silhouette. Collect the raw path; a live preview renders on the overlay
        // and the fill commits on release. Eraser keeps its normal behaviour.
        if (tool === 'brush' && toolState.fillShapeMode) {
          fillCancelled = false;
          const hex = currentHex();
          fillStroke = {
            pts: [toDocRaw(e.clientX, e.clientY)],
            color: hexToRgb01(hex),
            sym: strokeSymmetry(),
            // Baked at stroke start like the brush's size/scaling mode, so
            // nudging the slider mid-drag can't change what commits.
            opacity: brushState.opacity,
          };
          pushRecent(hex);
          markDirty();
          return;
        }
        pressureOf = createPressureProvider(e.pointerType, { ...settingsState.penPressure });
        settleStrokePressure();
        strokePenPressures = e.pointerType === 'pen' ? [] : null;
        const hex = currentHex();
        // Bake the size-scaling mode at stroke start: in 'screen' mode the UI
        // size is screen px, converted to doc px here so the mark's on-screen
        // thickness stays uniform across zoom (Procreate's Scaling property).
        const eb0 = effectiveBrush();
        const ebSize = docBrushSize(eb0.size, viewportState.scale);
        const ebSized = ebSize === eb0.size ? eb0 : { ...eb0, size: ebSize };
        // Dip ink (v0.256.0): an Ink brush on a paint layer starts with the
        // ink left on the nib. Never the eraser, never a vector path (those
        // take effectiveBrush() elsewhere and keep endless ink).
        const dip = tool === 'brush' ? dipInkFor(brushState.presetId) : undefined;
        const eb = dip ? { ...ebSized, dipInk: dip } : ebSized;
        inkStroke = dip ? { start: dip.level } : null;
        // Fluid, wet or dry: the decision and the parameters are shared with
        // the scripting API (engine/brush/brush-route.ts). No QuickShape
        // arming for fluid: natural media doesn't snap to shapes.
        const route = routeBrush(eb, {
          fluid: tool === 'brush' && engine.wetSupported,
          mixer:
            tool === 'mixer'
              ? {
                  mix: toolState.mixerMix,
                  load: toolState.mixerLoad,
                  wetness: toolState.mixerWet,
                  keep: toolState.mixerKeep,
                  seed: randomSeed(),
                }
              : null,
        });
        if (route.kind === 'fluid') {
          const fp = toDocPoint(e.clientX, e.clientY, e.timeStamp, e.pressure, e.tiltX, e.tiltY, e.twist);
          engine.beginWetStroke(fp, eb.size, route.fluid, hexToRgb01(hex), strokeSymmetry(), route.impasto, route.tip);
          pushRecent(hex);
          markDirty();
          return;
        }
        if (route.kind === 'wet') {
          const fp = toDocPoint(e.clientX, e.clientY, e.timeStamp, e.pressure, e.tiltX, e.tiltY, e.twist);
          const p = { x: fp.x, y: fp.y };
          const sym = strokeSymmetry();
          const wetColor = hexToRgb01(hex);
          const { wet, strength: wetStrength } = route;
          engine.beginSmudge(fp, eb.size, wetStrength, wetColor, sym, wet, route.impasto);
          armSnap(p);
          pushRecent(hex);
          if (engine.smudgeActive) {
            resetShapeState();
            lastShift = e.shiftKey;
            shapeCtx = { kind: 'smudge', size: eb.size, opacity: wetStrength, color: wetColor, wet, sym };
            shapePts = [p];
            startPressure(fp.x, fp.y, fp.pressure);
            shapePointerType = e.pointerType;
            armShapeHold();
          }
          markDirty();
          return;
        }
        const sym = strokeSymmetry();
        const color = hexToRgb01(hex);
        // Grid snap: start the stroke exactly on the nearest grid intersection
        // (so there's no lead-in tail before the axis locks).
        const fp = toDocPoint(e.clientX, e.clientY, e.timeStamp, e.pressure, e.tiltX, e.tiltY, e.twist);
        if (gridSnapOn()) {
          const n = snapToGridNode(fp);
          fp.x = n.x;
          fp.y = n.y;
        }
        const prevEnd = lastStrokeEnd;
        if (e.shiftKey && prevEnd && prevEnd.docId === documentState.documentId) {
          resetShapeState();
          shiftLine = {
            from: { x: prevEnd.x, y: prevEnd.y },
            // No taper either: the line continues the last stroke, and tapered
            // ends would pinch every joint of a chained Shift+click polyline.
            eb: { ...eb, smoothing: 0, stabilizer: undefined, taper: undefined },
            color,
            erase: tool === 'eraser',
            sym,
          };
          restrokeShiftLine(fp);
          if (!engine.strokeActive) shiftLine = null;
          else if (tool !== 'eraser') pushRecent(hex);
          markDirty();
          return;
        }
        engine.beginStroke(fp, eb, color, tool === 'eraser', sym);
        strokeEndDoc = { x: fp.x, y: fp.y };
        if (engine.strokeActive && tool !== 'eraser') pushRecent(hex);
        // Drawing sounds (v0.256.1): started here, inside the pointerdown,
        // which is the user gesture a browser needs before it plays audio.
        const sound = engine.strokeActive && tool === 'brush' ? strokeSound(brushState.presetId) : null;
        if (sound) drawingSounds.begin(sound, e.clientX, e.clientY, e.timeStamp, e.pressure || 0.5);
        if (engine.strokeActive) {
          resetShapeState();
          lastShift = e.shiftKey;
          shapeCtx = { kind: 'brush', eb, color, erase: tool === 'eraser', sym };
          startPressure(fp.x, fp.y, fp.pressure);
          if (hardPerspActive()) {
            // Hard perspective: drive a re-aimable preview (restroked each move),
            // committed on release — no freehand snap, no QuickShape hold. Fish-eye
            // follows an arc; flat perspective a straight line.
            if (curvedPerspActive()) perspArc = { origin: { x: fp.x, y: fp.y } };
            else perspLine = { origin: { x: fp.x, y: fp.y } };
          } else {
            // Arm perspective(soft)/H·V/grid snapping (axis chosen on first move).
            armSnap({ x: fp.x, y: fp.y });
            // Arm QuickShape: collect points; a hold snaps them to a shape.
            shapePts = [{ x: fp.x, y: fp.y }];
            shapePointerType = e.pointerType;
            armShapeHold();
          }
        }
        markDirty();
      },
      extend(e) {
        if (strokeAfterShape) {
          const { press, moves } = strokeAfterShape;
          moves.push(e);
          if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < STROKE_AFTER_SHAPE_SLOP) return;
          paintSink.begin(press); // clears strokeAfterShape
          for (const m of moves) paintSink.extend(m);
          return;
        }
        // Pan drag owns the interaction outright — move the view, touch nothing
        // else. Checked first so a released Space mid-drag can't hand the rest
        // of the gesture to the previous tool.
        if (panDrag) {
          movePan(e.clientX, e.clientY);
          return;
        }
        if (zoomDrag) {
          moveZoom(e);
          return;
        }
        if (filterDrag) {
          const at = toDocRaw(e.clientX, e.clientY);
          applyFilterPatch(dragFilterHandle(filterDrag.cur, docSize(), filterDrag.handle, at));
          return;
        }
        // Canvas-resize handle drag: the rect is a pure function of the press
        // point and the cursor, so recompute it from the drag's own base.
        if (canvasResizeDrag) {
          const at = toDocRaw(e.clientX, e.clientY);
          setCanvasResizeRect(
            dragCanvasRect(
              canvasResizeDrag.base,
              canvasResizeDrag.handle,
              at.x - canvasResizeDrag.from.x,
              at.y - canvasResizeDrag.from.y,
            ),
          );
          markDirty();
          return;
        }
        if (canvasResizeState.active) return; // inert press: nothing to extend
        if (routeTool.extend(e) || pivotTool.extend(e)) return;
        // Out of pegs: slide the ghost by the drag delta, in document px, so it
        // keeps up with the pointer at any zoom or canvas rotation.
        if (motionDragState) {
          const d = motionDragState;
          const at = d.space.to(toDocRaw(e.clientX, e.clientY));
          d.to = { x: d.x + (at.x - d.doc.x), y: d.y + (at.y - d.doc.y) };
          setPositionAtPlayhead(d.to.x, d.to.y, { live: true, before: d.before });
          markDirty();
          return;
        }
        if (pegDrag) {
          const at = toDocRaw(e.clientX, e.clientY);
          setPeg(pegDrag.id, {
            dx: pegDrag.dx + (at.x - pegDrag.doc.x),
            dy: pegDrag.dy + (at.y - pegDrag.doc.y),
          });
          markDirty();
          return;
        }
        // Eyedropper drag (Alt+mouse/pen): keep sampling the colour under the
        // pointer; the loupe tracks and the active colour updates live.
        if (eyedropDrag) {
          pickAt({ x: e.clientX, y: e.clientY });
          return;
        }
        const tool = toolState.tool;
        // Pen: dragging after placing an anchor curves it (out-handle follows).
        if (tool === 'pen') {
          penDrag(e);
          return;
        }
        if (tool === 'panel') {
          movePanelDrag(e);
          return;
        }
        if (vselMove || vselMarquee || vselLasso || vselBrush || vselXform || vselDistort || vselPersp || vselSolid || vselPuppet || vselNodeDrag || vselCornerDrag || vselWidthDrag || vselGradDrag || sbDrag || vselCut || vselAnchorBox) {
          moveVSelect(e);
          return;
        }
        if (artTool.active()) {
          artTool.move(toDocRaw(e.clientX, e.clientY));
          return;
        }
        if (vecShapeDrag) {
          moveVectorShapeDrag(e);
          return;
        }
        // Shape tool: the shape is a function of press + cursor, so every move
        // just rebuilds it. No point accumulation, no coalesced events needed.
        if (shapeDrag) {
          const cur = toDocRaw(e.clientX, e.clientY);
          if (gridSnapOn()) {
            const n = snapToGridNode(cur);
            cur.x = n.x;
            cur.y = n.y;
          }
          shapeDrag.last = cur;
          shapeDrag.constrain = e.shiftKey || touchConstrain;
          shapeDrag.fromCenter = e.altKey;
          rebuildShapeDrag();
          return;
        }
        // Fill mode: accumulate the path (coalesced for fidelity); the overlay
        // redraws the live silhouette each frame.
        if (fillStroke) {
          const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
          for (const ev of events.length > 0 ? events : [e]) {
            fillStroke.pts.push(toDocRaw(ev.clientX, ev.clientY));
          }
          markDirty();
          return;
        }
        // Selecting along type on a path being edited.
        if (pathCaretDrag) {
          const spec = pathEditorSpec();
          const k = spec ? pathOffsetAtDoc(spec, toDocRaw(e.clientX, e.clientY)) : null;
          if (k !== null) placePathCaret(pathCaretDrag.anchor, k);
          return;
        }
        // Text transform handle (scale/rotate) takes priority over move.
        if (textHandleDrag) {
          dragTextHandle(toDocRaw(e.clientX, e.clientY));
          return;
        }
        // Text drag: live-reposition the pressed text layer. A few px of slack
        // before it counts as a move keeps taps (→ edit) from nudging the text.
        if (textDragStart) {
          const p = toDocRaw(e.clientX, e.clientY);
          const dx = p.x - textDragStart.doc.x;
          const dy = p.y - textDragStart.doc.y;
          if (!textDragStart.moved && Math.hypot(dx, dy) * viewportState.scale < 4) return;
          textDragStart.moved = true;
          // Smart guides (v0.241.10): the text box lines up with shapes, other
          // text, artboards, guides and the grid, as a vector drag does.
          let sdx = dx;
          let sdy = dy;
          const b = textDragStart.box;
          if (b && smartOn(e)) {
            if (!snapTargets) {
              // Linked type on a path takes its shape along: not a target either.
              const src = engine.textEditBaseSpec?.onPath?.source;
              const shapeAt = src ? (findLayerMeta(src.layer)?.paths?.findIndex((p) => p.id === src.shape) ?? -1) : -1;
              snapTargets = buildSmartTargets(shapeAt >= 0 ? src!.layer : undefined, shapeAt >= 0 ? new Set([shapeAt]) : undefined, undefined, { layerId: textDragStart.id, index: textDragStart.index ?? -1 });
            }
            const r = snapMove(snapTargets, { x: b.x + dx, y: b.y + dy, width: b.width, height: b.height }, smartTol());
            sdx += r.dx;
            sdy += r.dy;
            smartHint = r.hint;
          } else smartHint = NO_HINT;
          engine.updateTextMove(sdx, sdy);
          markDirty();
          return;
        }
        // QuickShape edit: drag the shape to move it, a handle to reshape it.
        if (shapeEdit) {
          if (shapeHoldDrag) {
            const hd = shapeHoldDrag;
            if (!hd.live) {
              if (Math.hypot(e.clientX - hd.client.x, e.clientY - hd.client.y) < HOLD_DRAG_SLOP) return;
              hd.live = true;
              // A line's end belongs under the pen, so it jumps the slop. A
              // closed shape would visibly pop in size instead, so it measures
              // from where the pen left the slop.
              if (hd.base.kind !== 'line') {
                hd.from = toDocRaw(e.clientX, e.clientY);
                return;
              }
            }
            applyShapeDrag(toDocRaw(e.clientX, e.clientY), e.shiftKey);
            return;
          }
          if (shapeMove) {
            const at = toDocRaw(e.clientX, e.clientY);
            const dx = at.x - shapeMove.from.x;
            const dy = at.y - shapeMove.from.y;
            // A few px of slack before it counts as a move, so a tap meant as
            // "commit" is never turned into a one-pixel nudge.
            if (!shapeMove.moved && Math.hypot(dx, dy) * viewportState.scale < 4) return;
            shapeMove.moved = true;
            const shape = translateShape(shapeMove.base, dx, dy);
            shapeEdit = { ...shapeEdit, shape };
            restrokeShape(shape, shapeEdit.ctx);
            markDirty();
            return;
          }
          if (shapeDragHandle) applyShapeDrag(toDocRaw(e.clientX, e.clientY), e.shiftKey);
          return;
        }
        if (measureDrag && guidesState.measuring) {
          extendMeasure(e);
          return;
        }
        if (guideDrag || guidePending) {
          dragGuide(e);
          return;
        }
        if (guidesState.linesEditing) return; // edit mode suspends painting
        // Drag the symmetry axis while editing.
        if (symAxisDragging) {
          dragSymmetryAxis(e);
          return;
        }
        // Drag a vanishing point while editing the perspective guide.
        if (vpDragIndex !== null) {
          const p = toDocRaw(e.clientX, e.clientY);
          const { width: dw, height: dh } = docSize();
          moveVanishingPoint(vpDragIndex, p.x / dw, p.y / dh);
          markDirty();
          return;
        }
        if (guidesState.perspective.editing) return; // editing suspends painting
        if (isSelectTool(tool)) {
          selectionExtend(e);
          return;
        }
        if (tool === 'move' && warpDrag != null) {
          dragWarpPoint(toDocRaw(e.clientX, e.clientY));
          return;
        }
        if (tool === 'move' && distortDrag != null) {
          dragDistortCorner(toDocRaw(e.clientX, e.clientY));
          return;
        }
        if (tool === 'move' && handleDrag) {
          dragTransformHandle(toDocRaw(e.clientX, e.clientY), scaleModsNow(e.shiftKey, e.altKey));
          return;
        }
        if (tool === 'move' && xform && dragBase && moveStartDoc) {
          // Not a drag until it has gone past the slop; then the layer
          // follows the whole way from the press (no jump, no lag).
          if (moveSlop) {
            if (Math.hypot(e.clientX - moveSlop.x, e.clientY - moveSlop.y) < moveSlop.px) return;
            moveSlop = null;
          }
          noteMods(e.shiftKey, e.altKey);
          dragTransformBody(toDocRaw(e.clientX, e.clientY), e.shiftKey || touchConstrain);
          return;
        }
        if (engine.liquifyActive) {
          const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
          engine.continueLiquify((events.length > 0 ? events : [e]).map((ev) => toDocRaw(ev.clientX, ev.clientY)));
          markDirty();
          return;
        }
        if (engine.wetStrokeActive) {
          const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
          engine.continueWetStroke(
            (events.length > 0 ? events : [e]).map((ev) =>
              toDocPoint(ev.clientX, ev.clientY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist),
            ),
          );
          markDirty();
          return;
        }
        if (engine.smudgeActive) {
          const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
          const snapping = snapLine !== null || snapOrigin !== null || snapCurve !== null;
          // Real pressure (v0.181.3): this passed a constant 1, so a wet
          // brush's pressure taper (v0.154.0) only ever saw the first dab.
          // Snapping moves the point; the pressure stays the pen's.
          engine.continueSmudge(
            (events.length > 0 ? events : [e]).map((ev) => {
              const fp = toDocPoint(ev.clientX, ev.clientY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist);
              notePressure(fp.x, fp.y, fp.pressure);
              const p = snapping ? applySnap({ x: fp.x, y: fp.y }) : fp;
              return { x: p.x, y: p.y, pressure: fp.pressure };
            }),
          );
          // QuickShape: collect points for the smudge/wet path too.
          noteShapePoint(e);
          markDirty();
          return;
        }
        if (tool === 'gradient' && gradStart) {
          paintGradient(gradStart, toDocRaw(e.clientX, e.clientY));
          markDirty();
          return;
        }
        if (!engine.strokeActive) return;
        if (shiftLine) {
          restrokeShiftLine(toDocPoint(e.clientX, e.clientY, e.timeStamp, e.pressure, e.tiltX, e.tiltY, e.twist));
          markDirty();
          return;
        }
        // Hard perspective: re-aim the preview (line, or fish-eye arc) and
        // re-stroke it live; nothing commits until release.
        // The hand's pressure is recorded all along, so the re-stroked line
        // keeps it (round 45: Hard snap drew everything at full pressure).
        if ((perspArc || perspLine) && shapeCtx) {
          const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
          for (const ev of evs.length ? evs : [e]) {
            const sp = toDocPoint(ev.clientX, ev.clientY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist);
            notePressure(sp.x, sp.y, sp.pressure);
          }
        }
        if (perspArc && shapeCtx) {
          const cur = toDocRaw(e.clientX, e.clientY);
          const curve = pickFisheyeCurve(perspArc.origin, cur);
          if (curve) {
            const end = projectToCurve(curve, cur);
            restrokePath(sampleCurve(curve, perspArc.origin, end), shapeCtx);
            markDirty();
          }
          return;
        }
        if (perspLine && shapeCtx) {
          const end = perspLineEnd(toDocRaw(e.clientX, e.clientY));
          restrokeShape({ kind: 'line', a: perspLine.origin, b: end }, shapeCtx);
          markDirty();
          return;
        }
        const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
        const snapping = snapLine !== null || snapOrigin !== null || snapCurve !== null;
        engine.continueStroke(
          (events.length > 0 ? events : [e]).map((ev) => {
            const sp = toDocPoint(ev.clientX, ev.clientY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist);
            notePressure(sp.x, sp.y, sp.pressure);
            if (snapping) {
              const s = applySnap({ x: sp.x, y: sp.y });
              sp.x = s.x;
              sp.y = s.y;
            }
            strokeEndDoc = { x: sp.x, y: sp.y };
            return sp;
          }),
        );
        if (inkStroke) setInkLevel(engine.inkLeft);
        if (drawingSounds.playing) {
          const left = inkStroke ? engine.inkLeft : null;
          const dry = left === null ? 0 : Math.min(1, Math.max(0, 1 - left / 0.4));
          drawingSounds.update(e.clientX, e.clientY, e.timeStamp, e.pressure || 0.5, dry);
        }
        // QuickShape: keep collecting points; a pause (no move) snaps them.
        noteShapePoint(e);
        markDirty();
      },
      end() {
        // Every lift silences the drawing sound, whichever branch below ends
        // the interaction (a snapped QuickShape returns early, v0.256.1).
        drawingSounds.end();
        if (strokeAfterShape) {
          strokeAfterShape = null; // a tap: it accepted the shape, nothing more
          return;
        }
        if (panDrag) {
          endPan();
          return;
        }
        if (zoomDrag) {
          endZoom();
          return;
        }
        if (filterDrag) {
          // A session commits on Apply; an adjustment layer takes one undo
          // step per drag, like its sliders.
          if (filterDrag.layerId && filterDrag.created) {
            // A click, not a drag: give the new fill a ramp across the canvas.
            let cur = filterDrag.cur;
            if (rampLength(cur, docSize()) < MIN_RAMP_PX) cur = { ...cur, ...defaultEnds(cur.gradShape ?? 'linear') };
            settleAdjustmentParams(filterDrag.layerId, cur);
          } else if (filterDrag.layerId) {
            commitAdjustmentParams(filterDrag.layerId, filterDrag.before, filterDrag.cur);
          }
          filterDrag = null;
          return;
        }
        if (canvasResizeDrag) {
          canvasResizeDrag = null;
          return;
        }
        if (canvasResizeState.active) return;
        if (routeTool.end() || pivotTool.end()) return;
        if (motionDragState) {
          const d = motionDragState;
          motionDragState = null;
          // A tap that never moved keys nothing.
          if (d.to && (Math.round(d.to.x) !== Math.round(d.x) || Math.round(d.to.y) !== Math.round(d.y))) {
            setPositionAtPlayhead(d.to.x, d.to.y, { before: d.before });
          } else restoreMotion(d.before);
          markDirty();
          return;
        }
        if (pegDrag) {
          pegDrag = null;
          return;
        }
        // Eyedropper drag committed: the colour was already applied live; drop
        // the loupe and file the colour under Recents — a lift is the deliberate
        // "this is the colour I want" moment (live drag would spam the strip).
        if (eyedropDrag) {
          endEyedropDrag(true);
          return;
        }
        // Pen: releasing ends the current anchor's handle drag; the path keeps
        // building (commits on close-click / Enter / tool switch).
        if (toolState.tool === 'pen') {
          penEnd();
          return;
        }
        pressureOf = null;
        snapLine = null;
        snapOrigin = null;
        snapCurve = null;
        perspLine = null; // the active line (last restroke) commits via endStroke below
        perspArc = null;
        // Esc dropped the lasso mid-drag: this release commits nothing.
        if (fillCancelled) {
          fillCancelled = false;
          return;
        }
        // Fill mode: commit the solid silhouette (needs 3+ points to enclose area).
        if (fillStroke) {
          const fs = fillStroke;
          fillStroke = null;
          if (fs.pts.length >= 3) engine.fillShape(fs.pts, fs.color, fs.sym, fs.opacity, { erase: fs.erase, antialias: fs.antialias });
          markDirty();
          return;
        }
        if (pathCaretDrag) {
          pathCaretDrag = null;
          return;
        }
        // Text transform handle released → commit the scale/rotate (one undo).
        if (textHandleDrag) {
          textHandleDrag = null;
          engine.endTextObjectEdit();
          // Re-sync the toolbar to the transformed spec — a scale changed the
          // object's fontSize/letterSpacing, so the stored style is now stale;
          // without this the next style edit (e.g. outline) would clobber the
          // new size via the live-apply effect's `...style` patch.
          const sel = toolState.activeText;
          const spec = sel && engine.textObjectSpec(sel.layerId, sel.objIndex);
          if (sel && spec) selectTextObject(sel.layerId, sel.objIndex, spec);
          markDirty();
          return;
        }
        // Text drag finished: a real move commits as one undo entry; a tap that
        // never moved is a click-to-edit, so discard the (no-op) move and open
        // the editor on that layer instead.
        if (textDragStart) {
          const drag = textDragStart;
          textDragStart = null;
          endSmart();
          if (drag.moved) {
            engine.endTextMove();
          } else {
            engine.cancelTextMove();
            openTextEditor(drag.doc);
          }
          markDirty();
          return;
        }
        if (panelDrag()) {
          endPanelDrag();
          return;
        }
        if (vselMove || vselMarquee || vselLasso || vselBrush || vselXform || vselDistort || vselPersp || vselSolid || vselPuppet || vselNodeDrag || vselCornerDrag || vselWidthDrag || vselGradDrag || sbDrag || vselCut || vselAnchorBox) {
          endVSelect();
          return;
        }
        if (artTool.active()) {
          artTool.end();
          return;
        }
        if (vecShapeDrag) {
          endVectorShapeDrag();
          return;
        }
        // Shape tool: lifting hands the shape to the same editable state a snapped
        // QuickShape lands in — handles live, commit on tap-off / Enter / tool
        // switch. A drag too short to make a shape (or one the engine refused to
        // stroke, e.g. a locked layer) just goes away.
        if (shapeDrag) {
          const drag = shapeDrag;
          shapeDrag = null;
          if (drag.shape && shapeCtx && engine.strokeActive) {
            shapeEdit = { shape: drag.shape, ctx: shapeCtx, fill: drag.fill };
            // File the colour under Recents only once a mark actually exists —
            // the brush gates this on `strokeActive` for the same reason, and a
            // press that never became a shape shouldn't touch the strip.
            pushRecent(currentHex());
          } else {
            engine.cancelStroke();
            resetShapeState();
          }
          markDirty();
          return;
        }
        // QuickShape stays editable after lift — don't commit; just end any
        // handle drag. Commit happens on tap-off / Enter / tool switch.
        if (shapeEdit) {
          shapeDragHandle = null;
          shapeHoldDrag = null;
          shapeDragAt = null;
          if (shapeMove) {
            const moved = shapeMove.moved;
            shapeMove = null;
            // A press on the shape that never travelled was a tap, not a drag —
            // commit it, the same as tapping anywhere else.
            if (!moved) {
              commitShapeEdit();
              return;
            }
          }
          markDirty();
          return;
        }
        if (measureDrag && guidesState.measuring) {
          endMeasure();
          return;
        }
        if (guideDrag || guidePending) {
          endGuideDrag();
          return;
        }
        if (symAxisDragging) {
          symAxisDragging = false;
          return;
        }
        if (vpDragIndex !== null) {
          vpDragIndex = null;
          return;
        }
        const tool = toolState.tool;
        if (isSelectTool(tool)) {
          selectionEnd(false);
        } else if (tool === 'move') {
          // The session stays open across drags; Apply/tool-switch commits.
          dragBase = null;
          moveStartDoc = null;
          moveSlop = null;
          handleDrag = null;
          lastDragDoc = null;
          distortDrag = null;
          warpDrag = null;
        } else if (engine.liquifyActive) {
          engine.endLiquify();
        } else if (engine.wetStrokeActive) {
          engine.endWetStroke();
        } else if (engine.smudgeActive) {
          resetShapeState();
          engine.endSmudge();
        } else if (gradStart) {
          engine.endGradient();
          gradStart = null;
        } else {
          resetShapeState();
          if (engine.strokeActive && strokeEndDoc) {
            lastStrokeEnd = { ...strokeEndDoc, docId: documentState.documentId };
          }
          shiftLine = null;
          strokeEndDoc = null;
          engine.endStroke();
          if (inkStroke) setInkLevel(engine.inkLeft);
          inkStroke = null;
          drawingSounds.end();
        }
        // Playback keeps running while you draw, but a stroke must not be split
        // across two layers — the playhead sync is skipped mid-stroke, so catch
        // up on lift.
        syncActiveToPlayhead();
        markDirty();
      },
      cancel() {
        strokeAfterShape = null;
        pegDrag = null;
        routeTool.cancel();
        pivotTool.cancel();
        if (motionDragState) {
          restoreMotion(motionDragState.before);
          motionDragState = null;
        }
        // A cancelled stroke never landed: no line, and no end to chain from.
        shiftLine = null;
        strokeEndDoc = null;
        // A second finger took over (gesture transform): drop the one-finger pan
        // and let the recognizer drive pan/zoom/rotate from here.
        if (panDrag) {
          endPan();
          return;
        }
        zoomDrag = null; // a second finger took over: the pinch zooms now
        if (eyedropDrag) {
          endEyedropDrag(false);
          return;
        }
        pressureOf = null;
        snapLine = null;
        snapOrigin = null;
        snapCurve = null;
        perspLine = null;
        perspArc = null;
        // A discarded stroke gives its ink back.
        if (inkStroke) setInkLevel(inkStroke.start);
        inkStroke = null;
        drawingSounds.end();
        // Gesture takeover (e.g. second finger): discard the in-progress fill.
        if (fillStroke) {
          fillStroke = null;
          markDirty();
          return;
        }
        // Gesture takeover mid text transform/drag: revert to the base spec.
        if (textHandleDrag) {
          textHandleDrag = null;
          engine.cancelTextObjectEdit();
          markDirty();
          return;
        }
        pathCaretDrag = null;
        if (textDragStart) {
          textDragStart = null;
          engine.cancelTextMove();
          markDirty();
          return;
        }
        if (vecShapeDrag) {
          vecShapeDrag = null;
          endSmart();
          markDirty();
          return;
        }
        if (artTool.active()) artTool.cancel();
        // A gesture took over mid-drag on the selection: put the shapes back.
        if (vselMove || vselXform || vselDistort || vselPersp || vselSolid || vselMarquee || vselLasso || vselBrush || vselNodeDrag || vselCornerDrag || vselWidthDrag || vselGradDrag || sbDrag || vselCut || vselAnchorBox) {
          sbDrag = null;
          vselCut = null;
          vselAnchorBox = null;
          const id = vselMove?.layerId ?? vselXform?.layerId ?? vselDistort?.layerId ?? vselNodeDrag?.layerId ?? vselCornerDrag?.layerId ?? vselWidthDrag?.layerId ?? vselGradDrag?.layerId;
          vselCornerDrag = null;
          vselWidthDrag = null;
          vselGradDrag = null;
          vselMove = null;
          vselLive = null;
          endSmart();
          vselXform = null;
          vselDistort = null;
          if (vselPersp?.kind === 'slide') cancelPathEdit(vselPersp.layerId);
          vselPersp = null;
          vselSolid = null;
          vselNodeDrag = null;
          vselDblPending = null;
          vselMarquee = null;
          vselLasso = null;
          vselBrush = null;
          if (id) cancelPathEdit(id);
          markDirty();
          return;
        }
        // Gesture takeover mid shape-drag: discard it. Unlike a lifted shape there
        // is nothing to keep — the artist never finished placing it.
        if (shapeDrag) {
          engine.cancelStroke();
          resetShapeState();
          markDirty();
          return;
        }
        // A gesture takeover during a QuickShape edit keeps the shape (just
        // stops any handle drag) — don't discard it. An interrupted MOVE reverts
        // to where the shape was at press, so a stray second finger can't leave
        // it halfway.
        if (shapeEdit) {
          shapeDragHandle = null;
          shapeHoldDrag = null;
          shapeDragAt = null;
          if (shapeMove) {
            const base = shapeMove.base;
            shapeMove = null;
            shapeEdit = { ...shapeEdit, shape: base };
            restrokeShape(base, shapeEdit.ctx);
            markDirty();
          }
          return;
        }
        if (measureDrag && guidesState.measuring) {
          endMeasure();
          return;
        }
        if (guideDrag || guidePending) {
          endGuideDrag();
          return;
        }
        if (symAxisDragging) {
          symAxisDragging = false;
          return;
        }
        if (vpDragIndex !== null) {
          vpDragIndex = null;
          return;
        }
        const tool = toolState.tool;
        if (isSelectTool(tool)) {
          selectionEnd(true);
        } else if (tool === 'move') {
          // Gesture takeover mid-drag: revert this drag, keep the session.
          if (handleDrag && handleDrag.t0 && xform) {
            xform = { ...handleDrag.t0 };
            pushXform();
          } else if (dragBase && xform) {
            xform = { ...dragBase };
            pushXform();
          }
          dragBase = null;
          moveStartDoc = null;
          moveSlop = null;
          handleDrag = null;
          lastDragDoc = null;
          distortDrag = null;
          warpDrag = null;
        } else if (engine.liquifyActive) {
          engine.cancelLiquify();
        } else if (engine.wetStrokeActive) {
          engine.endWetStroke();
        } else if (engine.smudgeActive) {
          resetShapeState();
          engine.cancelSmudge();
        } else if (gradStart) {
          engine.cancelGradient();
          gradStart = null;
        } else {
          resetShapeState();
          engine.cancelStroke();
        }
        markDirty();
      },
      // A second finger added during a pen/mouse interaction (Procreate-style).
      // Only meaningful mid-marquee: toggles circle/square constrain and live-
      // updates the preview. Ignored otherwise, so a resting palm during normal
      // painting has no effect.
      secondaryContact(active: boolean) {
        touchConstrain = active;
        refreshShapeDrag();
        if (selDragStart && selLastDoc) {
          pushMarquee(selLastDoc);
          markDirty();
        }
        // Shape tool: the same keyboard-free constrain. The pointer is usually
        // stationary when the second finger lands, so redraw from here — no move
        // event is coming to do it.
        if (shapeDrag) {
          shapeDrag.constrain = active;
          rebuildShapeDrag();
        }
        // Transform box: the same finger stands in for Shift — proportional on a
        // side handle, snapped on a move. Re-solve from here for the same reason.
        refreshTransformMods(modShift, modAlt);
      },
    };

    /** Load the Mixer with the brush-sized area at a client point, and show
     *  what it holds in the strip's swatch. */
    const loadMixerPatchAt = (clientX: number, clientY: number) => {
      const eb = effectiveBrush();
      const size = docBrushSize(eb.size, viewportState.scale);
      const swatch = engine.loadMixerPatch(toDocRaw(clientX, clientY), size);
      if (!swatch) {
        flashNotice('Nothing under the brush to load');
        return;
      }
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(swatch), 32, 32), 0, 0);
      setMixerPatch(c.toDataURL());
      flashNotice('Brush loaded with the area under it — pick a colour or Clean to unload');
    };

    const pickAt = (client: { x: number; y: number }) => {
      const local = clientToLocal(client.x, client.y);
      const docPoint = screenToDocument(local, viewportState, viewSize(), docSize());
      const hex = engine.pickColor(docPoint, toolState.eyedropperSample);
      // Capture the pre-pick colour once (start of the hold), then keep it as the
      // loupe's "previous" half for the rest of the drag.
      const previous = loupe ? loupe.previous : currentHex();
      if (hex) setHex(hex);
      loupe = { x: local.x, y: local.y, current: hex ?? previous, previous };
      markDirty(); // repaint the overlay so the loupe follows the finger
    };

    // True (unsnapped) canvas rotation accumulated over a single pinch gesture;
    // null between gestures. Lets the cardinal detent latch without trapping the
    // rotation. Reset on every gesture-exit path (transformEnd / quickPinchIn).
    let gestureRawRotation: number | null = null;

    const gestureSink: GestureSink = {
      // Panning with one finger often means a slow drag with pauses — don't let
      // a stationary moment turn into the touch-and-hold eyedropper (which
      // cancels the stroke and would strand the pan mid-gesture).
      // The same for the modes where a canvas drag moves something: resting on
      // it before pulling must not drop it and pick a colour.
      holdEnabled: () => !panMode() && !motionOnCanvas() && !animationState.pegMode,
      transform(g) {
        if (toolState.tool === 'move') {
          // Pinch drives the LAYER transform while the move tool is active.
          const t = ensureXform();
          if (!t) return;
          const cos = Math.cos(-viewportState.rotation);
          const sin = Math.sin(-viewportState.rotation);
          const fx = viewportState.flipX ? -1 : 1;
          const fy = viewportState.flipY ? -1 : 1;
          t.dx += (fx * (cos * g.dx - sin * g.dy)) / viewportState.scale;
          t.dy += (fy * (sin * g.dx + cos * g.dy)) / viewportState.scale;
          t.scale = Math.min(20, Math.max(0.05, t.scale * g.scale));
          // Mirrored on one axis, a clockwise twist on screen is anticlockwise
          // in the document.
          t.rotation += fx * fy * g.rotate;
          pushXform();
          return;
        }
        const centroid = clientToLocal(g.centroidX, g.centroidY);
        panBy(g.dx, g.dy);
        zoomAt(centroid, g.scale, viewSize());
        // Accumulate the TRUE rotation across the gesture, then snap only the
        // display target. Snapping each tiny per-event delta against the already-
        // snapped absolute rotation used to trap it inside the ±5° detent, so a
        // pinch-rotate starting at 0° never rotated (it just zoomed).
        if (gestureRawRotation === null) gestureRawRotation = viewportState.rotation;
        gestureRawRotation += g.rotate;
        const snapped = snapAbsoluteRotation(gestureRawRotation);
        rotateAt(centroid, snapped - viewportState.rotation, viewSize());
      },
      transformEnd() {
        gestureRawRotation = null;
      },
      quickPinchIn: () => {
        gestureRawRotation = null;
        if (toolState.tool !== 'move') fitToView(viewSize(), docSize(), rulerReserve());
      },
      twoFingerTap: () => undo(),
      threeFingerTap: () => redo(),
      fourFingerTap: () => toggleChrome(),
      threeFingerSwipeDown() {
        // Procreate's copy/cut/paste pill (the editor renders it).
        toggleCopyPaste();
      },
      threeFingerScrub() {
        // Procreate: three-finger scrub clears the active layer.
        const id = documentState.activeLayerId;
        if (id) {
          finalizeMoveSession?.(); // else an armed Move session blocks the clear
          engine.clearLayer(id);
        }
        markDirty();
      },
      holdBegin: pickAt,
      holdMove: pickAt,
      holdEnd() {
        loupe = null;
        markDirty(); // clear the loupe from the overlay
      },
    };

    // Tag strokes for the stall monitor: the whole stroke, any single move
    // handler, and the commit on lift (history snapshot, flatten).
    let strokeDone: (() => void) | null = null;
    const closeStroke = () => {
      strokeDone?.();
      strokeDone = null;
    };
    const taggedSink: PaintSink = {
      ...paintSink,
      begin(e) {
        closeStroke();
        strokeDone = stalls.busy('stroke');
        const d = stalls.busy('stroke-begin');
        try {
          paintSink.begin(e);
        } finally {
          d();
        }
      },
      extend(e) {
        const d = stalls.busy('stroke-move');
        try {
          paintSink.extend(e);
        } finally {
          d();
        }
      },
      end() {
        const d = stalls.busy('stroke-end');
        try {
          paintSink.end();
        } finally {
          d();
          closeStroke();
        }
      },
      cancel() {
        try {
          paintSink.cancel();
        } finally {
          closeStroke();
        }
      },
    };
    const router = createPointerRouter(canvas, taggedSink, gestureSink, {
      dipRecovery: () => settingsState.penDipRecovery,
    });

    // ── Interaction track: sample the primary pointer (document space) while
    // recording, so replay/export can show a ghost cursor tracing the user's
    // movement — including hover between strokes, which the command log omits.
    // Passive observers on the same element; they never affect the router. ──
    let recCursorDown = false;
    let lastCursorRec = 0;
    const recCursor = (e: PointerEvent, down?: boolean) => {
      if (!engine.isRecording || !e.isPrimary) return;
      if (down !== undefined) recCursorDown = down;
      const now = performance.now();
      // Throttle continuous moves; always log discrete down/up transitions.
      if (down === undefined && now - lastCursorRec < 33) return;
      lastCursorRec = now;
      const p = toDocRaw(e.clientX, e.clientY);
      engine.recordInteraction({ kind: 'pointer', x: p.x, y: p.y, down: recCursorDown, pt: e.pointerType });
    };
    const recMove = (e: PointerEvent) => recCursor(e);
    const recDown = (e: PointerEvent) => {
      // Any mark made while the eraser key is held makes it a hold, not a tap,
      // so a fast flick-correction still springs back to the drawing tool.
      if (eraserHoldFrom !== null) eraserHoldDrew = true;
      recCursor(e, true);
    };
    const recUp = (e: PointerEvent) => recCursor(e, false);
    canvas.addEventListener('pointermove', recMove, { passive: true });
    canvas.addEventListener('pointerdown', recDown, { passive: true });
    canvas.addEventListener('pointerup', recUp, { passive: true });
    canvas.addEventListener('pointercancel', recUp, { passive: true });

    // Eyedropper-loupe safety net. The loupe lives only while a single-finger
    // hold is in progress; it's normally cleared by the recognizer's holdEnd on
    // lift. But iOS can hijack a long-press (system callout / force-touch) and
    // swallow the matching touchend, orphaning the loupe. A window-level release
    // listener guarantees it clears the instant *any* pointer lifts — the picked
    // colour was already committed live during the drag, so this only hides the
    // overlay chip, never loses the selection.
    const clearLoupe = () => {
      if (loupe) {
        loupe = null;
        markDirty();
      }
    };
    // Any non-touch activity (mouse move/click, pen) means the touch hold is over
    // — so a lingering loupe is an orphan; clear it. Touch moves keep it alive via
    // holdMove, so they're excluded here.
    const clearLoupeIfNotTouch = (e: PointerEvent) => {
      // A hover with nothing pressed while an eyedropper drag is open: its
      // release was lost (field video 2026-11-12 — the loupe froze and every
      // stroke sampled until a zoom). Commit the pick now.
      if (eyedropDrag && releaseWasLost(e)) endEyedropDrag(true);
      if (e.pointerType !== 'touch' && !eyedropDrag) clearLoupe();
    };
    window.addEventListener('pointerup', clearLoupe);
    window.addEventListener('pointercancel', clearLoupe);
    window.addEventListener('touchend', clearLoupe);
    window.addEventListener('touchcancel', clearLoupe);
    window.addEventListener('pointermove', clearLoupeIfNotTouch);
    window.addEventListener('pointerdown', clearLoupeIfNotTouch);

    // ── Wheel navigation ──
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const cursor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (e.ctrlKey || e.metaKey) {
        zoomAt(cursor, Math.exp(-e.deltaY * 0.01), viewSize());
      } else if (e.shiftKey) {
        rotateAt(cursor, snapRotationDelta(-e.deltaY * 0.005), viewSize());
      } else {
        panBy(-e.deltaX, -e.deltaY);
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    // Ctrl+wheel anywhere else in the editor (over a panel, the toolbar) is the
    // browser's page zoom — and a tablet driver's zoom ring sends exactly that.
    // Block it and zoom the canvas about its centre. Runs after the canvas's
    // and any panel's own wheel handler (bubble phase), which claim theirs.
    const onWindowWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented) return;
      e.preventDefault();
      const center = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
      zoomAt(center, Math.exp(-e.deltaY * 0.01), viewSize());
    };
    window.addEventListener('wheel', onWindowWheel, { passive: false });

    // ── Middle-mouse-button pan (any tool) ──
    // The router only starts strokes on the LEFT button, so button 1 is free —
    // claim it here for a universal pan, the way every desktop editor does.
    // preventDefault kills Chrome/Firefox's middle-click autoscroll; the paired
    // auxclick guard stops the click that follows the release.
    // Owned separately from `panDrag` so a middle-click during a Pan-tool drag
    // (or vice-versa) can't end the other one's gesture.
    let auxPanning = false;
    const onAuxDown = (e: PointerEvent) => {
      if (e.button !== 1 || e.pointerType !== 'mouse' || panDrag) return;
      e.preventDefault();
      auxPanning = true;
      beginPan(e.clientX, e.clientY);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Pointer already retired — the window listeners below still finish it.
      }
    };
    const onAuxMove = (e: PointerEvent) => {
      if (auxPanning) movePan(e.clientX, e.clientY);
    };
    const onAuxUp = (e: PointerEvent) => {
      if (!auxPanning || (e.type === 'pointerup' && e.button !== 1)) return;
      auxPanning = false;
      endPan();
    };
    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    canvas.addEventListener('pointerdown', onAuxDown);
    canvas.addEventListener('pointermove', onAuxMove);
    window.addEventListener('pointerup', onAuxUp);
    window.addEventListener('pointercancel', onAuxUp);
    canvas.addEventListener('auxclick', onAuxClick);
    // Right-click with the Pen tool opens the path menu (round 21: Photoshop's
    // right-click path menu). The router already suppresses the browser's own
    // menu; a touch long-press is the eyedropper, so it is left alone.
    const onPathContextMenu = (e: MouseEvent) => {
      if (toolState.tool !== 'pen' || penBuilding()) return;
      if ((e as PointerEvent).pointerType === 'touch') return;
      setPathMenuAt({ x: e.clientX, y: e.clientY });
    };
    canvas.addEventListener('contextmenu', onPathContextMenu);
    // Type on a path edited in place: the overlay draws the caret, so it
    // redraws when the selection or the text changes.
    const onEditorSelection = () => {
      if (pathEditing()) markDirty();
    };
    document.addEventListener('selectionchange', onEditorSelection);
    createEffect(() => {
      pathEditTick();
      if (pathEditing()) markDirty();
    });

    // ── Cursor position readout (status bar) ──
    const onHover = (e: PointerEvent) => {
      const p = screenToDocument(
        clientToLocal(e.clientX, e.clientY),
        viewportState,
        viewSize(),
        docSize(),
      );
      setPointerReadout(p.x, p.y);
      setOverShape(!!shapeEdit && !hitShapeHandle(p) && shapeContains(shapeEdit.shape, p, grabSlack()));
      // Track the cursor for the polygon-select rubber-band edge. Holding Shift
      // constrains the edge to 45° increments from the last vertex.
      if (toolState.tool === 'select-poly' && polyPoints.length > 0) {
        const last = polyPoints[polyPoints.length - 1];
        polyCursor = e.shiftKey ? constrainTo45(last, p) : p;
        markDirty();
      }
      // Live Paint Bucket (v0.269.0): highlight the area under the pointer.
      if (toolState.tool === 'vselect' && toolState.vselectMode === 'livepaint') {
        const v = activeVector();
        const found = v ? livePaintAtCanvas(v, p, isolationScope(v.id)) : null;
        const f = found?.t.face ?? null;
        lpHoverSpace = found?.space ?? null;
        if (f !== lpHover) {
          lpHover = f;
          markDirty();
        }
      } else if (lpHover) {
        lpHover = null;
        markDirty();
      }
      // Shape Builder: highlight the piece under the pointer.
      if (toolState.tool === 'vselect' && !sbDrag) {
        const sb = activeBuilder();
        const f = sb ? sbFaceAt(sb.faces, vselSpace().to(p)) : -1;
        if (f !== sbHover) {
          sbHover = f;
          markDirty();
        }
      }
      // Pen: track the cursor for the rubber-band while building; also keep the
      // edit overlay (active path layer) repainting as the pointer moves.
      if (toolState.tool === 'pen') {
        if (penBuilding()) penCursor = p;
        markDirty();
      }
    };
    const onHoverLeave = () => clearPointerReadout();
    canvas.addEventListener('pointermove', onHover, { passive: true });
    canvas.addEventListener('pointerleave', onHoverLeave, { passive: true });

    /** Run a registry action (shortcut or menu bar). `e` is the key event when
     *  it came from the keyboard — only the eraser's hold-to-erase needs it.
     *  Returns false when the action doesn't apply right now (e.g. [ / ] with a
     *  non-brush tool), so a key keeps whatever meaning it has elsewhere. */
    const runRegistryAction = (action: ActionId, e: KeyboardEvent | null): boolean => {
      const center = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
      // [ / ] only resize the brush while a brush-like tool is active.
      // Shape included: [ and ] set the weight of the line a shape is drawn with.
      const brushy =
        toolState.tool === 'brush' ||
        toolState.tool === 'eraser' ||
        toolState.tool === 'smudge' ||
        toolState.tool === 'mixer' ||
        toolState.tool === 'shape';
      switch (action) {
        case 'tool-brush':
          pickTool('brush');
          break;
        case 'tool-eraser':
          // Auto-repeat must not restart the hold, or the "from" tool would be
          // overwritten with 'eraser' and release would have nowhere to go back to.
          // On a vector layer the Eraser is offered on a paint layer instead
          // (checked first: the hold below must see the tool before it).
          if (activeIsVectorLayer()) {
            offerPaintLayer('eraser');
            break;
          }
          if (e && !e.repeat && toolState.tool !== 'eraser' && eraserHoldFrom === null) {
            eraserHoldFrom = toolState.tool;
            eraserHoldCode = e.code;
            eraserHoldAt = e.timeStamp;
            eraserHoldDrew = false;
          }
          setTool('eraser');
          break;
        case 'tool-fill':
          pickTool('fill');
          break;
        case 'tool-eyedropper':
          setTool('eyedropper');
          break;
        case 'tool-move':
          // On a vector layer V is Selection, as in Illustrator, Affinity and
          // Figma: it picks shapes and drags them (v0.259.2). Ctrl/Cmd+T
          // still transforms the whole layer, and so does V with several
          // layers picked in the Layers panel (they move as one).
          if (activeIsPathLayer() && !(e?.ctrlKey || e?.metaKey) && selectedLayerIds().size < 2) {
            setTool('vselect');
            // Unlicensed, setTool said why and left the tool as it was.
            if (toolState.tool === 'vselect') {
              endCutMode();
              endWidthMode();
              endShapeBuilder();
              setVselectMode('select');
            }
          } else setTool('move');
          break;
        case 'tool-pan':
          setTool('pan');
          break;
        case 'tool-smudge':
          pickTool('smudge');
          break;
        case 'tool-mixer':
          pickTool('mixer');
          break;
        case 'tool-text':
          setTool('text');
          revealPropertiesPanel();
          break;
        case 'tool-pen':
          setTool('pen');
          break;
        case 'tool-shape':
          setTool('shape');
          break;
        case 'tool-pencil':
          setTool('shape');
          setShapeKind('pencil');
          break;
        case 'tool-vselect':
          // A again switches Select ↔ Direct Select (v0.259.1).
          if (toolState.tool === 'vselect') {
            setVselectMode(toolState.vselectMode === 'direct' ? 'select' : 'direct');
            flashNotice(toolState.vselectMode === 'direct' ? 'Direct Select — click a shape to edit its points' : 'Select Shape — click to select, double-click to edit points', 2000);
          } else {
            // A is Direct Selection (Illustrator); V is Selection (v0.259.2).
            setTool('vselect');
            // Read afresh: setTool may have refused (licence), so no narrowing here.
            if ((toolState.tool as string) === 'vselect') setVselectMode('direct');
          }
          break;
        case 'tool-artboard':
          setTool('artboard');
          break;
        case 'tool-select-rect':
          setTool('select-rect');
          break;
        case 'tool-select-lasso':
          setTool('select-lasso');
          break;
        case 'tool-select-wand':
          setTool('select-wand');
          break;
        case 'fill-foreground':
          fillActiveLayer(currentHex());
          break;
        case 'fill-background':
          fillActiveLayer(backgroundHex());
          break;
        case 'color-swap':
          swapColors();
          flashNotice(`Foreground ${currentHex()}`);
          break;
        case 'dip-ink':
          dipNib();
          flashNotice('Nib dipped: full of ink');
          break;
        case 'color-reset':
          resetColors();
          flashNotice('Colours reset — black on white');
          break;
        case 'toggle-fill-shape':
          toggleFillShapeMode();
          flashNotice(toolState.fillShapeMode ? 'Fill mode on' : 'Fill mode off');
          break;
        case 'toggle-symmetry':
          toggleSymmetry();
          flashNotice(guidesState.symmetry.mode === 'off' ? 'Symmetry off' : 'Symmetry on');
          break;
        case 'toggle-symmetry-move-axis':
          if (guidesState.symmetry.mode === 'off') {
            flashNotice('Symmetry is off');
          } else {
            toggleSymmetryEditing();
            flashNotice(guidesState.symmetry.editing ? 'Move axis: drag the canvas' : 'Move axis off');
          }
          break;
        case 'toggle-perspective-edit':
          if (!guidesState.perspective.enabled) {
            flashNotice('Perspective is off');
          } else {
            setPerspectiveEditing(!guidesState.perspective.editing);
            flashNotice(
              guidesState.perspective.editing ? 'Edit points: drag the VP handles' : 'Edit points off',
            );
          }
          break;
        case 'toggle-rulers':
          toggleRulers();
          flashNotice(
            guidesState.rulers ? 'Rulers on — drag from a bar to add a guide' : 'Rulers off',
          );
          break;
        case 'vector-group':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.group();
          else flashNotice('Select shapes with Select Shape (A) to group them', 2400);
          break;
        case 'vector-ungroup':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.ungroup();
          else flashNotice('Select a group with Select Shape (A) to ungroup it', 2400);
          break;
        case 'vector-clip':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.makeClip();
          break;
        case 'vector-release-clip':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.releaseClip();
          break;
        case 'vector-blend':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.makeBlend();
          else flashNotice('Select two shapes with Select Shape (V) to blend them', 2400);
          break;
        case 'vector-release-blend':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.blendCommand('release');
          break;
        case 'vector-compound':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.makeCompound();
          break;
        case 'vector-cut':
          vectorSelectionActions()?.toggleCut();
          break;
        case 'vector-width':
          vectorSelectionActions()?.toggleWidth();
          break;
        case 'vector-join':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.join();
          else flashNotice('Select open paths with Select Shape (A) to join them', 2400);
          break;
        case 'vector-release-compound':
          if (toolState.tool === 'vselect') vectorSelectionActions()?.releaseCompound();
          break;
        case 'create-outlines':
          void createOutlinesHere();
          break;
        case 'toggle-smart-guides':
          toggleSmartGuides();
          flashNotice(uiState.smartGuides ? 'Smart guides on — shapes snap to each other' : 'Smart guides off');
          break;
        case 'toggle-guides-edit':
          // Never gated on already having guides: this mode is also how a
          // free-angle guide is drawn, so refusing it when the list is empty
          // would lock the only way to make one.
          toggleGuidesEditing();
          flashNotice(
            guidesState.linesEditing
              ? 'Edit guides: drag to draw one, drag a guide to move it, Alt-drag to angle it'
              : 'Edit guides off',
          );
          break;
        case 'toggle-measure':
          toggleMeasuring();
          flashNotice(guidesState.measuring ? 'Measure: drag on the canvas' : 'Measure off');
          break;
        case 'brush-size-down':
          if (!brushy) return false;
          setSize(brushState.size / 1.2);
          break;
        case 'brush-size-up':
          if (!brushy) return false;
          setSize(brushState.size * 1.2);
          break;
        case 'brush-angle-down':
          if (!brushy) return false;
          setTipAngleDeg(brushState.tipAngleDeg - DIAL_SNAP_DEG);
          break;
        case 'brush-angle-up':
          if (!brushy) return false;
          setTipAngleDeg(brushState.tipAngleDeg + DIAL_SNAP_DEG);
          break;
        case 'zoom-in':
          zoomAt(center, 1.25, viewSize());
          break;
        case 'zoom-out':
          zoomAt(center, 0.8, viewSize());
          break;
        case 'zoom-fit':
          fitToView(viewSize(), docSize(), rulerReserve());
          break;
        case 'zoom-100':
          resetViewport();
          break;
        case 'rotate-left':
          rotateStep(-1, viewSize());
          break;
        case 'rotate-right':
          rotateStep(1, viewSize());
          break;
        case 'rotate-reset':
          resetRotation(viewSize());
          break;
        case 'flip-horizontal':
          toggleFlip('x');
          break;
        case 'flip-vertical':
          toggleFlip('y');
          break;
        case 'toggle-layers-panel':
          togglePanel('layers');
          break;
        case 'toggle-brush-panel':
          togglePanel('brush');
          break;
        case 'toggle-reference':
          togglePanel('reference');
          break;
        case 'toggle-help':
          toggleHelp();
          break;
        case 'toggle-settings':
          toggleSettings();
          break;
        case 'toggle-command-palette':
          toggleCommandPalette();
          break;
        case 'anim-toggle':
          setAnimationEnabled();
          flashNotice(animationState.enabled ? 'Animation mode on' : 'Animation mode off');
          break;
        // The rest only make sense with the timeline up; without it they stay
        // unhandled so the key keeps whatever meaning it has elsewhere.
        case 'anim-play-pause':
          if (!animationState.enabled) return false;
          setPlaying();
          break;
        case 'anim-prev-frame':
          if (!animationState.enabled) return false;
          gotoFrame(-1);
          break;
        case 'anim-next-frame':
          if (!animationState.enabled) return false;
          gotoFrame(1);
          break;
        case 'anim-first-frame':
          if (!animationState.enabled) return false;
          firstFrame();
          break;
        case 'anim-last-frame':
          if (!animationState.enabled) return false;
          lastFrame();
          break;
        case 'anim-add-frame':
          if (!animationState.enabled) return false;
          addFrameAfterCurrent();
          break;
        case 'anim-toggle-onion':
          if (!animationState.enabled) return false;
          toggleOnion();
          flashNotice(animationState.settings.onionEnabled ? 'Onion skins on' : 'Onion skins off');
          break;
        case 'anim-add-marker':
          if (!animationState.enabled) return false;
          addMarkerAtPlayhead();
          flashNotice(`Marker at frame ${animationState.slot + 1}`);
          break;
        case 'anim-prev-marker':
          if (!animationState.enabled) return false;
          gotoMarker(-1);
          break;
        case 'anim-next-marker':
          if (!animationState.enabled) return false;
          gotoMarker(1);
          break;
        case 'anim-mark-in':
          if (!animationState.enabled) return false;
          setMarkIn();
          flashNotice(`Play range starts at frame ${animationState.slot + 1}`);
          break;
        case 'anim-mark-out':
          if (!animationState.enabled) return false;
          setMarkOut();
          flashNotice(`Play range ends at frame ${animationState.slot + 1}`);
          break;
        default:
          return false;
      }
      return true;
    };
    registerActionRunner((id) => runRegistryAction(id, null));
    onCleanup(() => registerActionRunner(null));

    // ── Keyboard navigation ──
    /** Shortcuts that only move the view, so they work with an adjustment open. */
    const VIEW_ONLY_ACTIONS = new Set<string>(['zoom-in', 'zoom-out', 'zoom-fit', 'zoom-100', 'rotate-left', 'rotate-right', 'rotate-reset']);
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd with = - 0 is the browser's page zoom, and what tablet
      // express keys send. Never let it through — it scales the whole app —
      // and drive the canvas with it instead, unless something below owns the
      // keyboard (typing, Settings), where it is just blocked. An open
      // adjustment does not: zooming in to judge the effect is the point
      // (round 45; Photoshop zooms inside its adjustment dialogs too).
      const pageZoom = browserZoomAction(e);
      if (pageZoom) {
        e.preventDefault();
        if (!isTextEntryTarget(e.target) && !uiState.settingsOpen) {
          runRegistryAction(pageZoom, e);
        }
        return;
      }
      // Only bail when focus is in a TEXT-ENTRY control (typing). Sliders
      // (range), checkboxes, colour swatches and buttons should NOT swallow
      // canvas shortcuts — otherwise tapping e.g. a brush-size slider parks
      // focus there and Ctrl+A / Delete silently stop working.
      if (isTextEntryTarget(e.target)) return;
      // Settings dialog (incl. shortcut capture) owns the keyboard while open.
      if (uiState.settingsOpen) return;
      // Command palette owns the keyboard while open.
      if (uiState.commandPaletteOpen) return;
      // Undo/redo reach an open adjustment too: the history store routes them
      // to the panel's own edits first (round 43 — it used to be swallowed).
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        if (e.shiftKey) redo();
        else undo();
        e.preventDefault();
        return;
      }
      // An open adjustment session owns Enter/Esc (Apply/Cancel) and shouldn't
      // let tool shortcuts fire underneath its panel. Moving the view is
      // allowed — zoom, rotate, Space-pan — since it changes nothing in the
      // drawing and is how you check the effect up close (round 45).
      if (adjustmentsState.activeKind) {
        if (e.code === 'Space' || e.key === ' ') {
          if (!e.repeat) setSpacePan(true);
          e.preventDefault();
          return;
        }
        const viewAction = actionForEvent(e);
        if (viewAction && VIEW_ONLY_ACTIONS.has(viewAction) && runRegistryAction(viewAction, e)) e.preventDefault();
        return;
      }
      // Shift/Alt pressed mid-transform-drag: re-apply straight away — the
      // pointer is usually standing still, so no move event is coming to do it.
      if (lastDragDoc && (e.key === 'Shift' || e.key === 'Alt')) {
        refreshTransformMods(e.shiftKey, e.altKey);
        return;
      }
      // The same for a shape drag: Shift locks a line to 45° and a turn to 15°.
      if (shapeDragAt && e.key === 'Shift') {
        if (!e.repeat) refreshShapeDrag(true);
        return;
      }
      // Space = temporary pan while held (any tool). preventDefault stops the
      // page from scrolling AND stops Space from "clicking" a focused toolbar
      // button — after tapping a tool the focus is still on it. Auto-repeat
      // re-fires keydown, so only the first one matters.
      if (e.code === 'Space' || e.key === ' ') {
        if (!e.repeat) setSpacePan(true);
        e.preventDefault();
        return;
      }
      // Ctrl/Cmd+Shift+Alt+E: merge all visible layers into a new layer on top,
      // keeping the originals (Photoshop "Stamp Visible"). e.code so Alt's
      // character remap on some layouts doesn't hide the E.
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.altKey &&
        (e.code === 'KeyE' || e.key === 'e' || e.key === 'E')
      ) {
        engine.stampVisible();
        markDirty();
        e.preventDefault();
        return;
      }
      // Copy / Cut / Delete / Select all / Esc for motion keys, while the
      // timeline is what was touched last (v0.272.3).
      if (handleRouteKey(e) || handleKeyShortcut(e)) {
        e.preventDefault();
        return;
      }
      // Ctrl/Cmd+Y: toggle the grayscale value-check view (Krita/Photoshop muscle
      // memory — there redo is Ctrl+Shift+Z, so Y is free for this).
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'y' || e.key === 'Y')) {
        toggleGrayscale();
        e.preventDefault();
        return;
      }
      // Ctrl/Cmd+Shift+Y: Outline view (Illustrator's is Ctrl+Y, ours is
      // grayscale).
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
        toggleOutlineView();
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        // Illustrator's Transform Again (v0.252.11) with Select Shape and a
        // selection; Deselect everywhere else, as before.
        if (toolState.tool === 'vselect' && !e.shiftKey && selectedNow().length && vectorSelectionActions()?.transformAgain()) {
          e.preventDefault();
          return;
        }
        resetSelectionDrafts();
        engine.deselect();
        markDirty();
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'a' || e.key === 'A')) {
        engine.selectAll();
        markDirty();
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'i' || e.key === 'I')) {
        engine.invertSelection();
        markDirty();
        e.preventDefault();
        return;
      }
      // Copy / Cut (paste is handled by the window 'paste' listener so it can
      // also catch images from the system clipboard).
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        doCopy();
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'x' || e.key === 'X')) {
        doCut();
        e.preventDefault();
        return;
      }
      // Layer via Copy / Cut (Photoshop's Ctrl+J / Shift+Ctrl+J).
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'j' || e.key === 'J')) {
        doSelectionToLayer(e.shiftKey);
        e.preventDefault();
        return;
      }
      if (e.key === 'Enter') {
        if (canvasResizeState.active) {
          applyCanvasResize();
          markDirty();
          e.preventDefault();
          return;
        }
        if (shapeEdit) {
          commitShapeEdit();
          e.preventDefault();
          return;
        }
        if (documentState.transformPending) {
          applyXform();
          e.preventDefault();
          return;
        }
        if (toolState.tool === 'select-poly' && polyPoints.length > 2) {
          commitPoly();
          e.preventDefault();
          return;
        }
        if (toolState.tool === 'pen' && penCommittable()) {
          penCommit(false); // finish as an open path
          e.preventDefault();
          return;
        }
      }
      if (e.key === '?') {
        toggleHelp();
        e.preventDefault();
        return;
      }
      // Tab: Zen mode — hide/show all chrome for a distraction-free canvas
      // (Photoshop/Procreate convention). Ignore the modifier combos so
      // Ctrl/Alt+Tab stay with the OS/browser.
      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        toggleChrome();
        e.preventDefault();
        return;
      }
      // Pen: Backspace removes the last placed anchor while building (before the
      // layer-clear binding below claims it).
      if (e.key === 'Backspace' && toolState.tool === 'pen' && penBuilding()) {
        penBackspace();
        e.preventDefault();
        return;
      }
      // A MODIFIED Backspace is a fill (Alt = foreground, Ctrl/⌘ = background),
      // handled by the shortcut registry below; only the bare key clears.
      // Select Shape: Delete removes the selected objects, not the layer's pixels.
      if (toolState.tool === 'artboard' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const id = selectedArtboardId();
        if ((e.key === 'Delete' || e.key === 'Backspace') && id) {
          e.preventDefault();
          artboardActionsImpl.remove(id);
          return;
        }
        if (e.key === 'Escape' && id) {
          e.preventDefault();
          selectArtboard(null);
          markDirty();
          return;
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && toolState.tool === 'vselect' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        // A freeform gradient's picked colour point (v0.268.0): Delete removes it.
        const fgt = activeGradTarget();
        const ff = fgt?.spec.fill?.field;
        if (fgt && ff && fieldPointIndex() >= 0) {
          if (ff.kind !== 'freeform') return void flashNotice('A mesh keeps its points: change Rows or Columns instead', 2400);
          if (ff.points.length <= 1) return void flashNotice('A freeform gradient keeps at least one point', 2400);
          if (findLayerMeta(fgt.id)?.locked) return void flashNotice('Layer is locked', 2000);
          endFieldColorEdit();
          beginPathEdit(fgt.id);
          previewPathObject(fgt.id, fgt.index, removeFreeformPoint(JSON.parse(JSON.stringify(fgt.spec)) as PathSpec, fieldPointIndex()));
          commitPathEdit(fgt.id, fgt.index);
          setFieldPointIndex(-1);
          markDirty();
          return;
        }
        // Puppet Warp (v0.263.0): with a pin picked, Delete removes the pin.
        if (toolState.vselectMode === 'puppet' && (vectorSelectionActions()?.puppetInfo()?.picked ?? -1) >= 0) {
          vectorSelectionActions()?.puppetCommand('remove-pin');
          return;
        }
        // Editing points with points picked (v0.243.0): delete those points.
        const nt = activeNodeTarget();
        const picked = nt ? liveAnchors(nt.spec) : [];
        if (nt && picked.length) {
          if (findLayerMeta(nt.id)?.locked) return void flashNotice('Layer is locked', 2000);
          const next = deleteAnchors(structuredClone(unwrap(nt.spec)) as PathSpec, picked);
          setSelectedAnchors([]);
          if (next) updatePathObject(nt.id, nt.index, next);
          else deleteVSelection(); // every point gone: the shape goes
          markDirty();
          return;
        }
        deleteVSelection();
        return;
      }
      // Enter edits the one selected shape's points; Esc steps back out of
      // point editing first, then drops the selection.
      if (e.key === 'Enter' && toolState.tool === 'vselect' && !activeNodeTarget() && selectedNow().length === 1) {
        e.preventDefault();
        vectorSelectionActions()?.toggleNodes();
        return;
      }
      // Esc drops a Lasso Fill / Erase (or Fill mode) shape still being drawn.
      if (e.key === 'Escape' && fillStroke) {
        fillStroke = null;
        fillCancelled = true;
        e.preventDefault();
        markDirty();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && activeCut()) {
        endCutMode();
        markDirty();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && activeWidth()) {
        endWidthMode();
        markDirty();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && activeBuilder()) {
        endShapeBuilder();
        markDirty();
        return;
      }
      // Shift+M: Shape Builder (Illustrator's key) for two or more selected shapes.
      if ((e.key === 'M' || e.key === 'm') && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && toolState.tool === 'vselect') {
        e.preventDefault();
        vectorSelectionActions()?.toggleShapeBuilder();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && activeGradTarget()) {
        endGradientEdit();
        markDirty();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && activeNodeTarget()) {
        endNodeEdit();
        markDirty();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && vectorIsolation()) {
        exitIsolation();
        clearVectorSelection();
        markDirty();
        return;
      }
      if (e.key === 'Escape' && toolState.tool === 'vselect' && vectorSelection()) {
        clearVectorSelection();
        markDirty();
        return;
      }
      // Text tool with a text box selected: Delete removes that text object,
      // as it removes shapes in Select Shape (user request 2026-12-24).
      if ((e.key === 'Delete' || e.key === 'Backspace') && toolState.tool === 'text' && toolState.activeText && !textEdit()
        && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (deleteSelectedText()) markDirty();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const block = activeLayerClearBlock();
        if (block) {
          flashNotice(block); // locked / group / text layer — say why, don't no-op silently
          return;
        }
        finalizeMoveSession?.(); // else an armed Move session blocks the clear
        engine.clearLayer(documentState.activeLayerId!);
        markDirty();
        return;
      }
      if (e.key === 'Escape') {
        if (uiState.helpOpen) {
          toggleHelp(false);
          return;
        }
        if (canvasResizeState.active) {
          canvasResizeDrag = null;
          cancelCanvasResize();
          markDirty();
          e.preventDefault();
          return;
        }
        // A finished measurement stays on screen so you can read it; Escape is
        // how it goes away. Before the guide edit mode, so one press clears the
        // measurement and a second leaves the mode.
        if (measureDrag) {
          clearMeasure();
          e.preventDefault();
          return;
        }
        if (guidesState.measuring || guidesState.linesEditing) {
          setMeasuring(false);
          setGuidesEditing(false);
          e.preventDefault();
          return;
        }
        if (shapeEdit) {
          cancelShapeEdit();
          e.preventDefault();
          return;
        }
        if (toolState.tool === 'pen' && penEditDrag) {
          cancelPathEdit(penEditActiveId()); // abandon the drag-edit, restore the path
          penEditDrag = null;
          penEditBase = null;
          penEditPreview = null;
          markDirty();
          e.preventDefault();
          return;
        }
        if (toolState.tool === 'pen' && penBuilding()) {
          penReset(); // discard the in-progress path
          markDirty();
          e.preventDefault();
          return;
        }
        if (documentState.transformPending) {
          cancelXform();
          return;
        }
        // Text tool: Esc with a text still open (focus moved to a panel)
        // keeps it; with nothing open it leaves the tool for the one used
        // before (v0.267.0).
        if (toolState.tool === 'text') {
          e.preventDefault();
          if (textEdit()) void commitTextEditor();
          else leaveTextTool();
          return;
        }
        resetSelectionDrafts();
        engine.cancelSelectionPreview();
        markDirty();
        return;
      }
      // Registry-driven shortcuts (rebindable in Settings). Selection /
      // clipboard / transform combos above stay hard-wired for now.
      const action = actionForEvent(e);
      if (!action || action === 'toggle-command-palette') return;
      if (runRegistryAction(action, e)) e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);

    // Releasing Space drops the temporary pan. A pan drag already in flight is
    // left alone — the sink finishes it on pointerup, so lifting the key
    // mid-drag doesn't strand the gesture in the previous tool. Window blur /
    // tab hide clear it too: a keyup delivered to another window would never
    // reach us and Space would stay stuck down.
    const releaseSpacePan = () => setSpacePan(false);
    /** End a hold-to-erase. `springBack` false = the press was a tap, so latch. */
    const endEraserHold = (springBack: boolean) => {
      const from = eraserHoldFrom;
      eraserHoldFrom = null;
      eraserHoldCode = null;
      eraserHoldDrew = false;
      // Only spring back if the eraser is still what we switched to — the user
      // may have picked another tool while holding, and that choice wins.
      if (springBack && from !== null && toolState.tool === 'eraser') setTool(from);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') releaseSpacePan();
      if (lastDragDoc && (e.key === 'Shift' || e.key === 'Alt')) refreshTransformMods(e.shiftKey, e.altKey);
      if (shapeDragAt && e.key === 'Shift') refreshShapeDrag(false);
      if (eraserHoldCode !== null && e.code === eraserHoldCode) {
        // Drew while holding ⇒ always a hold, however brief. Otherwise fall back
        // to the duration, so a quick tap still latches the eraser as before.
        endEraserHold(eraserHoldDrew || e.timeStamp - eraserHoldAt >= ERASER_HOLD_MS);
      }
    };
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseSpacePan);
    // A keyup delivered to another window never reaches us, so a blur would
    // otherwise strand the temporary eraser latched on. Spring back.
    const releaseEraserHold = () => {
      if (eraserHoldFrom !== null) endEraserHold(true);
    };
    window.addEventListener('blur', releaseEraserHold);
    // Alt tracking for the Alt-eyedropper (input/alt-key.ts). Separate from
    // onKeyDown, whose early returns (palette open, adjustment session) must
    // not leave it stale. A lone Alt keyup is kept from opening the browser's
    // menu mode, which is what strands the modifier on Windows.
    const onAltKeyDown = (e: KeyboardEvent) => altKey.keyDown(e);
    const onAltKeyUp = (e: KeyboardEvent) => {
      if (altKey.keyUp(e)) e.preventDefault();
    };
    const resetAltKey = () => altKey.reset();
    window.addEventListener('keydown', onAltKeyDown, true);
    window.addEventListener('keyup', onAltKeyUp, true);
    window.addEventListener('blur', resetAltKey);

    onCleanup(() => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      registerHistoryHandler(null);
      registerDocumentHandler(null);
      registerThumbnailer(null);
      registerSelectionHandler(null);
      registerAdjustmentHandler(null);
      setTransformPending(false);
      router.dispose();
      canvas.removeEventListener('pointermove', recMove);
      canvas.removeEventListener('pointerdown', recDown);
      canvas.removeEventListener('pointerup', recUp);
      canvas.removeEventListener('pointercancel', recUp);
      window.removeEventListener('pointerup', clearLoupe);
      window.removeEventListener('pointercancel', clearLoupe);
      window.removeEventListener('touchend', clearLoupe);
      window.removeEventListener('touchcancel', clearLoupe);
      window.removeEventListener('pointermove', clearLoupeIfNotTouch);
      window.removeEventListener('pointerdown', clearLoupeIfNotTouch);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('wheel', onWindowWheel);
      canvas.removeEventListener('pointerdown', onAuxDown);
      canvas.removeEventListener('pointermove', onAuxMove);
      window.removeEventListener('pointerup', onAuxUp);
      window.removeEventListener('pointercancel', onAuxUp);
      canvas.removeEventListener('auxclick', onAuxClick);
      canvas.removeEventListener('contextmenu', onPathContextMenu);
      document.removeEventListener('selectionchange', onEditorSelection);
      canvas.removeEventListener('pointermove', onHover);
      canvas.removeEventListener('pointerleave', onHoverLeave);
      clearPointerReadout();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseSpacePan);
      window.removeEventListener('blur', releaseEraserHold);
      window.removeEventListener('keydown', onAltKeyDown, true);
      window.removeEventListener('keyup', onAltKeyUp, true);
      window.removeEventListener('blur', resetAltKey);
      document.removeEventListener('visibilitychange', onVisibility);
      // Persist pending edits, then dispose — disposing first would delete the
      // textures mid-serialization. Never persist a replay/export state: the
      // stored document is still the user's (autosave is suspended during those).
      //
      // v0.171.3: this used to look only for a *scheduled* save, so a save
      // already **in flight** — the ordinary case when you switch documents a
      // couple of seconds after painting — was not waited for. `dispose()` then
      // deleted the textures while that save was still reading them, and a read
      // from a deleted framebuffer comes back transparent, not failed. The
      // switched-away document was written back empty. Wait for the running
      // save first, then write whatever is still pending, and only then dispose.
      // Round 21: settle wet paint before the last save, or it is written
      // half-deposited (a no-op once `leaveDocument` has already dried it).
      const wasWet = !disposing && engine.wetActive;
      if (wasWet) engine.dryWet();
      const hadPending = saveTimer !== null || unsaved || saveQueue.takePending() || wasWet;
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = null;
      disposing = true;
      const replaying = replayActive || replayState.exporting;
      void (async () => {
        try {
          await saveQueue.settled();
          if (hadPending && !replaying) await doSave();
        } catch (err) {
          console.error('[save] final save on teardown failed:', err);
          logHealth('save-failed', `on close: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          engine.dispose();
        }
      })();
    });
  });

  return (
    <>
      {/* The graphics never came back (v0.253.1): thrown inside the render, so
          the app's error boundary shows the graphics-reset screen. */}
      {graphicsGone() ? throwGraphicsGone() : null}
      {/* Desktop scrollbars over the canvas edges (round 23); DOM, so they never
          take a press meant for painting. */}
      <CanvasScrollbars docWidth={props.docWidth} docHeight={props.docHeight} />
      <canvas
        ref={canvasRef}
        class="paint-canvas"
        classList={{
          'paint-canvas--move': toolState.tool === 'move' || overShape(),
          'paint-canvas--sampling': adjustmentsState.sampling || toolState.tool === 'eyedropper',
          'paint-canvas--pan': panMode() && !panning(),
          'paint-canvas--zoom': toolState.tool === 'zoom' && !panMode(),
          'paint-canvas--panning': panning(),
        }}
        onPointerMove={updateCursor}
        onPointerLeave={() => {
          setOverShape(false);
          setCursor(null);
          prevCursorPos = null;
          hoverAngle = null;
        }}
      />
      <canvas ref={overlayRef} class="guides-overlay" aria-hidden="true" />
      <Show when={cursorTool() ? cursor() : null}>
        {(c) => {
          // Cursor diameter in screen px. docBrushSize() folds in the scaling
          // mode, so in 'screen' mode the ring stays a constant size on screen.
          // The ring is the brush's full size for a pen too (v0.258.3; user's
          // pick 2026-12-26): sized at the last stroke's pressure (v0.241.12)
          // it shrank to a dot after a light stroke and grew after a hard
          // one. A hovering pen adds a faint inner ring at its usual pressure
          // (dabDiameterAt — the dab loop's own size paths), averaged over
          // recent strokes, so the real mark size is still shown.
          const fullD = () => Math.max(CURSOR_MIN_D, docBrushSize(brushState.size, viewportState.scale) * viewportState.scale);
          const d = fullD;
          const usualD = () => {
            if (!c().pen || toolState.tool === 'smudge' || toolState.tool === 'mixer') return null;
            const eb = effectiveBrush();
            const u = dabDiameterAt({ ...eb, size: docBrushSize(eb.size, viewportState.scale) }, typicalPenPressure()) * viewportState.scale;
            // Only when it says something: clearly smaller than the ring, and big enough to see.
            return u < d() * 0.85 && u >= CURSOR_MIN_D ? u : null;
          };
          // A ring wider than the view says nothing: past that, the crosshair.
          const tooBig = () => d() > Math.min(canvasRef?.clientWidth || Infinity, canvasRef?.clientHeight || Infinity);
          const style = () => settingsState.brushCursor;
          const showRing = () => (style() === 'ring' || style() === 'both') && !tooBig();
          // The centre marker is size-independent on purpose: its whole job is
          // marking the exact point when the ring is too big (or absent) to
          // tell you where the dab lands.
          const showCross = () => style() === 'crosshair' || style() === 'both' || ((style() === 'ring') && tooBig());
          // Colour mode drops the difference blend — the point is to show the
          // actual paint colour, which inverting would defeat.
          const tint = () => (settingsState.cursorUseColor ? currentHex() : undefined);
          return (
            <>
              <Show when={showRing() && style() !== 'dot' && cursorShape()}>
                {(path) => (
                  <svg
                    class="brush-cursor-shape"
                    classList={{ 'brush-cursor--tinted': settingsState.cursorUseColor }}
                    viewBox="0 0 1 1"
                    preserveAspectRatio="none"
                    width={d()}
                    height={d()}
                    aria-hidden="true"
                    style={{ left: `${c().x}px`, top: `${c().y}px`, transform: cursorTransform() }}
                  >
                    <path
                      d={path()}
                      fill="none"
                      stroke={tint() ?? 'rgba(0,0,0,0.85)'}
                      stroke-width={settingsState.cursorThickness}
                      vector-effect="non-scaling-stroke"
                    />
                  </svg>
                )}
              </Show>
              <Show when={(showRing() && !cursorShape()) || style() === 'dot'}>
                <div
                  class="brush-cursor"
                  classList={{
                    'brush-cursor--square': cursorSquare(),
                    'brush-cursor--dot': style() === 'dot',
                    'brush-cursor--tinted': settingsState.cursorUseColor,
                  }}
                  style={{
                    left: `${c().x}px`,
                    top: `${c().y}px`,
                    width: style() === 'dot' ? '7px' : `${d()}px`,
                    height: style() === 'dot' ? '7px' : `${d()}px`,
                    transform: style() === 'dot' ? 'translate(-50%, -50%)' : cursorTransform(),
                    ...(tint() ? { 'border-color': tint(), background: style() === 'dot' ? tint() : undefined } : {}),
                    'border-width': `${settingsState.cursorThickness}px`,
                  }}
                />
              </Show>
              <Show when={showRing() && style() !== 'dot' ? usualD() : null}>
                {(u) => (
                  <div
                    class="brush-cursor brush-cursor--usual"
                    classList={{ 'brush-cursor--square': cursorSquare(), 'brush-cursor--tinted': settingsState.cursorUseColor }}
                    data-testid="brush-cursor-usual"
                    style={{
                      left: `${c().x}px`,
                      top: `${c().y}px`,
                      width: `${u()}px`,
                      height: `${u()}px`,
                      transform: cursorTransform(),
                      ...(tint() ? { 'border-color': tint() } : {}),
                      'border-width': `${settingsState.cursorThickness}px`,
                    }}
                  />
                )}
              </Show>
              <Show when={showCross()}>
                <div
                  class="brush-cursor-cross"
                  classList={{ 'brush-cursor--tinted': settingsState.cursorUseColor }}
                  style={{
                    left: `${c().x}px`,
                    top: `${c().y}px`,
                    ...(tint() ? { color: tint() } : {}),
                  }}
                />
              </Show>
            </>
          );
        }}
      </Show>
      <Show when={wetUi()}>
        <div class="wet-controls">
          <div
            class="wet-tilt-pad"
            title="Canvas tilt — drag to make wet paint run downhill; double-click to level"
            onPointerDown={(e) => {
              const el = e.currentTarget as HTMLElement;
              el.setPointerCapture(e.pointerId);
              const apply = (ev: PointerEvent) => {
                const r = el.getBoundingClientRect();
                let dx = (ev.clientX - (r.left + r.width / 2)) / (r.width / 2);
                let dy = (ev.clientY - (r.top + r.height / 2)) / (r.height / 2);
                const m = Math.hypot(dx, dy);
                if (m > 1) {
                  dx /= m;
                  dy /= m;
                }
                setTiltUi({ x: dx, y: dy });
                wetTiltAction(dx, dy);
              };
              apply(e);
              const move = (ev: PointerEvent) => apply(ev);
              const up = () => {
                el.removeEventListener('pointermove', move);
                el.removeEventListener('pointerup', up);
              };
              el.addEventListener('pointermove', move);
              el.addEventListener('pointerup', up);
            }}
            onDblClick={() => {
              setTiltUi({ x: 0, y: 0 });
              wetTiltAction(0, 0);
            }}
          >
            <span
              class="wet-tilt-pad__dot"
              classList={{ 'is-level': tiltUi().x === 0 && tiltUi().y === 0 }}
              style={{ left: `${50 + tiltUi().x * 36}%`, top: `${50 + tiltUi().y * 36}%` }}
            />
          </div>
          <button
            class="wet-dry-chip"
            title="Settle the wet paint now"
            onClick={() => dryWetAction()}
          >
            💧 Dry
          </button>
        </div>
      </Show>
      {/* Text tool hint chip (v0.267.0): how to add text and how to leave. */}
      <Show when={toolState.tool === 'text' && textHintShown()}>
        <div class="text-hint-chip" data-testid="text-hint" role="status">
          <span data-testid="text-hint-words">{textHintWords(!!textEdit(), coarsePointer())}</span>
          <button
            type="button"
            class="text-hint-chip__close"
            aria-label="Hide this hint"
            title="Hide this hint (Properties ▸ Text says the same)"
            onPointerDown={(e) => e.preventDefault() /* keep the text box focused */}
            onClick={() => hideTextHint()}
          >
            ×
          </button>
        </div>
      </Show>
      <Show when={textEdit()}>
        {(ed) => {
          const scr = () =>
            documentToScreen({ x: ed().x, y: ed().y }, viewportState, viewSz(), docSize());
          const st = () => textState.style;
          return (
            <>
            <div
              ref={(el) => {
                textEditEl = el;
                // Seed content once (imperative — reactivity must not clobber edits).
                // On a path a line break is a space (one line), so seed it that way.
                const flat = (t: string) => (ed().baseSpec.onPath ? t.replace(/\n/g, ' ') : t);
                el.innerHTML = ed().baseSpec.runs?.length
                  ? runsToHtml(ed().baseSpec.runs!.map((r) => ({ ...r, text: flat(r.text) })), {
                      bold: ed().baseSpec.bold,
                      italic: ed().baseSpec.italic,
                      color: ed().baseSpec.color,
                      fontSizePx: ed().baseSpec.fontSizePx,
                      fontFamily: ed().baseSpec.fontFamily,
                    })
                  : plainToHtml(flat(ed().baseSpec.text));
              }}
              class="text-editor text-editor--rich"
              classList={{ 'text-editor--on-path': !!ed().baseSpec.onPath }}
              data-testid="text-editor"
              contenteditable
              spellcheck={false}
              style={{
                left: `${scr().x}px`,
                top: `${scr().y}px`,
                'font-family': st().fontFamily,
                'font-size': `${st().fontSizePx * viewportState.scale}px`,
                'font-weight': st().bold ? '700' : '400',
                'font-style': st().italic ? 'italic' : 'normal',
                'line-height': String(st().lineHeight),
                'letter-spacing': `${st().letterSpacing * viewportState.scale}px`,
                'text-align': st().align,
                color: currentHex(),
                'text-decoration': st().underline ? 'underline' : 'none',
                '-webkit-text-stroke': (st().outlineWidth ?? 0) > 0
                  ? `${(st().outlineWidth ?? 0) * viewportState.scale}px ${st().outlineColor ?? '#000'}`
                  : undefined,
                // Match the object's own rotation (about its anchor) plus the
                // viewport's, so editing happens in-place at the text's angle
                // instead of snapping horizontal over the text below it.
                // Mirrored: R(view)·F·R(text), as utils/coords.ts maps it (v0.240.5).
                transform: `rotate(${viewportState.rotation}rad) scale(${viewportState.flipX ? -1 : 1}, ${viewportState.flipY ? -1 : 1}) rotate(${ed().baseSpec.rotation}rad)`,
                'transform-origin': 'left top',
                width: ed().baseSpec.boxWidth
                  ? `${ed().baseSpec.boxWidth! * viewportState.scale}px`
                  : undefined,
              }}
              onKeyDown={onTextKey}
              onInput={bumpPathEdit}
              onBlur={(e) => {
                // A press on the type itself (on a path) places the caret; the
                // editor keeps going (see the canvas pointerdown).
                if (keepPathEditorFocus) return;
                // Don't commit when focus moves into Properties ▸ Text —
                // the user is changing font/size/etc. and keeps editing. The
                // Done/Cancel bar is handled explicitly (and keeps focus), so
                // ignore it here too.
                const rt = e.relatedTarget as HTMLElement | null;
                if (rt && rt.closest('.text-props, .text-editor-actions')) return;
                void commitTextEditor();
              }}
            />
            {/* Floating Done / Cancel bar — the only reliable way to commit on
                touch (no Cmd+Enter, no easy tap-away with the soft keyboard up).
                pointerdown + preventDefault keeps the textarea focused, so the
                blur-commit never races the explicit action. Pinned just above
                the text anchor and clamped on-screen. */}
            <div
              class="text-editor-actions"
              style={{
                left: `${Math.max(8, scr().x)}px`,
                top: `${Math.max(8, scr().y - 52)}px`,
              }}
            >
              {/* Selection formatting (rich text): pointerdown+preventDefault
                  keeps the editor's selection while the command applies. */}
              <button type="button" class="text-editor-actions__btn text-editor-actions__fmt" aria-label="Bold selection" title="Bold"
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); applyFormat('bold'); }}>
                <b>B</b>
              </button>
              <button type="button" class="text-editor-actions__btn text-editor-actions__fmt" aria-label="Italic selection" title="Italic"
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); applyFormat('italic'); }}>
                <i>I</i>
              </button>
              <button type="button" class="text-editor-actions__btn text-editor-actions__fmt" aria-label="Underline selection" title="Underline"
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); applyFormat('underline'); }}>
                <u>U</u>
              </button>
              <button type="button" class="text-editor-actions__btn text-editor-actions__fmt" aria-label="Strikethrough selection" title="Strikethrough"
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); applyFormat('strikeThrough'); }}>
                <s>S</s>
              </button>
              <button type="button" class="text-editor-actions__btn text-editor-actions__fmt" aria-label="Shrink selection text" title="Smaller (hold to repeat)"
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); startSizeRepeat(1 / 1.1); }}
                onPointerUp={stopSizeRepeat} onPointerLeave={stopSizeRepeat} onPointerCancel={stopSizeRepeat}>
                A−
              </button>
              <button type="button" class="text-editor-actions__btn text-editor-actions__fmt" aria-label="Grow selection text" title="Larger (hold to repeat)"
                onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); startSizeRepeat(1.1); }}
                onPointerUp={stopSizeRepeat} onPointerLeave={stopSizeRepeat} onPointerCancel={stopSizeRepeat}>
                A+
              </button>
              {/* A real colour picker for the selection (the old swatch applied
                  the CURRENT colour — usually the text's own colour, a no-op). */}
              <input
                type="color"
                class="text-editor-actions__color"
                value={currentHex()}
                aria-label="Colour for selection"
                title="Colour for selection"
                onPointerDown={() => saveSelection()}
                onInput={(e) => applyColorToSelection(e.currentTarget.value)}
              />
              <select
                class="text-editor-actions__font"
                aria-label="Font for selection"
                title="Font for selection"
                onPointerDown={() => saveSelection()}
                onChange={(e) => {
                  const fam = e.currentTarget.value;
                  e.currentTarget.selectedIndex = 0; // stays a command, not a state
                  if (fam) applyFontToSelection(fam);
                }}
              >
                <option value="">Aa…</option>
                <For each={allFonts()}>{(f) => <option value={f.family}>{f.label}</option>}</For>
              </select>
              <button
                type="button"
                class="text-editor-actions__btn text-editor-actions__cancel"
                aria-label="Cancel text"
                title="Cancel — throw away what was typed"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelTextEditor();
                }}
              >
                ✕
              </button>
              <button
                type="button"
                class="text-editor-actions__btn text-editor-actions__done"
                aria-label="Done — commit text"
                title="Done (Esc or Cmd/Ctrl+Enter)"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void commitTextEditor();
                }}
              >
                ✓
              </button>
            </div>
            </>
          );
        }}
      </Show>
    </>
  );
};

export default PaintCanvas;
