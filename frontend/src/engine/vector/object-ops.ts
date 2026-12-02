import { pathSpecsBounds, type PathSpec } from '../stroke/bezier-path';

/**
 * object-ops — operations on several objects of one vector layer (the Select
 * Shape tool; docs/pro-vector-roadmap.md). Pure: they take the layer's paths
 * and return new ones, so the engine applies them as one undo step.
 */

export type ArrangeDir = 'front' | 'forward' | 'backward' | 'back';

/**
 * Restack the selected objects, Illustrator's Arrange. Later in the list is
 * drawn on top. The selection keeps its own order:
 * - front / back: the selection moves to the top / bottom as a block;
 * - forward / backward: each selected object swaps with the nearest
 *   unselected neighbour above / below it, so a selection one step from the
 *   top still moves (and stops at the edge rather than wrapping).
 * Returns the new list and where the selected objects ended up.
 */
export function arrangeObjects<T>(items: readonly T[], selected: readonly number[], dir: ArrangeDir): { items: T[]; selected: number[] } {
  const sel = new Set(selected.filter((i) => i >= 0 && i < items.length));
  if (!sel.size) return { items: [...items], selected: [] };
  const tagged = items.map((item, i) => ({ item, on: sel.has(i) }));
  let out: typeof tagged;
  if (dir === 'front' || dir === 'back') {
    const picked = tagged.filter((t) => t.on);
    const rest = tagged.filter((t) => !t.on);
    out = dir === 'front' ? [...rest, ...picked] : [...picked, ...rest];
  } else {
    out = [...tagged];
    if (dir === 'forward') {
      for (let i = out.length - 2; i >= 0; i--) {
        if (out[i].on && !out[i + 1].on) [out[i], out[i + 1]] = [out[i + 1], out[i]];
      }
    } else {
      for (let i = 1; i < out.length; i++) {
        if (out[i].on && !out[i - 1].on) [out[i], out[i - 1]] = [out[i - 1], out[i]];
      }
    }
  }
  return {
    items: out.map((t) => t.item),
    selected: out.flatMap((t, i) => (t.on ? [i] : [])),
  };
}

/** Objects whose bounds touch the rectangle (Illustrator's marquee picks
 *  anything it touches). `rect` may be dragged in any direction. */
export function objectsInRect(
  specs: readonly PathSpec[],
  a: { x: number; y: number },
  b: { x: number; y: number },
): number[] {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const out: number[] = [];
  specs.forEach((spec, i) => {
    const r = pathSpecsBounds([spec]);
    if (r && r.x <= x1 && r.x + r.width >= x0 && r.y <= y1 && r.y + r.height >= y0) out.push(i);
  });
  return out;
}

/**
 * Swap the selected objects for `added` (Pathfinder), keeping the stack: the
 * new objects go where the frontmost selected object was (`at: 'front'`), or
 * the backmost (`'back'`, Minus Front — the result is the back shape, cut).
 * Unselected objects keep their order. Returns the new list and the indexes
 * of the added objects.
 */
export function replaceObjects<T>(
  items: readonly T[],
  selected: readonly number[],
  added: readonly T[],
  at: 'front' | 'back',
): { items: T[]; added: number[] } {
  const sel = [...new Set(selected.filter((i) => i >= 0 && i < items.length))].sort((a, b) => a - b);
  if (!sel.length) return { items: [...items], added: [] };
  const anchor = at === 'front' ? sel[sel.length - 1] : sel[0];
  // Unselected objects below the anchor stay below the new ones.
  const keep = new Set(sel);
  const below = items.filter((_, i) => !keep.has(i) && i < anchor);
  const above = items.filter((_, i) => !keep.has(i) && i > anchor);
  const out = [...below, ...added, ...above];
  return { items: out, added: added.map((_, k) => below.length + k) };
}
