import { togglePicker } from './color-store';
import {
  isDockCollapsed,
  isDockTabbed,
  isFloatCollapsed,
  placement,
  setActiveDockTab,
  toggleDockCollapsed,
  toggleFloatCollapsed,
} from './dock-store';

/**
 * Bring the Colour panel into view wherever it lives: open it, unfold it if it
 * is folded to its title (floating) or collapsed (docked), and pick its tab in
 * a tabbed dock. The Gradient tool's Options button and a Gradient fill
 * layer's thumbnail (double-click) use this: gradient stops live in that panel.
 */
export function revealColorPanel(): void {
  togglePicker(true);
  const at = placement('color');
  if (at.kind === 'dock') {
    if (isDockTabbed(at.side)) setActiveDockTab(at.side, 'color');
    if (isDockCollapsed('color')) toggleDockCollapsed('color');
  } else if (isFloatCollapsed('color')) {
    toggleFloatCollapsed('color');
  }
}

