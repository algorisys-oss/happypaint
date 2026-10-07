import { togglePicker } from './color-store';
import {
  isDockCollapsed,
  isDockTabbed,
  isFloatCollapsed,
  placement,
  setActiveDockTab,
  setGroupActive,
  toggleDockCollapsed,
  toggleGroupCollapsed,
  toggleFloatCollapsed,
  type DockPanelId,
} from './dock-store';
import { togglePropertiesPanel } from './ui-store';

/**
 * Bring a panel into view wherever it lives: open it, unfold it if it is
 * folded to its title (floating) or collapsed (docked), and pick its tab in a
 * tabbed dock or a floating panel group. For the "take me to the settings" buttons, where opening a
 * panel that then sits folded or behind another tab would look like nothing
 * happened.
 */
export function revealPanel(id: DockPanelId, open: () => void): void {
  open();
  const at = placement(id);
  if (at.kind === 'group') {
    // In a floating group: show its tab and unfold the group.
    setGroupActive(at.group, id);
    toggleGroupCollapsed(at.group, false);
  } else if (at.kind === 'dock') {
    if (isDockTabbed(at.side)) setActiveDockTab(at.side, id);
    if (isDockCollapsed(id)) toggleDockCollapsed(id);
  } else if (isFloatCollapsed(id)) {
    toggleFloatCollapsed(id);
  }
}

/** The Colour panel — where gradient stops live (the Gradient tool's Options
 *  button, a Gradient fill layer's thumbnail). */
export function revealColorPanel(): void {
  revealPanel('color', () => togglePicker(true));
}

/** The Properties panel — an adjustment layer's settings (v0.189.0). */
export function revealPropertiesPanel(): void {
  revealPanel('properties', () => togglePropertiesPanel(true));
}
