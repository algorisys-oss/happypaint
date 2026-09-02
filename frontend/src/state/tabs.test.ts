import { describe, expect, test } from 'bun:test';
import {
  EMPTY_TABS,
  activateTab,
  closeTab,
  cycleTab,
  openTab,
  pruneTabs,
  replaceTab,
  type TabsState,
} from './tabs';

/**
 * The open-documents model. Pure on purpose: what a tab strip does when you
 * close the active tab, or open one past the cap, is a set of small rules that
 * are easy to get subtly wrong and easy to pin here — no DOM, no storage.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const MAX = 4;
const state = (ids: string[], activeId: string | null, mru = [...ids].reverse()): TabsState => ({
  ids,
  activeId,
  mru,
});

describe('openTab', () => {
  test('opens into an empty strip and activates it', () => {
    const s = openTab(EMPTY_TABS, 'a', MAX);
    expect(s.ids).toEqual(['a']);
    expect(s.activeId).toBe('a');
  });

  test('appends to the right and activates', () => {
    const s = openTab(openTab(EMPTY_TABS, 'a', MAX), 'b', MAX);
    expect(s.ids).toEqual(['a', 'b']);
    expect(s.activeId).toBe('b');
  });

  test('re-opening a document already open just activates it, in place', () => {
    let s = openTab(openTab(openTab(EMPTY_TABS, 'a', MAX), 'b', MAX), 'c', MAX);
    s = openTab(s, 'a', MAX);
    expect(s.ids).toEqual(['a', 'b', 'c']); // not moved to the end
    expect(s.activeId).toBe('a');
  });

  test('past the cap, the least-recently-active tab is evicted', () => {
    let s = EMPTY_TABS;
    for (const id of ['a', 'b', 'c', 'd']) s = openTab(s, id, MAX);
    s = activateTab(s, 'b'); // 'a' is now the stalest
    s = openTab(s, 'e', MAX);
    expect(s.ids).toEqual(['b', 'c', 'd', 'e']);
    expect(s.activeId).toBe('e');
  });

  test('eviction never drops the tab being opened, even at a cap of one', () => {
    let s = openTab(EMPTY_TABS, 'a', 1);
    s = openTab(s, 'b', 1);
    expect(s.ids).toEqual(['b']);
    expect(s.activeId).toBe('b');
  });

  test('eviction never drops the active tab', () => {
    let s = EMPTY_TABS;
    for (const id of ['a', 'b', 'c', 'd']) s = openTab(s, id, MAX);
    s = activateTab(s, 'a'); // oldest in tab order, but active
    s = openTab(s, 'e', MAX);
    expect(s.ids).toContain('a');
    expect(s.ids).toHaveLength(MAX);
  });
});

describe('closeTab', () => {
  test('closing an inactive tab leaves the active one alone', () => {
    const s = closeTab(state(['a', 'b', 'c'], 'b'), 'c');
    expect(s.ids).toEqual(['a', 'b']);
    expect(s.activeId).toBe('b');
  });

  test('closing the active tab activates its right-hand neighbour', () => {
    const s = closeTab(state(['a', 'b', 'c'], 'b'), 'b');
    expect(s.ids).toEqual(['a', 'c']);
    expect(s.activeId).toBe('c');
  });

  test('closing the last tab falls back to the left', () => {
    const s = closeTab(state(['a', 'b'], 'b'), 'b');
    expect(s.ids).toEqual(['a']);
    expect(s.activeId).toBe('a');
  });

  test('closing the only tab leaves nothing active', () => {
    const s = closeTab(state(['a'], 'a'), 'a');
    expect(s.ids).toEqual([]);
    expect(s.activeId).toBeNull();
  });

  test('closing an id that is not open changes nothing', () => {
    const before = state(['a', 'b'], 'a');
    expect(closeTab(before, 'zzz')).toEqual(before);
  });

  test('a closed tab is forgotten by the recency list too', () => {
    const s = closeTab(state(['a', 'b', 'c'], 'a'), 'b');
    expect(s.mru).not.toContain('b');
  });
});

describe('activateTab', () => {
  test('activating moves the tab to the front of the recency list', () => {
    const s = activateTab(state(['a', 'b', 'c'], 'a'), 'c');
    expect(s.activeId).toBe('c');
    expect(s.mru[0]).toBe('c');
  });

  test('activating a tab that is not open is ignored', () => {
    const before = state(['a', 'b'], 'a');
    expect(activateTab(before, 'zzz')).toEqual(before);
  });

  test('tab order never changes on activation', () => {
    const s = activateTab(state(['a', 'b', 'c'], 'a'), 'b');
    expect(s.ids).toEqual(['a', 'b', 'c']);
  });
});

describe('pruneTabs', () => {
  test('drops tabs whose documents no longer exist', () => {
    const s = pruneTabs(state(['a', 'b', 'c'], 'b'), new Set(['a', 'c']));
    expect(s.ids).toEqual(['a', 'c']);
  });

  test('a pruned active tab hands over to a survivor', () => {
    const s = pruneTabs(state(['a', 'b', 'c'], 'b'), new Set(['a', 'c']));
    expect(['a', 'c']).toContain(s.activeId);
  });

  test('pruning everything leaves an empty strip', () => {
    const s = pruneTabs(state(['a', 'b'], 'a'), new Set());
    expect(s.ids).toEqual([]);
    expect(s.activeId).toBeNull();
  });

  test('nothing to prune returns an equal state', () => {
    const before = state(['a', 'b'], 'a');
    expect(pruneTabs(before, new Set(['a', 'b', 'z']))).toEqual(before);
  });
});

describe('cycleTab', () => {
  test('moves right, and wraps at the end', () => {
    expect(cycleTab(state(['a', 'b', 'c'], 'a'), 1)).toBe('b');
    expect(cycleTab(state(['a', 'b', 'c'], 'c'), 1)).toBe('a');
  });

  test('moves left, and wraps at the start', () => {
    expect(cycleTab(state(['a', 'b', 'c'], 'b'), -1)).toBe('a');
    expect(cycleTab(state(['a', 'b', 'c'], 'a'), -1)).toBe('c');
  });

  test('a single tab cycles to itself', () => {
    expect(cycleTab(state(['a'], 'a'), 1)).toBe('a');
  });

  test('an empty strip cycles to nothing', () => {
    expect(cycleTab(EMPTY_TABS, 1)).toBeNull();
  });
});

/**
 * Cross-document paste (docs/multi-document-spec.md P4).
 *
 * The clipboard now outlives a document switch, so a copied region can land in
 * a document that is a different size — and, on a different GPU path, a
 * different pixel type. Both are `texSubImage2D` errors if handed over raw, so
 * the engine crops and converts. The geometry half of that rule is arithmetic,
 * which is worth pinning here; the upload itself needs a GPU.
 */
describe('cross-document paste geometry', () => {
  // Mirrors PaintEngine.fitRegionToDoc's rect maths.
  const fit = (rect: { x: number; y: number; width: number; height: number }, dw: number, dh: number) => {
    const w = Math.min(rect.width, dw);
    const h = Math.min(rect.height, dh);
    if (w <= 0 || h <= 0) return null;
    return { x: Math.max(0, Math.min(rect.x, dw - w)), y: Math.max(0, Math.min(rect.y, dh - h)), width: w, height: h };
  };

  test('a region that already fits is untouched', () => {
    expect(fit({ x: 10, y: 20, width: 100, height: 50 }, 800, 600))
      .toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  test('a region wider than the target is cropped to it', () => {
    expect(fit({ x: 0, y: 0, width: 1600, height: 1200 }, 800, 600))
      .toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  test('a region hanging off the right edge is nudged back inside', () => {
    expect(fit({ x: 700, y: 10, width: 200, height: 50 }, 800, 600))
      .toEqual({ x: 600, y: 10, width: 200, height: 50 });
  });

  test('a region hanging off the bottom is nudged back inside', () => {
    expect(fit({ x: 10, y: 580, width: 100, height: 100 }, 800, 600))
      .toEqual({ x: 10, y: 500, width: 100, height: 100 });
  });

  test('the result never starts at a negative coordinate', () => {
    const r = fit({ x: -50, y: -50, width: 100, height: 100 }, 800, 600)!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
  });

  test('the result always lies inside the target document', () => {
    for (const rect of [
      { x: 0, y: 0, width: 4000, height: 4000 },
      { x: 799, y: 599, width: 10, height: 10 },
      { x: 123, y: 45, width: 700, height: 500 },
    ]) {
      const r = fit(rect, 800, 600)!;
      expect(r.x + r.width).toBeLessThanOrEqual(800);
      expect(r.y + r.height).toBeLessThanOrEqual(600);
    }
  });

  test('an empty region yields nothing to paste', () => {
    expect(fit({ x: 0, y: 0, width: 0, height: 10 }, 800, 600)).toBeNull();
  });
});

/**
 * `replaceTab` is what makes a multi-page project affordable: turning a page is
 * a document switch, but a chapter must occupy ONE tab for its life rather than
 * opening a tab per page and evicting everything else at the cap
 * (docs/manga-spec.md P5).
 */
describe('replaceTab', () => {
  const three = (): TabsState => ({ ids: ['a', 'b', 'c'], activeId: 'b', mru: ['b', 'a', 'c'] });

  test('swaps in place — position is kept, not moved to the end', () => {
    // The whole point: close-then-open would put the new page at the far right
    // and shuffle the row under the pointer on every page turn.
    const s = replaceTab(three(), 'b', 'x');
    expect(s.ids).toEqual(['a', 'x', 'c']);
  });

  test('the active tab follows the swap', () => {
    expect(replaceTab(three(), 'b', 'x').activeId).toBe('x');
  });

  test('swapping an inactive tab leaves the active one alone', () => {
    const s = replaceTab(three(), 'a', 'x');
    expect(s.ids).toEqual(['x', 'b', 'c']);
    expect(s.activeId).toBe('b');
  });

  test('a page never appears twice', () => {
    // Turning to a page that happens to be open elsewhere must not duplicate it.
    const s = replaceTab(three(), 'b', 'c');
    expect(s.ids).toEqual(['a', 'c']);
    expect(new Set(s.ids).size).toBe(s.ids.length);
  });

  test('unknown or self-swap is a no-op', () => {
    const s = three();
    expect(replaceTab(s, 'nope', 'x')).toBe(s);
    expect(replaceTab(s, 'b', 'b')).toBe(s);
  });

  test('the tab count never grows — that is what protects the cap', () => {
    expect(replaceTab(three(), 'b', 'x').ids).toHaveLength(3);
  });

  test('the replaced id is gone from recency', () => {
    const s = replaceTab(three(), 'b', 'x');
    expect(s.mru).not.toContain('b');
    expect(s.mru[0]).toBe('x');
  });
});
