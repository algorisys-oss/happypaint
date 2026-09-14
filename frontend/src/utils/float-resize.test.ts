import { describe, expect, test } from 'bun:test';
import { clampFloatSize, resizeRect, type Rect } from './float-resize';

/**
 * Floating-panel resize maths (artist feedback round 15: "panels should be
 * freely resizable by dragging their edges or corners"). The two things that
 * go wrong in resize code are covered here: the opposite edge must stay put
 * when you drag a west/north edge, and a panel must never grow off-screen or
 * shrink past the point its contents stop working.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const start: Rect = { x: 100, y: 100, w: 300, h: 400 };
const min = { w: 200, h: 150 };
const view = { w: 1200, h: 800 };

describe('resizeRect', () => {
  test('east edge grows width only', () => {
    expect(resizeRect(start, 'e', 50, 999, min, view)).toEqual({ x: 100, y: 100, w: 350, h: 400 });
  });
  test('south edge grows height only', () => {
    expect(resizeRect(start, 's', 999, 40, min, view)).toEqual({ x: 100, y: 100, w: 300, h: 440 });
  });
  test('west edge keeps the right edge fixed', () => {
    const r = resizeRect(start, 'w', -60, 0, min, view);
    expect(r).toEqual({ x: 40, y: 100, w: 360, h: 400 });
    expect(r.x + r.w).toBe(start.x + start.w);
  });
  test('north edge keeps the bottom edge fixed', () => {
    const r = resizeRect(start, 'n', 0, 30, min, view);
    expect(r).toEqual({ x: 100, y: 130, w: 300, h: 370 });
    expect(r.y + r.h).toBe(start.y + start.h);
  });
  test('corners move both axes', () => {
    expect(resizeRect(start, 'se', 20, 30, min, view)).toEqual({ x: 100, y: 100, w: 320, h: 430 });
    expect(resizeRect(start, 'nw', -20, -30, min, view)).toEqual({ x: 80, y: 70, w: 320, h: 430 });
  });
  test('stops at the minimum size, without sliding the anchored edge', () => {
    expect(resizeRect(start, 'e', -500, 0, min, view).w).toBe(200);
    const w = resizeRect(start, 'w', 500, 0, min, view);
    expect(w).toEqual({ x: 200, y: 100, w: 200, h: 400 });
  });
  test('stops at the viewport margin', () => {
    expect(resizeRect(start, 'e', 5000, 0, min, view).w).toBe(1200 - 4 - 100);
    expect(resizeRect(start, 'w', -5000, 0, min, view)).toEqual({ x: 4, y: 100, w: 396, h: 400 });
    expect(resizeRect(start, 'n', 0, -5000, min, view)).toEqual({ x: 100, y: 4, w: 300, h: 496 });
  });
  test('rounds to whole pixels', () => {
    const r = resizeRect(start, 'se', 10.6, 3.2, min, view);
    expect(r).toEqual({ x: 100, y: 100, w: 311, h: 403 });
  });
});

describe('clampFloatSize', () => {
  test('passes a sane size through', () => {
    expect(clampFloatSize({ w: 320, h: 500 }, min)).toEqual({ w: 320, h: 500 });
  });
  test('raises a too-small stored size to the minimum', () => {
    expect(clampFloatSize({ w: 10, h: 20 }, min)).toEqual({ w: 200, h: 150 });
  });
  test('rejects junk from storage', () => {
    expect(clampFloatSize({ w: Number.NaN, h: 300 }, min)).toBeNull();
    expect(clampFloatSize(null, min)).toBeNull();
    expect(clampFloatSize({ w: '300', h: 300 } as unknown as { w: number; h: number }, min)).toBeNull();
  });
});

describe('stored panel sizes', () => {
  test('persist per panel, clamp to the minimum, and clear on Reset layout', async () => {
    const { panelSize, panelSizeStyle, resetPanelLayout, setPanelSize, FLOAT_RESIZE } = await import('../state/dock-store');
    setPanelSize('layers', { w: 360, h: 500 });
    setPanelSize('library', { w: 5, h: 5 });
    expect(panelSize('layers')).toEqual({ w: 360, h: 500 });
    expect(panelSize('library')).toEqual(FLOAT_RESIZE.library.min);
    expect(panelSizeStyle('layers').height).toBe('500px');
    // Width-only panels leave their height to the content.
    setPanelSize('color', { w: 300, h: 900 });
    expect(panelSizeStyle('color').height).toBeUndefined();
    resetPanelLayout();
    expect(panelSize('layers')).toBeNull();
    expect(panelSizeStyle('layers')).toEqual({});
  });
});
