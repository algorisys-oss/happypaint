import { describe, expect, test } from 'bun:test';
import { dabDiameterAt } from './brush-engine';
import type { BrushSettings } from './brush-presets';

/**
 * The hover ring's size (v0.241.12) comes from dabDiameterAt, the dab loop's
 * size paths: pinned here so the ring cannot drift from the mark.
 */
const brush = (over: Partial<BrushSettings>): BrushSettings => ({ size: 100, sizePressure: 0, pressureCurve: 1, ...over }) as BrushSettings;

describe('dabDiameterAt', () => {
  test('no size pressure: the full size at any pressure', () => {
    expect(dabDiameterAt(brush({}), 0.2)).toBe(100);
  });
  test('legacy response: blends toward pressure, floored at 15 %', () => {
    expect(dabDiameterAt(brush({ sizePressure: 0.95 }), 0.3)).toBeCloseTo(100 * (0.05 + 0.95 * 0.3), 9);
    expect(dabDiameterAt(brush({ sizePressure: 1 }), 0)).toBeCloseTo(15, 9);
  });
  test('the brush pressure curve shapes it', () => {
    expect(dabDiameterAt(brush({ sizePressure: 1, pressureCurve: 2 }), 0.5)).toBeCloseTo(25, 9);
  });
  test('forced size pressure', () => {
    expect(dabDiameterAt(brush({ forceSizePressure: true }), 0.4)).toBeCloseTo(40, 9);
  });
  test('dynamics size bindings win over the legacy response', () => {
    const b = brush({ sizePressure: 0.9, dynamics: { size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.2 }, { x: 1, y: 1 }] }] } as BrushSettings['dynamics'] });
    expect(dabDiameterAt(b, 0.5)).toBeCloseTo(60, 6);
  });
});
