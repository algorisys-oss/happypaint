import { createSignal } from 'solid-js';

/**
 * Customise toolbar (vector toolbox, v0.259.1; plan decision 2026-12-27: no
 * Basic/Advanced switch, but each tool can be hidden and the default brought
 * back). The vector dock asks `dockHidden(key)` for each tool; keys are
 * `<flyout id>:<item key>` for a tool inside a group and `tool:<name>` for a
 * button of its own. Kept per device in localStorage.
 */

const KEY = 'happypaint-vector-dock-hidden';

/** Every tool the vector dock can show, by group, for the Customise dialog. */
export const VECTOR_DOCK: readonly { group: string; items: readonly { key: string; label: string }[] }[] = [
  {
    group: 'Select',
    items: [
      { key: 'select:select', label: 'Select shape' },
      { key: 'select:direct', label: 'Direct select' },
      { key: 'select:group', label: 'Group select' },
      { key: 'select:lasso', label: 'Lasso' },
      { key: 'tool:move', label: 'Move / Transform' },
    ],
  },
  {
    group: 'Draw',
    items: [
      { key: 'draw:pen', label: 'Pen' },
      { key: 'draw:curvature', label: 'Curvature' },
      { key: 'draw:pencil', label: 'Pencil' },
      { key: 'draw:smooth', label: 'Smooth' },
      { key: 'draw:erase', label: 'Path Eraser' },
      { key: 'draw:join', label: 'Join' },
      { key: 'draw:blob', label: 'Blob Brush' },
    ],
  },
  {
    group: 'Shapes',
    items: [
      { key: 'shapes:rect', label: 'Rectangle' },
      { key: 'shapes:ellipse', label: 'Ellipse' },
      { key: 'shapes:polygon', label: 'Polygon' },
      { key: 'shapes:star', label: 'Star' },
      { key: 'shapes:line', label: 'Line' },
      { key: 'shapes:arc', label: 'Arc' },
      { key: 'shapes:spiral', label: 'Spiral' },
      { key: 'shapes:grid', label: 'Rectangular grid' },
      { key: 'tool:connector', label: 'Connector' },
    ],
  },
  {
    group: 'Modify',
    items: [
      { key: 'modify:cut', label: 'Scissors and Knife' },
      { key: 'modify:width', label: 'Width' },
      { key: 'modify:builder', label: 'Shape Builder' },
      { key: 'modify:free', label: 'Free Transform' },
      { key: 'modify:distort', label: 'Distort' },
      { key: 'modify:blend', label: 'Blend' },
      { key: 'modify:puppet', label: 'Puppet Warp' },
      { key: 'modify:repeat', label: 'Repeat' },
      { key: 'modify:rotate', label: 'Rotate' },
      { key: 'modify:reflect', label: 'Reflect' },
      { key: 'modify:scale', label: 'Scale' },
    ],
  },
  {
    group: 'Type and colour',
    items: [
      { key: 'type:text', label: 'Text' },
      { key: 'type:typepath', label: 'Type on a path' },
      { key: 'tool:eyedropper', label: 'Eyedropper' },
      { key: 'tool:artboard', label: 'Artboard' },
    ],
  },
];

const KNOWN = new Set(VECTOR_DOCK.flatMap((g) => g.items.map((i) => i.key)));

function load(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string' && KNOWN.has(k)) : []);
  } catch {
    return new Set();
  }
}

const [hidden, setHiddenSet] = createSignal<ReadonlySet<string>>(load());

function save(next: ReadonlySet<string>): void {
  setHiddenSet(next);
  try {
    if (next.size) localStorage.setItem(KEY, JSON.stringify([...next]));
    else localStorage.removeItem(KEY);
  } catch {
    /* non-fatal */
  }
}

/** Is this vector dock tool hidden? (Reactive.) */
export const dockHidden = (key: string): boolean => hidden().has(key);
export const dockHiddenCount = (): number => hidden().size;

export function setDockHidden(key: string, hide: boolean): void {
  if (!KNOWN.has(key) || hidden().has(key) === hide) return;
  const next = new Set(hidden());
  if (hide) next.add(key);
  else next.delete(key);
  save(next);
}

/** Show every tool again. */
export function resetDock(): void {
  save(new Set());
}

const [open, setOpen] = createSignal(false);
export const customiseDockOpen = open;
export const openCustomiseDock = () => setOpen(true);
export const closeCustomiseDock = () => setOpen(false);
