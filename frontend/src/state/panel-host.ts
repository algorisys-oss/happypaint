import { placement, type DockPanelId } from './dock-store';
import { isCompact } from './ui-store';

/**
 * Does this panel render its own window (popover, floating window, modal,
 * phone sheet), or does another window host its body? Docked panels live in a
 * side dock; grouped panels (v0.190.0) live in their floating group's window —
 * except on phones, which render no groups, so a grouped panel falls back to
 * its own phone form there.
 */
export function rendersOwnWindow(id: DockPanelId): boolean {
  const k = placement(id).kind;
  if (k === 'dock') return false;
  if (k === 'group') return isCompact();
  return true;
}
