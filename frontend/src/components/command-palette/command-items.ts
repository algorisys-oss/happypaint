import { buildReport, copyText } from '../../utils/diagnostics';
import { openTransformEach } from '../vector-style/transform-each-dialog';
import { openCustomiseDock } from '../../state/vector-dock-prefs';
import { importSvgFile } from '../../state/svg-import-action';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import { createOutlinesHere } from '../../state/text-outlines-action';
import { type ActionId, formatCombo } from '../../input/keybindings';
import { combosFor } from '../../state/settings-store';
import { runAction } from '../../state/action-runner';
import { chooseWorkspace, listWorkspaceDefs, resetWorkspaceLayout, workspace, workspaceBlockedReason } from '../../state/workspace-store';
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
  togglePalettes,
  toggleProofBlackInk,
  toggleProofPaperWhite,
  togglePropertiesPanel,
  toggleNavigatorPanel,
  toggleHistoryPanel,
  toggleReference,
  toggleScrollbars,
  toggleSmartGuides,
  toggleSettings,
  toggleSoftProof,
  toggleTheme,
  toggleToolbarOrientation,
} from '../../state/ui-store';
import { setFillMethod, setShapeKind, setTool } from '../../state/tool-store';
import { pickTool } from '../../state/tool-dock';
import { setSwatchesPanelOpen } from '../../state/swatch-store';
import { openRecolorArtwork } from '../../state/shape-ops-store';
import { openImageTrace } from '../../state/image-trace-action';
import { setAppearancePanelOpen } from '../../state/appearance-store';
import {
  toggleGuidesEditing,
  toggleMeasuring,
  toggleRulers,
  setGuideUnits,
  toggleSymmetryAxis,
  toggleSymmetryEditing,
} from '../../state/guides-store';
import { GUIDE_UNITS } from '../../state/guide-lines';
import { redo, undo } from '../../state/history-store';
import {
  clearSelection,
  contractSelection,
  expandSelection,
  invertSelection,
  selectAll,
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
import { openLayerStyle } from '../../state/layer-style-store';
import { setAnimationEnabled } from '../../state/animation-store';
import { toggleRecording, toggleScreenCapture } from '../../state/recording-store';
import { openAbout } from '../about-dialog/about-dialog';
import { openLicence } from '../licence-dialog/licence-dialog';
import { openWhatsNew } from '../whats-new-dialog/whats-new-dialog';
import { startTour } from '../onboarding-tour/onboarding-tour';
import {
  addGradientFillLayer,
  addPatternFillLayer,
  addSolidFillLayer,
} from '../layer-panel/layer-panel';
import { ADJUSTMENT_LABELS, ADJUSTMENT_SECTIONS, startAdjustment } from '../../state/adjustments-store';
import type { EditorMenuContext } from '../menu-bar/menu-model';
import { setAmountDialog } from '../../state/shape-ops-store';
import { SAME_KINDS } from '../../engine/vector/select-same';

export type CommandCategory =
  | 'TOOLS'
  | 'ACTIONS'
  | 'FILE'
  | 'LAYERS'
  | 'SELECT'
  | 'VIEW'
  | 'ADJUSTMENTS'
  | 'ANIMATION'
  | 'PANELS'
  | 'HELP';

export interface CommandItem {
  id: string;
  title: string;
  category: CommandCategory;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
  disabled?: boolean;
}

/** The action's current binding; '' when the user unbound it. No fallback
 *  letters: a shortcut the user removed must not be shown or matched (N7). */
const keyFor = (id: ActionId): string => {
  const combo = combosFor(id)[0];
  return combo ? formatCombo(combo) : '';
};

const onActive = (fn: (id: string) => void) => () => {
  const id = documentState.activeLayerId;
  if (!id) return flashNotice('No layer selected');
  fn(id);
};

const clearActiveLayer = () => {
  const block = activeLayerClearBlock();
  if (block) return flashNotice(block);
  const id = documentState.activeLayerId;
  if (id) clearLayer(id);
};

/**
 * Builds the complete dictionary of commands and tools available in HappyPaint.
 */
export function buildAllCommands(ctx?: EditorMenuContext): CommandItem[] {
  const items: CommandItem[] = [];

  const add = (
    id: string,
    title: string,
    category: CommandCategory,
    run: () => void,
    opts: { shortcut?: string; keywords?: string[]; disabled?: boolean } = {},
  ) => {
    items.push({
      id,
      title,
      category,
      run,
      shortcut: opts.shortcut,
      keywords: opts.keywords,
      disabled: opts.disabled,
    });
  };

  // ─── 1. TOOLS ───
  add('tool:brush', 'Brush Tool', 'TOOLS', () => pickTool('brush'), {
    shortcut: keyFor('tool-brush'),
    keywords: ['paint', 'draw', 'pencil', 'ink', 'airbrush', 'stroke'],
  });
  add('tool:eraser', 'Eraser Tool', 'TOOLS', () => pickTool('eraser'), {
    shortcut: keyFor('tool-eraser'),
    keywords: ['delete', 'remove', 'rub', 'clear'],
  });
  add('tool:fill', 'Fill (bucket) Tool', 'TOOLS', () => { if (pickTool('fill')) setFillMethod('bucket'); }, {
    shortcut: keyFor('tool-fill'),
    keywords: ['bucket', 'flood', 'color fill', 'paint bucket', 'screentone', 'wash'],
  });
  add('tool:lasso-fill', 'Lasso Fill', 'TOOLS', () => { if (pickTool('fill')) setFillMethod('lasso'); }, {
    keywords: ['lasso', 'fill shape', 'freehand fill', 'flat', 'silhouette'],
  });
  add('tool:lasso-erase', 'Lasso Erase', 'TOOLS', () => { if (pickTool('fill')) setFillMethod('lasso-erase'); }, {
    keywords: ['lasso', 'erase shape', 'freehand erase', 'cut out'],
  });
  add('tool:eyedropper', 'Eyedropper Tool', 'TOOLS', () => setTool('eyedropper'), {
    shortcut: keyFor('tool-eyedropper'),
    keywords: ['picker', 'sample', 'color', 'pipette', 'magnifier'],
  });
  add('tool:move', 'Move / Transform Tool', 'TOOLS', () => setTool('move'), {
    shortcut: keyFor('tool-move'),
    keywords: ['transform', 'scale', 'rotate', 'distort', 'warp', 'pointer', 'arrow'],
  });
  add('tool:pan', 'Pan (hand) Tool', 'TOOLS', () => setTool('pan'), {
    shortcut: keyFor('tool-pan'),
    keywords: ['hand', 'scroll', 'drag canvas', 'view'],
  });
  add('tool:smudge', 'Smudge Tool', 'TOOLS', () => pickTool('smudge'), {
    shortcut: keyFor('tool-smudge'),
    keywords: ['smear', 'blend', 'finger', 'blur stroke'],
  });
  add('tool:mixer', 'Mixer Brush Tool', 'TOOLS', () => pickTool('mixer'), {
    shortcut: keyFor('tool-mixer'),
    keywords: ['wet', 'paint blend', 'mixer', 'canvas mix'],
  });
  add('tool:gradient', 'Gradient Tool', 'TOOLS', () => pickTool('gradient'), {
    keywords: ['ramp', 'linear gradient', 'radial gradient', 'fade'],
  });
  add('tool:liquify', 'Liquify Tool', 'TOOLS', () => pickTool('liquify'), {
    keywords: ['warp', 'push', 'twirl', 'expand', 'pinch', 'reconstruct'],
  });
  add('tool:text', 'Text Tool', 'TOOLS', () => {
    setTool('text');
    togglePropertiesPanel(true);
  }, {
    shortcut: keyFor('tool-text'),
    keywords: ['type', 'font', 'typography', 'letters', 'writing'],
  });
  add('tool:pen', 'Pen (vector path) Tool', 'TOOLS', () => setTool('pen'), {
    shortcut: keyFor('tool-pen'),
    keywords: ['bezier', 'path', 'vector', 'anchor', 'curves'],
  });
  add('tool:shape', 'Shape Tool', 'TOOLS', () => setTool('shape'), {
    shortcut: keyFor('tool-shape'),
    keywords: ['line', 'rectangle', 'circle', 'ellipse', 'polygon', 'square'],
  });
  add('tool:pencil', 'Pencil (freehand path)', 'TOOLS', () => {
    setTool('shape');
    setShapeKind('pencil');
  }, {
    shortcut: keyFor('tool-pencil'),
    keywords: ['freehand', 'draw path', 'smooth path', 'illustrator pencil', 'inkscape pencil'],
  });
  add('tool:blob', 'Blob Brush (paint filled shapes)', 'TOOLS', () => {
    setTool('shape');
    setShapeKind('blob');
  }, {
    keywords: ['blob', 'illustrator blob brush', 'paint shape', 'merge', 'filled brush', 'vector brush'],
  });
  add('tool:connector', 'Connector (join shapes)', 'TOOLS', () => {
    setTool('shape');
    setShapeKind('connector');
  }, {
    keywords: ['connector', 'connect', 'arrow', 'elbow', 'flowchart', 'diagram', 'link shapes', 'visio', 'coreldraw connector'],
  });
  add('tool:vselect', 'Select Shape Tool', 'TOOLS', () => setTool('vselect'), {
    shortcut: keyFor('tool-vselect'),
    keywords: ['vector', 'select object', 'direct selection', 'move shape', 'illustrator', 'inkscape'],
  });
  add('tool:artboard', 'Artboard Tool', 'TOOLS', () => setTool('artboard'), {
    shortcut: keyFor('tool-artboard'),
    keywords: ['artboard', 'page', 'frame', 'board', 'canvas', 'illustrator', 'figma', 'export'],
  });
  add('tool:panel', 'Manga Panel Tool', 'TOOLS', () => setTool('panel'), {
    keywords: ['comic', 'frame', 'split', 'border', 'gutter'],
  });
  add('tool:select-rect', 'Rectangle Select Tool', 'TOOLS', () => setTool('select-rect'), {
    shortcut: keyFor('tool-select-rect'),
    keywords: ['marquee', 'box selection', 'square selection'],
  });
  add('tool:select-ellipse', 'Ellipse Select Tool', 'TOOLS', () => setTool('select-ellipse'), {
    keywords: ['circle selection', 'oval marquee', 'round selection'],
  });
  add('tool:select-lasso', 'Lasso Selection Tool', 'TOOLS', () => setTool('select-lasso'), {
    shortcut: keyFor('tool-select-lasso'),
    keywords: ['freehand selection', 'polygon lasso'],
  });
  add('tool:select-poly', 'Polygonal Lasso Tool', 'TOOLS', () => setTool('select-poly'), {
    keywords: ['polygon selection', 'straight line lasso'],
  });
  add('tool:select-wand', 'Magic Wand Select Tool', 'TOOLS', () => setTool('select-wand'), {
    shortcut: keyFor('tool-select-wand'),
    keywords: ['color select', 'contiguous', 'tolerance wand'],
  });

  // ─── 2. ACTIONS & EDIT ───
  add('action:undo', 'Undo', 'ACTIONS', () => undo(), {
    shortcut: 'Ctrl+Z',
    keywords: ['step backward', 'revert'],
  });
  add('action:redo', 'Redo', 'ACTIONS', () => redo(), {
    shortcut: 'Ctrl+Shift+Z',
    keywords: ['step forward', 'repeat'],
  });
  add('action:cut', 'Cut', 'ACTIONS', () => cutSelection(), {
    shortcut: 'Ctrl+X',
    keywords: ['clipboard cut'],
  });
  add('action:copy', 'Copy', 'ACTIONS', () => copySelection(), {
    shortcut: 'Ctrl+C',
    keywords: ['clipboard copy'],
  });
  add('action:paste', 'Paste', 'ACTIONS', () => pasteClipboard(), {
    shortcut: 'Ctrl+V',
    keywords: ['clipboard paste'],
  });
  add('action:copy-to-layer', 'Copy to new layer', 'ACTIONS', () => selectionToLayer(false), {
    shortcut: 'Ctrl+J',
    keywords: ['duplicate selection to layer'],
  });
  add('action:cut-to-layer', 'Cut to new layer', 'ACTIONS', () => selectionToLayer(true), {
    shortcut: 'Ctrl+Shift+J',
    keywords: ['extract selection to layer'],
  });
  add('action:fill-fg', 'Fill with foreground colour', 'ACTIONS', () => void runAction('fill-foreground'), {
    shortcut: keyFor('fill-foreground'),
    keywords: ['bucket fill fg', 'foreground color fill'],
  });
  add('action:fill-bg', 'Fill with background colour', 'ACTIONS', () => void runAction('fill-background'), {
    shortcut: keyFor('fill-background'),
    keywords: ['bucket fill bg', 'background color fill'],
  });
  add('action:clear-layer', 'Clear layer', 'ACTIONS', clearActiveLayer, {
    shortcut: 'Delete',
    keywords: ['erase all', 'empty layer', 'delete contents'],
  });
  add('action:color-swap', 'Swap foreground / background colour', 'ACTIONS', () => void runAction('color-swap'), {
    shortcut: keyFor('color-swap'),
    keywords: ['switch color', 'palette swap'],
  });
  add('action:color-reset', 'Reset colours to black & white', 'ACTIONS', () => void runAction('color-reset'), {
    shortcut: keyFor('color-reset'),
    keywords: ['default colors', 'monochrome'],
  });
  add('action:fill-shape-mode', 'Fill mode (silhouette)', 'ACTIONS', () => void runAction('toggle-fill-shape'), {
    shortcut: keyFor('toggle-fill-shape'),
    keywords: ['alchemy', 'silhouette fill', 'solid stroke'],
  });
  add('action:paste-image', 'Paste image from system clipboard', 'ACTIONS', () => pasteImageFromSystem(), {
    keywords: ['clipboard image import'],
  });

  // ─── 3. FILE & DOCUMENT ───
  if (ctx) {
    add('file:save', 'Save document', 'FILE', ctx.saveDocument, {
      shortcut: 'Ctrl+S',
      keywords: ['write', 'export native', 'happypaint file'],
    });
    add('file:save-as', 'Save document As…', 'FILE', ctx.saveDocumentAs, {
      shortcut: 'Ctrl+Shift+S',
      keywords: ['save new file', 'backup'],
    });
    if (ctx.saveBook) {
      add('file:save-book', 'Save book (every page)', 'FILE', ctx.saveBook, {
        keywords: ['project book export', 'zip'],
      });
    }
    if (ctx.exportBookAs) {
      const ex = ctx.exportBookAs;
      add('file:export-book-pdf', 'Export book as PDF', 'FILE', () => ex('pdf'), { keywords: ['book pages pdf print manga comic chapter'] });
      add('file:export-book-cbz', 'Export book as comic (CBZ)', 'FILE', () => ex('cbz'), { keywords: ['book comic archive cbz manga reader'] });
      add('file:export-book-png', 'Export book as PNG images', 'FILE', () => ex('png'), { keywords: ['book pages png zip images'] });
    }
    add('file:export', 'Export image… (PNG · JPEG · TIFF · PSD · PPM)', 'FILE', ctx.openExport, {
      keywords: ['save as png', 'save as jpeg', 'cmyk tiff', 'photoshop psd'],
    });
    add('file:gallery', 'Gallery (new / open drawing)', 'FILE', ctx.goGallery, {
      keywords: ['home', 'documents', 'projects', 'dashboard'],
    });
    if (ctx.openCloud) {
      add('file:cloud', 'Google Drive cloud storage…', 'FILE', ctx.openCloud, {
        keywords: ['backup cloud', 'google drive sync'],
      });
    }
    if (ctx.openCamera) {
      add('file:camera', 'Insert camera photo…', 'FILE', ctx.openCamera, {
        keywords: ['take picture', 'webcam', 'snapshot'],
      });
    }
    add('file:replays', 'Replays…', 'FILE', ctx.openReplays, {
      keywords: ['time-lapse playback', 'history playback'],
    });
    add('file:manual', 'Manual (online documentation)', 'FILE', ctx.openManual, {
      keywords: ['guide', 'docs', 'help manual', 'book'],
    });
  }
  add('file:insert-image', 'Insert image file…', 'FILE', () => insertImageFile(), {
    keywords: ['import photo', 'place image', 'load image'],
  });
  add('file:doc-props', 'Canvas size… (resize, trim, scale)', 'FILE', () => toggleDocProps(true), {
    keywords: ['document properties', 'crop canvas', 'dimensions', 'resolution', 'dpi'],
  });

  // ─── 4. LAYERS ───
  add('layer:new', 'New layer', 'LAYERS', () => addLayer(), {
    keywords: ['add layer', 'create layer'],
  });
  add('file:import-svg', 'Import SVG as vector layer…', 'LAYERS', () => importSvgFile(), {
    keywords: ['svg', 'import vector', 'illustrator', 'inkscape', 'figma', 'open svg'],
  });
  add('layer:new-vector', 'New vector layer', 'LAYERS', () => createVectorLayer(), {
    keywords: ['vector', 'shape layer', 'path layer', 'illustrator', 'inkscape'],
  });
  add('layer:duplicate', 'Duplicate layer', 'LAYERS', onActive(duplicateLayer), {
    keywords: ['clone layer', 'copy layer'],
  });
  add('layer:delete', 'Delete layer', 'LAYERS', onActive(deleteLayer), {
    keywords: ['remove layer', 'trash layer'],
  });
  add('layer:group', 'Group layer', 'LAYERS', onActive(groupLayer), {
    keywords: ['folder', 'create group'],
  });
  add('layer:ungroup', 'Ungroup layer', 'LAYERS', onActive(ungroupLayer), {
    keywords: ['remove folder', 'dissolve group'],
  });
  add('layer:merge-down', 'Merge down', 'LAYERS', onActive(mergeDown), {
    keywords: ['combine layer', 'flatten down'],
  });
  add('layer:stamp-visible', 'Merge visible to a new layer', 'LAYERS', () => void stampVisible(), {
    shortcut: 'Ctrl+Shift+Alt+E',
    keywords: ['stamp visible', 'composite all to new layer'],
  });
  add('layer:flatten', 'Flatten image', 'LAYERS', () => void flattenImage(), {
    keywords: ['merge all', 'flatten layers'],
  });
  add('layer:clipping-mask', 'Toggle clipping mask', 'LAYERS', onActive(toggleClipped), {
    keywords: ['clip to layer below'],
  });
  add('layer:alpha-lock', 'Toggle alpha lock', 'LAYERS', onActive(toggleAlphaLock), {
    keywords: ['lock transparency', 'preserve alpha'],
  });
  add('layer:lock', 'Toggle layer lock', 'LAYERS', onActive(toggleLocked), {
    keywords: ['protect layer', 'lock editing'],
  });
  add('layer:style', 'Layer style… (effects)', 'LAYERS', onActive(openLayerStyle), {
    keywords: ['drop shadow', 'stroke', 'glow', 'bevel', 'overlay'],
  });
  add('layer:add-mask', 'Add layer mask', 'LAYERS', onActive(addMask), {
    keywords: ['reveal mask', 'hide mask', 'transparency mask'],
  });
  add('layer:invert-mask', 'Invert layer mask', 'LAYERS', onActive(invertMask), {
    keywords: ['reverse mask'],
  });
  add('layer:delete-mask', 'Delete layer mask', 'LAYERS', onActive(deleteMask), {
    keywords: ['remove mask'],
  });
  add('layer:mask-from-selection', 'Mask from selection', 'LAYERS', onActive(maskFromSelection), {
    keywords: ['selection to mask', 'crop by selection'],
  });
  add('layer:fill-solid', 'New solid colour fill layer', 'LAYERS', addSolidFillLayer, {
    keywords: ['background color layer', 'flat color'],
  });
  add('layer:fill-gradient', 'New gradient fill layer', 'LAYERS', addGradientFillLayer, {
    keywords: ['gradient fill layer'],
  });
  add('layer:fill-pattern', 'New pattern fill layer', 'LAYERS', addPatternFillLayer, {
    keywords: ['texture fill layer', 'pattern'],
  });
  // Shape structure (Select Shape): they act on the selected shapes.
  const shapes = (fn: (a: NonNullable<ReturnType<typeof vectorSelectionActions>>) => void) => () => {
    setTool('vselect');
    const acts = vectorSelectionActions();
    if (acts) fn(acts);
  };
  add('shape:group', 'Group shapes', 'LAYERS', shapes((a) => a.group()), { shortcut: keyFor('vector-group'), keywords: ['group objects', 'vector group'] });
  add('shape:ungroup', 'Ungroup shapes', 'LAYERS', shapes((a) => a.ungroup()), { shortcut: keyFor('vector-ungroup'), keywords: ['ungroup objects'] });
  add('shape:clip', 'Make clipping mask', 'LAYERS', shapes((a) => a.makeClip()), { shortcut: keyFor('vector-clip'), keywords: ['clip', 'mask shapes', 'frame'] });
  add('shape:release-clip', 'Release clipping mask', 'LAYERS', shapes((a) => a.releaseClip()), { shortcut: keyFor('vector-release-clip'), keywords: ['unclip'] });
  add('shape:blend', 'Make blend', 'LAYERS', shapes((a) => a.makeBlend()), { shortcut: keyFor('vector-blend'), keywords: ['blend', 'tween', 'in-between', 'morph', 'steps', 'illustrator'] });
  add('shape:release-blend', 'Release blend', 'LAYERS', shapes((a) => a.blendCommand('release')), { shortcut: keyFor('vector-release-blend'), keywords: ['unblend'] });
  add('shape:expand-blend', 'Expand blend', 'LAYERS', shapes((a) => a.blendCommand('expand')), { keywords: ['blend to shapes'] });
  add('shape:blend-spine', 'Blend: Replace Spine', 'LAYERS', shapes((a) => a.blendCommand('spine')), { keywords: ['blend along path', 'spine'] });
  add('shape:blend-reverse', 'Blend: Reverse front to back', 'LAYERS', shapes((a) => a.blendCommand('reverse')), { keywords: ['reverse blend'] });
  add('shape:puppet-reset', 'Puppet Warp: Reset pins', 'LAYERS', shapes((a) => a.puppetCommand('reset')), { keywords: ['unwarp', 'puppet'] });
  add('shape:puppet-remove', 'Puppet Warp: Remove', 'LAYERS', shapes((a) => a.puppetCommand('remove')), { keywords: ['remove pins', 'puppet'] });
  add('shape:puppet-expand', 'Puppet Warp: Expand', 'LAYERS', shapes((a) => a.puppetCommand('expand')), { keywords: ['puppet to points', 'bake warp'] });
  add('shape:art-brush', 'New Art Brush from selection', 'LAYERS', shapes((a) => a.makeArtBrush('art')), { keywords: ['art brush', 'brush from shapes', 'stretch along path', 'illustrator'] });
  add('shape:scatter-brush', 'New Scatter Brush from selection', 'LAYERS', shapes((a) => a.makeArtBrush('scatter')), { keywords: ['scatter brush', 'stamp along path', 'confetti', 'leaves'] });
  add('shape:pattern-brush', 'New Pattern Brush from selection', 'LAYERS', shapes((a) => a.makeArtBrush('pattern')), { keywords: ['pattern brush', 'tile along path', 'chain', 'border'] });
  add('shape:new-pattern', 'New Pattern from selection', 'LAYERS', shapes((a) => a.makePattern()), { keywords: ['pattern fill', 'pattern swatch', 'tile fill', 'texture fill', 'illustrator'] });
  add('shape:fill-pattern', 'Fill with pattern', 'LAYERS', shapes((a) => a.setFillKind('pattern')), { keywords: ['pattern fill', 'dots', 'stripes', 'checks', 'tile'] });
  add('shape:repeat-radial', 'Repeat: Radial', 'LAYERS', shapes((a) => a.makeRepeat('radial')), { keywords: ['repeat', 'radial', 'mandala', 'circle copies', 'illustrator'] });
  add('shape:repeat-grid', 'Repeat: Grid', 'LAYERS', shapes((a) => a.makeRepeat('grid')), { keywords: ['repeat', 'grid', 'tile', 'pattern', 'rows', 'columns'] });
  add('shape:repeat-mirror', 'Repeat: Mirror', 'LAYERS', shapes((a) => a.makeRepeat('mirror')), { keywords: ['repeat', 'mirror', 'symmetry', 'reflect copy'] });
  add('shape:repeat-release', 'Release repeat', 'LAYERS', shapes((a) => a.repeatCommand('release')), { keywords: ['unrepeat'] });
  add('shape:repeat-expand', 'Expand repeat', 'LAYERS', shapes((a) => a.repeatCommand('expand')), { keywords: ['repeat to shapes'] });
  add('shape:compound', 'Make compound path', 'LAYERS', shapes((a) => a.makeCompound()), { shortcut: keyFor('vector-compound'), keywords: ['combine paths', 'holes', 'donut'] });
  add('shape:release-compound', 'Release compound path', 'LAYERS', shapes((a) => a.releaseCompound()), { shortcut: keyFor('vector-release-compound'), keywords: ['split paths'] });
  add('shape:join', 'Join paths', 'LAYERS', shapes((a) => a.join()), { shortcut: keyFor('vector-join'), keywords: ['close path', 'connect paths', 'join ends'] });
  add('shape:recolor', 'Recolour Artwork…', 'LAYERS', () => openRecolorArtwork(), { keywords: ['recolor artwork', 'edit colors', 'replace colour', 'colour scheme', 'hue shift', 'illustrator'] });
  add('layer:image-trace', 'Image Trace… (pixels to vector shapes)', 'LAYERS', () => void openImageTrace(), { keywords: ['trace bitmap', 'vectorize', 'vectorise', 'live trace', 'auto trace', 'raster to vector', 'illustrator', 'inkscape'] });
  add('view:customise-vector-dock', 'Customise the vector toolbar…', 'VIEW', () => openCustomiseDock(), { keywords: ['customise', 'customize', 'toolbar', 'tool dock', 'hide tools', 'vector tools'] });
  add('shape:transform-each', 'Transform Each… (scale / move / rotate each object)', 'LAYERS', () => openTransformEach(), { keywords: ['transform each', 'scale each', 'rotate each', 'random', 'individually', 'illustrator'] });
  for (const k of SAME_KINDS) {
    add(`shape:same-${k.kind}`, `Select Same ${k.label}`, 'LAYERS', shapes((a) => a.selectSame(k.kind)), { keywords: ['select same', 'select similar', 'same colour', 'same color', 'magic wand', 'illustrator'] });
  }
  add('shape:transform-again', 'Transform Again (repeat the last move / scale / turn)', 'LAYERS', shapes((a) => a.transformAgain()), { shortcut: 'Ctrl+D', keywords: ['transform again', 'repeat transform', 'step and repeat', 'duplicate move', 'illustrator'] });
  add('shape:appearance', 'Appearance… (several fills and strokes)', 'LAYERS', () => setAppearancePanelOpen(true), { keywords: ['appearance panel', 'multiple strokes', 'double stroke', 'add fill', 'add stroke', 'illustrator'] });
  add('shape:expand-appearance', 'Expand Appearance', 'LAYERS', shapes((a) => a.expandAppearance()), { keywords: ['expand', 'appearance', 'separate fills and strokes'] });
  add('shape:swatches', 'Global Swatches…', 'LAYERS', () => setSwatchesPanelOpen(true), { keywords: ['global swatch', 'swatches', 'linked colour', 'brand colours', 'illustrator', 'inkscape'] });
  add('shape:width', 'Width tool (variable stroke width)', 'LAYERS', shapes((a) => a.toggleWidth()), { shortcut: keyFor('vector-width'), keywords: ['width profile', 'taper', 'variable width', 'stroke width'] });
  add('shape:width-taper', 'Width profile: taper both ends', 'LAYERS', shapes((a) => a.applyWidthProfile('taper-both')), { keywords: ['width', 'taper', 'stroke profile'] });
  add('shape:width-uniform', 'Width profile: uniform (reset width)', 'LAYERS', shapes((a) => a.applyWidthProfile('uniform')), { keywords: ['width', 'reset width', 'stroke profile'] });
  add('shape:cut', 'Cut paths (Scissors / Knife)', 'LAYERS', shapes((a) => a.toggleCut()), { shortcut: keyFor('vector-cut'), keywords: ['scissors', 'knife', 'split path', 'slice shape', 'cut shape'] });
  add('shape:average-h', 'Average points horizontally', 'LAYERS', shapes((a) => a.average('horizontal')), { keywords: ['align points', 'level points', 'average anchors'] });
  add('shape:average-v', 'Average points vertically', 'LAYERS', shapes((a) => a.average('vertical')), { keywords: ['align points', 'average anchors'] });
  add('shape:average-both', 'Average points to one spot', 'LAYERS', shapes((a) => a.average('both')), { keywords: ['stack points', 'merge points', 'average anchors'] });
  add('shape:simplify', 'Simplify shapes…', 'LAYERS', shapes(() => setAmountDialog('simplify')), { keywords: ['reduce points', 'fewer anchors', 'smooth path'] });
  add('shape:round-corners', 'Round corners…', 'LAYERS', shapes(() => setAmountDialog('round')), { keywords: ['fillet', 'rounded corners', 'corner radius'] });
  add('layer:create-outlines', 'Create outlines (text → vector shapes)', 'LAYERS', () => void createOutlinesHere(), {
    shortcut: keyFor('create-outlines'),
    keywords: ['outline text', 'convert text to shapes', 'text to paths', 'text to vector'],
  });
  add('layer:rasterize-text', 'Convert text to paint layer', 'LAYERS', onActive(rasterizeTextLayer), {
    keywords: ['rasterize text', 'bake font to pixels'],
  });
  add('layer:rasterize-path', 'Convert vector path to paint layer', 'LAYERS', onActive(rasterizePathLayer), {
    keywords: ['rasterize path', 'bake pen to pixels'],
  });

  // ─── 5. SELECT ───
  add('select:all', 'Select all', 'SELECT', () => selectAll(), {
    shortcut: 'Ctrl+A',
    keywords: ['select entire canvas'],
  });
  add('select:deselect', 'Deselect', 'SELECT', () => clearSelection(), {
    shortcut: 'Ctrl+D',
    keywords: ['clear selection', 'remove marquee'],
  });
  add('select:invert', 'Invert selection', 'SELECT', () => invertSelection(), {
    shortcut: 'Ctrl+Shift+I',
    keywords: ['reverse selection'],
  });
  add('select:expand', 'Expand selection', 'SELECT', () => expandSelection(), {
    keywords: ['grow selection', 'enlarge selection'],
  });
  add('select:contract', 'Contract selection', 'SELECT', () => contractSelection(), {
    keywords: ['shrink selection', 'reduce selection'],
  });
  add('select:smooth', 'Smooth selection', 'SELECT', () => smoothSelectionByAmount(), {
    keywords: ['soften selection', 'round selection edges'],
  });

  // ─── 6. VIEW & CANVAS ───
  add('view:zoom-in', 'Zoom in', 'VIEW', () => void runAction('zoom-in'), {
    shortcut: keyFor('zoom-in'),
    keywords: ['magnify', 'scale view up'],
  });
  add('view:zoom-out', 'Zoom out', 'VIEW', () => void runAction('zoom-out'), {
    shortcut: keyFor('zoom-out'),
    keywords: ['scale view down', 'shrink view'],
  });
  add('view:zoom-fit', 'Fit to screen', 'VIEW', () => void runAction('zoom-fit'), {
    shortcut: keyFor('zoom-fit'),
    keywords: ['fit window', 'reset zoom'],
  });
  add('view:zoom-100', 'Actual size (100%)', 'VIEW', () => void runAction('zoom-100'), {
    shortcut: keyFor('zoom-100'),
    keywords: ['one hundred percent zoom', '1:1 pixel'],
  });
  add('view:rotate-left', 'Rotate canvas left', 'VIEW', () => void runAction('rotate-left'), {
    shortcut: keyFor('rotate-left'),
    keywords: ['turn canvas counterclockwise'],
  });
  add('view:rotate-right', 'Rotate canvas right', 'VIEW', () => void runAction('rotate-right'), {
    shortcut: keyFor('rotate-right'),
    keywords: ['turn canvas clockwise'],
  });
  add('view:flip-horizontal', 'Flip canvas horizontally', 'VIEW', () => void runAction('flip-horizontal'), {
    shortcut: keyFor('flip-horizontal'),
    keywords: ['mirror canvas', 'mirror view', 'flip view', 'check proportions'],
  });
  add('view:flip-vertical', 'Flip canvas vertically', 'VIEW', () => void runAction('flip-vertical'), {
    shortcut: keyFor('flip-vertical'),
    keywords: ['mirror canvas', 'mirror view', 'flip view upside down'],
  });
  add('view:rotate-reset', 'Reset canvas rotation', 'VIEW', () => void runAction('rotate-reset'), {
    shortcut: keyFor('rotate-reset'),
    keywords: ['straighten canvas', '0 degrees'],
  });
  add('view:grayscale', 'Grayscale (value check)', 'VIEW', () => toggleGrayscale(), {
    shortcut: 'Ctrl+Y',
    keywords: ['black and white view', 'value study', 'tonal check'],
  });
  add('view:outline', 'Outline view (vector shapes as lines)', 'VIEW', () => toggleOutlineView(), {
    shortcut: 'Ctrl+Shift+Y',
    keywords: ['wireframe', 'outline mode', 'paths only', 'illustrator', 'inkscape'],
  });
  add('view:soft-proof', 'Print preview (CMYK soft proof)', 'VIEW', () => toggleSoftProof(), {
    keywords: ['cmyk proof', 'press simulation', 'gamut proof'],
  });
  add('view:proof-paper', 'Simulate paper white', 'VIEW', () => toggleProofPaperWhite(), {
    keywords: ['paper stock tint', 'cmyk paper'],
  });
  add('view:proof-ink', 'Simulate black ink', 'VIEW', () => toggleProofBlackInk(), {
    keywords: ['cmyk black point', 'printed black'],
  });
  add('view:gamut-warn', 'Non-printable colours gamut warning', 'VIEW', () => cycleProofGamutWarn(), {
    keywords: ['out of gamut alert', 'delta e', 'print warning'],
  });
  add('view:zen-mode', 'Zen mode (hide all chrome)', 'VIEW', () => toggleChrome(), {
    shortcut: 'Tab',
    keywords: ['fullscreen', 'distraction free', 'hide UI'],
  });
  add('view:rulers', 'Rulers on/off', 'VIEW', () => toggleRulers(), {
    shortcut: keyFor('toggle-rulers'),
    keywords: ['pixel ruler', 'grid measurement'],
  });
  // Units for rulers, the measure readout and the transform fields (mm / pt: v0.252.0).
  const UNIT_NAMES: Record<string, string> = { px: 'pixels', pt: 'points', mm: 'millimetres', cm: 'centimetres', in: 'inches' };
  for (const u of GUIDE_UNITS) {
    add(`view:units-${u}`, `Units: ${UNIT_NAMES[u]} (${u})`, 'VIEW', () => setGuideUnits(u), {
      keywords: ['measurement units', 'ruler units', u, UNIT_NAMES[u]],
    });
  }
  add('view:guides-edit', 'Edit guides (draw / move / angle)', 'VIEW', () => toggleGuidesEditing(), {
    shortcut: keyFor('toggle-guides-edit'),
    keywords: ['guidelines', 'snapping lines'],
  });
  add('view:smart-guides', 'Smart guides on/off', 'VIEW', () => toggleSmartGuides(), {
    shortcut: keyFor('toggle-smart-guides'),
    keywords: ['snap', 'snapping', 'align shapes', 'alignment guides', 'magnet'],
  });
  add('view:measure', 'Measure (distance & angle)', 'VIEW', () => toggleMeasuring(), {
    shortcut: keyFor('toggle-measure'),
    keywords: ['tape measure', 'protractor', 'pixel distance'],
  });
  add('view:symmetry-vert', 'Symmetry — vertical', 'VIEW', () => toggleSymmetryAxis('vertical'), {
    shortcut: keyFor('toggle-symmetry'),
    keywords: ['mirror left right', 'vertical symmetry'],
  });
  add('view:symmetry-horiz', 'Symmetry — horizontal', 'VIEW', () => toggleSymmetryAxis('horizontal'), {
    keywords: ['mirror top bottom', 'horizontal symmetry'],
  });
  add('view:symmetry-axis', 'Move symmetry axis', 'VIEW', () => toggleSymmetryEditing(), {
    shortcut: keyFor('toggle-symmetry-move-axis'),
    keywords: ['reposition symmetry center'],
  });
  add('view:scrollbars', 'Toggle canvas scrollbars', 'VIEW', () => toggleScrollbars(), {
    keywords: ['scroll bars', 'canvas bars'],
  });
  add('view:toolbar-orientation', 'Toggle horizontal / vertical toolbar', 'VIEW', () => toggleToolbarOrientation(), {
    keywords: ['dock strip top', 'horizontal toolbar'],
  });
  for (const w of listWorkspaceDefs()) {
    add(`view:workspace-${w.id}`, `Workspace: ${w.label}`, 'VIEW', () => chooseWorkspace(w.id), {
      keywords: ['workspace', 'layout', w.label.toLowerCase(), ...(w.id === 'pro' ? ['krita', 'photoshop', 'docked', 'professional'] : ['procreate'])],
      disabled: w.id !== workspace() && !!workspaceBlockedReason(w.id),
    });
  }
  add('view:reset-layout', 'Reset panel layout', 'VIEW', () => {
    resetWorkspaceLayout();
    flashNotice('Panel layout reset');
  }, {
    keywords: ['default panels', 'restore workspace'],
  });
  add('view:theme', 'Toggle dark / light theme', 'VIEW', () => toggleTheme(), {
    keywords: ['light mode', 'dark mode', 'night mode', 'appearance'],
  });

  // ─── 7. ADJUSTMENTS & FILTERS ───
  for (const section of ADJUSTMENT_SECTIONS) {
    for (const kind of section.kinds) {
      const label = ADJUSTMENT_LABELS[kind] || kind;
      add(`adj:${kind}`, `${label} (Adjustment)`, 'ADJUSTMENTS', () => startAdjustment(kind), {
        keywords: [section.title.toLowerCase(), 'filter', 'effect', 'image adjustment'],
      });
    }
  }

  // ─── 8. ANIMATION ───
  add('anim:toggle', 'Animation mode on/off', 'ANIMATION', () => setAnimationEnabled(), {
    shortcut: keyFor('anim-toggle'),
    keywords: ['timeline', 'frames', 'assist', 'flipbook'],
  });
  add('anim:play-pause', 'Animation: Play / Pause', 'ANIMATION', () => void runAction('anim-play-pause'), {
    shortcut: keyFor('anim-play-pause'),
    keywords: ['playback', 'start stop animation'],
  });
  add('anim:prev-frame', 'Animation: Previous frame', 'ANIMATION', () => void runAction('anim-prev-frame'), {
    shortcut: keyFor('anim-prev-frame'),
    keywords: ['flip backward', 'step back'],
  });
  add('anim:next-frame', 'Animation: Next frame', 'ANIMATION', () => void runAction('anim-next-frame'), {
    shortcut: keyFor('anim-next-frame'),
    keywords: ['flip forward', 'step next'],
  });
  add('anim:first-frame', 'Animation: First frame', 'ANIMATION', () => void runAction('anim-first-frame'), {
    shortcut: keyFor('anim-first-frame'),
    keywords: ['jump to start'],
  });
  add('anim:last-frame', 'Animation: Last frame', 'ANIMATION', () => void runAction('anim-last-frame'), {
    shortcut: keyFor('anim-last-frame'),
    keywords: ['jump to end'],
  });
  add('anim:add-frame', 'Animation: Add new frame', 'ANIMATION', () => void runAction('anim-add-frame'), {
    shortcut: keyFor('anim-add-frame'),
    keywords: ['insert frame', 'new drawing frame'],
  });
  add('anim:onion-skin', 'Animation: Onion skins on/off', 'ANIMATION', () => void runAction('anim-toggle-onion'), {
    shortcut: keyFor('anim-toggle-onion'),
    keywords: ['ghost frames', 'light table', 'previous frame outline'],
  });

  // ─── 9. PANELS ───
  add('panel:layers', 'Layers panel', 'PANELS', () => toggleLayersPanel(), {
    shortcut: keyFor('toggle-layers-panel'),
    keywords: ['layer stack', 'show layers'],
  });
  add('panel:brush', 'Brush settings panel', 'PANELS', () => toggleBrushPanel(), {
    shortcut: keyFor('toggle-brush-panel'),
    keywords: ['brush options', 'nib', 'dynamics', 'stabilizer', 'jitter'],
  });
  add('panel:properties', 'Properties panel', 'PANELS', () => togglePropertiesPanel(), {
    keywords: ['adjustment layer properties', 'inspector'],
  });
  add('panel:navigator', 'Navigator panel', 'PANELS', () => toggleNavigatorPanel(), {
    keywords: ['overview', 'minimap', 'mini map', 'thumbnail', 'pan view', 'krita'],
  });
  add('panel:history', 'Undo history panel', 'PANELS', () => toggleHistoryPanel(), {
    keywords: ['history', 'undo list', 'steps', 'go back', 'krita', 'photoshop'],
  });
  add('panel:reference', 'Reference image window', 'PANELS', () => toggleReference(), {
    shortcut: keyFor('toggle-reference'),
    keywords: ['floating reference', 'moodboard photo'],
  });
  add('panel:align', 'Transform & align panel', 'PANELS', () => toggleAlignPanel(), {
    keywords: ['align layers', 'center layer', 'distribute spacing', 'exact position size', 'width height pixels', 'rotation angle', 'align distribute'],
  });
  // The Text window became a section of Properties (v0.267.0): this opens both.
  add('panel:text', 'Text options (in Properties)', 'PANELS', () => {
    setTool('text');
    togglePropertiesPanel(true);
  }, {
    keywords: ['font', 'typography', 'character panel', 'text panel'],
  });
  add('panel:palettes', 'Palette manager', 'PANELS', () => togglePalettes(), {
    keywords: ['color swatches', 'saved colors'],
  });

  // ─── 10. HELP & SETTINGS ───
  add('help:shortcuts', 'Shortcuts & gestures reference', 'HELP', () => toggleHelp(), {
    shortcut: keyFor('toggle-help'),
    keywords: ['keyboard guide', 'hotkeys', 'cheat sheet', 'touch gestures'],
  });
  add('help:settings', 'Settings dialog…', 'HELP', () => toggleSettings(), {
    shortcut: keyFor('toggle-settings'),
    keywords: ['preferences', 'configure shortcuts', 'history budget', 'cursor style'],
  });
  add('help:tour', 'Take the onboarding tour', 'HELP', () => startTour(), {
    keywords: ['guided walk', 'first run tutorial'],
  });
  add('help:whats-new', "What's new changelog", 'HELP', () => openWhatsNew(), {
    keywords: ['recent updates', 'release notes', 'version changes'],
  });
  // v0.241.13: version, device, GPU and recent problems, for a bug report.
  add('help:copy-report', 'Copy diagnostic report', 'HELP', () => {
    void copyText(buildReport()).then((ok) => flashNotice(ok ? 'Diagnostic report copied — paste it into your message' : 'Could not copy the report', 2600));
  }, {
    keywords: ['bug report', 'diagnostics', 'debug info', 'support', 'problem', 'crash'],
  });
  add('help:about', 'About HappyPaint', 'HELP', () => openAbout(), {
    keywords: ['version information', 'credits'],
  });
  add('help:licence', 'Licence: activate or check', 'HELP', () => openLicence(), {
    keywords: ['license key', 'activate', 'activation', 'premium', 'purchase', 'serial'],
  });
  add('help:recording', 'Record drawing (time-lapse)', 'HELP', () => toggleRecording(), {
    keywords: ['record video', 'time-lapse speed paint'],
  });
  add('help:screen-capture', 'Screen capture (whole UI)', 'HELP', () => toggleScreenCapture(), {
    keywords: ['record screen', 'video capture'],
  });

  return items;
}

/**
 * Searches and ranks commands based on a query string.
 */
export function searchCommands(items: CommandItem[], rawQuery: string): CommandItem[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return items;
  }

  interface Scored {
    item: CommandItem;
    score: number;
  }

  const scored: Scored[] = [];

  for (const item of items) {
    const title = item.title.toLowerCase();
    const category = item.category.toLowerCase();
    const shortcut = item.shortcut?.toLowerCase() ?? '';
    const keywords = (item.keywords || []).map((k) => k.toLowerCase());

    let score = -1;

    // 1. Exact match on title or shortcut
    if (title === q || shortcut === q) {
      score = 1000;
    }
    // 2. Title starts with query
    else if (title.startsWith(q)) {
      score = 800 + (100 - title.length);
    }
    // 3. Word in title starts with query
    else if (title.split(/[\s—(/-]+/).some((w) => w.startsWith(q))) {
      score = 600;
    }
    // 4. Title contains query
    else if (title.includes(q)) {
      score = 400;
    }
    // 5. Shortcut contains query
    else if (shortcut && shortcut.replace(/\s+/g, '').includes(q.replace(/\s+/g, ''))) {
      score = 350;
    }
    // 6. Keyword starts with or equals query
    else if (keywords.some((k) => k.startsWith(q))) {
      score = 300;
    }
    // 7. Keyword contains query
    else if (keywords.some((k) => k.includes(q))) {
      score = 200;
    }
    // 8. Category starts with query
    else if (category.startsWith(q)) {
      score = 150;
    }
    // 9. Category contains query
    else if (category.includes(q)) {
      score = 100;
    }

    if (score >= 0) {
      // Prioritize tools slightly when query is generic
      if (item.category === 'TOOLS') score += 10;
      scored.push({ item, score });
    }
  }

  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}
