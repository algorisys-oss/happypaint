import { createStore } from 'solid-js/store';
import { setPickerPos } from './color-store';

/**
 * dock-store — where each dockable panel lives (Phase 1 of the dockable-
 * panels epic, todo.md). A panel is either **docked** in its default chrome
 * spot (null) or **floating** at fixed screen coords. Dragging a panel's
 * title bar undocks it and follows the pointer (the proven color-popover
 * pattern); dropping a floating panel near its home edge — or its dock
 * button — re-docks it. Layout persists to localStorage; `resetPanelLayout`
 * re-docks everything (including the color picker, which keeps its own
 * pre-existing persistence in color-store).
 */

export type DockPanelId = 'layers' | 'brush';

export interface FloatPos {
  x: number;
  y: number;
}

const KEY = 'happypaint:panel-layout';

type Layout = Partial<Record<DockPanelId, FloatPos | null>>;

function load(): Layout {
  try {
    const raw = localStorage.getItem(KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return typeof obj === 'object' && obj !== null ? (obj as Layout) : {};
  } catch {
    return {};
  }
}

const [layout, setLayout] = createStore<Layout>(load());

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // non-fatal — layout just won't survive the session
  }
}

/** Floating position of a panel, or null when docked. */
export function panelFloat(id: DockPanelId): FloatPos | null {
  return layout[id] ?? null;
}

/** Float a panel at fixed screen coords, or re-dock it (null). Persisted. */
export function setPanelFloat(id: DockPanelId, pos: FloatPos | null): void {
  setLayout(id, pos ? { ...pos } : null);
  persist();
}

/** Re-dock every panel (Reset layout action). */
export function resetPanelLayout(): void {
  setLayout({ layers: null, brush: null });
  persist();
  setPickerPos(null); // the color picker predates this store but is part of the layout
}
