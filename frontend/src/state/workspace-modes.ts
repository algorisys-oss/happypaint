import type { Layout } from './dock-store';

/**
 * workspace-modes — the workspaces the editor can switch between, as data
 * (docs/pro-workspace-spec.md). A workspace is a whole arrangement of the
 * chrome: its default panel layout, the chrome it hides or adds, its density.
 *
 * The shell never asks "is this Pro?" — it asks the active definition
 * (`workspaceHides('sideSliders')`), so a third workspace is one more entry
 * here, not more `if`s. Pure: no DOM, no stores, so it runs under `bun test`.
 * The model follows yappydraw's workspace modes (v0.8.311).
 */

/** Chrome a workspace can turn off. */
export type WorkspaceHide = 'sideSliders';
/** Chrome a workspace can turn on. */
export type WorkspaceAdd = 'optionsSizeOpacity' | 'optionsTransform';

export interface WorkspaceDef {
  /** Stable, persisted, kebab-case. */
  id: string;
  label: string;
  description: string;
  /**
   * The layout on a first visit, built from the app's default layout. Later
   * visits restore what the user left there instead.
   */
  layout: (defaults: Layout) => Layout;
  hides?: readonly WorkspaceHide[];
  adds?: readonly WorkspaceAdd[];
  /** `dense` tightens header rows and panel titles (CSS, `data-workspace`). */
  density?: 'comfortable' | 'dense';
  /** Narrower windows can't fit it: the switcher greys it out and the app
   *  falls back to the default workspace. */
  minWidth?: number;
}

export const DEFAULT_WORKSPACE = 'paint';

/** The everyday layout: today's chrome, unchanged. */
const paint: WorkspaceDef = {
  id: 'paint',
  label: 'Paint',
  description: 'Procreate-style: floating panels, side sliders, the canvas first',
  layout: (d) => d,
};

/** Width the Pro right dock opens at. */
export const PRO_DOCK_W = 320;

/**
 * Krita-style: the tool rail on the left; Colour, Brush presets and Layers
 * stacked in a right dock that stays open; Size and Opacity in the options row
 * instead of the side sliders. Navigator docks on top and Undo History under
 * Layers, both folded to their titles (one click opens either); Properties
 * under that, closed until used (as in Paint).
 */
const pro: WorkspaceDef = {
  id: 'pro',
  label: 'Pro',
  description: 'Krita-style: docked navigator, colour, brushes, layers and undo history; Size and Opacity in the options bar',
  layout: (d) => ({
    ...d,
    navigator: { kind: 'dock', side: 'right' },
    color: { kind: 'dock', side: 'right' },
    library: { kind: 'dock', side: 'right' },
    layers: { kind: 'dock', side: 'right' },
    history: { kind: 'dock', side: 'right' },
    properties: { kind: 'dock', side: 'right' },
    order: { left: [], right: ['navigator', 'color', 'library', 'layers', 'history', 'properties'] },
    // Brushes take the largest share; Layers next; the colour square and the
    // overview scale down.
    weights: { ...d.weights, navigator: 0.9, color: 1, library: 1.4, layers: 1.1, history: 0.8 },
    // Both Krita dockers start folded to their titles: five open sections
    // squeeze Colour and Layers at 900px tall. One click opens either.
    collapsed: { ...d.collapsed, navigator: true, history: true },
    open: { ...d.open, navigator: true, color: true, library: true, layers: true, history: true },
    width: { ...d.width, right: PRO_DOCK_W },
    toolsDock: 'left',
  }),
  hides: ['sideSliders'],
  adds: ['optionsSizeOpacity', 'optionsTransform'],
  density: 'dense',
  // Right dock 320 + rail ~56 leaves a ~600px canvas at 1024.
  minWidth: 1024,
};

const registry = new Map<string, WorkspaceDef>([
  [paint.id, paint],
  [pro.id, pro],
]);

export function getWorkspaceDef(id: string): WorkspaceDef | undefined {
  return registry.get(id);
}

/** Every workspace, in menu order. */
export function listWorkspaceDefs(): WorkspaceDef[] {
  return [...registry.values()];
}

/** Does `def` fit a window `width` px wide? */
export function workspaceFits(def: WorkspaceDef, width: number): boolean {
  return !def.minWidth || width >= def.minWidth;
}

/** Why a workspace can't be used at `width`, or null when it can. */
export function workspaceUnavailableReason(def: WorkspaceDef, width: number): string | null {
  return workspaceFits(def, width) ? null : `Needs a window at least ${def.minWidth}px wide`;
}
