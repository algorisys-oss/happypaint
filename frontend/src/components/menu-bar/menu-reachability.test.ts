import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The menu bar replaced five icon menus (View eye, Adjustments wand, File,
 * Capture, More), the Settings gear and the compact "More" list (v0.200.0).
 * Those lists had already drifted — Screen capture, Animation and Align were
 * missing at compact widths — so this pins that every action they offered still
 * has a menu-bar home, and that the editor no longer builds a second list.
 *
 * Source-text pins, like tool-reachability: run with `bun run test`.
 */

const src = (rel: string) => readFileSync(join(import.meta.dir, '..', '..', rel), 'utf8');
const MODEL = src('components/menu-bar/menu-model.ts');
const EDITOR = src('routes/editor.tsx');

/** Each old entry → the call that proves the menu bar still reaches it. */
const MUST_REACH: Record<string, string> = {
  'Save .happypaint': 'ctx.saveDocument',
  'Save As': 'ctx.saveDocumentAs',
  'Save book': 'ctx.saveBook',
  'Google Drive': 'ctx.openCloud',
  Export: 'ctx.openExport',
  'Canvas size': 'toggleDocProps(true)',
  'Camera photo': 'ctx.openCamera',
  Record: 'toggleRecording()',
  'Screen capture': 'toggleScreenCapture()',
  Replays: 'ctx.openReplays',
  Reference: 'toggleReference()',
  Animation: 'setAnimationEnabled()',
  'Transform & align': 'toggleAlignPanel()',
  'Text panel': 'toggleTextPanel()',
  'Reset panel layout': 'resetWorkspaceLayout()',
  Shortcuts: 'toggleHelp()',
  Theme: 'toggleTheme()',
  Settings: 'toggleSettings()',
  About: 'openAbout()',
  Grayscale: 'toggleGrayscale()',
  'Print preview': 'toggleSoftProof()',
  'Fill mode': "'toggle-fill-shape'",
  Rulers: 'toggleRulers()',
  Scrollbars: 'toggleScrollbars()',
  Measure: 'toggleMeasuring()',
  'Edit guides': 'toggleGuidesEditing()',
  Symmetry: "toggleSymmetryAxis('vertical')",
  Layers: 'toggleLayersPanel()',
  Properties: 'togglePropertiesPanel()',
  'Brush settings': 'toggleBrushPanel()',
  'Zen mode': 'toggleChrome()',
  'Horizontal toolbar': 'toggleToolbarOrientation()',
  // Shortcut-only before the menu bar.
  Undo: 'undo()',
  'Select all': 'selectAll()',
  'Invert selection': 'invertSelection()',
  'Copy to new layer': 'selectionToLayer(false)',
  'Merge visible': 'stampVisible()',
  'Zoom in': "'zoom-in'",
  'Rotate canvas': "'rotate-left'",
  'Mirror canvas': "'flip-horizontal'",
};

describe('menu bar reachability', () => {
  for (const [what, call] of Object.entries(MUST_REACH)) {
    test(`${what} is in the menu bar`, () => {
      expect(MODEL).toContain(call);
    });
  }

  test('the editor builds no second action list', () => {
    for (const gone of ['secondaryActions', '<ToolMenu', '<ViewMenu', 'More actions']) {
      expect(EDITOR).not.toContain(gone);
    }
    expect(EDITOR).toContain('<MenuBar');
  });
});

describe('header rows', () => {
  const TOOLBAR = src('components/toolbar/toolbar.tsx');
  const CSS = src('styles/global.css');

  test('the panel buttons sit at the right end of row 1, labelled (v0.204.3)', () => {
    // Moved up from row 2 (v0.201.2) so the options row keeps its width for
    // the tool's own options; the name is centred between the two ends.
    const row1 = EDITOR.slice(EDITOR.indexOf('<div class="editor__menurow" '), EDITOR.indexOf('class="editor__optionsrow"'));
    expect(row1).toContain('ref={setHeaderToolsEndEl}');
    expect(row1.indexOf('class="editor__name"')).toBeLessThan(row1.indexOf('<div class="editor__menurow-end">'));
    expect(TOOLBAR).toMatch(/<Portal mount=\{endEl\(\)\}>[\s\S]*?class="toolbar__brush"[\s\S]*?class="toolbar__guides"/);
    expect(CSS).toMatch(/\.editor__menurow \{[^}]*grid-template-columns: minmax\(max-content, 1fr\) auto minmax\(0, 1fr\)/);
    for (const label of ['Brushes', 'Brush settings', 'Guides', 'Layers'])
      expect(TOOLBAR).toContain(`<span class="editor__tools-label">${label}</span>`);
  });

  test('on the desktop, row 1 is the window title bar (v0.204.3)', () => {
    // Linux/Windows turn the system title bar off (desktop/src-tauri/src/lib.rs),
    // so the row must drag the window and carry minimise / maximise / close.
    expect(EDITOR).toContain('<div class="editor__menurow" {...dragRegion()}>');
    const end = EDITOR.slice(EDITOR.indexOf('<div class="editor__menurow-end">'), EDITOR.indexOf('class="editor__optionsrow"'));
    expect(end).toContain('<WindowControls />');
    const APP = src('app.tsx');
    expect(APP).toContain("<Show when={CUSTOM_TITLE_BAR && !location.pathname.startsWith('/editor')}>");
  });

  test('zoom is a menu at the end of row 2', () => {
    const row2 = EDITOR.slice(EDITOR.indexOf('class="editor__optionsrow"'), EDITOR.indexOf('</header>'));
    for (const id of ['zoom-in', 'zoom-out', 'zoom-fit', 'zoom-100']) expect(row2).toContain(`<option value="${id}">`);
    expect(row2).toContain('if (id) runAction(id);');
  });

  test('Brushes and Layers have buttons at the right end again (v0.201.4)', () => {
    const end = TOOLBAR.slice(TOOLBAR.indexOf('<Portal mount={endEl()}>'), TOOLBAR.indexOf('class="toolbar__resize"'));
    expect(end).toContain('aria-label="Brush library"');
    expect(end).toContain('onClick={() => toggleLayersPanel()}');
    expect(end.indexOf('aria-label="Brush library"')).toBeLessThan(end.indexOf('class="toolbar__brush"'));
    expect(end.indexOf('class="toolbar__guides"')).toBeLessThan(end.indexOf('toggleLayersPanel()'));
  });

  test("their popovers escape the row's sideways-scroll clipping", () => {
    // The row is overflow-x: auto, so overflow-y clips; an absolute popover
    // inside it was invisible. They are placed `fixed` from the button.
    expect(CSS).toMatch(/\.editor__optionsrow \{[^}]*overflow-x: auto/);
    expect(TOOLBAR).toContain(': anchoredBelow(brushAnchor)');
    expect(TOOLBAR).toContain(': anchoredBelow(guidesAnchor)');
    expect(TOOLBAR).toContain(': anchoredBelow(colorAnchor)');
  });
});

describe('side sliders fit the stage (v0.201.3)', () => {
  test('never taller than the canvas area, tracks flexible, offset clamped live', () => {
    const css = src('components/side-sliders/side-sliders.css');
    const tsx = src('components/side-sliders/side-sliders.tsx');
    expect(css).toMatch(/\.side-sliders \{[^}]*max-height: calc\(100% - 16px\)/);
    expect(css).toMatch(/\.side-sliders__track \{[^}]*flex: 0 1 150px/);
    expect(tsx).toContain('new ResizeObserver(measure)');
    expect(tsx).toContain('clampOffset(settingsState.sideSlidersOffset)');
  });
});
