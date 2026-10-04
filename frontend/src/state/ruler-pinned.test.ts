import { describe, expect, test } from 'bun:test';
import { pinnedRulerBandAt, rulersPinned, rulerTicksSpan, tickSteps } from './guide-lines';

/**
 * Workspace-pinned rulers (artist feedback round 23). Zoomed in, the document's
 * edges are off screen, and the v0.171.0 rulers went with them, so placing a
 * guide meant zoom out → place → zoom back in. Unrotated, the bars now sit on
 * the view's edges and show the document coordinates under them.
 *
 * Run with `bun run test` (from `frontend/`).
 */

describe('rulersPinned', () => {
  test('pinned when unrotated, in either winding', () => {
    expect(rulersPinned(0)).toBe(true);
    expect(rulersPinned(Math.PI * 2)).toBe(true);
    expect(rulersPinned(-Math.PI * 2)).toBe(true);
    expect(rulersPinned(1e-9)).toBe(true);
  });
  test('document-attached once the canvas is turned', () => {
    expect(rulersPinned(0.1)).toBe(false);
    expect(rulersPinned(Math.PI / 2)).toBe(false);
    expect(rulersPinned(Math.PI)).toBe(false);
  });
});

describe('rulerTicksSpan', () => {
  test('ticks fall on step multiples inside the span, negatives included', () => {
    const { minor } = tickSteps(1, 'px', 300);
    const ticks = rulerTicksSpan(-250, 250, 1, 'px', 300);
    expect(ticks.length).toBeGreaterThan(0);
    for (const t of ticks) {
      expect(t.pos).toBeGreaterThanOrEqual(-250);
      expect(t.pos).toBeLessThanOrEqual(250);
      expect(Math.abs(t.pos / minor - Math.round(t.pos / minor))).toBeLessThan(1e-6);
    }
    expect(ticks.find((t) => t.pos === 0)?.label).toBe('0');
    expect(ticks.some((t) => t.label?.startsWith('-'))).toBe(true);
  });

  test('a span deep inside the document labels absolute positions', () => {
    // Zoomed far in near x = 3000: the labels are where you are, not from 0.
    const ticks = rulerTicksSpan(3000, 3100, 8, 'px', 300);
    const labelled = ticks.filter((t) => t.label);
    expect(labelled.length).toBeGreaterThan(0);
    for (const t of labelled) expect(Number(t.label)).toBeGreaterThanOrEqual(3000);
  });

  test('never prints "-0"', () => {
    const ticks = rulerTicksSpan(-1, 1, 1, 'in', 300);
    expect(ticks.some((t) => t.label === '-0')).toBe(false);
  });

  test('bounded however long the span', () => {
    expect(rulerTicksSpan(0, 1e7, 50, 'px', 300, 500).length).toBeLessThanOrEqual(501);
  });

  test('an empty or inverted span yields nothing', () => {
    expect(rulerTicksSpan(10, 10 - 1, 1, 'px', 300)).toEqual([]);
  });
});

describe('pinnedRulerBandAt', () => {
  const view = { width: 800, height: 600 };
  test('top bar along the top edge, left bar down the left edge', () => {
    expect(pinnedRulerBandAt({ x: 400, y: 5 }, view, 18)).toBe('top');
    expect(pinnedRulerBandAt({ x: 5, y: 300 }, view, 18)).toBe('left');
  });
  test('the corner square and the canvas belong to neither', () => {
    expect(pinnedRulerBandAt({ x: 5, y: 5 }, view, 18)).toBeNull();
    expect(pinnedRulerBandAt({ x: 400, y: 300 }, view, 18)).toBeNull();
    expect(pinnedRulerBandAt({ x: 900, y: 5 }, view, 18)).toBeNull();
  });
});
