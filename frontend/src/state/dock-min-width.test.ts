import { beforeEach, describe, expect, test } from 'bun:test';
import {
  DOCK_MAX_W,
  DOCK_MIN_W,
  DOCK_PANEL_IDS,
  DOCK_PANEL_MIN_W,
  dockMinWidth,
  dockWidth,
  parseLayout,
  renderedDockWidth,
  replacePanelLayout,
  resetPanelLayout,
  setDockWidth,
} from './dock-store';

/**
 * A dock is never drawn narrower than the panels it hosts (field test,
 * Anshika, v0.253.7). The side docks share `DOCK_MIN_W` (190), but the Layers
 * panel needs ~253px: in a right dock dragged narrow, `.dock__section`'s
 * `overflow: hidden` cut off every row's ⋯ (Layer options) and the right end
 * of the Opacity slider. Floating, or in a left dock still at its default
 * 280, the same panel fit — which is why it looked like a right-side bug.
 *
 * Run with `bun run test` (from `frontend/`).
 */

beforeEach(() => resetPanelLayout());

describe('dockMinWidth', () => {
  test('an empty dock, or only small panels, keeps the shared minimum', () => {
    expect(dockMinWidth([], false)).toBe(DOCK_MIN_W);
    expect(dockMinWidth(['history', 'align'], false)).toBe(DOCK_MIN_W);
  });

  test('the widest hosted panel sets the minimum', () => {
    expect(dockMinWidth(['layers'], false)).toBe(DOCK_PANEL_MIN_W.layers.fine);
    expect(dockMinWidth(['history', 'layers', 'color'], false)).toBe(DOCK_PANEL_MIN_W.layers.fine);
    expect(dockMinWidth(['layers', 'brush'], false)).toBe(
      Math.max(DOCK_PANEL_MIN_W.layers.fine, DOCK_PANEL_MIN_W.brush.fine),
    );
  });

  test('a coarse pointer uses the touch-sized minimum', () => {
    expect(dockMinWidth(['layers'], true)).toBe(DOCK_PANEL_MIN_W.layers.coarse);
    expect(dockMinWidth(['layers'], true)).toBeGreaterThan(dockMinWidth(['layers'], false));
  });

  test('Layers fits its measured content (header actions 253px, rows 230px)', () => {
    expect(DOCK_PANEL_MIN_W.layers.fine).toBeGreaterThanOrEqual(253);
    expect(DOCK_PANEL_MIN_W.layers.coarse).toBeGreaterThanOrEqual(287);
  });

  test('every panel has an entry inside the dock range', () => {
    for (const id of DOCK_PANEL_IDS) {
      const m = DOCK_PANEL_MIN_W[id];
      for (const w of [m.fine, m.coarse]) {
        expect(w).toBeGreaterThanOrEqual(DOCK_MIN_W);
        expect(w).toBeLessThanOrEqual(DOCK_MAX_W);
      }
      expect(m.coarse).toBeGreaterThanOrEqual(m.fine);
    }
  });
});

describe('renderedDockWidth', () => {
  test('the bug: a right dock dragged to 190 is still drawn wide enough for Layers', () => {
    setDockWidth('right', 190);
    expect(dockWidth('right')).toBe(190); // the user's choice is kept…
    expect(renderedDockWidth('right', ['layers'])).toBeGreaterThanOrEqual(253); // …but not drawn below Layers
  });

  test('the narrow width comes back when only small panels are docked', () => {
    setDockWidth('right', 190);
    expect(renderedDockWidth('right', ['history'])).toBe(190);
  });

  test('a width wider than the minimum is drawn as chosen, on either side', () => {
    setDockWidth('left', 340);
    setDockWidth('right', 340);
    expect(renderedDockWidth('left', ['layers'])).toBe(340);
    expect(renderedDockWidth('right', ['layers'])).toBe(340);
  });

  test('both sides use the same rule', () => {
    setDockWidth('left', 190);
    setDockWidth('right', 190);
    expect(renderedDockWidth('left', ['layers'])).toBe(renderedDockWidth('right', ['layers']));
  });

  test('a layout saved too narrow (before the fix) is drawn right without a migration', () => {
    const l = parseLayout(JSON.stringify({ width: { left: 280, right: 190 } }));
    replacePanelLayout(l);
    expect(dockWidth('right')).toBe(190);
    expect(renderedDockWidth('right', ['layers'])).toBe(DOCK_PANEL_MIN_W.layers.fine);
  });
});
