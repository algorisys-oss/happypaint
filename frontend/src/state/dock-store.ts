import { createSignal, untrack } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { clampFloatSize, type Size } from '../utils/float-resize';
import { colorState, setPickerPos } from './color-store';
import {
  joinGroup,
  leaveGroup,
  repairGroups,
  floatTargetAt,
  type FloatGroup,
  type GroupState,
  type Groups,
} from './float-groups';

/**
 * dock-store — where each dockable panel lives (dockable-panels epic,
 * todo.md). Phase 2 model: a panel is in its **home** spot (layers: the
 * right dock; brush: the toolbar popover), **docked** to a side dock zone
 * (left/right — panels there stack as vertical sections, or share one tab
 * strip when the side is in tab mode), or **floating** at
 * fixed screen coords. Dragging a panel's title bar tears it off; dropping
 * it in an edge band docks it to that side. Dock widths are per-side and
 * resizable. Everything persists to localStorage; `resetPanelLayout`
 * restores the defaults (including the color picker, which keeps its own
 * pre-existing persistence in color-store).
 */

// Order breaks ties when docked panels have no saved order: 'properties' right
// after 'layers' puts it under Layers in the right dock, as in Photoshop.
export const DOCK_PANEL_IDS = [
  'layers',
  'properties',
  'brush',
  'library',
  'reference',
  'color',
  'palettes',
  'align',
  'text',
  'navigator',
  'history',
] as const;
export type DockPanelId = (typeof DOCK_PANEL_IDS)[number];
export type DockSide = 'left' | 'right';

export type Placement =
  | { kind: 'home' }
  | { kind: 'dock'; side: DockSide }
  | { kind: 'float'; x: number; y: number }
  /** A tab in a floating panel group (v0.190.0; `state/float-groups.ts`). */
  | { kind: 'group'; group: string };

export interface FloatPos {
  x: number;
  y: number;
}

const KEY = 'happypaint:panel-layout';
export const DOCK_MIN_W = 190;
export const DOCK_MAX_W = 400;
const DOCK_DEFAULT_W = 280;
// The pre-v0.142.4 default. A persisted width still sitting exactly here means
// the user never resized the dock, so we upgrade it to the new, roomier default
// (the docked layer panel was too narrow to show every row option on a tablet).
const LEGACY_DOCK_DEFAULT_W = 232;

export interface Layout {
  layers: Placement;
  brush: Placement;
  library: Placement;
  reference: Placement;
  color: Placement;
  palettes: Placement;
  align: Placement;
  properties: Placement;
  text: Placement;
  /** Krita dockers (Pro workspace, phase 3): overview + undo history. */
  navigator: Placement;
  history: Placement;
  width: Record<DockSide, number>;
  /** Vertical order of panels within each side dock (top → bottom). */
  order: Record<DockSide, DockPanelId[]>;
  /** Relative vertical share of each docked panel (flex weights). */
  weights: Record<DockPanelId, number>;
  /** Accordion: a collapsed docked section shows only its title strip. */
  collapsed: Record<DockPanelId, boolean>;
  /**
   * A FLOATING panel folded to its title bar (artist feedback round 23).
   * Separate from `collapsed` so folding a floating panel never makes it
   * arrive folded in a dock, and the reverse.
   */
  floatCollapsed: Record<DockPanelId, boolean>;
  /**
   * Pinned panels (v0.241.12, tester request): fixed where they are — no
   * drag, dock, undock or resize — until unpinned. Fold and close still work.
   */
  pinned: Record<DockPanelId, boolean>;
  /** Open/visible flags so docked/floating panels survive a reload. */
  open: Record<DockPanelId, boolean>;
  /** The main tool strip pinned to an edge as a rail (null = floating). */
  toolsDock: DockSide | null;
  /**
   * Tab mode per side: the panels docked there share ONE tab strip and only
   * the active one is drawn, instead of stacking as vertical sections. The
   * Photoshop arrangement, asked for by an artist who wanted four panels'
   * worth of tools without four panels' worth of height.
   */
  tabbed: Record<DockSide, boolean>;
  /** Which tab is showing per side (tab mode only). */
  activeTab: Record<DockSide, DockPanelId | null>;
  /**
   * A floating panel's dragged size (artist feedback round 15). Absent = the
   * panel's natural CSS size. Used only while it floats; docking keeps the
   * dock's own width/splitter model and leaves this untouched for next time.
   */
  sizes: Partial<Record<DockPanelId, Size>>;
  /** Floating panel groups (v0.190.0): panels dropped on each other's title
   *  bars, shown as one window with tabs. See `state/float-groups.ts`. */
  groups: Groups;
}

/**
 * Smallest a floating panel may be dragged, per panel — below these its
 * contents stop working (header buttons clip, a grid drops to nothing).
 * `axes: 'x'` panels size their height to their content: the colour picker's
 * square grows with its width, so a free height would only add empty space or
 * clip it.
 */
export const FLOAT_RESIZE: Record<DockPanelId, { min: Size; axes: 'both' | 'x' }> = {
  layers: { min: { w: 220, h: 220 }, axes: 'both' },
  brush: { min: { w: 240, h: 200 }, axes: 'both' },
  // 200: narrow enough for the previews-only tiles, wide enough for the
  // title bar's four buttons (v0.258.4).
  library: { min: { w: 200, h: 220 }, axes: 'both' },
  reference: { min: { w: 160, h: 160 }, axes: 'both' },
  color: { min: { w: 210, h: 0 }, axes: 'x' },
  palettes: { min: { w: 220, h: 180 }, axes: 'both' },
  align: { min: { w: 200, h: 160 }, axes: 'both' },
  properties: { min: { w: 220, h: 160 }, axes: 'both' },
  text: { min: { w: 240, h: 160 }, axes: 'both' },
  navigator: { min: { w: 180, h: 140 }, axes: 'both' },
  history: { min: { w: 180, h: 160 }, axes: 'both' },
};

const DEFAULTS: Layout = {
  layers: { kind: 'home' }, // layers' home IS the right dock
  brush: { kind: 'home' }, // toolbar popover
  library: { kind: 'home' }, // centred modal
  reference: { kind: 'home' }, // its classic floating window (reference-store pos)
  color: { kind: 'home' }, // anchored toolbar popover / floating via pickerPos
  palettes: { kind: 'home' }, // its floating window (palette-panel pos)
  align: { kind: 'home' }, // its floating window, until docked
  properties: { kind: 'dock', side: 'right' }, // under Layers, as in Photoshop (closed until used)
  text: { kind: 'home' }, // its floating window over the canvas, shown under the Text tool
  navigator: { kind: 'home' }, // its floating window, until docked (Pro docks it)
  history: { kind: 'home' }, // its floating window, until docked (Pro docks it)
  width: { left: DOCK_DEFAULT_W, right: DOCK_DEFAULT_W },
  order: { left: [], right: [] },
  weights: { layers: 1, brush: 1, library: 1, reference: 1, color: 1, palettes: 1, align: 1, properties: 1, text: 1, navigator: 1, history: 1 },
  collapsed: { layers: false, brush: false, library: false, reference: false, color: false, palettes: false, align: false, properties: false, text: false, navigator: false, history: false },
  floatCollapsed: { layers: false, brush: false, library: false, reference: false, color: false, palettes: false, align: false, properties: false, text: false, navigator: false, history: false },
  pinned: { layers: false, brush: false, library: false, reference: false, color: false, palettes: false, align: false, properties: false, text: false, navigator: false, history: false },
  open: { layers: true, brush: false, library: false, reference: false, color: false, palettes: false, align: false, properties: false, text: false, navigator: false, history: false },
  toolsDock: 'left', // pinned as a rail by default (2026-10-10); null = floating
  tabbed: { left: false, right: false },
  activeTab: { left: null, right: null },
  sizes: {},
  groups: {},
};

function placementsOf(l: Layout): Record<DockPanelId, Placement> {
  const out = {} as Record<DockPanelId, Placement>;
  for (const id of DOCK_PANEL_IDS) out[id] = JSON.parse(JSON.stringify(l[id])) as Placement;
  return out;
}

/**
 * A saved layout, read back. Pure (exported for tests): it starts from
 * DEFAULTS and copies only the ids it finds, so a layout saved before a panel
 * existed opens with that panel at its defaults, and unknown ids (a newer
 * build's) are dropped.
 */
export function parseLayout(raw: string | null): Layout {
  try {
    if (!raw) return structuredClone(DEFAULTS);
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (typeof obj !== 'object' || obj === null) return structuredClone(DEFAULTS);
    const out = structuredClone(DEFAULTS);
    for (const id of DOCK_PANEL_IDS) {
      const v = obj[id];
      if (v && typeof v === 'object' && (v as { kind?: unknown }).kind === 'group') {
        const g = (v as { group?: unknown }).group;
        if (typeof g === 'string') out[id] = { kind: 'group', group: g }; // checked against `groups` below
      } else if (v && typeof v === 'object' && 'kind' in (v as object)) {
        out[id] = v as Placement; // v2 format
      } else if (v && typeof v === 'object' && 'x' in (v as object)) {
        // v1 format (v0.130.0): FloatPos | null → float placement
        const p = v as FloatPos;
        out[id] = { kind: 'float', x: p.x, y: p.y };
      }
    }
    const w = obj['width'] as Record<DockSide, number> | undefined;
    if (w && typeof w.left === 'number' && typeof w.right === 'number') {
      // A width still at the legacy default = never customised → adopt the new
      // default; anything else the user chose is kept (just clamped).
      const upgrade = (n: number) =>
        n === LEGACY_DOCK_DEFAULT_W
          ? DOCK_DEFAULT_W
          : Math.min(DOCK_MAX_W, Math.max(DOCK_MIN_W, n));
      out.width = { left: upgrade(w.left), right: upgrade(w.right) };
    }
    const ids = DOCK_PANEL_IDS;
    const o = obj['order'] as Record<DockSide, DockPanelId[]> | undefined;
    if (o && Array.isArray(o.left) && Array.isArray(o.right)) {
      out.order = {
        left: o.left.filter((id) => (ids as readonly string[]).includes(id)),
        right: o.right.filter((id) => (ids as readonly string[]).includes(id)),
      };
    }
    const ws = obj['weights'] as Record<DockPanelId, number> | undefined;
    if (ws && typeof ws === 'object') {
      for (const id of ids) {
        if (typeof ws[id] === 'number' && ws[id] > 0) out.weights[id] = Math.min(8, ws[id]);
      }
    }
    const col = obj['collapsed'] as Record<DockPanelId, boolean> | undefined;
    if (col && typeof col === 'object') {
      for (const id of ids) if (typeof col[id] === 'boolean') out.collapsed[id] = col[id];
    }
    const pin = obj['pinned'] as Record<DockPanelId, boolean> | undefined;
    if (pin && typeof pin === 'object') {
      for (const id of ids) if (typeof pin[id] === 'boolean') out.pinned[id] = pin[id];
    }
    const fcol = obj['floatCollapsed'] as Record<DockPanelId, boolean> | undefined;
    if (fcol && typeof fcol === 'object') {
      for (const id of ids) if (typeof fcol[id] === 'boolean') out.floatCollapsed[id] = fcol[id];
    }
    const op = obj['open'] as Record<DockPanelId, boolean> | undefined;
    if (op && typeof op === 'object') {
      for (const id of ids) if (typeof op[id] === 'boolean') out.open[id] = op[id];
    }
    // Floating is stored as 'float': a stored null was the old default, not
    // a choice, so it now reads as the new default (docked left).
    const td = obj['toolsDock'];
    if (td === 'left' || td === 'right') out.toolsDock = td;
    else if (td === 'float') out.toolsDock = null;
    const tb = obj['tabbed'] as Record<DockSide, boolean> | undefined;
    if (tb && typeof tb === 'object') {
      for (const side of ['left', 'right'] as const) if (typeof tb[side] === 'boolean') out.tabbed[side] = tb[side];
    }
    const act = obj['activeTab'] as Record<DockSide, DockPanelId> | undefined;
    if (act && typeof act === 'object') {
      for (const side of ['left', 'right'] as const) {
        if ((ids as readonly string[]).includes(act[side])) out.activeTab[side] = act[side];
      }
    }
    const sz = obj['sizes'] as Record<string, Size> | undefined;
    if (sz && typeof sz === 'object') {
      for (const id of ids) {
        const v = clampFloatSize(sz[id], FLOAT_RESIZE[id].min);
        if (v) out.sizes[id] = v;
      }
    }
    const gs = obj['groups'] as Record<string, Partial<FloatGroup>> | undefined;
    if (gs && typeof gs === 'object') {
      for (const [gid, g] of Object.entries(gs)) {
        if (!g || typeof g.x !== 'number' || typeof g.y !== 'number' || !Array.isArray(g.members)) continue;
        const grp: FloatGroup = {
          x: g.x,
          y: g.y,
          members: g.members.filter((m): m is DockPanelId => typeof m === 'string') as DockPanelId[],
          active: typeof g.active === 'string' ? (g.active as DockPanelId) : null,
          collapsed: g.collapsed === true,
        };
        if (typeof g.w === 'number' && typeof g.h === 'number') {
          grp.w = g.w;
          grp.h = g.h;
        }
        out.groups[gid] = grp;
      }
    }
    // Members, group pointers and sizes must agree (a hand-edited or partly
    // written layout must not leave a panel pointing at nothing).
    const fixed = repairGroups({ placements: placementsOf(out), groups: out.groups });
    for (const id of ids) out[id] = fixed.placements[id];
    out.groups = fixed.groups;
    // (v0.130.1's `active` key predates `activeTab` and used the same idea;
    //  it is ignored rather than migrated — those layouts are two years stale.)
    return out;
  } catch {
    return structuredClone(DEFAULTS);
  }
}

function load(): Layout {
  try {
    return parseLayout(localStorage.getItem(KEY));
  } catch {
    return structuredClone(DEFAULTS); // storage blocked
  }
}

const [layout, setLayout] = createStore<Layout>(load());

/** The stored form. A floating tool strip is written as 'float': `parseLayout`
 *  reads a stored null as "never chosen" and docks it left. */
function serializeLayout(l: Layout): string {
  return JSON.stringify({ ...l, toolsDock: l.toolsDock ?? 'float' });
}

function persist(): void {
  try {
    localStorage.setItem(KEY, serializeLayout(layout));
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

/** Panels docked to a side, top → bottom (per the persisted section order). */
export function panelsDockedTo(side: DockSide): DockPanelId[] {
  const docked = DOCK_PANEL_IDS.filter((id) => dockSideOf(id) === side);
  const order = layout.order[side];
  return [...docked].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

/** Solid store setters MERGE objects — write the full shape (undefined
 *  deletes) so a placement change never keeps stale keys from the last one. */
function writePlacement(id: DockPanelId, p: Placement): void {
  setLayout(id, {
    kind: p.kind,
    side: p.kind === 'dock' ? p.side : undefined,
    x: p.kind === 'float' ? p.x : undefined,
    y: p.kind === 'float' ? p.y : undefined,
    group: p.kind === 'group' ? p.group : undefined,
  } as Placement);
}

/**
 * Place a panel. Docking accepts an optional vertical `index` (section slot,
 * top = 0) — see `dockInsertIndex` for deriving it from a drop point.
 */
export function setPlacement(id: DockPanelId, p: Placement, index?: number): void {
  // Leave a group first: otherwise the group window keeps drawing the panel as
  // a tab while its new placement draws it again — two identical live panels
  // (the Brush / Brushes "Dock back to the toolbar" button did exactly that).
  if (layout[id].kind === 'group' && p.kind !== 'group') detachFromGroup(id);
  writePlacement(id, p);
  for (const side of ['left', 'right'] as const) {
    const cleaned = layout.order[side].filter((x) => x !== id);
    if (p.kind === 'dock' && side === p.side) {
      cleaned.splice(index ?? cleaned.length, 0, id);
    }
    setLayout('order', side, cleaned);
  }
  persist();
}

/**
 * Section slot a drop at `clientY` lands in for `side` (top = 0), by
 * comparing against the current sections' midpoints. DOM-measured — cheap,
 * and the sections are exactly what the user sees.
 */
export function dockInsertIndex(side: DockSide, clientY: number): number {
  const sections = document.querySelectorAll(`.dock--${side} .dock__section`);
  let i = 0;
  for (const s of Array.from(sections)) {
    const r = s.getBoundingClientRect();
    if (clientY < r.top + r.height / 2) break;
    i++;
  }
  return i;
}

/** Relative vertical share of a docked panel's section. */
export function dockWeight(id: DockPanelId): number {
  return layout.weights[id];
}

/** Splitter drag: rebalance two adjacent sections (weights stay positive). */
export function setDockWeights(a: DockPanelId, b: DockPanelId, wa: number, wb: number): void {
  setLayout('weights', a, Math.max(0.15, Math.min(8, wa)));
  setLayout('weights', b, Math.max(0.15, Math.min(8, wb)));
  persist();
}

/**
 * Where a drag would dock if released now: the POINTER entering a 56px edge
 * band, or the PANEL itself hugging the edge (within 28px). The second test
 * matters because users judge by the panel, not the pointer — grabbing the
 * title's left side and parking the panel flush right leaves the pointer
 * hundreds of px from the edge (user report: "unable to dock to the right").
 */
export function dropDockSide(e: PointerEvent, el?: HTMLElement | null): DockSide | null {
  if (e.clientX < 56) return 'left';
  if (window.innerWidth - e.clientX < 56) return 'right';
  // A detached element (the panel re-mounted mid-drag) reads a zero rect,
  // which would false-positive as "hugging the left edge" — require a live one.
  if (el?.isConnected) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.left <= 28) return 'left';
    if (r.width > 0 && window.innerWidth - r.right <= 28) return 'right';
  }
  return null;
}

/** A docked panel header's screen rect, tagged with the side it belongs to. */
export interface HeadRect {
  side: DockSide;
  rect: { left: number; top: number; right: number; bottom: number };
}

/**
 * Photoshop's own gesture, and the one an artist reaches for first (round 12:
 * "unable to … combine them as tabs"): dropping a panel ON another docked
 * panel's header JOINS that side as tabs, instead of stacking under it. Pure
 * over the rects so it is testable without a DOM; `dockTabDropSide` collects
 * them.
 */
export function tabDropSide(x: number, y: number, heads: readonly HeadRect[]): DockSide | null {
  for (const h of heads) {
    const r = h.rect;
    if (r.right > r.left && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return h.side;
  }
  return null;
}

/**
 * Every header a drop can land on: each docked panel's title row, a collapsed
 * section's strip, and (in tab mode) the tab strip itself. Read from the DOM
 * rather than `elementFromPoint`, because the dragged panel follows the pointer
 * and would answer every hit test with itself. It is floating by the time a
 * drag is live, so it is never inside a `.dock--*` and never its own target.
 */
function dockHeadRects(): HeadRect[] {
  const out: HeadRect[] = [];
  for (const side of ['left', 'right'] as const) {
    const dock = document.querySelector(`.dock--${side}`);
    if (!dock) continue;
    for (const el of Array.from(
      dock.querySelectorAll('.dock__tabs, .panel-title, .dock__section-strip'),
    )) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        out.push({ side, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
      }
    }
  }
  return out;
}

/** The side a drop at `e` would JOIN as tabs (a header hit), else null. */
export function dockTabDropSide(e: PointerEvent): DockSide | null {
  return tabDropSide(e.clientX, e.clientY, dockHeadRects());
}

// Live drop-zone highlight while a panel drag is in flight: the editor
// renders the edge band, and the DockZone renders an insertion line at
// `index` — the exact section slot the panel will land in (index −1 = the
// whole edge, used by the tool rail where slots don't apply).
export interface DockPreview {
  side: DockSide;
  index: number;
  /** Header drop: the panel joins that side's tab group instead of stacking. */
  tab?: boolean;
}
const [preview, setPreview] = createSignal<DockPreview | null>(null);
export const dockPreview = preview;
export function setDockPreview(p: DockPreview | null): void {
  setPreview(p);
}

/** Preview for a panel drag at `e`: dock side + the slot it would land in —
 *  or a tab join when the pointer is over a docked panel's header (index −1,
 *  so no insertion line is drawn between sections). */
export function panelDropPreview(e: PointerEvent, el?: HTMLElement | null): DockPreview | null {
  // A floating panel's title / a group's tab strip is drawn over everything
  // else, so it wins; then a docked header; then the edge band.
  const float = floatDropTarget(e, el);
  setFloatDropPreview(float?.key ?? null);
  if (float) return null;
  const join = dockTabDropSide(e);
  if (join) return { side: join, index: -1, tab: true };
  const side = dropDockSide(e, el);
  return side ? { side, index: dockInsertIndex(side, e.clientY) } : null;
}

/**
 * Tab mode: do this side's docked panels share one tab strip (Photoshop) or
 * stack as vertical sections (the default)? Tabs trade "see two panels at
 * once" for the vertical room a tall Layers list wants.
 */
export function isDockTabbed(side: DockSide): boolean {
  return layout.tabbed[side];
}

export function setDockTabbed(side: DockSide, on: boolean): void {
  setLayout('tabbed', side, on);
  persist();
}

/**
 * The tab showing on `side`. Falls back to the first panel in `openIds` when
 * the stored one has been closed or moved away, so a side is never left
 * showing a strip of tabs above an empty body.
 */
export function activeDockTab(side: DockSide, openIds: readonly DockPanelId[]): DockPanelId | null {
  if (!openIds.length) return null;
  const stored = layout.activeTab[side];
  return stored && openIds.includes(stored) ? stored : openIds[0];
}

export function setActiveDockTab(side: DockSide, id: DockPanelId): void {
  setLayout('activeTab', side, id);
  persist();
}

/**
 * Land a dragged panel — the whole drop decision, shared by every panel's
 * `onDrop` (they all used to carry the same three lines).
 *
 * A drop on a docked panel's HEADER joins that side as tabs and shows the
 * panel you just dropped; anything else falls back to the edge band's
 * insertion slot. Joining only turns tab mode on when something is already
 * docked there — a lone panel in a tab strip is a title bar that costs a row.
 */
export function applyPanelDrop(id: DockPanelId, e: PointerEvent, el?: HTMLElement | null): void {
  const float = floatDropTarget(e, el);
  setFloatDropPreview(null);
  if (float) {
    joinFloatGroup(id, float.target);
    return;
  }
  const join = dockTabDropSide(e);
  if (join) {
    const others = panelsDockedTo(join).filter((p) => p !== id);
    setPlacement(id, { kind: 'dock', side: join }, others.length);
    if (others.length) setDockTabbed(join, true);
    setActiveDockTab(join, id);
    return;
  }
  const side = dropDockSide(e, el);
  if (side) setPlacement(id, { kind: 'dock', side }, dockInsertIndex(side, e.clientY));
}

/** Accordion: is this docked section collapsed to its title strip? */
export function isDockCollapsed(id: DockPanelId): boolean {
  return layout.collapsed[id];
}

export function toggleDockCollapsed(id: DockPanelId): void {
  setLayout('collapsed', id, !layout.collapsed[id]);
  persist();
}

/** Is this floating panel folded to its title bar? */
/** Is the panel pinned in place (v0.241.12)? */
export function isPanelPinned(id: DockPanelId): boolean {
  return !!layout.pinned?.[id];
}

/** Pin or unpin a panel (remembered with the layout). */
export function togglePanelPinned(id: DockPanelId): void {
  setLayout('pinned', id, !layout.pinned[id]);
  persist();
}

/** Is any panel of floating group `gid` pinned? Then the group stays put. */
export function isGroupPinned(gid: string): boolean {
  return (layout.groups[gid]?.members ?? []).some((id) => isPanelPinned(id));
}

export function isFloatCollapsed(id: DockPanelId): boolean {
  return layout.floatCollapsed[id];
}

export function toggleFloatCollapsed(id: DockPanelId): void {
  setLayout('floatCollapsed', id, !layout.floatCollapsed[id]);
  persist();
}

/** Persisted open/visible flag (the editor applies these at startup so
 *  docked/floating panels survive reloads; home placements stay transient). */
export function panelOpenSaved(id: DockPanelId): boolean {
  return layout.open[id];
}

export function savePanelOpen(id: DockPanelId, open: boolean): void {
  // Untracked: the editor calls this from effects keyed on each panel's own
  // open flag. A tracked read here made those effects ALSO depend on the
  // layout, so replacing it (a workspace switch) re-ran them and wrote the
  // old, closed flags straight back over the new layout's open ones.
  if (untrack(() => layout.open[id]) === open) return;
  setLayout('open', id, open);
  persist();
}

/** Edge the main tool strip is pinned to (null = floating; docked left by default). */
export function toolsDockSide(): DockSide | null {
  return layout.toolsDock;
}

export function setToolsDock(side: DockSide | null): void {
  setLayout('toolsDock', side);
  persist();
}

/** Float a panel at fixed screen coords (drag). */
export function setPanelFloat(id: DockPanelId, pos: FloatPos): void {
  if (layout[id].kind === 'group') detachFromGroup(id);
  writePlacement(id, { kind: 'float', x: pos.x, y: pos.y });
  persist();
}

// ── Floating panel groups (v0.190.0) ─────────────────────────────────────────

/**
 * Is this panel a floating window right now (a valid thing to drop onto, or
 * to drop)? "Floating" is per panel: Layers, Brush and the Brushes library
 * float as `kind: 'float'` (their `home` is the right dock / a toolbar
 * popover / a modal); Reference, Palettes, Align and Properties float at
 * `home` with their own saved position; Colour floats only once dragged off
 * the toolbar (`pickerPos`).
 */
export function isFloatingWindow(id: DockPanelId): boolean {
  const p = layout[id];
  if (p.kind === 'float') return true;
  if (p.kind !== 'home') return false;
  if (id === 'layers' || id === 'brush' || id === 'library') return false;
  if (id === 'color') return colorState.pickerPos != null;
  return true;
}

/** Docked or grouped: some other window renders this panel's body. */
export function hostedElsewhere(id: DockPanelId): boolean {
  const k = layout[id].kind;
  return k === 'dock' || k === 'group';
}

/** The group a panel is in, or null. */
export function groupOfPanel(id: DockPanelId): string | null {
  const p = layout[id];
  return p.kind === 'group' && layout.groups[p.group] ? p.group : null;
}

export function floatGroups(): Groups {
  return layout.groups;
}

/**
 * Panels that keep their own floating position (Reference, Palettes, Align,
 * Properties, Colour) register how to float at a point, so the last member of
 * a dissolving group lands where the group was. Layers / Brush / Brushes float
 * through this store (`setPanelFloat`) and need no entry.
 */
const floatPositioners: Partial<Record<DockPanelId, (pos: FloatPos) => void>> = {};
export function registerFloatPositioner(id: DockPanelId, fn: (pos: FloatPos) => void): void {
  floatPositioners[id] = fn;
}
function floatAt(id: DockPanelId, pos: FloatPos): void {
  const fn = floatPositioners[id];
  if (fn) fn(pos);
  else writePlacement(id, { kind: 'float', x: pos.x, y: pos.y });
}

function groupStateNow(): GroupState {
  return { placements: placementsOf(layout), groups: JSON.parse(JSON.stringify(layout.groups)) as Groups };
}

function applyGroupState(next: GroupState): void {
  for (const id of DOCK_PANEL_IDS) {
    if (JSON.stringify(next.placements[id]) === JSON.stringify(layout[id])) continue;
    writePlacement(id, next.placements[id]);
    // Out of any dock's section order (a grouped panel is not docked).
    for (const side of ['left', 'right'] as const) {
      if (layout.order[side].includes(id)) setLayout('order', side, layout.order[side].filter((x) => x !== id));
    }
  }
  setLayout('groups', reconcile(next.groups));
  persist();
}

let groupSeq = 0;
const newGroupId = () => `g${Date.now().toString(36)}${(groupSeq++).toString(36)}`;

/** `id` joins a floating panel (starting a group) or an existing group. */
export function joinFloatGroup(id: DockPanelId, target: { panel: DockPanelId; rect: { x: number; y: number; w: number; h: number } } | { group: string }): void {
  if (layout[id].kind === 'group') detachFromGroup(id);
  applyGroupState(joinGroup(groupStateNow(), id, target, newGroupId));
}

/**
 * Take `id` out of its group (a tab being torn out). Its placement becomes
 * `home`; the caller's drag then puts it where it goes. A group left with one
 * member dissolves, and that member floats where the group was, at its size.
 */
export function detachFromGroup(id: DockPanelId): void {
  const r = leaveGroup(groupStateNow(), id);
  applyGroupState(r.state);
  if (r.dissolved) {
    const { survivor, rect } = r.dissolved;
    floatAt(survivor, { x: rect.x, y: rect.y });
    if (rect.w !== undefined && rect.h !== undefined) setPanelSize(survivor, { w: rect.w, h: rect.h });
    persist();
  }
}

/**
 * The common first step of every panel's "float me at pos": leave a dock or a
 * group. Panels that float at `home` call this before writing their own
 * position (it replaces each one's `kind === 'dock'` check).
 */
export function floatHome(id: DockPanelId): void {
  const k = layout[id].kind;
  if (k === 'group') detachFromGroup(id);
  else if (k === 'dock') setPlacement(id, { kind: 'home' });
}

export function setGroupPos(gid: string, pos: FloatPos): void {
  if (!layout.groups[gid]) return;
  setLayout('groups', gid, { x: Math.round(pos.x), y: Math.round(pos.y) });
  persist();
}

export function setGroupRect(gid: string, r: { x: number; y: number; w: number; h: number }): void {
  if (!layout.groups[gid]) return;
  setLayout('groups', gid, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
  persist();
}

export function setGroupActive(gid: string, id: DockPanelId): void {
  if (!layout.groups[gid]?.members.includes(id)) return;
  setLayout('groups', gid, 'active', id);
  persist();
}

export function toggleGroupCollapsed(gid: string, collapsed?: boolean): void {
  if (!layout.groups[gid]) return;
  setLayout('groups', gid, 'collapsed', (c) => collapsed ?? !c);
  persist();
}

// ── A group docks and undocks as one unit (artist feedback round 38) ────────

/**
 * Where a GROUP drag would land if released now: a docked panel's header
 * (join that side as tabs) or an edge band (the section slot). A group does
 * not join another floating window, so the floating targets are skipped.
 */
export function groupDropPreview(e: PointerEvent, el?: HTMLElement | null): DockPreview | null {
  const join = dockTabDropSide(e);
  if (join) return { side: join, index: -1, tab: true };
  const side = dropDockSide(e, el);
  return side ? { side, index: dockInsertIndex(side, e.clientY) } : null;
}

/**
 * Dock every member of a floating group to `side`, in tab order, and end the
 * group. `tab` (a drop on a docked header) joins that side's tab strip. An
 * edge drop inserts the members together at `index`; on a side with nothing
 * else docked they arrive as tabs, which is how the group looked. Otherwise
 * the side keeps its own stacked or tabbed mode. The group's showing tab
 * stays the one showing.
 */
export function dockGroup(gid: string, side: DockSide, opts: { tab: boolean; index?: number }): void {
  const g = layout.groups[gid];
  if (!g) return;
  const members = [...g.members];
  const active = g.active && members.includes(g.active) ? g.active : members[0];
  const rest = { ...layout.groups };
  delete rest[gid];
  setLayout('groups', reconcile(rest));
  const others = panelsDockedTo(side).filter((p) => !members.includes(p));
  for (const id of members) writePlacement(id, { kind: 'dock', side });
  for (const s of ['left', 'right'] as const) {
    const cleaned = layout.order[s].filter((x) => !members.includes(x));
    if (s === side) {
      // `others` is in display order; slot the members in after `index` of them.
      const at = opts.tab ? others.length : Math.min(opts.index ?? others.length, others.length);
      const before = others.slice(0, at);
      const after = others.slice(at);
      setLayout('order', s, [...before, ...members, ...after, ...cleaned.filter((x) => !others.includes(x))]);
    } else {
      setLayout('order', s, cleaned);
    }
  }
  if (opts.tab || others.length === 0) setLayout('tabbed', side, members.length + others.length > 1);
  if (active) setLayout('activeTab', side, active);
  // Docked ⇒ the colour picker is not floating (as for a single-panel drop).
  if (members.includes('color')) setPickerPos(null);
  persist();
}

/** Release of a group drag: dock it if over a target, else it just floats. */
export function applyGroupDrop(gid: string, e: PointerEvent, el?: HTMLElement | null): void {
  const p = groupDropPreview(e, el);
  if (p) dockGroup(gid, p.side, p.tab ? { tab: true } : { tab: false, index: p.index });
}

/**
 * The reverse: the panels docked to a side leave it together as one floating
 * group at `rect`, the side's showing tab still showing. `ids` are the OPEN
 * panels there (the caller knows which are open); a closed one stays docked
 * for when it is opened again. Needs two: one panel is a plain tear-off.
 * Returns the new group's id, or null.
 */
export function floatDockedAsGroup(
  side: DockSide,
  ids: readonly DockPanelId[],
  rect: { x: number; y: number; w: number; h: number },
): string | null {
  const members = ids.filter((id) => dockSideOf(id) === side);
  if (members.length < 2) return null;
  const gid = newGroupId();
  const active = isDockTabbed(side) ? activeDockTab(side, members) : members[0];
  for (const id of members) writePlacement(id, { kind: 'group', group: gid });
  setLayout('order', side, layout.order[side].filter((x) => !members.includes(x)));
  setLayout('groups', gid, {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w: Math.round(rect.w),
    h: Math.round(rect.h),
    members: [...members],
    active,
    collapsed: false,
  });
  persist();
  return gid;
}

/** The largest member minimum: the group window must fit every tab. */
export function groupMinSize(gid: string): Size {
  const g = layout.groups[gid];
  let w = 200;
  let h = 160;
  for (const m of g?.members ?? []) {
    w = Math.max(w, FLOAT_RESIZE[m].min.w);
    h = Math.max(h, FLOAT_RESIZE[m].min.h);
  }
  return { w, h };
}

/** Title bar / tab strip under the pointer, if it belongs to another floating
 *  window (the dragged panel's own window is never a target). */
const [floatDropPreviewSig, setFloatDropPreview] = createSignal<string | null>(null);
export const floatDropPreview = floatDropPreviewSig;

function floatDropTarget(
  e: PointerEvent,
  el?: HTMLElement | null,
): { key: string; target: { panel: DockPanelId; rect: { x: number; y: number; w: number; h: number } } | { group: string } } | null {
  if (typeof document === 'undefined') return null;
  const entries: { key: string; rect: DOMRect; target: { panel: DockPanelId; rect: { x: number; y: number; w: number; h: number } } | { group: string } }[] = [];
  const mine = (root: Element) => !!el && (root.contains(el) || el.contains(root));
  for (const root of document.querySelectorAll<HTMLElement>('[data-float-panel]')) {
    const id = root.dataset.floatPanel as DockPanelId;
    if (mine(root) || !(DOCK_PANEL_IDS as readonly string[]).includes(id) || !isFloatingWindow(id)) continue;
    const head = root.querySelector('.panel-title');
    if (!head) continue;
    const r = root.getBoundingClientRect();
    entries.push({ key: `panel:${id}`, rect: head.getBoundingClientRect(), target: { panel: id, rect: { x: r.left, y: r.top, w: r.width, h: r.height } } });
  }
  for (const root of document.querySelectorAll<HTMLElement>('[data-float-group]')) {
    const gid = root.dataset.floatGroup!;
    if (mine(root) || !layout.groups[gid]) continue;
    const head = root.querySelector('.float-group__strip');
    if (!head) continue;
    entries.push({ key: `group:${gid}`, rect: head.getBoundingClientRect(), target: { group: gid } });
  }
  const key = floatTargetAt(e.clientX, e.clientY, entries);
  const hit = key ? entries.find((t) => t.key === key)! : null;
  return hit ? { key: hit.key, target: hit.target } : null;
}

/**
 * Narrowest each panel's content fits when docked, per pointer type (a
 * coarse pointer gets 34px buttons). Below these, `.dock__section`'s
 * `overflow: hidden` cuts off the panel's trailing edge — Layers lost every
 * row's ⋯ (Layer options) and the right end of the Opacity slider in a right
 * dock dragged to 190px (field test, Anshika, v0.253.7). Measured in the
 * browser with each panel docked alone at 190px (the right end of the
 * furthest-right control), plus a little slack for platform fonts; Layers
 * also covers a nested or clipped row's indent. Panels that fit at 190 use
 * `DOCK_MIN_W`. Re-measure when a panel's header or rows gain a control:
 * `docs/testing/dock-min-width-2026-12-22/`.
 */
export const DOCK_PANEL_MIN_W: Record<DockPanelId, { fine: number; coarse: number }> = {
  layers: { fine: 264, coarse: 296 },
  brush: { fine: 280, coarse: 280 },
  library: { fine: 200, coarse: 224 },
  reference: { fine: 240, coarse: 240 },
  color: { fine: DOCK_MIN_W, coarse: DOCK_MIN_W },
  palettes: { fine: 252, coarse: 276 },
  align: { fine: DOCK_MIN_W, coarse: DOCK_MIN_W },
  properties: { fine: DOCK_MIN_W, coarse: DOCK_MIN_W },
  text: { fine: 256, coarse: 256 },
  navigator: { fine: 224, coarse: 248 },
  history: { fine: DOCK_MIN_W, coarse: DOCK_MIN_W },
};

/**
 * The narrowest a dock hosting `ids` may be drawn: its widest panel's minimum.
 * Pure (exported for tests). Not capped at `DOCK_MAX_W` — content that does
 * not fit is the bug this exists to prevent.
 */
export function dockMinWidth(ids: readonly DockPanelId[], coarse: boolean): number {
  let w = DOCK_MIN_W;
  for (const id of ids) w = Math.max(w, DOCK_PANEL_MIN_W[id][coarse ? 'coarse' : 'fine']);
  return w;
}

/** Same query as global.css's touch sizes, so the minimum tracks the CSS. */
const coarseQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)')
    : null;
const [coarsePointer, setCoarsePointer] = createSignal(coarseQuery?.matches ?? false);
coarseQuery?.addEventListener?.('change', (e) => setCoarsePointer(e.matches));

/** The stored (user-chosen) width of a side's dock. */
export function dockWidth(side: DockSide): number {
  return layout.width[side];
}

/**
 * The width a side's dock is actually drawn at while it hosts `ids`: the
 * user's width, raised to what those panels need. The stored width is left
 * alone, so a dock narrowed for a small panel comes back when that is all it
 * holds — and a dock already saved too narrow (persisted layouts) is drawn
 * right without migrating anything.
 */
export function renderedDockWidth(side: DockSide, ids: readonly DockPanelId[]): number {
  return Math.max(dockWidth(side), hostedMinWidth(ids));
}

/** `dockMinWidth` for this device's pointer (reactive to a pointer change). */
export function hostedMinWidth(ids: readonly DockPanelId[]): number {
  return dockMinWidth(ids, coarsePointer());
}

export function setDockWidth(side: DockSide, w: number): void {
  setLayout('width', side, Math.min(DOCK_MAX_W, Math.max(DOCK_MIN_W, Math.round(w))));
  persist();
}

/** A floating panel's dragged size, or null for its natural size. */
export function panelSize(id: DockPanelId): Size | null {
  return layout.sizes[id] ?? null;
}

export function setPanelSize(id: DockPanelId, size: Size): void {
  const v = clampFloatSize(size, FLOAT_RESIZE[id].min);
  if (!v) return;
  setLayout('sizes', id, v);
  persist();
}

/** A resize drag's result for a panel that keeps its float spot in this store. */
export function resizeFloatingPanel(id: DockPanelId, rect: { x: number; y: number; w: number; h: number }): void {
  writePlacement(id, { kind: 'float', x: rect.x, y: rect.y });
  setPanelSize(id, { w: rect.w, h: rect.h });
}

/**
 * Inline style for a floating panel's size. The max clamps keep a size saved
 * on a big monitor usable after the window shrinks, and override each panel's
 * own CSS height cap, which exists only for the natural (unsized) case.
 */
export function panelSizeStyle(id: DockPanelId): Record<string, string> {
  const s = panelSize(id);
  if (!s) return {};
  const out: Record<string, string> = {
    width: `${s.w}px`,
    'max-width': 'calc(100vw - 8px)',
  };
  // Folded to its title: the saved height waits for the panel to expand.
  if (FLOAT_RESIZE[id].axes === 'both' && !layout.floatCollapsed[id]) {
    out.height = `${s.h}px`;
    out['max-height'] = 'calc(100vh - 8px)';
  }
  return out;
}

/** Restore the default layout (Reset layout action). */
export function resetPanelLayout(): void {
  setLayout(structuredClone(DEFAULTS));
  persist();
  setPickerPos(null); // the color picker predates this store but is part of the layout
}

/**
 * Workspaces (`state/workspace-store.ts`, docs/pro-workspace-spec.md): each
 * workspace keeps its own copy of this layout. These three are the whole seam —
 * the rest of the app keeps reading the one live layout above.
 */

/** A fresh copy of the built-in default layout (the Paint workspace's). */
export function defaultPanelLayout(): Layout {
  return structuredClone(DEFAULTS);
}

/** A detached copy of the live layout, safe to store and mutate. */
export function snapshotPanelLayout(): Layout {
  return parseLayout(serializeLayout(layout));
}

/**
 * Replace the live layout with `l`, as a whole. It goes through `parseLayout`,
 * so a stored snapshot from an older build is repaired the same way a reload
 * would repair it, and through `reconcile`, because a plain `setLayout(obj)`
 * MERGES — the previous workspace's float groups and sizes would survive.
 */
export function replacePanelLayout(l: Layout): void {
  setLayout(reconcile(parseLayout(serializeLayout(l))));
  persist();
}
