import { InkWellLayer } from '../components/dip-ink/ink-bottle';
import { VectorTaskBar } from '../components/vector-taskbar/vector-taskbar';
import { useToolDockFollow } from '../state/tool-dock';
import { artboardList, registerArtboardExport, type ArtboardFormat } from '../state/artboard-store';
import { buildPdf, type PdfPage } from '../utils/pdf-writer';
import { artboardFileName, cropSvgToArtboard, type Artboard } from '../engine/artboards';
import { zipStore } from '../storage/happypaint-book';
import { vectorStyle } from '../state/vector-style-store';
import { A, Navigate, useBeforeLeave, useNavigate, useParams } from '@solidjs/router';
import type { Component } from 'solid-js';
import { watchScrollEdges } from '../utils/scroll-edges';
import { createEffect, createResource, createSignal, For, lazy, onCleanup, onMount, Show } from 'solid-js';
import Minimize2 from 'lucide-solid/icons/minimize-2';
import SwatchBook from 'lucide-solid/icons/swatch-book';
import type { ActionId } from '../input/keybindings';
import Adjustments from '../components/adjustments/adjustments';
import MenuBar from '../components/menu-bar/menu-bar';
import { dragRegion, WindowControls } from '../components/window-controls/window-controls';
import type { EditorMenuContext } from '../components/menu-bar/menu-model';
import NavigatorPanel from '../components/navigator-panel/navigator-panel';
import HistoryPanel from '../components/history-panel/history-panel';
import AlignPanel from '../components/align-panel/align-panel';
import PropertiesPanel from '../components/properties-panel/properties-panel';
import FloatGroupWindow from '../components/dock/float-group-window';
import { rendersOwnWindow } from '../state/panel-host';
import AppLogo from '../components/app-logo/app-logo';
import BrushHud from '../components/brush-hud/brush-hud';
import ColorDropHud from '../components/color-drop/color-drop-hud';
import ReferenceWindow from '../components/reference-window/reference-window';
import PalettePanel from '../components/palette-panel/palette-panel';
import CopyPasteMenu from '../components/copy-paste-menu/copy-paste-menu';
import { PathMenu, StrokePathDialog } from '../components/path-ops/path-ops';
import { OffsetPathDialog, PathAmountDialog, ShapeOpsMenu } from '../components/vector-style/shape-ops';
import SymbolsPanel from '../components/symbols-panel/symbols-panel';
import SwatchesPanel from '../components/swatches-panel/swatches-panel';
import AppearancePanel from '../components/appearance-panel/appearance-panel';
import { RecolorArtworkDialog } from '../components/vector-style/recolor-artwork-dialog';
import { TransformEachDialog } from '../components/vector-style/transform-each-dialog';
import { CustomiseDockDialog } from '../components/customise-dock/customise-dock-dialog';
import { ImageTraceDialog } from '../components/vector-style/image-trace-dialog';
import AnimationBar from '../components/animation-bar/animation-bar';
import { animationState, seedAnimation } from '../state/animation-store';
import { loadReference } from '../state/reference-store';
import PaintCanvas from '../components/canvas/paint-canvas';
import DocumentTabs from '../components/document-tabs/document-tabs';
import HelpDialog from '../components/help-dialog/help-dialog';
import OnboardingTour from '../components/onboarding-tour/onboarding-tour';
import LayerPanel from '../components/layer-panel/layer-panel';
import SettingsDialog from '../components/settings-dialog/settings-dialog';
import CommandPalette from '../components/command-palette/command-palette';
import LayerStyleHost from '../components/layer-styles/layer-style-dialog';
import {
  settingsState,
  toggleForceSizePressure,
  toggleForceOpacityPressure,
  actionForEvent,
} from '../state/settings-store';
import StatusBar from '../components/status-bar/status-bar';
import SideSliders from '../components/side-sliders/side-sliders';
import Toolbar from '../components/toolbar/toolbar';
import { EnginePixelsUnavailableError, type InitialNode } from '../engine/paint-engine';
import { primeFontsForPdf } from '../state/pdf-text';
import { compositeToCanvas, documentState, findLayerMeta, exportHappyPaint, exportPdfNodes, exportPsd, exportSvg, fillsReady, flushSaves, leaveDocument, setDocumentName, setOpenDocument, stayOnDocument } from '../state/document-store';
import { HAPPYPAINT_EXT, HAPPYPAINT_MIME } from '../storage/happypaint-file';
import { BOOK_EXT } from '../storage/happypaint-book';
import { exportBook } from '../storage/export-book';
import { BookTooLargeError, exportBookPages, safeName } from '../storage/export-book-pages';
import { renderStoredPicture } from '../storage/drawing-picture';
import { fallbackNote, saveFileAs, saveFileRendered, saveRendered, type SaveOutcome } from '../storage/save-file';
import { beginTabSwitch, openDocumentTab, rememberTabName } from '../state/tabs-store';
import { closeProject, openProject, projectState } from '../state/project-store';
import PageBar from '../components/page-bar/page-bar';
import { importHappyPaintBlob } from '../storage/import-document';
import { offerSavedPicture } from '../components/saved-picture-dialog/saved-picture-dialog';
import { isCloudStorageAvailable } from '../storage/cloud';
import { PSD_EXT, PSD_MIME } from '../storage/psd-file';
import { encodePpm } from '../storage/netpbm';

const CloudStorageDialog = lazy(() => import('../components/cloud-storage-dialog/cloud-storage-dialog'));
const CameraCapture = lazy(() => import('../components/camera-capture/camera-capture'));
import { isCameraAvailable } from '../utils/camera';
import { insertImageBlob } from '../state/clipboard-store';
import { colorState, setHex, togglePicker } from '../state/color-store';
import { flashNotice, isCompact, isTopbarCramped, setBrushPanelOpen, setLayersPanelOpen, toggleAlignPanel, togglePropertiesPanel, toggleNavigatorPanel, toggleHistoryPanel, toggleChrome, toggleCommandPalette, toggleLayersPanel, togglePalettes, toggleReference, toolbarWidth, uiState } from '../state/ui-store';
import { dockPreview, floatGroups, panelOpenSaved, panelsDockedTo, placement, renderedDockWidth, savePanelOpen, toolsDockSide } from '../state/dock-store';
import { brushLibraryOpen, closeBrushLibrary } from '../components/brush-panel/brush-library';
import '../styles/workspace.css';
import OptionsSizeOpacity from '../components/options-sliders/options-sliders';
import { initWorkspace, registerPanelOpenApplier, sideSlidersShown, workspaceAdds } from '../state/workspace-store';
import DockZone from '../components/dock/dock-zone';
import { isPanelOpen } from '../components/dock/panel-registry';
import { recordingState, toggleRecording, toggleScreenCapture } from '../state/recording-store';
import { replayState, setReplayListOpen } from '../state/replay-store';
import RecordingsDialog from '../components/recordings/recordings-dialog';
import ReplayBar from '../components/recordings/replay-bar';
import { viewportState } from '../state/viewport-store';
import { applyStoredGuides, setActiveDpi } from '../state/guides-store';
import { setTool, toolAvailable, toolState } from '../state/tool-store';
import { AfterPreviousDrawing } from '../components/canvas/after-previous-drawing';
import { initialPixelsReleased } from '../engine/initial-pixels';
import type { Tool } from '../state/tool-store';
import {
  applyBrush,
  brushState,
  restoreToolMemory,
  setStabilizer,
  setStabilizerAmount,
  setTipAngleDeg,
} from '../state/brush-store';
import { resolveBrush } from '../components/brush-panel/brush-groups-section';
import { brushThumbnail } from '../components/brush-panel/brush-thumbnail';
import AngleDial from '../components/brush-panel/angle-dial';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { openBrushLibrary, revealBrushLibrary } from '../components/brush-panel/brush-library';
import { runAction } from '../state/action-runner';
import type { ColorDepth, ColorSpace } from '../engine/renderer/gl-utils';
import { DEFAULT_COLOR_DEPTH, DEFAULT_COLOR_SPACE } from '../engine/renderer/gl-utils';
import { DEFAULT_DPI, getDocument, getDocumentMeta, listDocuments, putDocument } from '../storage/document-db';
import { APP_VERSION, isNewerVersion } from '../utils/app-version';
import { docOwnership } from '../storage/doc-ownership';
import DocElsewhere, { type ElsewhereInfo } from '../components/doc-elsewhere/doc-elsewhere';
import { keepRecoveryCopy } from '../storage/recovery-copy';
import { leaveNeedsSave } from './leave-gate';
import { isTextEntryTarget } from '../utils/text-entry';
import { decodeStoredNode } from '../storage/decode-stored-node';
import { loadLastUsed } from '../state/last-used';
import { setDocumentDpi, setDocumentPaper } from '../state/document-store';
import { storedTileExtent } from '../storage/stored-extent';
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
import { ExportPreview } from '../components/export-preview/export-preview';
import { noteRouteProgress, noteRouteStep } from '../utils/route-progress';
import { mapPool } from '../utils/map-pool';
import { registerStoredBrushAssets } from '../storage/brush-assets';
import { layerTexts, loadTextFonts, registerDrawingFonts, renameLayerFonts } from '../state/drawing-fonts';
import { installFloatStack } from '../state/float-stack';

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
  /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
  pigmentModel?: number;
  /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
  addModel?: number;
  /** Whether it carries its fonts (R5; stored false = off). */
  embedFonts?: boolean;
  /** New-doc background (hex or 'transparent'); used only on first open. */
  background?: string;
  /** Animation Assist settings (absent = never used). */
  animation?: import('../storage/document-db').StoredAnimation;
  /** Drawing guides (absent = never set up). */
  guides?: import('../storage/document-db').StoredGuides;
  /** Saved selections (v0.194.0). */
  savedSelections?: import('../engine/selection/saved-selection').StoredSavedSelection[];
  /** Artboards (v0.228.0). */
  artboards?: import('../engine/artboards').Artboard[];
  /** Symbol library (v0.228.7). */
  symbols?: import('../engine/vector/symbol-library').SymbolDef[];
  /** Global swatches (v0.245.0). */
  swatches?: import('../engine/vector/global-swatches').GlobalSwatch[];
  /** Art, scatter and pattern brushes (v0.265.0). */
  artBrushes?: import('../engine/vector/art-brush').StrokeArt[];
  fillPatterns?: import('../engine/vector/pattern-fill').PatternDef[];
  layers: InitialNode[];
  /** Saved working state ("pick up where you left off"); absent on old docs. */
  workspace?: StoredWorkspace;
  /** The book this page belongs to (v0.176.0); absent = a plain drawing. */
  projectId?: string;
  /** The stored revision loaded (review F11): autosave expects it. */
  rev: number;
}

/** The drawing the route last opened — what an abandoned switch keeps showing. */
let shown: LoadedDoc | null = null;
/** An abandoned switch sent the URL back to this id: that one route load keeps
 *  `shown` as it is, rather than re-reading its older stored copy over it. */
let returningTo: string | null = null;
/** Set ONLY when a switch is abandoned: the id the editor must put the URL back
 *  to. Explicit, not inferred from "URL ≠ shown drawing" — that is also true for
 *  a moment at the start of every normal switch, and acting on it there sent
 *  the URL back mid-switch. */
const [abandonedSwitch, setAbandonedSwitch] = createSignal<string | null>(null);

/**
 * A drawing the editor is not showing because this tab may not edit it: it is
 * open in another tab, moved to one, or was saved from one meanwhile (review
 * F11). Shown in place of the editor while the route is on that id.
 */
const [elsewhere, setElsewhere] = createSignal<ElsewhereInfo | null>(null);

/** The route's loader: open `id`, saving the drawing being left first. */
/** Stands in for a canvas whose drawing is being read again (v0.267.1). */
function Reread(props: { run: () => void }) {
  onMount(props.run);
  return (
    <p class="editor__handoff" role="status">
      Loading…
    </p>
  );
}

async function loadForRoute(id: string): Promise<LoadedDoc | null> {
  if (returningTo === id && shown?.id === id) {
    returningTo = null;
    return shown;
  }
  returningTo = null;
  // One tab edits a drawing at a time (review F11): take it before reading it,
  // so no other tab can save it between this read and this tab's first save.
  noteRouteStep('taking the drawing (tab lock)');
  const owned = await docOwnership().acquire(id);
  noteRouteStep('reading the drawing');
  const stored = owned ? await getDocument(id) : null;
  const otherTabs = owned ? null : await getDocumentMeta(id);
  if (!stored && !otherTabs) {
    if (owned) docOwnership().release(id);
    setElsewhere(null);
    return null;
  }
  noteRouteProgress();
  // Save the drawing being left while the stores still describe it — the
  // lines below replace its tool, brush, colour and reference, and the canvas
  // showing it is still mounted (round 21: switching files lost recent work).
  const leavingId = documentState.documentId;
  const leaving = leavingId !== null && leavingId !== id;
  if (leaving) noteRouteStep('saving the drawing being left');
  if (leaving && !(await leaveDocument()) && shown?.id === documentState.documentId) {
    // Its last changes could not be written. Opening the next drawing would
    // dispose the only copy of them, so stay: the editor puts the URL back.
    if (owned) docOwnership().release(id);
    stayOnDocument();
    returningTo = shown.id;
    // After this load settles: a navigation issued while the router's
    // transition to `id` is still pending is dropped.
    const back = shown.id;
    setTimeout(() => setAbandonedSwitch(back), 0);
    return shown;
  }
  // Saved and closed: another tab may have it now.
  if (leaving) docOwnership().release(leavingId);
  // Saved last by a newer happypaint (R2): this version would drop what that
  // one added on its first save, so it doesn't open the drawing at all.
  if (stored && isNewerVersion(stored.meta.writtenBy, APP_VERSION)) {
    docOwnership().release(id);
    setElsewhere({ id, name: stored.meta.name, why: 'newer', newer: stored.meta.writtenBy });
    shown = null;
    return null;
  }
  // Set only here, after the awaits: the router runs this loader inside a
  // transition, and a write made in its synchronous start is committed when
  // the transition ends, over this one. Also replaces a conflict notice the
  // drawing being left raised during its last save (its own notice said so).
  setElsewhere(stored ? null : { id, name: otherTabs?.name ?? '', why: 'elsewhere' });
  if (!stored) {
    shown = null;
    return null;
  }
  try {
    shown = await applyLoadedDoc(stored);
    return shown;
  } catch (err) {
    if (leaving) stayOnDocument();
    throw err;
  }
}

type StoredDoc = NonNullable<Awaited<ReturnType<typeof getDocument>>>;

/**
 * Decode a stored document's layer tree for the engine. A part of a layer that
 * would not decode is reported, not dropped (review F03): the damaged layers
 * are named in a notice, and the stored bytes are first kept as a gallery copy,
 * since the next save writes what is on screen.
 */
async function decodeStoredLayers(storedAsSaved: StoredDoc, width: number, height: number): Promise<InitialNode[]> {
  const damaged = new Set<string>();
  const decodeNode = (n: StoredDoc['data']['layers'][number]) =>
    decodeStoredNode(n, width, height, undefined, (d) => damaged.add(d.name || 'Untitled layer'));

  // Two layers decode at a time: one at a time left the decoder idle between
  // layers; more would hold several layers' decoded tiles in memory at once.
  // A big drawing can take longer than the stuck-route watchdog's window to
  // decode, so each layer that lands is reported to it.
  const decodedNodes = await mapPool(storedAsSaved.data.layers, LAYER_DECODE_CONCURRENCY, decodeNode, () => noteRouteProgress());
  const layers: InitialNode[] = decodedNodes.filter((n): n is InitialNode => !!n);
  if (damaged.size > 0) {
    const names = [...damaged];
    const list = names.slice(0, 3).map((n) => `“${n}”`).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
    console.warn('[open] layers that did not fully decode:', names);
    // Keep the stored bytes first — as they were saved, before any size rescue.
    const copy = await keepRecoveryCopy(storedAsSaved, {
      list: listDocuments,
      put: putDocument,
      newId: () => crypto.randomUUID(),
      now: () => Date.now(),
    });
    const kept =
      copy.kind === 'written' || copy.kind === 'exists'
        ? ` The drawing as it was stored is kept in the gallery as “${copy.name}”.`
        : copy.kind === 'failed'
          ? ' Check before drawing — the next save keeps what you see.'
          : '';
    flashNotice(`Part of ${list} couldn't be read and is shown blank.${kept}`, 10000);
  }
  return layers;
}

/**
 * Just the stored layers of an open document, for the canvas to load back in
 * after a GPU reset or a replay/export (review F04/F05). Unlike `loadDoc` it
 * leaves the tool, brush, colour and reference alone: the artist is still in
 * this drawing, holding whatever they picked since it was opened.
 */
async function reloadStoredLayers(id: string): Promise<{ layers: InitialNode[]; width: number; height: number } | null> {
  const stored = await getDocument(id);
  if (!stored) return null;
  const { width, height } = stored.meta;
  return { layers: await decodeStoredLayers(stored, width, height), width, height };
}

async function applyLoadedDoc(
  storedAsSaved: NonNullable<Awaited<ReturnType<typeof getDocument>>>,
): Promise<LoadedDoc | null> {
  // Rescue a drawing saved with the wrong size (up to v0.185.0 a late save
  // could record another drawing's width/height): if its tiles reach past the
  // recorded size, open it big enough to hold them instead of dropping them.
  // The next save records the real size. See storage/stored-extent.ts.
  let stored = storedAsSaved;
  // The custom tips, grains and fonts it carries, before anything draws (R5).
  noteRouteStep('registering brush assets');
  await registerStoredBrushAssets(stored.meta.brushAssets);
  noteRouteStep('registering fonts');
  const fontRenames = await registerDrawingFonts(stored.meta.brushAssets, stored.meta.fontLinks);
  noteRouteStep('measuring tiles');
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
  // A saved tool that is locked now (no licence) is skipped, not prompted.
  if (ws?.tool && toolAvailable(ws.tool as Tool)) setTool(ws.tool as Tool);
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

  noteRouteStep(`decoding ${storedAsSaved.data.layers.length} layers`);
  const layers = renameLayerFonts(await decodeStoredLayers(storedAsSaved, stored.meta.width, stored.meta.height), fontRenames);
  // Its text's faces, loaded before anything redraws it (bundled faces load on demand).
  noteRouteStep('loading text fonts');
  await loadTextFonts(layerTexts(layers));
  noteRouteStep('drawing loaded');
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
    pigmentModel: stored.meta.pigmentModel,
    addModel: stored.meta.addModel,
    background: stored.meta.background,
    animation: stored.meta.animation,
    guides: stored.meta.guides,
    savedSelections: stored.meta.savedSelections,
    artboards: stored.meta.artboards,
    symbols: stored.meta.symbols,
    swatches: stored.meta.swatches,
    artBrushes: stored.meta.artBrushes,
    fillPatterns: stored.meta.fillPatterns,
    embedFonts: stored.meta.embedFonts !== false,
    layers,
    workspace: stored.meta.workspace,
    projectId: stored.meta.projectId ?? undefined,
    rev: stored.meta.rev ?? 0,
  };
}

const Editor: Component = () => {
  // The tool dock follows the active layer's kind (vector toolbar, v0.259.0).
  useToolDockFollow();
  const params = useParams();
  const navigate = useNavigate();
  const [loaded, { refetch }] = createResource(() => params.id, loadForRoute);
  // A canvas lets go of its drawing's decoded pixels once they are on the GPU
  // (initial-pixels.ts), so the same load cannot build a second canvas. The
  // editor does rebuild one from the load it holds: when a tab takes its
  // drawing back from another tab, and when a reopened drawing mounts twice.
  // Then read the drawing again, once per load, and show "Loading…" meanwhile.
  let rereadFor: unknown = null;
  const rereadDrawing = (d: LoadedDoc) => {
    if (rereadFor === d || loaded.loading) return;
    rereadFor = d;
    void refetch();
  };
  // Another tab asks for the open drawing (review F11): save it, close it, and
  // say where it went. A take-over (no asking) gets the same, after a last save
  // the revision check keeps from overwriting anything.
  const movedAway = (id: string) => setElsewhere({ id, name: loaded()?.name ?? '', why: 'moved' });
  docOwnership().onReleaseAsked(async (id) => {
    if (loaded()?.id !== id) return true;
    const ok = await leaveDocument();
    if (ok) movedAway(id);
    return ok;
  });
  docOwnership().onLost((id) => {
    if (loaded()?.id !== id) return;
    void leaveDocument().finally(() => movedAway(id));
  });
  onCleanup(() => {
    docOwnership().onReleaseAsked(null);
    docOwnership().onLost(null);
    const id = loaded()?.id;
    if (id) docOwnership().release(id);
  });
  // A switch abandoned because the drawing being left failed to save: the
  // loader kept that drawing, so put the URL and the tab strip back to it.
  createEffect(() => {
    const id = abandonedSwitch();
    const doc = loaded();
    if (!id || loaded.loading || doc?.id !== id) return;
    setAbandonedSwitch(null);
    openDocumentTab(doc.id, doc.name);
    beginTabSwitch(doc.id); // no tab is "heading somewhere" any more
    navigate(`/editor/${doc.id}`, { replace: true });
  });
  // Leaving the editor for the gallery (or Back, or closing the last tab):
  // write the drawing BEFORE the router unmounts it, and stay if that fails —
  // the teardown save nobody awaited could fail silently (review F02).
  let leaveCleared = false;
  useBeforeLeave((e) => {
    if (leaveCleared || e.defaultPrevented) return;
    const openId = loaded()?.id ?? null;
    if (!leaveNeedsSave(e.to, openId)) return;
    e.preventDefault();
    void leaveDocument().then((ok) => {
      if (ok) {
        leaveCleared = true;
        if (openId) docOwnership().release(openId);
        e.retry(true);
        return;
      }
      // leaveDocument said why. Undo the leave, and put back a tab the close
      // button already took off the strip.
      stayOnDocument();
      const doc = loaded();
      if (doc) openDocumentTab(doc.id, doc.name);
    });
  });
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
  // Unit fields (mm / in / pt, v0.252.0) convert with it.
  createEffect(() => setActiveDpi(effectiveDpi()));
  const changeDpi = (dpi: number) => {
    const clamped = Math.min(1200, Math.max(1, Math.round(dpi)));
    const id = loaded()?.id;
    if (id) setDpiOverride({ id, v: clamped });
    setDocumentDpi(clamped);
  };


  // Panel open-state restore (docked/floating panels are workspace furniture
  // and must survive a reload; the anchored popover and the centred modal
  // stay transient). Persist changes back so the next launch matches.
  // A workspace switch (state/workspace-store.ts) replaces the whole layout,
  // so the same pass runs again then — and must CLOSE what the new layout has
  // closed, not only open what it has open.
  /** The Shape tool's target is a vector layer (it makes vector shapes there). */
  const shapeOnVectorLayer = () => {
    const id = documentState.activeLayerId;
    return !!id && !!findLayerMeta(id)?.paths;
  };
  const applyPanelOpenState = () => {
    if (isCompact()) return; // compact keeps its drawer defaults
    setLayersPanelOpen(panelOpenSaved('layers'));
    setBrushPanelOpen(placement('brush').kind !== 'home' && panelOpenSaved('brush'));
    if (placement('library').kind !== 'home' && panelOpenSaved('library')) openBrushLibrary();
    else closeBrushLibrary();
    toggleReference(placement('reference').kind !== 'home' && panelOpenSaved('reference'));
    togglePicker((placement('color').kind === 'dock' || placement('color').kind === 'group') && panelOpenSaved('color'));
    togglePalettes(placement('palettes').kind !== 'home' && panelOpenSaved('palettes'));
    toggleAlignPanel(placement('align').kind !== 'home' && panelOpenSaved('align'));
    togglePropertiesPanel(placement('properties').kind !== 'home' && panelOpenSaved('properties'));
    // The Krita dockers are furniture wherever they sit: floating ones reopen too.
    toggleNavigatorPanel(panelOpenSaved('navigator'));
    toggleHistoryPanel(panelOpenSaved('history'));
  };
  onMount(() => {
    installFloatStack(); // a touched floating window comes to the front (v0.271.4)
    applyPanelOpenState();
    registerPanelOpenApplier(applyPanelOpenState);
    const stopWorkspace = initWorkspace();
    onCleanup(() => {
      stopWorkspace();
      registerPanelOpenApplier(null);
    });
  });
  createEffect(() => savePanelOpen('layers', uiState.layersPanelOpen));
  createEffect(() => savePanelOpen('brush', uiState.brushPanelOpen));
  createEffect(() => savePanelOpen('library', brushLibraryOpen()));
  createEffect(() => savePanelOpen('reference', uiState.referenceOpen));
  createEffect(() => savePanelOpen('color', colorState.pickerOpen));
  createEffect(() => savePanelOpen('palettes', uiState.palettesOpen));
  createEffect(() => savePanelOpen('align', uiState.alignOpen));
  createEffect(() => savePanelOpen('properties', uiState.propertiesOpen));
  createEffect(() => savePanelOpen('navigator', uiState.navigatorOpen));
  createEffect(() => savePanelOpen('history', uiState.historyOpen));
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
  const [headerToolsEndEl, setHeaderToolsEndEl] = createSignal<HTMLDivElement>();
  const [toolOptionsEl, setToolOptionsEl] = createSignal<HTMLDivElement>();

  // Export dialog (PNG/JPEG + scale + quality).
  const [exportOpen, setExportOpen] = createSignal(false);
  const [exportFormat, setExportFormat] = createSignal<'png' | 'jpeg' | 'tiff' | 'psd' | 'ppm' | 'svg' | 'pdf'>('png');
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

  // ── Menu bar ──
  // What only this route can do; everything else the menus reach through the
  // stores. Getters, because a book / cloud / camera can come and go.
  const menuContext: EditorMenuContext = {
    goGallery: () => navigate('/'),
    saveDocument: () => void saveHappyPaint(),
    saveDocumentAs: () => void saveHappyPaint(true),
    get saveBook() {
      return projectState.id ? () => void saveBook() : null;
    },
    get exportBookAs() {
      return projectState.id ? (f: 'pdf' | 'cbz' | 'png') => void exportBookAs(f) : null;
    },
    get openCloud() {
      return isCloudStorageAvailable()
        ? () => {
            setCloudMode('save');
            setCloudOpen(true);
          }
        : null;
    },
    openExport: () => setExportOpen(true),
    get openCamera() {
      return isCameraAvailable() ? () => setCameraOpen(true) : null;
    },
    openReplays: () => setReplayListOpen(true),
    openManual: () => navigate('/docs'),
  };


  const exportImage = async (type: 'png' | 'jpeg', scalePct = 100, quality = 92) => {
    // `surface: true` — an image export is what the artist sees, paper tooth
    // and impasto relief included (v0.155.0; they used to be screen-only).
    // A pattern fill whose imported image hasn't decoded would export as nothing.
    if (!fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
    const ext = type === 'png' ? '.png' : '.jpg';
    const mime = type === 'png' ? 'image/png' : 'image/jpeg';
    // Ask where first (the dialog needs the Export click), then render.
    await exportRendered(docFileName(ext), `${type.toUpperCase()} image`, mime, ext, async () => {
      const composite = compositeToCanvas({ surface: true });
      if (!composite) return null;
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
      const raw = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, mime, quality / 100));
      if (!raw) return null;
      // Print metadata: DPI (physical size) + an ICC profile naming the colour
      // space, so Photoshop / print drivers stop assuming instead of knowing.
      const withDpi = await embedDpi(raw, effectiveDpi());
      return embedIcc(withDpi, loaded()?.colorSpace ?? 'srgb');
    });
  };

  // Netpbm PPM: the plainest possible interchange format (raw RGB, no
  // compression) — what graphics/CV tooling and course assignments read. No
  // alpha, so flatten onto white like the print path does.
  const exportPpm = async (scalePct = 100, ascii = false) => {
    // A pattern fill whose imported image hasn't decoded would export as nothing.
    if (!fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
    await exportRendered(docFileName('.ppm'), 'PPM image', 'image/x-portable-pixmap', '.ppm', () => {
      const composite = compositeToCanvas({ surface: true });
      if (!composite) return null;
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
      return encodePpm(rgba, w, h, ascii);
    });
  };

  // CMYK TIFF for print hand-off: flatten onto white (print has no alpha),
  // separate through engine/color/cmyk (GCR + 300% ink limit), wrap in TIFF.
  const exportCmykTiff = async (scalePct = 100) => {
    // A pattern fill whose imported image hasn't decoded would export as nothing.
    if (!fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
    await exportRendered(docFileName('.tif'), 'CMYK TIFF image', 'image/tiff', '.tif', () => {
      const composite = compositeToCanvas({ surface: true });
      if (!composite) return null;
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
      return encodeCmykTiff(rgba, w, h, effectiveDpi(), {
        cmyk: separateThroughLut(pp, rgba),
        icc: pp.bytes ?? undefined,
    });
    });
  };

  // Files the user keeps on disk go through storage/save-file: the native Save
  // dialog on the desktop, File System Access in Chromium, a download elsewhere.
  /** The document's name as a file name, with `ext` on the end. */
  const docFileName = (ext: string) =>
    `${(documentState.documentName || 'drawing').replace(/[\\/:*?"<>|]/g, '_')}${ext}`;

  /** As `saveBlob`, but for a file whose name is not the document's — a book is
   *  named after the project, not after whichever page happens to be open. */
  const saveBlobNamed = async (
    blob: Blob,
    filename: string,
    description: string,
    mime: string,
    ext = filename.slice(filename.lastIndexOf('.')),
  ) => {
    tellWhereItWent(await saveFileAs(blob, filename, { description, mime, ext }));
  };

  /**
   * Export: ask where to save, then `render` the file and write it there
   * (storage/save-file `saveRendered`). The dialog has to open while the
   * Export click still counts, so call this before any slow work.
   */
  const exportRendered = async (
    filename: string,
    description: string,
    mime: string,
    ext: string,
    render: () => Blob | null | undefined | Promise<Blob | null | undefined>,
  ) => {
    tellWhereItWent(await saveRendered(filename, { description, mime, ext }, render));
  };

  const tellWhereItWent = (out: SaveOutcome) => {
    const note = fallbackNote(out);
    if (note) flashNotice(note, 6000);
  };

  // The engine refuses to serialize when its GL context is lost, rather than
  // handing back transparent pixels — so a failed export is a real "we could
  // not read your artwork", and must say so instead of writing an empty file
  // over the one the user picked in the save dialog.
  const exportFailed = (err: unknown) => {
    console.error('[export] failed:', err);
    if (err instanceof EnginePixelsUnavailableError) {
      // A GPU reset the drawing could not be restored from: retrying won't help,
      // and the saved copy in the gallery is the real one.
      flashNotice("The drawing isn't loaded after a graphics reset — reopen it from the gallery, then save.", 6000);
      return;
    }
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
      if (!(await flushSaves())) {
        // The book is read from storage, which is missing the open page's
        // latest changes — a file without them would look like a good save.
        flashNotice("Couldn't save the open page, so the book wasn't exported — try again in a moment.", 6000);
        return;
      }
      // Each page's full-size picture (R4), rendered one page at a time.
      const out = await exportBook(
        projectId,
        __APP_VERSION__,
        settingsState.savePicture
          ? (page, i, of) => {
              flashNotice(`Saving the book — page ${i + 1} of ${of}…`, 4000);
              return renderStoredPicture(page);
            }
          : undefined,
      );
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

  /**
   * Export a book's pages as pictures: one PDF, a comic archive (CBZ) or a ZIP
   * of PNGs. Like Save book, the open page is flushed first and every page is
   * rendered from storage, one at a time (storage/export-book-pages.ts).
   */
  const exportBookAs = async (format: 'pdf' | 'cbz' | 'png') => {
    const projectId = projectState.id;
    if (!projectId) return;
    const kind = {
      pdf: { d: 'PDF document', m: 'application/pdf', ext: '.pdf', suffix: '.pdf' },
      cbz: { d: 'Comic book archive', m: 'application/vnd.comicbook+zip', ext: '.cbz', suffix: '.cbz' },
      png: { d: 'ZIP archive', m: 'application/zip', ext: '.zip', suffix: '-pages.zip' },
    }[format];
    let result: { pages: number; skipped: number } | null = null;
    let problem: string | null = null;
    try {
      // The Save dialog opens first, while the click still counts; the pages
      // are rendered after it (a long book takes a while).
      await exportRendered(`${safeName(projectState.name || 'Book')}${kind.suffix}`, kind.d, kind.m, kind.ext, async () => {
        if (!(await flushSaves())) {
          problem = "Couldn't save the open page, so the book wasn't exported — try again in a moment.";
          return null;
        }
        const out = await exportBookPages(projectId, format, renderStoredPicture, {
          progress: (i, of) => flashNotice(`Exporting the book — page ${i + 1} of ${of}…`, 600000),
        });
        if (!out) {
          problem = 'No page of the book could be rendered, so nothing was exported.';
          return null;
        }
        result = out;
        return out.blob;
      });
    } catch (err) {
      if (err instanceof BookTooLargeError) problem = 'The book is over 4 GB as pictures — export it as PDF, or in parts.';
      else return exportFailed(err);
    }
    const r = result as { pages: number; skipped: number } | null;
    if (problem) flashNotice(problem, 8000);
    else if (r)
      flashNotice(
        r.skipped > 0
          ? `Exported ${r.pages} pages. ${r.skipped} could not be rendered and were left out.`
          : `Exported ${r.pages} ${r.pages === 1 ? 'page' : 'pages'}.`,
        r.skipped > 0 ? 8000 : 3000,
      );
    else flashNotice('', 1);
  };

  /**
   * Save writes back to the file this drawing was last saved to (asking only
   * the first time); Save As always asks, and its choice becomes Save's file.
   */
  const saveHappyPaint = async (asNew = false) => {
    const id = documentState.documentId;
    if (!id) return;
    // The dialog comes first and the file is made after it (artist report
    // 2026-12-24: on a big 16-bit drawing the dialog took 10–15 minutes,
    // because the whole file was built before it opened).
    const format = { description: 'HappyPaint document', mime: HAPPYPAINT_MIME, ext: HAPPYPAINT_EXT };
    let rendered = false;
    try {
      const out = await saveFileRendered(docFileName(HAPPYPAINT_EXT), format, id, asNew, async () => {
        rendered = true;
        flashNotice('Saving the drawing…', 600000);
        // Save means the browser copy too — with Manual auto-save it is the
        // only thing that writes it. The file is built after it, so layers
        // unchanged since are taken from what was just stored.
        await flushSaves();
        return exportHappyPaint();
      });
      if (out.kind === 'saved') flashNotice(`Saved ${out.name}`);
      else if (rendered) flashNotice('', 1);
    } catch (err) {
      exportFailed(err);
    } finally {
      // Cancelled at the dialog: the browser copy is still saved, as before —
      // it must not depend on the file dialog. Its failure shows in the save status.
      if (!rendered) await flushSaves();
    }
  };

  // Ctrl/Cmd+S = Save, Ctrl/Cmd+Shift+S = Save As, and the Command Palette on
  // whatever key it is bound to (Ctrl/Cmd+K by default). Captured in the
  // capture phase so the browser's address-bar search is prevented and canvas
  // handlers do not double-toggle. The palette key used to be hard-coded:
  // rebinding it did nothing, it swallowed any action bound to Ctrl+K, and it
  // fired while typing in a text field (review follow-up N5).
  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (actionForEvent(e) === 'toggle-command-palette') {
        if (uiState.settingsOpen) return;
        // Typing in a field keeps its keys — except the palette's own search
        // box, where the same key closes the palette again.
        const inPalette = e.target instanceof Element && !!e.target.closest('.command-palette');
        if (isTextEntryTarget(e.target) && !inPalette) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        toggleCommandPalette();
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.key.toLowerCase() !== 's' && e.code !== 'KeyS')) return;
      if (uiState.settingsOpen) return; // shortcut capture owns the keyboard
      e.preventDefault();
      if (!e.repeat) void saveHappyPaint(e.shiftKey);
    };
    window.addEventListener('keydown', onKeyDown, true);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown, true));
  });

  /** The artboards as pages of one vector PDF (real paths). */
  const renderVectorPdf = async (boards: Artboard[]) => {
    const nodes = await exportPdfNodes();
    if (!nodes) return null;
    const { buildVectorPdf } = await import('../utils/pdf-vector');
    const dpi = effectiveDpi();
    const pages = boards.map((b) => ({ rect: b, widthPt: (b.width / dpi) * 72, heightPt: (b.height / dpi) * 72, nodes }));
    return buildVectorPdf(pages, loaded()?.name ?? 'happypaint');
  };

  /**
   * The artboards cut from the composite at `k`×: PNG / JPEG `files` (with
   * DPI and colour profile, as Export does), or — for 'pdf-image' — image PDF
   * `pages`. Both empty when the composite can't be read.
   */
  const renderBoardImages = async (boards: Artboard[], format: 'png' | 'jpeg' | 'pdf-image', k: number, names: string[]) => {
    const files: { name: string; data: Uint8Array }[] = [];
    const pages: PdfPage[] = [];
    const composite = compositeToCanvas({ surface: true });
    if (!composite) return { files, pages };
    const dpi = effectiveDpi();
    for (const [i, b] of boards.entries()) {
      const out = document.createElement('canvas');
      out.width = b.width * k;
      out.height = b.height * k;
      const ctx = out.getContext('2d', { willReadFrequently: format === 'pdf-image' })!;
      if (format !== 'png') {
        // JPEG and PDF pages are opaque: transparency reads as paper white.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, out.width, out.height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(composite, b.x, b.y, b.width, b.height, 0, 0, out.width, out.height);
      if (format === 'pdf-image') {
        pages.push({
          rgba: ctx.getImageData(0, 0, out.width, out.height).data,
          width: out.width,
          height: out.height,
          widthPt: (b.width / dpi) * 72,
          heightPt: (b.height / dpi) * 72,
        });
        continue;
      }
      const raw = await new Promise<Blob | null>((r) => out.toBlob(r, format === 'png' ? 'image/png' : 'image/jpeg', 0.92));
      if (!raw) continue;
      const blob = await embedIcc(await embedDpi(raw, dpi * k), loaded()?.colorSpace ?? 'srgb');
      files.push({ name: names[i], data: new Uint8Array(await blob.arrayBuffer()) });
    }
    return { files, pages };
  };

  /**
   * Export the artboards (all, or only `id`) as files, each cut from the
   * whole picture: PNG / JPEG from the composite (with DPI and colour
   * profile, as Export does), SVG from the document SVG with its viewBox set
   * to the board. One board saves as one file; several as one .zip. PDF puts
   * every board on its own page (page size from the board and the DPI) in
   * one file.
   *
   * `scale` (1, 2, 3) resamples the raster formats from the drawing's pixels
   * (high-quality smoothing) and names files @2x / @3x; SVG is resolution-
   * free and ignores it. In a PDF it raises the image resolution only — the
   * page keeps its physical size.
   */
  const exportBoards = async (format: ArtboardFormat, id?: string, scale = 1) => {
    if (format === 'pdf') primeFontsForPdf(documentState.layers); // before any await: Chrome asks for fonts only in a gesture
    try {
      const boards = artboardList().filter((b) => !id || b.id === id);
      if (!boards.length) return flashNotice('No artboards to export');
      const k = format === 'svg' || format === 'pdf' ? 1 : Math.max(1, Math.min(3, Math.round(scale)));
      const ext = format === 'jpeg' ? '.jpg' : format === 'pdf-image' ? '.pdf' : `.${format}`;
      const suffix = k > 1 ? `@${k}x` : '';
      const names = new Set<string>();
      const fileName = (name: string, i: number) => {
        const base = artboardFileName(name, `artboard-${i + 1}`);
        let n = base;
        for (let j = 2; names.has(n); j++) n = `${base}-${j}`;
        names.add(n);
        return `${n}${suffix}${ext}`;
      };
      // Every file name is known before anything renders, so the Save dialog
      // can open first, while the click that asked for it still counts.
      const boardNames = boards.map((b, i) => fileName(b.name, i));
      if (format === 'pdf' || format === 'pdf-image') {
        const name =
          id && boards.length === 1 ? boardNames[0] : docFileName(format === 'pdf' ? '-artboards.pdf' : `-artboards${suffix}.pdf`);
        if (format === 'pdf-image' && !fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
        await exportRendered(name, 'PDF document', 'application/pdf', '.pdf', async () => {
          let pdf: Uint8Array | null;
          if (format === 'pdf') pdf = await renderVectorPdf(boards);
          else {
            const { pages } = await renderBoardImages(boards, format, k, boardNames);
            pdf = pages.length ? await buildPdf(pages, loaded()?.name ?? 'happypaint') : null;
          }
          return pdf ? new Blob([pdf as BlobPart], { type: 'application/pdf' }) : null;
        });
        return;
      }
      if (format !== 'svg' && !fillsReady()) return flashNotice('A pattern fill is still loading — try again in a moment');
      const mime = format === 'svg' ? 'image/svg+xml' : format === 'png' ? 'image/png' : 'image/jpeg';
      const render = async (): Promise<{ name: string; data: Uint8Array }[]> => {
        if (format !== 'svg') return (await renderBoardImages(boards, format, k, boardNames)).files;
        const blob = await exportSvg();
        if (!blob) return [];
        const text = await blob.text();
        const enc = new TextEncoder();
        return boards.map((b, i) => ({ name: boardNames[i], data: enc.encode(cropSvgToArtboard(text, b)) }));
      };
      if (boards.length === 1) {
        await exportRendered(boardNames[0], `${format.toUpperCase()} image`, mime, ext, async () => {
          const [file] = await render();
          return file ? new Blob([file.data as BlobPart], { type: mime }) : null;
        });
      } else {
        await exportRendered(docFileName('-artboards.zip'), 'ZIP archive', 'application/zip', '.zip', async () => {
          const files = await render();
          return files.length ? zipStore(files) : null;
        });
      }
    } catch (err) {
      exportFailed(err);
    }
  };
  registerArtboardExport(exportBoards);
  onCleanup(() => registerArtboardExport(null));

  const saveSvg = async () => {
    try {
      await exportRendered(docFileName('.svg'), 'SVG image', 'image/svg+xml', '.svg', () => exportSvg());
    } catch (err) {
      exportFailed(err);
    }
  };
  /** The whole drawing as one vector PDF page (utils/pdf-vector.ts). */
  const savePdf = async () => {
    primeFontsForPdf(documentState.layers); // before any await (see exportBoards)
    try {
      await exportRendered(docFileName('.pdf'), 'PDF document', 'application/pdf', '.pdf', async () => {
        const nodes = await exportPdfNodes();
        if (!nodes) return null;
        const { buildVectorPdf } = await import('../utils/pdf-vector');
        const dpi = effectiveDpi();
        const W = documentState.docWidth;
        const H = documentState.docHeight;
        const pdf = await buildVectorPdf([{ rect: { x: 0, y: 0, width: W, height: H }, widthPt: (W / dpi) * 72, heightPt: (H / dpi) * 72, nodes }], loaded()?.name ?? 'happypaint');
        return new Blob([pdf as BlobPart], { type: 'application/pdf' });
      });
    } catch (err) {
      exportFailed(err);
    }
  };
  const savePsd = async () => {
    try {
      await exportRendered(docFileName(PSD_EXT), 'Photoshop document', PSD_MIME, PSD_EXT, () => exportPsd());
    } catch (err) {
      exportFailed(err);
    }
  };

  return (
    <Show when={params.id} fallback={<Navigate href="/" />}>
      <Show
        when={elsewhere()}
        fallback={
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
                  ? renderedDockWidth('left', panelsDockedTo('left').filter(isPanelOpen))
                  : 0
              }px`,
              // Stage space reserved for the tool strip when it's pinned to
              // an edge as a rail (rail width tracks the strip's own size).
              '--rail-left': `${
                !isCompact() && !uiState.chromeHidden && toolsDockSide() === 'left'
                  ? (toolbarWidth() || 66) + 2
                  : 0
              }px`,
              // The side sliders sit at the stage's left edge; the floating
              // tool dock's default spot steps right of them.
              '--side-sliders-w': `${
                sideSlidersShown() && settingsState.sideSlidersMode === 'left' && !uiState.chromeHidden
                  ? 44
                  : 0
              }px`,
              // On the bottom edge it takes the stage's bottom centre, where the
              // wet-paint controls, the animation bar and the text panel sit:
              // they lift by this much (round 27).
              '--side-sliders-bottom': `${
                sideSlidersShown() && settingsState.sideSlidersMode === 'bottom' && !uiState.chromeHidden
                  ? 48
                  : 0
              }px`,
              '--rail-right': `${
                !isCompact() && !uiState.chromeHidden && toolsDockSide() === 'right'
                  ? (toolbarWidth() || 66) + 2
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
                {/* Row 1 — the app, laid out like a title bar: logo and menus
                    on the left, the drawing's name centred, the panel buttons
                    on the right. Row 2 — the active tool's options, zoom at
                    its end. Two fixed rows: the header used to be one wrapping
                    row, so what landed on the "second row" depended on the
                    window width and the tool. Save state is the status bar's. */}
                <div class="editor__menurow" {...dragRegion()}>
                  <div class="editor__menurow-start">
                    <A class="editor__home" href="/" data-tip="Back to gallery" aria-label="Gallery">
                      <AppLogo size={26} />
                      <span class="beta-tag beta-tag--mini">Beta</span>
                    </A>
                    <MenuBar ctx={menuContext} compact={isTopbarCramped()} />
                  </div>
                  <input
                    class="editor__name"
                    value={documentState.documentName}
                    aria-label="Drawing name"
                    data-tip="Rename this drawing"
                    onChange={(e) => setDocumentName(e.currentTarget.value.trim() || 'Untitled')}
                  />
                  <div class="editor__menurow-end">
                  <Show when={recordingState.recording || recordingState.screenCapturing}>
                    <button
                      class="editor__rec"
                      data-tip={recordingState.recording ? 'Recording — click to stop' : 'Screen capture — click to stop'}
                      onClick={() => (recordingState.recording ? toggleRecording() : toggleScreenCapture())}
                    >
                      <span class="editor__rec-dot" />
                      REC
                    </button>
                  </Show>
                  {/* Brushes · brush settings · guides · layers (portalled from the Toolbar). */}
                  <div class="editor__tools editor__tools--end" ref={setHeaderToolsEndEl} />
                  {/* Desktop only: this row is the window's title bar. */}
                  <WindowControls />
                  </div>
                </div>
                <div
                  class="editor__optionsrow"
                  // The row scrolls sideways when a tool's options overflow it,
                  // and its scrollbar is hidden (it would change the row's
                  // height). Touch swipes it; a mouse wheel scrolls it here.
                  // An edge that hides controls fades (utils/scroll-edges.ts).
                  ref={(el) => onCleanup(watchScrollEdges(el))}
                  onWheel={(e) => {
                    const row = e.currentTarget;
                    if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
                    if ((e.target as Element).closest('input[type="range"], select')) return;
                    row.scrollLeft += e.deltaY;
                    e.preventDefault();
                  }}
                >
                  {/* Colour first (portalled from the Toolbar); brush settings / guides at the end. */}
                  <div class="editor__tools" ref={setHeaderToolsEl} />
                  {/* Pro workspace: Krita's Size / Opacity slider-spinboxes, in
                      place of the side sliders (pro-workspace-spec). Ahead of
                      the brush strip, so they don't sit beside its "Pressure:
                      Size / Opacity" toggles and read as the same pair. */}
                  <Show when={workspaceAdds('optionsSizeOpacity')}>
                    <OptionsSizeOpacity />
                  </Show>
                  {/* The Shape tool belongs here too: a shape is stroked through the
                      brush engine at exactly this size and opacity, so hiding the
                      strip left no way to set a shape's line weight without
                      switching back to the Brush first. */}
                  {/* …except a Plain-stroked shape on a vector layer: that line
                      is drawn by the vector style bar, and the brush controls
                      only crowded it off the row. */}
                  <Show
                    when={
                      toolState.tool === 'brush' ||
                      toolState.tool === 'eraser' ||
                      toolState.tool === 'smudge' ||
                      toolState.tool === 'mixer' ||
                      (toolState.tool === 'shape' && !(shapeOnVectorLayer() && vectorStyle.stroke === 'plain'))
                    }
                  >
                    <div class="editor__brushstrip">
                      <button
                        class="button editor__brush-btn"
                        classList={{ 'button--icon': !activeBrushThumb() }}
                        data-tip={`Brushes — ${activeBrushName()}`}
                        aria-label={`Open brush library (current: ${activeBrushName()})`}
                        onClick={() => revealBrushLibrary()}
                      >
                        <Show when={activeBrushThumb()} fallback={<SwatchBook size={18} />}>
                          {(src) => <img class="editor__brush-thumb" src={src()} alt="" draggable={false} />}
                        </Show>
                        <span class="editor__brush-name">{activeBrushName()}</span>
                      </button>
                      {/* Size and Opacity are the side sliders' (Procreate's
                          sidebar, components/side-sliders); the brush panel
                          keeps numeric entry for both. */}
                      {/* Tip angle (artist round 26): turned while painting, so it
                          sits in the options row rather than only in the panel.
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
                        class="button editor__stab-toggle"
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
                        Stabilizer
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
                          quick toggles, each independent: pen pressure drives
                          Size, Opacity, both or neither for every brush. */}
                      <div class="toolbar__control editor__pressure" role="group" aria-label="Pen pressure overrides">
                        Pressure
                        <div class="editor__segmented">
                          <button
                            class="editor__segment"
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
                            Size
                          </button>
                          <button
                            class="editor__segment"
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
                            Opacity
                          </button>
                        </div>
                      </div>
                    </div>
                  </Show>
                  {/* The active tool's options (portalled from the Toolbar). */}
                  <div class="editor__tool-options" ref={setToolOptionsEl} />
                  {/* A <select> as a menu: its one selected option is the live
                      readout, and picking a command runs it and snaps back. */}
                  <label class="editor__zoom tip-right" data-tip="Zoom · 0 = fit · 1 = 100%">
                    <select
                      aria-label="Zoom"
                      value=""
                      onChange={(e) => {
                        const id = e.currentTarget.value as ActionId;
                        e.currentTarget.value = '';
                        if (id) runAction(id);
                      }}
                    >
                      <option value="" hidden>
                        {Math.round(viewportState.scale * 100)}%
                      </option>
                      <option value="zoom-in">Zoom in</option>
                      <option value="zoom-out">Zoom out</option>
                      <option value="zoom-fit">Fit to screen</option>
                      <option value="zoom-100">Actual size (100%)</option>
                    </select>
                  </label>
                </div>
              </header>
              {/* The open adjustment's panel; the Adjust menu is in the menu bar. */}
              <Adjustments />

              <Toolbar headerTools={headerToolsEl} headerToolsEnd={headerToolsEndEl} toolOptions={toolOptionsEl} docWidth={docW()} docHeight={docH()} />
              <VectorTaskBar />
              <InkWellLayer />
              {/* headerToolsEl accessor passed to the Toolbar for its Portal */}
            </Show>

            <DocumentTabs />
            <PageBar onExport={(k) => (k === 'book' ? void saveBook() : void exportBookAs(k))} />

            <div class="editor__main">
              <Show when={!uiState.chromeHidden && !isCompact()}>
                <DockZone side="left" />
              </Show>
              <div class="editor__stage">
                <Show when={sideSlidersShown() && settingsState.sideSlidersMode !== 'tools' && !uiState.chromeHidden}>
                  <SideSliders />
                </Show>
                {/* Keyed on the document id: the canvas owns a PaintEngine built
                    once in onMount from `initialLayers`, so it MUST be torn down
                    and rebuilt when the document changes. Without this the
                    engine kept the previous document's pixels while its saves
                    addressed the new id, overwriting the drawing you switched
                    to. `Show … keyed` recreates the subtree on every change of
                    the id. (`engine.documentId` is the second half of the
                    guard — see PaintEngine.) */}
                <Show when={doc().id} keyed>
                <Show
                  when={!initialPixelsReleased(doc().layers)}
                  fallback={<Reread run={() => rereadDrawing(doc())} />}
                >
                <AfterPreviousDrawing>
                <PaintCanvas
                  docWidth={docW()}
                  docHeight={docH()}
                  dpi={effectiveDpi()}
                  depth={doc().depth}
                  colorSpace={doc().colorSpace}
                  paper={effectivePaper()}
                  wetModel={doc().wetModel}
                  pigmentModel={doc().pigmentModel}
                  addModel={doc().addModel}
                  background={doc().background}
                  documentId={doc().id}
                  initialLayers={doc().layers}
                  savedSelections={doc().savedSelections}
                  artboards={doc().artboards}
                  symbols={doc().symbols}
                  swatches={doc().swatches}
                  artBrushes={doc().artBrushes}
                  fillPatterns={doc().fillPatterns}
                  embedFonts={doc().embedFonts}
                  workspace={doc().workspace}
                  onDocResized={(w, h) => {
                    const id = loaded()?.id;
                    if (id) setSizeOverride({ id, v: { w, h } });
                  }}
                  onRequestReloadLayers={() => reloadStoredLayers(doc().id)}
                  storedRev={doc().rev}
                  onSaveConflict={(copy, deleted, newer) => setElsewhere({ id: doc().id, name: doc().name, why: 'conflict', copy, deleted, newer })}
                />
                </AfterPreviousDrawing>
                </Show>
                </Show>
                <BrushHud />
                <ColorDropHud />
                <ReplayBar />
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
                {/* Krita dockers (Pro, phase 3): floating unless docked. */}
                <Show when={uiState.navigatorOpen && (rendersOwnWindow('navigator') || isCompact())}>
                  <NavigatorPanel />
                </Show>
                <Show when={uiState.historyOpen && (rendersOwnWindow('history') || isCompact())}>
                  <HistoryPanel />
                </Show>
                {/* Procreate-style copy/cut/paste pill (three-finger swipe ↓). */}
                <Show when={uiState.copyPasteOpen}>
                  <CopyPasteMenu />
                </Show>
                {/* Pen tool path operations (round 21). */}
                <PathMenu />
                <StrokePathDialog />
                <ShapeOpsMenu />
                <SymbolsPanel />
                <SwatchesPanel />
                <AppearancePanel />
                <OffsetPathDialog />
                <PathAmountDialog />
                <RecolorArtworkDialog />
                <TransformEachDialog />
                <CustomiseDockDialog />
                <ImageTraceDialog />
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

            <Show when={uiState.commandPaletteOpen}>
              <CommandPalette ctx={menuContext} />
            </Show>

            <LayerStyleHost />

            <Show when={exportOpen()}>
              <div
                class="dialog-backdrop"
                onPointerDown={(e) => e.target === e.currentTarget && setExportOpen(false)}
              >
                <div class="dialog dialog--export" role="dialog" aria-label="Export image">
                  <h2 class="dialog__title">Export image</h2>
                  {/* An SVG keeps transparency, as a PNG does: preview it that way. */}
                  <ExportPreview format={exportFormat() === 'svg' || exportFormat() === 'pdf' ? 'png' : (exportFormat() as Exclude<ReturnType<typeof exportFormat>, 'svg' | 'pdf'>)} />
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
                        classList={{ 'is-active': exportFormat() === 'svg' }}
                        data-testid="export-svg"
                        onClick={() => setExportFormat('svg')}
                      >
                        SVG
                      </button>
                      <button
                        classList={{ 'is-active': exportFormat() === 'pdf' }}
                        data-testid="export-pdf"
                        onClick={() => setExportFormat('pdf')}
                      >
                        PDF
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
                    when={exportFormat() !== 'psd' && exportFormat() !== 'svg' && exportFormat() !== 'pdf'}
                    fallback={
                      <Show
                        when={exportFormat() === 'svg'}
                        fallback={
                          exportFormat() === 'pdf' ? (
                            <p class="export__note">
                              PDF (full size, page size from the drawing's DPI) — vector layers drawn
                              with Plain strokes and fills become real paths, with their gradients;
                              every other layer (paint, text, Brush strokes) goes in as its pixels.
                              Keeps opacity, blend modes and masks. For print, a logo hand-off or
                              Illustrator. Text stays pixels unless you Create outlines first.
                            </p>
                          ) : (
                          <p class="export__note">
                            Photoshop document — keeps layers, groups, opacity, blend modes and masks
                            (full size). Opens in Photoshop, Krita, Photopea, …
                          </p>
                          )
                        }
                      >
                        <p class="export__note">
                          SVG (full size) — vector layers drawn with Plain strokes and fills become
                          editable shapes; every other layer, and a vector layer with Brush strokes,
                          goes in as its pixels. Keeps layers, groups, opacity, blend modes, hidden
                          layers and masks; clipping masks are not kept. Opens in Illustrator,
                          Inkscape, Figma and browsers.
                        </p>
                      </Show>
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
                        else if (fmt === 'svg') void saveSvg();
                        else if (fmt === 'pdf') void savePdf();
                        else if (fmt === 'tiff') exportCmykTiff(exportScale()).catch(exportFailed);
                        else if (fmt === 'ppm') exportPpm(exportScale(), ppmAscii()).catch(exportFailed);
                        else exportImage(fmt, exportScale(), exportQuality()).catch(exportFailed);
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
                  try {
                    const id = await importHappyPaintBlob(blob, name);
                    navigate(`/editor/${id}`);
                  } catch (err) {
                    // A drawing this version can't open may still hold its picture (R4).
                    if (await offerSavedPicture(blob, name, err)) return;
                    throw err;
                  }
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
        }
      >
        {(info) => (
          <DocElsewhere
            info={info()}
            onOpenHere={() => {
              // Read first: the editor shown below must see the read under way,
              // or its stand-in for the canvas would start a second one.
              void refetch();
              setElsewhere(null);
            }}
            onOpenDoc={(id) => navigate(`/editor/${id}`)}
          />
        )}
      </Show>
    </Show>
  );
};

export default Editor;
