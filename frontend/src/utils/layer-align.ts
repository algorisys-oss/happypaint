/**
 * layer-align — align / distribute geometry for the Align panel (v0.177.0).
 *
 * Pure math over document-space rects, deliberately separate from the engine:
 * every function answers "how far does each item move", never "where does it
 * end up". The engine turns those deltas into one undoable translate per
 * layer, so the sign convention here is the whole contract — `dx` is added to
 * `bounds.x`.
 *
 * Offsets are rounded to whole pixels. A raster layer translated by half a
 * pixel resamples, and an artist aligning eight expression sketches would get
 * eight slightly softer sketches for their trouble.
 */

export interface AlignRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AlignItem {
  id: string;
  /** Tight bounds of the item's content, document space, top-left origin. */
  bounds: AlignRect;
}

export interface AlignOffset {
  dx: number;
  dy: number;
}

/** Edge-relative alignment against a target rect (canvas, selection, …). */
export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** Which way `distributeOffsets` / `spacingOffsets` spread the items. */
export type AlignAxis = 'h' | 'v';

type Offsets = Map<string, AlignOffset>;

const HORIZONTAL: ReadonlySet<AlignMode> = new Set<AlignMode>(['left', 'hcenter', 'right']);

/** Smallest rect enclosing every item, or null when there are none. */
export function unionBounds(items: readonly AlignItem[]): AlignRect | null {
  if (!items.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { bounds: b } of items) {
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Move each item to `mode`'s edge (or centre) of `target`. */
export function alignOffsets(
  items: readonly AlignItem[],
  mode: AlignMode,
  target: AlignRect,
): Offsets {
  const out: Offsets = new Map();
  const horizontal = HORIZONTAL.has(mode);
  for (const { id, bounds: b } of items) {
    let d = 0;
    switch (mode) {
      case 'left':
        d = target.x - b.x;
        break;
      case 'right':
        d = target.x + target.width - (b.x + b.width);
        break;
      case 'hcenter':
        d = target.x + target.width / 2 - (b.x + b.width / 2);
        break;
      case 'top':
        d = target.y - b.y;
        break;
      case 'bottom':
        d = target.y + target.height - (b.y + b.height);
        break;
      case 'vcenter':
        d = target.y + target.height / 2 - (b.y + b.height / 2);
        break;
    }
    d = Math.round(d);
    out.set(id, horizontal ? { dx: d, dy: 0 } : { dx: 0, dy: d });
  }
  return out;
}

/** Items sorted by their leading edge along `axis`, smallest first. */
function sortedAlong(items: readonly AlignItem[], axis: AlignAxis): AlignItem[] {
  const at = (b: AlignRect) => (axis === 'h' ? b.x : b.y);
  return [...items].sort((a, b) => at(a.bounds) - at(b.bounds));
}

/**
 * Space the items' CENTRES evenly between the two extremes (which never move).
 * Photoshop's "distribute centers". Under three items there is no interior
 * item to place, so the result is empty rather than a set of zero deltas —
 * the caller uses that to keep the buttons disabled.
 */
export function distributeOffsets(items: readonly AlignItem[], axis: AlignAxis): Offsets {
  const out: Offsets = new Map();
  if (items.length < 3) return out;
  const size = (b: AlignRect) => (axis === 'h' ? b.width : b.height);
  const at = (b: AlignRect) => (axis === 'h' ? b.x : b.y);
  const centre = (b: AlignRect) => at(b) + size(b) / 2;

  // Sort by centre, not by leading edge: a wide item can start first and still
  // sit in the middle of the row, and it is the centres being spread.
  const sorted = [...items].sort((a, b) => centre(a.bounds) - centre(b.bounds));
  const first = centre(sorted[0].bounds);
  const last = centre(sorted[sorted.length - 1].bounds);
  const step = (last - first) / (sorted.length - 1);

  sorted.forEach((it, i) => {
    const d = Math.round(first + step * i - centre(it.bounds));
    out.set(it.id, axis === 'h' ? { dx: d, dy: 0 } : { dx: 0, dy: d });
  });
  return out;
}

/**
 * Equalise the GAPS between neighbours, keeping the two extremes put —
 * Photoshop's "distribute spacing". Differs from {@link distributeOffsets}
 * whenever the items are not all the same size: even centres leave a wide
 * item crowding its neighbours, even gaps do not.
 *
 * When the items are wider than the span they sit in, the gaps come out
 * negative and the items overlap evenly. That is the honest answer; clamping
 * at zero would silently push the last item past the extreme it is supposed
 * to be pinned to.
 */
export function spacingOffsets(items: readonly AlignItem[], axis: AlignAxis): Offsets {
  const out: Offsets = new Map();
  if (items.length < 3) return out;
  const size = (b: AlignRect) => (axis === 'h' ? b.width : b.height);
  const at = (b: AlignRect) => (axis === 'h' ? b.x : b.y);

  const sorted = sortedAlong(items, axis);
  const start = at(sorted[0].bounds);
  const end = Math.max(...sorted.map((it) => at(it.bounds) + size(it.bounds)));
  const total = sorted.reduce((sum, it) => sum + size(it.bounds), 0);
  const gap = (end - start - total) / (sorted.length - 1);

  let cursor = start;
  for (const it of sorted) {
    const d = Math.round(cursor - at(it.bounds));
    out.set(it.id, axis === 'h' ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    cursor += size(it.bounds) + gap;
  }
  return out;
}
