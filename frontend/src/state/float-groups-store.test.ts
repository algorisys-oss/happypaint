import { beforeEach, describe, expect, test } from 'bun:test';
import {
  detachFromGroup,
  floatGroups,
  groupOfPanel,
  hostedElsewhere,
  isFloatingWindow,
  joinFloatGroup,
  panelFloat,
  parseLayout,
  placement,
  registerFloatPositioner,
  resetPanelLayout,
  setPanelFloat,
  setPlacement,
} from './dock-store';

/**
 * Floating panel groups through the store (v0.190.0): join, tear out,
 * dissolve, persistence. The reducers are tested in float-groups.test.ts; this
 * covers what the store adds — per-panel "is it floating", the survivor
 * landing where the group was, and the saved layout.
 */

beforeEach(() => resetPanelLayout());

const RECT = { x: 400, y: 60, w: 280, h: 500 };

describe('isFloatingWindow', () => {
  test("Layers floats only as kind 'float' (its home is the right dock)", () => {
    expect(isFloatingWindow('layers')).toBe(false);
    setPanelFloat('layers', { x: 10, y: 10 });
    expect(isFloatingWindow('layers')).toBe(true);
  });
  test('Align floats at home; docked it does not', () => {
    expect(isFloatingWindow('align')).toBe(true);
    setPlacement('align', { kind: 'dock', side: 'left' });
    expect(isFloatingWindow('align')).toBe(false);
  });
});

describe('join and tear out', () => {
  test('two floating panels become one group; both are hosted by it', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    const gid = groupOfPanel('layers')!;
    expect(gid).toBeTruthy();
    expect(groupOfPanel('align')).toBe(gid);
    expect(floatGroups()[gid].members).toEqual(['layers', 'align']);
    expect(hostedElsewhere('align')).toBe(true);
    expect(isFloatingWindow('layers')).toBe(false); // the group is the window now
  });

  test('tearing one out of two dissolves the group; the survivor floats where the group was', () => {
    let landed: { x: number; y: number } | null = null;
    registerFloatPositioner('align', (p) => {
      landed = p;
    });
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    detachFromGroup('layers');
    expect(Object.keys(floatGroups())).toEqual([]);
    expect(placement('align')).toEqual({ kind: 'home' });
    expect(landed).toEqual({ x: 400, y: 60 });
  });

  test("a store-floated survivor (Layers) floats at the group's spot", () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    detachFromGroup('align');
    expect(panelFloat('layers')).toEqual({ x: 400, y: 60 });
  });

  test('floating a grouped Layers panel elsewhere takes it out of the group first', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    joinFloatGroup('palettes', { panel: 'align', rect: RECT });
    setPanelFloat('layers', { x: 900, y: 300 });
    expect(placement('layers')).toEqual({ kind: 'float', x: 900, y: 300 });
    expect(floatGroups()[groupOfPanel('align')!].members).toEqual(['align', 'palettes']);
  });

  test('docking a grouped panel leaves the group', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    joinFloatGroup('palettes', { panel: 'align', rect: RECT });
    detachFromGroup('palettes');
    setPlacement('palettes', { kind: 'dock', side: 'right' });
    expect(floatGroups()[groupOfPanel('align')!].members).toEqual(['layers', 'align']);
  });
});

describe('saved layout', () => {
  test('a group survives save + load', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    const gid = groupOfPanel('layers')!;
    // What persist() writes for these keys (no localStorage under bun test).
    const raw = JSON.stringify({ layers: placement('layers'), align: placement('align'), groups: floatGroups() });
    const l = parseLayout(raw);
    expect(l.layers).toEqual({ kind: 'group', group: gid });
    expect(l.groups[gid]).toEqual({ ...RECT, members: ['layers', 'align'], active: 'align', collapsed: false });
  });

  test('a layout saved before groups existed loads with none', () => {
    expect(parseLayout(JSON.stringify({ align: { kind: 'home' } })).groups).toEqual({});
  });

  test('a damaged group is repaired on load, never left pointing at nothing', () => {
    const raw = JSON.stringify({
      layers: { kind: 'group', group: 'g1' },
      align: { kind: 'group', group: 'gone' },
      groups: { g1: { x: 1, y: 2, members: ['layers'], active: 'layers', collapsed: false } },
    });
    const l = parseLayout(raw);
    expect(l.groups).toEqual({});
    expect(l.layers).toEqual({ kind: 'home' });
    expect(l.align).toEqual({ kind: 'home' });
  });

  test('reset clears every group', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('align', { panel: 'layers', rect: RECT });
    resetPanelLayout();
    expect(floatGroups()).toEqual({});
    expect(placement('align')).toEqual({ kind: 'home' });
  });
});

describe('placing a grouped panel elsewhere takes it out of the group (no duplicate panel)', () => {
  // Brush + Brushes grouped, then the Brush panel's "Dock back to the toolbar"
  // button: the group still listed it as a tab AND the toolbar drew it at home.
  test('docking a grouped panel back home dissolves a two-member group', () => {
    setPanelFloat('brush', { x: 10, y: 10 });
    joinFloatGroup('library', { panel: 'brush', rect: RECT });
    setPlacement('brush', { kind: 'home' });
    expect(placement('brush')).toEqual({ kind: 'home' });
    expect(groupOfPanel('brush')).toBeNull();
    expect(Object.values(floatGroups()).some((g) => g.members.includes('brush'))).toBe(false);
    expect(Object.keys(floatGroups())).toEqual([]); // one member left → dissolved
    expect(groupOfPanel('library')).toBeNull();
  });

  test('docking one panel out of a three-member group leaves the other two grouped', () => {
    setPanelFloat('brush', { x: 10, y: 10 });
    joinFloatGroup('library', { panel: 'brush', rect: RECT });
    joinFloatGroup('layers', { group: groupOfPanel('brush')! });
    setPlacement('library', { kind: 'home' });
    expect(placement('library')).toEqual({ kind: 'home' });
    expect(floatGroups()[groupOfPanel('brush')!].members).toEqual(['brush', 'layers']);
  });

  test('docking a grouped panel to a side dock removes it from the group', () => {
    setPanelFloat('brush', { x: 10, y: 10 });
    joinFloatGroup('library', { panel: 'brush', rect: RECT });
    joinFloatGroup('layers', { group: groupOfPanel('brush')! });
    setPlacement('library', { kind: 'dock', side: 'right' });
    expect(placement('library')).toEqual({ kind: 'dock', side: 'right' });
    expect(floatGroups()[groupOfPanel('brush')!].members).toEqual(['brush', 'layers']);
  });
});
