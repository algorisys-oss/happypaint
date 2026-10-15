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
  'Align & distribute': 'toggleAlignPanel()',
  'Reset panel layout': 'resetPanelLayout()',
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

describe('options row (header row 2)', () => {
  const TOOLBAR = src('components/toolbar/toolbar.tsx');
  const CSS = src('styles/global.css');

  test('brush dynamics and guides sit at the right end of the row (v0.201.2)', () => {
    expect(EDITOR).toContain('ref={setHeaderToolsEndEl}');
    expect(TOOLBAR).toMatch(/<Portal mount=\{endEl\(\)\}>[\s\S]*?class="toolbar__brush"[\s\S]*?class="toolbar__guides"/);
    expect(CSS).toMatch(/\.editor__tools--end \{[^}]*margin-left: auto/);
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
