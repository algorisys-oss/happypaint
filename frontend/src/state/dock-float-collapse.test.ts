import { beforeEach, describe, expect, test } from 'bun:test';
import {
  isDockCollapsed,
  isFloatCollapsed,
  panelSizeStyle,
  resetPanelLayout,
  setPanelSize,
  toggleDockCollapsed,
  toggleFloatCollapsed,
} from './dock-store';

/**
 * Floating-panel collapse (artist feedback round 23). A floating panel folds
 * to its title bar the way a docked section already could.
 *
 * It is a separate flag from the docked accordion on purpose: folding a panel
 * while it floats must not make it arrive folded when docked, and vice versa.
 *
 * Run with `bun run test` (from `frontend/`).
 */

beforeEach(() => resetPanelLayout());

describe('floating collapse', () => {
  test('starts expanded and toggles per panel', () => {
    expect(isFloatCollapsed('layers')).toBe(false);
    toggleFloatCollapsed('layers');
    expect(isFloatCollapsed('layers')).toBe(true);
    expect(isFloatCollapsed('brush')).toBe(false);
    toggleFloatCollapsed('layers');
    expect(isFloatCollapsed('layers')).toBe(false);
  });

  test('is independent of the docked accordion', () => {
    toggleFloatCollapsed('brush');
    expect(isDockCollapsed('brush')).toBe(false);
    toggleDockCollapsed('layers');
    expect(isFloatCollapsed('layers')).toBe(false);
  });

  test('reset layout expands every panel', () => {
    toggleFloatCollapsed('palettes');
    resetPanelLayout();
    expect(isFloatCollapsed('palettes')).toBe(false);
  });

  test('a collapsed panel drops its height but keeps its width', () => {
    setPanelSize('layers', { w: 300, h: 500 });
    expect(panelSizeStyle('layers').height).toBe('500px');
    toggleFloatCollapsed('layers');
    const s = panelSizeStyle('layers');
    expect(s.width).toBe('300px');
    expect(s.height).toBeUndefined();
    // The saved size survives, so expanding restores it.
    toggleFloatCollapsed('layers');
    expect(panelSizeStyle('layers').height).toBe('500px');
  });
});
