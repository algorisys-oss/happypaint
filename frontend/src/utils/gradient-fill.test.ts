import { describe, expect, test } from 'bun:test';
import {
  defaultEnds,
  editableToFillStops,
  fillParamsFromTool,
  fillStopsToEditable,
  rampLength,
} from './gradient-fill';
import { BUILTIN_PRESETS, type ColorStop } from './gradient';

/**
 * Tool ⇄ Gradient fill layer (v0.188.0). A fill layer keeps RESOLVED colours,
 * like Photoshop's: it is seeded from the tool's stops at the swatch colours of
 * that moment, and never follows the swatches afterwards.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const DOC = { width: 1000, height: 500 };
const fgToBg = BUILTIN_PRESETS.find((p) => p.id === 'fg-bg')!.stops;

describe('fillParamsFromTool', () => {
  const p = fillParamsFromTool(
    { shape: 'radial', stops: fgToBg, reverse: true },
    '#ff0000', '#0000ff', { x: 100, y: 50 }, { x: 600, y: 300 }, DOC,
  );

  test('freezes the Fg/Bg stops at the current swatch colours', () => {
    expect(p.fillStops?.map((s) => s.color)).toEqual([[1, 0, 0], [0, 0, 1]]);
  });

  test('carries shape and Reverse', () => {
    expect(p.gradShape).toBe('radial');
    expect(p.gradReverse).toBe(true);
  });

  test('stores the ramp ends as doc fractions', () => {
    expect([p.gradAX, p.gradAY, p.gradBX, p.gradBY]).toEqual([0.1, 0.1, 0.6, 0.6]);
    expect(rampLength(p, DOC)).toBeCloseTo(Math.hypot(500, 250));
  });
});

describe('defaultEnds (a click, not a drag)', () => {
  test('sweeping shapes cover the canvas top to bottom', () => {
    expect(defaultEnds('linear')).toEqual({ gradAX: 0.5, gradAY: 0, gradBX: 0.5, gradBY: 1 });
    expect(defaultEnds('reflected')).toEqual(defaultEnds('linear'));
  });
  test('centred shapes run from the middle to the edge', () => {
    for (const s of ['radial', 'angle', 'diamond'] as const) {
      expect(defaultEnds(s)).toEqual({ gradAX: 0.5, gradAY: 0.5, gradBX: 0.5, gradBY: 0 });
    }
  });
});

describe('editing a fill layer through the stop editor', () => {
  test('stops round-trip as Fixed stops, midpoints included', () => {
    const resolved = [
      { pos: 0, color: [0.2, 0.3, 0.4] as [number, number, number], opacity: 1, mid: 0.3 },
      { pos: 1, color: [1, 1, 1] as [number, number, number], opacity: 0.5 },
    ];
    const editable = fillStopsToEditable(resolved);
    expect(editable.every((s) => s.source === 'fixed')).toBe(true);
    expect(editableToFillStops(editable, '#000000', '#ffffff')).toEqual(resolved);
  });

  test('a stop switched to Fg is pinned to the swatch colour at that moment', () => {
    const stops: ColorStop[] = [
      { pos: 0, source: 'fg', color: [0, 0, 0], opacity: 1 },
      { pos: 1, source: 'fixed', color: [1, 1, 1], opacity: 1 },
    ];
    expect(editableToFillStops(stops, '#00ff00', '#ffffff')[0].color).toEqual([0, 1, 0]);
  });

  test('no stops reads as an empty list, never a throw', () => {
    expect(fillStopsToEditable(undefined)).toEqual([]);
  });
});
