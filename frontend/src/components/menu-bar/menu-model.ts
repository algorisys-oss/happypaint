import { buildReport, copyText } from '../../utils/diagnostics';
import { featureLocked } from '../../state/features';
import { createOutlines } from '../../state/text-outlines-action';
import { openImageTrace } from '../../state/image-trace-action';
import { artboardList, exportArtboards } from '../../state/artboard-store';
import { importSvgFile } from '../../state/svg-import-action';
import { type ActionId, formatCombo } from '../../input/keybindings';
import { runAction } from '../../state/action-runner';
import { combosFor, setSideSliders, setSideSlidersMode, settingsState } from '../../state/settings-store';
import { SIDE_SLIDER_MODES } from '../../utils/side-sliders-placement';
import {
  cycleProofGamutWarn,
  flashNotice,
  toggleAlignPanel,
  toggleBrushPanel,
  toggleChrome,
  toggleDocProps,
  toggleGrayscale,
  toggleOutlineView,
  toggleHelp,
  toggleLayersPanel,
  toggleProofBlackInk,
  toggleProofPaperWhite,
  togglePropertiesPanel,
  toggleNavigatorPanel,
  toggleHistoryPanel,
  toggleReference,
  toggleScrollbars,
  toggleSmartGuides,
  toggleSettings,
  toggleCommandPalette,
  toggleSoftProof,
  toggleTheme,
  toggleToolbarOrientation,
  uiState,
} from '../../state/ui-store';
import { clearPressProfile, loadPressProfileFile, pressProfile } from '../../state/press-profile-store';
import { toolState } from '../../state/tool-store';
import { vectorSelection, vectorSelectionActions } from '../../state/vector-selection-store';
import {
  guidesState,
  toggleGuidesEditing,
  toggleGuidesVisible,
  toggleMeasuring,
  toggleRulers,
  cycleGuideUnits,
  toggleSymmetryAxis,
  toggleSymmetryEditing,
} from '../../state/guides-store';
import { GUIDE_UNITS } from '../../state/guide-lines';
import { canRedo, canUndo, redo, undo } from '../../state/history-store';
import {
  clearSelection,
  contractSelection,
  expandSelection,
  invertSelection,
  selectAll,
  selectionState,
  smoothSelectionByAmount,
} from '../../state/selection-store';
import {
  copySelection,
  cutSelection,
  insertImageFile,
  pasteClipboard,
  pasteImageFromSystem,
  selectionToLayer,
} from '../../state/clipboard-store';
import {
  activeLayerClearBlock,
  addLayer,
  createVectorLayer,
  addMask,
  clearLayer,
  deleteLayer,
  deleteMask,
  documentState,
  duplicateLayer,
  findLayerMeta,
  flattenImage,
  groupLayer,
  invertMask,
  maskFromSelection,
  mergeDown,
  rasterizePathLayer,
  rasterizeTextLayer,
  stampVisible,
  toggleAlphaLock,
  toggleClipped,
  toggleLocked,
  ungroupLayer,
} from '../../state/document-store';
import { canStyle, openLayerStyle } from '../../state/layer-style-store';
import { animationState, setAnimationEnabled } from '../../state/animation-store';
import { recordingState, toggleRecording, toggleScreenCapture } from '../../state/recording-store';
import { chooseWorkspace, listWorkspaceDefs, resetWorkspaceLayout, sideSlidersShown, workspace, workspaceBlockedReason, workspaceHides } from '../../state/workspace-store';
import { isAboutOpen, openAbout } from '../about-dialog/about-dialog';
import { isLicenceOpen, openLicence } from '../licence-dialog/licence-dialog';
import { openWhatsNew } from '../whats-new-dialog/whats-new-dialog';
import { startTour } from '../onboarding-tour/onboarding-tour';
import { viewportState } from '../../state/viewport-store';
import { removePhotoshopData } from '../../state/psd-data-action';
import {
  addGradientFillLayer,
  addPatternFillLayer,
  addSolidFillLayer,
} from '../layer-panel/layer-panel';

/**
 * menu-model — every menu-bar menu as data (decision 2026-10-10,
 * docs/toolbar-redesign-spec.md). The desktop menu bar and the compact ☰ menu
 * both render this one list, so an action can't exist at one window width and
 * not the other (the old icon menus and the cramped "More" list had drifted).
 *
 * Shortcut labels are read from the registry where the action is rebindable,
 * so a rebind in Settings shows up here too.
 */

export type MenuEntry =
  | {
      kind: 'item';
      label: string;
      run: () => void;
      /** Shown right-aligned; already formatted. */
      shortcut?: string;
      /** A toggle: undefined = plain action, true/false = check state. */
      checked?: boolean;
      disabled?: boolean;
    }
  | { kind: 'sep' }
  | { kind: 'header'; label: string };

export interface MenuDef {
  id: string;
  label: string;
  /** Rebuilt on every open so labels, checks and enabled state are current. */
  items: () => MenuEntry[];
}

/** What only the editor route can do (its dialogs and save paths). */
export interface EditorMenuContext {
  goGallery: () => void;
  saveDocument: () => void;
  saveDocumentAs: () => void;
  /** null when this drawing is not a page of a book. */
  saveBook: (() => void) | null;
  /** Export a book's pages as pictures; absent when not a book page. */
  exportBookAs?: ((format: 'pdf' | 'cbz' | 'png') => void) | null;
  /** null when cloud storage isn't configured. */
  openCloud: (() => void) | null;
  openExport: () => void;
  /** null when no camera is available. */
  openCamera: (() => void) | null;
  openReplays: () => void;
  openManual: () => void;
}

const item = (
  label: string,
  run: () => void,
  opts: { shortcut?: string; checked?: boolean; disabled?: boolean } = {},
): MenuEntry => ({ kind: 'item', label, run, ...opts });
const SEP: MenuEntry = { kind: 'sep' };
const header = (label: string): MenuEntry => ({ kind: 'header', label });

/** The primary combo bound to a registry action, formatted ('' if unbound). */
export const keyFor = (id: ActionId): string => {
  const combo = combosFor(id)[0];
  return combo ? formatCombo(combo) : '';
};
/** A hard-wired (non-rebindable) combo, formatted like the registry ones. */
const key = (combo: string): string => formatCombo(combo);

/** A registry action run from a menu, labelled with its live shortcut. */
const action = (label: string, id: ActionId, opts: { checked?: boolean; disabled?: boolean } = {}): MenuEntry =>
  item(label, () => void runAction(id), { shortcut: keyFor(id), ...opts });

const activeLayer = () => {
  const id = documentState.activeLayerId;
  return id ? findLayerMeta(id) : null;
};

/** Run `fn` on the active layer, or say there isn't one. */
const onActive = (fn: (id: string) => void) => () => {
  const id = documentState.activeLayerId;
  if (!id) return flashNotice('No layer selected');
  fn(id);
};

const clearActiveLayer = () => {
  // Select Shape with shapes picked: Clear deletes them (like the Delete key).
  if (toolState.tool === 'vselect' && vectorSelection()) return vectorSelectionActions()?.remove();
  const block = activeLayerClearBlock();
  if (block) return flashNotice(block);
  const id = documentState.activeLayerId;
  if (id) clearLayer(id);
};

/** Pick a press `.icc` to proof (and separate) through — the same profile the
 *  TIFF export uses. */
const pickPressProfile = (): void => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.icc,.icm';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const p = await loadPressProfileFile(file);
      flashNotice(`Press profile loaded: ${p.name}`);
    } catch (e) {
      flashNotice(`Couldn't use that profile: ${(e as Error).message}`, 4000);
    }
  };
  input.click();
};

const symVert = () => guidesState.symmetry.mode === 'vertical' || guidesState.symmetry.mode === 'both';
const symHoriz = () => guidesState.symmetry.mode === 'horizontal' || guidesState.symmetry.mode === 'both';
const symOn = () => guidesState.symmetry.mode !== 'off';
const anyGuide = () =>
  guidesState.grid.enabled ||
  guidesState.perspective.enabled ||
  symOn() ||
  guidesState.snapHV ||
  guidesState.rulers ||
  guidesState.lines.length > 0;

/** The menus left of Adjust. Adjust itself is the shared category menu
 *  (components/adjustments), rendered by the menu bar between Select and Help. */
export function buildMenus(ctx: EditorMenuContext): { before: MenuDef[]; after: MenuDef[] } {
  const file: MenuDef = {
    id: 'file',
    label: 'File',
    items: () => [
      item('New or open drawing… (gallery)', ctx.goGallery),
      SEP,
      item('Save', ctx.saveDocument, { shortcut: key('ctrl+s') }),
      item('Save As…', ctx.saveDocumentAs, { shortcut: key('ctrl+shift+s') }),
      ...(ctx.saveBook ? [item('Save book (every page)', ctx.saveBook)] : []),
      ...(ctx.exportBookAs
        ? [
            item('Export book as PDF', () => ctx.exportBookAs?.('pdf')),
            item('Export book as comic (CBZ)', () => ctx.exportBookAs?.('cbz')),
            item('Export book as PNG images', () => ctx.exportBookAs?.('png')),
          ]
        : []),
      ...(ctx.openCloud ? [item('Google Drive…', ctx.openCloud)] : []),
      item('Export… (PNG · JPEG · TIFF · PSD · SVG)', ctx.openExport),
      ...(artboardList().length
        ? [
            item('Export artboards as PNG', () => void exportArtboards('png')),
            item('Export artboards as JPEG', () => void exportArtboards('jpeg')),
            item('Export artboards as SVG', () => void exportArtboards('svg')),
            item('Export artboards as PDF', () => void exportArtboards('pdf')),
            item('Export artboards as PDF (flattened image)', () => void exportArtboards('pdf-image')),
          ]
        : []),
      SEP,
      item('Insert image…', () => insertImageFile()),
      item(featureLocked('svg-import') ? 'Import SVG as vector layer… (licence)' : 'Import SVG as vector layer…', () => importSvgFile()),
      item('Paste image from clipboard', () => pasteImageFromSystem()),
      ...(ctx.openCamera ? [item('Insert camera photo…', ctx.openCamera)] : []),
    ],
  };

  const edit: MenuDef = {
    id: 'edit',
    label: 'Edit',
    items: () => [
      item('Undo', () => undo(), { shortcut: key('ctrl+z'), disabled: !canUndo() }),
      item('Redo', () => redo(), { shortcut: key('ctrl+shift+z'), disabled: !canRedo() }),
      SEP,
      item('Cut', () => cutSelection(), { shortcut: key('ctrl+x') }),
      item('Copy', () => copySelection(), { shortcut: key('ctrl+c') }),
      item('Paste', () => pasteClipboard(), { shortcut: key('ctrl+v') }),
      item('Copy to new layer', () => selectionToLayer(false), { shortcut: key('ctrl+j') }),
      item('Cut to new layer', () => selectionToLayer(true), { shortcut: key('ctrl+shift+j') }),
      SEP,
      action('Fill with foreground colour', 'fill-foreground'),
      action('Fill with background colour', 'fill-background'),
      item('Clear', clearActiveLayer, { shortcut: key('delete') }),
      SEP,
      item('Settings…', () => toggleSettings(), { shortcut: keyFor('toggle-settings') }),
      item('Command palette…', () => toggleCommandPalette(), { shortcut: keyFor('toggle-command-palette') }),
    ],
  };

  const view: MenuDef = {
    id: 'view',
    label: 'View',
    items: () => [
      action('Zoom in', 'zoom-in'),
      action('Zoom out', 'zoom-out'),
      action('Fit to screen', 'zoom-fit'),
      action('Actual size (100%)', 'zoom-100'),
      action('Rotate canvas left', 'rotate-left'),
      action('Rotate canvas right', 'rotate-right'),
      action('Reset rotation', 'rotate-reset'),
      action('Flip canvas horizontally', 'flip-horizontal', { checked: viewportState.flipX === true }),
      action('Flip canvas vertically', 'flip-vertical', { checked: viewportState.flipY === true }),
      SEP,
      item('Grayscale (value check)', () => toggleGrayscale(), { shortcut: key('ctrl+y'), checked: uiState.grayscale }),
      item('Outline (vector shapes as lines)', () => toggleOutlineView(), { shortcut: key('ctrl+shift+y'), checked: uiState.outlineView }),
      item('Print preview (CMYK proof)', () => toggleSoftProof(), { checked: uiState.softProof }),
      // Press options only matter while proofing, so they fold away with it.
      ...(uiState.softProof
        ? [
            item(
              `Press: ${pressProfile()?.name ?? 'Generic coated (built-in)'}`,
              () => (pressProfile() ? clearPressProfile() : pickPressProfile()),
              { checked: !!pressProfile() },
            ),
            item('Simulate paper white', () => toggleProofPaperWhite(), { checked: uiState.proofPaperWhite }),
            item('Simulate black ink', () => toggleProofBlackInk(), { checked: uiState.proofBlackInk }),
          ]
        : []),
      item(
        `Non-printable colours${uiState.proofGamutWarn ? ` (ΔE > ${uiState.proofGamutWarn})` : ''}`,
        () => cycleProofGamutWarn(),
        { checked: uiState.proofGamutWarn > 0 },
      ),
      action('Fill mode (silhouette)', 'toggle-fill-shape', { checked: toolState.fillShapeMode }),
      SEP,
      header('Guides'),
      item('Show guides', () => toggleGuidesVisible(), { checked: guidesState.visible, disabled: !anyGuide() }),
      item('Rulers', () => toggleRulers(), { shortcut: keyFor('toggle-rulers'), checked: guidesState.rulers }),
      item(`Units: ${guidesState.units} (next: ${GUIDE_UNITS[(GUIDE_UNITS.indexOf(guidesState.units) + 1) % GUIDE_UNITS.length]})`, () => cycleGuideUnits()),
      item('Edit guides', () => toggleGuidesEditing(), {
        shortcut: keyFor('toggle-guides-edit'),
        checked: guidesState.linesEditing,
      }),
      item('Measure', () => toggleMeasuring(), { shortcut: keyFor('toggle-measure'), checked: guidesState.measuring }),
      item('Smart guides', () => toggleSmartGuides(), { shortcut: keyFor('toggle-smart-guides'), checked: uiState.smartGuides }),
      item('Symmetry — vertical', () => toggleSymmetryAxis('vertical'), { checked: symVert() }),
      item('Symmetry — horizontal', () => toggleSymmetryAxis('horizontal'), { checked: symHoriz() }),
      item('Move symmetry axis', () => toggleSymmetryEditing(), {
        shortcut: keyFor('toggle-symmetry-move-axis'),
        checked: guidesState.symmetry.editing,
        disabled: !symOn(),
      }),
      item('Scrollbars', () => toggleScrollbars(), { checked: uiState.scrollbars }),
      SEP,
      header('Panels'),
      item('Layers', () => toggleLayersPanel(), { shortcut: keyFor('toggle-layers-panel'), checked: uiState.layersPanelOpen }),
      item('Properties', () => togglePropertiesPanel(), { checked: uiState.propertiesOpen }),
      item('Navigator', () => toggleNavigatorPanel(), { checked: uiState.navigatorOpen }),
      item('Undo history', () => toggleHistoryPanel(), { checked: uiState.historyOpen }),
      item('Brush settings', () => toggleBrushPanel(), {
        shortcut: keyFor('toggle-brush-panel'),
        checked: uiState.brushPanelOpen,
      }),
      item('Reference image', () => toggleReference(), {
        shortcut: keyFor('toggle-reference'),
        checked: uiState.referenceOpen,
      }),
      item('Transform & align', () => toggleAlignPanel(), { checked: uiState.alignOpen }),
      item('Animation', () => setAnimationEnabled(), { shortcut: keyFor('anim-toggle'), checked: animationState.enabled }),
      SEP,
      header('Capture'),
      item(
        recordingState.recording ? `Stop recording · ${recordingState.count} steps` : 'Record drawing (time-lapse)',
        () => toggleRecording(),
        { checked: recordingState.recording },
      ),
      item(
        recordingState.screenCapturing ? 'Stop screen capture' : 'Screen capture (whole UI)',
        () => toggleScreenCapture(),
        { checked: recordingState.screenCapturing },
      ),
      item('Replays…', ctx.openReplays),
      SEP,
      header('Workspace'),
      // One checked item per workspace (pro-workspace-spec). A workspace the
      // window is too narrow for stays listed, greyed, with the reason.
      ...listWorkspaceDefs().map((w) => {
        const blocked = w.id === workspace() ? null : workspaceBlockedReason(w.id);
        return item(`Workspace: ${w.label}${blocked ? ` — ${blocked.toLowerCase()}` : ''}`, () => chooseWorkspace(w.id), {
          checked: workspace() === w.id,
          disabled: !!blocked,
        });
      }),
      item('Zen mode (hide all chrome)', () => toggleChrome(), { shortcut: key('tab'), checked: uiState.chromeHidden }),
      // The Pro workspace moves Size / Opacity into the options row, so the
      // side-slider items have nothing to act on there.
      item('Size & opacity sliders', () => setSideSliders(!settingsState.sideSliders), {
        checked: sideSlidersShown(),
        disabled: workspaceHides('sideSliders'),
      }),
      // Where the strip sits (round 27): one checked item per placement.
      ...SIDE_SLIDER_MODES.map((m) =>
        item(`Sliders: ${m.label.toLowerCase()}`, () => setSideSlidersMode(m.id), {
          checked: settingsState.sideSlidersMode === m.id,
          disabled: !sideSlidersShown(),
        }),
      ),
      item('Horizontal toolbar', () => toggleToolbarOrientation(), {
        checked: uiState.toolbar.orientation === 'horizontal',
      }),
      item('Reset panel layout', () => {
        resetWorkspaceLayout();
        flashNotice('Panel layout reset');
      }),
      item(uiState.theme === 'dark' ? 'Light theme' : 'Dark theme', () => toggleTheme()),
    ],
  };

  const image: MenuDef = {
    id: 'image',
    label: 'Image',
    items: () => [
      item('Canvas size… (resize, trim, scale)', () => toggleDocProps(true)),
      SEP,
      item('Merge visible to a new layer', () => void stampVisible(), { shortcut: key('ctrl+shift+alt+e') }),
      item('Flatten image', () => void flattenImage()),
      SEP,
      item('Remove Photoshop data…', () => void removePhotoshopData()),
    ],
  };

  const layer: MenuDef = {
    id: 'layer',
    label: 'Layer',
    items: () => {
      const l = activeLayer();
      const none = !l;
      const isGroup = l?.kind === 'group';
      return [
        item('New layer', () => addLayer()),
        item(featureLocked('vector-layers') ? 'New vector layer (licence)' : 'New vector layer', () => createVectorLayer()),
        item(isGroup ? 'Duplicate group' : 'Duplicate', onActive(duplicateLayer), { disabled: none }),
        item(isGroup ? 'Delete group' : 'Delete', onActive(deleteLayer), { disabled: none }),
        SEP,
        isGroup
          ? item('Ungroup', onActive(ungroupLayer))
          : item('Group', onActive(groupLayer), { disabled: none }),
        item('Merge down', onActive(mergeDown), { disabled: none }),
        item(featureLocked('vector-layers') ? 'Image Trace… (licence)' : 'Image Trace…', onActive((id) => void openImageTrace(id)), {
          disabled: none || isGroup || !!l?.texts || !!l?.paths || !!l?.adjustmentKind,
        }),
        SEP,
        item('Clipping mask', onActive(toggleClipped), { checked: !!l?.clipped, disabled: none }),
        item('Alpha lock', onActive(toggleAlphaLock), { checked: !!l?.alphaLock, disabled: none || isGroup }),
        item('Lock', onActive(toggleLocked), { checked: !!l?.locked, disabled: none }),
        ...(l && canStyle(l) ? [item('Layer style…', onActive(openLayerStyle))] : []),
        SEP,
        header('Mask'),
        ...(l?.hasMask
          ? [item('Invert mask', onActive(invertMask)), item('Delete mask', onActive(deleteMask))]
          : [
              item('Add mask', onActive(addMask), { disabled: none }),
              item('Mask from selection', onActive(maskFromSelection), { disabled: none || !selectionState.active }),
            ]),
        SEP,
        header('New fill layer'),
        item('Solid colour', addSolidFillLayer),
        item('Gradient', addGradientFillLayer),
        item('Pattern', addPatternFillLayer),
        ...(l?.texts?.length
          ? [
              SEP,
              item('Create outlines', onActive((id) => void createOutlines(id)), { shortcut: keyFor('create-outlines') }),
              item('Convert to paint layer', onActive(rasterizeTextLayer)),
            ]
          : l?.paths
            ? [SEP, item('Convert to paint layer', onActive(rasterizePathLayer))]
            : []),
      ];
    },
  };

  const select: MenuDef = {
    id: 'select',
    label: 'Select',
    items: () => {
      const off = !selectionState.active;
      return [
        item('All', () => selectAll(), { shortcut: key('ctrl+a') }),
        item('Deselect', () => clearSelection(), { shortcut: key('ctrl+d'), disabled: off }),
        item('Invert', () => invertSelection(), { shortcut: key('ctrl+shift+i'), disabled: off }),
        SEP,
        item(`Expand by ${selectionState.refineAmount}px`, () => expandSelection(), { disabled: off }),
        item(`Contract by ${selectionState.refineAmount}px`, () => contractSelection(), { disabled: off }),
        item(`Smooth by ${selectionState.refineAmount}px`, () => smoothSelectionByAmount(), { disabled: off }),
      ];
    },
  };

  const help: MenuDef = {
    id: 'help',
    label: 'Help',
    items: () => [
      item('Command palette…', () => toggleCommandPalette(), { shortcut: keyFor('toggle-command-palette') }),
      item('Shortcuts & gestures', () => toggleHelp(), { shortcut: keyFor('toggle-help'), checked: uiState.helpOpen }),
      item('Take the tour', () => startTour()),
      item('Manual', ctx.openManual),
      item("What's new", () => openWhatsNew()),
      // v0.253.1: reachable on a tablet with no keyboard (the iPad tests).
      item('Copy diagnostic report', () => {
        void copyText(buildReport()).then((ok) => flashNotice(ok ? 'Diagnostic report copied — paste it into your message' : 'Could not copy the report', 2600));
      }),
      item('Licence…', () => openLicence(), { checked: isLicenceOpen() ? true : undefined }),
      item('About HappyPaint', () => openAbout(), { checked: isAboutOpen() ? true : undefined }),
    ],
  };

  return { before: [file, edit, view, image, layer, select], after: [help] };
}
