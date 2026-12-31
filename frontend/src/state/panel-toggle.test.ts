import { beforeEach, describe, expect, test } from 'bun:test';
import {
  isDockCollapsed,
  joinFloatGroup,
  floatGroups,
  placement,
  resetPanelLayout,
  savePanelOpen,
  setActiveDockTab,
  setDockTabbed,
  setGroupActive,
  setPlacement,
  toggleDockCollapsed,
  toggleGroupCollapsed,
  activeDockTab,
} from './dock-store';
import { floatStack } from './float-stack';
import { panelInFullView, switchPanel } from './panel-toggle';

/**
 * A panel's button closes it only when it is all in view; else it shows it
 * (v0.273.1). Overlap needs real windows: see the browser test
 * `docs/testing/panel-icons-2026-12-31/`.
 */
const make = (id: 'layers' | 'brush' | 'color', isOpen: boolean) => {
  let open = isOpen;
  savePanelOpen(id, open);
  return { isOpen: () => open, set: (o: boolean) => { open = o; savePanelOpen(id, o); } };
};

beforeEach(() => resetPanelLayout());

describe('side dock', () => {
  beforeEach(() => {
    setPlacement('layers', { kind: 'dock', side: 'right' });
    setPlacement('brush', { kind: 'dock', side: 'right' });
  });

  test('behind another tab: shows its tab, then closes', () => {
    const layers = make('layers', true);
    make('brush', true);
    setDockTabbed('right', true);
    setActiveDockTab('right', 'brush');
    expect(panelInFullView('layers')).toBe(false);
    switchPanel('layers', layers);
    expect(layers.isOpen()).toBe(true);
    expect(activeDockTab('right', ['layers', 'brush'])).toBe('layers');
    switchPanel('layers', layers);
    expect(layers.isOpen()).toBe(false);
  });

  test('folded section: unfolds, then closes', () => {
    const layers = make('layers', true);
    toggleDockCollapsed('layers');
    switchPanel('layers', layers);
    expect([layers.isOpen(), isDockCollapsed('layers')]).toEqual([true, false]);
    switchPanel('layers', layers);
    expect(layers.isOpen()).toBe(false);
  });

  test('a stored tab of a CLOSED neighbour does not hide this one', () => {
    const layers = make('layers', true);
    make('brush', false);
    setDockTabbed('right', true);
    setActiveDockTab('right', 'brush');
    expect(panelInFullView('layers')).toBe(true);
    switchPanel('layers', layers);
    expect(layers.isOpen()).toBe(false);
  });
});

describe('floating group', () => {
  const gid = () => {
    const at = placement('layers');
    if (at.kind !== 'group') throw new Error('not grouped');
    return at.group;
  };
  beforeEach(() => {
    setPlacement('color', { kind: 'float', x: 10, y: 10 });
    joinFloatGroup('layers', { panel: 'color', rect: { x: 10, y: 10, w: 300, h: 400 } });
  });

  test('folded: a press unfolds it on that panel and raises the group', () => {
    const layers = make('layers', true);
    make('color', true);
    setGroupActive(gid(), 'color');
    toggleGroupCollapsed(gid(), true);
    switchPanel('layers', layers);
    const g = floatGroups()[gid()];
    expect([layers.isOpen(), g.collapsed, g.active]).toEqual([true, false, 'layers']);
    expect(floatStack().at(-1)).toBe(`group:${gid()}`);
  });

  test('closed: opens on its tab, unfolded', () => {
    const layers = make('layers', false);
    make('color', true);
    setGroupActive(gid(), 'color');
    toggleGroupCollapsed(gid(), true);
    switchPanel('layers', layers);
    const g = floatGroups()[gid()];
    expect([layers.isOpen(), g.collapsed, g.active]).toEqual([true, false, 'layers']);
  });
});
