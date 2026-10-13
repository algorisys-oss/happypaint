import { describe, expect, test } from 'bun:test';
import { placeTip, TIP_GAP, TIP_MARGIN } from './tooltip-place';

const view = { w: 1000, h: 800 };
const tip = { w: 100, h: 20 };
// A 34×34 button in the middle of the screen.
const mid = { left: 483, top: 383, right: 517, bottom: 417 };

describe('placeTip', () => {
  test('below, centred on the anchor, by default', () => {
    expect(placeTip(mid, tip, view)).toEqual({ x: 450, y: 417 + TIP_GAP, side: 'below' });
  });

  test('above sits a gap over the anchor', () => {
    expect(placeTip(mid, tip, view, 'above')).toEqual({ x: 450, y: 383 - TIP_GAP - 20, side: 'above' });
  });

  test('right of a rail icon, vertically centred', () => {
    expect(placeTip(mid, tip, view, 'right')).toEqual({ x: 517 + TIP_GAP, y: 390, side: 'right' });
  });

  test('end alignment lines up the right edges', () => {
    expect(placeTip(mid, tip, view, 'below', 'end').x).toBe(517 - 100);
  });

  test('flips below → above at the bottom edge (status bar)', () => {
    const low = { left: 483, top: 776, right: 517, bottom: 796 };
    const p = placeTip(low, tip, view, 'below');
    expect(p.side).toBe('above');
    expect(p.y).toBe(776 - TIP_GAP - 20);
  });

  test('flips above → below at the top edge', () => {
    const high = { left: 483, top: 2, right: 517, bottom: 30 };
    expect(placeTip(high, tip, view, 'above').side).toBe('below');
  });

  test('flips right → left for a rail docked on the right edge', () => {
    const edge = { left: 950, top: 383, right: 984, bottom: 417 };
    const p = placeTip(edge, tip, view, 'right');
    expect(p.side).toBe('left');
    expect(p.x).toBe(950 - TIP_GAP - 100);
  });

  test('falls back to below when neither right nor left fits (narrow window)', () => {
    const narrow = { w: 400, h: 800 };
    const icon = { left: 150, top: 300, right: 184, bottom: 334 };
    const p = placeTip(icon, { w: 360, h: 50 }, narrow, 'right');
    expect(p.side).toBe('below');
    expect(p.y).toBe(334 + TIP_GAP);
  });

  test('clamps a centred tip inside the left edge (top-left colour well)', () => {
    const corner = { left: 6, top: 40, right: 40, bottom: 74 };
    const p = placeTip(corner, tip, view);
    expect(p.x).toBe(TIP_MARGIN);
    expect(p.side).toBe('below');
  });

  test('clamps inside the right edge', () => {
    const corner = { left: 960, top: 40, right: 994, bottom: 74 };
    expect(placeTip(corner, tip, view).x).toBe(1000 - 100 - TIP_MARGIN);
  });

  test('keeps the preferred side when no side fits, clamped on-screen', () => {
    const huge = { w: 1200, h: 790 };
    const p = placeTip(mid, huge, view, 'below');
    expect(p.side).toBe('below');
    expect(p.x).toBe(TIP_MARGIN);
    expect(p.y).toBe(800 - 790 - TIP_MARGIN);
  });

  test('a tip wider than the viewport pins to the left margin', () => {
    const p = placeTip(mid, { w: 1200, h: 20 }, view);
    expect(p.x).toBe(TIP_MARGIN);
  });
});
