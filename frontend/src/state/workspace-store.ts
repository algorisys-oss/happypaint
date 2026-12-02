import { createSignal } from 'solid-js';
import { defaultPanelLayout, replacePanelLayout, snapshotPanelLayout, type Layout } from './dock-store';
import { setPickerPos } from './color-store';
import { flashNotice } from './ui-store';
import { settingsState } from './settings-store';
import {
  DEFAULT_WORKSPACE,
  getWorkspaceDef,
  listWorkspaceDefs,
  workspaceFits,
  workspaceUnavailableReason,
  type WorkspaceAdd,
  type WorkspaceDef,
  type WorkspaceHide,
} from './workspace-modes';

/**
 * workspace-store — which workspace is active, and switching between them
 * (docs/pro-workspace-spec.md). The definitions are in `workspace-modes.ts`.
 *
 * Each workspace keeps its own panel layout. A switch saves the live layout
 * under the workspace being left and restores the next one's: what was saved
 * there, or its default on a first visit. `happypaint:panel-layout` stays the
 * live layout, so nothing that reads the dock knows workspaces exist.
 *
 * Persisted to localStorage only, never into a document.
 */

const ACTIVE_KEY = 'happypaint:workspace';
const LAYOUTS_KEY = 'happypaint:workspace-layouts';
/** dock-store's live layout key — absent means it was never written. */
const PANEL_LAYOUT_KEY = 'happypaint:panel-layout';

function readActive(): string {
  try {
    const id = localStorage.getItem(ACTIVE_KEY);
    if (id && getWorkspaceDef(id)) return id;
  } catch {
    /* storage blocked */
  }
  return DEFAULT_WORKSPACE;
}

function readLayouts(): Record<string, Layout> {
  try {
    const raw = localStorage.getItem(LAYOUTS_KEY);
    const obj = raw ? (JSON.parse(raw) as unknown) : null;
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj as Record<string, Layout>;
  } catch {
    /* corrupt or blocked: every workspace starts at its default */
  }
  return {};
}

const [active, setActive] = createSignal<string>(readActive());
let layouts: Record<string, Layout> = readLayouts();
/** The workspace the window got too narrow for, to return to when it widens. */
let suspended: string | null = null;
let applyPanelOpen: (() => void) | null = null;

function persist(): void {
  try {
    localStorage.setItem(ACTIVE_KEY, active());
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(layouts));
  } catch {
    /* non-fatal: the switch still happens, it just won't survive a reload */
  }
}

/** `<html data-workspace>` and `data-density`, for workspace-scoped CSS. */
function markRoot(): void {
  if (typeof document === 'undefined') return;
  const def = activeWorkspaceDef();
  document.documentElement.dataset.workspace = def.id;
  document.documentElement.dataset.density = def.density ?? 'comfortable';
}

function readViewportWidth(): number {
  return typeof window === 'undefined' ? Infinity : window.innerWidth;
}
function hasStoredPanelLayout(): boolean {
  try {
    return localStorage.getItem(PANEL_LAYOUT_KEY) !== null;
  } catch {
    return true; // can't tell: leave the live layout alone
  }
}

/** The window width, as a signal, so the switcher re-greys on resize. */
const [viewportWidth, setViewportWidth] = createSignal(readViewportWidth());

/** The active workspace's id. Reactive. */
export const workspace = active;

export function activeWorkspaceDef(): WorkspaceDef {
  return getWorkspaceDef(active()) ?? getWorkspaceDef(DEFAULT_WORKSPACE)!;
}

/** Does the active workspace turn this chrome off? Reactive. */
export function workspaceHides(what: WorkspaceHide): boolean {
  return activeWorkspaceDef().hides?.includes(what) ?? false;
}

/** Does the active workspace turn this chrome on? Reactive. */
export function workspaceAdds(what: WorkspaceAdd): boolean {
  return activeWorkspaceDef().adds?.includes(what) ?? false;
}

export { listWorkspaceDefs };

/** Are the Procreate side sliders on screen? The user's setting, unless the
 *  workspace moves Size and Opacity elsewhere (Pro: the options row). */
export function sideSlidersShown(): boolean {
  return settingsState.sideSliders && !workspaceHides('sideSliders');
}

/** Why `id` can't be used in this window right now, or null when it can. */
export function workspaceBlockedReason(id: string): string | null {
  const def = getWorkspaceDef(id);
  if (!def) return `Unknown workspace "${id}"`;
  return workspaceUnavailableReason(def, viewportWidth());
}

/**
 * The editor registers how to make the open panels follow a layout (boot
 * already does this from the saved open flags). Called after every switch and
 * reset, so a workspace's docked panels are actually shown.
 */
export function registerPanelOpenApplier(fn: (() => void) | null): void {
  applyPanelOpen = fn;
}

function switchTo(id: string): void {
  const def = getWorkspaceDef(id);
  if (!def || id === active()) return;
  layouts = { ...layouts, [active()]: snapshotPanelLayout() };
  replacePanelLayout(layouts[id] ?? def.layout(defaultPanelLayout()));
  setActive(id);
  persist();
  markRoot();
  applyPanelOpen?.();
}

/**
 * Switch workspace by hand. Returns true, or the reason it can't (unknown id,
 * window too narrow). Switching to the active one is a no-op, not a reset.
 */
export function setWorkspace(id: string): true | string {
  const reason = workspaceBlockedReason(id);
  if (reason) return reason;
  suspended = null; // a hand-picked workspace wins over an automatic return
  switchTo(id);
  return true;
}

/** The active workspace's layout back to its default (View ▸ Reset panel layout). */
export function resetWorkspaceLayout(): void {
  const def = activeWorkspaceDef();
  const { [def.id]: _dropped, ...rest } = layouts;
  layouts = rest;
  replacePanelLayout(def.layout(defaultPanelLayout()));
  setPickerPos(null); // the colour picker predates the dock store but is part of the layout
  persist();
  applyPanelOpen?.();
}

/**
 * Keep the workspace usable at `width`: fall back to the default when the
 * active one no longer fits, and return to it when the window widens again —
 * unless the user switched by hand in between (that clears `suspended`).
 */
export function fitWorkspaceToScreen(width = viewportWidth()): void {
  const def = activeWorkspaceDef();
  if (!workspaceFits(def, width)) {
    suspended = def.id;
    switchTo(DEFAULT_WORKSPACE);
    flashNotice(`${def.label} workspace needs a wider window — switched to ${activeWorkspaceDef().label}`, 3200);
    return;
  }
  if (suspended && active() === DEFAULT_WORKSPACE) {
    const back = getWorkspaceDef(suspended);
    if (back && workspaceFits(back, width)) {
      suspended = null;
      switchTo(back.id);
      flashNotice(`Back to the ${back.label} workspace`);
    }
  }
}

/**
 * Editor mount: mark the root and watch the window width. The live panel
 * layout already belongs to the active workspace (it is what was persisted),
 * so nothing is replaced here. Returns the cleanup.
 */
export function initWorkspace(): () => void {
  // The id survived but the live layout did not (cleared site data, a
  // blocked write): rebuild the workspace's default rather than showing
  // Paint's layout under Pro's name.
  if (active() !== DEFAULT_WORKSPACE && !hasStoredPanelLayout()) {
    replacePanelLayout(layouts[active()] ?? activeWorkspaceDef().layout(defaultPanelLayout()));
    applyPanelOpen?.();
  }
  markRoot();
  if (typeof window === 'undefined') return () => {};
  setViewportWidth(readViewportWidth());
  fitWorkspaceToScreen();
  let raf = 0;
  const onResize = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      setViewportWidth(readViewportWidth());
      fitWorkspaceToScreen();
    });
  };
  window.addEventListener('resize', onResize);
  return () => {
    window.removeEventListener('resize', onResize);
    if (raf) cancelAnimationFrame(raf);
  };
}

/** Test hook: forget switches, saved layouts and the suspended workspace. */
export function resetWorkspaceStoreForTests(): void {
  layouts = {};
  suspended = null;
  setActive(DEFAULT_WORKSPACE);
}

/** `setWorkspace` for menus and buttons: says what happened, or why not. */
export function chooseWorkspace(id: string): void {
  if (id === active()) return;
  const r = setWorkspace(id);
  flashNotice(r === true ? `${activeWorkspaceDef().label} workspace` : r);
}
