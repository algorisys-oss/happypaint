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
import { raiseFloat } from './float-stack';
import { togglePropertiesPanel } from './ui-store';

/** The float-stack key of the window `id` floats in (its group's, if grouped). */
export function floatKeyOf(id: DockPanelId): string {
  const at = placement(id);
  return at.kind === 'group' ? `group:${at.group}` : id;
}

/**
 * Bring a panel into view wherever it lives: open it, unfold it if it is
 * folded to its title (floating) or collapsed (docked), pick its tab in a
 * tabbed dock or a floating panel group, and raise a floating window. For the "take me to the settings" buttons, where opening a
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
  if (at.kind !== 'dock') raiseFloat(floatKeyOf(id));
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
