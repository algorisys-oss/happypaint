import { beforeEach, describe, expect, test } from 'bun:test';
import {
  dockSideOf,
  dockWidth,
  isDockCollapsed,
  panelOpenSaved,
  panelsDockedTo,
  resetPanelLayout,
  setDockWidth,
  setPlacement,
  setToolsDock,
  toolsDockSide,
} from './dock-store';
import { getWorkspaceDef, listWorkspaceDefs, PRO_DOCK_W, workspaceFits } from './workspace-modes';
import {
  fitWorkspaceToScreen,
  registerPanelOpenApplier,
  resetWorkspaceLayout,
  resetWorkspaceStoreForTests,
  setWorkspace,
  workspace,
  workspaceAdds,
  workspaceHides,
} from './workspace-store';

/**
 * Workspaces (docs/pro-workspace-spec.md). What these pin: each workspace
 * keeps its own layout across switches, a first visit builds the default, a
 * reset touches only the active workspace, and a window too narrow for Pro
 * falls back to Paint and returns when it widens — unless the user picked a
 * workspace by hand in between.
 *
 * Run with `bun run test` (from `frontend/`).
 */

beforeEach(() => {
  resetPanelLayout();
  resetWorkspaceStoreForTests();
  registerPanelOpenApplier(null);
});

const WIDE = 1600;

describe('definitions', () => {
  test('Paint is first and is the default; Pro needs 1024px', () => {
    expect(listWorkspaceDefs().map((w) => w.id)).toEqual(['paint', 'pro']);
    expect(workspace()).toBe('paint');
    const pro = getWorkspaceDef('pro')!;
    expect(workspaceFits(pro, 1023)).toBe(false);
    expect(workspaceFits(pro, 1024)).toBe(true);
  });

  test('the shell asks the definition, not the id', () => {
    expect(workspaceHides('sideSliders')).toBe(false);
    expect(workspaceAdds('optionsSizeOpacity')).toBe(false);
    setWorkspace('pro');
    expect(workspaceHides('sideSliders')).toBe(true);
    expect(workspaceAdds('optionsSizeOpacity')).toBe(true);
  });
});

describe('switching', () => {
  test('a first visit to Pro docks colour, brushes and layers on the right, open', () => {
    expect(setWorkspace('pro')).toBe(true);
    expect(workspace()).toBe('pro');
    expect(panelsDockedTo('right')).toEqual(['navigator', 'color', 'library', 'layers', 'history', 'properties']);
    expect(dockWidth('right')).toBe(PRO_DOCK_W);
    expect(toolsDockSide()).toBe('left');
    expect(panelOpenSaved('color')).toBe(true);
    expect(panelOpenSaved('library')).toBe(true);
    expect(panelOpenSaved('properties')).toBe(false);
    // The Krita dockers: open, but folded to their titles.
    expect(panelOpenSaved('navigator')).toBe(true);
    expect(panelOpenSaved('history')).toBe(true);
    expect(isDockCollapsed('history')).toBe(true);
    expect(isDockCollapsed('navigator')).toBe(true);
  });

  test('each workspace keeps its own arrangement', () => {
    // Paint: the user floats the tool strip and widens the right dock.
    setToolsDock(null);
    setDockWidth('right', 360);
    setWorkspace('pro');
    expect(toolsDockSide()).toBe('left');
    // Pro: the user moves Layers to the left.
    setPlacement('layers', { kind: 'dock', side: 'left' });
    setWorkspace('paint');
    expect(toolsDockSide()).toBeNull(); // the floating strip survived the round trip
    expect(dockWidth('right')).toBe(360);
    expect(dockSideOf('color')).toBeNull();
    setWorkspace('pro');
    expect(dockSideOf('layers')).toBe('left');
  });

  test('switching to the active workspace is a no-op, not a reset', () => {
    setWorkspace('pro');
    setPlacement('layers', { kind: 'dock', side: 'left' });
    expect(setWorkspace('pro')).toBe(true);
    expect(dockSideOf('layers')).toBe('left');
  });

  test('unknown ids are refused with a reason', () => {
    expect(setWorkspace('nope')).toContain('Unknown workspace');
    expect(workspace()).toBe('paint');
  });

  test('the editor is asked to re-apply open panels after a switch and a reset', () => {
    let calls = 0;
    registerPanelOpenApplier(() => calls++);
    setWorkspace('pro');
    resetWorkspaceLayout();
    expect(calls).toBe(2);
  });
});

describe('reset', () => {
  test('resets only the active workspace', () => {
    setDockWidth('right', 360); // Paint
    setWorkspace('pro');
    setPlacement('layers', { kind: 'dock', side: 'left' });
    resetWorkspaceLayout();
    expect(dockSideOf('layers')).toBe('right'); // Pro back at its default
    setWorkspace('paint');
    expect(dockWidth('right')).toBe(360); // Paint untouched
  });
});

describe('small windows', () => {
  test('falls back to Paint when too narrow, and returns when wide again', () => {
    setWorkspace('pro');
    fitWorkspaceToScreen(900);
    expect(workspace()).toBe('paint');
    fitWorkspaceToScreen(WIDE);
    expect(workspace()).toBe('pro');
  });

  test('a hand-picked workspace cancels the automatic return', () => {
    setWorkspace('pro');
    fitWorkspaceToScreen(900);
    setWorkspace('paint'); // chosen by hand while narrow
    fitWorkspaceToScreen(WIDE);
    expect(workspace()).toBe('paint');
  });

  test('the fallback keeps the Pro arrangement for the return', () => {
    setWorkspace('pro');
    setPlacement('layers', { kind: 'dock', side: 'left' });
    fitWorkspaceToScreen(900);
    fitWorkspaceToScreen(WIDE);
    expect(dockSideOf('layers')).toBe('left');
  });
});
