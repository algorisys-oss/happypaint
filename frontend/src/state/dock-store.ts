import { createStore } from 'solid-js/store';
import { setPickerPos } from './color-store';

/**
 * dock-store — where each dockable panel lives (dockable-panels epic,
 * todo.md). Phase 2 model: a panel is in its **home** spot (layers: the
 * right dock; brush: the toolbar popover), **docked** to a side dock zone
 * (left/right — multiple panels in one zone tab-stack), or **floating** at
 * fixed screen coords. Dragging a panel's title bar tears it off; dropping
 * it in an edge band docks it to that side. Dock widths are per-side and
 * resizable. Everything persists to localStorage; `resetPanelLayout`
 * restores the defaults (including the color picker, which keeps its own
 * pre-existing persistence in color-store).
 */

export type DockPanelId = 'layers' | 'brush' | 'library';
export type DockSide = 'left' | 'right';

export type Placement =
  | { kind: 'home' }
  | { kind: 'dock'; side: DockSide }
  | { kind: 'float'; x: number; y: number };

export interface FloatPos {
  x: number;
  y: number;
}

const KEY = 'happypaint:panel-layout';
export const DOCK_MIN_W = 190;
export const DOCK_MAX_W = 400;
const DOCK_DEFAULT_W = 232;

interface Layout {
  layers: Placement;
  brush: Placement;
  library: Placement;
  width: Record<DockSide, number>;
  /** Which tab is front-most per side (falls back to the first docked). */
  active: Record<DockSide, DockPanelId | null>;
}

const DEFAULTS: Layout = {
  layers: { kind: 'home' }, // layers' home IS the right dock
  brush: { kind: 'home' }, // toolbar popover
  library: { kind: 'home' }, // centred modal
  width: { left: DOCK_DEFAULT_W, right: DOCK_DEFAULT_W },
  active: { left: null, right: null },
};

function load(): Layout {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (typeof obj !== 'object' || obj === null) return structuredClone(DEFAULTS);
    const out = structuredClone(DEFAULTS);
    for (const id of ['layers', 'brush', 'library'] as const) {
      const v = obj[id];
      if (v && typeof v === 'object' && 'kind' in (v as object)) {
        out[id] = v as Placement; // v2 format
      } else if (v && typeof v === 'object' && 'x' in (v as object)) {
        // v1 format (v0.130.0): FloatPos | null → float placement
        const p = v as FloatPos;
        out[id] = { kind: 'float', x: p.x, y: p.y };
      }
    }
    const w = obj['width'] as Record<DockSide, number> | undefined;
    if (w && typeof w.left === 'number' && typeof w.right === 'number') {
      out.width = {
        left: Math.min(DOCK_MAX_W, Math.max(DOCK_MIN_W, w.left)),
        right: Math.min(DOCK_MAX_W, Math.max(DOCK_MIN_W, w.right)),
      };
    }
    const a = obj['active'] as Record<DockSide, DockPanelId | null> | undefined;
    if (a && typeof a === 'object') out.active = { left: a.left ?? null, right: a.right ?? null };
    return out;
  } catch {
    return structuredClone(DEFAULTS);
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

/** A panel's placement (layers' `home` resolves to the right dock). */
export function placement(id: DockPanelId): Placement {
  return layout[id];
}

/** The dock side a panel occupies, or null (home = layers→right, brush→none). */
export function dockSideOf(id: DockPanelId): DockSide | null {
  const p = layout[id];
  if (p.kind === 'dock') return p.side;
  if (p.kind === 'home' && id === 'layers') return 'right';
  return null;
}

/** Floating position, or null when not floating. */
export function panelFloat(id: DockPanelId): FloatPos | null {
  const p = layout[id];
  return p.kind === 'float' ? { x: p.x, y: p.y } : null;
}

/** Panels docked to a side, in stable tab order (layers first). */
export function panelsDockedTo(side: DockSide): DockPanelId[] {
  return (['layers', 'brush', 'library'] as const).filter((id) => dockSideOf(id) === side);
}

/** Solid store setters MERGE objects — write the full shape (undefined
 *  deletes) so a placement change never keeps stale keys from the last one. */
function writePlacement(id: DockPanelId, p: Placement): void {
  setLayout(id, {
    kind: p.kind,
    side: p.kind === 'dock' ? p.side : undefined,
    x: p.kind === 'float' ? p.x : undefined,
    y: p.kind === 'float' ? p.y : undefined,
  } as Placement);
}

export function setPlacement(id: DockPanelId, p: Placement): void {
  writePlacement(id, p);
  if (p.kind === 'dock') setLayout('active', p.side, id); // newly docked comes to front
  persist();
}

/** Float a panel at fixed screen coords (drag). */
export function setPanelFloat(id: DockPanelId, pos: FloatPos): void {
  writePlacement(id, { kind: 'float', x: pos.x, y: pos.y });
  persist();
}

export function dockWidth(side: DockSide): number {
  return layout.width[side];
}

export function setDockWidth(side: DockSide, w: number): void {
  setLayout('width', side, Math.min(DOCK_MAX_W, Math.max(DOCK_MIN_W, Math.round(w))));
  persist();
}

/** Front-most tab of a side's dock (falls back to the first docked panel). */
export function activeDockTab(side: DockSide): DockPanelId | null {
  const docked = panelsDockedTo(side);
  const a = layout.active[side];
  return a && docked.includes(a) ? a : (docked[0] ?? null);
}

export function setActiveDockTab(side: DockSide, id: DockPanelId): void {
  setLayout('active', side, id);
  persist();
}

/** Restore the default layout (Reset layout action). */
export function resetPanelLayout(): void {
  setLayout(structuredClone(DEFAULTS));
  persist();
  setPickerPos(null); // the color picker predates this store but is part of the layout
}
