import { InkBottleButton, InkBottleIcon } from '../dip-ink/ink-bottle';
import { dipInkPrefs, inkLevel, isInkBrush, setDipInkOn, setInkPerDip, setInkWell } from '../../state/dip-ink-store';
import { PER_DIP_MAX, PER_DIP_MIN } from '../../engine/brush/dip-ink';
import { LockBadge } from '../licence-dialog/lock-badge';
import BringToFront from 'lucide-solid/icons/bring-to-front';
import SendToBack from 'lucide-solid/icons/send-to-back';
import MoveUp from 'lucide-solid/icons/move-up';
import MoveDown from 'lucide-solid/icons/move-down';
import { endCutMode, endShapeBuilder, endWidthMode, livePaintClear, setLivePaintClear, widthModeLayer } from '../../state/vector-selection-store';
import MousePointerClick from 'lucide-solid/icons/mouse-pointer-click';
import FlipHorizontal2 from 'lucide-solid/icons/flip-horizontal-2';
import { WIDTH_PROFILES, type WidthProfile } from '../../engine/vector/stroke-width';
import { cutModeLayer, gradientEditTarget, liveVectorSelection, nodeEditTarget, selectedAnchors, shapeBuilderLayer, vectorSelectionActions } from '../../state/vector-selection-store';
import { LABEL_SIZE_DEFAULT, LABEL_SIZE_MAX, LABEL_SIZE_MIN } from '../../state/connector-label-action';
import ShapesIcon from 'lucide-solid/icons/shapes';
import { fillKindOf, type FillKind } from '../../engine/vector/gradient';
import { PatternFillControls } from '../vector-style/pattern-fill-controls';
import { FieldFillControls } from '../vector-style/field-fill-controls';
import SplinePointer from 'lucide-solid/icons/spline-pointer';
import SquaresUnite from 'lucide-solid/icons/squares-unite';
import SquaresSubtract from 'lucide-solid/icons/squares-subtract';
import SquaresIntersect from 'lucide-solid/icons/squares-intersect';
import SquaresExclude from 'lucide-solid/icons/squares-exclude';
import MousePointer2 from 'lucide-solid/icons/mouse-pointer-2';
import GalleryHorizontal from 'lucide-solid/icons/gallery-horizontal';
import { ArtboardOptions } from '../artboard/artboard-options';
import VectorStyleBar from '../vector-style/vector-style-bar';
import type { Component, JSX } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, onMount } from 'solid-js';
import { Portal } from 'solid-js/web';
import Brush from 'lucide-solid/icons/brush';
import PenLine from 'lucide-solid/icons/pen-line';
import Paintbrush from 'lucide-solid/icons/paintbrush';
import Scaling from 'lucide-solid/icons/scaling';
import TypeIcon from 'lucide-solid/icons/type';
import GripVertical from 'lucide-solid/icons/grip-vertical';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import { isSectionCollapsed, toggleSectionCollapsed } from '../../state/brush-library-prefs';
import Maximize2 from 'lucide-solid/icons/maximize-2';
import PanelRight from 'lucide-solid/icons/panel-right';
import Minimize2 from 'lucide-solid/icons/minimize-2';
import PinIcon from 'lucide-solid/icons/pin';
import Grid3x3 from 'lucide-solid/icons/grid-3x3';
import Crosshair from 'lucide-solid/icons/crosshair';
import Eye from 'lucide-solid/icons/eye';
import ClipboardPaste from 'lucide-solid/icons/clipboard-paste';
import ClipboardCopy from 'lucide-solid/icons/clipboard-copy';
import Scissors from 'lucide-solid/icons/scissors';
import LayersPlus from 'lucide-solid/icons/layers-plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import Bookmark from 'lucide-solid/icons/bookmark';
import BookmarkPlus from 'lucide-solid/icons/bookmark-plus';
import BoxSelect from 'lucide-solid/icons/square-dashed';
import Contrast from 'lucide-solid/icons/contrast';
import Droplet from 'lucide-solid/icons/droplet';
import SlidersHorizontal from 'lucide-solid/icons/sliders-horizontal';
import Eraser from 'lucide-solid/icons/eraser';
import Merge from 'lucide-solid/icons/merge';
import Move3d from 'lucide-solid/icons/move-3d';
import type { EnvelopeMode } from '../../engine/vector/envelope';
import type { BlendOptions as BlendOptionsT } from '../../engine/vector/blend';
import type { RepeatOptions as RepeatOptionsT } from '../../engine/vector/repeat';
import Pipette from 'lucide-solid/icons/pipette';
import Waves from 'lucide-solid/icons/waves-horizontal';
import Triangle from 'lucide-solid/icons/triangle';
import Spline from 'lucide-solid/icons/spline';
import Waypoints from 'lucide-solid/icons/waypoints';
import PenTool from 'lucide-solid/icons/pen-tool';
import Hand from 'lucide-solid/icons/hand';
import Magnet from 'lucide-solid/icons/magnet';
import Ruler from 'lucide-solid/icons/ruler';
import MoveHorizontal from 'lucide-solid/icons/move-horizontal';
import MoveVertical from 'lucide-solid/icons/move-vertical';
import Check from 'lucide-solid/icons/check';
import CircleDashed from 'lucide-solid/icons/circle-dashed';
import Fingerprint from 'lucide-solid/icons/fingerprint-pattern';
import Palette from 'lucide-solid/icons/palette';
import Pin from 'lucide-solid/icons/pin';
import BrushCleaning from 'lucide-solid/icons/brush-cleaning';
import Lasso from 'lucide-solid/icons/lasso';
import FlipHorizontal from 'lucide-solid/icons/square-centerline-dashed-horizontal';
import FlipVertical from 'lucide-solid/icons/square-centerline-dashed-vertical';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import RotateCw from 'lucide-solid/icons/rotate-cw';
import X from 'lucide-solid/icons/x';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import ZoomIn from 'lucide-solid/icons/zoom-in';
import ZoomOut from 'lucide-solid/icons/zoom-out';
import Layers from 'lucide-solid/icons/layers';
import Move from 'lucide-solid/icons/move';
import Pentagon from 'lucide-solid/icons/pentagon';
import Shapes from 'lucide-solid/icons/shapes';
import LayoutPanelTop from 'lucide-solid/icons/layout-panel-top';
import Slash from 'lucide-solid/icons/slash';
import Circle from 'lucide-solid/icons/circle';
import Square from 'lucide-solid/icons/square';
import Hexagon from 'lucide-solid/icons/hexagon';
import StarIcon from 'lucide-solid/icons/star';
import PencilIcon from 'lucide-solid/icons/pencil';
import SquareDashed from 'lucide-solid/icons/square-dashed';
import CopyPlus from 'lucide-solid/icons/copy-plus';
import CopyMinus from 'lucide-solid/icons/copy-minus';
import Blend from 'lucide-solid/icons/blend';
import ArrowUpDown from 'lucide-solid/icons/arrow-up-down';
import ArrowLeftRight from 'lucide-solid/icons/arrow-left-right';
import WandSparkles from 'lucide-solid/icons/wand-sparkles';
import Workflow from 'lucide-solid/icons/workflow';
import RouteIcon from 'lucide-solid/icons/route';
import SquareMousePointer from 'lucide-solid/icons/square-mouse-pointer';
import Grid2x2 from 'lucide-solid/icons/grid-2x2';
import Expand from 'lucide-solid/icons/expand';
import Shrink from 'lucide-solid/icons/shrink';
import Frame from 'lucide-solid/icons/frame';
import Proportions from 'lucide-solid/icons/proportions';
import DotSquare from 'lucide-solid/icons/square-dot';
import PaintBucket from 'lucide-solid/icons/paint-bucket';
import Redo2 from 'lucide-solid/icons/redo-2';
import Undo2 from 'lucide-solid/icons/undo-2';
import { Show } from 'solid-js';
import { ToolFlyout } from './tool-flyout';
import { vectorDock } from '../../state/tool-dock';
import ColorPicker from '../color-picker/color-picker';
import SideSliders from '../side-sliders/side-sliders';
import {
  brushState,
  effectiveBrush,
  setHueJitter,
  setSatJitter,
  setValJitter,
  setPressureDarken,
  setHueShift,
  setTipColor,
  setFlow,
  setFlowPressure,
  setGrain,
  setBrushBlendMode,
  setGrainScale,
  setGrainFill,
  setGrainStrength,
  setGrainMove,
  setGrainRandom,
  setPaperResponse,
  setMaskTip,
  setMaskStrength,
  setFlowCurve,
  flowCurveDisplay,
  setFlowCurveMode,
  setHardnessCurve,
  hardnessCurveDisplay,
  setHardnessCurveMode,
  setSizeCurveMode,
  setSquash,
  setSpin,
  setSpeedSize,
  setSpeedFlow,
  setUseTipColor,
  setTipHue,
  setTipSat,
  setTipVal,
  setAirbrushRate,
  resetBrush,
  setHardness,
  setOpacity,
  setOpaqueLinearize,
  setPressureCurve,
  setAngleJitter,
  setScatter,
  setSize,
  setSizeCurve,
  setSizeJitter,
  setSizePressure,
  setSmoothing,
  setStabilizer,
  setStabilizerStrength,
  setSpacing,
  setSpacingJitter,
  sizeCurveDisplay,
  setTaperEntry,
  setTaperExit,
  setTiltStrength,
  setTip,
  setTipAngleDeg,
  setTipRoundness,
  isBodyPaint,
  setBlend,
  setWetLoad,
  setWetMix,
  setFluidWater,
  setFluidHalo,
  setFluidPigment,
  setWetness,
  toggleWash,
} from '../../state/brush-store';
import { BRUSH_TIPS, isColorTip } from '../../engine/brush/brush-tips';
import { BRUSH_GRAINS } from '../../engine/brush/brush-grain';
import { addGrainFromFile, customGrains, removeCustomGrain } from '../../state/custom-grains';
import BrushLibrary, { brushLibraryOpen, revealBrushLibrary, toggleBrushLibrary } from '../brush-panel/brush-library';
import { keyFor } from '../menu-bar/menu-model';
import { BRUSH_BLEND_MODES } from '../layer-panel/layer-panel';
import type { BlendMode } from '../../engine/layer';
import { BrushPreview } from '../brush-panel/brush-preview';
import { BrushTryCanvas } from '../brush-panel/brush-try';
import CurveEditor from '../brush-panel/curve-editor';
import type { StampPoint } from '../../engine/stroke/stroke';
import {
  backgroundHex,
  colorState,
  currentHex,
  resetColors,
  setPickerPos,
  swapColors,
  togglePicker,
} from '../../state/color-store';
import { pushEscape } from '../../utils/escape-stack';
import { hexToRgb01 } from '../../engine/color/color';
import {
  activeLayerClearBlock,
  clearLayer,
  createPanelGrid,
  documentState,
  findLayerMeta,
  setDistortMode,
  setWarpMode,
  transformApply,
  transformCancel,
  transformFlip,
  transformRotate,
  transformScale,
} from '../../state/document-store';
import { canRedo, canUndo, redo, undo } from '../../state/history-store';
import {
  clearSelection,
  deleteSavedSelection,
  loadSavedSelection,
  saveSelection,
  contractSelection,
  expandSelection,
  invertSelection,
  selectAll,
  SELECTION_REFINE_MAX,
  selectionState,
  setSelectionFeather,
  SELECTION_FEATHER_MAX,
  setSelectionRefineAmount,
  smoothSelectionByAmount,
} from '../../state/selection-store';
import {
  isSelectTool,
  setFillTolerance,
  setFillCloseGap,
  toggleFillTone,
  toggleFillWash,
  setFillMethod,
  setLassoOpacity,
  toggleLassoAntialias,
  type FillMethod,
  setWash,
  setLiquifyMode,
  setLiquifyStrength,
  setSelectMode,
  setSelectTolerance,
  setSmudgeStrength,
  setMixerWet,
  setMixerLoad,
  setMixerMix,
  setMixerKeep,
  cleanMixerBrush,
  setMixerSampleArmed,
  setPenMode,
  setPenEditMode,
  setPenOutput,
  type PenOutput,
  setShapeKind,
  setConnectorRoute,
  setConnectorRadius,
  setShapeSides,
  setShapeInner,
  setSpiralSegments,
  setSpiralDecay,
  setGridCols,
  setGridRows,
  setVselectMode,
  type VselectMode,
  setPencilSmooth,
  setTool,
  toggleShapeFill,
  togglePencilPressure,
  toggleFillShapeMode,
  togglePenConstrain,
  togglePenFill,
  togglePenSnap,
  setGradientOutput,
  toggleSelectAntiAlias,
  toggleSelectContiguous,
  toggleSelectSampleAll,
  toggleTransformFromCenter,
  toggleTransformUniform,
  toolState,
  setEyedropperSample,
  setDistortLattice,
  setPerspectivePlane,
  setSolidKind,
} from '../../state/tool-store';
import type { PathSpec } from '../../engine/stroke/bezier-path';
import type { EyedropperSample, GradientOutput, LiquifyMode } from '../../state/tool-store';
import { canDeleteText, deleteSelectedText } from '../../state/text-delete-action';
import { isExtraShapeKind, type ShapeKind, MAX_INNER, MAX_PENCIL_SMOOTH, MAX_SIDES, MIN_INNER, MIN_PENCIL_SMOOTH, MIN_SIDES } from '../../engine/stroke/shape-tool';
import { ArcIcon, BlendIcon, DistortIcon, PerspectiveGridIcon, SolidIcon, PuppetIcon, RepeatIcon, SpiralIcon, TextPathIcon } from './vector-icons';
import { planeName, PLANE_AXES } from '../../engine/vector/perspective-grid';
import { DEFAULT_SOLID, type SolidOptions } from '../../engine/vector/solid3d';
import { dockHidden, openCustomiseDock } from '../../state/vector-dock-prefs';
import {
  combosFor,
  settingsState,
  toggleForceSizePressure,
  toggleForceOpacityPressure,
  setBrushSizeScaling,
} from '../../state/settings-store';
import { sideSlidersShown, workspaceAdds } from '../../state/workspace-store';
import { TransformFieldsBar } from '../transform-fields/transform-fields';
import { formatCombo } from '../../input/keybindings';
import { createPressureProvider, type PressureProvider } from '../../input/pressure';
import {
  applyCanvasResize,
  cancelCanvasResize,
  canvasResizeState,
  setCanvasExtendColor,
} from '../../state/canvas-resize-store';
import { MIXER_PRESET_GROUPS, MIXER_PRESETS, mixerPresetId } from '../../utils/mixer-presets';
import { CANVAS_EXTEND_CHOICES, type CanvasExtendColor } from '../../utils/canvas-resize';
import {
  flashNotice,
  isCompact,
  isPhone,
  setBrushPanelOpen,
  setToolbarPos,
  setToolbarCols,
  setToolbarWidth,
  toggleChrome,
  togglePropertiesPanel,
  toggleToolbarOrientation,
  uiState,
} from '../../state/ui-store';
import {
  copySelection,
  hasClipboard,
  pasteClipboard,
  selectionToLayer,
} from '../../state/clipboard-store';
import { setPathMenuAt } from '../../state/path-ops-store';
import { setShapeMenuAt } from '../../state/shape-ops-store';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { floatZ } from '../../state/float-stack';
import { applyPanelDrop, dropDockSide, FLOAT_RESIZE, panelDropPreview, panelFloat, panelSizeStyle, placement, resizeFloatingPanel, setDockPreview, setPanelFloat, setPanelSize, setPlacement, setToolsDock, toggleDockCollapsed, toolsDockSide, floatHome, registerFloatPositioner } from '../../state/dock-store';
import { rendersOwnWindow } from '../../state/panel-host';
import { gradientTarget } from '../../state/gradient-target';
import { revealColorPanel, revealPropertiesPanel } from '../../state/reveal-color-panel';
import { togglePanel } from '../../state/panel-toggle';
import { GRADIENT_SHAPE_LABELS, GRADIENT_SHAPES, type GradientShape } from '../../utils/gradient';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { createFloatDrag } from '../../utils/float-drag';
import {
  addGuide,
  clearGuides,
  withGuideHistory,
  cycleGuideUnits,
  guidesState,
  setAllGuidesLocked,
  setGuideLineColor,
  toggleGuidesEditing,
  toggleMeasuring,
  toggleRulers,
  toggleSnapGuides,
  setGridSize,
  setGridSubdivisions,
  toggleGridSnap,
  setGridColor,
  setPerspectiveEditing,
  setPerspectivePreset,
  cyclePerspectiveSnap,
  togglePerspectiveCurved,
  setPerspectiveCurved,
  setPerspectiveDensity,
  setPerspectiveColor,
  setRadialCount,
  setSymmetryAngleDeg,
  setSymmetryEditing,
  setSymmetryMode,
  toggleGrid,
  togglePerspective,
  toggleSnapHV,
  toggleGuidesVisible,
} from '../../state/guides-store';
import type { SymmetryMode } from '../../state/guides-store';
import { MAX_CLOSE_GAP } from '../../engine/fill/close-gaps';
import type { SelMode } from '../../engine/selection/selection';
import { askText } from '../ask-dialog/ask';

/**
 * Toolbar — icon buttons with tooltips (lucide-solid, yappy's icon set).
 * Phase 2/7 minimal controls; the full brush panel comes later.
 * Shortcuts: B brush, E eraser, [ ] size, Ctrl+Z / Ctrl+Shift+Z.
 */

/** Manga page-layout presets offered by the Panel tool — rows × columns. */
const PANEL_LAYOUTS = [
  { rows: 1, cols: 2, tip: 'Two panels across' },
  { rows: 2, cols: 1, tip: 'Two panels down' },
  { rows: 2, cols: 2, tip: 'Four panels' },
  { rows: 3, cols: 1, tip: 'Three tiers' },
  { rows: 3, cols: 2, tip: 'Six panels' },
  { rows: 4, cols: 2, tip: 'Eight panels' },
];

const ICON_SIZE = 18;

/** Is the active layer a vector layer (a paths list, even empty)? The Shape
 *  tool draws vector objects there. */
const activeIsVector = (): boolean => {
  const id = documentState.activeLayerId;
  return !!id && !!findLayerMeta(id)?.paths;
};
/** How many objects the Select Shape tool has picked on the active layer. */
const vselCount = (): number => {
  const id = documentState.activeLayerId;
  const n = id ? findLayerMeta(id)?.paths?.length ?? 0 : 0;
  return liveVectorSelection(id ?? null, n).length;
};
/** The first selected connector, if the selection has one (v0.254.0). */
const vselConnector = (): PathSpec | undefined => {
  const id = documentState.activeLayerId;
  const paths = id ? findLayerMeta(id)?.paths : undefined;
  if (!paths) return undefined;
  for (const i of liveVectorSelection(id ?? null, paths.length)) if (paths[i]?.connector) return paths[i];
  return undefined;
};
/** The fill kind of the first selected shape (what the Fill picker shows). */
const vselFillKind = (): FillKind => {
  const id = documentState.activeLayerId;
  const paths = id ? findLayerMeta(id)?.paths : undefined;
  const first = paths ? liveVectorSelection(id ?? null, paths.length)[0] : undefined;
  return first === undefined || !paths ? 'none' : fillKindOf(paths[first]);
};
/** Is Shape Builder on for the active layer's selection? */
const buildingShapes = (): boolean => shapeBuilderLayer() === documentState.activeLayerId && vselCount() >= 2;
/** Cut mode (Scissors + Knife) is on for the active layer (v0.243.0). */
const cutting = (): boolean => !!documentState.activeLayerId && cutModeLayer() === documentState.activeLayerId;
const widthing = (): boolean => !!documentState.activeLayerId && widthModeLayer() === documentState.activeLayerId;
/** Select Shape in one of its modes (v0.259.1): Cut, Width and Shape
 *  Builder end, so the press does what the button says. */
function pickVselMode(mode: VselectMode): void {
  setTool('vselect');
  endCutMode();
  endWidthMode();
  endShapeBuilder();
  setVselectMode(mode);
}
/** Select Shape is in use as itself, not as Cut, Width or Shape Builder. */
const vselectPlain = (): boolean =>
  toolState.tool === 'vselect' && !cutting() && !widthing() && shapeBuilderLayer() !== documentState.activeLayerId;
/** Is a shape's gradient being aimed (Select Shape) on the active layer? */
const aimingGradient = (): boolean => {
  const t = gradientEditTarget();
  return !!t && t.layerId === documentState.activeLayerId && vselCount() === 1;
};
/** Is a shape's points being edited (Select Shape) on the active layer? */
const editingPoints = (): boolean => {
  const t = nodeEditTarget();
  return !!t && t.layerId === documentState.activeLayerId && vselCount() === 1;
};

/** The chord currently bound to the fg/bg colour actions, for tooltips — reads
 *  the registry so a rebind in Settings ▸ Brush shows up here too. */
const swapCombo = (): string => formatCombo(combosFor('color-swap')[0] ?? '');
const resetCombo = (): string => formatCombo(combosFor('color-reset')[0] ?? '');

/** The four selection boolean modes, in Photoshop's options-bar order. */
const SELECT_MODES: { id: SelMode; label: string; tip: string; icon: () => JSX.Element }[] = [
  {
    id: 'replace',
    label: 'New selection',
    tip: 'New selection — replaces what is selected',
    // A SINGLE square against the overlapping pairs below: the dashed square is
    // already the marquee TOOL's icon, and two of them side by side read as the
    // same button twice.
    icon: () => <Square size={ICON_SIZE} />,
  },
  {
    id: 'add',
    label: 'Add to selection',
    tip: 'Add to selection (or hold Shift)',
    icon: () => <CopyPlus size={ICON_SIZE} />,
  },
  {
    id: 'subtract',
    label: 'Subtract from selection',
    tip: 'Subtract from selection (or hold Alt)',
    icon: () => <CopyMinus size={ICON_SIZE} />,
  },
  {
    id: 'intersect',
    label: 'Intersect with selection',
    tip: 'Intersect with selection — keep only the overlap (or hold Shift+Alt)',
    icon: () => <Blend size={ICON_SIZE} />,
  },
];

// Pressure response is stored as an exponent (~0.33..3); the slider works in a
// symmetric "firmness" space 0..100 where 50 = linear (exponent 1).
const curveToFirm = (c: number) => Math.round(50 + (50 * Math.log(c)) / Math.log(3));
const firmToCurve = (f: number) => Math.pow(3, (f - 50) / 50);
const pressureLabel = (c: number) => (c < 0.92 ? 'Soft' : c > 1.08 ? 'Firm' : 'Lin');

/** Active brush name for the Brushes-button tooltip ("Custom brush" if saved). */

/** Gradient tool icon — a swatch that fades the current text colour to clear,
 * so it reads as a gradient and follows the active/theme colour. */
const GradientIcon: Component<{ size?: number }> = (props) => {
  const s = () => props.size ?? ICON_SIZE;
  return (
    <svg width={s()} height={s()} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="gradient-tool-icon" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="currentColor" stop-opacity="0.95" />
          <stop offset="1" stop-color="currentColor" stop-opacity="0.08" />
        </linearGradient>
      </defs>
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="3"
        fill="url(#gradient-tool-icon)"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-opacity="0.55"
      />
    </svg>
  );
};

/** Live sample-stroke preview; re-renders whenever the effective brush changes. */
const BrushPreviewView: Component = () => {
  let canvas!: HTMLCanvasElement;
  let preview: BrushPreview | undefined;
  onMount(() => {
    try {
      preview = new BrushPreview(canvas);
    } catch {
      // WebGL2 preview unavailable — leave the canvas blank.
    }
  });
  createEffect(() => {
    const b = effectiveBrush(); // reads the store, so this re-runs on any change
    preview?.render(b, hexToRgb01(currentHex()));
  });
  onCleanup(() => preview?.dispose());
  return <canvas ref={canvas} class="brush-preview" width={232} height={72} />;
};

/** Interactive "try the brush" scratch surface used in the maximized editor. */
const BrushTryView: Component = () => {
  let canvas!: HTMLCanvasElement;
  let scratch: BrushTryCanvas | undefined;
  let drawing = false;
  // Same pressure path as the canvas (pen curve, velocity for mouse/touch), so
  // the pad feels like the real stroke.
  let pressureOf: PressureProvider = createPressureProvider('mouse');

  const toPoint = (e: PointerEvent): StampPoint => {
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / (rect.width || 1);
    const sy = canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * sx,
      // FBO stores doc orientation (y up); flip from top-left screen coords.
      y: canvas.height - (e.clientY - rect.top) * sy,
      pressure: pressureOf(e.clientX, e.clientY, e.timeStamp, e.pressure),
      tiltX: (e.tiltX ?? 0) / 90,
      tiltY: (e.tiltY ?? 0) / 90,
      t: e.timeStamp,
    };
  };

  onMount(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round((canvas.clientWidth || 600) * dpr));
    canvas.height = Math.max(1, Math.round((canvas.clientHeight || 360) * dpr));
    try {
      scratch = new BrushTryCanvas(canvas);
    } catch {
      // WebGL2 unavailable — leave the scratch surface blank.
    }
  });
  onCleanup(() => scratch?.dispose());

  const onDown = (e: PointerEvent) => {
    if (!scratch) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drawing = true;
    pressureOf = createPressureProvider(e.pointerType, { ...settingsState.penPressure });
    scratch.begin(effectiveBrush(), hexToRgb01(currentHex()), toPoint(e));
  };
  const onMove = (e: PointerEvent) => {
    if (!drawing || !scratch) return;
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    scratch.add((evs.length > 0 ? evs : [e]).map(toPoint));
  };
  const onUp = () => {
    if (!drawing || !scratch) return;
    drawing = false;
    scratch.end();
  };

  return (
    <div class="brush-try">
      <canvas
        ref={canvas}
        class="brush-try__canvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      <div class="brush-try__hint">Draw here to try the brush</div>
      <button class="brush-try__clear" onClick={() => scratch?.clear()}>
        Clear
      </button>
    </div>
  );
};

/** Prefix of a Brush settings section's key in the folded-sections store
 *  (the Brushes panel keeps its own folds there under other keys). */
const SETTINGS_FOLD = 'settings:';

/**
 * A Brush settings section's heading: a button that folds the section
 * (artist feedback round 53). `folded` is what shows now — a search opens
 * every section — while a click flips the remembered fold.
 */
const FoldTitle: Component<{ id: string; label: string; folded: boolean; tip?: string }> = (props) => (
  <h4 class="brush-section__title">
    <button
      type="button"
      class="brush-section__fold"
      aria-expanded={!props.folded}
      data-tip={props.tip}
      onClick={() => toggleSectionCollapsed(SETTINGS_FOLD + props.id)}
    >
      <ChevronDown size={14} class="brush-section__chevron" />
      {props.label}
    </button>
  </h4>
);

/**
 * BrushControls — every per-parameter control of the brush editor (tip, dynamics
 * sliders, curve, grain). Shared between the compact toolbar popover and the
 * maximized brush studio so the markup lives in one place.
 */
const BrushControls: Component = () => {
  // Any wetness routes the whole stroke through the wet mixer (smudge pickup)
  // instead of the tip-stamp shader, so most of what the stamp shader owns —
  // grain, document paper, the dual-brush mask — silently does nothing. (Blend
  // is the exception: it shapes the mixer dab with the brush's own tip.)
  // Say so rather than leaving dead sliders (artist report: "I used all the dual
  // brushes one by one and see no difference").
  const wetBypass = () => brushState.wetness > 0;
  /** Oil/Pigment naming: a blender, or any brush that lays down body paint —
   *  for those two the sliders are medium properties, not mixer settings. */
  const oilPaint = () => brushState.blend || isBodyPaint();
  /** A flattened nib on a brush whose rotation follows pen tilt: the Angle is
   *  then relative to the pen's lean, which reads as "the nib won't stay put". */
  const tiltTurnsNib = () =>
    brushState.tipRoundness < 1 &&
    brushState.tiltStrength > 0 &&
    (effectiveBrush().dynamics?.rotation?.source ?? 'tilt') === 'tilt';

  // Import a texture image as a custom grain, then select it.
  const importGrainFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const grain = await addGrainFromFile(f);
      if (grain) setGrain(grain.id);
    };
    input.click();
  };

  // Search: the brush editor has a lot of controls, so filter the sections by a
  // query. Each section is matched against its labels + tooltips (so "tilt",
  // "grain", "speed", "velocity"… all narrow the panel). Section-level keeps it
  // robust across the panel's mixed control types.
  const [query, setQuery] = createSignal('');
  const [noResults, setNoResults] = createSignal(false);
  let rootEl: HTMLDivElement | undefined;
  createEffect(() => {
    const q = query().trim().toLowerCase();
    const root = rootEl;
    if (!root) return;
    let any = false;
    root.querySelectorAll('.brush-section').forEach((sec) => {
      const el = sec as HTMLElement;
      if (!q) {
        el.hidden = false;
        any = true;
        return;
      }
      const tips = Array.from(sec.querySelectorAll('[data-tip]'))
        .map((e) => e.getAttribute('data-tip') || '')
        .join(' ');
      const hay = ((sec.textContent || '') + ' ' + tips).toLowerCase();
      el.hidden = !hay.includes(q);
      any = any || !el.hidden;
    });
    setNoResults(!!q && !any);
  });
  // Each section folds by its heading (artist feedback round 53: the open
  // list is ~3300 px tall). A search opens every section, so a fold never
  // hides a match; the folds come back when the search is cleared.
  const folded = (key: string): boolean => !query().trim() && isSectionCollapsed(SETTINGS_FOLD + key);

  return (
    <>
      <button
        class="brush-panel__reset"
        data-tip="Reset this brush to its preset / saved defaults"
        onClick={() => resetBrush()}
      >
        <RotateCcw size={13} /> Reset brush
      </button>

      <input
        class="brush-panel__search"
        type="search"
        placeholder="Search settings…"
        value={query()}
        onInput={(e) => setQuery(e.currentTarget.value)}
        style={{ width: '100%', 'box-sizing': 'border-box', margin: '4px 0 8px', padding: '6px 8px' }}
      />
      <div ref={rootEl} style={{ display: 'contents' }}>
      <section class="brush-section" classList={{ 'is-folded': folded('general') }}>
        <FoldTitle id="general" label="General" folded={folded('general')} />
        <label class="brush-panel__row" data-tip={`Brush size ( [ smaller · ] larger ) — up to ${settingsState.maxBrushSize}px (Settings)`}>
          <span class="brush-panel__name">Size</span>
          <input
            type="range"
            min="1"
            max={settingsState.maxBrushSize}
            value={Math.min(brushState.size, settingsState.maxBrushSize)}
            onInput={(e) => setSize(Number(e.currentTarget.value))}
          />
          <input
            class="toolbar__value toolbar__value--edit"
            type="number"
            min="1"
            max={settingsState.maxBrushSize}
            value={Math.round(brushState.size)}
            onInput={(e) => setSize(Number(e.currentTarget.value))}
          />
        </label>
        <button
          class="brush-panel__toggle"
          classList={{ 'is-active': settingsState.brushSizeScaling === 'screen' }}
          aria-pressed={settingsState.brushSizeScaling === 'screen'}
          title="Brush size follows — Canvas: a fixed document width, so the mark looks thicker as you zoom in. Screen: the same on-screen thickness at any zoom (Procreate). Applies to every brush; baked at stroke start."
          onClick={() =>
            setBrushSizeScaling(settingsState.brushSizeScaling === 'screen' ? 'canvas' : 'screen')
          }
        >
          <Scaling size={16} />
          <span class="brush-panel__toggle-label">Brush size follows</span>
          <span class="brush-panel__toggle-state">
            {settingsState.brushSizeScaling === 'screen' ? 'Screen' : 'Canvas'}
          </span>
        </button>
        {/* Spelled out, not tooltip-only: this is the one control here that's a
            GLOBAL setting rather than a brush property, and a tablet has no
            hover — the title above never appears on touch (v0.151.0). */}
        <p class="brush-panel__hint">
          {settingsState.brushSizeScaling === 'screen'
            ? 'Zooming in does not thicken the mark — the same on-screen width at any zoom.'
            : 'Zooming in thickens the mark — the size is a fixed width in the drawing.'}{' '}
          Applies to all brushes.
        </p>
        <label class="brush-panel__row" data-tip="Brush opacity">
          <span class="brush-panel__name">Opacity</span>
          <input
            type="range"
            min="1"
            max="100"
            value={Math.round(brushState.opacity * 100)}
            onInput={(e) => setOpacity(Number(e.currentTarget.value) / 100)}
          />
          <input
            class="toolbar__value toolbar__value--edit"
            type="number"
            min="1"
            max="100"
            aria-label="Opacity in percent"
            value={Math.round(brushState.opacity * 100)}
            onInput={(e) => setOpacity(Number(e.currentTarget.value) / 100)}
          />
        </label>
        <label class="brush-panel__row" data-tip="Tip angle — turns the tip (added to pen tilt or stroke direction when the brush follows them). Shift+[ / Shift+] turn it 15°">
          <span class="brush-panel__name">Angle</span>
          <input
            type="range"
            min="0"
            max="360"
            value={Math.round(brushState.tipAngleDeg)}
            onInput={(e) => setTipAngleDeg(Number(e.currentTarget.value))}
          />
          <span class="toolbar__value">{Math.round(brushState.tipAngleDeg)}°</span>
        </label>
        <Show when={wetBypass() && brushState.tipAngleDeg !== 0}>
          <p class="brush-section__note">
            Wet is above 0, so the wet mixer shapes its own dab and ignores
            Angle. Set Wet to 0 to use it.
          </p>
        </Show>
        <Show when={!wetBypass() && tiltTurnsNib()}>
          <p class="brush-section__note">
            Tilt is above 0, so a tilted pen turns this nib with its lean. Set
            Tilt to 0 for a fixed nib.
          </p>
        </Show>
        <label class="brush-panel__row" data-tip="How the stroke blends into the layer">
          <span class="brush-panel__name">Blend</span>
          <select
            class="brush-panel__select"
            value={brushState.blendMode}
            onChange={(e) => setBrushBlendMode(e.currentTarget.value as BlendMode)}
          >
            <For each={BRUSH_BLEND_MODES}>{(m) => <option value={m.id}>{m.label}</option>}</For>
          </select>
        </label>
        <div class="brush-panel__name">Tip</div>
        <div class="brush-panel__tips" role="group" aria-label="Brush tip">
          <For each={BRUSH_TIPS}>
            {(tip) => (
              <button
                class="brush-panel__tip"
                classList={{ 'is-active': brushState.tipId === tip.id }}
                aria-pressed={brushState.tipId === tip.id}
                onClick={() => setTip(tip.id)}
              >
                {tip.name}
              </button>
            )}
          </For>
        </div>
        <label class="brush-panel__row" data-tip="Tip roundness — flattens the tip into an ellipse or flat nib (100% = unchanged; the long side stays at the brush size)">
          <span class="brush-panel__name">Roundness</span>
          <input
            type="range"
            min="5"
            max="100"
            value={Math.round(brushState.tipRoundness * 100)}
            onInput={(e) => setTipRoundness(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.tipRoundness * 100)}%</span>
        </label>
        <Show when={wetBypass() && brushState.tipRoundness < 1}>
          <p class="brush-section__note">
            Roundness shapes the tip stamp; while Wet is above 0 the wet mixer
            shapes its own dab and ignores it. Set Wet to 0 to use it.
          </p>
        </Show>
        <Show when={isColorTip(brushState.tipId)}>
          <button
            class="brush-panel__toggle"
            classList={{ 'is-active': brushState.useTipColor }}
            aria-pressed={brushState.useTipColor}
            title="Use tip colour: paint the tip's own baked paint colours (Krita RGBA). Off = tint those daubs to your picked colour so you paint thick oil in any hue."
            onClick={() => setUseTipColor(!brushState.useTipColor)}
          >
            <Droplet size={16} />
            <span class="brush-panel__toggle-label">Tip colour</span>
            <span class="brush-panel__toggle-state">{brushState.useTipColor ? 'On' : 'Off'}</span>
          </button>
          <label class="brush-panel__row" data-tip="Recolour the tip's paint — rotate its hue (change its colour family)">
            <span class="brush-panel__name">Tip hue</span>
            <input
              type="range"
              min="-180"
              max="180"
              value={Math.round(brushState.tipHue * 360)}
              onInput={(e) => setTipHue(Number(e.currentTarget.value) / 360)}
            />
            <span class="toolbar__value">{Math.round(brushState.tipHue * 360)}°</span>
          </label>
          <label class="brush-panel__row" data-tip="Recolour the tip's paint — saturation (0 = greyscale, 100 = unchanged, 200 = vivid)">
            <span class="brush-panel__name">Tip sat</span>
            <input
              type="range"
              min="0"
              max="200"
              value={Math.round(brushState.tipSat * 100)}
              onInput={(e) => setTipSat(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.tipSat * 100)}%</span>
          </label>
          <label class="brush-panel__row" data-tip="Recolour the tip's paint — brightness (100 = unchanged)">
            <span class="brush-panel__name">Tip bright</span>
            <input
              type="range"
              min="0"
              max="200"
              value={Math.round(brushState.tipVal * 100)}
              onInput={(e) => setTipVal(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.tipVal * 100)}%</span>
          </label>
        </Show>
        <button
          class="brush-panel__toggle"
          classList={{ 'is-active': brushState.wash }}
          aria-pressed={brushState.wash}
          onClick={() => toggleWash()}
        >
          <Droplet size={16} />
          <span class="brush-panel__toggle-label">Wash</span>
          <span class="brush-panel__toggle-state">{brushState.wash ? 'On' : 'Off'}</span>
        </button>
        <button
          class="brush-panel__toggle"
          classList={{ 'is-active': toolState.fillShapeMode }}
          aria-pressed={toolState.fillShapeMode}
          title="Fill mode (Alchemy-style): a brush stroke fills its closed silhouette with flat colour, at the brush Opacity. Press F to toggle."
          onClick={() => toggleFillShapeMode()}
        >
          <PaintBucket size={16} />
          <span class="brush-panel__toggle-label">Fill shape</span>
          <span class="brush-panel__toggle-state">{toolState.fillShapeMode ? 'On' : 'Off'}</span>
        </button>
      </section>

      <section class="brush-section" classList={{ 'is-folded': folded('stroke') }}>
        <FoldTitle id="stroke" label="Stroke" folded={folded('stroke')} />
        <label class="brush-panel__row" data-tip="Stamp spacing (fraction of size)">
          <span class="brush-panel__name">Spacing</span>
          <input
            type="range"
            min="2"
            max="100"
            value={Math.round(brushState.spacing * 100)}
            onInput={(e) => setSpacing(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.spacing * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Always-on smoothing (EMA) — softens hand jitter at a little lag">
          <span class="brush-panel__name">Smooth</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.smoothing * 100)}
            onInput={(e) => setSmoothing(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.smoothing * 100)}%</span>
        </label>
        <button
          class="brush-panel__toggle"
          classList={{ 'is-active': brushState.stabilizer }}
          aria-pressed={brushState.stabilizer}
          title="Stabilizer (pulled-string): the brush trails the cursor on a leash for clean, confident inking. Off by default."
          onClick={() => setStabilizer(!brushState.stabilizer)}
        >
          <Spline size={16} />
          <span class="brush-panel__toggle-label">Stabilizer</span>
          <span class="brush-panel__toggle-state">{brushState.stabilizer ? 'On' : 'Off'}</span>
        </button>
        <Show when={brushState.stabilizer}>
          <label class="brush-panel__row" data-tip="Stabilizer strength — longer string = heavier, smoother, laggier line">
            <span class="brush-panel__name">Amount</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.stabilizerStrength * 100)}
              onInput={(e) => setStabilizerStrength(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.stabilizerStrength * 100)}%</span>
          </label>
        </Show>
        <Show when={isInkBrush(brushState.presetId)}>
          <button
            class="brush-panel__toggle"
            classList={{ 'is-active': dipInkPrefs().on }}
            aria-pressed={dipInkPrefs().on}
            data-testid="dip-ink-toggle"
            title="Dip ink: the nib holds a limited load of ink and has to be dipped. The line pales as the ink runs low and scratches when nearly dry. Off by default."
            onClick={() => setDipInkOn(!dipInkPrefs().on)}
          >
            <InkBottleIcon level={dipInkPrefs().on ? inkLevel() : 1} size={16} />
            <span class="brush-panel__toggle-label">Dip ink</span>
            <span class="brush-panel__toggle-state">{dipInkPrefs().on ? 'On' : 'Off'}</span>
          </button>
          <Show when={dipInkPrefs().on}>
            <label class="brush-panel__row" data-tip="How much ink one dip holds, in full-width strokes. Pressing harder uses it faster; a hairline lasts much longer.">
              <span class="brush-panel__name">Ink per dip</span>
              <input
                type="range"
                min={PER_DIP_MIN * 2}
                max={PER_DIP_MAX * 2}
                value={Math.round(dipInkPrefs().perDip * 2)}
                onInput={(e) => setInkPerDip(Number(e.currentTarget.value) / 2)}
              />
              <span class="toolbar__value">{dipInkPrefs().perDip.toFixed(1)}</span>
            </label>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': dipInkPrefs().well }}
              aria-pressed={dipInkPrefs().well}
              data-testid="ink-well-toggle"
              title="Show an ink well on the canvas: touch it with the pen to dip, drag it to move it."
              onClick={() => setInkWell(!dipInkPrefs().well)}
            >
              <InkBottleIcon level={1} size={16} />
              <span class="brush-panel__toggle-label">Ink well on canvas</span>
              <span class="brush-panel__toggle-state">{dipInkPrefs().well ? 'On' : 'Off'}</span>
            </button>
          </Show>
        </Show>
        <label
          class="brush-panel__row"
          data-tip="Even build-up — keeps stroke opacity consistent regardless of spacing (opacity linearization). 0 = raw accumulation."
        >
          <span class="brush-panel__name">Even build</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.opaqueLinearize * 100)}
            onInput={(e) => setOpaqueLinearize(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.opaqueLinearize * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Airbrush: keep depositing paint while held (dabs/sec; 0 = off)">
          <span class="brush-panel__name">Airbrush</span>
          <input
            type="range"
            min="0"
            max="60"
            value={brushState.airbrushRate}
            onInput={(e) => setAirbrushRate(Number(e.currentTarget.value))}
          />
          <span class="toolbar__value">{brushState.airbrushRate || 'Off'}</span>
        </label>
        <label class="brush-panel__row" data-tip="Taper in — line grows from a fine point over this many px at the start">
          <span class="brush-panel__name">Taper In</span>
          <input
            type="range"
            min="0"
            max="200"
            value={brushState.taperEntry}
            onInput={(e) => setTaperEntry(Number(e.currentTarget.value))}
          />
          <span class="toolbar__value">{brushState.taperEntry}</span>
        </label>
        <label class="brush-panel__row" data-tip="Taper out — line thins to a point over this many px at the end (the tail appears when you lift)">
          <span class="brush-panel__name">Taper Out</span>
          <input
            type="range"
            min="0"
            max="200"
            value={brushState.taperExit}
            onInput={(e) => setTaperExit(Number(e.currentTarget.value))}
          />
          <span class="toolbar__value">{brushState.taperExit}</span>
        </label>
      </section>

      <section class="brush-section" classList={{ 'is-folded': folded('shape') }}>
        <FoldTitle id="shape" label="Shape" folded={folded('shape')} />
        <label class="brush-panel__row" data-tip="Edge hardness (auto tips)">
          <span class="brush-panel__name">Hardness</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.hardness * 100)}
            onInput={(e) => setHardness(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.hardness * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Per-stamp flow (builds up like an airbrush)">
          <span class="brush-panel__name">Flow</span>
          <input
            type="range"
            min="1"
            max="100"
            value={Math.round(brushState.flow * 100)}
            onInput={(e) => setFlow(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.flow * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Tilt → brush shape (pen tilt only)">
          <span class="brush-panel__name">Tilt</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.tiltStrength * 100)}
            onInput={(e) => setTiltStrength(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.tiltStrength * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Pressure response — left soft, right firm">
          <span class="brush-panel__name">Pressure</span>
          <input
            type="range"
            min="0"
            max="100"
            value={curveToFirm(brushState.pressureCurve)}
            onInput={(e) => setPressureCurve(firmToCurve(Number(e.currentTarget.value)))}
          />
          <span class="toolbar__value">{pressureLabel(brushState.pressureCurve)}</span>
        </label>
        <label class="brush-panel__row" data-tip="Speed → dab squash (fast strokes flatten the dab into an ellipse). For a flat nib at any speed, use Tip → Roundness">
          <span class="brush-panel__name">Squash</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.squash * 100)}
            onInput={(e) => setSquash(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.squash * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Speed → dab spin (fast strokes rotate each dab; best with a non-round tip)">
          <span class="brush-panel__name">Spin</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.spin * 100)}
            onInput={(e) => setSpin(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.spin * 100)}%</span>
        </label>
        <label
          class="brush-panel__row"
          data-tip="Speed → size — faster strokes draw thinner (a velocity taper that works with a mouse, no pressure needed)"
        >
          <span class="brush-panel__name">Speed→Size</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.speedSize * 100)}
            onInput={(e) => setSpeedSize(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.speedSize * 100)}%</span>
        </label>
        <label
          class="brush-panel__row"
          data-tip="Speed → opacity — faster strokes paint lighter (velocity sensitivity for a mouse)"
        >
          <span class="brush-panel__name">Speed→Opacity</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.speedFlow * 100)}
            onInput={(e) => setSpeedFlow(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.speedFlow * 100)}%</span>
        </label>
      </section>

      <section class="brush-section" classList={{ 'is-folded': folded('pressure-curves') }}>
        <FoldTitle id="pressure-curves" label="Pressure curves" folded={folded('pressure-curves')} />
        {/* Global Photoshop-style overrides: force pen pressure to drive
            size/opacity for ANY brush, regardless of its own dynamics. Big
            touch targets so they're easy to flip on a tablet. */}
        <div class="brush-panel__force" role="group" aria-label="Force pen pressure">
          <button
            type="button"
            class="brush-panel__force-btn"
            classList={{ 'is-active': settingsState.forceSizePressure }}
            aria-pressed={settingsState.forceSizePressure}
            data-tip="Force pen pressure → size for every brush (overrides the brush's own setting)"
            onClick={() => toggleForceSizePressure()}
          >
            <PenTool size={15} />
            Pressure → Size
          </button>
          <button
            type="button"
            class="brush-panel__force-btn"
            classList={{ 'is-active': settingsState.forceOpacityPressure }}
            aria-pressed={settingsState.forceOpacityPressure}
            data-tip="Force pen pressure → opacity for every brush (overrides the brush's own setting)"
            onClick={() => toggleForceOpacityPressure()}
          >
            <PenTool size={15} />
            Pressure → Opacity
          </button>
        </div>
        <label class="brush-panel__row" data-tip="How much pressure drives size">
          <span class="brush-panel__name">Size·P</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.sizePressure * 100)}
            onInput={(e) => setSizePressure(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.sizePressure * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="How much pressure drives flow">
          <span class="brush-panel__name">Flow·P</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.flowPressure * 100)}
            onInput={(e) => setFlowPressure(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.flowPressure * 100)}%</span>
        </label>
        <div class="brush-panel__name" data-tip="Pressure (x) → size (y). Drag points; click to add; double-click to remove.">
          Size ← Pressure curve
        </div>
        <CurveEditor
          points={sizeCurveDisplay()}
          onChange={setSizeCurve}
          mode={brushState.sizeCurveMode}
          onModeChange={setSizeCurveMode}
        />
        <div class="brush-panel__name" data-tip="Pressure (x) → flow (y). Higher = more paint per dab.">
          Flow ← Pressure curve
        </div>
        <CurveEditor
          points={flowCurveDisplay()}
          onChange={setFlowCurve}
          mode={brushState.flowCurveMode}
          onModeChange={setFlowCurveMode}
        />
        <div class="brush-panel__name" data-tip="Pressure (x) → edge hardness (y). Higher = sharper edge.">
          Hardness ← Pressure curve
        </div>
        <CurveEditor
          points={hardnessCurveDisplay()}
          onChange={setHardnessCurve}
          mode={brushState.hardnessCurveMode}
          onModeChange={setHardnessCurveMode}
        />
      </section>

      <section class="brush-section" classList={{ 'is-folded': folded('jitter') }}>
        <FoldTitle id="jitter" label="Jitter" folded={folded('jitter')} />
        <label class="brush-panel__row" data-tip="Scatter — random per-dab position offset (fraction of brush size)">
          <span class="brush-panel__name">Scatter</span>
          <input
            type="range"
            min="0"
            max="200"
            value={Math.round(brushState.scatter * 100)}
            onInput={(e) => setScatter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.scatter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Size jitter — random per-dab size variation">
          <span class="brush-panel__name">Size·J</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.sizeJitter * 100)}
            onInput={(e) => setSizeJitter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.sizeJitter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Angle jitter — random per-dab stamp rotation">
          <span class="brush-panel__name">Angle·J</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.angleJitter * 100)}
            onInput={(e) => setAngleJitter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.angleJitter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Spacing jitter — random per-gap dab cadence">
          <span class="brush-panel__name">Space·J</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.spacingJitter * 100)}
            onInput={(e) => setSpacingJitter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.spacingJitter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Hue jitter — random per-dab hue shift around the colour wheel">
          <span class="brush-panel__name">Hue·J</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.hueJitter * 100)}
            onInput={(e) => setHueJitter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.hueJitter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Saturation jitter — random per-dab saturation shift">
          <span class="brush-panel__name">Sat·J</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.satJitter * 100)}
            onInput={(e) => setSatJitter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.satJitter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Value jitter — random per-dab brightness shift">
          <span class="brush-panel__name">Val·J</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.valJitter * 100)}
            onInput={(e) => setValJitter(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.valJitter * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Pressure → darken — harder press lays down a deeper colour (deterministic, not random)">
          <span class="brush-panel__name">Press→Dark</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.pressureDarken * 100)}
            onInput={(e) => setPressureDarken(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.pressureDarken * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Hue sweep — deterministic hue shift along the stroke (± half the wheel); drives a single-stroke colour gradient like Marigold's yellow→red petals">
          <span class="brush-panel__name">Hue→Shift</span>
          <input
            type="range"
            min="-100"
            max="100"
            value={Math.round(brushState.hueShift * 100)}
            onInput={(e) => setHueShift(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.hueShift * 100)}%</span>
        </label>
        <label class="brush-panel__row" data-tip="Tip colour — two-colour load: the stroke blends from your current colour (base) to this colour along the stroke (e.g. yellow base → red petal tips). Off = single colour.">
          <span class="brush-panel__name">Tip col</span>
          <input
            class="brush-panel__color"
            type="color"
            value={brushState.tipColor ?? '#ff2a00'}
            onInput={(e) => setTipColor(e.currentTarget.value)}
          />
          <button
            type="button"
            class="toolbar__value"
            title={brushState.tipColor ? 'Clear tip colour (single colour)' : 'Off'}
            onClick={() => setTipColor(brushState.tipColor ? null : '#ff2a00')}
          >
            {brushState.tipColor ? 'On' : 'Off'}
          </button>
        </label>
      </section>

      <section class="brush-section" classList={{ 'is-folded': folded('wet') }}>
        <FoldTitle id="wet" label="Wet" folded={folded('wet')} />
        <label class="brush-panel__row" data-tip="Blender — the same brush, blending instead of painting: it keeps its own tip texture, takes its colour from the canvas, and softens the impasto it crosses instead of adding more. Pigment is how much of your colour still goes down (20% = a glaze); Oil is how much paint it drags. (Not the same as the brush Blend MODE above, which is compositing.)">
          <span class="brush-panel__name">Blender</span>
          <button
            type="button"
            class="toolbar__value"
            title={brushState.blend ? 'Blending — click to paint normally' : 'Paint — click to blend'}
            onClick={() => setBlend(!brushState.blend)}
          >
            {brushState.blend ? 'On' : 'Off'}
          </button>
        </label>
        <label
          class="brush-panel__row"
          data-tip={
            brushState.blend
              ? 'Oil — dilution: how much of the canvas paint the brush drags along as it blends, and how much of the impasto it levels as it goes (lean = drags without flattening)'
              : oilPaint()
                ? "Oil — dilution: how much of the canvas paint the brush drags along (0 = dry, no pickup). Turn the Blender on and it also sets how much impasto the brush knocks down. Does NOT set the mark's opacity — Pigment and Opacity do."
                : "Wet — dilution: how much of the canvas colour the brush drags along (0 = dry, no pickup). Does NOT set the mark's opacity — Load and Opacity do."
          }
        >
          <span class="brush-panel__name">{oilPaint() ? 'Oil' : 'Wet'}</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.wetness * 100)}
            onInput={(e) => setWetness(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.wetness * 100)}%</span>
        </label>
        {/* Pigment is a property of the PAINT, not of the mixer, so a body-paint
            brush shows it even bone dry (v0.157.0) — it thins the colour into a
            glaze and takes the impasto down with it. */}
        <Show when={brushState.wetness > 0 || isBodyPaint()}>
          <label
            class="brush-panel__row"
            data-tip={
              brushState.blend
                ? 'Pigment — how much of your colour the blender lays down (0 = pure blending, 20% = a thin glaze)'
                : oilPaint()
                  ? 'Pigment — how much colour is in the paint: drives the opacity of the mark AND how much impasto it stands up (low = a thin glaze that leaves no ridge, 100% = full body colour)'
                  : "Load — paint on the brush: drives the mark's opacity and contrast, and runs out along the stroke into a pure smear"
            }
          >
            <span class="brush-panel__name">{oilPaint() ? 'Pigment' : 'Load'}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.wetLoad * 100)}
              onInput={(e) => setWetLoad(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.wetLoad * 100)}%</span>
          </label>
          {/* Mix is derived from Pigment while blending (canvas gets the rest),
              and there is nothing to mix with until the brush is wet. */}
          <Show when={!brushState.blend && brushState.wetness > 0}>
            <label class="brush-panel__row" data-tip="Mix — canvas vs brush colour (0 = brush paint, 100 = all canvas pickup)">
              <span class="brush-panel__name">Mix</span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(brushState.wetMix * 100)}
                onInput={(e) => setWetMix(Number(e.currentTarget.value) / 100)}
              />
              <span class="toolbar__value">{Math.round(brushState.wetMix * 100)}%</span>
            </label>
          </Show>
        </Show>
      </section>

      <Show when={brushState.fluidWater > 0}>
        <section class="brush-section" classList={{ 'is-folded': folded('fluid') }}>
          <FoldTitle id="fluid" label="Fluid (live watercolor)" folded={folded('fluid')} />
          <label class="brush-panel__row" data-tip="Water — wetness per dab: bloom distance and drying time (min 5% so the brush stays fluid)">
            <span class="brush-panel__name">Water</span>
            <input
              type="range"
              min="5"
              max="200"
              value={Math.round(brushState.fluidWater * 100)}
              onInput={(e) => setFluidWater(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.fluidWater * 100)}%</span>
          </label>
          <label class="brush-panel__row" data-tip="Pigment — paint load per dab (0 = pure water: pushes wet paint around without adding colour)">
            <span class="brush-panel__name">Pigment</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.fluidPigment * 100)}
              onInput={(e) => setFluidPigment(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.fluidPigment * 100)}%</span>
          </label>
          <label class="brush-panel__row" data-tip="Halo — the water reaches this far past the colour, so the stroke wets the paper around itself and feathers into it (1× = a crisp edge on dry paper)">
            <span class="brush-panel__name">Halo</span>
            <input
              type="range"
              min="100"
              max="300"
              step="10"
              value={Math.round(brushState.fluidHalo * 100)}
              onInput={(e) => setFluidHalo(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{brushState.fluidHalo.toFixed(1)}×</span>
          </label>
        </section>
      </Show>

      <section class="brush-section" classList={{ 'brush-section--inert': wetBypass(), 'is-folded': folded('grain') }}>
        <FoldTitle id="grain" label="Grain" folded={folded('grain')} />
        <Show when={wetBypass()}>
          <p class="brush-section__note">
            Wet is above 0, so this brush paints through the wet mixer — it has no
            tip stamp for a grain to bite. Set Wet to 0 to use grain.
          </p>
        </Show>
        <div class="brush-panel__tips" role="group" aria-label="Grain pattern">
          <button
            class="brush-panel__tip"
            classList={{ 'is-active': brushState.grainId === 'none' }}
            onClick={() => setGrain('none')}
          >
            None
          </button>
          <For each={BRUSH_GRAINS}>
            {(g) => (
              <button
                class="brush-panel__tip"
                classList={{ 'is-active': brushState.grainId === g.id }}
                onClick={() => setGrain(g.id)}
              >
                {g.name}
              </button>
            )}
          </For>
          <For each={customGrains()}>
            {(g) => (
              <button
                class="brush-panel__tip"
                classList={{ 'is-active': brushState.grainId === g.id }}
                data-tip={`${g.name} — imported texture (manage it in the list below)`}
                onClick={() => setGrain(g.id)}
              >
                {g.name}
              </button>
            )}
          </For>
          <button
            class="brush-panel__tip"
            data-tip="Import a texture image (PNG/JPEG) as a custom grain"
            onClick={importGrainFile}
          >
            + Import
          </button>
        </div>
        <Show when={customGrains().length > 0}>
          <div class="brush-panel__grain-list">
            <For each={customGrains()}>
              {(g) => (
                <div class="brush-panel__grain-item">
                  <span>{g.name}</span>
                  <button
                    class="brush-panel__icon brush-panel__icon--bare"
                    aria-label={`Remove ${g.name}`}
                    onClick={() => {
                      if (brushState.grainId === g.id) setGrain('none');
                      removeCustomGrain(g.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>
        <Show when={brushState.grainId !== 'none'}>
          <label class="brush-panel__row" data-tip="Grain strength">
            <span class="brush-panel__name">Amount</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.grainStrength * 100)}
              onInput={(e) => setGrainStrength(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.grainStrength * 100)}%</span>
          </label>
          <label class="brush-panel__row" data-tip="Grain scale (tile size in px)">
            <span class="brush-panel__name">Scale</span>
            <input
              type="range"
              min="16"
              max="400"
              value={brushState.grainScale}
              onInput={(e) => setGrainScale(Number(e.currentTarget.value))}
            />
            <span class="toolbar__value">{brushState.grainScale}</span>
          </label>
          <label class="brush-panel__row" data-tip="Fill: how much of each pass reaches the texture's valleys. Low = the paper stays white in its pores for many passes; high = 2–3 passes fill them">
            <span class="brush-panel__name">Fill</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.grainFill * 100)}
              onInput={(e) => setGrainFill(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.grainFill * 100)}%</span>
          </label>
          <label class="brush-panel__row" data-tip="Movement: 0 = paper tooth fixed to the canvas, 100 = the texture rolls along with the brush">
            <span class="brush-panel__name">Move</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.grainMove * 100)}
              onInput={(e) => setGrainMove(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.grainMove * 100)}%</span>
          </label>
          <label
            class="brush-panel__row"
            data-tip="Shift and turn the texture at random for every stroke, so overlapping strokes don't line up its repeat. Off = the texture stays fixed to the canvas, like a paper tooth"
          >
            <span class="brush-panel__name">Random</span>
            <input
              type="checkbox"
              checked={brushState.grainRandom}
              onChange={(e) => setGrainRandom(e.currentTarget.checked)}
            />
            <span class="toolbar__value">per stroke</span>
          </label>
        </Show>
        <label
          class="brush-panel__row"
          data-tip="How hard the DOCUMENT paper's tooth bites this brush. 0 = ignores the paper (ink, marker); 100 = full tooth (pencil, charcoal)"
        >
          <span class="brush-panel__name">Paper</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(brushState.paperResponse * 100)}
            onInput={(e) => setPaperResponse(Number(e.currentTarget.value) / 100)}
          />
          <span class="toolbar__value">{Math.round(brushState.paperResponse * 100)}%</span>
        </label>
      </section>

      <section class="brush-section" classList={{ 'brush-section--inert': wetBypass(), 'is-folded': folded('dual-brush') }}>
        <FoldTitle
          id="dual-brush"
          label="Dual brush"
          folded={folded('dual-brush')}
          tip="A second tip multiplied into each dab (carves the stroke; rotates/scales with it)"
        />
        <Show when={wetBypass()}>
          <p class="brush-section__note">
            No effect while Wet is above 0 — the wet mixer shapes its dab
            directly (from the brush tip while blending, else a plain disc) and
            never runs the tip stamp the mask would carve. Set Wet to 0.
          </p>
        </Show>
        <div class="brush-panel__tips" role="group" aria-label="Dual brush mask">
          <button
            class="brush-panel__tip"
            classList={{ 'is-active': brushState.maskTipId === 'none' }}
            onClick={() => setMaskTip('none')}
          >
            None
          </button>
          <For each={BRUSH_TIPS.filter((t) => t.kind === 'image')}>
            {(tip) => (
              <button
                class="brush-panel__tip"
                classList={{ 'is-active': brushState.maskTipId === tip.id }}
                onClick={() => setMaskTip(tip.id)}
              >
                {tip.name}
              </button>
            )}
          </For>
        </div>
        <Show when={brushState.maskTipId !== 'none'}>
          <label class="brush-panel__row" data-tip="Dual-brush mask strength">
            <span class="brush-panel__name">Amount</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(brushState.maskStrength * 100)}
              onInput={(e) => setMaskStrength(Number(e.currentTarget.value) / 100)}
            />
            <span class="toolbar__value">{Math.round(brushState.maskStrength * 100)}%</span>
          </label>
        </Show>
      </section>
      </div>
      <Show when={noResults()}>
        <div class="brush-panel__name" style={{ opacity: 0.7, padding: '8px 0' }}>
          No settings match “{query()}”.
        </div>
      </Show>
    </>
  );
};

/**
 * Close a popover on an outside pointerdown WITHOUT blocking the event. The old
 * full-screen backdrop swallowed the first canvas click after a tweak (the
 * stroke only landed on the second try); a capture-phase listener that never
 * calls preventDefault lets that same pointerdown still reach the canvas.
 */
const closeOnOutsidePointer = (
  isOpen: () => boolean,
  selector: string,
  close: () => void,
) => {
  createEffect(() => {
    if (!isOpen()) return;
    const handler = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t && t.closest(selector)) return; // inside the popover or its trigger
      close();
    };
    window.addEventListener('pointerdown', handler, true);
    onCleanup(() => window.removeEventListener('pointerdown', handler, true));
  });
};

// ── Colour palette chrome (module scope, dockable v0.134.6): the palette
// renders from the anchored toolbar popover, a floating window (pickerPos in
// color-store, its pre-dock persistence) OR a dock zone section — all share
// this drag. Pointer-down on a docked title undocks back to floating. ──────
let colorPanelEl: HTMLElement | undefined;
export const setColorPanelEl = (el: HTMLElement): void => {
  colorPanelEl = el;
};
export const colorDrag = createFloatDrag(
  () => colorPanelEl,
  (pos) => {
    floatHome('color');
    setPickerPos(pos);
  },
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, colorPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('color', e, colorPanelEl);
      // Docked ⇒ not floating (the picker keeps its own position store), for a
      // tab join onto a panel header just as much as for an edge drop. Read
      // the outcome, not the pointer: a floating title over a dock header wins
      // the drop (v0.190.0), and a grouped picker keeps its position for when
      // it is torn out again.
      if (placement('color').kind === 'dock') setPickerPos(null);
    },
  },
);
// A floating group dissolving down to the picker floats it where the group was.
registerFloatPositioner('color', (p) => setPickerPos(p));

/** Title + picker — shared by the anchored/floating popover and a dock section. */
/** The colour picker is a free-floating window (dragged off the toolbar). */
const colorFloating = (): boolean => !!colorState.pickerPos && !isCompact();

export const ColorPanelBody: Component<{ docked?: boolean }> = (props) => (
  <>
    <div
      class="toolbar__color-title panel-title"
      onPointerDown={colorDrag.down}
      onDblClick={onFloatTitleDblClick('color', () => !props.docked && colorFloating())}
    >
      <GripHorizontal size={14} class="toolbar__color-grip panel-title__grip" />
      <span class="panel-title__name">Color</span>
      <PinButton id="color" />
      <Show when={!props.docked && colorFloating()}>
        <FloatCollapseButton id="color" />
      </Show>
      <Show when={!props.docked && colorState.pickerPos}>
        <button
          class="button button--icon toolbar__color-redock"
          data-tip="Dock back to toolbar"
          aria-label="Dock color palette"
          onClick={() => setPickerPos(null)}
        >
          <X size={14} />
        </button>
      </Show>
    </div>
    <ColorPicker />
  </>
);

// ── Brush panel chrome (module scope: the panel renders from the toolbar
// popover OR a dock zone, and both share this state) ──────────────────────
const [maximized, setMaximized] = createSignal(false);
export const brushMaximized = maximized;
let brushPanelEl: HTMLDivElement | undefined;
export const setBrushPanelEl = (el: HTMLDivElement): void => {
  brushPanelEl = el;
};
export const brushDrag = createFloatDrag(
  () => brushPanelEl,
  (pos) => setPanelFloat('brush', pos),
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, brushPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('brush', e, brushPanelEl);
    },
  },
);

/**
 * The brush panel's content — header (drag to tear off / dock buttons),
 * preview, library shortcut, controls. Rendered by the toolbar popover, the
 * floating window, and dock zones alike (`BrushPanelBody` is what makes the
 * brush panel dockable).
 */
/** The brush panel is a free-floating window (not the toolbar popover, not docked). */
const brushFloating = (): boolean => placement('brush').kind === 'float' && !isCompact();

export const BrushPanelBody: Component = () => (
  <>
    {/* Title and preview stay pinned while the settings scroll, so a change is
        visible without scrolling back up (artist feedback round 30). Sticky to
        whichever box scrolls: the popover, the floating window's inner
        scroller, or the dock section. */}
    <div class="brush-panel__pin">
    <header
      class="brush-panel__head brush-panel__head--drag panel-title"
      onPointerDown={(e) => {
        if (!isCompact()) brushDrag.down(e); // compact keeps the popover
      }}
      onDblClick={onFloatTitleDblClick('brush', brushFloating)}
    >
      <span class="brush-panel__title panel-title__name">Brush</span>
      <Show when={placement('brush').kind === 'dock' && !isCompact()}>
        <button
          class="brush-panel__icon panel-title__collapse"
          data-tip="Collapse to title (accordion)"
          aria-label="Collapse brush section"
          onClick={() => toggleDockCollapsed('brush')}
        >
          <ChevronDown size={15} />
        </button>
      </Show>
      <PinButton id="brush" size={15} class="brush-panel__icon" />
      <Show when={brushFloating()}>
        <FloatCollapseButton id="brush" size={15} class="brush-panel__icon" />
      </Show>
      <Show when={placement('brush').kind !== 'home' && !isCompact()}>
        <button
          class="brush-panel__icon"
          data-tip="Dock back to the toolbar"
          aria-label="Dock brush panel"
          onClick={() => setPlacement('brush', { kind: 'home' })}
        >
          <PanelRight size={15} />
        </button>
      </Show>
      <button
        class="brush-panel__icon"
        data-tip="Maximize — try the brush"
        aria-label="Maximize brush editor"
        onClick={() => setMaximized(true)}
      >
        <Maximize2 size={15} />
      </button>
      <Show when={placement('brush').kind === 'dock'}>
        <button
          class="brush-panel__icon panel-title__close"
          data-tip="Close"
          aria-label="Close brush panel"
          onClick={() => setBrushPanelOpen(false)}
        >
          <X size={15} />
        </button>
      </Show>
    </header>
    <BrushPreviewView />
    </div>
    <button class="brush-panel__library" onClick={() => revealBrushLibrary()}>
      Brushes &amp; presets…
    </button>
    <BrushControls />
  </>
);

const Toolbar: Component<{
  headerTools?: () => HTMLElement | undefined;
  /** Mount at the right end of the options row (brush dynamics, guides). */
  headerToolsEnd?: () => HTMLElement | undefined;
  /** Row 2 of the header: where the active tool's options render. */
  toolOptions?: () => HTMLElement | undefined;
  /** Document size, so the guides panel can drop a guide down the middle. */
  docWidth?: number;
  docHeight?: number;
}> = (props) => {
  // The saved-selections list (a small popover under its button).
  const [savedSelOpen, setSavedSelOpen] = createSignal(false);
  let savedSelBtn: HTMLButtonElement | undefined;
  // Brush panel open-state lives in the ui-store (single source of truth) so the
  // View menu and recording replay can drive it too; `maximized` stays local
  // (purely a toolbar-internal display concern).
  const brushPanelOpen = () => uiState.brushPanelOpen;
  const [guidesPanelOpen, setGuidesPanelOpen] = createSignal(false);
  // Guides panel chrome: floating position (null = docked to the toolbar) +
  // maximized (a larger centred window). Drag the header to float; "snap to
  // toolbar" re-docks.
  const [guidesPos, setGuidesPos] = createSignal<{ x: number; y: number } | null>(null);
  const [guidesMax, setGuidesMax] = createSignal(false);
  // The colour, brush and guides buttons live in header row 2, which scrolls sideways —
  // and so clips anything absolutely positioned inside it. Their anchored
  // popovers are placed `fixed` under the button instead, hanging toward
  // whichever side of the screen has room.
  let colorAnchor: HTMLDivElement | undefined;
  let brushAnchor: HTMLDivElement | undefined;
  let guidesAnchor: HTMLDivElement | undefined;
  const anchoredBelow = (anchor: HTMLElement | undefined): JSX.CSSProperties | undefined => {
    // Phones only: their popovers are bottom sheets (global.css, ≤600px).
    // Between 601 and 900px the button sits in the options row, which
    // scrolls sideways (overflow auto/hidden, 36px tall); a popover left as
    // `absolute` inside it was clipped to that strip and never showed.
    if (!anchor || isPhone()) return undefined;
    const r = anchor.getBoundingClientRect();
    const y = Math.round(r.bottom + 8);
    // Never past the bottom of a short window: the rest scrolls.
    const fit = { top: `${y}px`, 'max-height': `${window.innerHeight - y - 8}px`, 'overflow-y': 'auto' } as const;
    return r.left + r.width / 2 > window.innerWidth / 2
      ? { position: 'fixed', ...fit, left: 'auto', right: `${Math.max(8, Math.round(window.innerWidth - r.right))}px` }
      : { position: 'fixed', ...fit, left: `${Math.max(8, Math.round(r.left))}px`, right: 'auto' };
  };
  const startGuidesDrag = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return; // header buttons aren't drag
    e.preventDefault();
    const panel = (e.currentTarget as HTMLElement).closest('.toolbar__guides-panel') as HTMLElement;
    const rect = panel.getBoundingClientRect();
    const base = guidesPos() ?? { x: rect.left, y: rect.top };
    if (!guidesPos()) setGuidesPos(base); // pin in place on first drag (no jump)
    const sx = e.clientX;
    const sy = e.clientY;
    const move = (ev: PointerEvent) => {
      const x = Math.max(0, Math.min(window.innerWidth - 40, base.x + (ev.clientX - sx)));
      const y = Math.max(0, Math.min(window.innerHeight - 40, base.y + (ev.clientY - sy)));
      setGuidesPos({ x, y });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Outside-click close that doesn't block the canvas (see helper). The brush
  // popover only auto-closes in its compact form — the maximized studio is a
  // modal with its own backdrop.
  // Like the color picker below: only the toolbar-anchored popover auto-closes
  // on an outside click — floated or docked, it stays put so you can paint.
  closeOnOutsidePointer(
    () => brushPanelOpen() && !maximized() && (placement('brush').kind === 'home' || isCompact()),
    '.toolbar__brush',
    () => setBrushPanelOpen(false),
  );
  // Only the anchored popover auto-closes on an outside click — once floated
  // or DOCKED it stays put so you can keep it open and paint.
  closeOnOutsidePointer(
    () => colorState.pickerOpen && !colorState.pickerPos && placement('color').kind === 'home',
    '.toolbar__color',
    () => togglePicker(false),
  );

  // Esc closes the topmost open brush/colour overlay (LIFO via escape-stack).
  createEffect(() => {
    if (maximized()) onCleanup(pushEscape(() => setMaximized(false)));
  });
  createEffect(() => {
    if (brushPanelOpen() && !maximized()) onCleanup(pushEscape(() => setBrushPanelOpen(false)));
  });
  createEffect(() => {
    if (guidesMax()) onCleanup(pushEscape(() => setGuidesMax(false)));
  });
  createEffect(() => {
    if (guidesPanelOpen()) onCleanup(pushEscape(() => setGuidesPanelOpen(false)));
  });
  createEffect(() => {
    if (colorState.pickerOpen && rendersOwnWindow('color'))
      onCleanup(pushEscape(() => togglePicker(false)));
  });

  // Drag the floating color palette by its title bar (pointer capture → reliable
  // on touch/pen too; mirrors the adjustments panel).
  // Only the docked, non-maximized popover auto-closes on an outside click —
  // once floated or maximized it stays put.
  closeOnOutsidePointer(
    () => guidesPanelOpen() && !guidesPos() && !guidesMax(),
    '.toolbar__guides',
    () => setGuidesPanelOpen(false),
  );

  // ── Draggable, orientation-toggleable dock ──
  let toolbarEl: HTMLDivElement | undefined;
  // The stage pads itself by the rail's width; the width comes from CSS
  // (columns × button size), so it is measured, not computed twice.
  onMount(() => {
    if (!toolbarEl || typeof ResizeObserver === 'undefined') return;
    const el = toolbarEl;
    // A rail scrolls, and its scrollbar would take a column's room: CSS keeps
    // the gutter (scrollbar-gutter) and adds its measured width here. Overlay
    // scrollbars (iPad, macOS) measure 0.
    const measure = () => {
      const cs = getComputedStyle(el);
      const borders = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
      const sb = Math.max(0, Math.round(el.offsetWidth - el.clientWidth - borders));
      if (el.style.getPropertyValue('--tb-sb') !== `${sb}px`) el.style.setProperty('--tb-sb', `${sb}px`);
      setToolbarWidth(el.offsetWidth);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    onCleanup(() => ro.disconnect());
  });
  let tbDragging = false;
  let tbOff = { x: 0, y: 0 };
  const onHandleDown = (e: PointerEvent) => {
    e.preventDefault();
    const r = toolbarEl!.getBoundingClientRect();
    tbOff = { x: e.clientX - r.left, y: e.clientY - r.top };
    // Dragging a docked rail tears it back off, pinned where it sits (the
    // same element keeps rendering, so the pointer capture survives).
    if (toolsDockSide()) {
      setToolsDock(null);
      const parent = toolbarEl?.offsetParent as HTMLElement | null;
      const pr = parent?.getBoundingClientRect();
      setToolbarPos({
        x: r.left - (pr?.left ?? 0),
        y: Math.max(minFloatTop(), r.top - (pr?.top ?? 0)),
      });
    }
    tbDragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onHandleMove = (e: PointerEvent) => {
    if (!tbDragging) return;
    const parent = toolbarEl?.offsetParent as HTMLElement | null;
    const pr = parent?.getBoundingClientRect();
    const w = toolbarEl?.offsetWidth ?? 0;
    const h = toolbarEl?.offsetHeight ?? 0;
    const maxX = (parent?.clientWidth ?? window.innerWidth) - w - 4;
    const maxY = (parent?.clientHeight ?? window.innerHeight) - h - 4;
    const minY = minFloatTop();
    setToolbarPos({
      x: Math.max(4, Math.min(maxX, e.clientX - (pr?.left ?? 0) - tbOff.x)),
      y: Math.min(Math.max(minY, e.clientY - (pr?.top ?? 0) - tbOff.y), Math.max(minY, maxY)),
    });
    if (!isCompact()) {
      const side = dropDockSide(e, toolbarEl);
      setDockPreview(side ? { side, index: -1 } : null); // rail docks the whole edge
    }
  };
  const onHandleUp = (e: PointerEvent) => {
    if (!tbDragging) return;
    tbDragging = false;
    setDockPreview(null);
    // Released at an edge (pointer or the strip itself) → pin as a rail.
    if (!isCompact()) {
      const side = dropDockSide(e, toolbarEl);
      if (side) setToolsDock(side);
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  // Resize handle drives the cross-size that wraps the icons into rows/cols
  // (width when horizontal, height when vertical).
  let tbResizing = false;
  const onResizeDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    tbResizing = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  // Snap to whole icon columns so the box always hugs its icons (no empty
  // slack) — Krita-style: width decides icons-per-row. The column count is
  // what is saved; CSS turns it into a width from the current button size
  // (compact for mouse and pen, finger size on touch), so the pitch is
  // measured from a real button rather than assumed.
  const onResizeMove = (e: PointerEvent) => {
    if (!tbResizing || !toolbarEl) return;
    const btn = toolbarEl.querySelector<HTMLElement>('.toolbar__group .button--icon');
    if (!btn) return;
    const b = btn.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(toolbarEl).columnGap) || 0;
    const pitch = b.width + gap;
    if (pitch <= 0) return;
    const cols = Math.max(1, Math.min(20, Math.round((e.clientX - b.left + gap) / pitch)));
    if (cols !== uiState.toolbar.cols) setToolbarCols(cols);
  };
  const onResizeUp = (e: PointerEvent) => {
    tbResizing = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  const tb = () => uiState.toolbar;
  /**
   * Lowest the floating toolbar may sit, in offset-parent coordinates. The
   * topbar carries the document name, the save state and the menus, so a
   * toolbar parked over it hides controls with no way back — the drag clamp
   * used the parent box, and the parent is the whole editor.
   */
  const minFloatTop = (): number => {
    const bar = document.querySelector('.editor__topbar')?.getBoundingClientRect();
    if (!bar) return 4;
    const parentTop = (toolbarEl?.offsetParent as HTMLElement | null)?.getBoundingClientRect().top ?? 0;
    return Math.max(4, Math.round(bar.bottom - parentTop) + 4);
  };

  const tbStyle = () => {
    // Compact: a fixed edge rail (CSS-driven) owns position/size — ignore the
    // persisted free placement so the toolbar can't open off a small screen.
    if (isCompact()) return {};
    const t = uiState.toolbar;
    const s: Record<string, string> = {};
    if (t.pos) {
      // Clamp into the viewport in case the position was saved on a larger window.
      const w = typeof window !== 'undefined' ? window.innerWidth : t.pos.x + 100;
      const h = typeof window !== 'undefined' ? window.innerHeight : t.pos.y + 100;
      // A position saved before this clamp existed (or on a bigger window) is
      // corrected here too, so an old layout can't reopen over the topbar.
      const minTop = minFloatTop();
      s.left = `${Math.max(0, Math.min(t.pos.x, w - 48))}px`;
      s.top = `${Math.min(Math.max(minTop, t.pos.y), Math.max(minTop, h - 48))}px`;
    }
    if (t.cols) s['--tb-cols'] = String(t.cols); // CSS turns columns into a width
    return s;
  };

  const railSide = () => (isCompact() ? null : toolsDockSide());
  return (
    <div
      ref={toolbarEl}
      class="toolbar"
      classList={{
        // A docked rail is always vertical (it's an edge column).
        'toolbar--vertical': tb().orientation === 'vertical' || !!railSide(),
        'toolbar--horizontal': tb().orientation === 'horizontal' && !railSide(),
        'toolbar--floating': !!tb().pos && !isCompact() && !railSide(),
        'toolbar--compact': isCompact(),
        'toolbar--rail': !!railSide(),
        'toolbar--rail-left': railSide() === 'left',
        'toolbar--rail-right': railSide() === 'right',
        // Rulers on: the default spot steps clear of both bars (round 23). A
        // position the user dragged to is theirs and stays where it is.
        'toolbar--clear-rulers': guidesState.rulers && !tb().pos && !railSide() && !isCompact(),
      }}
      // Over the canvas (not an edge rail, not the compact layout), the tool
      // dock is one of the floating windows a tap brings to the front (v0.271.4).
      data-float-tools={railSide() || isCompact() ? undefined : ''}
      style={railSide() ? (tb().cols ? { '--tb-cols': String(tb().cols) } : {}) : isCompact() ? tbStyle() : { ...tbStyle(), 'z-index': floatZ('tools') }}
    >
      <div class="toolbar__dock">
        <div
          class="toolbar__handle"
          data-tip="Drag to move · double-click to flip orientation"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          onDblClick={() => toggleToolbarOrientation()}
        >
          <GripVertical size={14} />
        </div>
      </div>
      <Show when={vectorDock()} fallback={<>
      {/* Tools in short groups with a small gap between them, like Krita's
          toolbox (v0.258.5). Pan sits with the canvas actions below. */}
      <div class="toolbar__group" role="group" aria-label="Paint">
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'brush' }}
          data-tip="Brush (B)"
          aria-label="Brush"
          onClick={() => setTool('brush')}
        >
          <Brush size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'eraser' }}
          data-tip="Eraser (E)"
          aria-label="Eraser"
          onClick={() => setTool('eraser')}
        >
          <Eraser size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'smudge' }}
          data-tip="Smudge (S)"
          aria-label="Smudge"
          onClick={() => setTool('smudge')}
        >
          <Fingerprint size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'mixer' }}
          data-tip="Mixer brush (Shift+B) · picks up and mixes the colour under it, like Photoshop's Mixer Brush"
          aria-label="Mixer brush"
          onClick={() => setTool('mixer')}
        >
          <Palette size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'fill' }}
          data-tip="Fill (G)"
          aria-label="Fill"
          onClick={() => setTool('fill')}
        >
          <PaintBucket size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'gradient' }}
          data-tip="Gradient — drag to paint a gradient (shape, stops and presets: Colour panel)"
          aria-label="Gradient"
          onClick={() => setTool('gradient')}
        >
          <GradientIcon size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'eyedropper' }}
          data-tip="Eyedropper (I) — drag the canvas to sample a colour (Alt+drag does the same from any tool)"
          aria-label="Eyedropper"
          onClick={() => setTool('eyedropper')}
        >
          <Pipette size={ICON_SIZE} />
        </button>
      </div>

      <div class="toolbar__group" role="group" aria-label="Transform">
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'move' }}
          data-tip="Move / Transform (V) · flip, rotate & scale from the buttons, or pinch"
          aria-label="Move / Transform"
          onClick={() => setTool('move')}
        >
          <Move size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'liquify' }}
          data-tip="Liquify (push / twirl / pinch / expand)"
          aria-label="Liquify"
          onClick={() => setTool('liquify')}
        >
          <Waves size={ICON_SIZE} />
        </button>
      </div>

      <div class="toolbar__group" role="group" aria-label="Vector and text">
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'text' }}
          data-tip="Text — click to add, drag for a text box; tap a text to edit it. Its settings are in Properties. Click again to show/hide Properties"
          aria-label="Text"
          onClick={() => {
            // Entering Text shows Properties, where its settings are; tapping
            // Text again while active toggles that panel (v0.267.0).
            if (toolState.tool === 'text') togglePanel('properties');
            else {
              setTool('text');
              revealPropertiesPanel();
            }
          }}
        >
          <TypeIcon size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'pen' }}
          data-tip="Pen (P) — click to add anchors, click-drag for curves; tap the first point to close, double-tap or Enter to finish open, Esc to cancel, Backspace to undo a point"
          aria-label="Pen"
          onClick={() => setTool('pen')}
        >
          <PenTool size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'shape' }}
          data-tip="Shape (U) — drag to draw a line, ellipse, rectangle or regular polygon. Shift constrains, Alt draws from the centre; drag the handles to adjust, Enter commits, Esc cancels"
          aria-label="Shape"
          onClick={() => setTool('shape')}
        >
          <Shapes size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'vselect', 'has-lock': true }}
          data-tip="Select shape (V on a vector layer; A for Direct select) — on a vector layer: click a shape to select it (Shift adds), drag to move, Delete removes; the options bar restyles and recolours it"
          aria-label="Select shape"
          data-testid="tool-vselect"
          onClick={() => setTool('vselect')}
        >
          <MousePointer2 size={ICON_SIZE} />
          <LockBadge feature="vector-select" />
        </button>
      </div>

      <div class="toolbar__group" role="group" aria-label="Layout">
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'artboard', 'has-lock': true }}
          data-tip="Artboard (Shift+C) — drag on the canvas to draw an artboard, drag one to move it (with its shapes and text), drag a handle to resize; each exports as its own file"
          aria-label="Artboard"
          data-testid="tool-artboard"
          onClick={() => setTool('artboard')}
        >
          <GalleryHorizontal size={ICON_SIZE} />
          <LockBadge feature="artboards" />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'panel' }}
          data-tip="Panel (manga) — drag on the page to draw a frame; drag across an existing frame to cut it in two. Art on a panel's layers is clipped to its shape"
          aria-label="Panel"
          onClick={() => setTool('panel')}
        >
          <LayoutPanelTop size={ICON_SIZE} />
        </button>
      </div>

      </>}>
      {/* The vector toolbox (v0.259.0): on a vector layer the dock swaps to
          the tools that make and edit shapes; the paint-only tools come back
          on a paint layer. Move, Text, Eyedropper, Selection and Pan are in
          both. Groups with more than one tool are flyouts. */}
      <button type="button" class="toolbar__kind" data-testid="vector-dock-customise" data-tip="The active layer is a vector layer: these are the vector tools. Click to customise which tools show (Settings → Tool dock follows the layer)" aria-label="Vector tools — customise toolbar" onClick={() => openCustomiseDock()}>Vector</button>
      <div class="toolbar__group" role="group" aria-label="Select">
        <ToolFlyout
          id="select"
          hide={dockHidden}
          group="Select"
          testid="tool-vselect"
          badge={<LockBadge feature="vector-select" />}
          items={[
            { key: 'select', label: 'Select shape', tip: 'Select shape (V) — click a shape to select it (Shift adds), drag to move; double-click a path to edit its points', icon: () => <MousePointer2 size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'select', choose: () => pickVselMode('select') },
            { key: 'direct', label: 'Direct select', tip: 'Direct select (A) — click a shape to edit its points straight away; drag a point or handle to reshape', icon: () => <SquareMousePointer size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'direct', choose: () => pickVselMode('direct') },
            { key: 'group', label: 'Group select', tip: 'Group select — click picks one shape inside its group; click it again for the whole group, again for the group around that', icon: () => <MousePointerClick size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'group', choose: () => pickVselMode('group') },
            { key: 'lasso', label: 'Lasso', tip: 'Lasso — draw round shapes to select them (Shift adds)', icon: () => <Lasso size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'lasso', choose: () => pickVselMode('lasso') },
          ]}
        />
        <Show when={!dockHidden('tool:move')}>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'move' }}
          data-tip="Move / Transform the whole layer · flip, rotate & scale from the buttons, or pinch (V selects shapes on a vector layer)"
          aria-label="Move / Transform"
          onClick={() => setTool('move')}
        >
          <Move size={ICON_SIZE} />
        </button>
        </Show>
      </div>

      <div class="toolbar__group" role="group" aria-label="Draw">
        <ToolFlyout
          id="draw"
          hide={dockHidden}
          group="Draw"
          items={[
            { key: 'pen', label: 'Pen', tip: 'Pen (P) — click for corners, drag for curves', icon: () => <PenTool size={ICON_SIZE} />, active: () => toolState.tool === 'pen' && toolState.penMode === 'pen', choose: () => { setTool('pen'); setPenMode('pen'); } },
            { key: 'curvature', label: 'Curvature', tip: 'Curvature — tap through points and a smooth curve is fitted through them', icon: () => <Spline size={ICON_SIZE} />, active: () => toolState.tool === 'pen' && toolState.penMode === 'curvature', choose: () => { setTool('pen'); setPenMode('curvature'); } },
            { key: 'pencil', label: 'Pencil', tip: 'Pencil (Shift+N) — draw freehand; the line becomes an editable path', icon: () => <PencilIcon size={ICON_SIZE} />, active: () => toolState.tool === 'shape' && toolState.shapeKind === 'pencil', choose: () => { setTool('shape'); setShapeKind('pencil'); } },
            { key: 'smooth', label: 'Smooth', tip: 'Smooth — drag along a path to smooth that part with fewer points; drag again for smoother. Works on the selection, or on any shape if none is selected', icon: () => <Waves size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'smooth', choose: () => pickVselMode('smooth') },
            { key: 'erase', label: 'Path Eraser', tip: 'Path Eraser — drag across a path to erase that part of its outline; a closed shape opens, a line splits', icon: () => <Eraser size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'erase', choose: () => pickVselMode('erase') },
            { key: 'join', label: 'Join', tip: 'Join — drag from one open end of a path to another to join them; to the same path’s other end to close it', icon: () => <Merge size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'join', choose: () => pickVselMode('join') },
            { key: 'blob', label: 'Blob Brush', tip: 'Blob Brush — paint a filled shape that merges with the same-coloured shape it touches', icon: () => <Paintbrush size={ICON_SIZE} />, active: () => toolState.tool === 'shape' && toolState.shapeKind === 'blob', choose: () => { setTool('shape'); setShapeKind('blob'); } },
          ]}
        />
        <ToolFlyout
          id="shapes"
          hide={dockHidden}
          group="Shapes"
          items={(
            [
              ['rect', 'Rectangle', () => <Square size={ICON_SIZE} />],
              ['ellipse', 'Ellipse', () => <Circle size={ICON_SIZE} />],
              ['polygon', 'Polygon', () => <Hexagon size={ICON_SIZE} />],
              ['star', 'Star', () => <StarIcon size={ICON_SIZE} />],
              ['line', 'Line', () => <Slash size={ICON_SIZE} />],
              ['arc', 'Arc', () => <ArcIcon size={ICON_SIZE} />, 'Arc — drag from one end to the other: a quarter curve; Shift: a quarter circle'],
              ['spiral', 'Spiral', () => <SpiralIcon size={ICON_SIZE} />, 'Spiral — drag out from the centre; Segments and Decay in the tool options'],
              ['grid', 'Rectangular grid', () => <Grid3x3 size={ICON_SIZE} />, 'Rectangular grid — drag a box split into columns and rows; Shift: square, Alt: from the centre'],
            ] as readonly (readonly [ShapeKind, string, () => JSX.Element, string?])[]
          ).map(([kind, label, icon, tip]) => ({
            key: kind,
            label,
            tip: tip ?? `${label} (U) — drag to draw; Shift constrains, Alt draws from the centre`,
            icon,
            active: () => toolState.tool === 'shape' && toolState.shapeKind === kind,
            choose: () => { setTool('shape'); setShapeKind(kind); },
          }))}
        />
        <Show when={!dockHidden('tool:connector')}>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'shape' && toolState.shapeKind === 'connector' }}
          data-tip="Connector — drag from one shape to another; the line follows when they move"
          aria-label="Connector"
          onClick={() => { setTool('shape'); setShapeKind('connector'); }}
        >
          <RouteIcon size={ICON_SIZE} />
        </button>
        </Show>
        <ToolFlyout
          id="modify"
          hide={dockHidden}
          group="Modify"
          items={[
            { key: 'cut', label: 'Scissors and Knife', tip: 'Scissors and Knife — click a path to cut it there; drag across shapes to slice them', icon: () => <Scissors size={ICON_SIZE} />, active: () => toolState.tool === 'vselect' && cutting(), choose: () => { setTool('vselect'); setVselectMode('select'); if (!cutting()) vectorSelectionActions()?.toggleCut(); } },
            { key: 'width', label: 'Width', tip: 'Width (Shift+W) — drag on a stroke to make it wider or thinner there', icon: () => <MoveHorizontal size={ICON_SIZE} />, active: () => toolState.tool === 'vselect' && widthing(), choose: () => { setTool('vselect'); setVselectMode('select'); if (!widthing()) vectorSelectionActions()?.toggleWidth(); } },
            { key: 'builder', label: 'Shape Builder', tip: 'Shape Builder (Shift+M) — select shapes, then drag across their pieces to merge them; Alt deletes pieces', icon: () => <ShapesIcon size={ICON_SIZE} />, active: () => toolState.tool === 'vselect' && shapeBuilderLayer() === documentState.activeLayerId, choose: () => { setTool('vselect'); setVselectMode('select'); if (shapeBuilderLayer() !== documentState.activeLayerId) vectorSelectionActions()?.toggleShapeBuilder(); } },
            { key: 'livepaint', label: 'Live Paint Bucket', tip: 'Live Paint Bucket — tap an area that lines close in to colour it with the current colour, as if it were a shape; the lines stay editable and the colour follows them. Alt-tap (or Clear) takes the colour out. Works on the selected lines, or on the layer’s ungrouped shapes', icon: () => <PaintBucket size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'livepaint', choose: () => pickVselMode('livepaint') },
            { key: 'free', label: 'Free Transform', tip: 'Free Transform — drag a corner to resize, beyond it (or the top knob) to turn, a side handle across to stretch or along to slant (shear). Shift: keep proportions / scale or shear only · Alt: from the centre', icon: () => <Move3d size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'free', choose: () => pickVselMode('free') },
            { key: 'perspective', label: 'Perspective Grid', tip: 'Perspective Grid — 1, 2 or 3 point walls and floor to draw on. Drag on empty canvas to draw a rectangle on the active plane; drag a shape to put it on the plane and slide it along (it shrinks toward the horizon); drag the dots to move the vanishing points and the origin. Shapes stay editable', icon: () => <PerspectiveGridIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'perspective', choose: () => pickVselMode('perspective') },
            { key: '3d', label: '3D Extrude & Revolve', tip: '3D — tap a shape to extrude it into a solid (or revolve it round an upright axis: pick Revolve in the options bar first), then drag the solid to turn it. Shaded from its colour by one light. It stays live: edit the flat shape and the solid follows. Options bar: depth, sweep, turn, light, Release, Expand', icon: () => <SolidIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === '3d', choose: () => pickVselMode('3d') },
            { key: 'distort', label: 'Distort', tip: 'Distort — drag a point of the grid over the selected shapes to bend them: Free (four corners), Perspective (four corners; straight lines stay straight) or Mesh (a grid of points). It stays editable: change or reset it later, or Expand it to plain points', icon: () => <DistortIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'distort', choose: () => pickVselMode('distort') },
            { key: 'blend', label: 'Blend', tip: 'Blend — tap one shape, then another: in-between shapes go from one to the other (shape, colour, size). It stays live: edit an end and the steps follow. Or select shapes and press Ctrl/⌘+Alt+B', icon: () => <BlendIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'blend', choose: () => pickVselMode('blend') },
            { key: 'puppet', label: 'Puppet Warp', tip: 'Puppet Warp — select shapes, then tap on them to add pins and drag a pin to bend them like rubber; pins left still hold their part in place. Alt-click a pin to remove it. It stays editable: move the pins later, Reset or Expand', icon: () => <PuppetIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'puppet', choose: () => pickVselMode('puppet') },
            { key: 'repeat', label: 'Repeat', tip: 'Repeat — select shapes, then pick Radial, Grid or Mirror: live copies laid out round a centre, in rows and columns, or mirrored. Edit a shape and its copies follow; change the count, radius or gaps later, Release or Expand', icon: () => <RepeatIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'repeat', choose: () => pickVselMode('repeat') },
            { key: 'rotate', label: 'Rotate', tip: 'Rotate — drag to turn the selected shapes about their centre; click first to set another centre. Shift: 15° steps', icon: () => <RotateCw size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'rotate', choose: () => pickVselMode('rotate') },
            { key: 'reflect', label: 'Reflect', tip: 'Reflect — drag to mirror the selected shapes across a line through their centre, pointing at the cursor; click first to move the line. Shift: 45° steps', icon: () => <FlipHorizontal2 size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'reflect', choose: () => pickVselMode('reflect') },
            { key: 'scale', label: 'Scale', tip: 'Scale — drag away from or towards the centre to grow or shrink the selected shapes; click first to set another centre. Shift: keep proportions', icon: () => <Scaling size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'scale', choose: () => pickVselMode('scale') },
          ]}
        />
      </div>

      <div class="toolbar__group" role="group" aria-label="Type and colour">
        <ToolFlyout
          id="type"
          hide={dockHidden}
          group="Type"
          items={[
            { key: 'text', label: 'Text', tip: 'Text (T) — click empty to add; tap to edit; drag to move', icon: () => <TypeIcon size={ICON_SIZE} />, active: () => toolState.tool === 'text', choose: () => { setTool('text'); togglePropertiesPanel(true); } },
            { key: 'typepath', label: 'Type on a path', tip: 'Type on a path — click the outline of a shape or line to put text along it', icon: () => <TextPathIcon size={ICON_SIZE} />, active: () => vselectPlain() && toolState.vselectMode === 'typepath', choose: () => pickVselMode('typepath') },
          ]}
        />
        <Show when={!dockHidden('tool:eyedropper')}>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'eyedropper' }}
          data-tip="Eyedropper (I) — drag the canvas to sample a colour (Alt+drag does the same from any tool)"
          aria-label="Eyedropper"
          onClick={() => setTool('eyedropper')}
        >
          <Pipette size={ICON_SIZE} />
        </button>
        </Show>
        <Show when={!dockHidden('tool:artboard')}>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'artboard', 'has-lock': true }}
          data-tip="Artboard (Shift+C) — drag on the canvas to draw an artboard, drag one to move it, drag a handle to resize"
          aria-label="Artboard"
          data-testid="tool-artboard"
          onClick={() => setTool('artboard')}
        >
          <GalleryHorizontal size={ICON_SIZE} />
          <LockBadge feature="artboards" />
        </button>
        </Show>
      </div>

      </Show>

      <div class="toolbar__group" role="group" aria-label="Selection">
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'select-rect' }}
          data-tip="Rectangle select (M) · Shift adds, Alt subtracts · Ctrl+D deselect"
          aria-label="Rectangle select"
          onClick={() => setTool('select-rect')}
        >
          <SquareDashed size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'select-ellipse' }}
          data-tip="Ellipse select · Shift adds, Alt subtracts"
          aria-label="Ellipse select"
          onClick={() => setTool('select-ellipse')}
        >
          <CircleDashed size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'select-lasso' }}
          data-tip="Lasso select (L) · Shift adds, Alt subtracts"
          aria-label="Lasso select"
          onClick={() => setTool('select-lasso')}
        >
          <Lasso size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'select-poly' }}
          data-tip="Polygon select · click vertices, Enter/near-start closes, Esc cancels"
          aria-label="Polygon select"
          onClick={() => setTool('select-poly')}
        >
          <Pentagon size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': toolState.tool === 'select-wand' }}
          data-tip="Magic wand — tap a colour to select it (W) · Shift adds, Alt subtracts"
          aria-label="Magic wand select"
          onClick={() => setTool('select-wand')}
        >
          <WandSparkles size={ICON_SIZE} />
        </button>
      </div>

      {/* Undo / redo live on the side sliders (Procreate's sidebar); the rail
          carries them only when that strip is turned off. */}
      <Show when={!settingsState.sideSliders}>
        <div class="toolbar__group" role="group" aria-label="History">
          <button
            class="button button--icon"
            data-tip="Undo (Ctrl+Z · two-finger tap)"
            aria-label="Undo"
            disabled={!canUndo()}
            onClick={() => undo()}
          >
            <Undo2 size={ICON_SIZE} />
          </button>
          <button
            class="button button--icon"
            data-tip="Redo (Ctrl+Shift+Z · three-finger tap)"
            aria-label="Redo"
            disabled={!canRedo()}
            onClick={() => redo()}
          >
            <Redo2 size={ICON_SIZE} />
          </button>
        </div>
      </Show>

      <div class="toolbar__group" role="group" aria-label="Canvas">
        <ToolFlyout
          id="navigate"
          group="Navigate"
          items={[
            { key: 'pan', label: 'Pan', tip: 'Pan (H) — drag to move the canvas. Hold Space with any tool, or drag with the middle mouse button', icon: () => <Hand size={ICON_SIZE} />, active: () => toolState.tool === 'pan', choose: () => setTool('pan') },
            { key: 'zoom', label: 'Zoom', tip: 'Zoom — click to zoom in, Alt+click to zoom out; drag right or left to zoom smoothly about where you pressed', icon: () => <ZoomIn size={ICON_SIZE} />, active: () => toolState.tool === 'zoom', choose: () => setTool('zoom') },
          ]}
        />
        <button
          class="button button--icon"
          data-tip="Clear layer (Delete · clears the selection if active)"
          aria-label="Clear layer"
          onClick={() => {
            const block = activeLayerClearBlock();
            if (block) {
              flashNotice(block);
              return;
            }
            clearLayer(documentState.activeLayerId!);
          }}
        >
          <Trash2 size={ICON_SIZE} />
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': uiState.chromeHidden }}
          data-tip="Zen mode — hide UI (Tab · four-finger tap)"
          aria-label="Zen mode"
          aria-pressed={uiState.chromeHidden}
          onClick={() => toggleChrome()}
        >
          <Maximize2 size={ICON_SIZE} />
        </button>
      </div>

      {/* Size / Opacity strip docked "With the tools" (round 27). */}
      <Show when={sideSlidersShown() && settingsState.sideSlidersMode === 'tools'}>
        <SideSliders embedded={{ vertical: !isCompact() && (tb().orientation === 'vertical' || !!railSide()) }} />
      </Show>

      {/* The active tool's options, in the header's second row (Photoshop's
          options bar). The rail holds only tools (toolbar redesign phase 2). */}
      <Show when={props.toolOptions?.()}>
        {(optionsEl) => (
          <Portal mount={optionsEl()}>
            <div class="editor__tool-options-inner">
              <Show when={toolState.tool === 'shape'}>
                <div class="toolbar__group" role="group" aria-label="Shape options">
                  {/* One of four shapes is always chosen, so this is a segmented radio
                      group like the Pen's mode switch — not four independent toggles. */}
                  <div class="toolbar__seg" role="radiogroup" aria-label="Shape">
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'line' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'line'}
                      data-tip="Line — drag end to end; Shift snaps to 45°, Alt grows it both ways from the press"
                      aria-label="Line"
                      onClick={() => setShapeKind('line')}
                    >
                      <Slash size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'ellipse' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'ellipse'}
                      data-tip="Ellipse — drag out its box; Shift makes a circle, Alt draws from the centre"
                      aria-label="Ellipse"
                      onClick={() => setShapeKind('ellipse')}
                    >
                      <Circle size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'rect' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'rect'}
                      data-tip="Rectangle — drag out its box; Shift makes a square, Alt draws from the centre. Turn it with the rotate handle after"
                      aria-label="Rectangle"
                      onClick={() => setShapeKind('rect')}
                    >
                      <Square size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'polygon' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'polygon'}
                      data-tip="Regular polygon — drag out from the centre; the drag angle spins it, Shift snaps that to 15°"
                      aria-label="Regular polygon"
                      onClick={() => setShapeKind('polygon')}
                    >
                      <Hexagon size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'star' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'star'}
                      data-tip="Star — drag out from the centre to a tip; the drag angle spins it, Shift snaps that to 15°"
                      aria-label="Star"
                      data-testid="shape-kind-star"
                      onClick={() => setShapeKind('star')}
                    >
                      <StarIcon size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'pencil' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'pencil'}
                      data-tip="Pencil (Shift+N) — draw freehand on a vector layer; on release it becomes a smooth editable path (sharp turns stay corners; end near the start to close it)"
                      aria-label="Pencil"
                      data-testid="shape-kind-pencil"
                      onClick={() => setShapeKind('pencil')}
                    >
                      <PencilIcon size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'blob' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'blob'}
                      data-tip="Blob Brush — paint filled shapes on a vector layer at the brush size; painting over a shape of the same colour merges into it, as Illustrator's Blob Brush does"
                      aria-label="Blob Brush"
                      data-testid="shape-kind-blob"
                      onClick={() => setShapeKind('blob')}
                    >
                      <Paintbrush size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'connector' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'connector'}
                      data-tip="Connector — on a vector layer, drag from one shape to another: the line stays attached and follows them when they move, scale or turn. Start or end on a diamond to pick the point; anywhere else on the shape picks the nearest pair"
                      aria-label="Connector"
                      data-testid="shape-kind-connector"
                      onClick={() => setShapeKind('connector')}
                    >
                      <RouteIcon size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'arc' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'arc'}
                      data-tip="Arc — on a vector layer, drag from one end to the other: a quarter curve. Shift: a quarter circle"
                      aria-label="Arc"
                      data-testid="shape-kind-arc"
                      onClick={() => setShapeKind('arc')}
                    >
                      <ArcIcon size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'spiral' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'spiral'}
                      data-tip="Spiral — on a vector layer, drag out from the centre: the cursor is the outer end. Shift turns it in 45° steps"
                      aria-label="Spiral"
                      data-testid="shape-kind-spiral"
                      onClick={() => setShapeKind('spiral')}
                    >
                      <SpiralIcon size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeKind === 'grid' }}
                      role="radio"
                      aria-checked={toolState.shapeKind === 'grid'}
                      data-tip="Rectangular grid — on a vector layer, drag a box split into columns and rows (one object). Shift: square; Alt: from the centre"
                      aria-label="Rectangular grid"
                      data-testid="shape-kind-grid"
                      onClick={() => setShapeKind('grid')}
                    >
                      <Grid3x3 size={ICON_SIZE} />
                    </button>
                  </div>
                  <Show when={toolState.shapeKind === 'connector'}>
                    <select
                      class="brush-panel__select"
                      value={toolState.connectorRoute}
                      data-testid="connector-route"
                      title="How the connector runs — Straight: one line. Elbow: across and down, square out of each shape and around the shapes in the way. Curved: one smooth curve leaving each shape square to its edge"
                      aria-label="Connector route"
                      onChange={(e) => setConnectorRoute(e.currentTarget.value as 'straight' | 'elbow' | 'curved')}
                    >
                      <option value="straight">Straight</option>
                      <option value="elbow">Elbow</option>
                      <option value="curved">Curved</option>
                    </select>
                    <Show when={toolState.connectorRoute === 'elbow'}>
                      <label class="toolbar__control" data-tip="Corner radius of an elbow connector, in pixels (0 = square corners)">
                        Radius
                        <input
                          class="toolbar__value toolbar__value--edit"
                          type="number"
                          min="0"
                          max="200"
                          step="1"
                          value={toolState.connectorRadius}
                          aria-label="Elbow corner radius"
                          data-testid="connector-radius"
                          onChange={(e) => setConnectorRadius(Number(e.currentTarget.value))}
                        />
                      </label>
                    </Show>
                  </Show>
                  <Show when={toolState.shapeKind === 'pencil' || toolState.shapeKind === 'blob'}>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.pencilPressure }}
                      aria-pressed={toolState.pencilPressure}
                      data-tip="Pressure — a pen's pressure shapes the line: a Plain stroke or a blob gets thinner and wider (light is thin, hard is up to twice the size); a Brush stroke keeps the pressure for its brush. A mouse draws evenly"
                      aria-label="Pen pressure sets the width"
                      data-testid="pencil-pressure"
                      onClick={() => togglePencilPressure()}
                    >
                      <PenLine size={ICON_SIZE} />
                    </button>
                  </Show>
                  <Show when={toolState.shapeKind === 'pencil' || toolState.shapeKind === 'blob'}>
                    <label class="toolbar__control" data-tip="Smoothing — how far (screen px) the path may stray from what you drew: higher is smoother, with fewer points">
                      Smooth
                      <input
                        class="toolbar__value toolbar__value--edit"
                        type="number"
                        min={MIN_PENCIL_SMOOTH}
                        max={MAX_PENCIL_SMOOTH}
                        step="0.5"
                        value={toolState.pencilSmooth}
                        data-testid="pencil-smooth"
                        onChange={(e) => setPencilSmooth(Number(e.currentTarget.value))}
                      />
                    </label>
                  </Show>
                  <Show when={toolState.shapeKind === 'polygon' || toolState.shapeKind === 'star'}>
                    <label
                      class="toolbar__control"
                      data-tip={toolState.shapeKind === 'star' ? 'How many points the star has (3–12)' : 'How many sides the polygon has (3–12)'}
                    >
                      {toolState.shapeKind === 'star' ? 'Points' : 'Sides'}
                      <input
                        class="toolbar__value toolbar__value--edit"
                        type="number"
                        min={MIN_SIDES}
                        max={MAX_SIDES}
                        step="1"
                        value={toolState.shapeSides}
                        aria-label={toolState.shapeKind === 'star' ? 'Star points' : 'Polygon sides'}
                        onInput={(e) => setShapeSides(Number(e.currentTarget.value))}
                      />
                    </label>
                  </Show>
                  <Show when={toolState.shapeKind === 'star'}>
                    <label class="toolbar__control" data-tip="Inner radius — how deep the star's valleys are, as a percent of its tips (10–95)">
                      Inner %
                      <input
                        class="toolbar__value toolbar__value--edit"
                        type="number"
                        min={Math.round(MIN_INNER * 100)}
                        max={Math.round(MAX_INNER * 100)}
                        step="5"
                        value={Math.round(toolState.shapeInner * 100)}
                        aria-label="Star inner radius percent"
                        data-testid="shape-star-inner"
                        onInput={(e) => setShapeInner(Number(e.currentTarget.value) / 100)}
                      />
                    </label>
                  </Show>
                  <Show when={toolState.shapeKind === 'spiral'}>
                    <label class="toolbar__control" data-tip="Segments — how many quarter turns the spiral makes (2–40)">
                      Segments
                      <input class="toolbar__value toolbar__value--edit" type="number" min="2" max="40" step="1"
                        value={toolState.spiralSegments} aria-label="Spiral segments" data-testid="spiral-segments"
                        onInput={(e) => setSpiralSegments(Number(e.currentTarget.value))} />
                    </label>
                    <label class="toolbar__control" data-tip="Decay — each quarter turn's size as a percent of the one before (5–95); lower winds in faster">
                      Decay %
                      <input class="toolbar__value toolbar__value--edit" type="number" min="5" max="95" step="5"
                        value={Math.round(toolState.spiralDecay * 100)} aria-label="Spiral decay percent" data-testid="spiral-decay"
                        onInput={(e) => setSpiralDecay(Number(e.currentTarget.value) / 100)} />
                    </label>
                  </Show>
                  <Show when={toolState.shapeKind === 'grid'}>
                    <label class="toolbar__control" data-tip="Columns — how many columns the grid has (1–50)">
                      Columns
                      <input class="toolbar__value toolbar__value--edit" type="number" min="1" max="50" step="1"
                        value={toolState.gridCols} aria-label="Grid columns" data-testid="grid-cols"
                        onInput={(e) => setGridCols(Number(e.currentTarget.value))} />
                    </label>
                    <label class="toolbar__control" data-tip="Rows — how many rows the grid has (1–50)">
                      Rows
                      <input class="toolbar__value toolbar__value--edit" type="number" min="1" max="50" step="1"
                        value={toolState.gridRows} aria-label="Grid rows" data-testid="grid-rows"
                        onInput={(e) => setGridRows(Number(e.currentTarget.value))} />
                    </label>
                  </Show>
                  {/* A blob is always a filled shape: Fill does not apply. */}
                  <Show when={toolState.shapeKind !== 'blob' && !isExtraShapeKind(toolState.shapeKind)}>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.shapeFill }}
                      data-tip="Fill — fill the shape with the current colour, under the outline (a line encloses nothing, so it is unaffected)"
                      aria-label="Fill the shape"
                      onClick={() => toggleShapeFill()}
                    >
                      <PaintBucket size={ICON_SIZE} />
                    </button>
                  </Show>
                  {/* What a drag makes here — the same tool paints on a paint
                      layer and adds an editable shape on a vector layer. */}
                  <span
                    class="toolbar__label vector-target"
                    classList={{ 'vector-target--vector': activeIsVector() }}
                    data-testid="shape-target"
                    data-tip={
                      activeIsVector()
                        ? 'Vector layer: the shape is an editable vector object (double-click it with Select Shape to edit its points)'
                        : 'Paint layer: the shape is painted with the brush. Pick a vector layer (Layers ▸ the vector button) for an editable shape'
                    }
                  >
                    {activeIsVector() ? 'Vector layer' : 'Paint layer'}
                  </span>
                </div>
                <Show when={activeIsVector()}>
                  <VectorStyleBar stroke fill={toolState.shapeFill} />
                </Show>
              </Show>

              {/* Artboard tool: the selected board, presets, export. */}
              <Show when={toolState.tool === 'artboard'}>
                <ArtboardOptions />
              </Show>

              {/* Select Shape (vector layers): the selection's count, its stroke
                  (the bar restyles every selected shape) and colour actions. */}
              <Show when={canDeleteText()}>
                <div class="toolbar__group" role="group" aria-label="Selected text">
                  <button
                    class="button button--icon"
                    data-testid="text-delete"
                    data-tip="Delete the selected text (Delete / Backspace)"
                    aria-label="Delete selected text"
                    // Keep the editor's focus: a blur would commit the text first.
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => deleteSelectedText()}
                  >
                    <Trash2 size={ICON_SIZE} />
                  </button>
                </div>
              </Show>
              <Show when={toolState.tool === 'vselect'}>
                <div class="toolbar__group" role="group" aria-label="Selected shapes">
                  <span class="toolbar__label vector-target" classList={{ 'vector-target--vector': activeIsVector() }} data-testid="vselect-count">
                    {!activeIsVector()
                      ? 'Pick a vector layer'
                      : cutting()
                        ? 'Cut: click an outline · drag across shapes (Alt: straight) · Esc to finish'
                      : editingPoints()
                        ? 'Editing points'
                        : aimingGradient() && vselFillKind() === 'mesh'
                        ? 'Mesh points: drag to bend · tap to pick, then choose a colour · Esc to finish'
                        : aimingGradient() && vselFillKind() === 'freeform'
                        ? 'Colour points: drag to move · tap to pick, then choose a colour · tap the shape to add · Delete removes · Esc'
                        : aimingGradient()
                        ? 'Aiming gradient: drag on the canvas'
                        : buildingShapes()
                        ? 'Shape Builder: drag across pieces to merge · Alt to delete'
                        : vselCount()
                        ? `${vselCount()} selected`
                        : 'Click a shape'}
                  </span>
                  <Show when={toolState.vselectMode === 'distort' && activeIsVector()}>
                    <DistortOptions />
                  </Show>
                  <Show when={toolState.vselectMode === 'puppet' && activeIsVector()}>
                    <PuppetOptions />
                  </Show>
                  <Show when={activeIsVector() && toolState.vselectMode !== 'distort' && toolState.vselectMode !== 'puppet' && (toolState.vselectMode === 'repeat' || !!vectorSelectionActions()?.repeatInfo())}>
                    <RepeatOptions />
                  </Show>
                  <Show when={activeIsVector() && (toolState.vselectMode === 'livepaint' || !!vectorSelectionActions()?.livePaintInfo())}>
                    <LivePaintOptions />
                  </Show>
                  <Show when={activeIsVector() && toolState.vselectMode === 'perspective'}>
                    <PerspectiveOptions />
                  </Show>
                  <Show when={activeIsVector() && toolState.vselectMode !== 'perspective' && (toolState.vselectMode === '3d' || !!vectorSelectionActions()?.solidInfo())}>
                    <SolidOptionsBar />
                  </Show>
                  <Show when={activeIsVector() && toolState.vselectMode !== 'distort' && (toolState.vselectMode === 'blend' || !!vectorSelectionActions()?.blendInfo())}>
                    <BlendOptions />
                  </Show>
                  <Show when={vselCount() === 1}>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': editingPoints() }}
                      data-testid="vselect-points"
                      data-tip="Edit points (double-click the shape, or Enter): drag a point or handle; Alt+click a point to switch corner ⇄ smooth, Alt+click the outline to add one, Ctrl/⌘+click to delete; Esc to finish"
                      aria-label="Edit points"
                      aria-pressed={editingPoints()}
                      onClick={() => vectorSelectionActions()?.toggleNodes()}
                    >
                      <SplinePointer size={ICON_SIZE} />
                    </button>
                    <Show when={editingPoints()}>
                      <select
                        class="brush-panel__select"
                        value={toolState.penEditMode}
                        title="Tablet edit mode — keyboard-free editing of an existing path (desktop Alt/Cmd still work)"
                        aria-label="Point edit mode"
                        data-testid="vselect-point-mode"
                        onChange={(e) =>
                          setPenEditMode(e.currentTarget.value as 'normal' | 'insert' | 'delete' | 'convert')
                        }
                      >
                        <option value="normal">Edit: Move</option>
                        <option value="insert">Edit: Add pt</option>
                        <option value="delete">Edit: Delete pt</option>
                        <option value="convert">Edit: Corner⇄Smooth</option>
                      </select>
                      <Show when={selectedAnchors().length >= 2}>
                        <select
                          class="brush-panel__select"
                          value=""
                          title="Average — move the selected points to their mean position: level (one height), upright (one column), or onto one spot"
                          aria-label="Average points"
                          data-testid="vselect-average"
                          onChange={(e) => {
                            const axis = e.currentTarget.value as 'horizontal' | 'vertical' | 'both';
                            e.currentTarget.value = '';
                            if (axis) vectorSelectionActions()?.average(axis);
                          }}
                        >
                          <option value="">Average…</option>
                          <option value="horizontal">Level (horizontal)</option>
                          <option value="vertical">Upright (vertical)</option>
                          <option value="both">One spot (both)</option>
                        </select>
                      </Show>
                    </Show>
                  </Show>
                  <Show when={toolState.tool === 'vselect' && vectorSelectionActions()?.cornerRadius()}>
                    {(cr) => (
                      <label
                        class="toolbar__control"
                        data-tip="Corner radius (live corners) — rounds the selected shapes' corners, or the selected points while editing points; the points stay where they are, so you can change it or set 0 again later. Or drag the dot inside a corner while editing points"
                      >
                        Corner
                        <input
                          class="toolbar__value toolbar__value--edit"
                          type="number"
                          min="0"
                          step="1"
                          data-testid="vselect-corner"
                          placeholder={cr().value === null ? 'mixed' : ''}
                          value={cr().value === null ? '' : Math.round(cr().value! * 10) / 10}
                          onChange={(e) => {
                            const v = Number(e.currentTarget.value);
                            if (e.currentTarget.value.trim() !== '' && Number.isFinite(v) && v >= 0) vectorSelectionActions()?.setCornerRadius(v);
                          }}
                        />
                        <LockBadge feature="vector-path-ops" inline />
                      </label>
                    )}
                  </Show>
                  <Show when={activeIsVector()}>
                    <button
                      class="button button--icon has-lock"
                      classList={{ 'is-active': cutting() }}
                      data-testid="vselect-cut"
                      data-tip="Cut (C) — click a path's outline to cut it there (Scissors); drag across closed shapes to cut them into pieces (Knife; Alt+drag cuts straight). Works on the selection, or on every shape when nothing is selected. Esc to finish"
                      aria-label="Cut paths"
                      aria-pressed={cutting()}
                      onClick={() => vectorSelectionActions()?.toggleCut()}
                    >
                      <Scissors size={ICON_SIZE} />
                      <LockBadge feature="vector-path-ops" />
                    </button>
                  </Show>
                  <Show when={activeIsVector()}>
                    <button
                      class="button has-lock"
                      classList={{ 'is-active': widthing() }}
                      data-testid="vselect-width"
                      data-tip="Width (Shift+W) — drag on a plain stroke to make it wider or thinner there; drag a width point to change it, Alt+click to remove it. Works on the selection, or on every stroke when nothing is selected. Esc to finish"
                      aria-label="Width tool"
                      aria-pressed={widthing()}
                      onClick={() => vectorSelectionActions()?.toggleWidth()}
                    >
                      Width
                      <LockBadge feature="vector-path-ops" />
                    </button>
                  </Show>
                  <Show when={vselConnector()}>
                    {(c) => (
                      <>
                        <select
                          class="brush-panel__select"
                          value={c().connector!.route}
                          data-testid="vselect-connector-route"
                          title="How the selected connectors run — Straight, Elbow (around the shapes in the way) or Curved"
                          aria-label="Selected connectors' route"
                          onChange={(e) => vectorSelectionActions()?.setConnectorRoute(e.currentTarget.value as 'straight' | 'elbow' | 'curved')}
                        >
                          <option value="straight">Straight</option>
                          <option value="elbow">Elbow</option>
                          <option value="curved">Curved</option>
                        </select>
                        <Show when={c().connector!.route !== 'curved'}>
                          <label class="toolbar__control" data-tip="Line jumps: a small arc where the selected connectors cross a connector below them">
                            <input
                              type="checkbox"
                              data-testid="vselect-connector-jumps"
                              checked={!!c().connector!.jumps}
                              onChange={(e) => vectorSelectionActions()?.setConnectorJumps(e.currentTarget.checked)}
                            />
                            Jumps
                          </label>
                        </Show>
                        <label class="toolbar__control" data-tip="The connector's label: Enter to set it, empty to remove it. Drag the label to slide it along the line">
                          Label
                          <input
                            class="toolbar__value toolbar__value--edit vselect-connector-label"
                            type="text"
                            autocomplete="off"
                            spellcheck={false}
                            maxLength={200}
                            data-testid="vselect-connector-label"
                            aria-label="Connector label"
                            value={c().connector!.label?.text ?? ''}
                            onKeyDown={(e) => {
                              e.stopPropagation(); // letters are tool shortcuts on the canvas
                              if (e.key === 'Escape') {
                                e.currentTarget.value = c().connector!.label?.text ?? '';
                                e.currentTarget.blur();
                              }
                            }}
                            onChange={(e) => {
                              if (e.currentTarget.value.trim() !== (c().connector!.label?.text ?? ''))
                                vectorSelectionActions()?.setConnectorLabel(e.currentTarget.value, c().connector!.label?.size ?? LABEL_SIZE_DEFAULT);
                            }}
                          />
                        </label>
                        <Show when={c().connector!.label}>
                          {(lb) => (
                            <label class="toolbar__control" data-tip={`Label size, in pixels (${LABEL_SIZE_MIN}–${LABEL_SIZE_MAX})`}>
                              Size
                              <input
                                class="toolbar__value toolbar__value--edit"
                                type="number"
                                min={LABEL_SIZE_MIN}
                                max={LABEL_SIZE_MAX}
                                step="1"
                                value={Math.round(lb().size * 10) / 10}
                                aria-label="Connector label size"
                                data-testid="vselect-connector-label-size"
                                onChange={(e) => {
                                  const n = Number(e.currentTarget.value);
                                  if (Number.isFinite(n) && n > 0) vectorSelectionActions()?.setConnectorLabel(lb().text, n);
                                }}
                              />
                            </label>
                          )}
                        </Show>
                        <Show when={c().connector!.route === 'elbow'}>
                          <label class="toolbar__control" data-tip="Corner radius of the selected elbow connectors, in pixels (0 = square)">
                            Radius
                            <input
                              class="toolbar__value toolbar__value--edit"
                              type="number"
                              min="0"
                              max="200"
                              step="1"
                              value={c().connector!.radius ?? 0}
                              aria-label="Selected connectors' corner radius"
                              data-testid="vselect-connector-radius"
                              onChange={(e) => vectorSelectionActions()?.setConnectorRoute('elbow', Math.min(200, Math.max(0, Number(e.currentTarget.value) || 0)))}
                            />
                          </label>
                        </Show>
                      </>
                    )}
                  </Show>
                  <Show when={vselCount() > 0}>
                    <select
                      class="brush-panel__select"
                      value=""
                      title="Width profile — give the selected plain strokes a ready-made width (Uniform resets it)"
                      aria-label="Width profile"
                      data-testid="vselect-width-profile"
                      onChange={(e) => {
                        const p = e.currentTarget.value as WidthProfile;
                        e.currentTarget.value = '';
                        if (p) vectorSelectionActions()?.applyWidthProfile(p);
                      }}
                    >
                      <option value="">Profile…</option>
                      <For each={Object.entries(WIDTH_PROFILES)}>{([id, p]) => <option value={id}>{p.label}</option>}</For>
                    </select>
                  </Show>
                  <Show when={vselCount() > 0}>
                    <button
                      class="button"
                      data-testid="vselect-recolor"
                      data-tip="Recolour — stroke in the foreground colour; a filled shape's fill in the Fill FG / BG swatch"
                      onClick={() => vectorSelectionActions()?.recolor()}
                    >
                      Recolour
                    </button>
                    <button
                      class="button button--icon"
                      data-testid="vselect-fill"
                      data-tip="Fill on / off for the selection (a new fill takes the Fill FG / BG swatch)"
                      aria-label="Fill on or off"
                      onClick={() => vectorSelectionActions()?.toggleFill()}
                    >
                      <PaintBucket size={ICON_SIZE} />
                    </button>
                    <select
                      class="brush-panel__select"
                      data-testid="vselect-fill-kind"
                      aria-label="Fill"
                      title="Fill — none, a solid colour, a gradient (a new gradient runs foreground → background across the shape), a freeform gradient (colour points that blend), a gradient mesh (a bendable grid of colours), or a pattern tiled across the shape"
                      value={vselFillKind()}
                      onChange={(e) => vectorSelectionActions()?.setFillKind(e.currentTarget.value as FillKind)}
                    >
                      <option value="none">Fill: None</option>
                      <option value="solid">Fill: Solid</option>
                      <option value="linear">Fill: Linear</option>
                      <option value="radial">Fill: Radial</option>
                      <option value="freeform">Fill: Freeform</option>
                      <option value="mesh">Fill: Mesh</option>
                      <option value="pattern">Fill: Pattern</option>
                    </select>
                    <Show when={vselFillKind() === 'pattern'}>
                      <PatternFillControls testPrefix="vselect-fill" />
                    </Show>
                    <Show when={vselFillKind() === 'freeform' || vselFillKind() === 'mesh'}>
                      <FieldFillControls testPrefix="vselect-fill" />
                    </Show>
                    <Show when={vselCount() === 1 && (vselFillKind() === 'linear' || vselFillKind() === 'radial')}>
                      <button
                        class="button button--icon"
                        classList={{ 'is-active': aimingGradient() }}
                        data-testid="vselect-gradient"
                        data-tip="Aim the gradient: drag on the canvas from where it starts to where it ends, or drag its ends (circle = start, square = end); Shift snaps to 45°; Esc or a click to finish"
                        aria-label="Aim gradient"
                        aria-pressed={aimingGradient()}
                        onClick={() => vectorSelectionActions()?.toggleGradient()}
                      >
                        <Blend size={ICON_SIZE} />
                      </button>
                      <button
                        class="button"
                        data-testid="vselect-gradient-colors"
                        data-tip="Gradient colours — edit the stops, midpoints and presets in the Colour panel"
                        onClick={() => revealColorPanel()}
                      >
                        Colours…
                      </button>
                    </Show>
                    <Show when={vselCount() > 1}>
                      <div class="toolbar__seg" role="group" aria-label="Pathfinder">
                        <button class="button button--icon has-lock" data-testid="vselect-unite" data-tip="Unite — merge the selected shapes into one (takes the front shape's style)" aria-label="Unite" onClick={() => vectorSelectionActions()?.pathfinder('union')}>
                          <SquaresUnite size={ICON_SIZE} />
                        <LockBadge feature="vector-pathfinder" /></button>
                        <button class="button button--icon has-lock" data-testid="vselect-minus-front" data-tip="Minus Front — cut the shapes in front out of the backmost one" aria-label="Minus front" onClick={() => vectorSelectionActions()?.pathfinder('subtract')}>
                          <SquaresSubtract size={ICON_SIZE} />
                        <LockBadge feature="vector-pathfinder" /></button>
                        <button class="button button--icon has-lock" data-testid="vselect-intersect" data-tip="Intersect — keep only where all the selected shapes overlap" aria-label="Intersect" onClick={() => vectorSelectionActions()?.pathfinder('intersect')}>
                          <SquaresIntersect size={ICON_SIZE} />
                        <LockBadge feature="vector-pathfinder" /></button>
                        <button class="button button--icon has-lock" data-testid="vselect-exclude" data-tip="Exclude — keep where an odd number of shapes overlap (the overlaps become holes)" aria-label="Exclude" onClick={() => vectorSelectionActions()?.pathfinder('exclude')}>
                          <SquaresExclude size={ICON_SIZE} />
                        <LockBadge feature="vector-pathfinder" /></button>
                        <button
                          class="button button--icon"
                          classList={{ 'is-active': buildingShapes(), 'has-lock': true }}
                          data-testid="vselect-shape-builder"
                          data-tip="Shape Builder (Shift+M) — drag across the pieces the shapes make to merge them into one; Alt+drag or Alt+click deletes pieces; Esc to finish"
                          aria-label="Shape Builder"
                          aria-pressed={buildingShapes()}
                          onClick={() => vectorSelectionActions()?.toggleShapeBuilder()}
                        >
                          <ShapesIcon size={ICON_SIZE} />
                        <LockBadge feature="vector-pathfinder" /></button>
                        <button class="button button--icon has-lock" data-testid="vselect-divide" data-tip="Divide — split the shapes into every piece their outlines make (each keeps the colour of the shape on top of it)" aria-label="Divide" onClick={() => vectorSelectionActions()?.pathfinder('divide')}>
                          <Grid2x2 size={ICON_SIZE} />
                        <LockBadge feature="vector-pathfinder" /></button>
                      </div>
                    </Show>
                    <button
                      class="button"
                      data-testid="vselect-path-menu"
                      data-tip="Path operations for the selected shapes — Simplify…, Round Corners…, Join, Offset Path…, Outline Stroke"
                      aria-haspopup="menu"
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setShapeMenuAt({ x: r.left, y: r.bottom + 4 });
                      }}
                    >
                      Path ▾
                    </button>
                    <div class="toolbar__seg" role="group" aria-label="Arrange">
                      <button class="button button--icon" data-testid="vselect-front" data-tip="Bring to front" aria-label="Bring to front" onClick={() => vectorSelectionActions()?.arrange('front')}>
                        <BringToFront size={ICON_SIZE} />
                      </button>
                      <button class="button button--icon" data-testid="vselect-forward" data-tip="Bring forward (one step)" aria-label="Bring forward" onClick={() => vectorSelectionActions()?.arrange('forward')}>
                        <MoveUp size={ICON_SIZE} />
                      </button>
                      <button class="button button--icon" data-testid="vselect-backward" data-tip="Send backward (one step)" aria-label="Send backward" onClick={() => vectorSelectionActions()?.arrange('backward')}>
                        <MoveDown size={ICON_SIZE} />
                      </button>
                      <button class="button button--icon" data-testid="vselect-back" data-tip="Send to back" aria-label="Send to back" onClick={() => vectorSelectionActions()?.arrange('back')}>
                        <SendToBack size={ICON_SIZE} />
                      </button>
                    </div>
                    <button
                      class="button button--icon"
                      data-testid="vselect-delete"
                      data-tip="Delete the selected shapes (Delete / Backspace)"
                      aria-label="Delete selected shapes"
                      onClick={() => vectorSelectionActions()?.remove()}
                    >
                      <Trash2 size={ICON_SIZE} />
                    </button>
                  </Show>
                </div>
                <Show when={vselCount() > 0}>
                  <VectorStyleBar stroke fill />
                </Show>
              </Show>

              {/* Panel (manga) options. The grid presets used to live in the Layers
                  panel header, where they had nothing to do with layers and crowded
                  out the controls that did (artist feedback round 11). Here they show
                  only while the Panel tool is picked, so they cost nothing the rest of
                  the time — and they sit beside the drag-to-draw half of the same
                  tool. `createPanelGrid` is unchanged (docs/manga-spec.md P6). */}
              <Show when={toolState.tool === 'panel'}>
                <div class="toolbar__group" role="group" aria-label="Panel layout">
                  <span class="toolbar__label">Grid</span>
                  <div class="toolbar__seg">
                    <For each={PANEL_LAYOUTS}>
                      {(l) => (
                        <button
                          class="button button--icon toolbar__panel-grid"
                          data-tip={l.tip}
                          aria-label={l.tip}
                          onClick={() => createPanelGrid(l.rows, l.cols)}
                        >
                          {l.rows}×{l.cols}
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </Show>

              <Show when={toolState.tool === 'pen'}>
                <div class="toolbar__group" role="group" aria-label="Pen options">
                  {/* Photoshop's Shape / Path / Pixels (round 21): what a finished path
                      becomes. Same dropdown as theirs, so the vocabulary carries over. */}
                  <select
                    class="brush-panel__select"
                    value={toolState.penOutput}
                    title="What a finished path becomes — Shape: an editable path layer drawn with the brush (and fill). Path: an editable path with no stroke, for Make Selection / Fill / Stroke Path. Pixels: painted straight onto the active layer"
                    aria-label="Pen output"
                    onChange={(e) => setPenOutput(e.currentTarget.value as PenOutput)}
                  >
                    <option value="shape">Shape</option>
                    <option value="path">Path</option>
                    <option value="pixels">Pixels</option>
                  </select>
                  {/* Pen vs Curvature is a mutually-exclusive mode — render as a joined
                      segmented control so the always-on selection reads as "one of two
                      modes", not a stuck toggle. */}
                  <div class="toolbar__seg" role="radiogroup" aria-label="Pen mode">
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.penMode === 'pen' }}
                      role="radio"
                      aria-checked={toolState.penMode === 'pen'}
                      data-tip="Pen — place anchor points (click = corner, click-drag = curve)"
                      aria-label="Pen mode"
                      onClick={() => setPenMode('pen')}
                    >
                      <Waypoints size={ICON_SIZE} />
                    </button>
                    <button
                      class="button button--icon"
                      classList={{ 'is-active': toolState.penMode === 'curvature' }}
                      role="radio"
                      aria-checked={toolState.penMode === 'curvature'}
                      data-tip="Curvature — tap through points and a smooth curve is fitted through them; tap the first point to close, double-tap or Enter to finish open"
                      aria-label="Curvature mode"
                      onClick={() => setPenMode('curvature')}
                    >
                      <Spline size={ICON_SIZE} />
                    </button>
                  </div>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': toolState.penConstrain }}
                    data-tip="Clock method — constrain handles to 45°, keyboard-free (the stand-in for Shift; also: hold a second finger while dragging)"
                    aria-label="Constrain handles to 45°"
                    onClick={() => togglePenConstrain()}
                  >
                    <Triangle size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': toolState.penFill }}
                    data-tip="Fill — fill the closed path with the current colour (implies closing the shape; the fill sits under the stroke)"
                    aria-label="Fill closed path"
                    onClick={() => togglePenFill()}
                  >
                    <PaintBucket size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': toolState.penSnap }}
                    data-tip="Snap — pull new anchors to the grid, the H/V axes, and nearby existing points"
                    aria-label="Snap anchors to grid/guides"
                    onClick={() => togglePenSnap()}
                  >
                    <Magnet size={ICON_SIZE} />
                  </button>
                  <select
                    class="brush-panel__select"
                    value={toolState.penEditMode}
                    title="Tablet edit mode — keyboard-free editing of an existing path (desktop Alt/Cmd still work)"
                    aria-label="Pen edit mode"
                    onChange={(e) =>
                      setPenEditMode(e.currentTarget.value as 'normal' | 'insert' | 'delete' | 'convert')
                    }
                  >
                    <option value="normal">Edit: Move</option>
                    <option value="insert">Edit: Add pt</option>
                    <option value="delete">Edit: Delete pt</option>
                    <option value="convert">Edit: Corner⇄Smooth</option>
                  </select>
                  <button
                    class="button"
                    data-tip="Path operations — Make Selection, Fill Path, Stroke Path, Create Vector Mask, Free Transform, Delete (also: right-click the canvas)"
                    aria-label="Path operations"
                    aria-haspopup="menu"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setPathMenuAt({ x: r.left, y: r.bottom + 4 });
                    }}
                  >
                    Path ▾
                  </button>
                </div>
                <VectorStyleBar
                  stroke={toolState.penOutput === 'shape'}
                  fill={toolState.penFill && toolState.penOutput !== 'path'}
                />
              </Show>

              <Show when={toolState.tool === 'liquify'}>
                <div class="toolbar__group" role="group" aria-label="Liquify">
                  <select
                    class="brush-panel__select"
                    value={toolState.liquifyMode}
                    onChange={(e) => setLiquifyMode(e.currentTarget.value as LiquifyMode)}
                  >
                    <option value="push">Push</option>
                    <option value="twirl-left">Twirl Left</option>
                    <option value="twirl-right">Twirl Right</option>
                    <option value="pinch">Pinch</option>
                    <option value="expand">Expand</option>
                    <option value="reconstruct">Reconstruct</option>
                  </select>
                  <label class="toolbar__control" data-tip="Liquify strength">
                    Strength
                    <input
                      type="range"
                      min="1"
                      max="100"
                      value={Math.round(toolState.liquifyStrength * 100)}
                      onInput={(e) => setLiquifyStrength(Number(e.currentTarget.value) / 100)}
                    />
                    <span class="toolbar__value">{Math.round(toolState.liquifyStrength * 100)}</span>
                  </label>
                </div>
              </Show>

              <Show when={toolState.tool === 'smudge'}>
                <div class="toolbar__group" role="group" aria-label="Smudge">
                  <label class="toolbar__control" data-tip="Smudge strength">
                    Strength
                    <input
                      type="range"
                      min="1"
                      max="100"
                      value={Math.round(toolState.smudgeStrength * 100)}
                      onInput={(e) => setSmudgeStrength(Number(e.currentTarget.value) / 100)}
                    />
                    <span class="toolbar__value">{Math.round(toolState.smudgeStrength * 100)}</span>
                  </label>
                </div>
              </Show>

              {/* Mixer brush (Photoshop's Mixer Brush options): the TOOL's paint
                  settings, applied over whichever brush is loaded. */}
              <Show when={toolState.tool === 'mixer'}>
                <div class="toolbar__group" role="group" aria-label="Mixer brush">
                  {/* Photoshop's Wet/Load/Mix combinations (round 20). It only sets
                      the three sliders below; move one and the menu reads Custom. */}
                  <select
                    class="brush-panel__select toolbar__fill-select"
                    aria-label="Mixer preset"
                    data-tip="Mixer preset — Photoshop's Dry / Moist / Wet / Very Wet combinations of Wet, Load and Mix"
                    value={mixerPresetId(toolState.mixerWet, toolState.mixerLoad, toolState.mixerMix)}
                    onChange={(e) => {
                      const p = MIXER_PRESETS.find((q) => q.id === e.currentTarget.value);
                      if (!p) return;
                      setMixerWet(p.wet);
                      setMixerLoad(p.load);
                      setMixerMix(p.mix);
                    }}
                  >
                    <option value="custom">Custom</option>
                    <For each={MIXER_PRESET_GROUPS}>
                      {(g) => (
                        <optgroup label={g.label}>
                          <For each={g.presets}>{(p) => <option value={p.id}>{p.label}</option>}</For>
                        </optgroup>
                      )}
                    </For>
                  </select>
                  <label class="toolbar__control" data-tip="Wet — how much of the canvas colour the brush picks up and drags (0 = none)">
                    Wet
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={Math.round(toolState.mixerWet * 100)}
                      onInput={(e) => setMixerWet(Number(e.currentTarget.value) / 100)}
                    />
                    <span class="toolbar__value">{Math.round(toolState.mixerWet * 100)}</span>
                  </label>
                  <label class="toolbar__control" data-tip="Load — how much paint is on the brush; it runs out along the stroke">
                    Load
                    <input
                      type="range"
                      min="1"
                      max="100"
                      value={Math.round(toolState.mixerLoad * 100)}
                      onInput={(e) => setMixerLoad(Number(e.currentTarget.value) / 100)}
                    />
                    <span class="toolbar__value">{Math.round(toolState.mixerLoad * 100)}</span>
                  </label>
                  <label class="toolbar__control" data-tip="Mix — canvas colour vs brush colour in what goes down (100 = all canvas)">
                    Mix
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={Math.round(toolState.mixerMix * 100)}
                      onInput={(e) => setMixerMix(Number(e.currentTarget.value) / 100)}
                    />
                    <span class="toolbar__value">{Math.round(toolState.mixerMix * 100)}</span>
                  </label>
                  {/* What the brush is loaded with (round 20): the Alt-click patch, or
                      the flat colour. Pressing it arms "tap the canvas to load" —
                      the Alt-click for a tablet with no keyboard. */}
                  <button
                    class="button button--icon toolbar__mixer-load"
                    classList={{ 'is-active': toolState.mixerSampleArmed }}
                    aria-pressed={toolState.mixerSampleArmed}
                    data-tip={
                      toolState.mixerPatch
                        ? 'Brush loaded with a patch from the canvas. Press, then tap the canvas (or Alt-click) to load another; pick a colour or Clean to unload'
                        : 'Load from canvas — press, then tap the canvas (or Alt-click) to load the brush with the whole area under it, not one colour'
                    }
                    aria-label="Load the brush from the canvas"
                    onClick={() => setMixerSampleArmed(!toolState.mixerSampleArmed)}
                  >
                    <span
                      class="toolbar__mixer-swatch"
                      style={
                        toolState.mixerPatch
                          ? { 'background-image': `url(${toolState.mixerPatch})` }
                          : { 'background-color': currentHex() }
                      }
                    />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': toolState.mixerKeep }}
                    aria-pressed={toolState.mixerKeep}
                    data-tip="Keep colour — the brush holds the colour it picked up from one stroke to the next (a new colour, or Clean, loads fresh paint). Off = clean, freshly loaded every stroke (Photoshop's Load the brush after each stroke), from the loaded patch if there is one"
                    aria-label="Keep picked-up colour between strokes"
                    onClick={() => setMixerKeep(!toolState.mixerKeep)}
                  >
                    <Pin size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Clean — the next stroke starts with fresh paint"
                    aria-label="Clean the mixer brush"
                    onClick={() => cleanMixerBrush()}
                  >
                    <BrushCleaning size={ICON_SIZE} />
                  </button>
                </div>
              </Show>

              {/* Canvas-resize session (v0.173.0): drag the edges on the canvas, read
                  the pending size here, apply or cancel. Shown for every tool — it is a
                  document operation, not a tool. */}
              <Show when={canvasResizeState.active}>
                <div class="toolbar__group" role="group" aria-label="Resize canvas">
                  <span class="toolbar__control" data-tip="Drag the handles on the canvas to expand or contract it">
                    Canvas
                    <span class="toolbar__value">
                      {Math.round(canvasResizeState.rect.width)} × {Math.round(canvasResizeState.rect.height)}
                    </span>
                  </span>
                  {/* The extension colour has to be reachable HERE, not only in the
                      dialog the session was started from — otherwise the only way to
                      change it is to cancel the drag and start again. */}
                  <select
                    class="brush-panel__select toolbar__fill-select"
                    aria-label="Colour for the newly exposed canvas area"
                    data-tip="What fills the area a grown canvas exposes (bottom layer only)"
                    value={canvasResizeState.extendColor}
                    onChange={(e) => setCanvasExtendColor(e.currentTarget.value as CanvasExtendColor)}
                  >
                    <For each={CANVAS_EXTEND_CHOICES}>{(c) => <option value={c.id}>{c.label}</option>}</For>
                  </select>
                  <button
                    class="button button--icon"
                    data-tip="Apply the new canvas size (Enter)"
                    aria-label="Apply canvas resize"
                    onClick={() => applyCanvasResize()}
                  >
                    <Check size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Cancel — leave the canvas as it was (Esc)"
                    aria-label="Cancel canvas resize"
                    onClick={() => cancelCanvasResize()}
                  >
                    <X size={ICON_SIZE} />
                  </button>
                </div>
              </Show>

              {/* Pro workspace: typed X / Y / W / H / angle for the live box, in
                  the bar as in Krita and Illustrator (pro-workspace-spec ph. 2). */}
              <Show when={toolState.tool === 'move' && workspaceAdds('optionsTransform')}>
                <TransformFieldsBar />
              </Show>
              <Show when={toolState.tool === 'move'}>
                <div class="toolbar__group" role="group" aria-label="Transform">
                  <button
                    class="button button--icon"
                    data-tip="Flip horizontal — mirror the layer or selection left/right"
                    aria-label="Flip horizontal"
                    onClick={() => transformFlip('x')}
                  >
                    <FlipHorizontal size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Flip vertical — mirror the layer or selection up/down"
                    aria-label="Flip vertical"
                    onClick={() => transformFlip('y')}
                  >
                    <FlipVertical size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Rotate left 15°"
                    aria-label="Rotate left"
                    onClick={() => transformRotate((-15 * Math.PI) / 180)}
                  >
                    <RotateCcw size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Rotate right 15°"
                    aria-label="Rotate right"
                    onClick={() => transformRotate((15 * Math.PI) / 180)}
                  >
                    <RotateCw size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Scale down"
                    aria-label="Scale down"
                    onClick={() => transformScale(1 / 1.1)}
                  >
                    <ZoomOut size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Scale up"
                    aria-label="Scale up"
                    onClick={() => transformScale(1.1)}
                  >
                    <ZoomIn size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': toolState.transformUniform }}
                    data-tip="Uniform — side handles keep the aspect ratio (Shift inverts it)"
                    aria-label="Uniform scale"
                    aria-pressed={toolState.transformUniform}
                    onClick={() => toggleTransformUniform()}
                  >
                    <Proportions size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': toolState.transformFromCenter }}
                    data-tip="From centre — handles scale about the box centre (Alt inverts it)"
                    aria-label="Scale from centre"
                    aria-pressed={toolState.transformFromCenter}
                    onClick={() => toggleTransformFromCenter()}
                  >
                    <DotSquare size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': documentState.distortMode }}
                    data-tip="Distort — drag the 4 corners freely (perspective)"
                    aria-label="Distort"
                    aria-pressed={documentState.distortMode}
                    disabled={!documentState.transformPending}
                    onClick={() => setDistortMode(true)}
                  >
                    <Frame size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': documentState.warpMode }}
                    data-tip="Warp — bend the content with a mesh"
                    aria-label="Warp"
                    aria-pressed={documentState.warpMode}
                    disabled={!documentState.transformPending}
                    onClick={() => setWarpMode(true)}
                  >
                    <Grid3x3 size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Apply transform (Enter)"
                    aria-label="Apply transform"
                    disabled={!documentState.transformPending}
                    onClick={() => transformApply()}
                  >
                    <Check size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Cancel transform (Esc)"
                    aria-label="Cancel transform"
                    disabled={!documentState.transformPending}
                    onClick={() => transformCancel()}
                  >
                    <X size={ICON_SIZE} />
                  </button>
                </div>
              </Show>

              {/* Boolean mode every selection tool commits with. Shift/Alt still
                  override it per-gesture; these buttons exist because a pen-only
                  tablet has no modifiers to hold (artist feedback round 10). */}
              <Show when={isSelectTool(toolState.tool)}>
                <div class="toolbar__group" role="group" aria-label="Selection mode">
                  <For each={SELECT_MODES}>
                    {(m) => (
                      <button
                        class="button button--icon"
                        classList={{ 'is-active': toolState.selectMode === m.id }}
                        data-tip={m.tip}
                        aria-label={m.label}
                        aria-pressed={toolState.selectMode === m.id}
                        onClick={() => setSelectMode(m.id)}
                      >
                        {m.icon()}
                      </button>
                    )}
                  </For>
                </div>
              </Show>

              {/* Photoshop's Anti-alias checkbox (round 35): a soft edge on curved
                  and freehand selections. Not offered for the rectangle — its edges
                  are axis-aligned, so there is nothing to smooth. */}
              <Show
                when={
                  toolState.tool === 'select-ellipse' ||
                  toolState.tool === 'select-lasso' ||
                  toolState.tool === 'select-poly'
                }
              >
                <label
                  class="toolbar__control"
                  data-tip="Anti-alias — smooth the curved edge with partly selected pixels. Off gives a hard, stair-stepped edge"
                >
                  <input
                    type="checkbox"
                    checked={toolState.selectAntiAlias}
                    aria-label="Anti-alias selection edge"
                    onChange={(e) => toggleSelectAntiAlias(e.currentTarget.checked)}
                  />
                  Anti-alias
                </label>
              </Show>

              <Show when={toolState.tool === 'select-wand'}>
                <label class="toolbar__control" data-tip="Magic-wand colour tolerance">
                  Tolerance
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={Math.round(toolState.selectTolerance * 100)}
                    onInput={(e) => setSelectTolerance(Number(e.currentTarget.value) / 100)}
                  />
                  <span class="toolbar__value">{Math.round(toolState.selectTolerance * 100)}</span>
                </label>
                <button
                  class="button button--icon"
                  classList={{ 'is-active': toolState.selectContiguous }}
                  data-tip={
                    toolState.selectContiguous
                      ? 'Contiguous — only the connected region (tap to select all matching pixels)'
                      : 'Global — every matching pixel (tap for connected region only)'
                  }
                  aria-label="Toggle contiguous"
                  aria-pressed={toolState.selectContiguous}
                  onClick={() => toggleSelectContiguous()}
                >
                  {toolState.selectContiguous ? <Workflow size={ICON_SIZE} /> : <Grid2x2 size={ICON_SIZE} />}
                </button>
                {/* Photoshop's "Sample All Layers": match what you see, not just the
                    active layer (v0.194.0). */}
                <button
                  class="button button--icon"
                  classList={{ 'is-active': toolState.selectSampleAll }}
                  data-tip={
                    toolState.selectSampleAll
                      ? 'Sample all layers — matching the visible picture (tap for the active layer only)'
                      : 'Active layer only (tap to sample all layers, as you see them)'
                  }
                  aria-label="Sample all layers"
                  aria-pressed={toolState.selectSampleAll}
                  onClick={() => toggleSelectSampleAll()}
                >
                  <Layers size={ICON_SIZE} />
                </button>
              </Show>

              {/* Gradient — the shape as a labeled dropdown (the old three bare icons
                  "blended into" the brush strip, round 25), Reverse, and Options, which
                  brings up the Colour panel where the stops and presets live. */}
              <Show when={toolState.tool === 'gradient'}>
                <div class="toolbar__group" role="group" aria-label="Gradient">
                  {/* A full row of the rail, truncating rather than overhanging the
                      canvas (the toolbar__fill-select rule; v0.171.3's trap). */}
                  {/* Photoshop's Classic | Live: paint into the layer, or make an
                      editable Gradient fill layer. */}
                  <select
                    class="brush-panel__select toolbar__fill-select"
                    value={toolState.gradientOutput}
                    title="Pixels: paint the gradient into the layer. Fill layer: make a Gradient fill layer whose ends, stops and shape stay editable"
                    aria-label="Gradient output"
                    onChange={(e) => setGradientOutput(e.currentTarget.value as GradientOutput)}
                  >
                    <option value="pixels">Pixels</option>
                    <option value="fill">Fill layer</option>
                  </select>
                  <select
                    class="brush-panel__select toolbar__fill-select"
                    value={gradientTarget().shape}
                    title="Gradient shape — Linear, Radial, Angle, Reflected or Diamond (edits the selected Gradient fill layer, if any)"
                    aria-label="Gradient shape"
                    onChange={(e) => gradientTarget().setShape(e.currentTarget.value as GradientShape)}
                  >
                    <For each={GRADIENT_SHAPES}>
                      {(shape) => <option value={shape}>{GRADIENT_SHAPE_LABELS[shape]}</option>}
                    </For>
                  </select>
                  <button
                    class="button button--icon"
                    classList={{ 'is-active': gradientTarget().reverse }}
                    data-tip="Reverse — paint the gradient the other way round"
                    aria-label="Reverse the gradient"
                    aria-pressed={gradientTarget().reverse}
                    onClick={() => gradientTarget().toggleReverse()}
                  >
                    <ArrowLeftRight size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Gradient options — stops, colours and presets, in the Colour panel"
                    aria-label="Gradient options"
                    onClick={() => revealColorPanel()}
                  >
                    <SlidersHorizontal size={ICON_SIZE} />
                  </button>
                </div>
              </Show>

              <Show when={toolState.tool === 'eyedropper'}>
                <label class="toolbar__control" data-tip="Pick one pixel, or the average of a square around it (steadier on textured paper)">
                  Sample
                  <select
                    value={String(toolState.eyedropperSample)}
                    onChange={(e) => setEyedropperSample(Number(e.currentTarget.value) as EyedropperSample)}
                    aria-label="Eyedropper sample size"
                  >
                    <option value="1">Point</option>
                    <option value="3">3×3 average</option>
                    <option value="5">5×5 average</option>
                    <option value="11">11×11 average</option>
                  </select>
                </label>
              </Show>

              <Show when={toolState.tool === 'fill'}>
                <label
                  class="toolbar__control"
                  data-tip="Bucket fills the area you tap. Lasso Fill fills a shape you draw; Lasso Erase erases inside it. One undo each."
                >
                  Method
                  <select
                    value={toolState.fillMethod}
                    onChange={(e) => setFillMethod(e.currentTarget.value as FillMethod)}
                    aria-label="Fill method"
                  >
                    <option value="bucket">Bucket</option>
                    <option value="lasso">Lasso Fill</option>
                    <option value="lasso-erase">Lasso Erase</option>
                  </select>
                </label>
                <Show when={toolState.fillMethod !== 'bucket'}>
                  <label class="toolbar__control" data-tip="How strongly the shape fills (or erases)">
                    Opacity
                    <input
                      type="range"
                      min="1"
                      max="100"
                      value={Math.round(toolState.lassoOpacity * 100)}
                      onInput={(e) => setLassoOpacity(Number(e.currentTarget.value) / 100)}
                      aria-label="Lasso opacity"
                    />
                    <span class="toolbar__value">{Math.round(toolState.lassoOpacity * 100)}%</span>
                  </label>
                  <label class="toolbar__control" data-tip="Smooth the shape's edge. Off: a hard pixel edge, for flats and pixel art.">
                    <input
                      type="checkbox"
                      checked={toolState.lassoAntialias}
                      onChange={(e) => toggleLassoAntialias(e.currentTarget.checked)}
                    />
                    Anti-alias
                  </label>
                </Show>
                <Show when={toolState.fillMethod === 'bucket'}>
                  <label class="toolbar__control" data-tip="Fill tolerance">
                    Tolerance
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={Math.round(toolState.fillTolerance * 100)}
                      onInput={(e) => setFillTolerance(Number(e.currentTarget.value) / 100)}
                    />
                    <span class="toolbar__value">{Math.round(toolState.fillTolerance * 100)}</span>
                  </label>
                  <label
                    class="toolbar__control"
                    data-tip="Close gaps: openings up to this size in the lines count as closed, so the fill does not leak out of a shape that is not quite shut (0 = off). Also applies to ColorDrop."
                  >
                    Close gaps
                    <input
                      type="range"
                      min="0"
                      max={MAX_CLOSE_GAP}
                      value={toolState.fillCloseGap}
                      onInput={(e) => setFillCloseGap(Number(e.currentTarget.value))}
                      aria-label="Close gaps"
                    />
                    <span class="toolbar__value">{toolState.fillCloseGap > 0 ? `${toolState.fillCloseGap}px` : 'Off'}</span>
                  </label>
                  <label class="toolbar__control" data-tip="Fill with a screentone layer instead of colour">
                    <input
                      type="checkbox"
                      checked={toolState.fillTone}
                      onChange={(e) => toggleFillTone(e.currentTarget.checked)}
                    />
                    Tone
                  </label>
                  <label class="toolbar__control" data-tip="Flood a watercolour wash that spreads from where you tap, then blooms and dries">
                    <input
                      type="checkbox"
                      checked={toolState.fillWash}
                      onChange={(e) => toggleFillWash(e.currentTarget.checked)}
                    />
                    Wash
                  </label>
                  <Show when={toolState.fillWash}>
                    {(() => {
                      const slider = (key: 'water' | 'pigment' | 'grade' | 'soft' | 'speed', label: string, tip: string) => (
                        <label class="toolbar__control" data-tip={tip}>
                          {label}
                          <input
                            type="range"
                            min="0"
                            max="100"
                            aria-label={`Wash ${label.toLowerCase()}`}
                            value={Math.round(toolState.wash[key] * 100)}
                            onInput={(e) => setWash({ [key]: Number(e.currentTarget.value) / 100 })}
                          />
                          <span class="toolbar__value">{Math.round(toolState.wash[key] * 100)}</span>
                        </label>
                      );
                      return (
                        <>
                          <label class="toolbar__control" data-tip="Wet the area with clear water, then paint into it wet-in-wet: colour blooms across the wet area and stops at its edge">
                            <input
                              type="checkbox"
                              checked={toolState.wash.waterOnly}
                              onChange={(e) => setWash({ waterOnly: e.currentTarget.checked })}
                            />
                            Water only
                          </label>
                          {slider('water', 'Water', 'How wet the wash is: wetter spreads and blooms more')}
                          <Show when={!toolState.wash.waterOnly}>
                            {slider('pigment', 'Pigment', 'How strong the colour is at the tap')}
                            {slider('grade', 'Graded', 'Fade the wash out towards the far side of the area (a graded wash)')}
                          </Show>
                          {slider('soft', 'Soft', 'Feather the wash inside the edge of the area')}
                          {slider('speed', 'Speed', 'How fast the wash spreads')}
                          <label class="toolbar__control" data-tip="Find the area in everything you can see (line art on another layer), not only this layer">
                            <input
                              type="checkbox"
                              checked={toolState.wash.sampleAll}
                              onChange={(e) => setWash({ sampleAll: e.currentTarget.checked })}
                            />
                            All layers
                          </label>
                        </>
                      );
                    })()}
                  </Show>
                </Show>
              </Show>

              <Show when={isSelectTool(toolState.tool) || selectionState.active}>
                <div class="toolbar__group" role="group" aria-label="Selection">
                  <button
                    class="button button--icon"
                    data-tip="Select all (Ctrl+A)"
                    aria-label="Select all"
                    onClick={() => selectAll()}
                  >
                    <BoxSelect size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Invert selection (Ctrl+Shift+I)"
                    aria-label="Invert selection"
                    disabled={!selectionState.active}
                    onClick={() => invertSelection()}
                  >
                    <Contrast size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip={`Expand selection by ${selectionState.refineAmount}px`}
                    aria-label="Expand selection"
                    disabled={!selectionState.active}
                    onClick={() => expandSelection()}
                  >
                    <Expand size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip={`Contract selection by ${selectionState.refineAmount}px`}
                    aria-label="Contract selection"
                    disabled={!selectionState.active}
                    onClick={() => contractSelection()}
                  >
                    <Shrink size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip={`Smooth selection by ${selectionState.refineAmount}px`}
                    aria-label="Smooth selection"
                    disabled={!selectionState.active}
                    onClick={() => smoothSelectionByAmount()}
                  >
                    <Waves size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Deselect (Ctrl+D)"
                    aria-label="Deselect"
                    disabled={!selectionState.active}
                    onClick={() => clearSelection()}
                  >
                    <X size={ICON_SIZE} />
                  </button>
                  {/* Photoshop's Select › Save / Load Selection (v0.194.0): named
                      selections kept with the document. */}
                  <button
                    class="button button--icon"
                    data-tip="Save selection — keep it under a name, with this document"
                    aria-label="Save selection"
                    disabled={!selectionState.active}
                    onClick={async () => {
                      const name = await askText({
                        title: 'Save selection as',
                        initial: `Selection ${selectionState.saved.length + 1}`,
                        confirmLabel: 'Save',
                      });
                      if (!name) return;
                      const r = saveSelection(name);
                      if (r === 'too-detailed') flashNotice('That selection is too detailed to save');
                      else if (r === 'ok') flashNotice(`Saved “${name}”`);
                    }}
                  >
                    <BookmarkPlus size={ICON_SIZE} />
                  </button>
                  <button
                    ref={savedSelBtn}
                    class="button button--icon"
                    classList={{ 'is-active': savedSelOpen() }}
                    data-tip="Saved selections — load one (with the New / Add / Subtract / Intersect mode above)"
                    aria-label="Saved selections"
                    aria-haspopup="menu"
                    disabled={selectionState.saved.length === 0}
                    onClick={() => setSavedSelOpen(!savedSelOpen())}
                  >
                    <Bookmark size={ICON_SIZE} />
                  </button>
                  <Show when={savedSelOpen()}>
                    <Portal>
                      <div class="saved-sel__backdrop" onClick={() => setSavedSelOpen(false)}>
                        <div
                          class="saved-sel__menu"
                          role="menu"
                          aria-label="Saved selections"
                          style={(() => {
                            const r = savedSelBtn?.getBoundingClientRect();
                            return r ? { left: `${Math.min(r.left, window.innerWidth - 240)}px`, top: `${r.bottom + 6}px` } : {};
                          })()}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <For each={selectionState.saved}>
                            {(sel) => (
                              <div class="saved-sel__row">
                                <button
                                  class="saved-sel__name"
                                  role="menuitem"
                                  onClick={() => {
                                    loadSavedSelection(sel.id, toolState.selectMode);
                                    setSavedSelOpen(false);
                                  }}
                                >
                                  {sel.name}
                                </button>
                                <button
                                  class="button button--icon saved-sel__delete"
                                  aria-label={`Delete saved selection ${sel.name}`}
                                  data-tip="Delete"
                                  onClick={() => deleteSavedSelection(sel.id)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                          </For>
                          <div class="saved-sel__hint">Loads with the selection mode: {toolState.selectMode === 'replace' ? 'New' : toolState.selectMode.charAt(0).toUpperCase() + toolState.selectMode.slice(1)}</div>
                        </div>
                      </div>
                    </Portal>
                  </Show>
                </div>
                {/* What to DO with the selection (round 21: copy/paste a lasso'd part
                    "still hasn't been added" — it had, but only as Ctrl+C/V and the
                    three-finger swipe, which read as missing without a button). */}
                <div class="toolbar__group" role="group" aria-label="Selection contents">
                  <button
                    class="button button--icon"
                    data-tip="Copy the selection to a new layer (Ctrl+J)"
                    aria-label="Copy selection to new layer"
                    disabled={!selectionState.active}
                    onClick={() => selectionToLayer(false)}
                  >
                    <LayersPlus size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Cut the selection to a new layer (Shift+Ctrl+J)"
                    aria-label="Cut selection to new layer"
                    disabled={!selectionState.active}
                    onClick={() => selectionToLayer(true)}
                  >
                    <Scissors size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Copy (Ctrl+C)"
                    aria-label="Copy selection"
                    disabled={!selectionState.active}
                    onClick={() => copySelection()}
                  >
                    <ClipboardCopy size={ICON_SIZE} />
                  </button>
                  <button
                    class="button button--icon"
                    data-tip="Paste as a new layer (Ctrl+V)"
                    aria-label="Paste"
                    onClick={() => (hasClipboard() ? pasteClipboard() : flashNotice('Nothing copied yet', 1800))}
                  >
                    <ClipboardPaste size={ICON_SIZE} />
                  </button>
                </div>
                {/* How far one Expand / Contract / Smooth click moves the edge.
                    Photoshop asks for the number in a modal; a field sitting next to
                    the buttons lets you set 20 once and then click, which is what was
                    actually asked for. */}
                <label class="toolbar__control" data-tip="How far Expand / Contract / Smooth move the selection edge">
                  Amount
                  <input
                    class="toolbar__value toolbar__value--edit"
                    type="number"
                    min="1"
                    max={SELECTION_REFINE_MAX}
                    step="1"
                    value={selectionState.refineAmount}
                    disabled={!selectionState.active}
                    aria-label="Selection expand and contract amount, in pixels"
                    onInput={(e) => setSelectionRefineAmount(Number(e.currentTarget.value))}
                  />
                  <span class="toolbar__value">px</span>
                </label>
                {/* Feather is a number, like Photoshop's (round 35): 50 px used to
                    be the slider's ceiling, which is nothing on a large canvas, and a
                    typed value is what precise work wants. It stays enabled with no
                    selection so it can be set before drawing one. Applied on commit
                    (Enter / blur / the spinner), not per keystroke — a big radius on a
                    big canvas is a noticeable blur. */}
                <label
                  class="toolbar__control"
                  data-tip={`Feather — soften the selection edge by this many pixels (0–${SELECTION_FEATHER_MAX}; same scale as Photoshop)`}
                >
                  Feather
                  <input
                    class="toolbar__value toolbar__value--edit"
                    type="number"
                    min="0"
                    max={SELECTION_FEATHER_MAX}
                    step="1"
                    value={selectionState.feather}
                    aria-label="Selection feather, in pixels"
                    onChange={(e) => {
                      setSelectionFeather(Number(e.currentTarget.value));
                      e.currentTarget.value = String(selectionState.feather); // show the clamped value
                    }}
                  />
                  <span class="toolbar__value">px</span>
                </label>
              </Show>
            </div>
          </Portal>
        )}
      </Show>
      <Show when={props.headerTools?.()}>
        {(headerEl) => (
          <Portal mount={headerEl()}>
            <div class="editor__tools-inner">
      <div class="toolbar__color" ref={colorAnchor}>
        {/* Photoshop's stacked pair: the foreground paints, the background is
            parked behind it. Only the foreground has a picker — clicking the
            background swaps it to the front, which is also what X does. */}
        <div class="toolbar__fgbg">
          <button
            class="toolbar__color-button toolbar__color-button--fg"
            style={{ background: currentHex() }}
            data-tip={`Foreground — the colour you paint with, ${currentHex()} (touch-and-hold or Alt+click canvas = eyedropper)`}
            aria-label="Foreground color"
            onClick={() => togglePanel('color')}
          />
          <button
            class="toolbar__color-button toolbar__color-button--bg"
            style={{ background: backgroundHex() }}
            data-tip={`Background — ${backgroundHex()} · click to swap it to the front (${swapCombo()})`}
            aria-label="Background color — click to swap"
            onClick={() => swapColors()}
          />
          <button
            class="toolbar__fgbg-swap"
            data-tip={`Swap foreground and background (${swapCombo()})`}
            aria-label="Swap foreground and background colors"
            onClick={() => swapColors()}
          >
            <ArrowUpDown size={11} />
          </button>
          <button
            class="toolbar__fgbg-reset"
            data-tip={`Reset to black and white (${resetCombo()})`}
            aria-label="Reset foreground and background to black and white"
            onClick={() => resetColors()}
          />
        </div>
        <Show when={colorState.pickerOpen && (rendersOwnWindow('color') || isCompact())}>
          <div
            ref={setColorPanelEl}
            class="toolbar__color-popover"
            data-float-panel="color"
            classList={{ 'toolbar__color-popover--float': !!colorState.pickerPos, ...floatCollapsedClass('color', colorFloating()), ...floatDropClass('color') }}
            style={
              colorState.pickerPos
                ? { left: `${colorState.pickerPos.x}px`, top: `${colorState.pickerPos.y}px`, ...panelSizeStyle('color'), 'z-index': floatZ('color') }
                : anchoredBelow(colorAnchor)
            }
          >
            <ColorPanelBody />
            <Show when={colorState.pickerPos && !isCompact()}>
              <FloatResizeHandles
                getEl={() => colorPanelEl}
                min={FLOAT_RESIZE.color.min}
                axes="x"
                onResize={(r) => {
                  setPickerPos({ x: r.x, y: r.y });
                  setPanelSize('color', { w: r.w, h: r.h });
                }}
              />
            </Show>
          </div>
        </Show>
      </div>
            </div>
          </Portal>
        )}
      </Show>
      {/* The panel buttons — brushes, brush dynamics, guides, layers — sit at
          the right end of the header's first row, labelled where it has room. */}
      <Show when={props.headerToolsEnd?.()}>
        {(endEl) => (
          <Portal mount={endEl()}>
            <div class="editor__tools-inner">

      <button
        class="button button--icon tip-right"
        classList={{ 'is-active': brushLibraryOpen() }}
        data-tip="Brushes — presets and your saved brushes"
        aria-label="Brush library"
        aria-pressed={brushLibraryOpen()}
        onClick={() => toggleBrushLibrary()}
      >
        <Paintbrush size={ICON_SIZE} />
        <span class="editor__tools-label">Brushes</span>
      </button>
      <InkBottleButton iconSize={ICON_SIZE} />
      <div class="toolbar__brush" ref={brushAnchor}>
        <button
          class="button button--icon tip-right"
          classList={{ 'is-active': brushPanelOpen() || brushState.wash || brushState.tiltStrength > 0 }}
          data-tip="Brush dynamics (wash, tilt, pressure)"
          aria-label="Brush settings"
          aria-expanded={brushPanelOpen()}
          onClick={() => togglePanel('brush')}
        >
          <SlidersHorizontal size={ICON_SIZE} />
          <span class="editor__tools-label">Brush settings</span>
        </button>
        <Show
          when={
            brushPanelOpen() &&
            !maximized() &&
            // Compact has no dock zones — a docked placement falls back to
            // the anchored popover so the panel never becomes unreachable
            // (docked in landscape, then rotated to portrait).
            (rendersOwnWindow('brush') || isCompact())
          }
        >
          <div
            ref={setBrushPanelEl}
            class="brush-panel"
            data-float-panel="brush"
            classList={{ 'brush-panel--float': brushFloating(), ...floatCollapsedClass('brush', brushFloating()), ...floatDropClass('brush') }}
            style={
              panelFloat('brush') && !isCompact()
                ? { left: `${panelFloat('brush')!.x}px`, top: `${panelFloat('brush')!.y}px`, ...panelSizeStyle('brush'), 'z-index': floatZ('brush') }
                : anchoredBelow(brushAnchor)
            }
          >
            {/* The scroller is a real box only while floating (display: contents
                otherwise), so the resize grips stay put while the body scrolls. */}
            <div class="brush-panel__scroll">
              <BrushPanelBody />
            </div>
            <Show when={placement('brush').kind === 'float' && !isCompact()}>
              <FloatResizeHandles
                getEl={() => brushPanelEl}
                min={FLOAT_RESIZE.brush.min}
                onResize={(r) => resizeFloatingPanel('brush', r)}
              />
            </Show>
          </div>
        </Show>
        <Show when={brushPanelOpen() && maximized()}>
          <Portal>
            <div class="brush-editor__backdrop" onPointerDown={() => setMaximized(false)} />
            <div class="brush-editor" role="dialog" aria-label="Brush editor">
              <header class="brush-editor__head">
                <span class="brush-editor__title">Brush studio</span>
                <div class="brush-editor__head-actions">
                  <button
                    class="brush-panel__icon"
                    data-tip="Restore"
                    aria-label="Restore brush panel"
                    onClick={() => setMaximized(false)}
                  >
                    <Minimize2 size={16} />
                  </button>
                  <button
                    class="brush-panel__icon"
                    aria-label="Close brush editor"
                    onClick={() => {
                      setMaximized(false);
                      setBrushPanelOpen(false);
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </header>
              <div class="brush-editor__body">
                <section class="brush-editor__stage">
                  <BrushTryView />
                </section>
                <aside class="brush-editor__panel">
                  {/* Fixed header: the preview stays visible while the
                      properties below scroll. */}
                  <div class="brush-editor__panel-head">
                    <BrushPreviewView />
                    <button class="brush-panel__library" onClick={() => revealBrushLibrary()}>
                      Brushes & presets…
                    </button>
                  </div>
                  <div class="brush-editor__panel-scroll">
                    <BrushControls />
                  </div>
                </aside>
              </div>
            </div>
          </Portal>
        </Show>
      </div>
      <div class="toolbar__guides" ref={guidesAnchor}>
        <button
          class="button button--icon tip-right"
          classList={{
            'is-active':
              guidesPanelOpen() ||
              guidesState.grid.enabled ||
              guidesState.snapHV ||
              guidesState.perspective.enabled ||
              guidesState.symmetry.mode !== 'off' ||
              guidesState.rulers ||
              guidesState.lines.length > 0,
          }}
          data-tip="Guides (grid, symmetry, perspective, H/V snap)"
          aria-label="Drawing guides"
          aria-expanded={guidesPanelOpen()}
          onClick={() => setGuidesPanelOpen((o) => !o)}
        >
          <Grid3x3 size={ICON_SIZE} />
          <span class="editor__tools-label">Guides</span>
        </button>
        <Show when={guidesPanelOpen()}>
          <Show when={guidesMax()}>
            <div class="guides-backdrop" onPointerDown={() => setGuidesMax(false)} />
          </Show>
          <div
            class="brush-panel toolbar__guides-panel"
            classList={{ 'is-max': guidesMax(), 'is-float': guidesPos() !== null && !guidesMax() }}
            style={
              guidesPos() && !guidesMax()
                ? { position: 'fixed', left: `${guidesPos()!.x}px`, top: `${guidesPos()!.y}px`, right: 'auto', bottom: 'auto' }
                : guidesMax()
                  ? undefined
                  : anchoredBelow(guidesAnchor)
            }
          >
            <header class="brush-panel__head toolbar__guides-head" onPointerDown={startGuidesDrag}>
              <span class="brush-panel__title">Guides</span>
              <div class="toolbar__guides-head-actions">
                <Show when={guidesPos() !== null && !guidesMax()}>
                  <button
                    class="brush-panel__icon"
                    data-tip="Snap to toolbar"
                    aria-label="Snap guides panel to toolbar"
                    onClick={() => setGuidesPos(null)}
                  >
                    <PinIcon size={15} />
                  </button>
                </Show>
                <button
                  class="brush-panel__icon"
                  data-tip={guidesMax() ? 'Restore' : 'Maximize'}
                  aria-label={guidesMax() ? 'Restore guides panel' : 'Maximize guides panel'}
                  onClick={() => setGuidesMax((m) => !m)}
                >
                  {guidesMax() ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
              </div>
            </header>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.visible }}
              aria-pressed={guidesState.visible}
              data-tip="Show the guide lines on screen. Turn off to keep snapping active but hide the lines (clean demos / final strokes)."
              onClick={() => toggleGuidesVisible()}
            >
              <Eye size={16} />
              <span class="brush-panel__toggle-label">Show guides</span>
              <span class="brush-panel__toggle-state">{guidesState.visible ? 'On' : 'Off'}</span>
            </button>
            <div class="brush-panel__name">Rulers &amp; guides</div>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.rulers }}
              aria-pressed={guidesState.rulers}
              data-tip="Tick bars along the top and left edges of the drawing. Drag from a bar onto the canvas to pull out a guide."
              onClick={() => toggleRulers()}
            >
              <Ruler size={16} />
              <span class="brush-panel__toggle-label">Rulers</span>
              <span class="brush-panel__toggle-state">{guidesState.rulers ? 'On' : 'Off'}</span>
            </button>
            <button
              class="brush-panel__toggle"
              data-tip="Units for the rulers and the measure readout. cm and inches use the drawing's DPI."
              onClick={() => cycleGuideUnits()}
            >
              <Ruler size={16} />
              <span class="brush-panel__toggle-label">Units</span>
              <span class="brush-panel__toggle-state">{guidesState.units}</span>
            </button>
            <label
              class="brush-panel__row"
              data-tip="Guide-line colour. Pick one that stands out against what you're painting — the default blue vanishes on blue artwork."
            >
              <span class="brush-panel__name">Guide colour</span>
              <input
                type="color"
                class="brush-panel__color"
                value={guidesState.lineColor}
                aria-label="Guide line colour"
                onInput={(e) => setGuideLineColor(e.currentTarget.value)}
              />
            </label>
            <div class="brush-panel__tips" role="group" aria-label="Add a guide">
              <button
                class="brush-panel__tip"
                data-tip="Add a horizontal guide down the middle of the drawing"
                onClick={() =>
                  withGuideHistory(() =>
                    addGuide((props.docWidth ?? 0) / 2, (props.docHeight ?? 0) / 2, 0),
                  )
                }
              >
                <MoveHorizontal size={14} /> Add H
              </button>
              <button
                class="brush-panel__tip"
                data-tip="Add a vertical guide down the middle of the drawing"
                onClick={() =>
                  withGuideHistory(() =>
                    addGuide((props.docWidth ?? 0) / 2, (props.docHeight ?? 0) / 2, Math.PI / 2),
                  )
                }
              >
                <MoveVertical size={14} /> Add V
              </button>
            </div>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.linesEditing }}
              aria-pressed={guidesState.linesEditing}
              data-tip="Drag on empty canvas to draw a guide at any angle; drag a guide to move it; Alt-drag to swing it; Shift locks to 15° steps. Drag one off the drawing to delete it. Painting is suspended while this is on."
              onClick={() => toggleGuidesEditing()}
            >
              <Move size={16} />
              <span class="brush-panel__toggle-label">Edit guides</span>
              <span class="brush-panel__toggle-state">
                {guidesState.linesEditing ? 'On' : 'Off'}
              </span>
            </button>
            <Show when={guidesState.lines.length > 0}>
              <button
                class="brush-panel__toggle"
                classList={{ 'is-active': guidesState.snapGuides }}
                aria-pressed={guidesState.snapGuides}
                data-tip="Snap strokes, shapes and pen anchors to the guides"
                onClick={() => toggleSnapGuides()}
              >
                <Magnet size={16} />
                <span class="brush-panel__toggle-label">Snap to guides</span>
                <span class="brush-panel__toggle-state">
                  {guidesState.snapGuides ? 'On' : 'Off'}
                </span>
              </button>
              <div class="brush-panel__tips" role="group" aria-label="Guide actions">
                <button
                  class="brush-panel__tip"
                  data-tip="Lock every guide so it cannot be dragged (they still snap)"
                  onClick={() =>
                    withGuideHistory(() =>
                      setAllGuidesLocked(!guidesState.lines.every((l) => l.locked)),
                    )
                  }
                >
                  {guidesState.lines.every((l) => l.locked) ? 'Unlock all' : 'Lock all'}
                </button>
                <button
                  class="brush-panel__tip"
                  data-tip="Delete every guide"
                  onClick={() => withGuideHistory(() => clearGuides())}
                >
                  <Trash2 size={14} /> Clear ({guidesState.lines.length})
                </button>
              </div>
            </Show>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.measuring }}
              aria-pressed={guidesState.measuring}
              data-tip="Measure: drag on the canvas to read a distance and an angle in the status bar. Painting is suspended while it is on."
              onClick={() => toggleMeasuring()}
            >
              <Crosshair size={16} />
              <span class="brush-panel__toggle-label">Measure</span>
              <span class="brush-panel__toggle-state">{guidesState.measuring ? 'On' : 'Off'}</span>
            </button>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.snapHV }}
              aria-pressed={guidesState.snapHV}
              data-tip="Snap strokes to true horizontal / vertical (combinable with perspective)"
              onClick={() => toggleSnapHV()}
            >
              <Crosshair size={16} />
              <span class="brush-panel__toggle-label">Snap H/V</span>
              <span class="brush-panel__toggle-state">{guidesState.snapHV ? 'On' : 'Off'}</span>
            </button>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.grid.enabled }}
              aria-pressed={guidesState.grid.enabled}
              onClick={() => toggleGrid()}
            >
              <Grid3x3 size={16} />
              <span class="brush-panel__toggle-label">Grid</span>
              <span class="brush-panel__toggle-state">{guidesState.grid.enabled ? 'On' : 'Off'}</span>
            </button>
            <label class="brush-panel__row" data-tip="Grid cell size (document px)">
              <span class="brush-panel__name">Size</span>
              <input
                type="range"
                min="8"
                max="256"
                value={guidesState.grid.size}
                onInput={(e) => setGridSize(Number(e.currentTarget.value))}
              />
              <span class="toolbar__value">{guidesState.grid.size}</span>
            </label>
            <label class="brush-panel__row" data-tip="Minor subdivisions per cell">
              <span class="brush-panel__name">Subdiv</span>
              <input
                type="range"
                min="1"
                max="8"
                value={guidesState.grid.subdivisions}
                onInput={(e) => setGridSubdivisions(Number(e.currentTarget.value))}
              />
              <span class="toolbar__value">{guidesState.grid.subdivisions}</span>
            </label>
            <label class="brush-panel__row" data-tip="Grid line colour">
              <span class="brush-panel__name">Colour</span>
              <input
                type="color"
                class="brush-panel__color"
                value={guidesState.grid.color}
                onInput={(e) => setGridColor(e.currentTarget.value)}
              />
            </label>
            <Show when={guidesState.grid.enabled}>
              <button
                class="brush-panel__toggle"
                classList={{ 'is-active': guidesState.grid.snap }}
                aria-pressed={guidesState.grid.snap}
                data-tip="Snap strokes to the grid — start on an intersection, lock to a grid axis"
                onClick={() => toggleGridSnap()}
              >
                <Grid3x3 size={16} />
                <span class="brush-panel__toggle-label">Snap to grid</span>
                <span class="brush-panel__toggle-state">{guidesState.grid.snap ? 'On' : 'Off'}</span>
              </button>
            </Show>
            <div class="brush-panel__name">Symmetry</div>
            <div class="brush-panel__tips" role="group" aria-label="Symmetry mode">
              <For
                each={
                  [
                    ['off', 'Off'],
                    ['vertical', 'Vert'],
                    ['horizontal', 'Horiz'],
                    ['both', 'Quad'],
                    ['radial', 'Radial'],
                  ] as [SymmetryMode, string][]
                }
              >
                {([mode, label]) => (
                  <button
                    class="brush-panel__tip"
                    classList={{ 'is-active': guidesState.symmetry.mode === mode }}
                    aria-pressed={guidesState.symmetry.mode === mode}
                    onClick={() => setSymmetryMode(mode)}
                  >
                    {label}
                  </button>
                )}
              </For>
            </div>
            <Show when={guidesState.symmetry.mode === 'radial'}>
              <label class="brush-panel__row" data-tip="Number of radial spokes (mandala)">
                <span class="brush-panel__name">Spokes</span>
                <input
                  type="range"
                  min="2"
                  max="24"
                  value={guidesState.symmetry.radialCount}
                  onInput={(e) => setRadialCount(Number(e.currentTarget.value))}
                />
                <span class="toolbar__value">{guidesState.symmetry.radialCount}</span>
              </label>
            </Show>
            <Show when={guidesState.symmetry.mode !== 'off'}>
              <label class="brush-panel__row" data-tip="Tilt the symmetry axis (degrees)">
                <span class="brush-panel__name">Angle</span>
                <input
                  type="range"
                  min="-90"
                  max="90"
                  value={Math.round((guidesState.symmetry.angle * 180) / Math.PI)}
                  onInput={(e) => setSymmetryAngleDeg(Number(e.currentTarget.value))}
                />
                <span class="toolbar__value">
                  {Math.round((guidesState.symmetry.angle * 180) / Math.PI)}°
                </span>
              </label>
              <button
                class="brush-panel__toggle"
                classList={{ 'is-active': guidesState.symmetry.editing }}
                aria-pressed={guidesState.symmetry.editing}
                data-tip="Drag on the canvas to reposition the symmetry axis"
                onClick={() => setSymmetryEditing(!guidesState.symmetry.editing)}
              >
                <span class="brush-panel__toggle-label">Move axis</span>
                <span class="brush-panel__toggle-state">
                  {guidesState.symmetry.editing ? 'On' : 'Off'}
                </span>
              </button>
            </Show>
            <button
              class="brush-panel__toggle"
              classList={{ 'is-active': guidesState.perspective.enabled }}
              aria-pressed={guidesState.perspective.enabled}
              onClick={() => togglePerspective()}
            >
              <Grid3x3 size={16} />
              <span class="brush-panel__toggle-label">Perspective</span>
              <span class="brush-panel__toggle-state">
                {guidesState.perspective.enabled ? 'On' : 'Off'}
              </span>
            </button>
            <Show when={guidesState.perspective.enabled}>
              <div class="brush-panel__tips" role="group" aria-label="Perspective points">
                <For each={[1, 2, 3, 4, 5]}>
                  {(n) => (
                    <button
                      class="brush-panel__tip"
                      classList={{ 'is-active': guidesState.perspective.points.length === n }}
                      data-tip={`${n}-point`}
                      onClick={() => setPerspectivePreset(n)}
                    >
                      {n}P
                    </button>
                  )}
                </For>
              </div>
              <button
                class="brush-panel__toggle"
                classList={{ 'is-active': guidesState.perspective.editing }}
                aria-pressed={guidesState.perspective.editing}
                data-tip="Drag the vanishing-point handles on the canvas"
                onClick={() => setPerspectiveEditing(!guidesState.perspective.editing)}
              >
                <span class="brush-panel__toggle-label">Edit points</span>
                <span class="brush-panel__toggle-state">
                  {guidesState.perspective.editing ? 'On' : 'Off'}
                </span>
              </button>
              <button
                class="brush-panel__toggle"
                classList={{ 'is-active': guidesState.perspective.curved }}
                aria-pressed={guidesState.perspective.curved}
                data-tip="Fish-eye (5-point spherical): guide lines bow into arcs toward the rim. Uses the 5 points as poles (L/R/T/B/centre) — drag them with Edit points."
                onClick={() => togglePerspectiveCurved()}
              >
                <span class="brush-panel__toggle-label">Fish-eye</span>
                <span class="brush-panel__toggle-state">
                  {guidesState.perspective.curved ? 'On' : 'Off'}
                </span>
              </button>
              <label class="brush-panel__row" data-tip="Number of guide lines / arcs">
                <span class="brush-panel__name">Density</span>
                <input
                  type="range"
                  min="2"
                  max="32"
                  value={guidesState.perspective.density}
                  onInput={(e) => setPerspectiveDensity(Number(e.currentTarget.value))}
                />
                <span class="toolbar__value">{guidesState.perspective.density}</span>
              </label>
              <label class="brush-panel__row" data-tip="Perspective / fish-eye line colour">
                <span class="brush-panel__name">Colour</span>
                <input
                  type="color"
                  class="brush-panel__color"
                  value={guidesState.perspective.color}
                  onInput={(e) => setPerspectiveColor(e.currentTarget.value)}
                />
              </label>
              <button
                class="brush-panel__toggle"
                classList={{ 'is-active': guidesState.perspective.snap !== 'off' }}
                aria-pressed={guidesState.perspective.snap !== 'off'}
                data-tip="Snap strokes to the vanishing points — Off · Soft (sketchy freehand) · Hard (clean re-aimable line, commits on release)"
                onClick={() => cyclePerspectiveSnap()}
              >
                <span class="brush-panel__toggle-label">Snap strokes</span>
                <span class="brush-panel__toggle-state">
                  {guidesState.perspective.snap === 'off'
                    ? 'Off'
                    : guidesState.perspective.snap === 'soft'
                      ? 'Soft'
                      : 'Hard'}
                </span>
              </button>
            </Show>
          </div>
        </Show>
      </div>
      <button
        class="button button--icon tip-right"
        classList={{ 'is-active': uiState.layersPanelOpen }}
        data-tip={keyFor('toggle-layers-panel') ? `Layers panel (${keyFor('toggle-layers-panel')})` : 'Layers panel'}
        aria-label="Toggle layers panel"
        aria-pressed={uiState.layersPanelOpen}
        onClick={() => togglePanel('layers')}
      >
        <Layers size={ICON_SIZE} />
        <span class="editor__tools-label">Layers</span>
      </button>
            </div>
          </Portal>
        )}
      </Show>
      <div
        class="toolbar__resize"
        data-tip="Drag to resize (icons reflow into rows/cols)"
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        onDblClick={() => setToolbarCols(null)}
      />
      <BrushLibrary />
    </div>
  );
};

export default Toolbar;

/** Blend (v0.262.0): the selected blend's options and commands. */
function BlendOptions() {
  const info = () => vectorSelectionActions()?.blendInfo() ?? null;
  const set = (patch: Partial<BlendOptionsT>) => vectorSelectionActions()?.setBlendOptions(patch);
  const cmd = (k: 'release' | 'expand' | 'reverse' | 'straight' | 'spine') => vectorSelectionActions()?.blendCommand(k);
  return (
    <Show when={info()} fallback={<span class="toolbar__label" data-testid="blend-hint">Blend: tap one shape, then another</span>}>
      {(b) => (
        <>
          <select
            class="brush-panel__select"
            value={b().options.spacing}
            aria-label="Blend spacing"
            data-testid="blend-spacing"
            title="Steps: a set number of shapes between each pair of ends. Distance: a shape every so many px. Smooth colour: as many as the colour change needs, so no band shows"
            onChange={(e) => set({ spacing: e.currentTarget.value as BlendOptionsT['spacing'] })}
          >
            <option value="steps">Specified steps</option>
            <option value="distance">Specified distance</option>
            <option value="smooth">Smooth colour</option>
          </select>
          <Show when={b().options.spacing === 'steps'}>
            <label class="toolbar__control" data-tip="Steps between each pair of ends (1–256)">
              Steps
              <input class="toolbar__value toolbar__value--edit" type="number" min="1" max="256" step="1" value={b().options.steps} data-testid="blend-steps" onChange={(e) => set({ steps: Number(e.currentTarget.value) })} />
            </label>
          </Show>
          <Show when={b().options.spacing === 'distance'}>
            <label class="toolbar__control" data-tip="Distance between step centres, in document px">
              Every
              <input class="toolbar__value toolbar__value--edit" type="number" min="1" step="1" value={b().options.distance} data-testid="blend-distance" onChange={(e) => set({ distance: Number(e.currentTarget.value) })} />
            </label>
          </Show>
          <select
            class="brush-panel__select"
            value={b().options.orient ?? 'page'}
            aria-label="Blend orientation"
            data-testid="blend-orient"
            title="Align to page: steps stay upright. Align to path: each step turns with the spine"
            onChange={(e) => set({ orient: e.currentTarget.value === 'path' ? 'path' : undefined })}
          >
            <option value="page">Align to page</option>
            <option value="path">Align to path</option>
          </select>
          <button class="button" data-testid="blend-spine" data-tip="Replace Spine: select the blend and a path — the steps follow that path" onClick={() => cmd('spine')}>
            Spine
          </button>
          <Show when={b().options.spine}>
            <button class="button" data-testid="blend-straight" data-tip="Straight: the steps go in a straight line again (the spine path is removed)" onClick={() => cmd('straight')}>
              Straight
            </button>
          </Show>
          <button class="button" data-testid="blend-reverse" data-tip="Reverse front to back: the ends swap stacking order" onClick={() => cmd('reverse')}>
            Reverse
          </button>
          <button class="button" data-testid="blend-release" data-tip="Release (Ctrl/⌘+Alt+Shift+B): take the steps away; the ends stay" onClick={() => cmd('release')}>
            Release
          </button>
          <button class="button" data-testid="blend-expand" data-tip="Expand: the steps become plain shapes (no longer a live blend)" onClick={() => cmd('expand')}>
            Expand
          </button>
        </>
      )}
    </Show>
  );
}

/**
 * Repeat's options (v0.264.0): with no repeat selected, the three layouts to
 * make one; with one, its layout and numbers, Release and Expand.
 */
function RepeatOptions() {
  const info = () => vectorSelectionActions()?.repeatInfo() ?? null;
  const set = (patch: Partial<RepeatOptionsT>) => vectorSelectionActions()?.setRepeatOptions(patch);
  const make = (k: RepeatOptionsT['kind']) => vectorSelectionActions()?.makeRepeat(k);
  const num = (label: string, tip: string, id: string, key: keyof RepeatOptionsT, min: number, max: number | undefined) => (
    <label class="toolbar__control" data-tip={tip}>
      {label}
      <input
        class="toolbar__value toolbar__value--edit"
        type="number"
        min={min}
        max={max}
        step="1"
        value={Math.round((info()?.options[key] as number) * 100) / 100}
        data-testid={id}
        onChange={(e) => {
          const v = Number(e.currentTarget.value);
          if (Number.isFinite(v)) set({ [key]: v } as Partial<RepeatOptionsT>);
        }}
      />
    </label>
  );
  return (
    <Show
      when={info()}
      fallback={
        <>
          <span class="toolbar__label" data-testid="repeat-hint">Repeat the selection:</span>
          <button class="button" data-testid="repeat-make-radial" data-tip="Radial: copies round a circle below the shapes" onClick={() => make('radial')}>Radial</button>
          <button class="button" data-testid="repeat-make-grid" data-tip="Grid: copies in rows and columns" onClick={() => make('grid')}>Grid</button>
          <button class="button" data-testid="repeat-make-mirror" data-tip="Mirror: one mirrored copy beside the shapes" onClick={() => make('mirror')}>Mirror</button>
        </>
      }
    >
      {(r) => (
        <>
          <select
            class="brush-panel__select"
            value={r().options.kind}
            aria-label="Repeat layout"
            data-testid="repeat-kind"
            title="Radial: round a centre. Grid: rows and columns. Mirror: one mirrored copy"
            onChange={(e) => set({ kind: e.currentTarget.value as RepeatOptionsT['kind'] })}
          >
            <option value="radial">Radial</option>
            <option value="grid">Grid</option>
            <option value="mirror">Mirror</option>
          </select>
          <Show when={r().options.kind === 'radial'}>
            {num('Instances', 'How many round the circle, the original included (2–64)', 'repeat-count', 'count', 2, 64)}
            {num('Radius', 'Distance from the shapes to the centre they turn about, in document px', 'repeat-radius', 'radius', 0, undefined)}
          </Show>
          <Show when={r().options.kind === 'grid'}>
            {num('Columns', 'Columns of copies (1–32)', 'repeat-cols', 'cols', 1, 32)}
            {num('Rows', 'Rows of copies (1–32)', 'repeat-rows', 'rows', 1, 32)}
            {num('Gap X', 'Space between columns, in document px (below 0 they overlap)', 'repeat-gap-x', 'gapX', -100000, undefined)}
            {num('Gap Y', 'Space between rows, in document px', 'repeat-gap-y', 'gapY', -100000, undefined)}
          </Show>
          <Show when={r().options.kind === 'mirror'}>
            {num('Offset', 'Distance from the shapes to the mirror line, in document px', 'repeat-offset', 'offset', -100000, undefined)}
            {num('Angle', 'Tilt of the mirror line from upright, in degrees', 'repeat-angle', 'angle', -360, 360)}
          </Show>
          <button class="button" data-testid="repeat-release" data-tip="Release: take the copies away; the shapes stay grouped" onClick={() => vectorSelectionActions()?.repeatCommand('release')}>
            Release
          </button>
          <button class="button" data-testid="repeat-expand" data-tip="Expand: the copies become plain shapes (no longer a live repeat)" onClick={() => vectorSelectionActions()?.repeatCommand('expand')}>
            Expand
          </button>
        </>
      )}
    </Show>
  );
}

/**
 * Live Paint's options (v0.269.0): with the bucket, the Clear switch; for a
 * selected Live Paint group, its Gap, how many areas are coloured, and
 * Release / Expand. With neither, a hint and Make.
 */
function LivePaintOptions() {
  const info = () => vectorSelectionActions()?.livePaintInfo() ?? null;
  const bucket = () => toolState.vselectMode === 'livepaint';
  return (
    <>
      <Show when={bucket()}>
        <button
          class="button"
          classList={{ 'is-active': livePaintClear() }}
          aria-pressed={livePaintClear()}
          data-testid="livepaint-clear"
          data-tip="Clear: the bucket takes the colour out of the area you tap (Alt-tap does the same)"
          onClick={() => setLivePaintClear(!livePaintClear())}
        >
          Clear
        </button>
      </Show>
      <Show
        when={info()}
        fallback={
          <>
            <span class="toolbar__label" data-testid="livepaint-hint">
              {bucket() ? 'Tap an area between lines to colour it' : 'Live Paint the selection:'}
            </span>
            <Show when={vselCount() > 0}>
              <button class="button" data-testid="livepaint-make" data-tip="Make a Live Paint group of the selected lines: the areas between them can be coloured" onClick={() => vectorSelectionActions()?.makeLivePaint()}>
                Make
              </button>
            </Show>
          </>
        }
      >
        {(r) => (
          <>
            <span class="toolbar__label" data-testid="livepaint-count">
              {r().areas} area{r().areas === 1 ? '' : 's'} coloured
            </span>
            <label class="toolbar__control" data-tip="Gap: line ends closer than this (document px) still close an area (0–20)">
              Gap
              <input
                class="toolbar__value toolbar__value--edit"
                type="number"
                min="0"
                max="20"
                step="0.5"
                value={r().gap}
                data-testid="livepaint-gap"
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (Number.isFinite(v)) vectorSelectionActions()?.setLivePaintGap(v);
                }}
              />
            </label>
            <button class="button" data-testid="livepaint-release" data-tip="Release: take the colour out; the lines stay grouped" onClick={() => vectorSelectionActions()?.livePaintCommand('release')}>
              Release
            </button>
            <button class="button" data-testid="livepaint-expand" data-tip="Expand: the coloured areas become plain shapes (no longer live)" onClick={() => vectorSelectionActions()?.livePaintCommand('expand')}>
              Expand
            </button>
          </>
        )}
      </Show>
    </>
  );
}

/**
 * 3D's options (v0.271.0): Extrude / Revolve, their sizes, the turn, the
 * light and shading, Reset view, Release and Expand. With no solid
 * selected, Extrude / Revolve picks what a tap makes (and Make 3D makes the
 * selection one).
 */
function SolidOptionsBar() {
  const info = () => vectorSelectionActions()?.solidInfo() ?? null;
  const set = (patch: Partial<SolidOptions>) => vectorSelectionActions()?.setSolidOptions(patch);
  const kind = () => info()?.options.kind ?? toolState.solidKind;
  const num = (label: string, tip: string, id: string, value: () => number, apply: (v: number) => void, step = 1) => (
    <label class="toolbar__control" data-tip={tip}>
      {label}
      <input
        class="toolbar__value toolbar__value--edit"
        type="number"
        step={step}
        value={Math.round(value() * 10) / 10}
        data-testid={id}
        onChange={(e) => {
          const v = Number(e.currentTarget.value);
          if (Number.isFinite(v)) apply(v);
        }}
      />
    </label>
  );
  return (
    <>
      <For each={['extrude', 'revolve'] as const}>
        {(k) => (
          <button
            class="button"
            classList={{ 'is-active': kind() === k }}
            aria-pressed={kind() === k}
            data-testid={`solid-${k}`}
            data-tip={k === 'extrude' ? 'Extrude: push the shape back into a block, as deep as Depth' : 'Revolve: turn the shape round an upright axis at its left (Offset moves the axis further left), like a vase on a wheel'}
            onClick={() => {
              setSolidKind(k);
              if (info()) set({ kind: k });
            }}
          >
            {k === 'extrude' ? 'Extrude' : 'Revolve'}
          </button>
        )}
      </For>
      <Show
        when={info()}
        fallback={
          <>
            <span class="toolbar__label" data-testid="solid-hint">
              Tap a shape to make it 3D · drag a solid to turn it
            </span>
            <Show when={vselCount() > 0}>
              <button class="button" data-testid="solid-make" data-tip="Make the selected shapes 3D" onClick={() => vectorSelectionActions()?.makeSolid(toolState.solidKind)}>
                Make 3D
              </button>
            </Show>
          </>
        }
      >
        {(r) => (
          <>
            <Show when={r().options.kind === 'extrude'} fallback={
              <>
                {num('Sweep', 'Sweep: how far it turns round the axis (1–360°)', 'solid-sweep', () => r().options.sweep, (v) => set({ sweep: v }), 15)}
                {num('Offset', 'Offset: the axis this far left of the shape (px); 0 = at its left edge', 'solid-offset', () => r().options.offset, (v) => set({ offset: v }), 5)}
              </>
            }>
              {num('Depth', 'Depth: how far the shape is pushed back (px)', 'solid-depth', () => r().options.depth, (v) => set({ depth: v }), 5)}
            </Show>
            {num('X', 'Turn about the across axis (degrees); dragging the solid up or down changes it', 'solid-rx', () => r().options.rx, (v) => set({ rx: v }), 5)}
            {num('Y', 'Turn about the upright axis (degrees); dragging the solid sideways changes it', 'solid-ry', () => r().options.ry, (v) => set({ ry: v }), 5)}
            {num('Z', 'Turn in the page (degrees)', 'solid-rz', () => r().options.rz, (v) => set({ rz: v }), 5)}
            {num('Light', 'Light direction on the page (degrees; −90 = from above, −135 = from the top left)', 'solid-light-az', () => r().options.lightAz, (v) => set({ lightAz: v }), 15)}
            {num('Strength', 'Light strength (0–100)', 'solid-light', () => r().options.light * 100, (v) => set({ light: v / 100 }), 5)}
            {num('Ambient', 'Ambient light: how bright the side away from the light stays (0–100)', 'solid-ambient', () => r().options.ambient * 100, (v) => set({ ambient: v / 100 }), 5)}
            <button
              class="button"
              classList={{ 'is-active': r().options.shading === 'plastic' }}
              aria-pressed={r().options.shading === 'plastic'}
              data-testid="solid-plastic"
              data-tip="Plastic: a shiny highlight where the light hits; off = matte"
              onClick={() => set({ shading: r().options.shading === 'plastic' ? 'diffuse' : 'plastic' })}
            >
              Plastic
            </button>
            <button class="button" data-testid="solid-reset-view" data-tip="Reset view: back to the standard three-quarter view" onClick={() => set({ rx: DEFAULT_SOLID.rx, ry: DEFAULT_SOLID.ry, rz: DEFAULT_SOLID.rz })}>
              Reset view
            </button>
            <button class="button" data-testid="solid-release" data-tip="Release: back to the flat shapes" onClick={() => vectorSelectionActions()?.solidCommand('release')}>
              Release
            </button>
            <button class="button" data-testid="solid-expand" data-tip="Expand: the faces become plain shapes (no longer live)" onClick={() => vectorSelectionActions()?.solidCommand('expand')}>
              Expand
            </button>
          </>
        )}
      </Show>
    </>
  );
}

/**
 * Perspective Grid's options (v0.270.0): the grid's points (1P / 2P / 3P),
 * the active plane, and for selected shapes Put on plane, Depth and Release.
 */
function PerspectiveOptions() {
  const info = () => vectorSelectionActions()?.perspectiveInfo() ?? null;
  const kind = () => (guidesState.perspective.curved ? 0 : guidesState.perspective.points.length);
  return (
    <>
      <span class="toolbar__label">Grid</span>
      <For each={[1, 2, 3]}>
        {(k) => (
          <button
            class="button"
            classList={{ 'is-active': kind() === k }}
            aria-pressed={kind() === k}
            data-testid={`persp-grid-${k}`}
            data-tip={`${k}-point perspective: ${k === 1 ? 'one vanishing point; a front plane that faces you' : k === 2 ? 'two vanishing points on the horizon; verticals stay upright' : 'two on the horizon and one above or below for the verticals'}`}
            onClick={() => {
              if (guidesState.perspective.curved) setPerspectiveCurved(false);
              setPerspectivePreset(k);
            }}
          >
            {k}P
          </button>
        )}
      </For>
      <Show when={kind() >= 1 && kind() <= 3}>
        <span class="toolbar__label">Plane</span>
        <For each={[...PLANE_AXES]}>
          {(axis) => (
            <button
              class="button"
              classList={{ 'is-active': toolState.perspectivePlane === axis }}
              aria-pressed={toolState.perspectivePlane === axis}
              data-testid={`persp-plane-${axis}`}
              data-tip={`Draw on and put shapes on the ${planeName(axis, kind())} plane`}
              onClick={() => setPerspectivePlane(axis)}
            >
              {planeName(axis, kind())}
            </button>
          )}
        </For>
      </Show>
      <Show
        when={info()}
        fallback={
          <span class="toolbar__label" data-testid="persp-hint">
            Drag on the grid to draw · drag a shape onto it · drag the dots to move the grid
          </span>
        }
      >
        {(r) => (
          <>
            <Show when={r().onPlane < r().selected}>
              <button class="button" data-testid="persp-attach" data-tip="Put the selected shapes on the active plane, where they show" onClick={() => vectorSelectionActions()?.attachToPlane()}>
                Put on plane
              </button>
            </Show>
            <Show when={r().depth !== null}>
              <label class="toolbar__control" data-tip="Depth: move the plane the selection is on along its normal (world px; 0 = through the grid origin)">
                Depth
                <input
                  class="toolbar__value toolbar__value--edit"
                  type="number"
                  step="10"
                  value={Math.round((r().depth ?? 0) * 10) / 10}
                  data-testid="persp-depth"
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    if (Number.isFinite(v)) vectorSelectionActions()?.setPlaneDepth(v);
                  }}
                />
              </label>
            </Show>
            <Show when={r().onPlane > 0}>
              <button class="button" data-testid="persp-release" data-tip="Release: take the selection off the grid; it keeps how it looks, as plain points" onClick={() => vectorSelectionActions()?.releasePerspective()}>
                Release
              </button>
            </Show>
          </>
        )}
      </Show>
    </>
  );
}

/**
 * Puppet Warp's options (v0.263.0): Stretch, and the commands for the
 * selection's warp. With no warp yet, a hint says how to start one.
 */
function PuppetOptions() {
  const info = () => vectorSelectionActions()?.puppetInfo() ?? null;
  const cmd = (k: 'remove-pin' | 'reset' | 'remove' | 'expand') => vectorSelectionActions()?.puppetCommand(k);
  return (
    <Show when={info()?.pins} fallback={<span class="toolbar__label" data-testid="puppet-hint">Puppet Warp: select shapes, then tap on them to add pins</span>}>
      <span class="toolbar__label" data-testid="puppet-count">
        {info()!.pins} pin{info()!.pins === 1 ? '' : 's'}
      </span>
      <label class="toolbar__control" data-tip="Stretch: pins pulled apart stretch the shape. Off: the shape bends and keeps its size, like rubber over a frame">
        <input type="checkbox" checked={!!info()?.stretch} data-testid="puppet-stretch" onChange={(e) => vectorSelectionActions()?.setPuppetStretch(e.currentTarget.checked)} />
        Stretch
      </label>
      <button class="button" disabled={(info()?.picked ?? -1) < 0} data-testid="puppet-remove-pin" data-tip="Remove the picked pin (or Alt-click a pin; Delete removes the picked pin)" onClick={() => cmd('remove-pin')}>
        Remove pin
      </button>
      <button class="button" data-testid="puppet-reset" data-tip="Reset: every pin back where it was put; the shape unbent, the pins kept" onClick={() => cmd('reset')}>
        Reset
      </button>
      <button class="button" data-testid="puppet-remove" data-tip="Remove the warp and its pins from the selected shapes" onClick={() => cmd('remove')}>
        Remove
      </button>
      <button class="button" data-testid="puppet-expand" data-tip="Expand: make the warped outline the shape's own points (no longer editable as a warp)" onClick={() => cmd('expand')}>
        Expand
      </button>
    </Show>
  );
}

/**
 * Distort's options (v0.261.0): the lattice kind and mesh size, and Reset /
 * Expand for the selection's distortion. With a distortion selected, a new
 * kind or size changes it (keeping its look as far as the new grid can);
 * otherwise they set what the next distortion starts with.
 */
function DistortOptions() {
  const info = () => vectorSelectionActions()?.distortInfo() ?? null;
  const mode = (): EnvelopeMode => info()?.mode ?? toolState.distortMode;
  const rows = () => info()?.rows ?? toolState.distortRows;
  const cols = () => info()?.cols ?? toolState.distortCols;
  const apply = (m: EnvelopeMode, r: number, c: number) => {
    setDistortLattice(m, r, c);
    if (info()) vectorSelectionActions()?.relatticeDistort(m, toolState.distortRows, toolState.distortCols);
  };
  return (
    <>
      <select
        class="brush-panel__select"
        value={mode()}
        aria-label="Distort kind"
        data-testid="distort-mode"
        title="Free: four corners. Perspective: four corners, straight lines stay straight. Mesh: a grid of points"
        onChange={(e) => apply(e.currentTarget.value as EnvelopeMode, rows(), cols())}
      >
        <option value="free">Free distort</option>
        <option value="perspective">Perspective</option>
        <option value="mesh">Mesh</option>
      </select>
      <Show when={mode() === 'mesh'}>
        <label class="toolbar__control" data-tip="Mesh rows (1–8)">
          Rows
          <input class="toolbar__value toolbar__value--edit" type="number" min="1" max="8" step="1" value={rows()} data-testid="distort-rows" onChange={(e) => apply('mesh', Number(e.currentTarget.value), cols())} />
        </label>
        <label class="toolbar__control" data-tip="Mesh columns (1–8)">
          Cols
          <input class="toolbar__value toolbar__value--edit" type="number" min="1" max="8" step="1" value={cols()} data-testid="distort-cols" onChange={(e) => apply('mesh', rows(), Number(e.currentTarget.value))} />
        </label>
      </Show>
      <button class="button" disabled={!info()} data-testid="distort-reset" data-tip="Reset: take the distortion off the selected shapes" onClick={() => vectorSelectionActions()?.resetDistort()}>
        Reset
      </button>
      <button class="button" disabled={!info()} data-testid="distort-expand" data-tip="Expand: make the distorted outline the shape's own points (no longer editable as a distortion)" onClick={() => vectorSelectionActions()?.expandDistort()}>
        Expand
      </button>
    </>
  );
}
