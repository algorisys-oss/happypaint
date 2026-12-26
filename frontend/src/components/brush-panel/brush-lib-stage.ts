/**
 * How the Brushes panel's tiles show at a given width (v0.258.4, user
 * 2026-12-26: tiles get smaller as the panel narrows, and finally the name
 * goes and the tooltip stays).
 *
 *   full  — the stroke preview and the whole name
 *   short — a shorter preview; long names end in "…"
 *   icons — the preview only; the name is the tooltip (and, on touch, shown
 *           for a moment on tap, since a finger has no hover)
 *
 * The width is the panel's own (it narrows when docked beside the layers,
 * not only when the window does). Touch keeps names much longer: there is no
 * hover tooltip, and long-press already drags a tile into a group.
 */
import { createSignal } from 'solid-js';
import type { BrushLibView } from '../../state/settings-store';

export type { BrushLibView };
export type BrushLibStage = 'full' | 'short' | 'icons';

/** Below these widths (px) the stage steps down: [short, icons]. */
const STEPS: Record<BrushLibView, { short: number; icons: number }> = {
  large: { short: 300, icons: 240 },
  compact: { short: Infinity, icons: 200 },
  list: { short: 200, icons: 0 },
};
/** On touch a preview loses its name only below this width. */
const TOUCH_ICONS = 140;

export function brushLibStage(width: number, view: BrushLibView, coarse: boolean): BrushLibStage {
  if (width <= 0) return view === 'compact' ? 'short' : 'full'; // not laid out yet
  const s = STEPS[view];
  const iconsBelow = view === 'list' ? 0 : coarse ? Math.min(s.icons, TOUCH_ICONS) : s.icons;
  if (width < iconsBelow) return 'icons';
  return width < s.short ? 'short' : 'full';
}

/** The open library's current stage, for the tiles (one library is open at a time). */
export const [brushLibCurrentStage, setBrushLibCurrentStage] = createSignal<BrushLibStage>('full');
