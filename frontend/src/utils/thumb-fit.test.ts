import { describe, expect, test } from 'bun:test';
import { fitThumb } from './thumb-fit';

/**
 * Thumbnail aspect fit (v0.178.0). The thumbnail size is the aspect ratio —
 * a portrait document asked for a 44×33 box came back squashed.
 *
 * Run with `bun run test` (from `frontend/`).
 */

describe('fitThumb', () => {
  test('a portrait document gets a portrait thumbnail, height-limited', () => {
    const { width, height } = fitThumb(44, 33, 2000, 3000);
    expect(height).toBe(33);
    expect(width).toBe(22);
  });

  test('a landscape document is width-limited', () => {
    const { width, height } = fitThumb(44, 33, 3000, 2000);
    expect(width).toBe(44);
    expect(height).toBe(29);
  });

  test('a square document fits the shorter box side both ways', () => {
    expect(fitThumb(44, 33, 1000, 1000)).toEqual({ width: 33, height: 33 });
  });

  test('a document already at the box ratio fills the box', () => {
    expect(fitThumb(44, 33, 1760, 1320)).toEqual({ width: 44, height: 33 });
  });

  test('never exceeds the box, and never collapses to zero', () => {
    const wide = fitThumb(44, 33, 8000, 50);
    expect(wide.width).toBeLessThanOrEqual(44);
    expect(wide.height).toBeGreaterThanOrEqual(1);
  });

  test('an unknown document size falls back to the full box', () => {
    expect(fitThumb(44, 33, 0, 0)).toEqual({ width: 44, height: 33 });
  });
});
