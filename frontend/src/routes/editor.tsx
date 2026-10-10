import { A, Navigate, useNavigate, useParams } from '@solidjs/router';
import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import type { Component, JSX } from 'solid-js';
import { createEffect, createResource, createSignal, For, lazy, onCleanup, onMount, Show } from 'solid-js';
import Circle from 'lucide-solid/icons/circle';
import CircleHelp from 'lucide-solid/icons/circle-help';
import Film from 'lucide-solid/icons/film';
import MonitorPlay from 'lucide-solid/icons/monitor-play';
import Square from 'lucide-solid/icons/square';
import ImageDown from 'lucide-solid/icons/image-down';
import Scaling from 'lucide-solid/icons/scaling';
import Image from 'lucide-solid/icons/image';
import PanelsTopLeft from 'lucide-solid/icons/panels-top-left';
import AlignCenterHorizontal from 'lucide-solid/icons/align-center-horizontal';
import Pin from 'lucide-solid/icons/pin';
import Minimize2 from 'lucide-solid/icons/minimize-2';
import MoreHorizontal from 'lucide-solid/icons/more-horizontal';
import Moon from 'lucide-solid/icons/moon';
import Save from 'lucide-solid/icons/save';
import Cloud from 'lucide-solid/icons/cloud';
import Camera from 'lucide-solid/icons/camera';
import SwatchBook from 'lucide-solid/icons/swatch-book';
import Settings from 'lucide-solid/icons/settings';
import { formatCombo } from '../input/keybindings';
import Sun from 'lucide-solid/icons/sun';
import Folder from 'lucide-solid/icons/folder';
import Adjustments from '../components/adjustments/adjustments';
import ViewMenu from '../components/view-menu/view-menu';
import ToolMenu from '../components/tool-menu/tool-menu';
import AlignPanel from '../components/align-panel/align-panel';
import PropertiesPanel from '../components/properties-panel/properties-panel';
import FloatGroupWindow from '../components/dock/float-group-window';
import { rendersOwnWindow } from '../state/panel-host';
import AppLogo from '../components/app-logo/app-logo';
import BrushHud from '../components/brush-hud/brush-hud';
import ColorDropHud from '../components/color-drop/color-drop-hud';
import TextPanel from '../components/text-panel/text-panel';
import ReferenceWindow from '../components/reference-window/reference-window';
import PalettePanel from '../components/palette-panel/palette-panel';
import CopyPasteMenu from '../components/copy-paste-menu/copy-paste-menu';
import { PathMenu, StrokePathDialog } from '../components/path-ops/path-ops';
import AnimationBar from '../components/animation-bar/animation-bar';
import { animationState, seedAnimation, setAnimationEnabled } from '../state/animation-store';
import { loadReference } from '../state/reference-store';
import PaintCanvas from '../components/canvas/paint-canvas';
import DocumentTabs from '../components/document-tabs/document-tabs';
import HelpDialog from '../components/help-dialog/help-dialog';
import OnboardingTour from '../components/onboarding-tour/onboarding-tour';
import LayerPanel from '../components/layer-panel/layer-panel';
import SettingsDialog from '../components/settings-dialog/settings-dialog';
import LayerStyleHost from '../components/layer-styles/layer-style-dialog';
import {
  combosFor,
  settingsState,
  toggleForceSizePressure,
  toggleForceOpacityPressure,
} from '../state/settings-store';
import StatusBar from '../components/status-bar/status-bar';
import Toolbar from '../components/toolbar/toolbar';
import type { InitialNode } from '../engine/paint-engine';
import { compositeToCanvas, documentState, exportHappyPaint, exportPsd, fillsReady, flushSaves, leaveDocument, setDocumentName, setOpenDocument, stayOnDocument } from '../state/document-store';
import { HAPPYPAINT_EXT, HAPPYPAINT_MIME } from '../storage/happypaint-file';
import { BOOK_EXT } from '../storage/happypaint-book';
import { exportBook } from '../storage/export-book';
import { openDocumentTab, rememberTabName } from '../state/tabs-store';
import { closeProject, openProject, projectState } from '../state/project-store';
import PageBar from '../components/page-bar/page-bar';
import { importHappyPaintBlob } from '../storage/import-document';
import { isCloudStorageAvailable } from '../storage/cloud';
import { PSD_EXT, PSD_MIME } from '../storage/psd-file';
import { encodePpm } from '../storage/netpbm';

const CloudStorageDialog = lazy(() => import('../components/cloud-storage-dialog/cloud-storage-dialog'));
const CameraCapture = lazy(() => import('../components/camera-capture/camera-capture'));
import { isCameraAvailable } from '../utils/camera';
import { insertImageBlob } from '../state/clipboard-store';
import { colorState, setHex, togglePicker } from '../state/color-store';
import { flashNotice, isCompact, isTopbarCramped, setBrushPanelOpen, setLayersPanelOpen, toggleAlignPanel, togglePropertiesPanel, toggleChrome, toggleDocProps, toggleHelp, toggleLayersPanel, togglePalettes, toggleReference, toggleSettings, toggleTheme, uiState } from '../state/ui-store';
import { dockPreview, dockWidth, floatGroups, panelOpenSaved, panelsDockedTo, placement, resetPanelLayout, savePanelOpen, toolsDockSide } from '../state/dock-store';
import { brushLibraryOpen } from '../components/brush-panel/brush-library';
import DockZone from '../components/dock/dock-zone';
import { recordingState, toggleRecording, toggleScreenCapture } from '../state/recording-store';
import { replayState, setReplayListOpen } from '../state/replay-store';
import RecordingsDialog from '../components/recordings/recordings-dialog';
import ReplayBar from '../components/recordings/replay-bar';
import { viewportState } from '../state/viewport-store';
import { applyStoredGuides } from '../state/guides-store';
import { setTool, toolState } from '../state/tool-store';
import type { Tool } from '../state/tool-store';
import {
  applyBrush,
  brushState,
  restoreToolMemory,
  setOpacity,
  setSize,
  setStabilizer,
  setStabilizerAmount,
  setTipAngleDeg,
} from '../state/brush-store';
import { resolveBrush } from '../components/brush-panel/brush-groups-section';
import { brushThumbnail } from '../components/brush-panel/brush-thumbnail';
import AngleDial from '../components/brush-panel/angle-dial';
import type { BrushSettings } from '../engine/brush/brush-presets';
import Spline from 'lucide-solid/icons/spline';
import PenTool from 'lucide-solid/icons/pen-tool';
import { openBrushLibrary } from '../components/brush-panel/brush-library';
import type { ColorDepth, ColorSpace } from '../engine/renderer/gl-utils';
import { DEFAULT_COLOR_DEPTH, DEFAULT_COLOR_SPACE } from '../engine/renderer/gl-utils';
import { DEFAULT_DPI, getDocument } from '../storage/document-db';
import { loadLastUsed } from '../state/last-used';
import { setDocumentDpi, setDocumentPaper } from '../state/document-store';
import { tilesToBitmap } from '../storage/tile-pixels';
import { storedTileExtent } from '../storage/stored-extent';
import { blobToBitmap } from '../storage/decode-image';
import { decodeHeightField } from '../engine/wet/height-codec';
import type { StoredWorkspace } from '../storage/document-db';
import { embedDpi } from '../utils/image-dpi';
import { embedIcc } from '../utils/image-icc';
import { encodeCmykTiff } from '../utils/tiff-cmyk';
import {
  clearPressProfile,
  loadPressProfileFile,
  pressProfile,
  requirePressProfile,
} from '../state/press-profile-store';
import { separateThroughLut } from '../engine/color/press-profile';
import { noteRouteProgress } from '../utils/route-progress';
import { mapPool } from '../utils/map-pool';

/** Layers decoded in parallel when a drawing opens (see mapPool). */
const LAYER_DECODE_CONCURRENCY = 2;

/**
 * Editor — the painting workspace for one saved document (`/editor/:id`).
 * Loads layers from IndexedDB, autosaves via the canvas, exports PNG/JPEG.
 */

/** A number field's value, NaN while it is empty (cleared to retype) so the
 *  store's NaN guard ignores it instead of reading 0. */
const fieldNumber = (v: string): number => (v.trim() === '' ? NaN : Number(v));

const activeBrushName = (): string => resolveBrush(brushState.presetId)?.name ?? 'Custom brush';

/**
 * The active brush's sample-stroke icon for the topbar — the same cached
 * thumbnail as its brush-library tile (it shows the brush as saved, not live
 * tweaks). Null without WebGL2 or for an unsaved custom brush; the button falls
 * back to the library glyph.
 */
const activeBrushThumb = (): string | null => {
  const b = resolveBrush(brushState.presetId);
  return b ? brushThumbnail(b.id, b.settings) : null;
};

interface LoadedDoc {
  id: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
  depth: ColorDepth;
  colorSpace: ColorSpace;
  paper?: { grainId: string; scale?: number; strength: number };
  wetModel?: number;
  /** New-doc background (hex or 'transparent'); used only on first open. */
  background?: string;
  /** Animation Assist settings (absent = never used). */
  animation?: import('../storage/document-db').StoredAnimation;
  /** Drawing guides (absent = never set up). */
  guides?: import('../storage/document-db').StoredGuides;
  /** Saved selections (v0.194.0). */
  savedSelections?: import('../engine/selection/saved-selection').StoredSavedSelection[];
  layers: InitialNode[];
  /** Saved working state ("pick up where you left off"); absent on old docs. */
  workspace?: StoredWorkspace;
  /** The book this page belongs to (v0.176.0); absent = a plain drawing. */
  projectId?: string;
}

async function loadDoc(id: string): Promise<LoadedDoc | null> {
  const stored = await getDocument(id);
  if (!stored) return null;
  noteRouteProgress();
  // Save the drawing being left while the stores still describe it — the
  // lines below replace its tool, brush, colour and reference, and the canvas
  // showing it is still mounted (round 21: switching files lost recent work).
  const leaving = documentState.documentId !== null && documentState.documentId !== id;
  if (leaving) await leaveDocument();
  try {
    return await applyLoadedDoc(stored);
  } catch (err) {
    if (leaving) stayOnDocument();
    throw err;
  }
}

async function applyLoadedDoc(
  storedAsSaved: NonNullable<Awaited<ReturnType<typeof getDocument>>>,
): Promise<LoadedDoc | null> {
  // Rescue a drawing saved with the wrong size (up to v0.185.0 a late save
  // could record another drawing's width/height): if its tiles reach past the
  // recorded size, open it big enough to hold them instead of dropping them.
  // The next save records the real size. See storage/stored-extent.ts.
  let stored = storedAsSaved;
  const reach = await storedTileExtent(stored.data.layers).catch(() => ({ width: 0, height: 0 }));
  noteRouteProgress();
  if (reach.width > stored.meta.width || reach.height > stored.meta.height) {
    const width = Math.max(stored.meta.width, reach.width);
    const height = Math.max(stored.meta.height, reach.height);
    console.warn(`[load] ${stored.meta.id} was stored as ${stored.meta.width}×${stored.meta.height} but its tiles reach ${reach.width}×${reach.height} — opening at ${width}×${height}`);
    stored = { ...stored, meta: { ...stored.meta, width, height } };
    flashNotice(`This drawing had been saved at the wrong size — restored to ${width} × ${height}. Check the edges; trim the canvas if it is too big.`, 8000);
  }
  // Restore the document's reference image + view state (global store).
  void loadReference(stored.data.reference);

  // Workspace restore, store-side pieces (the canvas applies viewport +
  // active layer itself once it mounts): tool, brush, color. The brush is a
  // full settings snapshot, so it restores faithfully even if the custom
  // brush it came from was deleted since. A document without its own saved
  // workspace (fresh from New, or pre-v0.131) starts from the app-level
  // last-used tool/brush/colour instead of hardcoded defaults — "new canvas,
  // same brush in hand" across reloads.
  const ws = stored.meta.workspace ?? loadLastUsed() ?? undefined;
  if (ws?.tool) setTool(ws.tool as Tool);
  if (ws?.brush?.settings) {
    applyBrush({
      ...(ws.brush.settings as unknown as BrushSettings),
      id: ws.brush.presetId || undefined,
    });
  }
  if (ws?.colorHex) setHex(ws.colorHex);
  // Unconditional: clears the memory when the document has none saved, so the
  // previously open document's eraser size can't leak into this one. Must come
  // after setTool/applyBrush, which both touch the live size.
  restoreToolMemory(ws?.sizeByTool, ws?.opacityByTool, ws?.brushByTool);

  const decodeNode = async (n: (typeof stored.data.layers)[number]): Promise<InitialNode | null> => {
    const common = {
      // Keep the stored id: `InitialNode.id` is "preserved on load when
      // present", and without it every layer is minted a fresh UUID on open,
      // so the workspace's remembered `activeLayerId` can never match again.
      id: n.id,
      name: n.name,
      visible: n.visible,
      opacity: n.opacity,
      blendMode: n.blendMode,
      clipped: n.clipped ?? false,
      locked: n.locked ?? false,
      alphaLock: n.alphaLock ?? false,
      metallic: n.metallic,
      inheritAlpha: n.inheritAlpha ?? false,
      ...animMetaOf(n),
      ...panelMetaOf(n),
      ...labelMetaOf(n),
      // Back-compat: old docs stored a single `text`; lift into `texts`.
      texts: n.texts ?? (n.text ? [n.text] : undefined),
      paths: n.paths,
      adjustmentKind: n.adjustmentKind,
      adjustmentParams: n.adjustmentParams,
      filters: n.filters,
      styles: n.styles,
      maskEnabled: n.maskEnabled,
    };
    if (n.children) {
      const children: InitialNode[] = [];
      for (const c of n.children) {
        const decoded = await decodeNode(c);
        if (decoded) children.push(decoded);
      }
      return { ...common, children };
    }
    // Adjustment layers carry no pixels — rebuild from the recipe alone.
    if (n.adjustmentKind) return { ...common };
    try {
      const maskBitmap = n.maskTiles
        ? ((await tilesToBitmap(n.maskTiles, stored.meta.width, stored.meta.height).catch(() => null)) ?? undefined)
        : n.maskPng
          ? await blobToBitmap(n.maskPng).catch(() => undefined)
          : undefined;
      const maskTilePrime = n.maskTiles?.filter(
        (t): t is { key: number; hash: string; png: Blob } => !!t.hash,
      );
      // Impasto relief (v0.143.0+): decode the packed height PNG so thick-paint
      // lighting is rebuilt into the HeightRenderer on load.
      const heightField = n.heightPng
        ? ((await decodeHeightField(n.heightPng, stored.meta.width, stored.meta.height)) ?? undefined)
        : undefined;
      // Off-canvas pixels (round 22). A bad chunk loses only them, not the layer.
      const overflow = n.overflow
        ? await blobToBitmap(n.overflow.png)
            .then((bitmap) => ({ rect: n.overflow!.rect, bitmap, png: n.overflow!.png }))
            .catch(() => undefined)
        : undefined;
      // Tiled form (v0.134.4+): compose the stored tiles into one bitmap and
      // prime the engine's save cache so the first autosave re-encodes nothing.
      if (n.tiles) {
        const bitmap =
          (await tilesToBitmap(n.tiles, stored.meta.width, stored.meta.height)) ?? undefined;
        const tilePrime = n.tiles.filter((t): t is { key: number; hash: string; png: Blob } => !!t.hash);
        return { ...common, bitmap, maskBitmap, tilePrime, maskTilePrime, heightField, overflow };
      }
      if (!n.png) return null;
      const bitmap = await blobToBitmap(n.png);
      return { ...common, bitmap, maskBitmap, heightField, overflow };
    } catch {
      // Corrupt layer blob — skip it rather than refusing to open the doc.
      return null;
    }
  };

  // Two layers decode at a time: one at a time left the decoder idle between
  // layers; more would hold several layers' decoded tiles in memory at once.
  // A big drawing can take longer than the stuck-route watchdog's window to
  // decode, so each layer that lands is reported to it.
  const decodedNodes = await mapPool(stored.data.layers, LAYER_DECODE_CONCURRENCY, decodeNode, () => noteRouteProgress());
  const layers: InitialNode[] = decodedNodes.filter((n): n is InitialNode => !!n);
  return {
    id: stored.meta.id,
    name: stored.meta.name,
    width: stored.meta.width,
    height: stored.meta.height,
    dpi: stored.meta.dpi ?? DEFAULT_DPI,
    // Pre-selector docs default to 16-bit float (the prior global behavior).
    depth: stored.meta.depth ?? DEFAULT_COLOR_DEPTH,
    colorSpace: stored.meta.colorSpace ?? DEFAULT_COLOR_SPACE,
    paper: stored.meta.paper,
    wetModel: stored.meta.wetModel,
    background: stored.meta.background,
    animation: stored.meta.animation,
    guides: stored.meta.guides,
    savedSelections: stored.meta.savedSelections,
    layers,
    workspace: stored.meta.workspace,
    projectId: stored.meta.projectId ?? undefined,
  };
}

const SAVE_LABEL = { saved: 'Saved', saving: 'Saving…', dirty: 'Unsaved', error: 'Save failed' };

const Editor: Component = () => {
  const params = useParams();
  const navigate = useNavigate();
  const [loaded] = createResource(() => params.id, loadDoc);
  // Seed Animation Assist state from the document meta (reset for fresh docs).
  createEffect(() => {
    const doc = loaded();
    if (doc) seedAnimation(doc.animation);
  });
  // Opening a document puts it in the tab strip (and activates it if it was
  // already there). Harmless when the strip is switched off — the list is just
  // never drawn, and is there the moment the setting is turned on.
  createEffect(() => {
    const doc = loaded();
    if (doc) openDocumentTab(doc.id, doc.name);
  });
  /**
   * Opening a page loads its book; opening a plain drawing closes whatever book
   * was open. Keyed on the id rather than done once, because turning a page IS
   * a document load — and the book only needs re-reading when you arrive from
   * somewhere else, so a turn within the same book skips the storage round trip.
   */
  createEffect(() => {
    const doc = loaded();
    if (!doc) return;
    if (!doc.projectId) {
      if (projectState.id) closeProject();
      return;
    }
    if (projectState.id !== doc.projectId) void openProject(doc.projectId);
  });
  // …and the label follows a rename, so the strip never shows a stale title.
  createEffect(() => {
    const id = documentState.documentId;
    if (id) rememberTabName(id, documentState.documentName);
  });
  // Paper is changeable on an existing document (v0.136.4): the override
  // shadows the loaded value once the user picks a new paper in Document
  // properties. `undefined` = untouched; `null` = explicitly Smooth.
  //
  // Every override here is tagged with the document it was made in and only
  // applies to that one. The DPI and paper overrides used to be plain signals
  // that were never reset, so after changing DPI in one drawing, every drawing
  // opened next in the session showed — and saved — that DPI (found with the
  // crop-on-reopen report, 2026-09-29). A tag can't go stale the way a reset
  // can: the next drawing's canvas is built during render, before any effect
  // could have cleared it.
  const ownOverride = <T,>(o: { id: string; v: T } | null): { v: T } | null =>
    o && o.id === loaded()?.id ? o : null;
  const [paperOverride, setPaperOverride] = createSignal<{
    id: string;
    v: { grainId: string; scale?: number; strength: number } | null;
  } | null>(null);
  const effectivePaper = () => {
    const o = ownOverride(paperOverride());
    return o ? (o.v ?? undefined) : loaded()?.paper;
  };
  const changePaper = (paper: { grainId: string; scale?: number; strength: number } | undefined) => {
    const id = loaded()?.id;
    if (id) setPaperOverride({ id, v: paper ?? null });
    setDocumentPaper(paper);
  };

  // DPI is print-resolution metadata (pixels never change) — editable from
  // Document properties. Same override pattern as paper so the running
  // editor, autosave and exports all see the new value immediately.
  const [dpiOverride, setDpiOverride] = createSignal<{ id: string; v: number } | null>(null);
  const effectiveDpi = () => ownOverride(dpiOverride())?.v ?? loaded()?.dpi ?? DEFAULT_DPI;
  const changeDpi = (dpi: number) => {
    const clamped = Math.min(1200, Math.max(1, Math.round(dpi)));
    const id = loaded()?.id;
    if (id) setDpiOverride({ id, v: clamped });
    setDocumentDpi(clamped);
  };


  // Panel open-state restore (docked/floating panels are workspace furniture
  // and must survive a reload; the anchored popover and the centred modal
  // stay transient). Persist changes back so the next launch matches.
  onMount(() => {
    if (isCompact()) return; // compact keeps its drawer defaults
    setLayersPanelOpen(panelOpenSaved('layers'));
    if (placement('brush').kind !== 'home' && panelOpenSaved('brush')) setBrushPanelOpen(true);
    if (placement('library').kind !== 'home' && panelOpenSaved('library')) openBrushLibrary();
    if (placement('reference').kind !== 'home' && panelOpenSaved('reference')) toggleReference(true);
    if ((placement('color').kind === 'dock' || placement('color').kind === 'group') && panelOpenSaved('color')) togglePicker(true);
    if (placement('palettes').kind !== 'home' && panelOpenSaved('palettes')) togglePalettes(true);
    if (placement('align').kind !== 'home' && panelOpenSaved('align')) toggleAlignPanel(true);
    if (placement('properties').kind !== 'home' && panelOpenSaved('properties')) togglePropertiesPanel(true);
  });
  createEffect(() => savePanelOpen('layers', uiState.layersPanelOpen));
  createEffect(() => savePanelOpen('brush', uiState.brushPanelOpen));
  createEffect(() => savePanelOpen('library', brushLibraryOpen()));
  createEffect(() => savePanelOpen('reference', uiState.referenceOpen));
  createEffect(() => savePanelOpen('color', colorState.pickerOpen));
  createEffect(() => savePanelOpen('palettes', uiState.palettesOpen));
  createEffect(() => savePanelOpen('align', uiState.alignOpen));
  createEffect(() => savePanelOpen('properties', uiState.propertiesOpen));
  // The guided tour is opt-in only (v0.176.5). It used to auto-start on the
  // first editor visit, which meant every new canvas opened behind a dimmed
  // overlay the artist had to dismiss before drawing — the one thing they came
  // to do. It is still one tap away: Help (?) → "Take the tour".
  // The header's real height, published as --topbar-h so the tool strip (and
  // its docked rail) can start below it instead of at a fixed guess. It grows
  // a row on narrow windows, so it's measured rather than assumed.
  let topbarEl: HTMLElement | undefined;
  const [topbarH, setTopbarH] = createSignal(52);
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (topbarEl) setTopbarH(Math.round(topbarEl.getBoundingClientRect().height));
    });
    const attach = () => {
      if (topbarEl) {
        ro.observe(topbarEl);
        setTopbarH(Math.round(topbarEl.getBoundingClientRect().height));
      }
    };
    attach();
    createEffect(() => {
      void uiState.chromeHidden; // the header unmounts in zen mode
      queueMicrotask(attach);
    });
    onCleanup(() => ro.disconnect());
  });

  const [cloudOpen, setCloudOpen] = createSignal(false);
  const [cloudMode, setCloudMode] = createSignal<'save' | 'load'>('save');
  const [cameraOpen, setCameraOpen] = createSignal(false);
  // Live document size: starts at the loaded dimensions but a canvas resize
  // overrides it (the engine keeps the real bitmaps; this just reflows the UI).
  // Tagged with its document like the DPI/paper overrides above. It used to be
  // cleared on the URL change, which dropped a resized drawing back to its old
  // size while its canvas was still on screen — and, until v0.186.0, still
  // saving from these props (saves now read the engine).
  const [sizeOverride, setSizeOverride] = createSignal<{ id: string; v: { w: number; h: number } } | null>(null);
  const docW = () => ownOverride(sizeOverride())?.v.w ?? loaded()?.width ?? 0;
  const docH = () => ownOverride(sizeOverride())?.v.h ?? loaded()?.height ?? 0;
  // Header slot the Toolbar teleports its brush-dynamics / grid / image controls
  // into (a signal so the Portal mounts reactively once the ref is set).
  const [headerToolsEl, setHeaderToolsEl] = createSignal<HTMLDivElement>();

  // Export dialog (PNG/JPEG + scale + quality).
  const [exportOpen, setExportOpen] = createSignal(false);
  const [exportFormat, setExportFormat] = createSignal<'png' | 'jpeg' | 'tiff' | 'psd' | 'ppm'>('png');
  const [ppmAscii, setPpmAscii] = createSignal(false);
  const [exportScale, setExportScale] = createSignal(100);
  const [exportQuality, setExportQuality] = createSignal(92);

  // ── App-drawn pen cursor ──
  // On Linux/Wayland, Chromium often stops painting the system cursor for a
  // tablet pen while it hovers our own surfaces (the page is treated as a
  // drawing target), so the pointer "disappears" over the panels/menus even
  // though hover still works. We draw our own dot that follows the pen across
  // the whole editor. It's suppressed over the canvas when a brush-type tool is
  // active, since the brush ring already shows there (keeps drawing feel intact).
  const [penPos, setPenPos] = createSignal<{ x: number; y: number } | null>(null);
  onMount(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'pen') {
        setPenPos(null); // mouse/touch shows the normal cursor — hide the pen dot
        return;
      }
      const t = e.target as Element | null;
      const overCanvasBrush =
        !!t?.classList?.contains('paint-canvas') &&
        (toolState.tool === 'brush' ||
          toolState.tool === 'eraser' ||
          toolState.tool === 'smudge' ||
          toolState.tool === 'mixer');
      setPenPos(overCanvasBrush ? null : { x: e.clientX, y: e.clientY });
    };
    const hide = () => setPenPos(null);
    const onOut = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && !e.relatedTarget) hide(); // pen left the window
    };
    window.addEventListener('pointermove', onMove, { passive: true, capture: true });
    window.addEventListener('pointerdown', onMove, { passive: true, capture: true });
    window.addEventListener('pointerout', onOut, { passive: true });
    window.addEventListener('blur', hide);
    onCleanup(() => {
      window.removeEventListener('pointermove', onMove, { capture: true });
      window.removeEventListener('pointerdown', onMove, { capture: true });
      window.removeEventListener('pointerout', onOut);
      window.removeEventListener('blur', hide);
    });
  });

  createEffect(() => {
    const doc = loaded();
    if (doc) {
      setOpenDocument(doc.id, doc.name, doc.width, doc.height);
      // Restore this document's guides, replacing the previous document's.
      // `applyStoredGuides` resets first, so a document that never set any up
      // starts clean rather than inheriting the last one's — and the transient
      // edit modes are always cleared, since those suspend painting and would
      // leave the pen looking dead (every tap consumed) on a touch device.
      applyStoredGuides(doc.guides);
    }
  });

  // ── Topbar overflow ("More") menu ──
  // On compact viewports the ~8 secondary topbar actions collapse into a single
  // kebab so the row never overflows a phone/tablet-portrait screen. The same
  // descriptors render as inline icon buttons on desktop.
  const [moreOpen, setMoreOpen] = createSignal(false);
  let moreRef: HTMLDivElement | undefined;
  onMount(() => {
    const onDown = (e: PointerEvent) => {
      if (moreRef && !moreRef.contains(e.target as Node)) setMoreOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    onCleanup(() => window.removeEventListener('pointerdown', onDown));
  });

  interface TopbarAction {
    label: string;
    icon: () => JSX.Element;
    onClick: () => void;
    active?: boolean;
    /** Extra classes for the inline icon-button (e.g. the red record dot). */
    cls?: Record<string, boolean>;
  }
  const secondaryActions = (): TopbarAction[] => [
    {
      label: recordingState.recording
        ? `Stop recording · ${recordingState.count} steps`
        : 'Record drawing (replay / time-lapse)',
      icon: () =>
        recordingState.recording ? (
          <Square size={15} fill="currentColor" />
        ) : (
          <Circle size={16} fill="currentColor" />
        ),
      onClick: () => toggleRecording(),
      active: recordingState.recording,
      cls: { 'record-btn': true, 'is-recording': recordingState.recording },
    },
    { label: 'Replays — play back / download recordings', icon: () => <Film size={18} />, onClick: () => setReplayListOpen(true) },
    { label: 'Save .happypaint (full document — layers, blend modes)', icon: () => <Save size={18} />, onClick: () => void saveHappyPaint() },
    ...(projectState.id
      ? [{ label: 'Save book (.happypaint-book — every page)', icon: () => <Save size={18} />, onClick: () => void saveBook() }]
      : []),
    ...(isCloudStorageAvailable()
      ? [
          {
            label: 'Google Drive — save / open in the cloud',
            icon: () => <Cloud size={18} />,
            onClick: () => {
              setCloudMode('save');
              setCloudOpen(true);
            },
          } as TopbarAction,
        ]
      : []),
    { label: 'Export… (PNG · JPEG · TIFF · PSD)', icon: () => <ImageDown size={18} />, onClick: () => setExportOpen(true) },
    {
      label: 'Canvas size — resize, trim or scale the artboard',
      icon: () => <Scaling size={18} />,
      onClick: () => toggleDocProps(true),
    },
    ...(isCameraAvailable()
      ? [
          {
            label: 'Insert a photo from the camera',
            icon: () => <Camera size={18} />,
            onClick: () => setCameraOpen(true),
          } as TopbarAction,
        ]
      : []),
    {
      label: uiState.referenceOpen ? 'Hide reference window' : 'Reference image (colour-pick)',
      icon: () => (
        <span style={{ position: 'relative', display: 'inline-flex' }}>
          <Image size={18} />
          <Pin
            size={11}
            style={{ position: 'absolute', top: '-4px', right: '-5px', transform: 'rotate(20deg)' }}
            fill="currentColor"
          />
        </span>
      ),
      onClick: () => toggleReference(),
    },
    {
      label: 'Reset panel layout (dock floating panels)',
      icon: () => <PanelsTopLeft size={18} />,
      onClick: () => {
        resetPanelLayout();
        flashNotice('Panel layout reset');
      },
    },
    { label: 'Shortcuts & gestures (?)', icon: () => <CircleHelp size={18} />, onClick: () => toggleHelp() },
    {
      label: uiState.theme === 'dark' ? 'Light theme' : 'Dark theme',
      icon: () => (uiState.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />),
      onClick: () => toggleTheme(),
    },
    {
      label: `Settings (${settingsCombo()})`,
      icon: () => <Settings size={18} />,
      onClick: () => toggleSettings(),
    },
  ];

  /** The chord currently opening Settings, for tooltips/menu labels — reads
   * the registry so a rebind in Settings ▸ View is reflected everywhere. */
  const settingsCombo = (): string => formatCombo(combosFor('toggle-settings')[0] ?? '');

  const exportImage = async (type: 'png' | 'jpeg', scalePct = 100, quality = 92) => {
    // `surface: true` — an image export is what the artist sees, paper tooth
    // and impasto relief included (v0.155.0; they used to be screen-only).
    // A pattern fill whose imported image hasn't decoded would export as nothing.
    if (!fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
    const composite = compositeToCanvas({ surface: true });
    if (!composite) return;
    const scale = scalePct / 100;
    const w = Math.max(1, Math.round(composite.width * scale));
    const h = Math.max(1, Math.round(composite.height * scale));
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d')!;
    // JPEG has no alpha — flatten onto white instead of black.
    if (type === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(composite, 0, 0, w, h);
    const raw = await new Promise<Blob | null>((resolve) =>
      out.toBlob(resolve, type === 'png' ? 'image/png' : 'image/jpeg', quality / 100),
    );
    if (!raw) return;
    // Print metadata: DPI (physical size) + an ICC profile naming the colour
    // space, so Photoshop / print drivers stop assuming instead of knowing.
    const withDpi = await embedDpi(raw, effectiveDpi());
    const blob = await embedIcc(withDpi, loaded()?.colorSpace ?? 'srgb');
    downloadBlob(blob, `${documentState.documentName || 'drawing'}.${type === 'png' ? 'png' : 'jpg'}`);
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  // Netpbm PPM: the plainest possible interchange format (raw RGB, no
  // compression) — what graphics/CV tooling and course assignments read. No
  // alpha, so flatten onto white like the print path does.
  const exportPpm = (scalePct = 100, ascii = false) => {
    // A pattern fill whose imported image hasn't decoded would export as nothing.
    if (!fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
    const composite = compositeToCanvas({ surface: true });
    if (!composite) return;
    const scale = scalePct / 100;
    const w = Math.max(1, Math.round(composite.width * scale));
    const h = Math.max(1, Math.round(composite.height * scale));
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(composite, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    downloadBlob(encodePpm(rgba, w, h, ascii), `${documentState.documentName || 'drawing'}.ppm`);
  };

  // CMYK TIFF for print hand-off: flatten onto white (print has no alpha),
  // separate through engine/color/cmyk (GCR + 300% ink limit), wrap in TIFF.
  const exportCmykTiff = (scalePct = 100) => {
    // A pattern fill whose imported image hasn't decoded would export as nothing.
    if (!fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
    const composite = compositeToCanvas({ surface: true });
    if (!composite) return;
    const scale = scalePct / 100;
    const w = Math.max(1, Math.round(composite.width * scale));
    const h = Math.max(1, Math.round(composite.height * scale));
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(composite, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    // Separate through the active press: a loaded profile's B2A table
    // (colorimetric, and the profile is embedded so prepress reads the intent)
    // or the built-in model's baked table — the same one Print preview shows.
    const pp = requirePressProfile();
    const blob = encodeCmykTiff(rgba, w, h, effectiveDpi(), {
      cmyk: separateThroughLut(pp, rgba),
      icc: pp.bytes ?? undefined,
    });
    downloadBlob(blob, `${documentState.documentName || 'drawing'}.tif`);
  };

  // Save the native .happypaint document — File System Access where available
  // (real Save dialog), download fallback elsewhere (Firefox/Safari).
  /** Save a Blob via the File System Access picker, falling back to a download. */
  const saveBlob = async (blob: Blob, ext: string, description: string, mime: string) => {
    const safe = (documentState.documentName || 'drawing').replace(/[\\/:*?"<>|]/g, '_');
    return saveBlobNamed(blob, `${safe}${ext}`, description, mime, ext);
  };

  /** As `saveBlob`, but for a file whose name is not the document's — a book is
   *  named after the project, not after whichever page happens to be open. */
  const saveBlobNamed = async (
    blob: Blob,
    filename: string,
    description: string,
    mime: string,
    ext = filename.slice(filename.lastIndexOf('.')),
  ) => {
    const picker = (window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> })
      .showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: filename,
          types: [{ description, accept: { [mime]: [ext] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return; // user cancelled
        // any other failure → fall through to a plain download
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  // The engine refuses to serialize when its GL context is lost, rather than
  // handing back transparent pixels — so a failed export is a real "we could
  // not read your artwork", and must say so instead of writing an empty file
  // over the one the user picked in the save dialog.
  const exportFailed = (err: unknown) => {
    console.error('[export] failed:', err);
    flashNotice("Couldn't read the artwork to export — try again in a moment.", 5000);
  };

  /**
   * Save the whole book as one `.happypaint-book`.
   *
   * The open page is flushed first: pages are encoded from STORAGE, so a stroke
   * that has not reached IndexedDB yet would simply not be in the file, with
   * nothing to say so.
   */
  const saveBook = async () => {
    const projectId = projectState.id;
    if (!projectId) return;
    try {
      await flushSaves();
      const out = await exportBook(projectId, __APP_VERSION__);
      if (!out) return;
      const safe = (projectState.name || 'book').replace(/[\\/:*?"<>|]/g, '_');
      await saveBlobNamed(out.blob, `${safe}${BOOK_EXT}`, 'HappyPaint book', 'application/zip');
      if (out.missing > 0)
        flashNotice(
          `Saved ${out.pages} pages. ${out.missing} could not be found and were left out.`,
          6000,
        );
    } catch (err) {
      exportFailed(err);
    }
  };

  const saveHappyPaint = async () => {
    try {
      const blob = await exportHappyPaint();
      if (blob) await saveBlob(blob, HAPPYPAINT_EXT, 'HappyPaint document', HAPPYPAINT_MIME);
    } catch (err) {
      exportFailed(err);
    }
  };

  const savePsd = async () => {
    try {
      const blob = await exportPsd();
      if (blob) await saveBlob(blob, PSD_EXT, 'Photoshop document', PSD_MIME);
    } catch (err) {
      exportFailed(err);
    }
  };

  return (
    <Show when={params.id} fallback={<Navigate href="/" />}>
      <Show
        when={!loaded.error}
        fallback={
          <div class="editor editor--message">
            <p>
              This drawing couldn't be opened — it may be corrupted.{' '}
              <A href="/">Back to gallery</A>
            </p>
          </div>
        }
      >
      <Show
        when={loaded()}
        fallback={
          <div class="editor editor--message">
            <Show when={!loaded.loading} fallback={<p>Loading…</p>}>
              <p>
                Drawing not found. <A href="/">Back to gallery</A>
              </p>
            </Show>
          </div>
        }
      >
        {(doc) => (
          <div
            class="editor"
            style={{
              // The tool dock's default CSS position offsets by this so it
              // never covers a panel docked to the left edge.
              '--left-dock-w': `${
                !isCompact() &&
                !uiState.chromeHidden &&
                panelsDockedTo('left').some((id) =>
                  id === 'layers' ? uiState.layersPanelOpen : uiState.brushPanelOpen,
                )
                  ? dockWidth('left')
                  : 0
              }px`,
              // Stage space reserved for the tool strip when it's pinned to
              // an edge as a rail (rail width tracks the strip's own size).
              '--rail-left': `${
                !isCompact() && !uiState.chromeHidden && toolsDockSide() === 'left'
                  ? (uiState.toolbar.size ?? 90) + 2
                  : 0
              }px`,
              '--rail-right': `${
                !isCompact() && !uiState.chromeHidden && toolsDockSide() === 'right'
                  ? (uiState.toolbar.size ?? 90) + 2
                  : 0
              }px`,
              // How tall the header actually is. The tool strip used to start
              // at a hard-coded 52px, which put it under the header's second
              // row — and the header grows a row when the window is narrow.
              '--topbar-h': `${uiState.chromeHidden ? 0 : topbarH()}px`,
            }}
          >
            <Show when={!uiState.chromeHidden}>
              <header
                ref={topbarEl}
                class="editor__topbar"
                classList={{ 'editor__topbar--compact': isTopbarCramped() }}
              >
                <A class="editor__home" href="/" data-tip="Back to gallery" aria-label="Gallery">
                  <AppLogo size={26} />
                  <span class="beta-tag beta-tag--mini">Beta</span>
                </A>
                {/* Name lives in the topbar on desktop; on compact/tablet it
                    moves into the ≡ menu (Rename) to free room for the brush
                    strip + View/Adjust. */}
                <Show when={!isTopbarCramped()}>
                  <input
                    class="editor__name"
                    value={documentState.documentName}
                    aria-label="Drawing name"
                    onChange={(e) => setDocumentName(e.currentTarget.value.trim() || 'Untitled')}
                  />
                </Show>
                {/* The Shape tool belongs here too: a shape is stroked through the
                    brush engine at exactly this size and opacity, so hiding the
                    strip left no way to set a shape's line weight without
                    switching back to the Brush first. */}
                <Show
                  when={
                    toolState.tool === 'brush' ||
                    toolState.tool === 'eraser' ||
                    toolState.tool === 'smudge' ||
                    toolState.tool === 'mixer' ||
                    toolState.tool === 'shape'
                  }
                >
                  <div class="editor__brushstrip">
                    <button
                      class="button editor__brush-btn"
                      classList={{ 'button--icon': !activeBrushThumb() }}
                      data-tip={`Brushes — ${activeBrushName()}`}
                      aria-label={`Open brush library (current: ${activeBrushName()})`}
                      onClick={() => openBrushLibrary()}
                    >
                      <Show when={activeBrushThumb()} fallback={<SwatchBook size={18} />}>
                        {(src) => <img class="editor__brush-thumb" src={src()} alt="" draggable={false} />}
                      </Show>
                      <span class="editor__brush-name">{activeBrushName()}</span>
                    </button>
                    <label class="toolbar__control" data-tip={`Brush size ( [ smaller · ] larger ) — up to ${settingsState.maxBrushSize}px (Settings)`}>
                      Size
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
                    <label class="toolbar__control" data-tip="Brush opacity">
                      Opacity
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
                        value={Math.round(brushState.opacity * 100)}
                        onInput={(e) => setOpacity(fieldNumber(e.currentTarget.value) / 100)}
                      />
                    </label>
                    {/* Tip angle (artist round 26): turned while painting, so it
                        sits with Size and Opacity rather than only in the panel.
                        A dial, not a slider: a slider here cost 172px and wrapped
                        the topbar on 1366px laptops. Dimmed while Wet > 0: the
                        wet mixer ignores it. */}
                    <div
                      class="toolbar__control editor__angle-control"
                      classList={{ 'is-inert': brushState.wetness > 0 }}
                      data-tip={
                        brushState.wetness > 0
                          ? 'Brush angle — no effect while Wet is above 0 (the wet mixer shapes its own dab)'
                          : 'Brush angle — drag the dial (Shift snaps 15°, double-click resets) or Shift+[ · Shift+]'
                      }
                    >
                      Angle
                      <AngleDial
                        label="Brush angle"
                        value={brushState.tipAngleDeg}
                        onChange={setTipAngleDeg}
                      />
                      <input
                        class="toolbar__value toolbar__value--edit"
                        type="number"
                        min="0"
                        max="360"
                        aria-label="Brush angle in degrees"
                        value={Math.round(brushState.tipAngleDeg)}
                        onInput={(e) => setTipAngleDeg(fieldNumber(e.currentTarget.value))}
                      />
                    </div>
                    <button
                      class="button button--icon editor__stab-toggle"
                      classList={{ 'is-active': brushState.stabilizer }}
                      data-tip={
                        brushState.stabilizer
                          ? `Stabilizer ON (${Math.round(brushState.stabilizerStrength * 100)}%) — pulled-string smoothing for clean inking`
                          : 'Stabilizer off — pulled-string smoothing for clean inking'
                      }
                      aria-label="Toggle brush stabilizer"
                      aria-pressed={brushState.stabilizer}
                      onClick={() => setStabilizer(!brushState.stabilizer)}
                    >
                      <Spline size={18} />
                    </button>
                    {/* Reads 0 while off: the slider is both switch and strength
                        (drag up turns it on, 0 turns it off). */}
                    <label
                      class="toolbar__control editor__stab-control"
                      data-tip="Stabilizer amount — longer string = smoother, laggier line. 0 is off."
                    >
                      <input
                        type="range"
                        min="0"
                        max="100"
                        aria-label="Stabilizer amount"
                        value={brushState.stabilizer ? Math.round(brushState.stabilizerStrength * 100) : 0}
                        onInput={(e) => setStabilizerAmount(Number(e.currentTarget.value) / 100)}
                      />
                      <input
                        class="toolbar__value toolbar__value--edit"
                        type="number"
                        min="0"
                        max="100"
                        aria-label="Stabilizer amount"
                        value={brushState.stabilizer ? Math.round(brushState.stabilizerStrength * 100) : 0}
                        onInput={(e) => setStabilizerAmount(fieldNumber(e.currentTarget.value) / 100)}
                      />
                    </label>
                    {/* Photoshop-style global pressure overrides — always-visible
                        quick toggles. The "S"/"O" badge marks size vs opacity. */}
                    <button
                      class="button button--icon editor__press-toggle"
                      classList={{ 'is-active': settingsState.forceSizePressure }}
                      data-tip={
                        settingsState.forceSizePressure
                          ? 'Pen pressure → Size: ON for all brushes (overrides brush setting)'
                          : 'Force pen pressure → Size for all brushes'
                      }
                      aria-label="Force pen pressure for size"
                      aria-pressed={settingsState.forceSizePressure}
                      onClick={() => toggleForceSizePressure()}
                    >
                      <PenTool size={16} />
                      <span class="editor__press-badge">S</span>
                    </button>
                    <button
                      class="button button--icon editor__press-toggle"
                      classList={{ 'is-active': settingsState.forceOpacityPressure }}
                      data-tip={
                        settingsState.forceOpacityPressure
                          ? 'Pen pressure → Opacity: ON for all brushes (overrides brush setting)'
                          : 'Force pen pressure → Opacity for all brushes'
                      }
                      aria-label="Force pen pressure for opacity"
                      aria-pressed={settingsState.forceOpacityPressure}
                      onClick={() => toggleForceOpacityPressure()}
                    >
                      <PenTool size={16} />
                      <span class="editor__press-badge">O</span>
                    </button>
                  </div>
                </Show>
                <span class="editor__save-status" data-status={documentState.saveStatus}>
                  {SAVE_LABEL[documentState.saveStatus]}
                </span>
                {/* Toolbar teleports brush-dynamics / grid / image controls here. */}
                <div class="editor__tools" ref={setHeaderToolsEl} />
                {/* Right-pinned menu cluster — never shrinks/clips, so View &
                    Adjustments stay reachable even when the left side overflows. */}
                <div class="editor__menus">
                <ViewMenu />
                <Adjustments />
                {/* Secondary actions: inline icon buttons on desktop, collapsed
                    into a single "More" kebab on compact + tablet-portrait
                    viewports (where the inline bar would overflow / clip). */}
                <Show
                  when={!isTopbarCramped()}
                  fallback={
                    <div class="editor__more" ref={moreRef}>
                      <button
                        class="button button--icon tip-right"
                        classList={{ 'is-active': moreOpen() }}
                        data-tip="More"
                        aria-label="More actions"
                        aria-expanded={moreOpen()}
                        onClick={() => setMoreOpen((o) => !o)}
                      >
                        <MoreHorizontal size={18} />
                      </button>
                      <Show when={moreOpen()}>
                        <div class="editor__more-menu" role="menu">
                          {/* Rename — the topbar name input moves here on
                              compact/tablet. */}
                          <label class="editor__more-rename">
                            <span>Drawing name</span>
                            <input
                              value={documentState.documentName}
                              aria-label="Drawing name"
                              onChange={(e) =>
                                setDocumentName(e.currentTarget.value.trim() || 'Untitled')
                              }
                            />
                          </label>
                          <span
                            class="editor__more-status"
                            data-status={documentState.saveStatus}
                          >
                            {SAVE_LABEL[documentState.saveStatus]}
                          </span>
                          <hr />
                          <For each={secondaryActions()}>
                            {(a) => (
                              <button
                                role="menuitem"
                                classList={{ 'is-active': a.active }}
                                onClick={() => {
                                  a.onClick();
                                  setMoreOpen(false);
                                }}
                              >
                                {a.icon()}
                                <span>{a.label}</span>
                              </button>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                  }
                >
                  {/* Grouped into File / Capture / More so the bar stays tidy
                      instead of a row of ~8 loose icons. */}
                  <>
                    <ToolMenu
                      label="File — save & export"
                      icon={() => <Folder size={18} />}
                      items={() => [
                        {
                          label: 'Save .happypaint (full document — layers, blend modes)',
                          icon: () => <Save size={16} />,
                          onClick: () => void saveHappyPaint(),
                        },
                        // Shown only for a page of a book. The cramped topbar
                        // builds the same entry from `secondaryActions()`; both
                        // lists have to carry it or the action exists at one
                        // window width and not the other.
                        ...(projectState.id
                          ? [
                              {
                                label: 'Save book (.happypaint-book — every page)',
                                icon: () => <Save size={16} />,
                                onClick: () => void saveBook(),
                              },
                            ]
                          : []),
                        ...(isCloudStorageAvailable()
                          ? [
                              {
                                label: 'Google Drive — save / open in the cloud',
                                icon: () => <Cloud size={16} />,
                                onClick: () => {
                                  setCloudMode('save');
                                  setCloudOpen(true);
                                },
                              },
                            ]
                          : []),
                        {
                          label: 'Export… (PNG · JPEG · TIFF · PSD)',
                          icon: () => <ImageDown size={16} />,
                          onClick: () => setExportOpen(true),
                        },
                        { divider: true },
                        {
                          label: 'Canvas size — resize, trim or scale the artboard',
                          icon: () => <Scaling size={16} />,
                          onClick: () => toggleDocProps(true),
                        },
                        ...(isCameraAvailable()
                          ? [
                              {
                                label: 'Insert a photo from the camera',
                                icon: () => <Camera size={16} />,
                                onClick: () => setCameraOpen(true),
                              },
                            ]
                          : []),
                      ]}
                    />
                    <ToolMenu
                      label="Capture — record & replays"
                      buttonActive={() => recordingState.recording}
                      buttonClass={() => ({
                        'editor__capture-btn': true,
                        'record-btn': recordingState.recording,
                        'is-recording': recordingState.recording,
                      })}
                      icon={() =>
                        recordingState.recording ? (
                          <Square size={15} fill="currentColor" />
                        ) : (
                          <Circle size={16} fill="currentColor" />
                        )
                      }
                      items={() => [
                        {
                          label: recordingState.recording
                            ? `Stop recording · ${recordingState.count} steps`
                            : 'Record drawing (replay / time-lapse)',
                          icon: () =>
                            recordingState.recording ? <Square size={16} /> : <Circle size={16} />,
                          active: recordingState.recording,
                          onClick: () => toggleRecording(),
                        },
                        {
                          label: recordingState.screenCapturing
                            ? 'Stop screen capture'
                            : 'Screen capture (full UI — menus & cursor)',
                          icon: () =>
                            recordingState.screenCapturing ? (
                              <Square size={16} />
                            ) : (
                              <MonitorPlay size={16} />
                            ),
                          active: recordingState.screenCapturing,
                          onClick: () => toggleScreenCapture(),
                        },
                        {
                          label: 'Replays — play back / download recordings',
                          icon: () => <Film size={16} />,
                          onClick: () => setReplayListOpen(true),
                        },
                      ]}
                    />
                    <ToolMenu
                      label="More — reference, help, theme, settings"
                      buttonActive={() => uiState.referenceOpen}
                      icon={() => <MoreHorizontal size={18} />}
                      items={() => [
                        {
                          label: uiState.referenceOpen
                            ? 'Hide reference window'
                            : 'Reference image (colour-pick)',
                          icon: () => <Image size={16} />,
                          active: uiState.referenceOpen,
                          onClick: () => toggleReference(),
                        },
                        {
                          label: animationState.enabled
                            ? 'Exit animation mode'
                            : 'Animation (flipbook frames)',
                          icon: () => <Film size={16} />,
                          active: animationState.enabled,
                          onClick: () => setAnimationEnabled(),
                        },
                        { divider: true },
                        {
                          label: uiState.alignOpen
                            ? 'Hide align & distribute'
                            : 'Align & distribute layers',
                          icon: () => <AlignCenterHorizontal size={16} />,
                          active: uiState.alignOpen,
                          onClick: () => toggleAlignPanel(),
                        },
                        {
                          label: 'Reset panel layout (dock floating panels)',
                          icon: () => <PanelsTopLeft size={16} />,
                          onClick: () => {
                            resetPanelLayout();
                            flashNotice('Panel layout reset');
                          },
                        },
                        {
                          label: 'Shortcuts & gestures (?)',
                          icon: () => <CircleHelp size={16} />,
                          onClick: () => toggleHelp(),
                        },
                        {
                          label: uiState.theme === 'dark' ? 'Light theme' : 'Dark theme',
                          icon: () => (uiState.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />),
                          onClick: () => toggleTheme(),
                        },
                        {
                          label: `Settings (${settingsCombo()})`,
                          icon: () => <Settings size={16} />,
                          onClick: () => toggleSettings(),
                        },
                      ]}
                    />
                    {/* Settings earns a permanent seat rather than living only
                        at the bottom of ⋯ — it holds shortcuts, brush ceiling,
                        cursor and undo depth, and people went looking for it.
                        Cramped layouts drop this row entirely and keep the
                        menu entry above. */}
                    <button
                      class="button button--icon tip-right"
                      classList={{ 'is-active': uiState.settingsOpen }}
                      data-tip={`Settings — shortcuts, brush, cursor, history (${settingsCombo()})`}
                      aria-label="Settings"
                      aria-pressed={uiState.settingsOpen}
                      onClick={() => toggleSettings()}
                    >
                      <Settings size={18} />
                    </button>
                  </>
                </Show>
                <span class="editor__zoom tip-right" data-tip="Zoom · 0 = fit · 1 = 100%">
                  {Math.round(viewportState.scale * 100)}%
                </span>
                </div>
              </header>

              <Toolbar headerTools={headerToolsEl} docWidth={docW()} docHeight={docH()} />
              {/* headerToolsEl accessor passed to the Toolbar for its Portal */}
            </Show>

            <DocumentTabs />
            <PageBar />

            <div class="editor__main">
              <Show when={!uiState.chromeHidden && !isCompact()}>
                <DockZone side="left" />
              </Show>
              <div class="editor__stage">
                {/* Keyed on the document id: the canvas owns a PaintEngine built
                    once in onMount from `initialLayers`, so it MUST be torn down
                    and rebuilt when the document changes. Without this the
                    engine kept the previous document's pixels while its saves
                    addressed the new id, overwriting the drawing you switched
                    to. `Show … keyed` recreates the subtree on every change of
                    the id. (`engine.documentId` is the second half of the
                    guard — see PaintEngine.) */}
                <Show when={doc().id} keyed>
                <PaintCanvas
                  docWidth={docW()}
                  docHeight={docH()}
                  dpi={effectiveDpi()}
                  depth={doc().depth}
                  colorSpace={doc().colorSpace}
                  paper={effectivePaper()}
                  wetModel={doc().wetModel}
                  background={doc().background}
                  documentId={doc().id}
                  initialLayers={doc().layers}
                  savedSelections={doc().savedSelections}
                  workspace={doc().workspace}
                  onDocResized={(w, h) => {
                    const id = loaded()?.id;
                    if (id) setSizeOverride({ id, v: { w, h } });
                  }}
                  onRequestReloadLayers={async () => (await loadDoc(doc().id))?.layers ?? null}
                />
                </Show>
                <BrushHud />
                <ColorDropHud />
                <ReplayBar />
                <Show when={toolState.tool === 'text' && toolState.textPanelOpen}>
                  <TextPanel />
                </Show>
                {/* Floating reference window; when docked, DockZone hosts it. */}
                <Show when={uiState.referenceOpen && rendersOwnWindow('reference')}>
                  <ReferenceWindow />
                </Show>
                {/* Floating palettes panel; when docked, DockZone hosts it. */}
                <Show when={uiState.palettesOpen && rendersOwnWindow('palettes')}>
                  <PalettePanel />
                </Show>
                {/* Floating panel groups (v0.190.0): panels dropped on each other's
                    title bars. Desktop only — on a phone each panel shows its
                    own phone form (rendersOwnWindow). */}
                <Show when={!isCompact()}>
                  <For each={Object.keys(floatGroups())}>{(gid) => <FloatGroupWindow gid={gid} />}</For>
                </Show>
                {/* Floating properties panel; when docked, DockZone hosts it. */}
                {/* Docked by default, but phones render no dock zones: there it
                    shows as a bottom sheet instead (the colour picker's rule). */}
                <Show when={uiState.propertiesOpen && (rendersOwnWindow('properties') || isCompact())}>
                  <PropertiesPanel />
                </Show>
                {/* Floating align panel; when docked, DockZone hosts it. */}
                <Show when={uiState.alignOpen && rendersOwnWindow('align')}>
                  <AlignPanel />
                </Show>
                {/* Procreate-style copy/cut/paste pill (three-finger swipe ↓). */}
                <Show when={uiState.copyPasteOpen}>
                  <CopyPasteMenu />
                </Show>
                {/* Pen tool path operations (round 21). */}
                <PathMenu />
                <StrokePathDialog />
                {/* Animation Assist transport (P1; the P2 timeline grows here). */}
                <Show when={animationState.enabled}>
                  <AnimationBar docWidth={docW()} docHeight={docH()} />
                </Show>
              </div>
              <Show when={!uiState.chromeHidden && !isCompact()}>
                <DockZone side="right" />
              </Show>
              {/* Live dock target: shows where a dragged panel would land. A
                  tab join has its own highlight on the dock's headers, so the
                  edge band would only point at the wrong thing. */}
              <Show when={dockPreview() && !dockPreview()?.tab}>
                <div
                  class="dock-drop-hint"
                  classList={{
                    'dock-drop-hint--left': dockPreview()?.side === 'left',
                    'dock-drop-hint--right': dockPreview()?.side === 'right',
                  }}
                />
              </Show>
              {/* Torn-off layers panel (fixed-position window; desktop only). */}
              <Show
                when={
                  !uiState.chromeHidden &&
                  uiState.layersPanelOpen &&
                  !isCompact() &&
                  placement('layers').kind === 'float'
                }
              >
                <LayerPanel />
              </Show>
              {/* On compact viewports the layer panel is a slide-in drawer;
                  a dimming backdrop lets a tap outside dismiss it. */}
              <Show when={!uiState.chromeHidden && uiState.layersPanelOpen && isCompact()}>
                <div class="mobile-backdrop" onClick={() => toggleLayersPanel()} />
                <LayerPanel />
              </Show>
            </div>

            <Show when={!uiState.chromeHidden}>
              <StatusBar docWidth={docW()} docHeight={docH()} dpi={effectiveDpi()} depth={doc().depth} colorSpace={doc().colorSpace} paper={effectivePaper()} onChangePaper={changePaper} onChangeDpi={changeDpi} />
            </Show>

            {/* Zen mode hides all chrome incl. the toolbar that toggled it — keep
                one always-visible affordance (besides Tab / four-finger tap). */}
            <Show when={uiState.chromeHidden}>
              <button
                class="editor__zen-exit"
                data-tip="Exit Zen mode (Tab)"
                aria-label="Exit Zen mode"
                onClick={() => toggleChrome()}
              >
                <Minimize2 size={18} />
              </button>
            </Show>

            <Show when={uiState.helpOpen}>
              <HelpDialog />
            </Show>

            {/* Guided tour overlay — self-gated (renders nothing unless active). */}
            <OnboardingTour />

            <Show when={uiState.settingsOpen}>
              <SettingsDialog />
            </Show>

            <LayerStyleHost />

            <Show when={exportOpen()}>
              <div
                class="dialog-backdrop"
                onPointerDown={(e) => e.target === e.currentTarget && setExportOpen(false)}
              >
                <div class="dialog dialog--export" role="dialog" aria-label="Export image">
                  <h2 class="dialog__title">Export image</h2>
                  <div class="export__row">
                    <span class="export__label">Format</span>
                    <div class="export__seg">
                      <button
                        classList={{ 'is-active': exportFormat() === 'png' }}
                        onClick={() => setExportFormat('png')}
                      >
                        PNG
                      </button>
                      <button
                        classList={{ 'is-active': exportFormat() === 'jpeg' }}
                        onClick={() => setExportFormat('jpeg')}
                      >
                        JPEG
                      </button>
                      <button
                        classList={{ 'is-active': exportFormat() === 'tiff' }}
                        onClick={() => setExportFormat('tiff')}
                      >
                        TIFF (CMYK)
                      </button>
                      <button
                        classList={{ 'is-active': exportFormat() === 'psd' }}
                        onClick={() => setExportFormat('psd')}
                      >
                        PSD
                      </button>
                      <button
                        classList={{ 'is-active': exportFormat() === 'ppm' }}
                        onClick={() => setExportFormat('ppm')}
                      >
                        PPM
                      </button>
                    </div>
                  </div>
                  <Show
                    when={exportFormat() !== 'psd'}
                    fallback={
                      <p class="export__note">
                        Photoshop document — keeps layers, groups, opacity, blend modes and masks
                        (full size). Opens in Photoshop, Krita, Photopea, …
                      </p>
                    }
                  >
                    <label class="export__row">
                      <span class="export__label">Scale</span>
                      <select
                        class="brush-panel__select"
                        value={String(exportScale())}
                        onChange={(e) => setExportScale(Number(e.currentTarget.value))}
                      >
                        <option value="25">25%</option>
                        <option value="50">50%</option>
                        <option value="100">100%</option>
                        <option value="200">200%</option>
                      </select>
                      <span class="export__dim">
                        {Math.round((docW() * exportScale()) / 100)} ×{' '}
                        {Math.round((docH() * exportScale()) / 100)} px
                      </span>
                    </label>
                    <Show when={exportFormat() === 'jpeg'}>
                      <label class="export__row">
                        <span class="export__label">Quality</span>
                        <input
                          type="range"
                          min="50"
                          max="100"
                          value={exportQuality()}
                          onInput={(e) => setExportQuality(Number(e.currentTarget.value))}
                        />
                        <span class="export__dim">{exportQuality()}%</span>
                      </label>
                      <p class="export__note">JPEG is flattened onto white (no transparency).</p>
                    </Show>
                    <Show when={exportFormat() === 'ppm'}>
                      <label class="export__row">
                        <span class="export__label">Encoding</span>
                        <select
                          class="brush-panel__select"
                          value={ppmAscii() ? 'ascii' : 'binary'}
                          onChange={(e) => setPpmAscii(e.currentTarget.value === 'ascii')}
                        >
                          <option value="binary">Binary (P6)</option>
                          <option value="ascii">Plain text (P3)</option>
                        </select>
                      </label>
                      <p class="export__note">
                        Netpbm portable pixmap — uncompressed RGB, no transparency (flattened onto
                        white). Plain text is human-readable but many times larger.
                      </p>
                    </Show>
                    <Show when={exportFormat() === 'tiff'}>
                      <p class="export__note">
                        Print hand-off: flattened onto white and separated into CMYK inks.
                        Check it with View → Print preview first.
                      </p>
                      <div class="export__row">
                        <span class="export__label">Press profile</span>
                        <span class="export__dim export__profile-name">
                          {pressProfile()?.name ?? 'Generic coated (built-in)'}
                        </span>
                        <button
                          class="button"
                          onClick={() => {
                            const input = document.createElement('input');
                            input.type = 'file';
                            input.accept = '.icc,.icm';
                            input.onchange = async () => {
                              const f = input.files?.[0];
                              if (!f) return;
                              try {
                                const p = await loadPressProfileFile(f);
                                flashNotice(`Press profile loaded: ${p.name}`);
                              } catch (e) {
                                flashNotice(`Couldn't use that profile: ${(e as Error).message}`, 4000);
                              }
                            };
                            input.click();
                          }}
                        >
                          Load .icc…
                        </button>
                        <Show when={pressProfile()}>
                          <button class="button" onClick={() => clearPressProfile()}>
                            Remove
                          </button>
                        </Show>
                      </div>
                      <p class="export__note">
                        A loaded profile (FOGRA, SWOP, GRACoL…) makes the separation and the
                        Print preview colorimetric, and is embedded in the TIFF.
                      </p>
                    </Show>
                  </Show>
                  <div class="dialog__actions">
                    <button class="button" onClick={() => setExportOpen(false)}>
                      Cancel
                    </button>
                    <button
                      class="button button--primary"
                      onClick={() => {
                        const fmt = exportFormat();
                        if (fmt === 'psd') void savePsd();
                        else if (fmt === 'tiff') exportCmykTiff(exportScale());
                        else if (fmt === 'ppm') exportPpm(exportScale(), ppmAscii());
                        else void exportImage(fmt, exportScale(), exportQuality());
                        setExportOpen(false);
                      }}
                    >
                      Export
                    </button>
                  </div>
                </div>
              </div>
            </Show>

            <Show when={replayState.listOpen}>
              <RecordingsDialog />
            </Show>

            <Show when={cameraOpen()}>
              <CameraCapture
                captureLabel="Insert"
                onCapture={(blob) => insertImageBlob(blob)}
                onClose={() => setCameraOpen(false)}
              />
            </Show>

            <Show when={cloudOpen()}>
              <CloudStorageDialog
                initialMode={cloudMode()}
                onClose={() => setCloudOpen(false)}
                getDocumentBlob={async () => {
                  try {
                    const blob = await exportHappyPaint();
                    if (!blob) return null;
                    return { blob, name: documentState.documentName || 'drawing' };
                  } catch (err) {
                    exportFailed(err);
                    return null;
                  }
                }}
                onOpenBlob={async (blob, name) => {
                  const id = await importHappyPaintBlob(blob, name);
                  navigate(`/editor/${id}`);
                }}
              />
            </Show>

            <Show when={penPos()}>
              {(p) => (
                <div
                  class="pen-cursor"
                  style={{ left: `${p().x}px`, top: `${p().y}px` }}
                  aria-hidden="true"
                />
              )}
            </Show>
          </div>
        )}
      </Show>
      </Show>
    </Show>
  );
};

export default Editor;
