import { beforeEach, describe, expect, test } from 'bun:test';
import {
  activeDockTab,
  DOCK_PANEL_IDS,
  isDockTabbed,
  resetPanelLayout,
  setActiveDockTab,
  setDockTabbed,
  tabDropSide,
  type DockPanelId,
  type HeadRect,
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

/**
 * Drag-a-panel-onto-a-header → tab join (v0.177.1). `tabDropSide` is the pure
 * half of that hit test; the DOM half only collects the rects. Getting it
 * wrong either eats an ordinary edge dock (a false positive anywhere over the
 * dock) or leaves the gesture dead, which is what round 12 reported.
 */
const head = (side: 'left' | 'right', left: number, top: number, right: number, bottom: number): HeadRect => ({
  side,
  rect: { left, top, right, bottom },
});

describe('tabDropSide', () => {
  const heads = [head('right', 1160, 40, 1440, 68), head('left', 0, 40, 280, 68)];

  test('a point inside a header joins that header\'s side', () => {
    expect(tabDropSide(1300, 50, heads)).toBe('right');
    expect(tabDropSide(140, 50, heads)).toBe('left');
  });

  test('the body below a header is not a join — that is an ordinary dock drop', () => {
    expect(tabDropSide(1300, 400, heads)).toBeNull();
  });

  test('the edges of a header count (a drop right on the boundary still joins)', () => {
    expect(tabDropSide(1160, 40, heads)).toBe('right');
    expect(tabDropSide(1440, 68, heads)).toBe('right');
  });

  test('a pixel outside is not a join', () => {
    expect(tabDropSide(1159, 50, heads)).toBeNull();
    expect(tabDropSide(1300, 69, heads)).toBeNull();
  });

  test('no headers (nothing docked) never joins', () => {
    expect(tabDropSide(1300, 50, [])).toBeNull();
  });

  test('a zero-width header is ignored — a hidden panel is not a drop target', () => {
    expect(tabDropSide(0, 50, [head('left', 0, 40, 0, 68)])).toBeNull();
  });
});
