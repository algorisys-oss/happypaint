import { describe, expect, test } from 'bun:test';
import {
  activeGroupTab,
  floatTargetAt,
  joinGroup,
  leaveGroup,
  repairGroups,
  type GroupState,
} from './float-groups';
import type { DockPanelId, Placement } from './dock-store';

/**
 * Floating panel groups (artist feedback round 23 item 5, v0.190.0): drop a
 * floating panel on another floating panel's title and they become one window
 * with tabs. Pure reducers over {placements, groups}; the store and the DOM sit
 * around them.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const home: Placement = { kind: 'home' };
const state = (over: Partial<Record<DockPanelId, Placement>> = {}, groups: GroupState['groups'] = {}): GroupState => ({
  placements: {
    layers: { kind: 'float', x: 10, y: 10 },
    properties: home,
    brush: { kind: 'float', x: 300, y: 40 },
    library: home,
    reference: home,
    color: home,
    palettes: home,
    align: home,
    ...over,
  },
  groups,
});
let n = 0;
const ids = () => `g${++n}`;
const RECT = { x: 300, y: 40, w: 260, h: 420 };

describe('joinGroup', () => {
  test('dropping a panel on a lone floating panel makes a group at the target', () => {
    const s = joinGroup(state(), 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    expect(s.groups.g1).toEqual({ ...RECT, members: ['brush', 'layers'], active: 'layers', collapsed: false });
    expect(s.placements.brush).toEqual({ kind: 'group', group: 'g1' });
    expect(s.placements.layers).toEqual({ kind: 'group', group: 'g1' });
  });

  test('dropping on a group appends the panel and shows it', () => {
    const s0 = joinGroup(state(), 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    const s = joinGroup(s0, 'align', { group: 'g1' }, ids);
    expect(s.groups.g1.members).toEqual(['brush', 'layers', 'align']);
    expect(s.groups.g1.active).toBe('align');
    expect(s.placements.align).toEqual({ kind: 'group', group: 'g1' });
  });

  test("dropping on a grouped panel's title joins that panel's group", () => {
    const s0 = joinGroup(state(), 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    const s = joinGroup(s0, 'palettes', { panel: 'brush', rect: RECT }, () => 'g2');
    expect(Object.keys(s.groups)).toEqual(['g1']);
    expect(s.groups.g1.members).toContain('palettes');
  });

  test('a panel never joins itself or its own group (no-op)', () => {
    const s0 = state();
    expect(joinGroup(s0, 'brush', { panel: 'brush', rect: RECT }, ids)).toEqual(s0);
    const s1 = joinGroup(s0, 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    expect(joinGroup(s1, 'layers', { group: 'g1' }, ids)).toEqual(s1);
  });

  test('a missing group is a no-op', () => {
    const s0 = state();
    expect(joinGroup(s0, 'layers', { group: 'nope' }, ids)).toEqual(s0);
  });

  test('does not mutate its input', () => {
    const s0 = state();
    const before = JSON.stringify(s0);
    joinGroup(s0, 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    expect(JSON.stringify(s0)).toBe(before);
  });
});

describe('leaveGroup', () => {
  const three = () => {
    const a = joinGroup(state(), 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    return joinGroup(a, 'align', { group: 'g1' }, ids);
  };

  test('tearing one tab out of three keeps the group', () => {
    const r = leaveGroup(three(), 'align');
    expect(r.state.groups.g1.members).toEqual(['brush', 'layers']);
    expect(r.state.placements.align).toEqual(home);
    expect(r.dissolved).toBeNull();
  });

  test('the active tab leaving hands "active" to a remaining member', () => {
    const r = leaveGroup(three(), 'align');
    expect(r.state.groups.g1.active).toBe('brush');
  });

  test('down to one member the group dissolves; the survivor is reported with the group rect', () => {
    const two = joinGroup(state(), 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    const r = leaveGroup(two, 'layers');
    expect(r.state.groups.g1).toBeUndefined();
    expect(r.dissolved).toEqual({ survivor: 'brush', rect: RECT });
    expect(r.state.placements.brush).toEqual(home);
  });

  test('a panel that is not grouped leaves nothing to change', () => {
    const s0 = state();
    const r = leaveGroup(s0, 'layers');
    expect(r.state).toEqual(s0);
    expect(r.dissolved).toBeNull();
  });
});

describe('activeGroupTab', () => {
  const g = { x: 0, y: 0, members: ['brush', 'layers', 'align'] as DockPanelId[], active: 'layers' as DockPanelId, collapsed: false };
  test('the stored tab while it is open', () => {
    expect(activeGroupTab(g, ['brush', 'layers'])).toBe('layers');
  });
  test('falls back to the first open member when the stored one is closed', () => {
    expect(activeGroupTab(g, ['align', 'brush'])).toBe('brush');
  });
  test('null when nothing in the group is open', () => {
    expect(activeGroupTab(g, [])).toBeNull();
  });
});

describe('repairGroups (a layout read back from storage)', () => {
  test('keeps a sound group', () => {
    const s = joinGroup(state(), 'layers', { panel: 'brush', rect: RECT }, () => 'g1');
    expect(repairGroups(s)).toEqual(s);
  });

  test('drops a group left with one member and frees that member', () => {
    const s = state({ brush: { kind: 'group', group: 'g1' } }, { g1: { ...RECT, members: ['brush'], active: 'brush', collapsed: false } });
    const r = repairGroups(s);
    expect(r.groups).toEqual({});
    expect(r.placements.brush).toEqual(home);
  });

  test('a member whose placement no longer points at the group is removed from it', () => {
    const s = state(
      { brush: { kind: 'group', group: 'g1' }, layers: { kind: 'group', group: 'g1' }, align: home },
      { g1: { ...RECT, members: ['brush', 'layers', 'align'], active: 'align', collapsed: false } },
    );
    const r = repairGroups(s);
    expect(r.groups.g1.members).toEqual(['brush', 'layers']);
    expect(r.groups.g1.active).toBe('brush');
  });

  test('a placement pointing at a missing group goes home', () => {
    const s = state({ align: { kind: 'group', group: 'gone' } });
    expect(repairGroups(s).placements.align).toEqual(home);
  });

  test('unknown or duplicate member ids are dropped', () => {
    const s = state(
      { brush: { kind: 'group', group: 'g1' }, layers: { kind: 'group', group: 'g1' } },
      { g1: { ...RECT, members: ['brush', 'brush', 'future-panel' as DockPanelId, 'layers'], active: 'brush', collapsed: false } },
    );
    expect(repairGroups(s).groups.g1.members).toEqual(['brush', 'layers']);
  });
});

describe('floatTargetAt', () => {
  const targets = [
    { key: 'panel:brush', rect: { left: 100, top: 100, right: 300, bottom: 130 } },
    { key: 'group:g1', rect: { left: 400, top: 50, right: 700, bottom: 80 } },
  ];
  test('a point inside a title bar or tab strip names it', () => {
    expect(floatTargetAt(150, 110, targets)).toBe('panel:brush');
    expect(floatTargetAt(700, 80, targets)).toBe('group:g1');
  });
  test('elsewhere: null', () => {
    expect(floatTargetAt(150, 200, targets)).toBeNull();
  });
  test('the LAST matching target wins (it is drawn on top)', () => {
    const overlap = [...targets, { key: 'panel:align', rect: { left: 120, top: 95, right: 200, bottom: 125 } }];
    expect(floatTargetAt(150, 110, overlap)).toBe('panel:align');
  });
});
