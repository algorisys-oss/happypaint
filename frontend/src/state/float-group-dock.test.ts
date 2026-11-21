import { beforeEach, describe, expect, test } from 'bun:test';
import {
  activeDockTab,
  dockGroup,
  floatDockedAsGroup,
  floatGroups,
  groupOfPanel,
  isDockTabbed,
  joinFloatGroup,
  panelsDockedTo,
  placement,
  resetPanelLayout,
  setDockTabbed,
  setGroupActive,
  setPanelFloat,
  setPlacement,
} from './dock-store';

/**
 * A floating group docks and undocks as one unit (artist feedback round 38):
 * "we should be able to dock the entire group to the left or right side ...
 * Similarly, undock the entire group at once."
 */

beforeEach(() => resetPanelLayout());

const RECT = { x: 400, y: 60, w: 280, h: 500 };

/** Align + Palettes floating as one group, Palettes showing. */
function alignPalettesGroup(): string {
  joinFloatGroup('palettes', { panel: 'align', rect: RECT });
  return groupOfPanel('align')!;
}

describe('dockGroup', () => {
  test('to an empty side: every member docks, as tabs, and the group is gone', () => {
    const gid = alignPalettesGroup();
    dockGroup(gid, 'left', { tab: false, index: 0 });
    expect(placement('align')).toEqual({ kind: 'dock', side: 'left' });
    expect(placement('palettes')).toEqual({ kind: 'dock', side: 'left' });
    expect(floatGroups()).toEqual({});
    expect(panelsDockedTo('left')).toEqual(['align', 'palettes']);
    expect(isDockTabbed('left')).toBe(true);
    expect(activeDockTab('left', ['align', 'palettes'])).toBe('palettes');
  });

  test('the showing tab stays the showing tab', () => {
    const gid = alignPalettesGroup();
    setGroupActive(gid, 'align');
    dockGroup(gid, 'left', { tab: false });
    expect(activeDockTab('left', ['align', 'palettes'])).toBe('align');
  });

  test('an edge drop beside stacked panels slots the members in together and keeps stacking', () => {
    // Right side: Layers (home) + Properties (docked by default).
    expect(panelsDockedTo('right')).toEqual(['layers', 'properties']);
    const gid = alignPalettesGroup();
    dockGroup(gid, 'right', { tab: false, index: 1 });
    expect(panelsDockedTo('right')).toEqual(['layers', 'align', 'palettes', 'properties']);
    expect(isDockTabbed('right')).toBe(false);
  });

  test('a drop on a docked header joins that side as tabs, at the end', () => {
    const gid = alignPalettesGroup();
    dockGroup(gid, 'right', { tab: true });
    expect(panelsDockedTo('right')).toEqual(['layers', 'properties', 'align', 'palettes']);
    expect(isDockTabbed('right')).toBe(true);
    expect(activeDockTab('right', panelsDockedTo('right'))).toBe('palettes');
  });

  test('a side already in tab mode stays in tab mode on an edge drop', () => {
    setDockTabbed('right', true);
    const gid = alignPalettesGroup();
    dockGroup(gid, 'right', { tab: false, index: 0 });
    expect(isDockTabbed('right')).toBe(true);
    expect(panelsDockedTo('right')).toEqual(['align', 'palettes', 'layers', 'properties']);
  });

  test('a group holding Layers docks it too', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    dockGroup(groupOfPanel('layers')!, 'left', { tab: false });
    expect(placement('layers')).toEqual({ kind: 'dock', side: 'left' });
    expect(panelsDockedTo('left')).toEqual(['layers', 'align']);
  });

  test('an unknown group changes nothing', () => {
    dockGroup('nope', 'left', { tab: false });
    expect(panelsDockedTo('left')).toEqual([]);
  });
});

describe('floatDockedAsGroup', () => {
  test("a side's open panels leave together as one group, the showing tab still showing", () => {
    setPlacement('align', { kind: 'dock', side: 'left' });
    setPlacement('palettes', { kind: 'dock', side: 'left' });
    setDockTabbed('left', true);
    const gid = floatDockedAsGroup('left', ['align', 'palettes'], RECT)!;
    expect(gid).toBeTruthy();
    expect(floatGroups()[gid]).toEqual({ ...RECT, members: ['align', 'palettes'], active: 'align', collapsed: false });
    expect(placement('align')).toEqual({ kind: 'group', group: gid });
    expect(panelsDockedTo('left')).toEqual([]);
  });

  test('stacked panels float as a group too, the top one showing', () => {
    const gid = floatDockedAsGroup('right', ['layers', 'properties'], RECT)!;
    expect(floatGroups()[gid].members).toEqual(['layers', 'properties']);
    expect(floatGroups()[gid].active).toBe('layers');
    expect(panelsDockedTo('right')).toEqual([]);
  });

  test('a closed panel stays docked; one open panel is not a group', () => {
    setPlacement('align', { kind: 'dock', side: 'left' });
    setPlacement('palettes', { kind: 'dock', side: 'left' });
    expect(floatDockedAsGroup('left', ['align'], RECT)).toBeNull();
    expect(panelsDockedTo('left')).toEqual(['align', 'palettes']);
  });

  test('undock then dock again restores the side', () => {
    setPlacement('align', { kind: 'dock', side: 'left' });
    setPlacement('palettes', { kind: 'dock', side: 'left' });
    const gid = floatDockedAsGroup('left', ['align', 'palettes'], RECT)!;
    dockGroup(gid, 'left', { tab: false });
    expect(panelsDockedTo('left')).toEqual(['align', 'palettes']);
    expect(floatGroups()).toEqual({});
  });
});
