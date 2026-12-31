/**
 * panel-toggle — what a panel's own button, menu item or shortcut does
 * (v0.273.1, Sumedh's feedback 2026-12-31). It used to flip open/closed, so
 * pressing "Layers" while Layers sat behind another tab, folded, or under
 * another floating window CLOSED it: the opposite of what was asked for.
 * Now it closes a panel only when you can see all of it; otherwise it brings
 * the panel into view (`revealPanel`).
 */
import { colorState, togglePicker } from './color-store';
import {
  activeDockTab,
  floatGroups,
  isDockCollapsed,
  isDockTabbed,
  panelOpenSaved,
  panelsDockedTo,
  placement,
  type DockPanelId,
} from './dock-store';
import { activeGroupTab } from './float-groups';
import { floatKeyAt, floatStack } from './float-stack';
import { floatKeyOf, revealPanel } from './reveal-color-panel';
import {
  isCompact,
  setBrushPanelOpen,
  setLayersPanelOpen,
  toggleAlignPanel,
  toggleHistoryPanel,
  toggleNavigatorPanel,
  togglePalettes,
  togglePropertiesPanel,
  toggleReference,
  uiState,
} from './ui-store';

export interface PanelSwitch {
  isOpen: () => boolean;
  set: (open: boolean) => void;
}

/** Every panel but the brush library, which owns its open state
 *  (`toggleBrushLibrary` in brush-library.tsx). */
const SWITCHES: Record<Exclude<DockPanelId, 'library'>, PanelSwitch> = {
  layers: { isOpen: () => uiState.layersPanelOpen, set: setLayersPanelOpen },
  brush: { isOpen: () => uiState.brushPanelOpen, set: setBrushPanelOpen },
  reference: { isOpen: () => uiState.referenceOpen, set: (o) => toggleReference(o) },
  color: { isOpen: () => colorState.pickerOpen, set: (o) => togglePicker(o) },
  palettes: { isOpen: () => uiState.palettesOpen, set: (o) => togglePalettes(o) },
  align: { isOpen: () => uiState.alignOpen, set: (o) => toggleAlignPanel(o) },
  properties: { isOpen: () => uiState.propertiesOpen, set: (o) => togglePropertiesPanel(o) },
  navigator: { isOpen: () => uiState.navigatorOpen, set: (o) => toggleNavigatorPanel(o) },
  history: { isOpen: () => uiState.historyOpen, set: (o) => toggleHistoryPanel(o) },
};

/** Points per side of the grid that looks for a window on top of a panel. */
const GRID = 6;

/** The panel's floating window (its own, or its group's), if it is on screen. */
function floatEl(key: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const sel = key.startsWith('group:') ? `[data-float-group="${CSS.escape(key.slice(6))}"]` : `[data-float-panel="${CSS.escape(key)}"]`;
  return document.querySelector<HTMLElement>(sel);
}

/** Is another floating window over part of `el`? Menus and dialogs don't count. */
function isCovered(el: HTMLElement, key: string): boolean {
  // Already on top: raising it could change nothing, so the press must close.
  if (floatStack()[floatStack().length - 1] === key) return false;
  const r = el.getBoundingClientRect();
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const x = r.left + ((i + 0.5) / GRID) * r.width;
      const y = r.top + ((j + 0.5) / GRID) * r.height;
      for (const hit of document.elementsFromPoint(x, y)) {
        const k = floatKeyAt(hit);
        if (!k) continue;
        if (k !== key) return true;
        break;
      }
    }
  }
  return false;
}

/** Can the user see all of this OPEN panel: unfolded, its tab showing, nothing over it? */
export function panelInFullView(id: DockPanelId): boolean {
  const at = placement(id);
  if (at.kind === 'dock') {
    const open = panelsDockedTo(at.side).filter((p) => p === id || panelOpenSaved(p));
    if (isDockTabbed(at.side) && open.length > 1) return activeDockTab(at.side, open) === id;
    return !isDockCollapsed(id);
  }
  if (at.kind === 'group') {
    const g = floatGroups()[at.group];
    if (g && (g.collapsed || activeGroupTab(g, g.members.filter((p) => p === id || panelOpenSaved(p))) !== id)) return false;
  }
  const key = floatKeyOf(id);
  const el = floatEl(key);
  if (!el) return true; // nothing to bring forward: behave as a plain toggle
  return !el.classList.contains('panel-float--collapsed') && !isCovered(el, key);
}

/** Show the panel if any of it is hidden; close it if it is in full view. */
export function switchPanel(id: DockPanelId, s: PanelSwitch): void {
  if (s.isOpen() && (isCompact() || panelInFullView(id))) s.set(false);
  else if (isCompact()) s.set(true); // a phone has no docks or tabs
  else revealPanel(id, () => s.isOpen() || s.set(true));
}

export const togglePanel = (id: Exclude<DockPanelId, 'library'>): void => switchPanel(id, SWITCHES[id]);
