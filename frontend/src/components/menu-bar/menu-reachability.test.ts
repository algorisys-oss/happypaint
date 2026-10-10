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
