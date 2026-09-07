import { beforeEach, describe, expect, test } from 'bun:test';
import {
  activeDockTab,
  DOCK_PANEL_IDS,
  isDockTabbed,
  resetPanelLayout,
  setActiveDockTab,
  setDockTabbed,
  type DockPanelId,
} from './dock-store';

/**
 * Dock tab mode (v0.177.0) — a side's docked panels sharing one tab strip.
 *
 * The fallback in `activeDockTab` is what these cover: the stored tab is a
 * persisted id, and the panel it names can be closed, torn off or docked to
 * the other side between one launch and the next. Getting that wrong shows a
 * strip of tabs above an empty body, which reads as a broken app.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const open = (...ids: DockPanelId[]) => ids;

beforeEach(() => resetPanelLayout());

describe('tab mode', () => {
  test('sides start stacked and toggle independently', () => {
    expect(isDockTabbed('left')).toBe(false);
    expect(isDockTabbed('right')).toBe(false);
    setDockTabbed('right', true);
    expect(isDockTabbed('right')).toBe(true);
    expect(isDockTabbed('left')).toBe(false);
  });

  test('reset puts both sides back to stacked', () => {
    setDockTabbed('left', true);
    setDockTabbed('right', true);
    resetPanelLayout();
    expect(isDockTabbed('left')).toBe(false);
    expect(isDockTabbed('right')).toBe(false);
  });
});

describe('activeDockTab', () => {
  test('with nothing chosen, the first open panel shows', () => {
    expect(activeDockTab('right', open('layers', 'color'))).toBe('layers');
  });

  test('a chosen tab wins over the first one', () => {
    setActiveDockTab('right', 'color');
    expect(activeDockTab('right', open('layers', 'color'))).toBe('color');
  });

  test('a chosen tab that is no longer open falls back to the first', () => {
    setActiveDockTab('right', 'color');
    expect(activeDockTab('right', open('layers', 'palettes'))).toBe('layers');
  });

  test('an empty side has no tab at all', () => {
    setActiveDockTab('right', 'color');
    expect(activeDockTab('right', open())).toBeNull();
  });

  test('the two sides keep their own active tab', () => {
    setActiveDockTab('left', 'palettes');
    setActiveDockTab('right', 'color');
    expect(activeDockTab('left', open('palettes', 'color'))).toBe('palettes');
    expect(activeDockTab('right', open('palettes', 'color'))).toBe('color');
  });
});

describe('panel ids', () => {
  test('align is a dockable panel like any other', () => {
    expect(DOCK_PANEL_IDS).toContain('align');
  });

  test('every id is unique — a duplicate would make two sections share a slot', () => {
    expect(new Set(DOCK_PANEL_IDS).size).toBe(DOCK_PANEL_IDS.length);
  });
});
